import confetti from 'canvas-confetti';

export function launchJackpotConfetti(scene) {
    const canvas = scene.ownerDocument.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) return;

    canvas.className = 'home-confetti';
    canvas.setAttribute('aria-hidden', 'true');
    scene.append(canvas);

    const shoot = confetti.create(canvas, { resize: true });
    const burst = {
        particleCount: 48,
        spread: 54,
        startVelocity: 44,
        decay: 0.94,
        ticks: 135,
        colors: ['#ffcc37', '#ffec85', '#31b76a', '#79d46b', '#a16ae8'],
    };
    const left = shoot({ ...burst, angle: 52, origin: { x: 0.08, y: 0.66 } });
    const right = shoot({ ...burst, angle: 128, origin: { x: 0.92, y: 0.66 } });
    void Promise.all([left, right]).then(() => canvas.remove());

    return () => {
        shoot.reset();
        canvas.remove();
    };
}
