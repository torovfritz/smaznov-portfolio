import { geometry, pieceIds } from './config.js';

const axes = Array.from({ length: 32 }, (_, index) => {
    const angle = index * Math.PI / 32;
    return { angle, x: Math.cos(angle), y: Math.sin(angle) };
});
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function contact(a, b) {
    const dx = b.pose.x - a.pose.x;
    const dy = b.pose.y - a.pose.y;
    if (a.round && b.round) {
        const distance = Math.hypot(dx, dy);
        const depth = a.support[0] + b.support[0] - distance;
        if (depth <= 0) return null;
        return { depth, x: distance ? dx / distance : 1, y: distance ? dy / distance : 0 };
    }

    let shallowest = Infinity;
    let normal;
    for (let index = 0; index < axes.length; index++) {
        const axis = axes[index];
        const distance = dx * axis.x + dy * axis.y;
        const depth = a.support[index] + b.support[index] - Math.abs(distance);
        if (depth <= 0) return null;
        if (depth < shallowest) {
            shallowest = depth;
            const sign = distance < 0 ? -1 : 1;
            normal = { x: axis.x * sign, y: axis.y * sign };
        }
    }
    return { ...normal, depth: shallowest };
}

function packingPieces(poses, disc, config, scale) {
    return pieceIds.filter((id) => poses[id]).map((id) => {
        const shape = geometry(id, disc, config);
        const pose = poses[id];
        const outline = axes.map(({ angle }) => {
            const relative = angle - pose.angle;
            return Math.hypot(shape.width * Math.cos(relative), shape.height * Math.sin(relative)) / 2;
        });
        return {
            id, pose,
            round: shape.width === shape.height,
            edgeX: outline[0],
            edgeY: outline[axes.length / 2],
            support: outline.map((radius) => radius * scale),
        };
    });
}

// Project contact corrections along their normals, without assigning positions to links.
export function separateVisibleContacts(poses, size, config, { passes = 3, maxTravel = 1.5, openTop = false } = {}) {
    const { width, height, disc } = size;
    const pieces = packingPieces(poses, disc, config, 1);
    for (let iteration = 0; iteration < passes; iteration++) {
        let separated = false;
        for (const [index, a] of pieces.entries()) {
            for (let other = index + 1; other < pieces.length; other++) {
                const b = pieces[other];
                const overlap = contact(a, b);
                if (!overlap || overlap.depth < 0.1) continue;
                const travel = Math.min(maxTravel, overlap.depth / 2);
                for (const [piece, direction] of [[a, -1], [b, 1]]) {
                    const { pose, edgeX, edgeY } = piece;
                    const wall = width / 2 - edgeX;
                    const top = openTop ? -Infinity : -height + edgeY;
                    pose.x = clamp(pose.x + direction * travel * overlap.x, -wall, wall);
                    pose.y = clamp(pose.y + direction * travel * overlap.y, top, -edgeY);
                }
                separated = true;
            }
        }
        if (!separated) break;
    }
    return poses;
}
