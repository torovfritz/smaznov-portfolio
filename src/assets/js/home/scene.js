import { collisionOverlap, defaults, decorativeDiscs, geometry, pieceIds, sceneSize, step } from './config.js';
import { createSimulation, fallbackPose, fitPose, planDrop } from './physics.js';

const storageKey = 'portfolio.homeComposition';
const version = 1;
const maxAttempts = 8;
const maxLiveFrames = 270;
const maxResizeTravel = 14;
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

function readScene() {
    try {
        const stored = JSON.parse(sessionStorage.getItem(storageKey));
        if (stored?.version !== version) return null;
        const { size, poses } = stored;
        if (['width', 'height', 'disc'].some((key) => !Number.isFinite(size[key]) || size[key] <= 0)) return null;
        if (!pieceIds.every((id) => ['x', 'y', 'angle'].every((key) => Number.isFinite(poses[id]?.[key])))) return null;
        return stored;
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

export function mountHomeScene(scene, { playground = false } = {}) {
    const elements = Object.fromEntries([...scene.querySelectorAll('[data-piece]')].map((element) => [element.dataset.piece, element]));
    const pieces = Object.entries(elements);
    let config = { ...defaults };
    let seed = Math.floor(Math.random() * 4294967296);
    let size;
    let poses = {};
    let hasSessionPose = false;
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
        if (playground) return;
        saveScene(positions, dimensions);
        hasSessionPose = true;
    }

    function settle(positions) {
        stop();
        opening = false;
        scene.dataset.motion = 'settled';
        poses = positions;
        draw(poses, { fitTop: true });
        remember(poses, size);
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

    function settleWithoutMotion(positions = poses) {
        settle(!opening && pieceIds.every((id) => positions[id]) ? positions : fallbackPose(size, config));
    }

    function relayout(oldSize, from = poses) {
        if (reduceMotion.matches) {
            settleWithoutMotion(from);
            return;
        }

        scene.dataset.motion = opening ? 'falling' : 'resizing';
        if (live) {
            live.simulation.resize(size);
            live.frames = 0;
            live.finished = false;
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
        live = { simulation, frames: 0, finished: false };
        let last;
        let accumulated = step;
        let previous = current;
        let latest = current;

        function tick(now) {
            const elapsed = Math.min(50, last === undefined ? step : now - last) * debug.speed;
            accumulated += elapsed;
            last = now;
            while (!live.finished && accumulated >= step) {
                previous = latest;
                const quiet = simulation.advance({ spawnPieces: opening });
                latest = simulation.snapshot();
                live.frames++;
                accumulated -= step;
                live.finished = quiet || (live.frames >= maxLiveFrames && simulation.width === size.width);
            }
            if (live.finished) accumulated = 0;

            const fraction = live.finished ? 1 : Math.min(1, accumulated / step);
            const travel = maxResizeTravel * elapsed / step;
            let caughtUp = true;
            poses = Object.fromEntries(Object.entries(latest).map(([id, pose]) => {
                const targetPose = interpolate(previous[id] ?? pose, pose, fraction);
                const displayed = poses[id] ?? targetPose;
                const distance = Math.hypot(targetPose.x - displayed.x, targetPose.y - displayed.y);
                // Large contact corrections start on this frame and spread over a few frames.
                if (opening || distance <= travel) return [id, targetPose];
                caughtUp = false;
                return [id, interpolate(displayed, targetPose, travel / distance)];
            }));
            draw(poses);
            if (live.finished && caughtUp) {
                settle(latest);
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
        if (reduceMotion.matches) settleWithoutMotion();
        else if (opening && !Object.keys(poses).length) initialDrop();
        else relayout(previous);
    }

    function onMotionChange() {
        if (reduceMotion.matches && ticking) settleWithoutMotion();
    }

    size = measure();
    const stored = playground ? null : readScene();
    if (stored) {
        hasSessionPose = true;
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
        if (playground) return;
        if (!opening && pieceIds.every((id) => poses[id])) remember(poses, size);
        else if (!hasSessionPose) remember(fallbackPose(size), size);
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
