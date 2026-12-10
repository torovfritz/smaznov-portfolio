import { contactTolerance, defaults, geometry, sceneSize, step } from './config.js';
import { createSimulation, fitPose, planDrop, radii } from './physics.js';
import { packNearby, separateVisibleContacts, visibleIntersection } from './packing.js';

const version = 1;
const maxLiveFrames = 270;
const maxResizeTravel = 18;
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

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
    let drawn = {};
    let poses = {};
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

    function project(positions, dimensions, openTop) {
        const visible = Object.fromEntries(Object.entries(positions).map(([id, pose]) => [
            id, { ...pose, ...fitPose(id, pose, dimensions, config, !openTop) },
        ]));
        if (visibleIntersection(visible, dimensions, config) > contactTolerance) {
            separateVisibleContacts(visible, dimensions, config, {
                passes: 26,
                maxTravel: dimensions.disc * 0.1,
                openTop,
            });
        }
        return visibleIntersection(visible, dimensions, config) <= contactTolerance ? visible : null;
    }

    function paint(visible) {
        drawn = visible;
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
        }
        if (playground) {
            scene.style.setProperty('--arena-width', `${size.width}px`);
            scene.style.setProperty('--collision-inset', '0px');
        }
    }

    function draw(positions, { fitTop = false } = {}) {
        const visible = project(positions, size, opening && !fitTop);
        if (visible) paint(visible);
        return Boolean(visible);
    }

    function envelope(positions, dimension) {
        const bounds = Object.entries(positions).map(([id, pose]) => {
            const half = radii(geometry(id, dimension, config), pose.angle);
            return { left: pose.x - half.x, right: pose.x + half.x, top: pose.y - half.y };
        });
        return {
            left: Math.min(...bounds.map(({ left }) => left)),
            right: Math.max(...bounds.map(({ right }) => right)),
            height: -Math.min(...bounds.map(({ top }) => top)),
        };
    }

    function findPlacement(positions, previous, measured, grow = false, openTop = false) {
        if (!Object.keys(positions).length) return { size: measured, positions };
        const occupied = envelope(positions, previous.disc);
        let disc = Math.min(previous.disc, measured.disc);
        if (grow) {
            disc = previous.disc;
            // A size tier can grow only when the current pile has horizontal and vertical clearance.
            const available = Math.min(
                previous.disc * measured.width / (occupied.right - occupied.left),
                previous.disc * measured.height / occupied.height,
                Math.min(measured.width, measured.height) / config.ellipseRatio,
            ) * 0.99;
            if (measured.disc > disc && measured.disc <= available) disc = measured.disc;
            let larger = disc * 1.15;
            while (larger <= available) {
                disc = larger;
                larger *= 1.15;
            }
        }

        let nextDisc = disc === measured.disc ? measured.nextDisc : disc * 0.85;
        while (true) {
            const dimensions = { ...measured, disc, nextDisc };
            const sameCenters = project(positions, dimensions, openTop);
            if (sameCenters) return { size: dimensions, positions: sameCenters };

            const ratio = disc / previous.disc;
            const scaled = Object.fromEntries(Object.entries(positions).map(([id, pose]) => [
                id, { ...pose, x: pose.x * ratio, y: pose.y * ratio },
            ]));
            const offset = Math.max(-measured.width / 2 - occupied.left * ratio,
                Math.min(0, measured.width / 2 - occupied.right * ratio));
            for (const pose of Object.values(scaled)) pose.x += offset;
            const fitted = project(scaled, dimensions, openTop);
            if (fitted) return { size: dimensions, positions: fitted };

            const seats = !openTop && packNearby(positions, dimensions, config);
            if (seats) {
                const seated = Object.fromEntries(Object.entries(seats).map(([id, pose]) => [
                    id, { ...positions[id], ...pose },
                ]));
                return { size: dimensions, positions: seated };
            }
            disc = nextDisc;
            nextDisc *= 0.85;
        }
    }

    function stop() {
        cancelAnimationFrame(frame);
        ticking = false;
        live?.simulation.dispose();
        live = null;
        playback = null;
    }

    function settle(positions) {
        const fitted = findPlacement(positions, size, size);
        stop();
        opening = false;
        scene.dataset.motion = 'settled';
        size = fitted.size;
        poses = fitted.positions;
        paint(poses);
    }

    function startFrame(callback) {
        ticking = true;
        frame = requestAnimationFrame(callback);
    }

    function fall(confirmation) {
        const { frames, order } = confirmation;
        let last;
        playback = { elapsed: 0, order };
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
        paint(poses);
        startFrame(() => fall(planDrop(size, config, seededRandom(seed))));
    }

    function currentPositions() {
        const physical = live?.latest ?? poses;
        return Object.fromEntries(Object.entries(physical).map(([id, pose]) => {
            const { x, y, angle } = drawn[id] ?? pose;
            return [id, { ...pose, x, y, angle }];
        }));
    }

    function relayout(oldSize, next) {
        const from = currentPositions();
        const growing = !opening && next.width >= oldSize.width && next.height >= oldSize.height &&
            (next.width > oldSize.width || next.height > oldSize.height);
        const fitted = findPlacement(from, oldSize, next, growing, opening);
        size = fitted.size;
        poses = fitted.positions;
        paint(poses);
        scene.dataset.motion = opening ? 'falling' : 'resizing';
        if (live) {
            live.simulation.resize(size, poses);
            live.previous = live.latest = live.simulation.snapshot();
            live.frames = 0;
            live.finished = false;
            return;
        }

        const progress = playback ?? { elapsed: 0 };
        stop();
        const simulation = createSimulation(size, config, progress);
        simulation.restore(poses);
        simulation.resize(size);
        live = { simulation, frames: 0, finished: false, previous: poses, latest: poses };
        let last;
        let accumulated = step;

        function tick(now) {
            const elapsed = Math.min(50, last === undefined ? step : now - last) * debug.speed;
            accumulated += elapsed;
            last = now;
            while (!live.finished && accumulated >= step) {
                live.previous = live.latest;
                const quiet = simulation.advance({ spawnPieces: opening });
                live.latest = simulation.snapshot();
                live.frames++;
                accumulated -= step;
                live.finished = quiet || live.frames >= maxLiveFrames;
            }
            if (live.finished) accumulated = 0;

            const fraction = live.finished ? 1 : Math.min(1, accumulated / step);
            const travel = maxResizeTravel * elapsed / step;
            let caughtUp = true;
            poses = Object.fromEntries(Object.entries(live.latest).map(([id, pose]) => {
                const targetPose = interpolate(live.previous[id] ?? pose, pose, fraction);
                const displayed = poses[id] ?? targetPose;
                const dy = targetPose.y - displayed.y;
                const distance = Math.hypot(targetPose.x - displayed.x, dy > 0 ? dy * 0.6 : dy);
                if (opening || distance <= travel) return [id, targetPose];
                caughtUp = false;
                return [id, interpolate(displayed, targetPose, travel / distance)];
            }));
            if (live.finished && caughtUp) {
                settle(live.latest);
                return;
            }
            draw(poses);
            startFrame(tick);
        }
        startFrame(tick);
    }

    function onResize() {
        const next = measure();
        if (next.width === size.width && next.height === size.height) return;
        const previous = size;
        if (reduceMotion.matches) {
            if (Object.keys(poses).length) {
                const fitted = findPlacement(currentPositions(), size, next);
                size = fitted.size;
                settle(fitted.positions);
            } else {
                size = next;
                replay();
            }
        } else if (opening && !Object.keys(poses).length) {
            size = next;
            initialDrop();
        } else {
            relayout(previous, next);
        }
    }

    function onMotionChange() {
        if (reduceMotion.matches && ticking) {
            if (opening) replay();
            else settle(currentPositions());
        }
    }

    function replay({ regenerate = false } = {}) {
        if (regenerate) seed = Math.floor(Math.random() * 4294967296);
        size = measure();
        if (reduceMotion.matches) {
            const { frames } = planDrop(size, config, seededRandom(seed));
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
            stop();
            observer.disconnect();
            reduceMotion.removeEventListener('change', onMotionChange);
            window.removeEventListener('pageshow', onPageShow);
        },
    };
}
