// The eight blocks Wickdeep is made of, plus the gate frame and bedrock. Each block
// knows its colour, how long it takes to break, what it drops, and how much light it
// eats: the last number is what makes the Gloam a threat, because it swallows light
// instead of passing it on.

export const B = {
  AIR: 0,
  ASH: 1,
  LICHEN: 2,
  SAND: 3,
  ASHVEIN: 4,
  EMBER: 5,
  LAMP: 6,
  BRICK: 7,
  GLOAM: 8,
  GATE: 9,
  BEDROCK: 10,
};

// color: base rgb. shade is folded in per face by the mesher.
// hardness: seconds to mine. lightCost: how much light a step loses crossing it.
// emissive: blocks that glow and are drawn at full brightness.
// drop: what mining it gives back ('lamp', 'brick', 'sand', 'ember', or null).
export const BLOCKS = [
  // AIR
  { name: 'air', color: [0, 0, 0], solid: false, hardness: 0, lightCost: 1, emissive: 0 },
  {
    name: 'Ashstone',
    color: [0.36, 0.35, 0.42],
    speckle: [0.29, 0.28, 0.35],
    solid: true,
    hardness: 0.42,
    lightCost: 5,
    emissive: 0,
    drop: 'brick',
  },
  {
    name: 'Gloamoss',
    color: [0.24, 0.44, 0.36],
    speckle: [0.18, 0.34, 0.29],
    solid: true,
    hardness: 0.5,
    lightCost: 4,
    emissive: 0,
    drop: 'brick',
  },
  {
    name: 'Palegrit',
    color: [0.62, 0.55, 0.4],
    speckle: [0.52, 0.46, 0.34],
    solid: true,
    hardness: 0.24,
    lightCost: 3,
    emissive: 0,
    drop: 'sand',
    falls: true,
  },
  {
    name: 'Ashvein',
    color: [0.55, 0.45, 0.55],
    speckle: [0.95, 0.62, 0.28],
    solid: true,
    hardness: 0.62,
    lightCost: 5,
    emissive: 0.05,
    drop: 'lamp',
  },
  {
    name: 'Embercore',
    color: [1.0, 0.58, 0.22],
    solid: true,
    hardness: 0.85,
    lightCost: 3,
    emissive: 1,
    drop: 'ember',
    light: 12,
  },
  {
    name: 'Lampstone',
    color: [0.52, 0.97, 0.86],
    solid: true,
    hardness: 0.3,
    lightCost: 2,
    emissive: 1,
    drop: null,
    light: 15,
  },
  {
    name: 'Kilnbrick',
    color: [0.47, 0.4, 0.38],
    speckle: [0.4, 0.33, 0.31],
    solid: true,
    hardness: 0.3,
    lightCost: 5,
    emissive: 0,
    drop: 'brick',
  },
  {
    name: 'Gloam',
    color: [0.2, 0.09, 0.3],
    speckle: [0.36, 0.15, 0.5],
    solid: true,
    hardness: 1.5,
    lightCost: 9,
    emissive: 0.08,
    drop: null,
    gloam: true,
  },
  {
    name: 'Gate',
    color: [0.85, 0.72, 0.5],
    solid: true,
    hardness: 0,
    lightCost: 1,
    emissive: 0.85,
    drop: null,
    light: 15,
    unbreakable: true,
  },
  {
    name: 'Bedrock',
    color: [0.13, 0.12, 0.16],
    solid: true,
    hardness: 0,
    lightCost: 6,
    emissive: 0,
    unbreakable: true,
  },
];

// What the hotbar offers: the three things you can place.
export const HOTBAR = [
  { block: B.LAMP, key: 'lamp', label: 'Lampstone', hint: 'holds the dark back' },
  { block: B.BRICK, key: 'brick', label: 'Kilnbrick', hint: 'unlit, it will rot' },
  { block: B.SAND, key: 'sand', label: 'Palegrit', hint: 'falls when unsupported' },
];

export const isSolidId = (id) => id !== B.AIR;
export const blockOf = (id) => BLOCKS[id] ?? BLOCKS[0];
