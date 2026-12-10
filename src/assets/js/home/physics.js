import Matter from 'matter-js';
import { collisionOverlap, decorativeDiscs, defaults, geometry, pieceIds, pieces, step } from './config.js';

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

export function createSimulation(size, config = defaults, { random = Math.random, order, elapsed = 0 } = {}) {
    const engine = Engine.create({ enableSleeping: true, positionIterations: 8, velocityIterations: 6 });
    engine.gravity.y = config.gravity / 1000;
    const wall = { isStatic: true, friction: config.friction };
    const left = Bodies.rectangle(0, -1800, wallThickness, 4200, wall);
    const right = Bodies.rectangle(0, -1800, wallThickness, 4200, wall);
    const floor = Bodies.rectangle(0, 0, 20000, wallThickness, wall);
    Composite.add(engine.world, [left, right, floor]);

    const bodies = {};
    let width = Math.min(size.width, 4.24 * size.disc);
    let disc = size.disc;
    let overlap = collisionOverlap(size, config);
    let time = elapsed;
    let stillTime = 0;
    let target = size;
    let outwardDisc;
    const bornInOrder = order ?? spawnOrder(random);
    const contacts = new Map();

    function moveWalls() {
        const inset = disc * overlap / 2;
        const leftX = -width / 2 - wallThickness / 2 + inset;
        const rightX = width / 2 + wallThickness / 2 - inset;
        Body.setPosition(left, { x: leftX, y: left.position.y }, true);
        Body.setPosition(right, { x: rightX, y: right.position.y }, true);
        Body.setPosition(floor, { x: 0, y: wallThickness / 2 - inset }, true);
    }
    moveWalls();

    function add(id, pose) {
        const shape = geometry(id, disc, config);
        const scale = 1 - overlap;
        const { x, y, angle, vx = 0, vy = 0, spin = 0 } = pose;
        const options = {
            label: id,
            friction: config.friction,
            frictionStatic: config.staticFriction,
            frictionAir: config.air,
            restitution: config.bounce,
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
        Body.setMass(body, shape.mass);
        Body.setAngle(body, angle);
        Body.setVelocity(body, { x: vx, y: vy });
        Body.setAngularVelocity(body, spin);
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
        const usableWidth = Math.min(width, 4.12 * disc);
        const jitter = (random() * 2 - 1) * width * config.spawnJitter;
        const origin = { education: width / disc < 3.05 ? -0.16 : 0.05, worldwide: 0.45, work: -0.25, resume: 0.38 }[id]
            ?? [-0.38, -0.15, 0.13][index - 2];
        const shape = geometry(id, disc, config);
        const angle = ((id === 'worldwide' ? shape.angle : pieces[id].angle) + (random() * 2 - 1) * Math.min(shape.tilt * 0.60, 16)) * radians;
        const bounds = radii(shape, angle);
        add(id, {
            x: clamp(origin * usableWidth + jitter, -width / 2 + bounds.x, width / 2 - bounds.x),
            y: -target.height - bounds.y - 4,
            angle,
            vx: (random() - 0.5) * 0.45,
            spin: (random() * 2 - 1) * config.spin / 60,
        });
    }

    function touch(event) {
        for (const pair of event.pairs) {
            const speed = collisionSpeed(pair);
            pair.restitution = config.bounce * clamp((speed - 1) / 6, 0, 1);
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
        if (body.isSleeping) return;
        const { angle, tilt } = geometry(id, disc, config);
        const relative = body.angle - angle * radians;
        const limit = tilt * radians;
        const excess = Math.abs(relative) - limit * 0.65;
        if (excess > 0) {
            body.torque -= body.inertia * clamp(relative * 0.0007, -0.00055, 0.00055);
        }

        const bands = {
            education: [-0.18, 0.16],
            worldwide: [0.31, 0.45],
            work: [-0.33, -0.20],
            resume: [0.26, 0.42],
        }[id];
        const guideWidth = Math.min(width, disc * 4.12);
        if (id === outwardDisc) {
            const distance = Math.min(0, -0.32 * guideWidth - body.position.x);
            body.force.x += body.mass * Math.max(distance * 0.0000014, -0.00014);
        }
        if (!bands) return;
        const safeX = clamp(body.position.x, bands[0] * guideWidth, bands[1] * guideWidth);
        body.force.x += body.mass * clamp((safeX - body.position.x) * 0.000003, -0.00032, 0.00032);
    }

    function advance({ spawnPieces = false } = {}) {
        time += step;
        const targetWidth = Math.min(target.width, 4.24 * target.disc);
        width = approach(width, targetWidth, config.wallSpeed * step / 1000);
        moveWalls();
        if (spawnPieces) {
            bornInOrder.forEach((id, index) => {
                if (!bodies[id] && time >= index * config.spawnDelay) spawn(id, index);
            });
        }

        for (const [id, body] of Object.entries(bodies)) guide(body, id);
        Engine.update(engine, step);

        const values = Object.values(bodies);
        const quiet = values.length === pieceIds.length && width === targetWidth &&
            values.every((body) => body.isSleeping ||
                (body.speed < 0.27 && Math.abs(body.angularSpeed) < 0.006));
        stillTime = quiet ? stillTime + step : 0;
        return stillTime >= 200;
    }

    function resize(size) {
        if (size.width > target.width) {
            const discs = decorativeDiscs.filter((id) => bodies[id]);
            outwardDisc = discs.reduce((leftmost, id) => {
                return !leftmost || bodies[id].position.x < bodies[leftmost].position.x ? id : leftmost;
            }, undefined);
        } else if (size.width < target.width) {
            outwardDisc = undefined;
        }
        target = size;
        stillTime = 0;
        const nextOverlap = collisionOverlap(size, config);
        if (size.disc !== disc || overlap !== nextOverlap) {
            const poses = snapshot();
            for (const [id, body] of Object.entries(bodies)) {
                Composite.remove(engine.world, body);
                delete bodies[id];
            }
            Engine.clear(engine);
            contacts.clear();
            disc = size.disc;
            overlap = nextOverlap;
            // Keep each center and its velocity through the size change. The contact
            // solver separates the new collision shapes on the following steps.
            restore(poses);
        }
        for (const body of Object.values(bodies)) Sleeping.set(body, false);
    }

    return {
        advance, resize, restore, snapshot,
        order: bornInOrder,
        get width() { return width; },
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

    return pieceIds.every((id) => {
        const { y, angle } = fitted[id];
        const shape = geometry(id, size.disc, config);
        return y - radii(shape, angle).y >= -size.height - 2;
    });
}

export function fallbackPose(size, config = defaults, discOrder = decorativeDiscs) {
    const { width, height, disc } = size;
    const spread = clamp((width / disc - 2.15) / 1.65, 0, 1);
    const roomAbove = clamp((height / disc - 2.15) / 1.2, 0, 1);
    const slots = [
        [-0.5 - spread * 0.95, -0.5 - (1 - spread) * 0.54, 2],
        [-0.04 - spread * 0.47, -1.67 + spread * 1.17 - roomAbove * (1 - spread) * 0.44, -3],
        [0.42 + spread * 0.08, -1.36 - roomAbove * 0.16, 5],
    ];
    const layout = {
        work: [-0.76 - spread * 0.38, -1.47 + spread * 0.25, -13],
        education: [-0.25 + spread * 0.48, -config.linkRatio / 2, 13],
        resume: [0.73 + spread * 0.66, -1.79 + spread * 0.19, -10],
        worldwide: [Math.min(width / disc / 2, 1.34 + (1 - spread) * 0.05), 0, config.ellipseAngle],
    };
    discOrder.forEach((id, index) => { layout[id] = slots[index]; });
    return Object.fromEntries(pieceIds.map((id) => {
        const [x, y, angle] = layout[id];
        return [id, fitPose(id, { x: x * disc, y: y * disc, angle: angle * radians }, size, config, true)];
    }));
}

export function planDrop(size, config = defaults, random = Math.random) {
    const simulation = createSimulation(size, config, { random });
    const frames = [];
    let settled = false;
    for (let index = 0; index < 285; index++) {
        settled = simulation.advance({ spawnPieces: true });
        frames.push(simulation.snapshot());
        if (settled) break;
    }
    const { order } = simulation;
    simulation.dispose();
    return { frames, order, settled, valid: validPose(frames.at(-1), size, config) };
}
