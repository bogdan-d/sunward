uniform float uWind;
varying vec3 vGas;
varying float vFacing;

void main() {
  float a = 6.2831853 * uv.x;
  vec2 dir = vec2(cos(a), sin(a));
  float y = position.y * sqrt(uWind), h = abs(y);
  float wave = sin(dir.x*7.0 + 26.0*y) * sin(dir.y*5.0 + 19.0*h);
  float width = 0.64 * uWind * sqrt(h * (h + 0.22)) * (1.0 + .11*wave + .07*sin(h*28.0));
  vec3 p = vec3(width * dir.x, y, width * dir.y);
  vec3 n = vec3(width * dir.x, -0.36 * uWind * uWind * (h + 0.11) * sign(y), width * dir.y);
  vec4 seen = modelViewMatrix * vec4(p, 1.0);
  vFacing = dot(normalMatrix * n, seen.xyz) / max(length(normalMatrix * n) * length(seen.xyz), 1e-7);
  vGas = p;
  gl_Position = projectionMatrix * seen;
}
