varying vec3 vPuff;
varying vec4 vColor;

void main() {
  float r2 = dot(vPuff.xy,vPuff.xy);
  float density = 1.-smoothstep(.045,1.,r2);
  float curl = 0.;
  if (vPuff.z >= 0.) {
    curl = noise(vPuff*2.7);
    #ifndef LEAN
      curl += .46*noise(vPuff*7.4);
    #endif
  }
  gl_FragColor = vColor * vec4(vec3(1.+.33*curl),density*max(0.,.9+curl));
}
