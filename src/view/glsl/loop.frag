uniform float uTime;
uniform vec3 uStar; // colour of the star
uniform float uWhite;

uniform float uDim;
varying vec2 vAt;
varying float vSeed, vLife, vEdge;

vec3 tint(vec3 c) { return mix(c, vec3(dot(c, vec3(0.48, 0.38, 0.14))) * 1.25, uWhite) * uStar; }

void main() {
  float t = uTime * 0.05;
  float fray = noise(vec3(vAt.x * 5.0 - t * 2.0, vAt.y * 1.4, vSeed * 91.0)) * 0.55;
  float threads = 0.5 + 0.5 * noise(vec3(vAt.x * 9.0 - t * 5.0, vAt.y * 6.0, vSeed * 53.0));
  float body = (1.0 - smoothstep(0.0, 1.0, abs(vAt.y + fray * 0.8)));
  float bright = body * (0.25 + threads) * vLife * smoothstep(0.0, 0.05, vAt.x) * (1.0 - smoothstep(0.95, 1.0, vAt.x));
  vec3 color = mix(vec3(1.0, 0.26, 0.04), vec3(1.0, 0.66, 0.26), threads * body);
  gl_FragColor = vec4(tint(color) * bright * 1.45 * mix(0.10, 1.0, vEdge) * (1.0 - uDim), 1.0);
}
