import Matter from 'matter-js';
import { defaults, geometry, pieceIds, pieces, step, surprisePieceIds } from './config.js';
import { packAbove } from './packing.js';
import { createImpactDeformation } from './squash.js';

const { Bodies, Body, Composite, Engine, Query, Sleeping } = Matter;
const wallThickness = 120;
const radians = Math.PI / 180;
const substeps = 3;
const ellipseVertices = 64;
const coverRadius = 1 / Math.cos(Math.PI / ellipseVertices);
const emojiColumns = 5;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

// Horizontal lane between the walls and the bottom edge's height in disc diameters.
const launchLayout = {
    design: { lane: -1, height: 0.25 },
    work: { lane: -0.52, height: 0.93 },
    happy: { lane: -0.36, height: 0.005 },
    avatar: { lane: 0.06, height: 0.76 },
    education: { lane: 0.19, height: 0.01 },
    resume: { lane: 0.57, height: 1.09 },
    worldwide: { lane: 1, height: 0 },
    ...Object.fromEntries(surprisePieceIds.map((id, index) => [id, {
        lane: (index % emojiColumns) * 2 / (emojiColumns - 1) - 1,
        height: Math.floor(index / emojiColumns) * 0.85,
    }])),
};

export function radii(shape, angle) {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    return {
        x: Math.hypot(shape.width * cos, shape.height * sin) / 2,
        y: Math.hypot(shape.width * sin, shape.height * cos) / 2,
    };
}

export function launchPoses({ width, disc }, config, { random = () => 0.5, ids = pieceIds, shuffle = false } = {}) {
    const slots = ids.map((id) => launchLayout[id]);
    if (shuffle) {
        for (let index = slots.length - 1; index > 0; index--) {
            const other = Math.floor(random() * (index + 1));
            [slots[index], slots[other]] = [slots[other], slots[index]];
        }
    }

    return Object.fromEntries(ids.map((id, index) => {
        const shape = geometry(id, disc, config);
        const originAngle = id === 'worldwide' ? shape.angle : pieces[id].angle;
        const angle = (originAngle + (random() * 2 - 1) * 4) * radians;
        const bounds = radii(shape, angle);
        const edge = Math.max(0, width / 2 - bounds.x * coverRadius);
        const { lane, height } = slots[index];
        const jitter = (random() * 2 - 1) * width * config.spawnJitter;
        return [id, {
            x: clamp(lane * edge + jitter, -edge, edge),
            y: -bounds.y - height * disc,
            angle,
            spin: (random() * 2 - 1) * config.spin / 60,
        }];
    }));
}

export function createSimulation(size, config = defaults, { random = Math.random, ids = pieceIds } = {}) {
    const engine = Engine.create({ enableSleeping: true, positionIterations: 12, velocityIterations: 6 });
    const squash = createImpactDeformation(engine, config);
    engine.gravity.y = config.gravity / 1000;
    const wall = { isStatic: true, friction: config.friction };
    const left = Bodies.rectangle(0, -1800, wallThickness, 4200, wall);
    const right = Bodies.rectangle(0, -1800, wallThickness, 4200, wall);
    const floor = Bodies.rectangle(0, 0, 20000, wallThickness, wall);
    Composite.add(engine.world, [left, right, floor]);
    let ceiling;
    let resized = false;

    const bodies = {};
    let { disc } = size;
    let stillTime = 0;
    let target = size;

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

    function createBody(id, pose) {
        const shape = geometry(id, disc, config);
        const { x, y, angle, vx = 0, vy = 0, spin = 0 } = pose;
        const options = {
            label: id,
            friction: config.friction,
            frictionStatic: config.staticFriction,
            frictionAir: config.air,
            restitution: config.bounce,
            // Matter scales this tolerance by the fraction of a frame per update.
            slop: config.compression * substeps,
            sleepThreshold: 40,
        };
        let body;
        if (id === 'worldwide') {
            const vertices = Array.from({ length: ellipseVertices }, (_, index) => {
                const phase = index * 2 * Math.PI / ellipseVertices;
                return {
                    x: Math.cos(phase) * shape.width * coverRadius / 2,
                    y: Math.sin(phase) * shape.height * coverRadius / 2,
                };
            });
            body = Bodies.fromVertices(x, y, [vertices], options);
        } else {
            body = Bodies.polygon(x, y, ellipseVertices, shape.width * coverRadius / 2, options);
        }
        Body.setMass(body, shape.mass);
        squash.register(body, disc);
        Body.setAngle(body, angle);
        Body.setVelocity(body, { x: vx, y: vy });
        Body.setAngularVelocity(body, spin);
        return body;
    }

    function add(body) {
        bodies[body.label] = body;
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
                deformation: squash.matrix(body),
            };
        }
        return poses;
    }

    function restore(poses) {
        for (const [id, pose] of Object.entries(poses)) add(createBody(id, pose));
    }

    function releasePieces() {
        const preferred = launchPoses(target, config, { random, ids, shuffle: ids === surprisePieceIds });
        const staged = packAbove(preferred, disc, config, 1.005);
        // Begin partway through the offscreen fall so the group enters in quick succession.
        const vy = Math.sqrt(2 * config.gravity * target.height * config.entryDrop) * step / 1000;
        const lowest = Math.max(...Object.entries(staged).map(([id, pose]) =>
            pose.y + radii(geometry(id, disc, config), pose.angle).y * coverRadius,
        ));
        const launchEdge = -target.height - vy - 4 - lowest;
        // Check the actual collision shapes while staging, before the first physics step.
        for (const [id, pose] of Object.entries(staged)) {
            const body = createBody(id, { ...pose, y: pose.y + launchEdge, vy, spin: preferred[id].spin });
            const others = Object.values(bodies);
            if (Query.collides(body, others).length) {
                const top = Math.min(...others.map((other) => other.bounds.min.y));
                Body.setPosition(body, { x: pose.x, y: body.position.y + top - body.bounds.max.y - 1 });
            }
            add(body);
        }
    }

    function closeTop() {
        if (!ceiling) {
            ceiling = Bodies.rectangle(0, 0, 20000, wallThickness, wall);
            Composite.add(engine.world, ceiling);
        }
    }

    function setGravity(direction) {
        if (direction) closeTop();
        const { x, y } = direction ?? { x: 0, y: 1 };
        const gravityX = x * config.gravity / 1000;
        const gravityY = y * config.gravity / 1000;
        if (engine.gravity.x === gravityX && engine.gravity.y === gravityY) return;
        engine.gravity.x = gravityX;
        engine.gravity.y = gravityY;
        for (const body of Object.values(bodies)) {
            if (body.isSleeping) Sleeping.set(body, false);
        }
        stillTime = 0;
    }

    function advance({ spawnPieces = false } = {}) {
        if (resized && !spawnPieces) closeTop();
        moveWalls();
        if (spawnPieces && !Object.keys(bodies).length) releasePieces();

        const values = Object.values(bodies);
        const before = values.map(({ position }) => ({ ...position }));
        for (let index = 0; index < substeps; index++) {
            squash.update(disc);
            Engine.update(engine, step / substeps);
        }
        const quiet = !squash.active && values.length === ids.length &&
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
        resized = true;
        engine.positionIterations = 16;
        setDiameter(size.disc);
        moveWalls();
        for (const [id, body] of Object.entries(bodies)) {
            Sleeping.set(body, false);
            if (positions?.[id]) {
                Body.setPosition(body, positions[id]);
                Body.setAngle(body, positions[id].angle);
                Body.setVelocity(body, { x: positions[id].vx, y: positions[id].vy });
            }
        }
        stillTime = 0;
    }

    return {
        advance, resize, restore, setGravity, snapshot,
        dispose() {
            Composite.clear(engine.world, false);
            Engine.clear(engine);
        },
    };
}

export function fitPose(id, pose, size, config = defaults, keepTop = false) {
    const shape = geometry(id, size.disc, config);
    const { angle } = pose;
    const bound = radii(shape, angle);
    const limitX = Math.max(0, size.width / 2 - bound.x);
    return {
        x: clamp(pose.x, -limitX, limitX),
        y: clamp(pose.y, keepTop ? -size.height + bound.y : -Infinity, -bound.y),
        angle,
    };
}

export function planDrop(size, config = defaults, random = Math.random, ids = pieceIds) {
    const simulation = createSimulation(size, config, { random, ids });
    const frames = [];
    let settled = false;
    const steps = 285 + Math.ceil(Math.max(0, size.height - 950) / 16);
    for (let index = 0; index < steps; index++) {
        settled = simulation.advance({ spawnPieces: true });
        frames.push(simulation.snapshot());
        if (settled) break;
    }
    simulation.dispose();
    return { frames };
}
