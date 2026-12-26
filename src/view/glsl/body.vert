uniform vec3 uAxes; // polar axis is shorter than 1 on flattened planets
uniform mat3 uSpin; // body axes to scene axes
varying vec2 vUv;
varying vec3 vLocal;  // on the unit sphere, body axes
varying vec3 vPoint;  // in body radii, scene axes
varying vec3 vNormal;

void main() {
  vUv = uv;
  vLocal = normalize(position);
  vPoint = uSpin * (position * uAxes);
#ifdef SHAPED
  vNormal = uSpin * normal;
#else
  vNormal = uSpin * (position / uAxes);
#endif
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
