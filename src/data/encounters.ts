export type EncounterId = 'lighthouse' | 'heart' | 'nursery' | 'magnetar' | 'dance' | 'orphan' | 'dying' | 'collision' | 'galactic-age'
type Position = [number, number, number]

export interface Encounter {
  id: EncounterId
  title: string
  description: string
  duration: number
  loop?: boolean
  /** In local scene units. A diffuse cloud has no solid surface. */
  radius: number
  views: [label: string, eye: Position, centre?: Position | 'primary', framing?: 'fixed'][]
  cues?: [label: string, seconds: number, view?: number][]
  /** Switch the model at the same instant, leaving the observer and playback alone. */
  choices?: readonly string[]
  /** Offer to show heat instead of light. */
  infrared?: boolean
}

export const ENCOUNTERS: Encounter[] = [
  {
    id: 'lighthouse', title: 'The lighthouse', duration: 24, loop: true, radius: 1,
    description: 'A pulsar sweeps two narrow beams across space. Move into the beam to see a pulse. The rotation is slowed down.',
    views: [['Beam crossing',[0,4,6.9282],undefined,'fixed'], ['Above the pole',[1,6,0]], ['Near the star',[2.42,.4,1.8],undefined,'fixed']],
    cues: [['Catch a pulse',2,0]],
  },
  {
    id: 'heart', title: 'The dark heart', duration: 32, loop: true, radius: 2.45,
    description: 'The arch is the far side of the disk. Turn off the colour and brightness shifts to isolate the bending of light, then compare with straight rays. The clock is for an observer hovering here.',
    choices: ['Full relativity', 'Lensing only', 'Straight rays'],
    views: [['Across the disk',[0,7,37]], ['Photon ring',[6,5,13]], ['Above the jets',[-6,35,7]]],
  },
  {
    id: 'nursery', title: 'The stellar nursery', duration: 48, radius: .075,
    description: 'Watch a cloud contract and feed a newborn star. Compare cores at the same age. A rotating disk gathers around the star and jets escape through the poles.',
    choices: ['Standard core', 'Dense core', 'Diffuse core'],
    views: [['Core',[1,.5,10.5]], ['Young disk',[.62,.76,3.65],undefined,'fixed'], ['Second star',[-4.8,3,-.9],[-4.6,2.1,-3.7],'fixed'], ['Clouds',[2,2,20],[0,0,-1]]],
    cues: [['Collapse',12,0], ['After 2,500 years',25,1], ['Passing shadow',36,2], ['Outflows',42,0]],
  },
  {
    id: 'magnetar', title: 'The magnetar', duration: 24, loop: true, radius: 1,
    description: 'Follow the loops of a neutron star’s magnetic field. A sudden release of energy lights the arches above its crust.',
    views: [['Field lines',[0,1.3,9.3]], ['Crust',[0,2,2],undefined,'fixed'], ['Pole',[.7,6,1]]],
    cues: [['First eruption',4.25,0], ['Second eruption',16.25,0]],
  },
  {
    id: 'dance', title: 'The final dance', duration: 40, radius: 3.6,
    description: 'Compare pairs of neutron stars by mass in Suns. Gravitational waves drain their orbit. The remnant and the glow of the ejecta are possible outcomes of each merger.',
    views: [['Binary',[2.6,8.5,10]], ['Along the orbit',[1,.3,11]], ['Ejecta',[3,12,32]]],
    choices: ['1.4 + 1.4', '1.3 + 1.1', '1.9 + 1.5'],
    cues: [['Tidal arms',19.5,0], ['Contact',20,0], ['Remnant',22,1], ['Kilonova',34,2]],
  },
  {
    id: 'orphan', title: 'The orphan world', duration: 48, loop: true, radius: 1,
    description: 'This imagined planet has no sun. Heat escapes through fractures in the crust, and charged particles trapped in its magnetic field light the polar skies. A rotation takes 48 seconds here.',
    views: [['Nightside',[.85,.75,3.98]], ['Auroral oval',[.1,2.1,1.56]], ['Lava fields',[.6,.03,1.31],undefined,'fixed']],
  },
  {
    id: 'dying', title: 'The dying star', duration: 48, radius: .08,
    description: 'The exposed core of a star lights up layers of gas shed at the end of its life. Look for the white dwarf inside the expanding shells.',
    views: [['Shells',[1.6,1.3,29]], ['White dwarf',[.36,.18,.63],undefined,'fixed'], ['Polar outflow',[2,1.3,44]]],
    cues: [['Inner shell',14,0], ['Brightest glow',22,0], ['Outer limits',48,2]],
  },
  {
    id: 'collision', title: 'The galactic collision', duration: 60, radius: 0,
    description: 'Two spiral galaxies meet. Gravity stretches the disks into tidal tails before the pair settles into one galaxy.',
    views: [['Overview',[2,36,23],[1,0,0]], ['Edge on',[0,-7.7,15.2],'primary'], ['In the disk',[3.8,.8,.15],'primary','fixed'], ['Tidal tails',[17,67,40]], ['Nuclei',[4,21,14]]],
    cues: [['First pass',10.4,4], ['Longest tails',24,3], ['Second pass',38.2,4], ['Remnant',55,4]],
  },
  {
    id: 'galactic-age', title: 'The galactic age', duration: 60, radius: 0, infrared: true,
    description: 'An imagined civilisation spreads from the Sun and builds a swarm around star after star. Each goes dark to the eye but shines on in infrared. Fast ships cross the galaxy while it has barely turned. With slow ones the turning galaxy does half the work.',
    choices: ['10% of light speed', '1% of light speed', 'Like today’s probes'],
    views: [['Overview',[0,23,17]], ['From home',[11.6,2.2,3.1],[8.2,0,0],'fixed'], ['Edge on',[3,2.4,26]], ['The centre',[2.6,2,4.2],undefined,'fixed']],
    cues: [['First ships',3,1], ['A dark bubble',11,0], ['Nearly all',46,0], ['Type III',56,0]],
  },
]
