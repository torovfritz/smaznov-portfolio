import { defaults } from './config.js';

const sections = [
    {
        title: 'Падение',
        settings: [
            ['gravity', 'Гравитация, px/с²', 300, 6000, 10],
            ['air', 'Сопротивление воздуха', 0, 0.1, 0.001],
            ['entryDrop', 'Разгон за экраном', 0, 1, 0.01],
            ['spawnJitter', 'Разброс по ширине', 0, 0.15, 0.005],
            ['spin', 'Начальное вращение, рад/с', 0, 2, 0.05],
        ],
    },
    {
        title: 'Столкновения',
        hint: 'Упругость меняет отскок. Вдавливание задаёт, насколько глубоко контуры могут зайти друг в друга при контакте.',
        settings: [
            ['bounce', 'Упругость', 0, 1, 0.01],
            ['compression', 'Вдавливание, px', 0, 12, 0.005],
            ['friction', 'Трение при движении', 0, 1, 0.01],
            ['staticFriction', 'Трение в покое', 0, 1, 0.01],
        ],
    },
    {
        title: 'Размеры и масса',
        settings: [
            ['linkRatio', 'Диаметр зелёных кругов', 0.45, 0.9, 0.01],
            ['ellipseRatio', 'Ширина овала', 1, 2.3, 0.001],
            ['ellipseAspect', 'Пропорции овала', 0.35, 1, 0.001],
            ['ellipseAngle', 'Угол овала, °', -90, 0, 1],
            ['linkMass', 'Масса зелёных кругов', 0.2, 2, 0.01],
            ['ellipseMass', 'Масса овала', 1, 6, 0.01],
        ],
    },
    {
        title: 'Просмотр',
        diagnostics: true,
        settings: [
            ['width', 'Ширина сцены, %', 25, 100, 1, 100],
            ['speed', 'Скорость прогона, ×', 0.15, 1, 0.05, 1],
        ],
    },
];

function slider([name, caption, min, max, step, value = defaults[name]]) {
    const initial = Number(value.toFixed(3));
    return `
        <div class="physics-playground__slider">
            <label for="physics-${name}">${caption}</label>
            <input id="physics-${name}" type="range" name="${name}" min="${min}" max="${max}" step="any" data-increment="${step}" value="${initial}">
            <input type="number" aria-label="${caption}, точное значение" min="${min}" max="${max}" step="any" value="${initial}">
        </div>`;
}

export function mountPlayground(scene, composition, { open = false } = {}) {
    const panel = document.createElement('details');
    panel.className = 'physics-playground';
    panel.lang = 'ru';
    panel.open = open;
    panel.innerHTML = `
        <summary>Настройки физики</summary>
        <form class="physics-playground__controls">
            <div class="physics-playground__actions">
                <button type="button" data-action="replay">Повторить</button>
                <button type="button" data-action="new">Новый разброс</button>
                <button type="reset">Сбросить</button>
                <button type="button" data-action="export">Скачать JSON</button>
            </div>
            ${sections.map(({ title, hint, settings, diagnostics }, index) => `
                <details class="physics-playground__section" name="physics-sections"${index === 0 ? ' open' : ''}>
                    <summary>${title}</summary>
                    <div class="physics-playground__settings">
                        ${hint ? `<p>${hint}</p>` : ''}
                        ${settings.map(slider).join('')}
                        ${diagnostics ? `
                            <label><input type="checkbox" name="bounds"> Границы сцены</label>
                            <label><input type="checkbox" name="shapes"> Контуры объектов</label>
                            <label><input type="checkbox" name="order"> Порядок ссылок</label>` : ''}
                    </div>
                </details>`).join('')}
        </form>`;

    const form = panel.querySelector('form');
    const width = form.elements.namedItem('width');
    let settings = { ...defaults };

    function updateDebug() {
        const fields = form.elements;
        composition.setDebug({
            bounds: fields.namedItem('bounds').checked,
            shapes: fields.namedItem('shapes').checked,
            order: fields.namedItem('order').checked,
            speed: fields.namedItem('speed').valueAsNumber,
        });
    }

    function updatePreview(input) {
        if (input === width) scene.style.maxWidth = `${width.value}%`;
        if (input.name === 'speed' || input.type === 'checkbox') updateDebug();
    }

    form.addEventListener('submit', (event) => event.preventDefault());
    form.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' || event.target.type !== 'number') return;
        event.preventDefault();
        event.target.blur();
    });
    form.addEventListener('input', ({ target }) => {
        if (target.type === 'number') return;
        if (target.type === 'range') {
            const increment = Number(target.dataset.increment);
            const min = Number(target.min);
            const snapped = Math.round((target.valueAsNumber - min) / increment) * increment + min;
            target.value = Number(snapped.toFixed(3));
            target.nextElementSibling.value = target.value;
        }
        updatePreview(target);
    });
    form.addEventListener('change', ({ target }) => {
        const input = target.type === 'number' ? target.previousElementSibling : target;
        if (target.type === 'number') {
            // The range constrains the typed value to the same bounds as the slider.
            if (Number.isFinite(target.valueAsNumber)) input.value = target.value;
            target.value = input.value;
            updatePreview(input);
        }
        if (!Object.hasOwn(defaults, input.name)) return;
        if (settings[input.name] === input.valueAsNumber) return;
        settings[input.name] = input.valueAsNumber;
        composition.tune(settings);
    });
    form.addEventListener('reset', (event) => {
        event.preventDefault();
        for (const input of form.querySelectorAll('input')) {
            if (input.type === 'checkbox') input.checked = input.defaultChecked;
            else input.value = input.defaultValue;
        }
        scene.style.removeProperty('max-width');
        settings = { ...defaults };
        updateDebug();
        composition.tune(settings);
    });
    form.addEventListener('click', ({ target }) => {
        const action = target.dataset.action;
        if (action === 'replay') composition.replay();
        if (action === 'new') composition.replay({ regenerate: true });
        if (action === 'export') {
            const state = { ...composition.exportState(), widthPercent: width.valueAsNumber };
            const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = 'home-physics.json';
            link.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
        }
    });
    panel.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape' || !panel.open) return;
        panel.open = false;
        panel.firstElementChild.focus();
    });
    document.body.append(panel);
    return () => {
        panel.remove();
        scene.style.removeProperty('max-width');
    };
}
