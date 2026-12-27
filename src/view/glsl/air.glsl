// Atmosphere as exponential layers. Lengths in planet radii, `tau` values are optical depths looking straight up.
uniform vec3 uRayleigh;
uniform float uRayleighHeight;
uniform vec3 uMie;
uniform vec3 uMieAbsorb;
uniform float uMieHeight;
uniform vec3 uOzone;
uniform float uAirTop;
uniform sampler2D uSunlit;

const vec2 SUNLIT = vec2(128.0, 32.0); // size of the table
const float BELOW = 0.1;               // how far below the horizon it goes

// Colour of direct sunlight that has come down through the air to altitude h, for a Sun whose zenith cosine is c there.
vec3 sunThroughAir(float h, float c) {
  float horizon = -sqrt(max(0.0, 1.0 - 1.0 / ((1.0 + h) * (1.0 + h))));
  vec2 at = sqrt(clamp(vec2((c - horizon + BELOW) / (1.0 - horizon + BELOW), h / uAirTop), 0.0, 1.0)); // most detail where it changes most
  return texture2D(uSunlit, (at * (SUNLIT - 1.0) + 0.5) / SUNLIT).rgb;
}
