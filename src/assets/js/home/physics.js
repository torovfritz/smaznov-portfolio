import Matter from 'matter-js';
import { separateVisibleContacts } from './packing.js';
import { decorativeDiscs, defaults, geometry, pieceIds, pieces, step } from './config.js';

const { Bodies, Body, Composite, Engine, Events, Sleeping } = Matter;
const wallThickness = 120;
const radians = Math.PI / 180;
const ellipseVertices = 64;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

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
    let ceiling;
    Composite.add(engine.world, [left, right, floor]);

    const bodies = {};
    let { disc } = size;
    let time = elapsed;
    let stillTime = 0;
    let target = size;
    let retargeted = false;
    const bornInOrder = order ?? spawnOrder(random);
    const launchLanes = bornInOrder.map((_, index) => -0.83 + index * 1.66 / (bornInOrder.length - 1));
    for (let index = launchLanes.length - 1; index > 0; index--) {
        const other = Math.floor(random() * (index + 1));
        [launchLanes[index], launchLanes[other]] = [launchLanes[other], launchLanes[index]];
    }
    const contacts = new Map();

    function moveWalls() {
        const leftX = -target.width / 2 - wallThickness / 2;
        const rightX = target.width / 2 + wallThickness / 2;
        // Move the contact surfaces without transferring the window's velocity.
        Body.setPosition(left, { x: leftX, y: left.position.y });
        Body.setPosition(right, { x: rightX, y: right.position.y });
        Body.setPosition(floor, { x: 0, y: wallThickness / 2 });
        if (ceiling) Body.setPosition(ceiling, { x: 0, y: -target.height - wallThickness / 2 });
    }
    moveWalls();

    function setDiameter(diameter) {
        if (diameter === disc) return;
        const ratio = diameter / disc;
        for (const body of Object.values(bodies)) {
            const mass = body.mass;
            Body.scale(body, ratio, ratio);
            Body.setMass(body, mass);
        }
        disc = diameter;
    }

    function add(id, pose) {
        const shape = geometry(id, disc, config);
        const { x, y, angle, vx = 0, vy = 0, spin = 0 } = pose;
        const options = {
            label: id,
            friction: config.friction,
            frictionStatic: config.staticFriction,
            frictionAir: config.air,
            restitution: config.bounce,
            slop: 0.015,
            sleepThreshold: 40,
        };
        let body;
        if (id === 'worldwide') {
            const vertices = Array.from({ length: ellipseVertices }, (_, index) => {
                const phase = index * 2 * Math.PI / ellipseVertices;
                return {
                    x: Math.cos(phase) * shape.width / 2,
                    y: Math.sin(phase) * shape.height / 2,
                };
            });
            body = Bodies.fromVertices(x, y, [vertices], options);
        } else {
            body = Bodies.circle(x, y, shape.width / 2, options, 64);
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
        const shape = geometry(id, disc, config);
        const originAngle = id === 'worldwide' ? shape.angle : pieces[id].angle;
        const angle = (originAngle + (random() * 2 - 1) * 15) * radians;
        const bounds = radii(shape, angle);
        const edge = Math.max(0, target.width / 2 - bounds.x);
        const lane = launchLanes[index];
        const jitter = (random() * 2 - 1) * target.width * config.spawnJitter;
        add(id, {
            x: clamp(lane * edge + jitter, -edge, edge),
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

    function advance({ spawnPieces = false } = {}) {
        time += step;
        const resizing = retargeted && !spawnPieces;
        if (resizing && !ceiling) {
            ceiling = Bodies.rectangle(0, 0, 20000, wallThickness, wall);
            Composite.add(engine.world, ceiling);
        }

        moveWalls();
        if (spawnPieces) {
            bornInOrder.forEach((id, index) => {
                if (!bodies[id] && time >= index * config.spawnDelay) spawn(id, index);
            });
        }

        const values = Object.values(bodies);
        const before = values.map(({ position }) => ({ ...position }));
        Engine.update(engine, step);
        if (resizing && values.length === pieceIds.length && values.every((body) => body.speed < 1.25)) {
            const visible = Object.fromEntries(pieceIds.map((id) => [
                id, fitPose(id, { ...bodies[id].position, angle: bodies[id].angle }, target, config, true),
            ]));
            const positions = separateVisibleContacts(visible, target, config);
            for (const [id, position] of Object.entries(positions)) Body.setPosition(bodies[id], position);
        }
        const quiet = values.length === pieceIds.length &&
            values.every((body, index) => {
                const { x, y } = before[index];
                const travel = Math.hypot(body.position.x - x, body.position.y - y);
                return body.isSleeping || (travel < 0.3 && body.speed < 0.27 && Math.abs(body.angularSpeed) < 0.006);
            });
        stillTime = quiet ? stillTime + step : 0;
        return stillTime >= 200;
    }

    function resize(size, positions) {
        target = size;
        engine.positionIterations = 16;
        setDiameter(size.disc);
        moveWalls();
        for (const [id, body] of Object.entries(bodies)) {
            Sleeping.set(body, false);
            if (positions?.[id]) {
                Body.setPosition(body, positions[id]);
                Body.setAngle(body, positions[id].angle);
            }
        }
        retargeted = true;
        stillTime = 0;
    }

    return {
        advance, resize, restore, snapshot,
        order: bornInOrder,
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

export function planDrop(size, config = defaults, random = Math.random) {
    const simulation = createSimulation(size, config, { random });
    const frames = [];
    let settled = false;
    const steps = 285 + Math.ceil(Math.max(0, size.height - 950) / 16);
    for (let index = 0; index < steps; index++) {
        settled = simulation.advance({ spawnPieces: true });
        frames.push(simulation.snapshot());
        if (settled) break;
    }
    simulation.dispose();
    return { frames, order: simulation.order };
}
