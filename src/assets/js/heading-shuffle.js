// Based on the left-to-right character trail in Codrops' Type Shuffle Effect 1.
const shuffleSteps = 44;
const stepDuration = 15;
const lineDelay = 200;
const startingSymbols = '*-\'"';
const scrambleSymbols = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!@#$&*+-_/[]';

function measureLines(heading, overlay) {
    const bounds = heading.getBoundingClientRect();
    const segmenter = new Intl.Segmenter(document.documentElement.lang, { granularity: 'grapheme' });
    const walker = document.createTreeWalker(heading, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    const lines = [];

    while (walker.nextNode()) {
        const node = walker.currentNode;
        for (const { segment, index } of segmenter.segment(node.data)) {
            if (!segment.trim()) continue;

            range.setStart(node, index);
            range.setEnd(node, index + segment.length);
            const rect = range.getBoundingClientRect();
            if (!rect.width || !rect.height) continue;

            let line = lines.at(-1);
            if (!line || Math.abs(rect.top - line.top) > 1) {
                line = { top: rect.top, cells: [] };
                lines.push(line);
            }

            const cell = document.createElement('span');
            cell.className = 'heading-shuffle__cell';
            cell.style.left = `${rect.left - bounds.left}px`;
            cell.style.top = `${rect.top - bounds.top}px`;
            cell.style.width = `${rect.width}px`;
            cell.style.height = `${rect.height}px`;
            line.cells.push({ cell, original: segment });
            overlay.append(cell);
        }
    }

    return lines;
}

export function playHeadingShuffle(heading, staticHeading) {
    if (!heading || staticHeading.matches || !Intl.Segmenter) return () => {};

    const overlay = document.createElement('span');
    overlay.className = 'heading-shuffle__overlay';
    overlay.setAttribute('aria-hidden', 'true');
    const lines = measureLines(heading, overlay);
    if (!lines.length) return () => {};

    heading.append(overlay);
    heading.classList.add('heading-shuffle--active');

    const streams = lines.map(() => Array.from({ length: shuffleSteps }, (_, step) => {
        const symbols = step < 9 ? startingSymbols : scrambleSymbols;
        return symbols[Math.floor(Math.random() * symbols.length)];
    }));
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
        lines.forEach(({ cells }, lineIndex) => {
            const lineStep = Math.floor((now - start - lineIndex * lineDelay) / stepDuration);
            cells.forEach(({ cell, original }, cellIndex) => {
                const step = lineStep - cellIndex;
                if (step < shuffleSteps) finished = false;
                const glyph = step >= shuffleSteps ? original : (streams[lineIndex][step] ?? '');
                if (cell.dataset.glyph !== glyph) cell.dataset.glyph = glyph;
            });
        });

        if (finished) stop();
        else frame = requestAnimationFrame(tick);
    }

    window.addEventListener('resize', stop);
    window.addEventListener('pagehide', stop);
    staticHeading.addEventListener('change', stop);
    frame = requestAnimationFrame(tick);
    return stop;
}
