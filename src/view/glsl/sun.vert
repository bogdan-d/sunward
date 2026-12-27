uniform mat3 uSpin;
uniform vec4 uTide; // towards the hole, and the strength of the tide
uniform vec3 uAcross;
uniform float uCore;
varying vec3 vLocal, vPoint, vNormal;

void main() {
  vLocal = normalize(position);
  vec3 p = uSpin * position, axis = uTide.xyz;
  float x = dot(p, axis), pull = uTide.w;
  // Stretch along the line of centres. The near side feels a much stronger pull than the far side.
  vec3 across = p - axis * x;
  float width = (1.0 - pull * (0.48 + 0.40 * x)) * uCore;
  float along = x * (1.0 + pull * (0.40 + x * (0.26 + 0.18 * x))) - 0.88 * pull;
  vPoint = across * width + axis * along;
  // Normal to the distorted photosphere, while the markings travel with the gas.
  float slope = 1.0 + pull * (0.40 + x * (0.52 + 0.54 * x));
  vNormal = across * slope + axis * (x * width + 0.40 * pull * uCore * (1.0 - x * x));
  if (pull > 0.0) {
    // The part that breaks away first is already turning into orbit.
    float bend = pull * pull * (0.16 + 0.12 * (1.0 - uCore));
    vPoint += uAcross * (bend * (x + 1.0) * (x + 1.0));
    vNormal -= axis * (2.0 * bend * (x + 1.0) * dot(vNormal, uAcross) / slope);
    float wave = sin(17.0 * p.y + 21.0 * p.z + 9.0 * pull) * sin(10.0 * p.x - 19.0 * p.z + 8.0 * uCore);
    vPoint += across * wave * (0.035 + 0.04 * (1.0 - uCore)) * pull * pull * uCore;
  }
  gl_Position = projectionMatrix * modelViewMatrix * vec4(vPoint, 1.0);
}
