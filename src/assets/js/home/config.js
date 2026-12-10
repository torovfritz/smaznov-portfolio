export const pieces = {
    education: { group: 'link', angle: 12 },
    worldwide: { group: 'ellipse', angle: -45 },
    design: { group: 'disc', angle: 0 },
    happy: { group: 'disc', angle: 0 },
    avatar: { group: 'disc', angle: 0 },
    work: { group: 'link', angle: -12 },
    resume: { group: 'link', angle: -12 },
};
export const pieceIds = Object.keys(pieces);
export const decorativeDiscs = ['design', 'happy', 'avatar'];
export const step = 1000 / 60;

export const defaults = {
    disc: 355,
    linkRatio: 0.75,
    ellipseRatio: 574.059 / 354.577,
    ellipseAspect: 354.566 / 574.059,
    overlap: 0.03,
    gravity: 1050,
    bounce: 0.30,
    friction: 0.20,
    staticFriction: 0.30,
    air: 0.018,
    spinDamping: 0.19,
    contactTime: 50,
    linkMass: 0.67,
    ellipseMass: 2.86,
    spawnDelay: 140,
    spawnJitter: 0.045,
    spin: 0.4,
    linkAngle: 26,
    discAngle: 32,
    avatarAngle: 9,
    ellipseAngle: -45,
    ellipseTilt: 11,
    wallSpeed: 1450,
    validate: true,
};

export function sceneSize(width, height, config = defaults) {
    // The Figma examples specify two jumps. Continue with 20% steps below them.
    let scale = width > 840 ? 1 : width > 587 ? 295 / 355 : 235 / 355;
    if (width <= 470) scale *= 0.8;
    if (width <= 400) {
        scale *= 0.8 ** (1 + Math.floor(Math.log(400 / width) / Math.log(1.25)));
    } else if (width >= 1680) {
        scale *= 1.2 ** (1 + Math.floor(Math.log(width / 1680) / Math.log(1.2)));
    }

    // Height and width cap the tiers independently, so widening the window
    // cannot select a smaller disc when the available height stays the same.
    const heightScale = height / (2.1 * config.disc);
    const heightTier = heightScale >= 1
        ? 1.2 ** Math.floor(Math.log(heightScale) / Math.log(1.2))
        : 0.8 ** Math.ceil(Math.log(heightScale) / Math.log(0.8));
    const disc = Math.min(config.disc * Math.min(scale, heightTier), width * 0.95 / config.ellipseRatio);

    return { width, height, disc };
}

export function collisionOverlap({ width, height, disc }, config = defaults) {
    // At the narrow end of a tier, allow deeper overlaps before the next jump.
    // The illustrations keep their exact dimensions throughout the tier.
    const density = 5 * disc ** 2 / (width * height);
    const compression = Math.max(0, density - 0.48) * 0.76;
    return config.overlap + Math.min(0.31, Math.round(compression * 50) / 50);
}

export function geometry(id, disc, config = defaults) {
    const { group, angle } = pieces[id];
    if (group === 'ellipse') {
        return {
            width: disc * config.ellipseRatio,
            height: disc * config.ellipseRatio * config.ellipseAspect,
            angle: config.ellipseAngle,
            tilt: config.ellipseTilt,
            mass: config.ellipseMass,
        };
    }
    const diameter = group === 'link' ? disc * config.linkRatio : disc;
    return {
        width: diameter,
        height: diameter,
        angle: group === 'link' ? 0 : angle,
        tilt: group === 'link' ? config.linkAngle : id === 'avatar' ? config.avatarAngle : config.discAngle,
        mass: group === 'link' ? config.linkMass : 1,
    };
}
