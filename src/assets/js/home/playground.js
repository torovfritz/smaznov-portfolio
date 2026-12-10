import { defaults } from './config.js';

const groups = {
    Geometry: [
        ['width', 'Scene width (px)', 160, 4000, 1],
        ['disc', 'Black diameter (px)', 70, 600, 1],
        ['linkRatio', 'Green diameter ratio', 0.45, 0.9, 0.01],
        ['overlap', 'Minimum overlap', 0, 0.18, 0.01],
        ['ellipseRatio', 'Worldwide width ratio', 1, 2.3, 0.01],
        ['ellipseAspect', 'Worldwide height ratio', 0.35, 1, 0.01],
    ],
    Mechanics: [
        ['gravity', 'Gravity (px/s²)', 300, 2400, 10],
        ['bounce', 'Restitution', 0, 0.9, 0.01],
        ['friction', 'Dynamic friction', 0, 1, 0.01],
        ['staticFriction', 'Static friction', 0, 1, 0.01],
        ['air', 'Air resistance', 0, 0.15, 0.001],
        ['spinDamping', 'Contact spin damping', 0, 0.9, 0.01],
        ['contactTime', 'Stable contact (ms)', 0, 500, 10],
        ['linkMass', 'Green disc mass', 0.2, 2, 0.01],
        ['ellipseMass', 'Worldwide mass', 1, 6, 0.01],
    ],
    Entrance: [
        ['spawnDelay', 'Spawn interval (ms)', 50, 350, 10],
        ['spawnJitter', 'Horizontal variation', 0, 0.15, 0.005],
        ['spin', 'Initial spin (rad/s)', 0, 2, 0.05],
        ['linkAngle', 'Green tilt (°)', 0, 50, 1],
        ['discAngle', 'Black tilt (°)', 0, 65, 1],
        ['avatarAngle', 'Portrait tilt (°)', 0, 30, 1],
        ['ellipseAngle', 'Worldwide angle (°)', -90, 0, 1],
        ['ellipseTilt', 'Worldwide tilt (°)', 0, 30, 1],
        ['wallSpeed', 'Inward wall speed (px/s)', 120, 4000, 10],
    ],
};

export function mountPlayground(scene, composition) {
    const panel = document.createElement('details');
    panel.className = 'physics-playground';
    panel.innerHTML = `
        <summary>Physics Playground</summary>
        <form class="physics-playground__controls">
            <div class="physics-playground__actions">
                <button type="button" data-action="replay">Replay drop</button>
                <button type="button" data-action="new">New composition</button>
                <button type="reset">Reset</button>
                <button type="button" data-action="export">Export JSON</button>
            </div>
            <fieldset>
                <legend>Diagnostics</legend>
                <label><input type="checkbox" name="bounds"> Scene boundaries</label>
                <label><input type="checkbox" name="shapes"> Collision shapes</label>
                <label><input type="checkbox" name="order"> Navigation order</label>
                <label><input type="checkbox" name="validate" checked> Validate opening arrangement</label>
                <label>Playback speed <input type="range" name="speed" min="0.15" max="1" step="0.05" value="1"></label>
            </fieldset>
        </form>`;

    const form = panel.querySelector('form');
    const configInputs = [];
    for (const [name, settings] of Object.entries(groups)) {
        const fieldset = document.createElement('fieldset');
        const legend = document.createElement('legend');
        legend.textContent = name;
        fieldset.append(legend);

        for (const [key, caption, min, max, step] of settings) {
            const label = document.createElement('label');
            const input = document.createElement('input');
            input.type = key === 'width' ? 'range' : 'number';
            input.name = key;
            input.min = min;
            input.max = key === 'width' ? Math.min(max, scene.clientWidth) : max;
            input.step = step;
            input.defaultValue = key === 'width' ? scene.clientWidth : defaults[key];
            label.append(caption, input);
            fieldset.append(label);
            if (key !== 'width') configInputs.push(input);
        }
        form.append(fieldset);
    }
    const width = form.elements.namedItem('width');
    const validate = form.elements.namedItem('validate');

    function updateDebug() {
        const fields = form.elements;
        composition.setDebug({
            bounds: fields.namedItem('bounds').checked,
            shapes: fields.namedItem('shapes').checked,
            order: fields.namedItem('order').checked,
            speed: fields.namedItem('speed').valueAsNumber,
        });
    }

    function tune() {
        if (!form.checkValidity()) return;
        const settings = Object.fromEntries(configInputs.map((input) => [
            input.name, Number.isFinite(input.valueAsNumber) ? input.valueAsNumber : defaults[input.name],
        ]));
        composition.tune({ ...settings, validate: validate.checked });
    }

    form.addEventListener('submit', (event) => event.preventDefault());
    form.addEventListener('input', (event) => {
        if (event.target === width) scene.style.maxWidth = `${width.value}px`;
        else updateDebug();
    });
    form.addEventListener('change', (event) => {
        if (event.target === validate || configInputs.includes(event.target)) tune();
    });
    form.addEventListener('reset', (event) => {
        event.preventDefault();
        for (const input of form.querySelectorAll('input')) {
            input.value = input.defaultValue;
            input.checked = input.defaultChecked;
        }
        scene.style.removeProperty('max-width');
        updateDebug();
        tune();
    });
    form.addEventListener('click', (event) => {
        const action = event.target.dataset.action;
        if (action === 'replay') composition.replay();
        if (action === 'new') composition.replay({ regenerate: true });
        if (action === 'export') {
            const config = JSON.stringify(composition.exportState(), null, 2);
            const url = URL.createObjectURL(new Blob([config], { type: 'application/json' }));
            const link = document.createElement('a');
            link.href = url;
            link.download = 'home-physics.json';
            link.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
        }
    });
    panel.open = true;
    document.body.append(panel);
    return () => panel.remove();
}
