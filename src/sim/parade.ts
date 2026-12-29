import { Body, Equator, Horizon, MakeTime, Observer } from 'astronomy-engine'

// Izaña, Tenerife. https://www.iac.es/en/observatorios-de-canarias/teide-observatory
export const TEIDE = new Observer(28 + 18 / 60 + 4 / 3600, -(16 + 30 / 60 + 38 / 3600), 2390)
const planets = [Body.Mercury, Body.Venus, Body.Mars, Body.Jupiter, Body.Saturn, Body.Uranus, Body.Neptune]

/** Topocentric apparent positions, without atmospheric refraction or a terrain mask. */
export function paradeAt(ut: number) {
  const time = MakeTime(ut)
  const locate = (name: Body) => {
    const { ra, dec } = Equator(name, time, TEIDE, true, true)
    const { altitude, azimuth } = Horizon(time, TEIDE, ra, dec)
    return { name, altitude, azimuth }
  }
  return { planets: planets.map(locate), sun: locate(Body.Sun) }
}
