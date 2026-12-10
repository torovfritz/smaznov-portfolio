const radians = Math.PI / 180;

export function gravityFromOrientation(beta, gamma, screenAngle) {
    const pitch = beta * radians;
    const roll = gamma * radians;
    const angle = screenAngle * radians;
    // Project earth gravity into the screen plane, then account for display rotation.
    const x = Math.cos(pitch) * Math.sin(roll);
    const y = Math.sin(pitch);
    return {
        x: x * Math.cos(angle) + y * Math.sin(angle),
        y: y * Math.cos(angle) - x * Math.sin(angle),
    };
}

export function mountTiltControl(scene, setTilt) {
    const control = scene.querySelector('[data-tilt-control]');
    const orientation = window.DeviceOrientationEvent;
    if (!control || !window.isSecureContext || !orientation) return () => {};

    const button = control.querySelector('button');
    const status = control.querySelector('[role="status"]');
    const mobile = window.matchMedia('(any-pointer: coarse)');
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const screenOrientation = window.screen.orientation;
    const rotationTarget = screenOrientation ?? window;
    const rotationEvent = screenOrientation ? 'change' : 'orientationchange';
    let active = false;
    let pending = false;
    let destroyed = false;
    let timeout;
    let reading;
    let filtered;

    function updateGravity(reset = false) {
        if (!reading) return;
        const angle = screenOrientation?.angle ?? window.orientation ?? 0;
        const { x, y } = gravityFromOrientation(reading.beta, reading.gamma, angle);
        filtered = !filtered || reset ? { x, y } : {
            x: filtered.x + (x - filtered.x) * 0.3,
            y: filtered.y + (y - filtered.y) * 0.3,
        };
        setTilt(filtered);
    }

    function onOrientation(event) {
        if (!Number.isFinite(event.beta) || !Number.isFinite(event.gamma)) return;
        clearTimeout(timeout);
        reading = { beta: event.beta, gamma: event.gamma };
        updateGravity();
    }

    function onRotation() {
        updateGravity(true);
    }

    function stop() {
        if (!active) return;
        active = false;
        clearTimeout(timeout);
        window.removeEventListener('deviceorientation', onOrientation);
        rotationTarget.removeEventListener(rotationEvent, onRotation);
        button.setAttribute('aria-pressed', 'false');
        reading = filtered = undefined;
        setTilt();
    }

    function updateAvailability() {
        control.hidden = !mobile.matches || reduceMotion.matches;
        if (control.hidden) stop();
    }

    async function toggle() {
        if (pending || control.hidden) return;
        status.textContent = '';
        if (active) {
            stop();
            return;
        }

        pending = true;
        let permission = 'granted';
        try {
            if (typeof orientation.requestPermission === 'function') permission = await orientation.requestPermission();
        } catch {
            permission = 'denied';
        } finally {
            pending = false;
        }
        if (destroyed || control.hidden) return;
        if (permission !== 'granted') {
            status.textContent = control.dataset.tiltUnavailable;
            return;
        }

        active = true;
        button.setAttribute('aria-pressed', 'true');
        window.addEventListener('deviceorientation', onOrientation);
        rotationTarget.addEventListener(rotationEvent, onRotation);
        timeout = setTimeout(() => {
            stop();
            status.textContent = control.dataset.tiltUnavailable;
        }, 2500);
    }

    button.addEventListener('click', toggle);
    mobile.addEventListener('change', updateAvailability);
    reduceMotion.addEventListener('change', updateAvailability);
    updateAvailability();

    return () => {
        destroyed = true;
        stop();
        control.hidden = true;
        button.removeEventListener('click', toggle);
        mobile.removeEventListener('change', updateAvailability);
        reduceMotion.removeEventListener('change', updateAvailability);
    };
}
