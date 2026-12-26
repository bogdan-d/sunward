// Atmosphere as exponential layers. Lengths in planet radii, `tau` values are optical depths looking straight up.
uniform vec3 uRayleigh;
uniform float uRayleighHeight;
uniform vec3 uMie;
uniform vec3 uMieAbsorb;
uniform float uMieHeight;
uniform vec3 uOzone;

// Optical depth from altitude h towards zenith cosine c, relative to looking straight up from the ground.
// Closed form by C. Schueler, "An Approximation to the Chapman Grazing-Incidence Function".
float airmass(float h, float c, float scaleHeight) {
  float X = 1.0 / scaleHeight, x = X + h / scaleHeight;
  float k = sqrt(1.5707963 * x);
  float up = k / ((k - 1.0) * abs(c) + 1.0) * exp(-h / scaleHeight);
  if (c >= 0.0) return up;
  float x0 = sqrt(max(0.0, 1.0 - c * c)) * x;
  return 2.0 * sqrt(1.5707963 * x0) * exp(min(X - x0, 60.0)) - up;
}

// Path through a uniform ozone layer from 0.0024 to 0.0055 radii (15 to 35 km on Earth).
float ozonePath(float h, float c) {
  float r = 1.0 + h, b = r * c, q = r * r * (1.0 - c * c);
  const float lo = 1.0024, hi = 1.0055;
  float far = sqrt(max(0.0, hi * hi - q)), near = q < lo * lo ? sqrt(lo * lo - q) : 0.0;
  float path = c >= 0.0 && r > lo ? max(0.0, far - max(b, 0.0)) : c >= 0.0 ? far - near : 2.0 * (far - near);
  return path / (hi - lo);
}

vec3 airDepth(float h, float c) {
  return uRayleigh * airmass(h, c, uRayleighHeight) + (uMie + uMieAbsorb) * airmass(h, c, uMieHeight) + uOzone * ozonePath(h, c);
}

// Colour of direct sunlight that has come down through the air to altitude h.
vec3 sunThroughAir(float h, float c) { return exp(-airDepth(h, c)); }
