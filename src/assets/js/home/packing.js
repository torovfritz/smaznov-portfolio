import { geometry, pieces } from './config.js';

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

function forbiddenHeights(piece, placed, x) {
    const dx = x - placed.pose.x;
    if (piece.round && placed.round) {
        const radius = piece.support[0] + placed.support[0];
        if (Math.abs(dx) >= radius) return null;
        const dy = Math.sqrt(radius ** 2 - dx ** 2);
        return [placed.pose.y - dy, placed.pose.y + dy];
    }

    let lower = -Infinity;
    let upper = Infinity;
    for (const [index, axis] of axes.entries()) {
        const extent = piece.support[index] + placed.support[index];
        const projectedX = dx * axis.x;
        if (axis.y === 0) {
            if (Math.abs(projectedX) >= extent) return null;
        } else {
            lower = Math.max(lower, (-extent - projectedX) / axis.y);
            upper = Math.min(upper, (extent - projectedX) / axis.y);
            if (lower >= upper) return null;
        }
    }
    return [placed.pose.y + lower, placed.pose.y + upper];
}

function findSeat(piece, placed, size) {
    const { width, height, disc } = size;
    const edge = width / 2 - piece.edgeX;
    const top = -height + piece.edgeY;
    const floor = -piece.edgeY;
    if (edge < 0 || top > floor) return null;

    let best;
    let score = Infinity;
    const stride = disc / 18;
    const xs = [clamp(piece.pose.x, -edge, edge), edge];
    for (let x = -edge; x < edge; x += stride) xs.push(x);
    for (const x of xs) {
        const intervals = placed.map((other) => forbiddenHeights(piece, other, x)).filter(Boolean);
        for (const y of [clamp(piece.pose.y, top, floor), floor, top, ...intervals.flat()]) {
            if (y < top || y > floor || intervals.some(([low, high]) => y > low + 0.01 && y < high - 0.01)) continue;
            const cost = Math.abs(x - piece.pose.x) + 1.35 * Math.abs(y - piece.pose.y);
            if (cost < score) {
                best = { x, y, angle: piece.pose.angle };
                score = cost;
            }
        }
    }
    return best;
}

function packingPieces(poses, disc, config, scale) {
    return Object.keys(pieces).filter((id) => poses[id]).map((id) => {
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

function deepestContact(pieces) {
    let deepest = 0;
    for (const [index, a] of pieces.entries()) {
        for (let other = index + 1; other < pieces.length; other++) {
            deepest = Math.max(deepest, contact(a, pieces[other])?.depth ?? 0);
        }
    }
    return deepest;
}

export function visibleIntersection(poses, size, config) {
    return deepestContact(packingPieces(poses, size.disc, config, 1));
}

export function packAbove(poses, disc, config, clearance) {
    const pieces = packingPieces(poses, disc, config, clearance);
    pieces.sort((a, b) => (b.pose.y + b.edgeY) - (a.pose.y + a.edgeY));
    const placed = [];

    for (const piece of pieces) {
        const { x, angle } = piece.pose;
        let { y } = piece.pose;
        const intervals = placed.map((other) => forbiddenHeights(piece, other, x)).filter(Boolean);
        // Keep the lane and lift the piece only as far as the contacts require.
        intervals.sort((a, b) => b[1] - a[1]);
        for (const [low, high] of intervals) {
            if (y > low && y < high) y = low;
        }
        placed.push({ ...piece, pose: { x, y, angle } });
    }

    return Object.fromEntries(placed.map(({ id, pose }) => [id, pose]));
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

// A reserve placement follows the incoming positions. All pieces use the same rules.
export function packNearby(poses, size, config) {
    const pieces = packingPieces(poses, size.disc, config, 1);
    const byHeight = [...pieces].sort((a, b) => b.pose.y - a.pose.y);
    const byWidth = [...pieces].sort((a, b) => b.edgeX - a.edgeX);
    for (const order of [byHeight, byWidth, [...byHeight].reverse()]) {
        const placed = [];
        for (const piece of order) {
            const pose = findSeat(piece, placed, size);
            if (!pose) break;
            placed.push({ ...piece, pose });
        }
        if (placed.length !== pieces.length || deepestContact(placed) > 0.15) continue;
        return Object.fromEntries(placed.map(({ id, pose }) => [id, pose]));
    }
    return null;
}
