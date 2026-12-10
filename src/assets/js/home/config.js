const surpriseSymbols = ['⚽️', '🏀', '⚾️', '🎾', '🎱'];

export const surprisePieces = Array.from({ length: 20 }, (_, index) => ({
    id: `emoji-${index + 1}`,
    symbol: surpriseSymbols[index % surpriseSymbols.length],
}));
export const surprisePieceIds = surprisePieces.map(({ id }) => id);

export const pieces = {
    education: { group: 'link', angle: 12 },
    worldwide: { group: 'ellipse', angle: -45 },
    design: { group: 'disc', angle: 0 },
    happy: { group: 'disc', angle: 0 },
    avatar: { group: 'disc', angle: 0 },
    work: { group: 'link', angle: -12 },
    resume: { group: 'link', angle: -12 },
    ...Object.fromEntries(surprisePieceIds.map((id, index) => [id, {
        group: 'disc',
        angle: index % 2 === 0 ? -12 : 12,
        // Spread the sizes across the drop instead of staging them smallest to largest.
        sizeScale: 0.65 + 0.7 * ((index * 7) % surprisePieceIds.length) / (surprisePieceIds.length - 1),
    }])),
};
export const pieceIds = Object.keys(pieces).filter((id) => !surprisePieceIds.includes(id));
export const step = 1000 / 60;

export const defaults = {
    linkRatio: 0.75,
    ellipseRatio: 1.5,
    ellipseAspect: 354.566 / 574.059,
    gravity: 2000,
    bounce: 0.4,
    rubberness: 0.1,
    compression: 0.005,
    friction: 0.20,
    staticFriction: 0.30,
    air: 0.003,
    linkMass: 2,
    ellipseMass: 2.86,
    spawnJitter: 0.01,
    entryDrop: 0.5,
    spin: 1,
    ellipseAngle: -45,
};

const targetCoverage = 0.85;
export const diameterStep = 1.03;

export function fittedDiameter(width, height, bounds) {
    const limit = Math.min(
        Math.sqrt(width * height * targetCoverage / (bounds.width * bounds.height)),
        width / bounds.width,
        height / bounds.height,
    );
    // A three-percent diameter step keeps the unconstrained area between 80 and 85 percent.
    return diameterStep ** Math.floor(Math.log(limit) / Math.log(diameterStep) + 1e-10);
}

export function sceneSize(width, height, config = defaults, ids = pieceIds) {
    // Estimate the diameter from the viewport and the occupied area.
    const filledArea = ids.reduce((area, id) => {
        const { width, height } = geometry(id, 1, config);
        return area + Math.PI * width * height / 4;
    }, 0);
    const aspect = width / height;
    const footprint = filledArea / 0.7;
    const widestAspect = ids.includes('worldwide') ? config.ellipseRatio : 1;
    const disc = fittedDiameter(width, height, {
        width: Math.max(widestAspect, Math.sqrt(footprint * aspect)),
        height: Math.max(widestAspect, Math.sqrt(footprint / aspect)),
    });

    return { width, height, disc };
}

export function geometry(id, disc, config = defaults) {
    const { group, angle, sizeScale = 1 } = pieces[id];
    if (group === 'ellipse') {
        return {
            width: disc * config.ellipseRatio,
            height: disc * config.ellipseRatio * config.ellipseAspect,
            angle: config.ellipseAngle,
            mass: config.ellipseMass,
        };
    }
    const diameter = disc * (group === 'link' ? config.linkRatio : sizeScale);
    return {
        width: diameter,
        height: diameter,
        angle: group === 'link' ? 0 : angle,
        mass: group === 'link' ? config.linkMass : 1,
    };
}
