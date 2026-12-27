uniform float uLayer, uSpread;
varying vec3 vLocal;
varying float vCos;

void main() {
  vec3 n = position;
  vec3 ripple = sin(n.yzx * 11.0 + 1.8 * cos(n.zxy * 9.0) + uLayer);
  float relief = dot(ripple, vec3(0.5, 0.3, 0.2));
  float r = 1.0 - 0.22 * uLayer * uSpread + relief * mix(0.045, 0.19, uLayer);
  vec4 p = modelViewMatrix * vec4(n * r, 1.0);
  vLocal = n;
  vCos = dot(normalize(normalMatrix * n), normalize(p.xyz));
  gl_Position = projectionMatrix * p;
}
