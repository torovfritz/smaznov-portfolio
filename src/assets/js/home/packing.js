import { collisionClearance, geometry, pieceIds } from './config.js';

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

function findSeat(piece, placed, size, education) {
    const { width, height, disc } = size;
    const edge = width / 2 - piece.edgeX;
    const gap = disc * 0.165;
    const left = piece.id === 'resume' ? Math.max(-edge, education.x + gap) : -edge;
    const right = piece.id === 'work' ? Math.min(edge, education.x - gap) : edge;
    const top = -height + piece.edgeY;
    const floor = -piece.edgeY;
    const upperLink = piece.id === 'work' || piece.id === 'resume';
    const bottom = upperLink ? Math.min(floor, education.y - gap) : floor;
    if (left > right || top > bottom) return null;

    let best;
    let score = Infinity;
    const stride = disc / 18;
    const count = Math.ceil((right - left) / stride);
    const xs = [clamp(piece.pose.x, left, right), right];
    for (let index = 0; index < count; index++) xs.push(left + index * stride);
    for (const x of xs) {
        const intervals = placed.map((other) => forbiddenHeights(piece, other, x)).filter(Boolean);
        const ys = piece.id === 'education'
            ? [floor]
            : [clamp(piece.pose.y, top, bottom), bottom, top, ...intervals.flat()];
        for (const y of ys) {
            if (y < top || y > bottom || intervals.some(([low, high]) => y > low + 0.01 && y < high - 0.01)) continue;
            const cost = Math.abs(x - piece.pose.x) + 1.35 * Math.abs(y - piece.pose.y);
            if (cost < score) {
                best = { x, y, angle: piece.pose.angle };
                score = cost;
            }
        }
    }
    return best;
}

function trySeating(pieces, size) {
    const placed = [];
    for (const piece of pieces) {
        const education = placed.find(({ id }) => id === 'education')?.pose;
        const pose = piece.id === 'worldwide' ? piece.pose : findSeat(piece, placed, size, education);
        if (!pose) return null;
        placed.push({ ...piece, pose });
    }
    return Object.fromEntries(placed.map(({ id, pose }) => [id, pose]));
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

// Project contact corrections along their normals, without assigning positions to links.
export function separateVisibleContacts(poses, size, config, { passes = 3, maxTravel = 1.5, openTop = false } = {}) {
    const { width, height, disc } = size;
    const pieces = packingPieces(poses, disc, config, 1.002);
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

// Arrange the reserve opening within the same contact sizes as the live simulation.
export function packOpening(poses, size, config) {
    const { width, height, disc } = size;
    const scale = 1 + collisionClearance;
    const pieces = packingPieces(poses, disc, config, scale).map((piece) => ({
        ...piece,
        moveX: piece.id === 'worldwide' ? 0 : 1,
        moveY: piece.id === 'education' ? 0 : piece.id === 'worldwide' ? 0.4 : 1,
    }));
    const world = pieces.find(({ id }) => id === 'worldwide');
    const education = pieces.find(({ id }) => id === 'education');
    const work = pieces.find(({ id }) => id === 'work');
    const resume = pieces.find(({ id }) => id === 'resume');
    const discs = pieces.filter(({ id }) => id === 'design' || id === 'happy' || id === 'avatar')
        .sort((a, b) => a.pose.x - b.pose.x);

    for (const order of [
        [world, education, ...discs, work, resume],
        [world, education, discs[0], work, resume, ...discs.slice(1)],
        [world, education, discs[0], discs[2], work, resume, discs[1]],
        [world, discs[0], education, ...discs.slice(1), work, resume],
        [world, ...discs, education, work, resume],
    ]) {
        const seated = trySeating(order, size);
        if (seated) return seated;
    }

    // Vary the open seats before settling for a denser reserve arrangement.
    let seed = 9843;
    const variation = () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 4294967296 - 0.5;
    };
    for (let attempt = 0; attempt < 18; attempt++) {
        const trial = [world, education, ...discs, work, resume].map((piece) => {
            if (piece === world) return piece;
            return {
                ...piece,
                pose: {
                    ...piece.pose,
                    x: piece.pose.x + variation() * disc * 1.6,
                    y: piece.pose.y + variation() * disc * 1.6,
                },
            };
        });
        if (attempt % 2) [trial[3], trial[4]] = [trial[4], trial[3]];
        if (attempt % 3) [trial[1], trial[2]] = [trial[2], trial[1]];
        const seated = trySeating(trial, size);
        if (seated) return seated;
    }

    const gap = disc * 0.165;
    for (let iteration = 0; iteration < 100; iteration++) {
        let deepest = 0;
        for (const [index, a] of pieces.entries()) {
            for (let other = index + 1; other < pieces.length; other++) {
                const b = pieces[other];
                const overlap = contact(a, b);
                if (!overlap || overlap.depth < 0.05) continue;
                const { x, y, depth } = overlap;
                deepest = Math.max(depth, deepest);
                const freedom = x * x * (a.moveX + b.moveX) + y * y * (a.moveY + b.moveY);
                const travel = depth / Math.max(0.35, freedom);
                a.pose.x -= x * travel * a.moveX;
                a.pose.y -= y * travel * a.moveY;
                b.pose.x += x * travel * b.moveX;
                b.pose.y += y * travel * b.moveY;
            }
        }

        for (const { id, pose, edgeX, edgeY } of pieces) {
            const secondary = id === 'education' ? gap : 0;
            const left = -width / 2 + edgeX + secondary;
            const right = width / 2 - edgeX - secondary;
            const floor = -edgeY;
            const upperLink = id === 'work' || id === 'resume';
            pose.x = clamp(
                pose.x,
                id === 'resume' ? Math.min(right, Math.max(left, poses.education.x + gap)) : left,
                id === 'work' ? Math.max(left, Math.min(right, poses.education.x - gap)) : right,
            );
            const top = id === 'worldwide' ? Math.max(-height + edgeY, floor - 0.15 * disc) : -height + edgeY;
            pose.y = clamp(pose.y, top, upperLink ? Math.min(floor, poses.education.y - gap) : floor);
        }
        if (deepest < 0.05) break;
    }
    return poses;
}
