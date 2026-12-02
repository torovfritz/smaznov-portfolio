// Timing follows Effect 3 from Codrops' Type Shuffle demo.
const settleStep = 9;
const stepDuration = 80;
const maxStartDelay = 2000;
const scrambleSymbols = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!@#$&*+-_/[]';

function measureCells(heading, overlay) {
    const bounds = heading.getBoundingClientRect();
    const segmenter = new Intl.Segmenter(document.documentElement.lang, { granularity: 'grapheme' });
    const walker = document.createTreeWalker(heading, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    const cells = [];

    while (walker.nextNode()) {
        const node = walker.currentNode;
        for (const { segment, index } of segmenter.segment(node.data)) {
            if (!segment.trim()) continue;

            range.setStart(node, index);
            range.setEnd(node, index + segment.length);
            const rect = range.getBoundingClientRect();
            if (!rect.width || !rect.height) continue;

            const cell = document.createElement('span');
            cell.className = 'heading-shuffle__cell';
            cell.style.left = `${rect.left - bounds.left}px`;
            cell.style.top = `${rect.top - bounds.top}px`;
            cell.style.width = `${rect.width}px`;
            cell.style.height = `${rect.height}px`;
            overlay.append(cell);
            cells.push({
                cell,
                original: segment,
                delay: Math.random() * maxStartDelay,
                step: -1,
            });
        }
    }

    return cells;
}

export function playHeadingShuffle(heading, staticHeading) {
    if (!heading || staticHeading.matches || !Intl.Segmenter) return () => {};

    const overlay = document.createElement('span');
    overlay.className = 'heading-shuffle__overlay';
    overlay.setAttribute('aria-hidden', 'true');
    const cells = measureCells(heading, overlay);
    if (!cells.length) return () => {};

    heading.append(overlay);
    heading.classList.add('heading-shuffle--active');

    const start = performance.now();
    let frame;

    function stop() {
        cancelAnimationFrame(frame);
        heading.classList.remove('heading-shuffle--active');
        overlay.remove();
        window.removeEventListener('resize', stop);
        window.removeEventListener('pagehide', stop);
        staticHeading.removeEventListener('change', stop);
    }

    function tick(now) {
        let finished = true;
        for (const state of cells) {
            const step = Math.min(settleStep, Math.floor((now - start - state.delay) / stepDuration));
            if (step < settleStep) finished = false;
            if (step <= state.step) continue;

            state.step = step;
            state.cell.dataset.glyph = step === settleStep
                ? state.original
                : scrambleSymbols[Math.floor(Math.random() * scrambleSymbols.length)];
        }

        if (finished) stop();
        else frame = requestAnimationFrame(tick);
    }

    window.addEventListener('resize', stop);
    window.addEventListener('pagehide', stop);
    staticHeading.addEventListener('change', stop);
    frame = requestAnimationFrame(tick);
    return stop;
}
