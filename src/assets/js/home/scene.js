import { collisionOverlap, defaults, decorativeDiscs, geometry, pieceIds, sceneSize, step } from './config.js';
import { createSimulation, fallbackPose, fitPose, planDrop, validPose } from './physics.js';

const storageKey = 'portfolio.homeComposition';
const version = 1;
const maxAttempts = 8;
const maxLiveFrames = 270;
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

function readScene() {
    try {
        const stored = JSON.parse(sessionStorage.getItem(storageKey));
        if (stored?.version !== version) return null;
        const { size, poses } = stored;
        if (['width', 'height', 'disc'].some((key) => !Number.isFinite(size[key]) || size[key] <= 0)) return null;
        if (!pieceIds.every((id) => ['x', 'y', 'angle'].every((key) => Number.isFinite(poses[id]?.[key])))) return null;
        return validPose(poses, size) ? stored : null;
    } catch {
        return null;
    }
}

function saveScene(poses, size) {
    try {
        const visible = Object.fromEntries(pieceIds.map((id) => [id, fitPose(id, poses[id], size, defaults, true)]));
        sessionStorage.setItem(storageKey, JSON.stringify({ version, size, poses: visible }));
    } catch {
        // The composition also works with storage disabled.
    }
}

function seededRandom(seed) {
    return () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 4294967296;
    };
}

function interpolate(a, b, fraction) {
    return {
        x: a.x + (b.x - a.x) * fraction,
        y: a.y + (b.y - a.y) * fraction,
        angle: a.angle + (b.angle - a.angle) * fraction,
    };
}

function recoveryPose(positions, size, config) {
    const safe = fallbackPose(size, config);
    const fitted = Object.fromEntries(pieceIds.map((id) => [
        id, positions[id] ? fitPose(id, positions[id], size, config, true) : safe[id],
    ]));
    const links = ['work', 'education', 'resume', 'worldwide'];
    // Keep the decorative discs where the collisions left them when fixing
    // the navigation is enough to recover the composition.
    const adjusted = { ...fitted };
    for (const id of links) adjusted[id] = safe[id];
    if (validPose(adjusted, size, config)) {
        const crowded = decorativeDiscs.some((id) => links.some((link) => {
            const a = adjusted[id];
            const b = adjusted[link];
            return Math.hypot(a.x - b.x, a.y - b.y) < size.disc * 0.45;
        }));
        if (!crowded) return adjusted;
    }

    const remaining = [...decorativeDiscs];
    const order = decorativeDiscs.map((slot) => {
        const anchor = safe[slot];
        const distances = remaining.map((id) => Math.hypot(fitted[id].x - anchor.x, fitted[id].y - anchor.y));
        return remaining.splice(distances.indexOf(Math.min(...distances)), 1)[0];
    });
    return fallbackPose(size, config, order);
}

export function mountHomeScene(scene, { playground = false } = {}) {
    const elements = Object.fromEntries([...scene.querySelectorAll('[data-piece]')].map((element) => [element.dataset.piece, element]));
    const pieces = Object.entries(elements);
    let config = { ...defaults };
    let seed = Math.floor(Math.random() * 4294967296);
    let size;
    let poses = {};
    let accepted;
    let frame = 0;
    let live;
    let playback;
    let opening = false;
    let ticking = false;
    let destroyed = false;
    let debug = { bounds: false, shapes: false, order: false, speed: 1 };

    function measure() {
        return sceneSize(Math.max(1, scene.clientWidth), Math.max(1, scene.clientHeight), config);
    }

    function draw(positions, { fitTop = false } = {}) {
        for (const [id, element] of pieces) {
            const pose = positions[id];
            element.hidden = !pose;
            if (!pose) continue;
            const shape = geometry(id, size.disc, config);
            const { x, y, angle } = fitPose(id, pose, size, config, fitTop);
            element.style.setProperty('--width', `${shape.width}px`);
            element.style.setProperty('--height', `${shape.height}px`);
            element.style.setProperty('--x', `${x}px`);
            element.style.setProperty('--y', `${y}px`);
            element.style.setProperty('--angle', `${angle}rad`);
        }
        if (playground) {
            const inset = live?.simulation.wallInset ?? collisionOverlap(size, config) * size.disc / 2;
            const width = live?.simulation.width ?? size.width;
            const collisionDiameter = live?.simulation.collisionDiameter ?? size.disc - 2 * inset;
            const collisionInset = (1 - collisionDiameter / size.disc) * 50;
            scene.style.setProperty('--arena-width', `${width - 2 * inset}px`);
            scene.style.setProperty('--floor-offset', `${inset}px`);
            scene.style.setProperty('--collision-inset', `${collisionInset}%`);
        }
    }

    function stop() {
        cancelAnimationFrame(frame);
        ticking = false;
        live?.simulation.dispose();
        live = null;
        playback = null;
    }

    function remember(positions, dimensions) {
        accepted = { poses: positions, size: dimensions };
        if (!playground) saveScene(positions, dimensions);
    }

    function settle(positions) {
        stop();
        opening = false;
        scene.dataset.motion = 'settled';
        poses = positions;
        draw(poses, { fitTop: true });
        if (config.validate) remember(poses, size);
    }

    function startFrame(callback) {
        ticking = true;
        frame = requestAnimationFrame(callback);
    }

    function fall(confirmation) {
        const { frames, order } = confirmation;
        let last;
        playback = { elapsed: 0, order };
        remember(frames.at(-1), size);
        scene.dataset.motion = 'falling';

        function play(now) {
            playback.elapsed += Math.min(50, now - (last ?? now)) * debug.speed;
            last = now;
            const { elapsed } = playback;
            const index = Math.floor(elapsed / step);
            if (index >= frames.length - 1) {
                settle(frames.at(-1));
                return;
            }
            const fraction = elapsed / step - index;
            poses = Object.fromEntries(Object.entries(frames[index]).map(([id, pose]) => [
                id, { ...pose, ...interpolate(pose, frames[index + 1][id], fraction) },
            ]));
            draw(poses);
            startFrame(play);
        }
        startFrame(play);
    }

    function initialDrop() {
        stop();
        opening = true;
        scene.dataset.motion = 'falling';
        poses = {};
        draw(poses);
        let attempts = 0;
        const random = seededRandom(seed);

        function attempt() {
            const candidate = planDrop(size, config, random);
            if (candidate.settled && (candidate.valid || !config.validate)) {
                fall(candidate);
            } else if (++attempts < maxAttempts) {
                startFrame(attempt);
            } else {
                const order = candidate.order.filter((id) => decorativeDiscs.includes(id));
                settle(fallbackPose(size, config, order));
            }
        }
        startFrame(attempt);
    }

    function recover() {
        // Extreme resizes can leave a navigation disc on the wrong side of a pile.
        // Settle into a readable arrangement without repeating the entrance.
        const from = poses;
        const to = recoveryPose(from, size, config);
        let start;
        function glide(now) {
            start ??= now;
            const progress = Math.min(1, (now - start) / 500);
            if (progress === 1) {
                settle(to);
                return;
            }
            const ease = progress * progress * (3 - 2 * progress);
            poses = Object.fromEntries(pieceIds.map((id) => [
                id, interpolate(from[id] ?? to[id], to[id], ease),
            ]));
            draw(poses);
            startFrame(glide);
        }
        stop();
        startFrame(glide);
    }

    function relayout(oldSize, from = poses) {
        if (reduceMotion.matches) {
            settle(fallbackPose(size, config));
            return;
        }

        scene.dataset.motion = opening ? 'falling' : 'resizing';
        if (live) {
            live.simulation.resize(size);
            live.frames = 0;
            draw(poses);
            return;
        }

        const progress = playback ?? { elapsed: 0 };
        stop();
        const simulation = createSimulation(oldSize, config, progress);
        const current = opening ? from : Object.fromEntries(Object.entries(from).map(([id, pose]) => [
            id, fitPose(id, pose, oldSize, config, true),
        ]));
        simulation.restore(current);
        simulation.resize(size);
        live = { simulation, frames: 0 };
        let last;
        let accumulated = 0;
        let previous = current;
        let latest = current;

        function tick(now) {
            accumulated += Math.min(50, now - (last ?? now)) * debug.speed;
            last = now;
            let quiet = false;
            while (accumulated >= step) {
                previous = latest;
                quiet = simulation.advance({ spawnPieces: opening });
                latest = simulation.snapshot();
                live.frames++;
                accumulated -= step;
                if (quiet) break;
            }
            poses = Object.fromEntries(Object.entries(latest).map(([id, pose]) => [
                id, interpolate(previous[id] ?? pose, pose, Math.min(1, accumulated / step)),
            ]));
            draw(poses);
            if (quiet || live.frames >= maxLiveFrames) {
                if (!config.validate || validPose(latest, size, config)) settle(latest);
                else recover();
                return;
            }
            startFrame(tick);
        }
        draw(from);
        startFrame(tick);
    }

    function onResize() {
        const next = measure();
        if (next.width === size.width && next.height === size.height && next.disc === size.disc) return;
        const previous = size;
        size = next;
        if (reduceMotion.matches) settle(fallbackPose(size, config));
        else if (opening && !Object.keys(poses).length) initialDrop();
        else relayout(previous);
    }

    function onMotionChange() {
        if (reduceMotion.matches && ticking) settle(fallbackPose(size, config));
    }

    size = measure();
    const stored = playground ? null : readScene();
    if (stored) {
        accepted = stored;
        poses = stored.poses;
        if (stored.size.width === size.width && stored.size.height === size.height && stored.size.disc === size.disc) {
            settle(poses);
        } else {
            relayout(stored.size, poses);
        }
    } else if (reduceMotion.matches) {
        settle(fallbackPose(size, config));
    } else {
        initialDrop();
    }

    const observer = new ResizeObserver(onResize);
    observer.observe(scene);
    reduceMotion.addEventListener('change', onMotionChange);

    function persistOnExit() {
        if (!accepted && !playground) remember(fallbackPose(size), size);
    }
    window.addEventListener('pagehide', persistOnExit);

    return {
        tune(parameters) {
            config = { ...defaults, ...parameters };
            size = measure();
            if (reduceMotion.matches) settle(fallbackPose(size, config));
            else initialDrop();
        },
        replay({ regenerate = false } = {}) {
            if (regenerate) seed = Math.floor(Math.random() * 4294967296);
            if (reduceMotion.matches) settle(fallbackPose(size, config));
            else initialDrop();
        },
        setDebug(options) {
            debug = { ...debug, ...options };
            scene.classList.toggle('show-bounds', debug.bounds);
            scene.classList.toggle('show-collisions', debug.shapes);
            scene.classList.toggle('show-order', debug.order);
        },
        exportState() { return { version, config, size, poses }; },
        destroy() {
            if (destroyed) return;
            destroyed = true;
            persistOnExit();
            stop();
            observer.disconnect();
            reduceMotion.removeEventListener('change', onMotionChange);
            window.removeEventListener('pagehide', persistOnExit);
        },
    };
}
