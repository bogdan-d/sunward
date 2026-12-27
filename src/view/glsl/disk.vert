uniform float uTime, uSpin;
varying vec3 vGas;
varying float vBeam;

void main() {
  float a = uv.x * 6.2831853;
  vec2 d = vec2(cos(a), sin(a));
  // Fold one sheet through the thickness of the disk, joining the layers at both rims.
  float fold = uv.y * 4.0, x = 1.0 - abs(mod(fold, 2.0) - 1.0);
  float layer = (floor(fold) - 1.5) * 0.667 * sin(x * 3.14159265);
  float size = (0.76 + 0.24 * uSpin) * (0.48 + 0.52 * smoothstep(0.25, 2.3, uTime));
  float r = 0.06 + size * x;
  float rise = 0.082 * layer + 0.032 * x * sin(3.0 * a + 8.0 * x - 1.9 * uTime);
  vec3 p = vec3(d * r, rise * (r + 0.24));
  vec3 tangent = mat3(modelViewMatrix) * vec3(-d.y, d.x, 0.0);
  vec4 seen = modelViewMatrix * vec4(p, 1.0);
  vBeam = dot(normalize(tangent), normalize(-seen.xyz));
  vGas = vec3(d * x, layer);
  gl_Position = projectionMatrix * seen;
}
