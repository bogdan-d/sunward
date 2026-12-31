varying vec3 vRay;
uniform vec3 uUp,uSun,uHaze,uZenith,uGlow,uLimb;
uniform vec4 uBanks;
uniform float uAir,uDust,uTime,uSunSize,uFlash;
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
    if (dot(uBanks.xyz,uBanks.xyz) > .0001) {
      // Project the ray up to the rolling tops. The interval it sweeps
      // along the canyon can meet either bank at -1 or +1.
      float reach = dot(ray,uBanks.xyz)*(.36+.13*veil)/max(.12,h);
      float gap = abs(abs(uBanks.w+.5*reach)-1.)-.5*abs(reach);
      float bank = 1.-smoothstep(.06,.48,gap);
      float rim = 4.*bank*(1.-bank);
      vec3 dust = uHaze*(.83+.28*veil + rim*vec3(.44,.29,.12));
      color = mix(color,dust,bank*.86*uAir*dot(uBanks.xyz,uBanks.xyz));
    }
  }
  float opacity = mix(.23+.6*horizon,1.,max(day,uDust));
  float depth = mix(uAir,1.-pow(max(0.,1.-uAir),.5+.5*path),horizon);
  float cover = depth*opacity;
  if (uLimb.z > 0.) {
    float r = uLimb.x, eye = 1.+uLimb.y/r;
    float b = dot(uUp,ray);
    vec3 nearest = uUp-min(b,0.)*ray;
    float gap = length(nearest)*eye-1.;
    float air = exp(-max(0.,gap)*370.);
    float grazing = inversesqrt(1.+max(0.,-gap)*180.);
    float lit = smoothstep(-.16,.22,dot(nearest,uSun));
    vec3 rim = mix(uZenith,uHaze,.18+.57*air)*(.11+.85*lit);
    float veil = uLimb.z*air*grazing*.91;
    // This dome is now in front of the terrain. Only the thin limb may
    // cover the ground. Keep the opaque part of the sky above it.
    cover *= smoothstep(-.0005,.0001,gap);
    color = mix(color,rim,veil/max(.0001,veil+cover));
    cover += veil*(1.-cover);
  }
  gl_FragColor = vec4(color + uFlash*vec3(.31,.38,.55), cover);
}
