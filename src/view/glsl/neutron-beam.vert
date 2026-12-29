uniform float uTime, uPower, uSlope, uExtent;
uniform vec3 uTint;

void main() {
  float id = float(gl_InstanceID), k = floor(id * 0.5);
  float pole = 1.0 - 2.0 * mod(id, 2.0);
  float s = uv.y, h = 0.97 + s * uExtent, radius = h * uSlope;
  float spin = uTime * 0.78539816;
  float wave = 4.8 * h - 4.0 * spin;
  float knot = pow(0.5 + 0.5 * cos(wave), 8.0);
  float seed = fract(k * 0.618034);
  bool veil = k == 0.0, core = k == 1.0;
  float phi = 2.399963 * k + pole * (0.36 * h + 0.12 * sin(wave + k));
  vec2 d = vec2(cos(phi), sin(phi));
  float spread = (veil || core) ? 0.0 : (0.27 + 0.73 * seed);
  vec2 offset = radius * spread * d;
  vec3 at = vec3(offset.x, h * pole, offset.y);
  vec2 slope = uSlope * spread * d + 0.36 * pole * vec2(-offset.y, offset.x);
  vec3 tangent = vec3(slope.x, pole, slope.y);
  float width = veil ? 1.32 * radius : core ? 0.12 + radius * 0.21 : 0.022 + 0.039 * radius;
  float body = veil ? 0.19 : core ? 2.6 : 0.065 + 0.13 * seed;
  float streak = 0.68 + 0.32 * sin(2.1 * h + 11.0 * k - 2.0 * spin);
  float fade = (1.0 - smoothstep(0.40, 1.0, s)) / (1.0 + 3.5 * s);
  vec3 colour = core ? mix(uTint, vec3(1.0), 0.55) : uTint;
  ribbon(at, tangent, 2.0 * uv.x - 1.0, width, colour * (uPower * fade * body * (streak + 0.71 * knot)), veil ? 0.0 : 0.87);
}
