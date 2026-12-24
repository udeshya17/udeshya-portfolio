import type { RealmKind } from "./realms";

/**
 * Procedural atmospheres, one fragment shader per world, plus the wormhole between them.
 * Shared uniforms: uRes (buffer px), uTime (s), uD (0..1 depth into the world),
 * uA (0..1 arrival: 0 the moment you land, 1 once settled), uMouse (-1..1), uP (a point of interest).
 */

const HEAD = /* glsl */ `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform vec2 uRes;
uniform float uTime;
uniform float uD;
uniform float uA;
uniform float uFall;
uniform vec2 uMouse;
uniform vec2 uP;

float hash(vec2 p){
  vec3 p3 = fract(vec3(p.xyx) * .1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float noise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1., 0.)), u.x), mix(hash(i + vec2(0., 1.)), hash(i + vec2(1., 1.)), u.x), u.y);
}
float fbm(vec2 p){
  float v = 0., a = .5;
  for (int i = 0; i < 5; i++){ v += a * noise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p; a *= .5; }
  return v;
}
// a touch of noise hides the banding dark gradients get on 8-bit screens
vec3 grade(vec3 c){ return c + (hash(gl_FragCoord.xy + fract(uTime) * 91.7) - .5) / 255.; }
`;

/* ------------------------------ 01 · first light ------------------------------ */

const COSMOS = /* glsl */ `
float stars(vec2 fc, float cell, float density, float t){
  vec2 g = fc / cell;
  vec2 id = floor(g);
  vec2 fr = fract(g) - .5;
  float h = hash(id);
  vec2 off = (vec2(hash(id + 7.1), hash(id + 3.3)) - .5) * .5;
  float tw = .55 + .45 * sin(t * (1. + h * 3.) + h * 60.);
  return step(1. - density, h) * (1. - smoothstep(0., .3, length(fr - off))) * tw * (.35 + .65 * fract(h * 37.));
}

void main(){
  float ar = uRes.x / uRes.y;
  vec2 p = (gl_FragCoord.xy - .5 * uRes) / uRes.y;
  float f = uFall;

  // the sky behind: a domain-warped nebula and its galactic band
  vec2 pm = p + uMouse * vec2(-.012, .008);
  pm.y += uD * .22 + f * .5;
  float t = uTime * .007;
  vec2 nq = pm * 1.35 + vec2(1.7, 9.2);
  vec2 w = vec2(fbm(nq + t), fbm(nq + vec2(5.2, 1.3) - t));
  float n = fbm(nq + 1.9 * w);
  float n2 = fbm(nq * 2.1 - w * 1.3 + 4.);
  float band = exp(-pow((pm.y - pm.x * .42 - .1) * 2.1, 2.));
  vec3 col = vec3(.004, .005, .012);
  // the Milky Way: a pale band of unresolved stars with dust lanes, only faintly coloured
  col += vec3(.105, .095, .17) * pow(n, 2.6) * 1.5 * (.16 + band);
  col += vec3(.025, .10, .17) * pow(n2, 3.) * .9 * (.1 + band * .8);
  col += vec3(.30, .19, .13) * pow(max(w.x * n, 0.), 2.6) * 1.5 * band;
  col *= 1. - .62 * smoothstep(.46, .78, fbm(nq * 3.1 + w * 2.)) * band;

  // stars, streaming up as you fall: three depths, the faintest crowding into the band
  vec2 fc = gl_FragCoord.xy + vec2(0., (uD * .25 + f * 1.4) * uRes.y);
  float cell = uRes.y / 120.;
  col += vec3(.86, .9, 1.) * (stars(fc, cell, .05, uTime) + .8 * stars(fc * 1.37 + 31., cell * 1.6, .03, uTime * 1.3));
  col += vec3(.9, .86, .8) * stars(fc * 1.9 + 77., cell * .9, .10, uTime * .7) * (.22 + .5 * band);

  vec2 uv = gl_FragCoord.xy / uRes;
  col *= 1. - .45 * dot(uv - .5, uv - .5);
  gl_FragColor = vec4(grade(col), 1.);
}`;

/* -------------------------------- 02 · the deep -------------------------------- */

const OCEAN = /* glsl */ `
float caustic(vec2 uv, float t){
  vec2 p = mod(uv * 6.28318, 6.28318) - 250.;
  vec2 i = p;
  float c = 1.;
  for (int n = 0; n < 4; n++){
    float tt = t * (1. - 3.5 / float(n + 1));
    i = p + vec2(cos(tt - i.x) + sin(tt + i.y), sin(tt - i.y) + cos(tt + i.x));
    c += 1. / length(vec2(p.x / (sin(i.x + tt) / .005), p.y / (cos(i.y + tt) / .005)));
  }
  c = 1.17 - pow(c / 4., 1.4);
  return pow(abs(c), 8.);
}
void main(){
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 p = (gl_FragCoord.xy - .5 * uRes) / uRes.y;
  float depth = uD;

  // the water column: colour by how far below the surface this pixel is
  float dz = (1. - uv.y) * .5 + depth * 1.25;
  vec3 col = mix(vec3(.05, .40, .54), vec3(.02, .17, .32), smoothstep(0., .42, dz));
  col = mix(col, vec3(.007, .045, .11), smoothstep(.32, .95, dz));
  col = mix(col, vec3(.002, .010, .030), smoothstep(.9, 1.5, dz));

  float sun = 1. - smoothstep(0., .7, depth);

  // shafts of light fanning down from the surface
  vec2 lp = vec2(.1 + uMouse.x * .04, 1.3);
  vec2 d = p - lp;
  float ang = atan(d.x, -d.y);
  float shafts = fbm(vec2(ang * 9. + uTime * .04, uTime * .11)) * fbm(vec2(ang * 24. - uTime * .06, 2.));
  shafts = smoothstep(.1, .46, shafts);
  col += vec3(.42, .86, .96) * shafts * exp(-length(d) * 1.3) * 3.4 * sun * .55;

  // caustic light dancing just under the surface
  float ca = caustic(p * vec2(.8, 1.5) + vec2(0., depth * .9), uTime * .45);
  col += vec3(.5, .92, 1.) * ca * smoothstep(.15, 1., uv.y) * sun * .2;

  // bioluminescent haze in the abyss
  col += vec3(.12, .06, .30) * pow(fbm(p * 1.8 + vec2(uTime * .02, depth)), 2.) * smoothstep(.5, 1., depth) * .5;

  col *= 1. - dot(p * vec2(.75, 1.), p * vec2(.75, 1.)) * (.35 + depth * .5);
  gl_FragColor = vec4(grade(col), 1.);
}`;

/* ------------------------------- 03 · old forest ------------------------------- */

const FOREST = /* glsl */ `
void main(){
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 p = (gl_FragCoord.xy - .5 * uRes) / uRes.y;
  float h = uv.y;

  // twilight: ink above, a warm afterglow where the sun went down
  vec3 col = mix(vec3(.030, .10, .085), vec3(.008, .028, .034), smoothstep(.42, 1., h));
  float glow = exp(-pow((h - .40) * 4., 2.));
  col = mix(col, vec3(.46, .38, .16), glow * .5);
  col = mix(col, vec3(.005, .016, .012), smoothstep(.36, .02, h));

  // moonlight: a halo, and shafts raking through the mist
  vec2 d = p - uP;
  float md = length(d);
  float ang = atan(d.y, d.x);
  float shafts = smoothstep(.36, .74, fbm(vec2(ang * 13., 1.) + uTime * .015));
  col += vec3(.60, .66, .46) * shafts * exp(-md * 1.5) * .26;
  col += vec3(.95, .94, .74) * exp(-md * 8.) * .34;

  // mist pooling between the ridges, drifting sideways
  float m1 = fbm(vec2(p.x * 1.5 + uTime * .018, p.y * 5. - uD * 1.4));
  float m2 = fbm(vec2(p.x * 2.6 - uTime * .012, p.y * 8. + 3.));
  float low = smoothstep(.78, .22, h) * smoothstep(0., .26, h);
  col += vec3(.36, .52, .44) * (pow(m1, 2.) * .3 + pow(m2, 3.) * .22) * low;

  col *= 1. - .45 * dot(uv - .5, uv - .5);
  gl_FragColor = vec4(grade(col), 1.);
}`;

/* --------------------------------- 04 · skyfall --------------------------------- */

const SKY = /* glsl */ `
// the cloud deck below you: big billows, with smaller ones riding on them
float deck(vec2 w){ return fbm(w) * .68 + fbm(w * 2.9 + 7.3) * .32; }

void main(){
  vec2 p = (gl_FragCoord.xy - .5 * uRes) / uRes.y;
  p.x += uMouse.x * -.012;
  float dusk = smoothstep(.08, .95, uD);            // the sun goes down as you fall
  float hz = -.17 + uMouse.y * .006;                // the horizon
  float e = p.y - hz;                               // elevation above it
  vec2 sp = vec2(-.04, hz + .062 - dusk * .1);       // the sun: resting on the deck, then under it
  float sd = length(p - sp);
  float sx = abs(p.x - sp.x);

  // the air: ember at the horizon, violet above it, night at the top
  vec3 zen = mix(vec3(.045, .085, .25), vec3(.008, .014, .05), dusk);
  vec3 mid = mix(vec3(.40, .28, .52), vec3(.085, .075, .22), dusk);
  vec3 low = mix(vec3(1., .55, .32), vec3(.66, .23, .22), dusk);
  vec3 gold = mix(vec3(1., .80, .52), vec3(1., .5, .26), dusk);
  float ee = max(e, 0.);
  vec3 col = mix(low, mid, smoothstep(0., .21, ee));
  col = mix(col, zen, smoothstep(.1, .6, ee));
  col += gold * exp(-sd * 3.4) * mix(.6, .3, dusk);                       // the sky around the sun
  col += gold * exp(-ee * 16.) * exp(-sx * 1.5) * mix(.32, .22, dusk);   // the band it lights along the horizon
  // rays fanning up from it through the haze
  float ra = atan(p.y - sp.y, p.x - sp.x);
  col += gold * smoothstep(.45, .85, fbm(vec2(ra * 6., uTime * .02))) * exp(-sd * 2.6) * .12 * step(0., e);
  // the disc itself: too bright to have an edge
  col += vec3(1., .9, .7) * exp(-sd * 24.) * .9;
  col = max(col, vec3(1., .97, .88) * smoothstep(.042, .014, sd));

  // high cirrus: thin, far overhead, lit from underneath
  if (e > 0.) {
    float k = 1. / (e + .16);
    vec2 c = vec2(p.x * k, k) * vec2(.5, .26) + vec2(uTime * .006, uD * .2);
    float ci = smoothstep(.5, .86, fbm(c * 2.1) * .7 + fbm(c * 6. + 3.) * .3);
    ci *= smoothstep(0., .06, e) * (1. - .55 * smoothstep(.25, .6, e));
    vec3 cc = mix(vec3(1., .62, .47), vec3(.72, .30, .36), dusk) * (.55 + .9 * exp(-sd * 1.8));
    col = mix(col, cc, ci * mix(.5, .38, dusk));
  }

  // the cloud sea: a deck seen in perspective, running out to the horizon
  if (e < .03) {
    float h = mix(1., .42, uD);                       // how far above it you still are
    float k = h / max(.03 - e, .004);                 // distance out along the deck
    vec2 w = vec2(p.x * k, k) * 1.1;
    w += vec2(uTime * .01, uTime * .035 + uD * 3.);   // it slides under you
    float dn = deck(w);
    vec2 toSun = normalize(vec2((sp.x - p.x) * .6, 1.));
    float lit = clamp((dn - deck(w + toSun * .3)) * 3.6 + .5, 0., 1.);  // crests face the sun, troughs don't
    float far = 1. - exp(-k * .075);                  // distance melts it into haze
    vec3 shade = mix(vec3(.21, .14, .37), vec3(.055, .055, .17), dusk);
    vec3 crest = mix(vec3(1., .70, .50), vec3(.78, .34, .32), dusk);
    vec3 cl = mix(shade, crest, lit * (.3 + .7 * exp(-sx * 1.4)));
    cl *= .62 + .55 * smoothstep(.3, .72, dn);
    cl += gold * pow(lit, 3.) * exp(-sx * 5.) * .35 * (1. - far);       // the sun's road across the tops
    vec3 haze = low * mix(.92, .8, dusk) + gold * exp(-sx * 1.6) * .22;
    float edge = smoothstep(.03, 0., e + (dn - .5) * .05 * (1. - far)); // a lumpy horizon
    col = mix(col, mix(cl, haze, far), edge);
  }

  col *= 1. - .3 * dot(p * vec2(.8, 1.), p * vec2(.8, 1.));
  gl_FragColor = vec4(grade(col), 1.);
}`;

/* ----------------------------- 05 · northern lights ----------------------------- */

const AURORA = /* glsl */ `
// one curtain of light: a wavy lower hem, with rays streaming up from it
float curtain(vec2 p, float t, float seed, float amp){
  float x = p.x * 1.15 + seed * 3.7;
  float hem = amp * (.10 * sin(x * 1.3 + t * .35 + seed) + .05 * sin(x * 2.9 - t * .22 + seed * 2.3) + .025 * sin(x * 6.3 + t * .6));
  float dy = p.y - hem;
  float fold = noise(vec2(x * 2.2 + t * .15, seed));
  float rays = .4 + .6 * noise(vec2(x * 24. + sin(t * .2 + seed) * 2., seed * 5.));
  float reach = .2 + .3 * fold;
  return smoothstep(-.012, .012, dy) * exp(-max(dy, 0.) / reach * 1.6) * rays * (.3 + .95 * fold);
}
void main(){
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 p = (gl_FragCoord.xy - .5 * uRes) / uRes.y;
  const float hz = .30; // the far shore of the lake

  // fold the lake back onto the sky: what's below the shore is a rippled reflection
  float below = step(uv.y, hz);
  float ry = mix(uv.y, 2. * hz - uv.y, below);
  float rip = below * (noise(vec2(p.x * 26., uv.y * 150. - uTime * .7)) - .5) * .014 * (1. + (hz - uv.y) * 9.);
  vec2 s = vec2(p.x + rip + uMouse.x * -.008, ry - .5);
  float t = uTime * .22;

  vec3 col = mix(vec3(.012, .052, .10), vec3(.004, .010, .030), smoothstep(hz, 1., ry));
  col += vec3(.02, .11, .13) * exp(-(ry - hz) * 6.);

  float c1 = curtain(vec2(s.x + .2, s.y - .02), t, 1., 1.);
  float c2 = curtain(vec2(s.x * 1.5 - .4, s.y - .17), t * 1.2, 2., .8);
  float c3 = curtain(vec2(s.x * .75 + 1.1, s.y + .08), t * .8, 3., 1.2);
  float crown = smoothstep(-.05, .36, s.y);
  vec3 green = vec3(.20, 1., .62), violet = vec3(.56, .36, 1.), ice = vec3(.16, .76, 1.);
  float wake = .22 + .78 * uA;
  col += (c1 * mix(green, violet, crown) + c2 * mix(ice, violet, crown) * .75 + c3 * mix(green, ice, .4) * .6) * wake * .9;

  col = mix(col, col * vec3(.42, .58, .68) * .8 + vec3(0., .010, .018), below);
  gl_FragColor = vec4(grade(col), 1.);
}`;

export const SCENE_SHADERS: Record<RealmKind, string> = {
  cosmos: HEAD + COSMOS,
  ocean: HEAD + OCEAN,
  forest: HEAD + FOREST,
  sky: HEAD + SKY,
  aurora: HEAD + AURORA,
};

/* ------------------------------------ earth ------------------------------------ */

/**
 * The real Earth (NASA Blue Marble / Black Marble), drawn as a sphere seen from space.
 * uC: centre and uR: radius, in screen heights from the middle of the screen (y up).
 * uView: the latitude and longitude (radians) facing you. uRoll: cos and sin of the camera's
 * roll about its own axis (which way is up). uSun: light direction, view space.
 * uGlare: how much of the sun to show over the limb, and uSunAt: where on the limb (a direction).
 * uGrid: 0..1, a chart's graticule drawn on the surface. uDetail: 0..1, fine surface
 * texture to add as you dive in (the maps run out of pixels long before the ground does).
 * Draws on a transparent canvas: premultiplied colour, alpha = planet + glow.
 */
export const EARTH_SHADER = /* glsl */ `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
#define PI 3.14159265
uniform vec2 uRes;
uniform float uTime;
uniform vec2 uC;
uniform float uR;
uniform vec2 uView;
uniform vec2 uRoll;
uniform vec3 uSun;
uniform vec2 uSunAt;
uniform float uGlare;
uniform float uGrid;
uniform float uDetail;
uniform sampler2D uDay;
uniform sampler2D uNight;
uniform sampler2D uClouds;
uniform sampler2D uOcean;

float hash(vec2 p){
  vec3 p3 = fract(vec3(p.xyx) * .1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float noise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1., 0.)), u.x), mix(hash(i + vec2(0., 1.)), hash(i + vec2(1., 1.)), u.x), u.y);
}
float fbm(vec2 p){
  float v = 0., a = .5;
  for (int i = 0; i < 4; i++){ v += a * noise(p); p *= 2.07; a *= .5; }
  return v;
}

// view-space normal -> equirectangular uv, for the hemisphere facing uView
vec2 toMap(vec3 n){
  float cl = cos(uView.x), sl = sin(uView.x);
  vec3 w = vec3(n.x, n.y * cl + n.z * sl, -n.y * sl + n.z * cl);
  float lat = asin(clamp(w.y, -1., 1.));
  float lon = atan(w.x, w.z) + uView.y;
  return vec2(fract(lon / (2. * PI) + .5), .5 - lat / PI);
}

void main(){
  vec2 p = (gl_FragCoord.xy - .5 * uRes) / uRes.y;
  vec2 q = (p - uC) / uR;
  float l = length(q);
  float px = 1.6 / (uRes.y * uR);
  float a = 1. - smoothstep(1. - px, 1., l);
  vec3 col = vec3(0.);

  if (l < 1.) {
    vec3 n = vec3(q, sqrt(max(0., 1. - l * l)));
    vec2 uv = toMap(vec3(q.x * uRoll.x - q.y * uRoll.y, q.x * uRoll.y + q.y * uRoll.x, n.z));
    vec3 day = texture2D(uDay, uv).rgb;
    vec2 cu = uv + vec2(uTime * .0009, 0.);
    float cloud = texture2D(uClouds, cu).r;
    float ocean = texture2D(uOcean, uv).r;
    // up close, the map gets help: fine grain on land, small waves on water
    if (uDetail > 0.) {
      vec2 g = uv * vec2(4096., 2048.);
      float fine = fbm(g * .35) - .5;
      day *= 1. + fine * .5 * uDetail * (1. - ocean);
      day += vec3(.02, .05, .07) * (noise(g * 1.6 + uTime * .6) - .5) * uDetail * ocean;
      cloud = clamp(cloud + (fbm(g * .25 + uTime * .05) - .5) * .45 * uDetail * step(.06, cloud), 0., 1.);
    }
    float ndl = dot(n, uSun);
    float lit = smoothstep(-.08, .25, ndl);
    // low sun is red sun: light warms as it grazes the ground at dawn
    vec3 sunCol = mix(vec3(1., .5, .26), vec3(1.), smoothstep(0., .34, ndl));
    // the cloud's own shadow, a little offset toward the night side
    float shade = 1. - .4 * texture2D(uClouds, cu + uSun.xy * .002).r;
    vec3 surf = day * sunCol * 1.25 * max(ndl, 0.) * shade;
    // the night side is never quite black: moonlight on water and land
    surf += day * vec3(.035, .05, .085) * (1. - lit);
    // sunglint on the oceans
    vec3 r = reflect(-uSun, n);
    surf += day * ocean * .55 * max(ndl, 0.); // open water reads a little brighter than the map
    surf += vec3(1., .9, .75) * (pow(max(r.z, 0.), 180.) * .9 + pow(max(r.z, 0.), 18.) * .08) * ocean * (1. - cloud);
    // city lights on the night side. The map's own night is tinted blue, so take only what
    // glows; and up close it is soft, so break each glow into the thousands of lamps it really is
    float lamp = max(texture2D(uNight, uv).r - .06, 0.) * 2.;
    float close = smoothstep(.7, 2.2, uR);
    if (close > 0.) {
      vec2 g = uv * vec2(8192., 4096.);
      float grain = noise(g) * noise(g * .37 + 11.);
      lamp *= mix(1., .3 + 3.6 * grain, close);
      lamp += lamp * pow(noise(g * .13 + 5.), 6.) * 9. * close; // the bright cores of big cities
    }
    surf += vec3(1.15, .82, .46) * lamp * (1. - lit) * (1. - cloud * .8) * 1.5;
    // a chart's graticule, every 15 degrees
    if (uGrid > 0.) {
      vec2 deg = vec2(uv.x * 360., uv.y * 180.);
      vec2 gd = abs(fract(deg / 15. + .5) - .5) * 15.;
      float wd = 57.3 * px / max(n.z, .2);
      float line = max(1. - smoothstep(0., wd, gd.x * cos((.5 - uv.y) * PI)), 1. - smoothstep(0., wd, gd.y));
      surf += vec3(.62, .8, 1.) * line * .13 * uGrid;
    }
    // cloud tops: sunlit by day, faintly moonlit by night
    surf = mix(surf, vec3(.97, .98, 1.) * sunCol * 1.05 * max(ndl, 0.) + vec3(.03, .04, .065) * (1. - lit), cloud * .92);
    // looking through more air toward the edge: blue haze, strongest on the day side
    float edge = pow(1. - n.z, 3.);
    surf = mix(surf, vec3(.32, .58, 1.) * (.12 + lit), edge * .75);
    col = surf * a;
  }

  // the thin blue line of atmosphere
  float al = max(l - 1., 0.) * uR;
  float side = smoothstep(-.6, .6, dot(normalize(q + 1e-5), uSun.xy) + uSun.z * .5);
  // the sun, just over the limb
  vec2 sp = uC + uSunAt * (uR + .012);
  float sd = length(p - sp);
  // where it rises, the air burns orange before it turns blue
  float dawn = exp(-sd * 2.4) * clamp(uGlare, 0., 1.);
  vec3 halo = (mix(vec3(.38, .68, 1.), vec3(1., .6, .3), dawn) * exp(-al * 44.) * (.18 + .95 * side) + mix(vec3(.2, .42, .95), vec3(.95, .4, .2), dawn) * exp(-al * 8.) * .16 * side) * (1. - a);

  float glare = (exp(-sd * 46.) * 1.6 + exp(-sd * 7.) * .26) * (1. - a);
  glare += exp(-abs(p.y - sp.y) * 190.) * exp(-abs(p.x - sp.x) * 2.7) * .42; // the streak a lens draws through it
  vec3 sun = vec3(1., .86, .7) * glare * uGlare;

  vec3 add = halo + sun;
  float alpha = clamp(a + max(add.r, max(add.g, add.b)), 0., 1.);
  gl_FragColor = vec4(col + add, alpha);
}`;
