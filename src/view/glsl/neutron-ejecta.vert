uniform float uSpread;
varying vec3 vLocal;
varying float vCos;

void main() {
  vec3 n = position;
  vec3 folds = sin(n.yzx * 9.0 + 1.65 * cos(n.zxy * 7.0));
  float relief = dot(folds, vec3(0.048, 0.059, 0.027));
  float radius = 0.92 + 3.28 * uSpread;
  float shape = 0.84 + 0.23 * n.y * n.y + relief;
  vec4 p = modelViewMatrix * vec4(n * radius * shape, 1.0);
  vLocal = n;
  vCos = dot(normalize(normalMatrix * n), normalize(p.xyz));
  gl_Position = projectionMatrix * p;
}
