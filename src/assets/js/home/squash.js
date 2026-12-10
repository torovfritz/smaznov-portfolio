import Matter from 'matter-js';
import { geometry } from './config.js';

const { Body, Bounds, Events, Vertices } = Matter;
const recoveryTime = 165;

export const flatDeformation = [1, 0, 0, 1, 0, 0];

function deformation(shape, x, y, amount) {
    const rx = shape.width / 2;
    const ry = shape.height / 2;
    const radius = Math.hypot(rx * x, ry * y);
    const px = rx ** 2 * x / radius;
    const py = ry ** 2 * y / radius;
    const lateral = Math.sqrt(1 - amount);
    const axial = (1 - amount - lateral) / radius;

    // Keep the contact point in place and the compressed ellipse inside its original outline.
    return [lateral + axial * px * x, axial * py * x, axial * px * y, lateral + axial * py * y,
        amount * px, amount * py];
}

export function createImpactDeformation(engine, config) {
    const hulls = new WeakMap();
    const impacts = new Map();

    function remaining(impact, now) {
        return impact.amount * Math.max(0, 1 - (now - impact.time) / recoveryTime) ** 2;
    }

    function record(body, other, x, y, closingSpeed) {
        const hull = hulls.get(body);
        if (!hull) return;
        const speed = closingSpeed * body.inverseMass / (body.inverseMass + other.inverseMass);
        const amount = config.rubberness * 0.34 * (1 - Math.exp(-Math.max(0, speed - 2) / 20));
        const now = engine.timing.timestamp;
        const previous = impacts.get(body);
        if (amount < 0.002 || (previous && remaining(previous, now) >= amount)) return;
        impacts.set(body, { x, y, amount, time: now });
    }

    if (config.rubberness > 0) {
        Events.on(engine, 'collisionStart', ({ pairs }) => {
            for (const { collision: { bodyA, bodyB, normal } } of pairs) {
                const a = Body.getVelocity(bodyA);
                const b = Body.getVelocity(bodyB);
                const closing = (b.x - a.x) * normal.x + (b.y - a.y) * normal.y;
                record(bodyA, bodyB, -normal.x, -normal.y, closing);
                record(bodyB, bodyA, normal.x, normal.y, closing);
            }
        });
    }

    function register(body, disc) {
        if (!(config.rubberness > 0)) return;
        hulls.set(body, { disc, points: body.vertices.map(({ x, y }) => ({
            x: x - body.position.x, y: y - body.position.y,
        })) });
    }

    function update(disc) {
        const now = engine.timing.timestamp;
        for (const [body, impact] of impacts) {
            const hull = hulls.get(body);
            const amount = remaining(impact, now);
            const cos = Math.cos(body.angle);
            const sin = Math.sin(body.angle);
            const x = impact.x * cos + impact.y * sin;
            const y = impact.y * cos - impact.x * sin;
            const matrix = amount > 0.001 ? deformation(geometry(body.label, disc, config), x, y, amount) : flatDeformation;
            const [a, b, c, d, tx, ty] = matrix;
            const ratio = disc / hull.disc;
            const vertices = hull.points.map((point) => {
                const localX = (a * point.x + c * point.y) * ratio;
                const localY = (b * point.x + d * point.y) * ratio;
                return { x: localX * cos - localY * sin, y: localX * sin + localY * cos };
            });

            const { mass, inertia } = body;
            Body.setVertices(body, vertices);
            Body.setMass(body, mass);
            Body.setInertia(body, inertia);
            Vertices.translate(body.vertices, { x: tx * cos - ty * sin, y: tx * sin + ty * cos });
            Bounds.update(body.bounds, body.vertices, body.velocity);

            hull.matrix = amount > 0.001 ? matrix : undefined;
            if (!hull.matrix) impacts.delete(body);
        }
    }

    return {
        register,
        update,
        matrix: (body) => hulls.get(body)?.matrix,
        get active() { return impacts.size > 0; },
    };
}
