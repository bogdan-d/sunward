// Intersect a curved cloud deck in body space. The same field is seen
// from orbit, from inside the clouds, and through gaps from the ground.
varying vec3 vRay;
uniform sampler2D uClouds;
uniform vec3 uUp,uSun,uLight,uDeckColor,uGeometry,uHaze;
uniform float uTime,uBase,uRoof,uCover,uStorm,uFlash,uAir,uCloudTurn;
uniform bool uEarth;

vec2 crossing(float h, float b) {
  float c = (uGeometry.y - h) * (2. * uGeometry.x + h + uGeometry.y);
  float q = b*b-c;
  if (q<0.) return vec2(-1.);
  return -b + vec2(-1.,1.) * sqrt(q);
}

void main() {
  vec3 ray = normalize(vRay);
  float r = uGeometry.x + uGeometry.y;
  float b = dot(uUp, ray)*r;
  vec2 outer = crossing(uRoof,b);
  vec2 inner = crossing(uBase,b);
  float begin = max(0.,outer.x), end = outer.y;
  if (uGeometry.y < uBase) {
    if (crossing(0.,b).x > 0.) discard;
    begin = max(0.,inner.y);
  } else if (inner.x > 0.) end = inner.x;
  if (end <= begin) discard;
  float height = uRoof - uBase;
  float span = min(end-begin, height*5.);
  float aspect = span/height;
  vec3 eye = uUp*r;
  vec3 p = normalize(eye + ray*(begin+span*.43));
  vec2 uv = vec2(.5+atan(-p.z,p.x)*.15915494,.5+asin(clamp(p.y,-1.,1.))*.31830989);
  if (uEarth) uv.x += uCloudTurn;
  float atlas = textureLod(uClouds,uv,clamp(log2(1.+begin*.0017),0.,4.)).r;
  float elevation = dot(p,uSun);
  float day = smoothstep(-.13,.24,elevation);
  float rim = pow(max(0.,dot(ray,uSun)),14.);
  float local = 1.-smoothstep(80.,660.,begin);
  float thick = uEarth ? .17 + .53 * uStorm : .54;
  float macro = noise(p*vec3(73.,101.,73.) + uTime*.002);
  float field = thick + (uEarth ? atlas*.68 : atlas*.16) + (.17+.15*local)*macro;
  // Bound the near-field march at grazing angles. A headset samples the
  // shared filtered 3D noise table, with a shorter ray and no extra pass.
  #ifdef LEAN
    const int STEPS = 3;
  #else
    const int STEPS = 6;
  #endif
  vec3 light = mix(vec3(.015,.021,.045),max(uLight,vec3(.39,.405,.455)),day);
  light *= mix(vec3(1.,.51,.27),vec3(1.),smoothstep(-.01,.31,elevation)*day+1.-day);
  vec3 cloud = vec3(0.);
  float transmission = 1.;
  float frequency = (uEarth ? .165 : .073);
  for(int i=0;i<STEPS;i++){
    float s = (float(i)+.5)/float(STEPS);
    if (!uEarth) s *= s;
    vec3 sampleAt = eye + ray*(begin + span*s);
    float h = clamp((length(sampleAt)-uGeometry.x-uBase)/height,0.,1.);
    vec3 q = sampleAt * frequency + vec3(uTime*.023, h*1.35, -uTime*.009);
    float core = noise(q*.48);
    float billow = noise(q*1.3+core*.59);
    float edge = 0.;
    #ifndef LEAN
      if(local>.01) edge = noise(q*4.9+billow)*.13 + noise(q*13.4)*.06;
    #endif
    float cover = field + local*(core*.36 + billow*.25 + edge);
    float shape = smoothstep(0.,.16,h)*(1.-smoothstep(.65,1.,h));
    float density = smoothstep(.16,.76,cover - (uEarth ? .32 : .48)*(1.-shape));
    float op = 1.-exp(-density*aspect*(uEarth ? 4.8 : 20.*sqrt(s))/float(STEPS));
    float scatter = .18 + .9*h + .22*(1.-density) + .21*billow + .08*core;
    if (!uEarth) {
      float shadow = noise((q+uSun*.6)*1.3+core*.59);
      float top = smoothstep(.22,1.,h);
      scatter = .12+.38*top+.35*density+.22*billow+.2*core+.21*macro+
        top*(.56*(billow-shadow)+1.4*edge);
    }
    vec3 glow = light * uDeckColor * max(.08,scatter);
    glow += uDeckColor*day*rim*(.34+.67*(1.-density));
    glow += vec3(.66,.77,1.)*uFlash*(.3+.65*max(0.,core+.5))*local;
    cloud += transmission*glow*op;
    transmission *= 1.-op;
    if(transmission<.014) break;
  }
  float alpha = 1.-transmission;
  vec3 colour = cloud/max(.0001,alpha);
  float limb = smoothstep(34.,200.,begin);
  colour = mix(colour,uHaze,.85*limb*uAir);
  gl_FragColor = vec4(colour, alpha * uCover * uGeometry.z);
}
