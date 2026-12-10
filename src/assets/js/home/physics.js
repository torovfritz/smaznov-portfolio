import Matter from 'matter-js';
import { decorativeDiscs, defaults, geometry, pieceIds, pieces, step } from './config.js';
import { packNearby } from './packing.js';

const { Bodies, Body, Composite, Engine, Query, Sleeping } = Matter;
const wallThickness = 120;
const radians = Math.PI / 180;
const substeps = 3;
const ellipseVertices = 64;
const coverRadius = 1 / Math.cos(Math.PI / ellipseVertices);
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

export function createSimulation(size, config = defaults, { random = Math.random } = {}) {
    const engine = Engine.create({ enableSleeping: true, positionIterations: 12, velocityIterations: 6 });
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
    const bornInOrder = spawnOrder(random);
    const launchLanes = bornInOrder.map((_, index) => -0.83 + index * 1.66 / (bornInOrder.length - 1));
    for (let index = launchLanes.length - 1; index > 0; index--) {
        const other = Math.floor(random() * (index + 1));
        [launchLanes[index], launchLanes[other]] = [launchLanes[other], launchLanes[index]];
    }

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
            };
        }
        return poses;
    }

    function restore(poses) {
        for (const [id, pose] of Object.entries(poses)) add(createBody(id, pose));
    }

    function launchPose(id, index) {
        const shape = geometry(id, disc, config);
        const originAngle = id === 'worldwide' ? shape.angle : pieces[id].angle;
        const angle = (originAngle + (random() * 2 - 1) * 15) * radians;
        const bounds = radii(shape, angle);
        const edge = Math.max(0, target.width / 2 - bounds.x * coverRadius);
        const lane = launchLanes[index];
        const jitter = (random() * 2 - 1) * target.width * config.spawnJitter;
        return {
            x: clamp(lane * edge + jitter, -edge, edge),
            y: -bounds.y,
            angle,
            spin: (random() * 2 - 1) * config.spin / 60,
        };
    }

    function releasePieces() {
        const preferred = Object.fromEntries(bornInOrder.map((id, index) => [id, launchPose(id, index)]));
        const height = bornInOrder.reduce((sum, id) => sum + geometry(id, disc, config).width, 0) * 2;
        const staged = packNearby(preferred, { width: target.width / coverRadius, height, disc }, config, 1.005);
        // Begin partway through the offscreen fall so the group enters in quick succession.
        const vy = Math.sqrt(2 * config.gravity * target.height * config.entryDrop) * step / 1000;
        const launchEdge = -target.height - vy - 4;
        // Check the actual collision shapes while staging, before the first physics step.
        for (const id of bornInOrder) {
            const pose = staged?.[id] ?? preferred[id];
            const body = createBody(id, { ...pose, y: pose.y + launchEdge, vy, spin: preferred[id].spin });
            const others = Object.values(bodies);
            if (Query.collides(body, others).length) {
                const top = Math.min(...others.map((other) => other.bounds.min.y));
                Body.setPosition(body, { x: pose.x, y: body.position.y + top - body.bounds.max.y - 1 });
            }
            add(body);
        }
    }

    function advance({ spawnPieces = false } = {}) {
        if (resized && !spawnPieces && !ceiling) {
            ceiling = Bodies.rectangle(0, 0, 20000, wallThickness, wall);
            Composite.add(engine.world, ceiling);
        }
        moveWalls();
        if (spawnPieces && !Object.keys(bodies).length) releasePieces();

        const values = Object.values(bodies);
        const before = values.map(({ position }) => ({ ...position }));
        for (let index = 0; index < substeps; index++) Engine.update(engine, step / substeps);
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
        advance, resize, restore, snapshot,
        order: bornInOrder,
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
