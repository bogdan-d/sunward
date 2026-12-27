varying vec3 vRay;
uniform vec3 uUp,uSun,uHaze,uZenith,uGlow;
uniform float uAir,uDust,uTime,uSunSize;
void main(){
  vec3 ray = normalize(vRay);
  float h = max(0.,dot(ray,uUp));
  float angle = clamp(dot(ray,uSun),-1.,1.);
  float day = smoothstep(-.2,-.01,dot(uSun,uUp));
  // Optical path grows at grazing angles but remains finite on a curved planet.
  float path = inversesqrt(h*h+.007);
  float horizon = 1.-exp(-.26*(path-1.));
  float molecular = .75*(1.+angle*angle);
  float haze = .026 / max(.002,1.04-angle);
  vec3 color = mix(uZenith*(.62+.38*molecular),uHaze,horizon);
  float radius = length(ray-uSun);
  float w = max(fwidth(radius)*.6,.0001);
  float disc = 1.-smoothstep(uSunSize-w,uSunSize+w,radius);
  color += uGlow * (.72*haze + 1.8*pow(max(0.,angle),380.) + 8.*disc);
  if (uDust>.001) {
    vec3 advect = ray * (4.+path*.6) + vec3(uTime*.068,.017*uTime,0.);
    float veil = noise(advect) + .38 * noise(advect*3.1 + uTime*.029);
    color = mix(color, uHaze*(.72+.35*veil), uDust*(.5+.47*horizon));
  }
  float opacity = mix(.23+.6*horizon,1.,max(day,uDust));
  gl_FragColor = vec4(color, uAir*opacity);
}
