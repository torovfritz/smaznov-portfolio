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
export const collisionClearance = 0.012;

export const defaults = {
    disc: 355,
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
    spin: 0.4,
    linkAngle: 26,
    discAngle: 32,
    avatarAngle: 9,
    ellipseAngle: -45,
    ellipseTilt: 11,
    wallSpeed: 780,
    validate: true,
};

export function sceneSize(width, height, config = defaults) {
    const heightScale = height / (2.65 * config.disc);
    const maxScale = heightScale >= 1
        ? 1.2 ** Math.floor(Math.log(heightScale) / Math.log(1.2))
        : heightScale;
    const diameter = (scale) => config.disc * Math.min(scale * Math.min(1, heightScale), maxScale);
    const footprint = (3 + 3 * config.linkRatio ** 2 + config.ellipseRatio ** 2 * config.ellipseAspect) /
        (3 + 3 * defaults.linkRatio ** 2 + defaults.ellipseRatio ** 2 * defaults.ellipseAspect);
    // Also leave enough area for full-size contact outlines at the available height.
    const needsRoom = (scale, threshold, span, area) => {
        const size = diameter(scale);
        const minimum = Math.max(threshold, size * span, size ** 2 / height * area * footprint);
        return width <= minimum;
    };

    let scale = 1;
    if (needsRoom(scale, 922, 2.58, 7)) {
        scale = 308 / 355;
        if (needsRoom(scale, 661, 2.14, 6.55)) {
            scale = 262 / 355;
            let threshold = 550;
            while (needsRoom(scale, threshold, 2.12, 6.55)) {
                scale *= 0.85;
                threshold *= 0.85;
            }
        }
    } else if (width >= 1680) {
        scale = 1.2 ** (1 + Math.floor(Math.log(width / 1680) / Math.log(1.2)));
    }
    const disc = Math.min(diameter(scale), width / (config.ellipseRatio * (1 + collisionClearance)));

    const nextRatio = scale === 1 ? 308 / 355 : scale === 308 / 355 ? 262 / 308 : 0.85;
    return { width, height, disc, nextDisc: disc * nextRatio };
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
