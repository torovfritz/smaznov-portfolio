// Default timing follows Effect 3 from Codrops' Type Shuffle demo.
const shuffleDuration = 720;
const maxStartDelay = 2000;
const scrambleSymbols = '☻✦✱✤✜';
const staticHeadingQuery = '(prefers-reduced-motion: reduce), (forced-colors: active)';
const pendingClass = 'heading-shuffle-pending';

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

export function startInitialHeadingShuffle(heading) {
    const root = document.documentElement;
    const staticHeading = window.matchMedia(staticHeadingQuery);
    let stop = () => root.classList.remove(pendingClass);

    function reveal() {
        if (heading?.isConnected && !staticHeading.matches && root.classList.contains(pendingClass)
            && getComputedStyle(heading).opacity === '0') {
            stop = playHeadingShuffle(heading, staticHeading);
        }
        root.classList.remove(pendingClass);
    }

    if (heading && !staticHeading.matches && document.fonts) {
        const { fontSize, fontWeight, fontFamily } = getComputedStyle(heading);
        document.fonts.load(`${fontWeight} ${fontSize} ${fontFamily}`, heading.textContent)
            .then(reveal, reveal);
    } else {
        reveal();
    }

    return () => stop();
}

export function playHeadingShuffle(heading, staticHeading = window.matchMedia(staticHeadingQuery)) {
    if (!heading || staticHeading.matches || !Intl.Segmenter) return () => {};

    const symbols = heading.dataset.shuffleSymbols || scrambleSymbols;
    const speed = Number(heading.dataset.shuffleSpeed) || 1;
    const settleStep = Number(heading.dataset.shuffleSteps) || 9;
    const stepDuration = shuffleDuration / settleStep;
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
        const elapsed = (now - start) * speed;
        let finished = true;
        for (const state of cells) {
            const step = Math.min(settleStep, Math.floor((elapsed - state.delay) / stepDuration));
            if (step < settleStep) finished = false;
            if (step <= state.step) continue;

            state.step = step;
            if (step === settleStep) {
                state.cell.dataset.glyph = state.original;
                state.cell.classList.add('heading-shuffle__cell--settled');
            } else {
                state.cell.dataset.glyph = symbols[Math.floor(Math.random() * symbols.length)];
            }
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
