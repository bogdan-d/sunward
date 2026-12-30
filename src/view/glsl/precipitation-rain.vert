attribute vec4 aDrop;
uniform vec3 uShift[3], uFall[3], uLight;
uniform float uStorm, uFlash;
uniform bool uMethane;
varying vec2 vDrop;
varying vec4 vColor;

void main() {
  int band = gl_InstanceID % 3;
  // Wrap in a body-fixed cube, fading out before a drop crosses any face.
  vec3 p = (fract(aDrop.xyz + uShift[band]) - .5) * 32.;
  float range = length(p);
  float opacity = smoothstep(3.,4.8,range) * (1.-smoothstep(11.,16.,range));
  if (opacity == 0.) { gl_Position = vec4(2.,2.,2.,1.); return; }

  // Rig enlarges the bridge above the terrain. Its near plane is always 5 cm in cabin units.
  float nearPlane = projectionMatrix[3].z;
  float metre = (nearPlane > 0. ? nearPlane : -.5*nearPlane) * 20.;
  mat3 frame = mat3(modelViewMatrix) * (metre / length(modelViewMatrix[0].xyz));
  vec3 centre = modelViewMatrix[3].xyz + frame*p;
  vec3 fall = frame*uFall[band];
  vec3 across = normalize(cross(normalize(fall),normalize(-centre)) + vec3(1e-6));
  float size = .66 + .7*aDrop.w;
  float width = (uMethane ? .009 : .005) + range*.00085;
  vec3 corner = across * metre * width * position.x + fall * (uMethane ? .024 : .019) * position.y;
  gl_Position = projectionMatrix * vec4(centre + corner*size,1.);
  vDrop = position.xy;
  vec3 tint = uMethane ? vec3(1.,.79,.44) : vec3(.63,.8,1.);
  vColor = vec4(tint*(.16+1.6*uLight) + vec3(.65,.78,1.)*uFlash, opacity*uStorm*(.32+.34*aDrop.w));
}
