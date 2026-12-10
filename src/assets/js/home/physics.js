import Matter from 'matter-js';
import { packOpening, separateVisibleContacts } from './packing.js';
import { collisionClearance, collisionOverlap, decorativeDiscs, defaults, geometry, pieceIds, pieces, step } from './config.js';

const { Bodies, Body, Composite, Engine, Events, Sleeping } = Matter;
const wallThickness = 120;
const radians = Math.PI / 180;
const ellipseVertices = 40;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const approach = (value, target, distance) => value + clamp(target - value, -distance, distance);

export function radii(shape, angle) {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    return {
        x: Math.hypot(shape.width * cos, shape.height * sin) / 2,
        y: Math.hypot(shape.width * sin, shape.height * cos) / 2,
    };
}

function spawnOrder(random) {
    const discs = [...decorativeDiscs];
    for (let index = discs.length - 1; index > 0; index--) {
        const other = Math.floor(random() * (index + 1));
        [discs[index], discs[other]] = [discs[other], discs[index]];
    }
    return ['education', 'worldwide', ...discs, 'work', 'resume'];
}

function collisionSpeed(pair) {
    const { normal, bodyA, bodyB } = pair.collision;
    const relativeX = bodyA.velocity.x - bodyB.velocity.x;
    const relativeY = bodyA.velocity.y - bodyB.velocity.y;
    return Math.abs(relativeX * normal.x + relativeY * normal.y);
}

export function createSimulation(size, config = defaults, { random = Math.random, order, elapsed = 0, landing } = {}) {
    const engine = Engine.create({ enableSleeping: true, positionIterations: 8, velocityIterations: 6 });
    engine.gravity.y = config.gravity / 1000;
    const wall = { isStatic: true, friction: config.friction };
    const left = Bodies.rectangle(0, -1800, wallThickness, 4200, wall);
    const right = Bodies.rectangle(0, -1800, wallThickness, 4200, wall);
    const floor = Bodies.rectangle(0, 0, 20000, wallThickness, wall);
    let ceiling;
    Composite.add(engine.world, [left, right, floor]);

    const bodies = {};
    let { width, disc } = size;
    let wallInset = disc * collisionOverlap(size, config) / 2;
    let collisionDiameter = disc * (1 + collisionClearance) - 2 * wallInset;
    let targetInset = wallInset;
    let targetDiameter = collisionDiameter;
    let time = elapsed;
    let stillTime = 0;
    let target = size;
    let retargeted = false;
    let damped = false;
    let widening = false;
    const bornInOrder = order ?? spawnOrder(random);
    const contacts = new Map();

    function moveWalls() {
        const leftX = -width / 2 - wallThickness / 2 + wallInset;
        const rightX = width / 2 + wallThickness / 2 - wallInset;
        // Move the contact surfaces without transferring the window's velocity.
        Body.setPosition(left, { x: leftX, y: left.position.y });
        Body.setPosition(right, { x: rightX, y: right.position.y });
        Body.setPosition(floor, { x: 0, y: wallThickness / 2 - wallInset });
        if (ceiling) Body.setPosition(ceiling, { x: 0, y: -target.height - wallThickness / 2 + wallInset });
    }
    moveWalls();

    function adjustCollisionSizes() {
        const maxChange = Math.max(0.5, disc * (widening ? 0.016 : 0.007));
        const next = approach(collisionDiameter, targetDiameter, maxChange);
        if (next !== collisionDiameter) {
            const ratio = next / collisionDiameter;
            for (const body of Object.values(bodies)) {
                const mass = body.mass;
                Body.scale(body, ratio, ratio);
                Body.setMass(body, mass);
            }
            collisionDiameter = next;
        }
        wallInset = approach(wallInset, targetInset, maxChange / 2);
    }

    function tuneResizeMotion(body) {
        const resizeAir = widening ? 0.065 : 0.16;
        body.frictionAir = damped ? Math.max(config.air, resizeAir) : config.air;
        body.restitution = damped ? 0 : config.bounce;
    }

    function add(id, pose) {
        const shape = geometry(id, disc, config);
        const scale = collisionDiameter / disc;
        const { x, y, angle, vx = 0, vy = 0, spin = 0 } = pose;
        const options = {
            label: id,
            friction: config.friction,
            frictionStatic: config.staticFriction,
            sleepThreshold: 40,
        };
        let body;
        if (id === 'worldwide') {
            const vertices = Array.from({ length: ellipseVertices }, (_, index) => {
                const phase = index * 2 * Math.PI / ellipseVertices;
                return {
                    x: Math.cos(phase) * shape.width * scale / 2,
                    y: Math.sin(phase) * shape.height * scale / 2,
                };
            });
            body = Bodies.fromVertices(x, y, [vertices], options);
        } else {
            body = Bodies.circle(x, y, shape.width * scale / 2, options, 56);
        }
        tuneResizeMotion(body);
        Body.setMass(body, shape.mass);
        Body.setAngle(body, angle);
        Body.setVelocity(body, { x: vx, y: vy });
        Body.setAngularVelocity(body, spin);
        if (landing) {
            // Reserve landings keep the opening layout when no free-drop trial finds it.
            const category = 2 ** (pieceIds.indexOf(id) + 1);
            const filter = { category, mask: category };
            body.collisionFilter = { ...body.collisionFilter, ...filter };
            Body.setInertia(body, Infinity);
            const bottom = body.bounds.max.y - body.position.y;
            const stop = Bodies.rectangle(x, landing[id].y + bottom + wallThickness / 2, shape.width, wallThickness, {
                isStatic: true,
                collisionFilter: filter,
            });
            Composite.add(engine.world, stop);
        }
        bodies[id] = body;
        Composite.add(engine.world, body);
    }

    function snapshot() {
        const poses = {};
        for (const [id, body] of Object.entries(bodies)) {
            poses[id] = {
                x: body.position.x,
                y: body.position.y,
                angle: body.angle,
                vx: body.velocity.x,
                vy: body.velocity.y,
                spin: body.angularVelocity,
            };
        }
        return poses;
    }

    function restore(poses) {
        for (const [id, pose] of Object.entries(poses)) add(id, pose);
    }

    function spawn(id, index) {
        const shape = geometry(id, disc, config);
        if (landing) {
            const { x, angle } = landing[id];
            add(id, { x, angle, y: -target.height - radii(shape, angle).y - 4 });
            return;
        }
        const jitter = (random() * 2 - 1) * Math.min(width, 4.12 * disc) * config.spawnJitter;
        const spread = clamp((width / disc - 3.2) / 0.8, 0, 1);
        const edge = 0.5 - 0.50 * disc / width;
        const origin = {
            education: width / disc < 3.05 ? -0.16 : 0.05,
            worldwide: 0.45,
            work: -0.25 * (1 - spread) - (0.5 - 0.62 * disc / width) * spread,
            resume: 0.38 * (1 - spread) + (0.5 - 0.78 * disc / width) * spread,
        }[id] ?? [-0.38 * (1 - spread) - edge * spread, -0.15, 0.13][index - 2];
        const angle = ((id === 'worldwide' ? shape.angle : pieces[id].angle) + (random() * 2 - 1) * Math.min(shape.tilt * 0.60, 16)) * radians;
        const bounds = radii(shape, angle);
        add(id, {
            x: clamp(origin * width + jitter, -width / 2 + bounds.x, width / 2 - bounds.x),
            y: -target.height - bounds.y - 4,
            angle,
            vx: (random() - 0.5) * 0.45,
            spin: (random() * 2 - 1) * config.spin / 60,
        });
    }

    function touch(event) {
        for (const pair of event.pairs) {
            const speed = collisionSpeed(pair);
            pair.restitution = damped ? 0 : config.bounce * clamp((speed - 1) / 6, 0, 1);
            if (speed < 1.35) {
                if (!contacts.has(pair.id)) contacts.set(pair.id, time);
                if (time - contacts.get(pair.id) >= config.contactTime) {
                    const damping = 1 - config.spinDamping;
                    for (const body of [pair.bodyA, pair.bodyB]) {
                        if (!body.isStatic && !body.isSleeping) {
                            Body.setAngularVelocity(body, body.angularVelocity * damping);
                        }
                    }
                }
            } else {
                contacts.delete(pair.id);
            }
        }
    }

    Events.on(engine, 'collisionStart collisionActive', touch);
    Events.on(engine, 'collisionEnd', ({ pairs }) => {
        for (const pair of pairs) contacts.delete(pair.id);
    });

    function guide(body, id) {
        if (body.isSleeping || landing) return;
        const { angle, tilt } = geometry(id, disc, config);
        const relative = body.angle - angle * radians;
        const limit = tilt * radians;
        const excess = Math.abs(relative) - limit * 0.65;
        if (excess > 0) {
            body.torque -= body.inertia * clamp(relative * 0.0007, -0.00055, 0.00055);
        }

        if (retargeted) return;
        const spread = clamp((width / disc - 3.2) / 0.8, 0, 1);
        if (id === bornInOrder[2]) {
            const edge = -width / 2 + 0.54 * disc;
            const distance = Math.min(0, edge - body.position.x);
            body.force.x += body.mass * Math.max(distance * 0.0000028 * spread, -0.00035 * spread);
        }
        const ellipse = id === 'worldwide' ? radii(geometry(id, disc, config), body.angle) : null;
        const rightEdge = ellipse ? width / 2 - ellipse.x - 0.05 * disc : 0;
        const bands = {
            education: [-0.18 * width, 0.16 * width],
            worldwide: [(1 - spread) * 0.31 * width + spread * rightEdge, 0.5 * width],
            work: [-0.48 * width, -0.20 * width * (1 - spread) + (-width / 2 + 0.83 * disc) * spread],
            resume: [0.26 * width * (1 - spread) + (width / 2 - disc) * spread, 0.48 * width],
        }[id];
        if (!bands) return;
        const safeX = clamp(body.position.x, bands[0], bands[1]);
        body.force.x += body.mass * clamp((safeX - body.position.x) * 0.000003, -0.00032, 0.00032);
    }

    function spreadIntoFreeSpace() {
        const active = Object.values(bodies);
        if (!active.length) return;
        const leftmost = active.reduce((edge, body) => body.bounds.min.x < edge.bounds.min.x ? body : edge);
        const rightmost = active.reduce((edge, body) => body.bounds.max.x > edge.bounds.max.x ? body : edge);
        const innerWall = Math.min(width, target.width) / 2 - wallInset;
        const clearance = disc * 0.025;
        const leftGap = innerWall + leftmost.bounds.min.x - clearance;
        const rightGap = innerWall - rightmost.bounds.max.x - clearance;
        leftmost.force.x -= leftmost.mass * clamp(leftGap * 0.000009, 0, 0.00065);
        rightmost.force.x += rightmost.mass * clamp(rightGap * 0.000009, 0, 0.00065);
    }

    function advance({ spawnPieces = false } = {}) {
        time += step;
        damped = retargeted && !spawnPieces;
        engine.gravity.y = config.gravity / 1000 * (damped && !widening ? 0.72 : 1);
        if (damped && !ceiling) {
            ceiling = Bodies.rectangle(0, 0, 20000, wallThickness, wall);
            Composite.add(engine.world, ceiling);
        }

        // Only inward travel is limited, so the walls cannot step through the discs.
        width = approach(width, target.width, config.wallSpeed * step / 1000);
        adjustCollisionSizes();
        moveWalls();
        if (spawnPieces) {
            bornInOrder.forEach((id, index) => {
                if (!bodies[id] && time >= index * config.spawnDelay) spawn(id, index);
            });
        }

        for (const [id, body] of Object.entries(bodies)) {
            tuneResizeMotion(body);
            guide(body, id);
        }
        if (damped) spreadIntoFreeSpace();
        const values = Object.values(bodies);
        const before = values.map(({ position }) => ({ ...position }));
        Engine.update(engine, step);
        if (bodies.worldwide) {
            const shape = geometry('worldwide', disc, config);
            const angle = bodies.worldwide.angle;
            const fitted = clamp(angle, (shape.angle - shape.tilt) * radians, (shape.angle + shape.tilt) * radians);
            if (fitted !== angle) {
                Body.setAngle(bodies.worldwide, fitted);
                Body.setAngularVelocity(bodies.worldwide, 0);
            }
        }

        if (damped) {
            const speedLimit = widening ? 7 : 5;
            for (const body of values) {
                if (body.speed > speedLimit) Body.setSpeed(body, speedLimit);
                if (body.angularSpeed > 0.022) Body.setAngularSpeed(body, 0.022);
            }
        }
        if (damped && targetInset === 0 && collisionDiameter === targetDiameter && width === target.width &&
            values.length === pieceIds.length && values.every((body) => body.speed < 1.25)) {
            const visible = Object.fromEntries(pieceIds.map((id) => [
                id, fitPose(id, { ...bodies[id].position, angle: bodies[id].angle }, target, config, true),
            ]));
            const positions = separateVisibleContacts(visible, target, config);
            for (const [id, position] of Object.entries(positions)) Body.setPosition(bodies[id], position);
        }
        const quiet = values.length === pieceIds.length && width === target.width &&
            wallInset === targetInset && collisionDiameter === targetDiameter &&
            values.every((body, index) => {
                const { x, y } = before[index];
                const travel = Math.hypot(body.position.x - x, body.position.y - y);
                return body.isSleeping || (travel < 0.3 && body.speed < 0.27 && Math.abs(body.angularSpeed) < 0.006);
            });
        stillTime = quiet ? stillTime + step : 0;
        return stillTime >= 200;
    }

    function openWalls(nextWidth) {
        // Release the pressure at the edges without pushing the rest of the pile.
        const wall = width / 2 - wallInset;
        const released = Math.min(3, (nextWidth - width) * 0.04);
        for (const body of Object.values(bodies)) {
            if (body.bounds.max.y < -target.height) continue;
            const direction = body.position.x < 0 ? -1 : 1;
            const edge = direction < 0 ? -body.bounds.min.x : body.bounds.max.x;
            const contact = clamp(1 - (wall - edge) / (collisionDiameter * 0.08), 0, 1);
            const outwardSpeed = direction * body.velocity.x;
            const releaseSpeed = released * contact;
            if (releaseSpeed > 0 && outwardSpeed < releaseSpeed) {
                Body.setVelocity(body, { x: direction * releaseSpeed, y: body.velocity.y });
            }
        }
        width = nextWidth;
        moveWalls();
    }

    function resize(size) {
        if (size.width !== target.width) widening = size.width > target.width;
        for (const body of Object.values(bodies)) Sleeping.set(body, false);
        if (size.width > width) openWalls(size.width);

        target = size;
        engine.positionIterations = 16;
        disc = size.disc;
        targetInset = disc * collisionOverlap(size, config) / 2;
        targetDiameter = disc * (1 + collisionClearance) - 2 * targetInset;
        retargeted = true;
        stillTime = 0;
    }

    return {
        advance, resize, restore, snapshot,
        order: bornInOrder,
        get width() { return width; },
        get wallInset() { return wallInset; },
        get collisionDiameter() { return collisionDiameter; },
        dispose() {
            Events.off(engine);
            Composite.clear(engine.world, false);
            Engine.clear(engine);
        },
    };
}

export function fitPose(id, pose, size, config = defaults, keepTop = false) {
    const shape = geometry(id, size.disc, config);
    const center = shape.angle * radians;
    const limit = shape.tilt * radians;
    const angle = clamp(pose.angle, center - limit, center + limit);
    const bound = radii(shape, angle);
    const limitX = Math.max(0, size.width / 2 - bound.x);
    return {
        x: clamp(pose.x, -limitX, limitX),
        y: clamp(pose.y, keepTop ? -size.height + bound.y : -Infinity, -bound.y),
        angle,
    };
}

export function validPose(poses, size, config = defaults) {
    if (pieceIds.some((id) => !poses[id])) return false;

    const fitted = Object.fromEntries(pieceIds.map((id) => [id, fitPose(id, poses[id], size, config)]));
    const { work, education, resume, worldwide } = fitted;
    const gap = size.disc * 0.16;
    if (work.x + gap > education.x || education.x + gap > resume.x ||
        work.y + gap > education.y || resume.y + gap > education.y ||
        education.y < -size.disc * 0.49 || worldwide.x < size.disc * 0.19) return false;

    const ellipse = radii(geometry('worldwide', size.disc, config), worldwide.angle);
    if (worldwide.y + ellipse.y < -size.disc * 0.24) return false;

    const minLinkDistance = size.disc * config.linkRatio * 0.84;
    const neighbors = [[work, education], [education, resume], [work, resume]];
    if (neighbors.some(([a, b]) => Math.hypot(a.x - b.x, a.y - b.y) < minLinkDistance)) return false;

    let leftmost = 0;
    let rightmost = 0;
    for (const id of pieceIds) {
        const { x, angle } = fitted[id];
        const radius = radii(geometry(id, size.disc, config), angle).x;
        leftmost = Math.min(leftmost, x - radius);
        rightmost = Math.max(rightmost, x + radius);
    }
    const margin = Math.min(0.065 * size.width, 0.27 * size.disc);
    const edge = size.width / 2 - margin;
    if (leftmost > -edge || rightmost < edge) return false;

    return pieceIds.every((id) => {
        const { y, angle } = fitted[id];
        const shape = geometry(id, size.disc, config);
        return y - radii(shape, angle).y >= -size.height - 2;
    });
}

export function fallbackPose(size, config = defaults, discOrder = decorativeDiscs) {
    const { width, height, disc } = size;
    const halfWidth = width / disc / 2;
    const spread = clamp((width / disc - 2.15) / 1.65, 0, 1);
    const roomAbove = clamp((height / disc - 2.15) / 1.2, 0, 1);
    const slots = [
        [0.5 - halfWidth, -0.5 - (1 - spread) * 0.54, 2],
        [-0.04 - spread * Math.max(0.47, halfWidth * 0.25), -1.67 + spread * 1.17 - roomAbove * (1 - spread) * 0.44, -3],
        [0.42 + spread * Math.max(0.08, (halfWidth - 1) * 0.25), -1.36 - roomAbove * 0.16, 5],
    ];
    const layout = {
        work: [-(1 - spread) * 0.76 - spread * (halfWidth - 0.7), -1.47 + spread * 0.25, -13],
        education: [-0.25 + spread * 0.48, -config.linkRatio / 2, 13],
        resume: [(1 - spread) * 0.73 + spread * (halfWidth - 0.63), -1.79 + spread * 0.19, -10],
        worldwide: [halfWidth, 0, config.ellipseAngle],
    };
    discOrder.forEach((id, index) => { layout[id] = slots[index]; });
    const poses = Object.fromEntries(pieceIds.map((id) => {
        const [x, y, angle] = layout[id];
        return [id, fitPose(id, { x: x * disc, y: y * disc, angle: angle * radians }, size, config, true)];
    }));
    return packOpening(poses, size, config);
}

export function planDrop(size, config = defaults, random = Math.random, { landing, order } = {}) {
    const simulation = createSimulation(size, config, { random, landing, order });
    const frames = [];
    let settled = false;
    const steps = 285 + Math.ceil(Math.max(0, size.height - 950) / 16);
    for (let index = 0; index < steps; index++) {
        settled = simulation.advance({ spawnPieces: true });
        frames.push(simulation.snapshot());
        if (settled) break;
    }
    const final = frames.at(-1);
    // At the time limit, finish on a readable layout if only subpixel motion remains.
    settled ||= Object.values(final).every(({ vx, vy, spin }) => Math.hypot(vx, vy) <= 1 && Math.abs(spin) <= 0.012);
    simulation.dispose();
    return { frames, order: simulation.order, settled, valid: validPose(final, size, config) };
}
