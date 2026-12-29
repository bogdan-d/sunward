varying vec3 vLight;
varying float vCloud;

void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(p, p);
  if (r2 > 1.0) discard;
  float soft = 1.0 - r2;
  soft *= soft;
#ifdef DUST
  gl_FragColor = vec4(vLight, vCloud * soft * soft);
#else
  float halo = soft * soft;
  float light = mix(exp2(-13.0 * r2) + 0.085 * halo, halo, vCloud);
  gl_FragColor = vec4(vLight * light, 1.0);
#endif
}
