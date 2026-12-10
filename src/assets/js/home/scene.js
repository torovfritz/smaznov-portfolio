import { defaults, diameterStep, geometry, pieceIds, sceneSize, step, surprisePieceIds } from './config.js';
import { createSimulation, fitPose, launchPoses, planDrop, radii } from './physics.js';
import { packNearby, separateVisibleContacts, visibleIntersection } from './packing.js';
import { flatDeformation } from './squash.js';

const version = 1;
const maxLiveFrames = 285;
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

function seededRandom(seed) {
    return () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 4294967296;
    };
}

function interpolate(a, b, fraction) {
    const from = a.deformation ?? flatDeformation;
    const to = b.deformation ?? flatDeformation;
    const deformation = a.deformation || b.deformation
        ? from.map((value, index) => value + (to[index] - value) * fraction)
        : undefined;
    return {
        ...a,
        x: a.x + (b.x - a.x) * fraction,
        y: a.y + (b.y - a.y) * fraction,
        angle: a.angle + (b.angle - a.angle) * fraction,
        deformation,
    };
}

function envelope(positions, disc, config) {
    let left = Infinity;
    let right = -Infinity;
    let top = Infinity;
    let bottom = -Infinity;
    for (const [id, pose] of Object.entries(positions)) {
        const half = radii(geometry(id, disc, config), pose.angle);
        left = Math.min(left, pose.x - half.x);
        right = Math.max(right, pose.x + half.x);
        top = Math.min(top, pose.y - half.y);
        bottom = Math.max(bottom, pose.y + half.y);
    }
    return { left, right, top, bottom, width: right - left, height: bottom - top };
}

function fitViewport({ width, height }, config, ids) {
    const viewport = sceneSize(width, height, config, ids);
    // Verify that this diameter admits a placement independently of the current pile.
    for (let disc = viewport.disc; ; disc /= diameterStep) {
        const size = { ...viewport, disc };
        const reserve = packNearby(launchPoses(size, config, { ids }), size, config);
        if (reserve) return { size, reserve };
    }
}

export function mountHomeScene(scene, { playground = false } = {}) {
    const pieces = [...scene.querySelectorAll('[data-piece]')].map((element) => [element.dataset.piece, element]);
    let config = { ...defaults };
    let ids = pieceIds;
    let seed = Math.floor(Math.random() * 4294967296);
    let size;
    let poses = {};
    let frame = 0;
    let live;
    let opening = false;
    let tilt;
    let pendingFit;
    let destroyed = false;
    let debug = { bounds: false, shapes: false, order: false, speed: 1 };

    function measure() {
        return { width: Math.max(1, scene.clientWidth), height: Math.max(1, scene.clientHeight) };
    }

    function paint(visible) {
        for (const [id, element] of pieces) {
            const pose = visible[id];
            element.hidden = !pose;
            if (!pose) continue;
            const shape = geometry(id, size.disc, config);
            element.style.setProperty('--width', `${shape.width}px`);
            element.style.setProperty('--height', `${shape.height}px`);
            element.style.setProperty('--x', `${pose.x}px`);
            element.style.setProperty('--y', `${pose.y}px`);
            element.style.setProperty('--angle', `${pose.angle}rad`);
            element.style.setProperty('--deformation', pose.deformation ? `matrix(${pose.deformation.join(',')})` : 'translate(0)');
        }
        if (playground) {
            scene.style.setProperty('--arena-width', `${size.width}px`);
            scene.style.setProperty('--collision-inset', '0px');
        }
    }

    function stop() {
        cancelAnimationFrame(frame);
        live?.simulation.dispose();
        live = null;
    }

    function tryPlacement(dimensions) {
        const { width, height, disc } = dimensions;
        const centers = Object.fromEntries(Object.entries(poses).map(([id, pose]) => [
            id, { ...pose, ...fitPose(id, pose, dimensions, config, true) },
        ]));
        separateVisibleContacts(centers, dimensions, config, { passes: 32, maxTravel: disc * 0.12 });
        const bounds = envelope(centers, disc, config);
        if (bounds.left >= -width / 2 - 0.1 && bounds.right <= width / 2 + 0.1 &&
            bounds.top >= -height - 0.1 && bounds.bottom <= 0.1 &&
            visibleIntersection(centers, dimensions, config) <= 0.15) {
            return centers;
        }
        return packNearby(centers, dimensions, config);
    }

    function reflowToViewport({ size: viewport, reserve }) {
        stop();
        pendingFit = undefined;
        poses = tryPlacement(viewport) ?? reserve;
        size = viewport;
        paint(poses);
        if (reduceMotion.matches) {
            settle(poses);
            return;
        }

        resumeSimulation('resizing');
    }

    function settle(positions) {
        stop();
        opening = false;
        for (const pose of Object.values(positions)) delete pose.deformation;
        poses = positions;
        const fit = pendingFit;
        pendingFit = undefined;
        if (fit && size.disc !== fit.size.disc) {
            reflowToViewport(fit);
            return;
        }
        scene.dataset.motion = 'settled';
        paint(poses);
    }

    function initialDrop() {
        stop();
        opening = true;
        scene.dataset.motion = 'falling';
        poses = {};
        paint(poses);
        const simulation = createSimulation(size, config, { random: seededRandom(seed), ids });
        live = { simulation, previous: poses, latest: poses };
        runLive(true);
    }

    function resumeSimulation(motion) {
        const simulation = createSimulation(size, config, { ids });
        simulation.restore(poses);
        simulation.resize(size);
        live = { simulation, previous: poses, latest: poses };
        scene.dataset.motion = motion;
        runLive(false);
    }

    function setTilt(direction) {
        if (destroyed || (direction && reduceMotion.matches)) return;
        if (tilt && direction && Math.hypot(direction.x - tilt.x, direction.y - tilt.y) < 0.045) return;
        if (!tilt && !direction) return;
        tilt = direction;
        if (!live && !reduceMotion.matches) resumeSimulation('tilting');
    }

    function fitFallingToViewport(viewport) {
        const previousDiameter = size.disc;
        const bounds = envelope(poses, previousDiameter, config);
        size = { ...viewport, disc: Math.min(viewport.disc, previousDiameter, previousDiameter * viewport.width / bounds.width) };
        const ratio = size.disc / previousDiameter;
        const offset = Math.max(-size.width / 2 - bounds.left * ratio, Math.min(0, size.width / 2 - bounds.right * ratio));
        poses = Object.fromEntries(Object.entries(poses).map(([id, pose]) => {
            const scaled = {
                ...pose, x: pose.x * ratio + offset, y: pose.y * ratio, vx: pose.vx * ratio, vy: pose.vy * ratio,
            };
            return [id, { ...scaled, ...fitPose(id, scaled, size, config) }];
        }));
        separateVisibleContacts(poses, size, config, { passes: 24, openTop: true });
        paint(poses);
        live.simulation.resize(size, poses);
        live.previous = live.latest = live.simulation.snapshot();
    }

    function runLive(spawnPieces) {
        const { simulation } = live;
        let last;
        let steps = 0;
        let accumulated = step;

        function tick(now) {
            accumulated += Math.min(50, last === undefined ? step : now - last) * debug.speed;
            last = now;
            while (accumulated >= step) {
                live.previous = live.latest;
                if (tilt && opening && Object.keys(live.latest).length &&
                    envelope(live.latest, size.disc, config).top >= -size.height + 1) {
                    opening = false;
                    spawnPieces = false;
                    steps = 0;
                    scene.dataset.motion = 'tilting';
                }
                simulation.setGravity(opening ? undefined : tilt);
                const quiet = simulation.advance({ spawnPieces });
                live.latest = simulation.snapshot();
                accumulated -= step;
                const limit = spawnPieces ? maxLiveFrames * 2 : maxLiveFrames;
                if (quiet || ++steps >= limit) {
                    settle(live.latest);
                    return;
                }
            }

            const fraction = accumulated / step;
            poses = Object.fromEntries(Object.entries(live.latest).map(([id, pose]) => [
                id, interpolate(live.previous[id] ?? pose, pose, fraction),
            ]));
            paint(poses);
            frame = requestAnimationFrame(tick);
        }
        frame = requestAnimationFrame(tick);
    }

    function onResize() {
        const viewport = measure();
        if (viewport.width === size.width && viewport.height === size.height) return;
        const fit = fitViewport(viewport, config, ids);
        if (!opening) reflowToViewport(fit);
        else if (Object.keys(poses).length) {
            fitFallingToViewport(fit.size);
            pendingFit = fit;
        } else {
            size = fit.size;
            live.simulation.resize(size);
        }
    }

    function onMotionChange() {
        if (!reduceMotion.matches) return;
        tilt = undefined;
        if (opening) replay({ surprise: ids === surprisePieceIds });
        else if (live) settle(poses);
    }

    function replay({ regenerate = false, surprise = false } = {}) {
        if (regenerate) seed = Math.floor(Math.random() * 4294967296);
        ids = surprise ? surprisePieceIds : pieceIds;
        pendingFit = undefined;
        ({ size } = fitViewport(measure(), config, ids));
        if (reduceMotion.matches) {
            const { frames } = planDrop(size, config, seededRandom(seed), ids);
            settle(frames.at(-1));
        } else {
            initialDrop();
        }
    }

    function onPageShow(event) {
        if (event.persisted) replay({ regenerate: true });
    }

    replay();

    const observer = new ResizeObserver(onResize);
    observer.observe(scene);
    reduceMotion.addEventListener('change', onMotionChange);
    window.addEventListener('pageshow', onPageShow);

    return {
        tune(parameters) {
            config = { ...defaults, ...parameters };
            replay();
        },
        replay,
        setTilt,
        setDebug(options) {
            debug = { ...debug, ...options };
            scene.classList.toggle('show-bounds', debug.bounds);
            scene.classList.toggle('show-collisions', debug.shapes);
            scene.classList.toggle('show-order', debug.order);
        },
        exportState() { return { version, seed, config, size, poses, debug }; },
        destroy() {
            if (destroyed) return;
            destroyed = true;
            stop();
            observer.disconnect();
            reduceMotion.removeEventListener('change', onMotionChange);
            window.removeEventListener('pageshow', onPageShow);
        },
    };
}
