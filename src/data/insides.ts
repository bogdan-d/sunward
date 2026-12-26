import type { BodyId } from './bodies.ts'

/** One shell of a world's interior, from the centre outwards. Temperatures are model estimates in °C. */
export interface Layer {
  name: string
  made: string
  /** outer radius, km */
  to: number
  /** at the inner and outer edge */
  heat: readonly [number, number]
  color: string
  /** how brightly it glows, 0 for cold */
  glow: number
}

const layer = (name: string, made: string, to: number, heat: readonly [number, number], color: string, glow: number): Layer => ({ name, made, to, heat, color, glow })

export const INSIDES: Partial<Record<BodyId, readonly Layer[]>> = {
  sun: [
    layer('Core', 'Hydrogen fusing into helium', 174000, [15700000, 7000000], '#ffe9b8', 1.55),
    layer('Radiative zone', 'Light takes thousands of years to struggle through', 496000, [7000000, 2000000], '#ffac3d', 1.25),
    layer('Convective zone', 'Hot gas boils up, cools and sinks', 695700, [2000000, 5500], '#e8541c', 1.1),
  ],
  mercury: [
    layer('Inner core', 'Solid iron and nickel', 1000, [1800, 1700], '#ffd796', 1.15),
    layer('Outer core', 'Liquid iron with sulphur and silicon', 2074, [1700, 1400], '#ff9440', 1.2),
    layer('Mantle', 'Rock', 2404, [1400, 400], '#8a3f22', 0.5),
    layer('Crust', 'Rock darkened by graphite', 2440, [400, 170], '#a59786', 0.1),
  ],
  venus: [
    layer('Core', 'Iron and nickel, perhaps partly liquid', 3500, [4700, 3700], '#ffbd66', 1.4),
    layer('Mantle', 'Hot rock that slowly flows', 6020, [3700, 1400], '#c24a1f', 0.75),
    layer('Crust', 'Basalt', 6052, [900, 460], '#7a5236', 0.2),
  ],
  earth: [
    layer('Inner core', 'Solid iron and nickel', 1221, [5400, 5200], '#ffe3a6', 1.3),
    layer('Outer core', 'Liquid iron and nickel, which makes the magnetic field', 3480, [5000, 3700], '#ff9a30', 1.1),
    layer('Lower mantle', 'Hot rock that slowly flows', 5701, [3700, 1600], '#d9501e', 0.85),
    layer('Upper mantle', 'Softer rock that carries the continents', 6346, [1600, 600], '#93361a', 0.5),
    layer('Crust', 'Basalt under the oceans, granite under the land', 6371, [600, 15], '#7c6650', 0.1),
  ],
  moon: [
    layer('Inner core', 'Solid iron', 240, [1450, 1400], '#ffd48a', 1.15),
    layer('Outer core', 'Liquid iron', 330, [1400, 1350], '#ff9d45', 1.2),
    layer('Soft layer', 'Partly molten rock', 480, [1350, 1300], '#c9501f', 0.7),
    layer('Mantle', 'Rock', 1697, [1300, 200], '#6d4a3a', 0.25),
    layer('Crust', 'Pale rock, thicker on the far side', 1737, [200, -20], '#b9b2a6', 0.05),
  ],
  mars: [
    layer('Inner core', 'Solid iron and nickel', 613, [2200, 2100], '#ffd58c', 1.15),
    layer('Outer core', 'Liquid iron with lighter elements', 1665, [2100, 1900], '#ff9540', 1.2),
    layer('Molten layer', 'Liquid rock around the core', 1830, [1900, 1700], '#e85a20', 0.95),
    layer('Mantle', 'Rock', 3340, [1700, 300], '#8d3b20', 0.45),
    layer('Crust', 'Basalt, about 50 km thick', 3390, [230, -60], '#b0693f', 0.1),
  ],
  jupiter: [
    layer('Fuzzy core', 'Rock and ice dissolved in hydrogen', 35000, [20000, 15000], '#ffcf8c', 1.15),
    layer('Metallic hydrogen', 'Hydrogen squeezed until it conducts like a metal', 55900, [15000, 6000], '#7f8fc4', 0.8),
    layer('Liquid hydrogen', 'The solar system’s largest ocean, thinning into gas and cloud', 71492, [6000, -110], '#c78e62', 0.35),
  ],
  saturn: [
    layer('Fuzzy core', 'Rock and ice dissolved in hydrogen', 35000, [12000, 9000], '#ffd292', 1.15),
    layer('Metallic hydrogen', 'With helium raining down through it', 38000, [9000, 7000], '#8b98c2', 0.8),
    layer('Liquid hydrogen', 'Thinning into gas and cloud', 60268, [7000, -140], '#d9b679', 0.35),
  ],
  uranus: [
    layer('Core', 'Rock and iron', 5000, [6000, 5000], '#ffbf7d', 1.3),
    layer('Icy mantle', 'A hot, dense fluid of water, ammonia and methane', 20000, [5000, 1700], '#3f8fae', 0.6),
    layer('Outer layer', 'Hydrogen, helium and methane', 25559, [1700, -200], '#a5dadf', 0.25),
  ],
  neptune: [
    layer('Core', 'Rock and iron', 5000, [6000, 5000], '#ffbf7d', 1.3),
    layer('Icy mantle', 'A hot, dense fluid where it may rain diamonds', 20000, [5000, 1700], '#2c6fb0', 0.6),
    layer('Outer layer', 'Hydrogen, helium and methane', 24764, [1700, -200], '#7fb2ea', 0.25),
  ],
  io: [
    layer('Core', 'Iron and iron sulphide, probably liquid', 900, [1700, 1500], '#ffb657', 1.4),
    layer('Mantle', 'Mostly solid rock with pockets of magma', 1790, [1500, 1300], '#df5a1f', 0.95),
    layer('Crust', 'Basalt and sulphur', 1822, [1200, -160], '#d9c65a', 0.1),
  ],
  europa: [
    layer('Core', 'Iron and iron sulphide', 600, [1300, 1200], '#ffb35e', 1.2),
    layer('Rocky mantle', 'Rock', 1430, [1200, 30], '#7b4632', 0.35),
    layer('Ocean', 'Salt water, twice as much as on Earth', 1531, [0, -3], '#1f6fb5', 0.45),
    layer('Ice shell', 'Water ice', 1561, [-3, -170], '#e6eef2', 0.15),
  ],
  ganymede: [
    layer('Core', 'Liquid iron, which makes its magnetic field', 800, [1500, 1200], '#ffb35e', 1.2),
    layer('Rocky mantle', 'Rock', 1700, [1200, 230], '#7b4632', 0.35),
    layer('Dense ice', 'Ice packed tight by pressure', 2380, [30, 7], '#8fb3c9', 0.2),
    layer('Ocean', 'Salt water', 2480, [7, -20], '#1f6fb5', 0.45),
    layer('Ice shell', 'Water ice', 2634, [-20, -160], '#d8dfe2', 0.12),
  ],
  enceladus: [
    layer('Porous core', 'Rock soaked with hot water', 192, [100, 1], '#9a6a4c', 0.4),
    layer('Ocean', 'Salt water that feeds the geysers', 231, [1, 0], '#1f7ac0', 0.5),
    layer('Ice shell', 'Thinnest at the south pole', 252, [0, -198], '#eef4f7', 0.15),
  ],
  titan: [
    layer('Rocky core', 'Rock with water locked inside', 2035, [700, 230], '#8a5638', 0.35),
    layer('Slushy ice', 'Dense ice with pockets of warm water', 2405, [30, -20], '#6f9fbd', 0.25),
    layer('Ice shell', 'Water ice under dunes and methane seas', 2575, [-20, -180], '#d9c7a0', 0.12),
  ],
  pluto: [
    layer('Rocky core', 'Rock with water locked inside', 850, [700, 230], '#8a5638', 0.35),
    layer('Possible ocean', 'Water, perhaps with ammonia', 980, [0, -70], '#2a6d9e', 0.35),
    layer('Ice shell', 'Water ice as hard as rock', 1188, [-70, -230], '#dfe5e6', 0.12),
  ],
}
