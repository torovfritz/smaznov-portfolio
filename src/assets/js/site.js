import Swup from 'swup';
import SwupA11yPlugin from '@swup/a11y-plugin';
import SwupHeadPlugin from '@swup/head-plugin';
import { animate } from 'motion/mini';
import { createScrollMenu } from './scroll-menu.js';

const homeBundle = new URL('home.bundle.js', document.currentScript.src);
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const scrollMenu = createScrollMenu();
const imageWaitLimit = 400;
const portraitImage = document.querySelector('.home-header__brand img');
const originalPortraitSrc = portraitImage?.getAttribute('src');
const smilePortraitSrc = '/assets/images/portrait-smile.png';
let portraitSequence = 0;
let portraitTimer;

function waitForImageLoad(image) {
    return new Promise((resolve) => {
        const settle = () => {
            image.removeEventListener('load', settle);
            image.removeEventListener('error', settle);
            resolve();
        };
        image.addEventListener('load', settle);
        image.addEventListener('error', settle);
        if (image.complete) settle();
    });
}

const smileImage = new Image();
smileImage.src = smilePortraitSrc;
const smileReady = (
    typeof smileImage.decode === 'function'
        ? smileImage.decode()
        : waitForImageLoad(smileImage)
).then(() => smileImage.naturalWidth > 0, () => false);

function resetPortraitSequence() {
    portraitSequence += 1;
    clearTimeout(portraitTimer);
    if (portraitImage && originalPortraitSrc) portraitImage.src = originalPortraitSrc;
}

async function showSmile() {
    if (!portraitImage || !originalPortraitSrc) return;
    const sequence = ++portraitSequence;
    clearTimeout(portraitTimer);
    if (!(await smileReady) || sequence !== portraitSequence) return;
    portraitImage.src = smilePortraitSrc;
    portraitTimer = setTimeout(() => {
        if (sequence === portraitSequence) portraitImage.src = originalPortraitSrc;
    }, 2000);
}

function prepareImages(root = document) {
    const pending = new Map();
    if (!root) return pending;

    function markReady(image) {
        if (!image.naturalWidth) return;
        image.classList.add('image-reveal--ready');
        image
            .closest('.image-placeholder')
            ?.classList.add('image-placeholder--ready');
    }

    root.querySelectorAll('img').forEach((image) => {
        if (image.complete) {
            markReady(image);
            return;
        }

        const ready =
            typeof image.decode === 'function'
                ? image.decode().catch(() => {
                      if (!image.complete) return waitForImageLoad(image);
                  })
                : waitForImageLoad(image);

        pending.set(
            image,
            ready.then(() => {
                markReady(image);
            }),
        );
    });

    return pending;
}

async function waitForVisibleImages(pending) {
    const visible = [...pending].filter(([image]) => {
        const bounds = image.getBoundingClientRect();
        return bounds.top < window.innerHeight && bounds.bottom > 0;
    });
    if (!visible.length) return;

    let timeout;
    await Promise.race([
        Promise.all(visible.map(([, ready]) => ready)),
        new Promise((resolve) => {
            timeout = window.setTimeout(resolve, imageWaitLimit);
        }),
    ]);
    window.clearTimeout(timeout);
}

function updatePersistentElements() {
    const page = document.querySelector('#main-content');
    if (!page) return;

    const pageKey = page.dataset.pageKey;
    document.querySelectorAll('[data-nav-key]').forEach((link) => {
        const current = link.dataset.navKey === pageKey;
        if (current) {
            link.setAttribute('aria-current', 'page');
            link.setAttribute('aria-disabled', 'true');
            link.setAttribute('tabindex', '-1');
        } else {
            link.removeAttribute('aria-current');
            link.removeAttribute('aria-disabled');
            link.removeAttribute('tabindex');
        }
    });

    document.querySelectorAll('.site-brand').forEach((brand) => {
        if (pageKey === 'main') brand.setAttribute('aria-current', 'page');
        else brand.removeAttribute('aria-current');
    });
    document.querySelectorAll('[data-brand-label]').forEach((label) => {
        label.textContent = page.dataset.pageLabel;
    });

    scrollMenu.refresh(page.dataset.pageLabel);
}

const swup = new Swup({
    containers: ['#main-content'],
    animationSelector: false,
    plugins: [
        new SwupA11yPlugin({
            announcements: {
                '*': { visit: 'Navigated to: {title}', url: 'New page at {url}' },
                ru: { visit: 'Открыта страница: {title}', url: 'Новая страница: {url}' },
            },
        }),
        new SwupHeadPlugin(),
    ],
});

const siteMenus = document.querySelectorAll('[data-site-menu]');

document.addEventListener('click', (event) => {
    for (const menu of siteMenus) {
        if (menu.open && !menu.contains(event.target)) menu.open = false;
    }
}, true);

for (const menu of siteMenus) {
    menu.addEventListener('toggle', () => {
        if (menu.open) menu.querySelector('a:not([aria-disabled="true"])')?.focus({ preventScroll: true });
    });
    menu.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape' || !menu.open) return;
        event.preventDefault();
        menu.open = false;
        menu.querySelector('summary').focus({ preventScroll: true });
    });
}

let replayHome;

document.addEventListener('click', (event) => {
    if (!(event.target instanceof Element)) return;
    const link = event.target.closest('a[aria-current="page"]');
    if (!link || (!link.matches('[data-nav-key]') && !link.matches('.site-brand'))) return;

    const homeLogo = link.matches('.home-header__brand');
    if (homeLogo && (!replayHome || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) return;

    event.preventDefault();
    event.stopPropagation();

    if (homeLogo) {
        replayHome();
        return;
    }
    if (!portraitImage || !link.closest('[data-site-header]')) return;
    void showSmile();
}, true);

prepareImages();

let disposeHome = () => {};
let homeMount = 0;

async function updateHomeScene() {
    disposeHome();
    disposeHome = () => {};
    replayHome = undefined;
    const mount = ++homeMount;
    const scene = document.querySelector('[data-home-scene]');
    if (!scene) return;

    try {
        const { mountHomeScene, mountPlayground, mountTiltControl } = await import(homeBundle.href);
        if (mount !== homeMount || !scene.isConnected) return;
        const playground = scene.hasAttribute('data-playground') && new URLSearchParams(location.search).has('physics');
        const composition = mountHomeScene(scene, { playground });
        const disposePlayground = playground ? mountPlayground(scene, composition, { open: true }) : () => {};
        const disposeTilt = mountTiltControl(scene, composition.setTilt);
        let lastLogoClick = -Infinity;
        replayHome = () => {
            const now = performance.now();
            const surprise = now - lastLogoClick <= 450;
            lastLogoClick = surprise ? -Infinity : now;
            composition.replay({ regenerate: true, surprise });
        };
        disposeHome = () => {
            disposePlayground();
            composition.destroy();
            disposeTilt();
        };
    } catch (error) {
        console.error('Unable to start the home composition', error);
    }
}

void updateHomeScene();

swup.hooks.replace('animation:out:await', async (visit) => {
    if (!visit.animation.animate || reducedMotion.matches) return;

    await animate(
        '[data-page-transition]',
        {
            opacity: [1, 0],
        },
        { duration: 0.2, ease: 'easeInOut' },
    );

    if (!visit.done)
        document.documentElement.classList.add('page-enter-pending');
});

swup.hooks.replace('animation:in:await', async (visit) => {
    const pending = prepareImages(document.querySelector('#main-content'));
    if (!visit.animation.animate || reducedMotion.matches) {
        document.documentElement.classList.remove('page-enter-pending');
        return;
    }

    try {
        await waitForVisibleImages(pending);

        const animation = animate(
            '[data-page-transition]',
            {
                opacity: [0, 1],
            },
            { duration: 0.3, ease: [0.22, 1, 0.36, 1] },
        );

        document.documentElement.classList.remove('page-enter-pending');
        await animation;
        animation.cancel();
    } finally {
        document.documentElement.classList.remove('page-enter-pending');
    }
});

swup.hooks.on('page:view', () => {
    for (const menu of siteMenus) menu.open = false;
    updatePersistentElements();
    return updateHomeScene();
});
swup.hooks.on('visit:start', () => {
    resetPortraitSequence();
    scrollMenu.suspend();
});
for (const hook of ['visit:abort', 'visit:end', 'visit:fail']) {
    swup.hooks.on(hook, () => {
        document.documentElement.classList.remove('page-enter-pending');
        scrollMenu.resume();
    });
}
