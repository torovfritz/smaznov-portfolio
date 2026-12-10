export const pieces = {
    education: { group: 'link', angle: 12 },
    worldwide: { group: 'ellipse', angle: -45 },
    design: { group: 'disc', angle: 0 },
    happy: { group: 'disc', angle: 0 },
    avatar: { group: 'disc', angle: 0 },
    work: { group: 'link', angle: -12 },
    resume: { group: 'link', angle: -12 },
};
// Temporarily omit Worldwide to isolate its effect on the drop.
export const pieceIds = Object.keys(pieces).filter((id) => id !== 'worldwide');
export const decorativeDiscs = ['design', 'happy', 'avatar'];
export const step = 1000 / 60;

export const defaults = {
    linkRatio: 0.75,
    ellipseRatio: 574.059 / 354.577,
    ellipseAspect: 354.566 / 574.059,
    gravity: 2200,
    bounce: 0.03,
    friction: 0.20,
    staticFriction: 0.30,
    air: 0.009,
    spinDamping: 0.19,
    contactTime: 50,
    linkMass: 0.67,
    ellipseMass: 2.86,
    spawnDelay: 140,
    spawnJitter: 0.045,
    spin: 0,
    ellipseAngle: -45,
};

const targetCoverage = 0.85;
const diameterStep = 1.03;

export function fittedDiameter(width, height, bounds) {
    const limit = Math.min(
        Math.sqrt(width * height * targetCoverage / (bounds.width * bounds.height)),
        width / bounds.width,
        height / bounds.height,
    );
    // A three-percent diameter step keeps the unconstrained area between 80 and 85 percent.
    return diameterStep ** Math.floor(Math.log(limit) / Math.log(diameterStep) + 1e-10);
}

export function sceneSize(width, height, config = defaults) {
    // Estimate the opening size before this run has a measured pile.
    const filledArea = pieceIds.reduce((area, id) => {
        const { width, height } = geometry(id, 1, config);
        return area + Math.PI * width * height / 4;
    }, 0);
    const aspect = width / height;
    const footprint = filledArea / 0.7;
    const disc = fittedDiameter(width, height, {
        width: Math.max(config.ellipseRatio, Math.sqrt(footprint * aspect)),
        height: Math.max(config.ellipseRatio, Math.sqrt(footprint / aspect)),
    });

    return { width, height, disc };
}

export function geometry(id, disc, config = defaults) {
    const { group, angle } = pieces[id];
    if (group === 'ellipse') {
        return {
            width: disc * config.ellipseRatio,
            height: disc * config.ellipseRatio * config.ellipseAspect,
            angle: config.ellipseAngle,
            mass: config.ellipseMass,
        };
    }
    const diameter = group === 'link' ? disc * config.linkRatio : disc;
    return {
        width: diameter,
        height: diameter,
        angle: group === 'link' ? 0 : angle,
        mass: group === 'link' ? config.linkMass : 1,
    };
}
