/** Everything here that others made. Maps were resized, recentred, recoloured and, where data was missing, filled in. */
export interface Credit {
  what: string
  who: string
  link: string
  /** for work whose licence asks to be named */
  licence?: string
  /** where to read it, if it is not in public/licences.txt */
  terms?: string
}

export const CREDITS: readonly Credit[] = [
  { what: 'Mercury, Mars and Saturn, clouds and radar map of Venus, Earth’s water', who: 'Solar System Scope', link: 'https://www.solarsystemscope.com/textures/', licence: 'CC BY 4.0', terms: 'https://creativecommons.org/licenses/by/4.0/' },
  { what: 'Jupiter, from the “Merged Cassini and Juno global map of Jupiter”', who: 'NASA, JPL-Caltech, SSI, SwRI, MSSS, ASI, INAF, JIRAM and Björn Jónsson', link: 'https://www.planetary.org/space-images/merged-cassini-and-juno', licence: 'CC BY 3.0', terms: 'https://creativecommons.org/licenses/by/3.0/' },
  { what: 'Cloud patterns on Venus, six days of ultraviolet pictures evened out, shifted with the wind, merged into one and coloured', who: 'ISAS/JAXA, Akatsuki ultraviolet imager', link: 'https://doi.org/10.17597/isas.darts/vco-00016', licence: 'ISAS Data Policy', terms: 'https://www.isas.jaxa.jp/en/researchers/data-policy/' },
  { what: 'The Milky Way', who: 'NASA’s Scientific Visualization Studio, from ESA/Gaia/DPAC data', link: 'https://svs.gsfc.nasa.gov/4851', licence: 'Gaia data: CC BY-NC 3.0 IGO', terms: 'https://creativecommons.org/licenses/by-nc/3.0/igo/' },
  { what: 'Shape of Amalthea, after Philip Stooke, resampled', who: 'I, Voyager by Charlie Whitfield', link: 'https://github.com/ivoyager/asset_downloads', licence: 'Apache 2.0' },
  { what: 'Constellation figures', who: 'd3-celestial by Olaf Frohn', link: 'https://github.com/ofrohn/d3-celestial', licence: 'BSD 3-Clause' },
  { what: 'Positions of the planets', who: 'astronomy-engine by Don Cross', link: 'https://github.com/cosinekitty/astronomy', licence: 'MIT' },
  { what: '3D drawing', who: 'three.js and its authors', link: 'https://threejs.org', licence: 'MIT' },
  { what: 'Typeface', who: 'Ysabeau by Christian Thalmann, who is also an astrophysicist', link: 'https://github.com/CatharsisFonts/Ysabeau', licence: 'OFL 1.1' },
  { what: 'Moons, comets, asteroids and spacecraft paths', who: 'NASA/JPL Horizons and Small-Body Database', link: 'https://ssd.jpl.nasa.gov' },
  { what: 'Earth by day and night, clouds and mountains', who: 'NASA Earth Observatory, GEBCO', link: 'https://science.nasa.gov/earth/earth-observatory/' },
  { what: 'The Moon and lunar elevations', who: 'NASA’s Scientific Visualization Studio, LRO, LOLA', link: 'https://svs.gsfc.nasa.gov/4720' },
  { what: 'Mercury’s elevations', who: 'MESSENGER, NASA, USGS Astrogeology', link: 'https://astrogeology.usgs.gov/search/map/mercury_messenger_global_dem_665m' },
  { what: 'Mercury’s detail, moons of Jupiter, Phobos, Ceres and Vesta', who: 'NASA, JPL-Caltech, USGS Astrogeology, Philip Stooke, Johns Hopkins APL, Carnegie Institution, UCLA, MPS, DLR, IDA', link: 'https://astrogeology.usgs.gov' },
  { what: 'Mountains of Mars', who: 'NASA, MOLA science team', link: 'https://pds-geosciences.wustl.edu/missions/mgs/megdr.html' },
  { what: 'Moons of Saturn and Neptune, and Jupiter’s colours', who: 'NASA, JPL-Caltech, Space Science Institute, Lunar and Planetary Institute, University of Arizona, USGS', link: 'https://science.nasa.gov/photojournal/' },
  { what: 'Moons of Uranus, and Deimos', who: 'NASA, JPL-Caltech, USGS/Tammy Becker, Solar System Simulator', link: 'https://science.nasa.gov/3d-resources/' },
  { what: 'Density of Saturn’s rings', who: 'Cassini UVIS, Colwell and others 2010, PDS Ring-Moon Systems Node', link: 'https://pds-rings.seti.org' },
  { what: 'Pluto and Charon', who: 'NASA, Johns Hopkins APL, Southwest Research Institute, Lunar and Planetary Institute', link: 'https://science.nasa.gov/mission/new-horizons/' },
  { what: 'Shapes of small bodies', who: 'Robert Gaskell, Peter Thomas and others, PDS Small Bodies Node, NAIF', link: 'https://sbn.psi.edu' },
  { what: 'Stars', who: 'SKY2000 by Myers and others, Bright Star Catalogue by Hoffleit and Warren, through VizieR at CDS, Strasbourg, with names from the IAU', link: 'https://vizier.cfa.harvard.edu' },
  { what: 'The star map', who: 'HYG 4.4 by David Nash, adapted, Gaia Catalogue of Nearby Stars by the Gaia Collaboration, ESA/Gaia/DPAC, NASA Exoplanet Archive, Eric Mamajek’s table of dwarf stars', link: 'https://codeberg.org/astronexus/hyg', licence: 'CC BY-SA 4.0' },
  { what: 'Voyager and New Horizons models', who: 'NASA', link: 'https://science.nasa.gov/3d-resources/' },
]
