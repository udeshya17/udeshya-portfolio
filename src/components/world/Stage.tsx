"use client";

import gsap from "gsap";
import { useEffect, useRef } from "react";
import { LOADER_DONE_EVENT, scrollState, setActive, setLock } from "../scroll/scrollState";
import { createLayer, type Layer, type Uniforms } from "./gl";
import { ORIGIN, REALMS, realmIndex, type Realm, type RealmKind } from "./realms";
import { SCENES } from "./scenes";
import { EARTH_SHADER, SCENE_SHADERS } from "./shaders";

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const smooth = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const geo = (a: number, b: number, t: number) => a * Math.pow(b / a, t); // even-feeling zoom
const RAD = Math.PI / 180;
const SPRITES = 22;
const ORBIT_KM = 412;
const norm = (v: number[]) => {
  const n = Math.hypot(...v);
  return v.map((x) => x / n);
};
const shortLon = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180;

/**
 * How the Earth sits in frame. `top` is the highest point of its disc and `r` its radius, both in
 * screen heights from the middle of the screen (y up): poses blend by that point, so the horizon
 * never drops out of shot on the way from one to the next.
 */
type Pose = { top: [number, number]; r: number; lat: number; lon: number; roll: number; sun: number[]; sunAt: number[]; glare: number; grid: number };
const mixPose = (a: Pose, b: Pose, t: number): Pose => ({
  top: [lerp(a.top[0], b.top[0], t), lerp(a.top[1], b.top[1], t)],
  r: geo(a.r, b.r, t),
  lat: lerp(a.lat, b.lat, t),
  lon: a.lon + shortLon(b.lon - a.lon) * t,
  roll: lerp(a.roll, b.roll, t),
  sun: a.sun.map((v, k) => lerp(v, b.sun[k], t)),
  sunAt: a.sunAt.map((v, k) => lerp(v, b.sunAt[k], t)),
  glare: lerp(a.glare, b.glare, t),
  grid: lerp(a.grid, b.grid, t),
});

/** The opening shot: the camera skims the night side, low enough that the horizon is almost a line. */
const heroShot = (aspect: number) => {
  const wide = smooth(0.85, 1.3, aspect);
  const r = Math.min(3.2, Math.max(0.85, 1.85 * aspect));
  return { wide, r, limb: lerp(-0.15, -0.13, wide), sunX: lerp(0.15, 0.21, wide) * aspect };
};

/** The flight plan, as points on the globe: home, then each world in turn. One arc per leg. */
const STOPS = [ORIGIN, ...REALMS.slice(1).map((r) => r.place)];
const ARC_STEPS = 56;
const toVec = (lat: number, lon: number) => [Math.cos(lat * RAD) * Math.cos(lon * RAD), Math.cos(lat * RAD) * Math.sin(lon * RAD), Math.sin(lat * RAD)];
const LEGS = STOPS.slice(1).map((b, i) => {
  const va = toVec(STOPS[i].lat, STOPS[i].lon);
  const vb = toVec(b.lat, b.lon);
  const w = Math.acos(Math.min(1, Math.max(-1, va[0] * vb[0] + va[1] * vb[1] + va[2] * vb[2])));
  return Array.from({ length: ARC_STEPS + 1 }, (_, k) => {
    const t = k / ARC_STEPS;
    const sa = Math.sin((1 - t) * w) / Math.sin(w);
    const sb = Math.sin(t * w) / Math.sin(w);
    const v = [va[0] * sa + vb[0] * sb, va[1] * sa + vb[1] * sb, va[2] * sa + vb[2] * sb];
    // a flight, not a road: each leg lifts off the surface and comes back down
    return { lat: Math.asin(v[2]) / RAD, lon: Math.atan2(v[1], v[0]) / RAD, alt: Math.sin(t * Math.PI) * (0.03 + 0.07 * (w / Math.PI)) };
  });
});
/** The orbit you're in: a ring tilted like the space station's. */
const RING = Array.from({ length: 97 }, (_, k) => {
  const th = (k / 96) * Math.PI * 2;
  const inc = 51.6 * RAD;
  return { lat: Math.asin(Math.sin(inc) * Math.sin(th)) / RAD, lon: 38 + Math.atan2(Math.cos(inc) * Math.sin(th), Math.cos(th)) / RAD };
});

/**
 * Every journey goes through orbit. As shares of the scroll through a gate:
 *   0    → UP     you leave the world you're in, straight up (a veil hides the cut)
 *   UP   → OUT    the camera pulls back from the ground until the whole Earth is in view
 *   OUT  → TURN   the Earth turns under you to the next place
 *   TURN → DOWN   you dive at it (another veil, at the cut)
 *   DOWN → 1      you arrive: the new world's own entrance plays, then its title card
 * The first journey starts in orbit already (the hero), so it skips the climb.
 */
const UP = 0.2;
const OUT = 0.34;
const TURN = 0.62;
const DOWN = 0.8;

/** The veil you pass through: on the way up (from) and on the way down (to). */
const VEIL_UP: Partial<Record<RealmKind, string>> = { ocean: "surface", forest: "mist-forest", sky: "mist-sky", aurora: "snow" };
const VEIL_DOWN: Record<RealmKind, string> = { cosmos: "cloud", ocean: "cloud", forest: "mist-forest", sky: "mist-sky", aurora: "snow" };

const fmtKm = (km: number) => (km < 1 ? `${Math.round(km * 1000).toLocaleString("en-US")} m` : `${Math.round(km).toLocaleString("en-US")} km`);
const fmtCoord = (lat: number, lon: number) => {
  const L = ((((lon + 180) % 360) + 360) % 360) - 180;
  return `${Math.abs(lat).toFixed(1)}°${lat < 0 ? "S" : "N"}  ${Math.abs(L).toFixed(1)}°${L < 0 ? "W" : "E"}`;
};

/** Longitude to travel from a to b: the short way round, or a whole extra turn if the hop is small. */
const lonTravel = (a: Realm, b: Realm, fromLon = a.place.lon) => {
  let d = shortLon(b.place.lon - fromLon);
  if (a.kind !== "cosmos" && Math.abs(d) < 70) d += d < 0 ? -360 : 360; // let the planet revolve
  return d;
};

/**
 * The fixed backdrop behind every page: one world at a time, the Earth they all sit on,
 * and the journeys between them.
 *
 * Home page structure it reads:
 *   [data-realm=k]  a world's sections; scrolling through it sets that scene's `--d` 0..1
 *   [data-gate=k]   a tall section with a sticky frame; scrolling through it is the journey
 *                   from world k-1 to world k
 *   [data-pose]     in the first world, the sections that re-frame the Earth as they arrive:
 *                   "origin" pulls back to the whole planet by night, "route" turns it to day
 *                   and draws the flight plan on it
 *
 * `title` is set in giant letters behind the planet's horizon in the opening shot.
 * `home` names the place the journey starts from.
 */
export default function Stage({ title, home }: { title: string; home: string }) {
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const show = () => el.setAttribute("data-ready", "");
    if (scrollState.introDone) show();
    window.addEventListener(LOADER_DONE_EVENT, show);
    return () => window.removeEventListener(LOADER_DONE_EVENT, show);
  }, []);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const wraps = Array.from(el.querySelectorAll<HTMLElement>("[data-scene]"));
    const scenes = wraps.map((w) => w.firstElementChild as HTMLElement);
    const canvases = scenes.map((s) => s.querySelector<HTMLCanvasElement>("canvas[data-gl]"));
    const anchors = scenes.map((s) => s.querySelector<HTMLElement>("[data-anchor]"));
    const earthCanvas = el.querySelector<HTMLCanvasElement>("[data-earth]")!;
    const orbit = el.querySelector<HTMLElement>("[data-orbit]")!;
    const moon = orbit.querySelector<HTMLElement>("[data-moon]")!;
    const iss = orbit.querySelector<HTMLElement>("[data-iss]")!;
    const jet = orbit.querySelector<HTMLElement>("[data-jet]")!;
    const gulls = orbit.querySelector<HTMLElement>("[data-gulls]")!;
    const titleEl = el.querySelector<HTMLElement>("[data-title]")!;
    const titleText = Array.from(titleEl.querySelectorAll<SVGTextElement>("text"));
    const titleSun = titleEl.querySelector<SVGRadialGradientElement>("radialGradient")!;
    const ann = el.querySelector<HTMLElement>("[data-ann]")!;
    const arcs = Array.from(ann.querySelectorAll<SVGPathElement>("[data-arc]"));
    const glows = Array.from(ann.querySelectorAll<SVGPathElement>("[data-glow]"));
    const ring = ann.querySelector<SVGPathElement>("[data-ring]")!;
    const craft = ann.querySelector<HTMLElement>("[data-craft]")!;
    const marks = Array.from(ann.querySelectorAll<HTMLElement>("[data-mark]"));
    const transit = el.querySelector<HTMLElement>("[data-transit]")!;
    const sprites = Array.from(transit.children) as HTMLElement[];
    const veil = el.querySelector<HTMLElement>("[data-veil]")!;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const compact = Math.min(window.innerWidth, window.innerHeight) < 700;
    const sceneScale = compact ? 0.8 : 0.5; // atmospheres are soft: draw them small, let the browser upscale
    const earthScale = Math.min(window.devicePixelRatio || 1, compact ? 1.5 : 1);
    const COSMOS = realmIndex("cosmos");

    // independent hashes per sprite, so the debris never lines up
    const hash = (n: number) => {
      const v = Math.sin(n) * 43758.5453;
      return v - Math.floor(v);
    };
    const seeds = sprites.map((_, i) => ({ x: hash(i * 78.23 + 2), z: hash(i * 39.35 + 3), spin: i % 2 ? 1 : -1, size: 0.55 + hash(i * 5.17 + 4) * 0.9 }));

    let gates: HTMLElement[] = [];
    let realms: HTMLElement[] = [];
    let poses: { origin: HTMLElement | null; route: HTMLElement | null } = { origin: null, route: null };
    const collect = () => {
      gates = Array.from(document.querySelectorAll<HTMLElement>("[data-gate]"));
      realms = [];
      document.querySelectorAll<HTMLElement>("[data-realm]").forEach((r) => (realms[Number(r.dataset.realm)] = r));
      poses = { origin: document.querySelector<HTMLElement>('[data-pose="origin"]'), route: document.querySelector<HTMLElement>('[data-pose="route"]') };
    };

    // the opening plays once the loader lets go: the sun comes up, and the name with it
    let introAt = scrollState.introDone ? performance.now() - 60000 : 0;
    const onIntro = () => {
      if (!introAt) introAt = performance.now();
    };
    window.addEventListener(LOADER_DONE_EVENT, onIntro);

    // the name, sized to span the frame and seated on the horizon so the planet cuts into it
    const fit = { size: 0, rise: 0 };
    const fitTitle = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const shot = heroShot(vw / vh);
      const width = shot.wide > 0.5 ? Math.min(vw * 0.74, vh * 1.16) : vw * 0.88;
      for (const t of titleText) t.style.fontSize = "100px";
      const natural = titleText[0].getComputedTextLength() || 330;
      const size = (100 * width) / natural;
      const cap = size * 0.69;
      const limb = vh * (0.5 - shot.limb);
      const half = width / 2 / vh;
      const drop = (shot.r - Math.sqrt(Math.max(0, shot.r * shot.r - half * half))) * vh; // how far the horizon falls away by the first and last letter
      const base = limb + Math.max(cap * 0.24, drop + cap * 0.05);
      for (const t of titleText) {
        t.style.fontSize = `${size.toFixed(1)}px`;
        t.setAttribute("x", (vw / 2).toFixed(1));
        t.setAttribute("y", base.toFixed(1));
      }
      titleSun.setAttribute("cx", (vw / 2 + shot.sunX * vh).toFixed(1));
      titleSun.setAttribute("cy", limb.toFixed(1));
      titleSun.setAttribute("r", (Math.max(vw, vh) * 0.62).toFixed(1));
      fit.size = size;
      fit.rise = base - limb + cap;
      // the hero lays its words out around the horizon and the name
      document.documentElement.style.setProperty("--limb-y", `${limb.toFixed(1)}px`);
      document.documentElement.style.setProperty("--title-top", `${(base - cap).toFixed(1)}px`);
    };
    fitTitle();
    document.fonts?.ready.then(fitTitle).catch(() => undefined);
    window.addEventListener("resize", fitTitle);
    const view = { lat: REALMS[COSMOS].place.lat, lon: REALMS[COSMOS].place.lon }; // where the flight-plan globe is facing

    const layers: (Layer | null | undefined)[] = []; // undefined: not tried yet, null: no WebGL
    let earth: Layer | null | undefined;
    const states = wraps.map(() => "");
    const last = { gate: null as HTMLElement | null, d: -1, shown: -1, mx: 0, my: 0, debris: "", alt: "", coord: "", earth: false, title: -1, ann: false, hot: -2 };
    let hud: { alt: HTMLElement | null; coord: HTMLElement | null } = { alt: null, coord: null };
    const t0 = performance.now();
    let mx = 0;
    let my = 0;
    let page: Element | null = null;
    let frame = 0;

    /** Paint one world's atmosphere. */
    const paint = (i: number, time: number, d: number, a: number, fall = 0) => {
      let layer = layers[i];
      if (layer === undefined) {
        const c = canvases[i];
        layer = layers[i] = c ? createLayer(c, SCENE_SHADERS[REALMS[i].kind], { scale: sceneScale }) : null;
      }
      if (!layer) return;
      const u: Uniforms = { uTime: time, uD: d, uA: a, uFall: fall, uMouse: [mx, my] };
      const anchor = anchors[i]; // a scene's point of interest, in the shader's aspect-correct space
      if (anchor) {
        const m = anchor.getBoundingClientRect();
        u.uP = [(m.left + m.width / 2 - window.innerWidth / 2) / window.innerHeight, (window.innerHeight / 2 - m.top - m.height / 2) / window.innerHeight];
      }
      if (layer.render(u) && !scenes[i].hasAttribute("data-live")) scenes[i].setAttribute("data-live", "");
    };

    /** Paint the Earth. Returns false until its maps have arrived. */
    const paintEarth = (time: number, c: [number, number], r: number, cam: Pose, detail: number) => {
      if (earth === undefined) {
        const big = !compact && window.screen.width * (window.devicePixelRatio || 1) > 1600;
        earth = createLayer(earthCanvas, EARTH_SHADER, {
          scale: earthScale,
          alpha: true,
          textures: { uDay: big ? "/earth/day.webp" : "/earth/day-2k.webp", uNight: "/earth/night.webp", uClouds: "/earth/clouds.webp", uOcean: "/earth/ocean.webp" },
        });
      }
      if (!earth) return false;
      return earth.render({
        uTime: time,
        uC: c,
        uR: r,
        uView: [cam.lat * RAD, cam.lon * RAD],
        uRoll: [Math.cos(cam.roll * RAD), Math.sin(cam.roll * RAD)],
        uSun: norm(cam.sun),
        uSunAt: norm(cam.sunAt),
        uGlare: cam.glare,
        uGrid: cam.grid,
        uDetail: detail,
      });
    };

    const tick = () => {
      // client navigation swaps <main> under us: re-scan for gates and worlds
      const main = document.querySelector("main");
      if (main !== page) {
        page = main;
        collect();
      }
      frame++;
      const time = reduce ? 0 : (performance.now() - t0) / 1000;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const aspect = vw / vh;
      const locked = scrollState.lock !== null;
      let from = scrollState.lock ?? 0;
      let to = from;
      let p = 0;
      let gate: HTMLElement | null = null;

      if (!locked) {
        for (const g of gates) {
          const gr = g.getBoundingClientRect();
          let state = "before";
          if (gr.top < vh) {
            const frameH = (g.firstElementChild as HTMLElement).offsetHeight;
            const travel = gr.height - frameH;
            const gp = travel > 0 ? clamp01(-gr.top / travel) : 1;
            const target = Number(g.dataset.gate);
            if (gp >= 1) {
              state = "after";
              from = target;
            } else {
              state = "live";
              gate = g;
              to = target;
              from = target - 1;
              p = gp;
            }
          }
          if (g.dataset.state !== state) {
            g.dataset.state = state;
            for (const k of ["--gp", "--gt", "--ga"]) g.style.removeProperty(k);
          }
        }
      }
      if (!gate) to = from;
      const A = REALMS[from];
      const B = REALMS[to];
      const fromOrbit = from === COSMOS;

      // which single world is on screen: the one you're leaving, space, or the one you're arriving in
      const shown = !gate ? from : p < UP && !fromOrbit ? from : p < DOWN ? COSMOS : to;
      for (let i = 0; i < wraps.length; i++) {
        const s = i === shown ? "on" : "off";
        if (s === states[i]) continue;
        states[i] = s;
        wraps[i].dataset.state = s;
        scenes[i].style.transform = "";
        for (const k of ["--a", "--lv", "--d"]) scenes[i].style.removeProperty(k);
      }
      if (shown !== last.shown) last.d = -1;

      // how deep you are in the world you're in
      let d = scrollState.progress;
      if (!locked) {
        const r = realms[from];
        d = 0;
        if (r) {
          const rr = r.getBoundingClientRect();
          d = clamp01(-rr.top / Math.max(1, rr.height - vh));
        }
      }
      scrollState.depth = d;

      // pointer parallax (also feeds the shaders)
      const px = Math.abs(scrollState.pointer.x) > 1 ? 0 : scrollState.pointer.x;
      const py = Math.abs(scrollState.pointer.y) > 1 ? 0 : scrollState.pointer.y;
      mx += (px - mx) * 0.05;
      my += (py - my) * 0.05;
      if (Math.abs(mx - last.mx) > 0.001 || Math.abs(my - last.my) > 0.001) {
        el.style.setProperty("--mx", mx.toFixed(3));
        el.style.setProperty("--my", my.toFixed(3));
        last.mx = mx;
        last.my = my;
      }

      const rOrbit = Math.min(0.4, aspect * 0.43);
      const rClose = rOrbit * 22; // past this the maps run out of detail; the cloud veil takes over
      const sunOrbit = [-0.48, 0.34, 0.81];
      const glareOrbit = [-0.349, 0.937];

      let showEarth = shown === COSMOS && !locked;
      const opening = showEarth && fromOrbit; // the first world: orbit, home, the flight plan

      // ---- the opening: one planet, three ways of looking at it ----
      const shot = heroShot(aspect);
      const wide = shot.wide;
      const since = introAt ? (performance.now() - introAt) / 1000 : 0;
      const rise = reduce ? 1 : smooth(0.1, 3.8, since); // the sun clearing the horizon
      // how far each later section has arrived (0 as its top enters the screen, 1 once it has settled)
      const arrive = (s: HTMLElement | null) => (s ? smooth(vh * 0.94, vh * 0.16, s.getBoundingClientRect().top) : 0);
      const t1 = opening ? arrive(poses.origin) : 0;
      const t2 = opening ? arrive(poses.route) : 0;

      // 1 · orbit. You fly east over home before dawn: the ground streams toward you, and the sun
      // comes up dead ahead. The camera looks at the horizon, so what you see is a long way in
      // front of the point below it: aim that point so the great circle ahead runs through home.
      const cY = shot.limb - shot.r;
      const ahead = Math.asin(Math.min(1, ((-0.5 - cY) / shot.r) * 0.36 + 0.64)); // radians from the point below the camera to the middle of the visible ground
      const drift = 13 * (1 - Math.exp(-time / 70)) - 6;
      const hLat = (ORIGIN.lat + 1.5) * RAD;
      const cLat = Math.asin(Math.sin(hLat) * Math.cos(ahead));
      const back = Math.atan2(-Math.sin(ahead) * Math.cos(hLat), Math.cos(ahead) - Math.sin(hLat) * Math.sin(cLat)); // longitude from home back to that point
      const heading = Math.atan2(Math.sin(-back) * Math.cos(hLat), Math.cos(cLat) * Math.sin(hLat) - Math.sin(cLat) * Math.cos(hLat) * Math.cos(-back));
      const sx = Math.min(0.9, shot.sunX / (shot.r + 0.012));
      const sunAt = [sx, Math.sqrt(1 - sx * sx)];
      const beta = lerp(101, 81.5, rise) * RAD; // how far behind the planet the sun still is
      const heroPose: Pose = {
        top: [0, shot.limb],
        r: shot.r,
        lat: cLat / RAD,
        lon: ORIGIN.lon + 1 + back / RAD + drift,
        roll: -heading / RAD,
        sun: [sunAt[0] * Math.cos(beta), sunAt[1] * Math.cos(beta), -Math.sin(beta)],
        sunAt,
        glare: rise * 1.05,
        grid: 0,
      };
      // 2 · origin. Pull back until the whole planet fits, home facing you, still in the dark.
      const rGlobe = lerp(Math.min(0.31, aspect * 0.62), 0.4, wide);
      const gx = lerp(0, aspect * 0.225, wide);
      const originPose: Pose = { top: [gx, lerp(0.17, -0.02, wide) + rGlobe], r: rGlobe, lat: ORIGIN.lat - 3, lon: ORIGIN.lon + 1, roll: 0, sun: [-0.56, 0.36, -0.75], sunAt: [-0.84, 0.54], glare: 0.5, grid: 0 };
      // 3 · the flight plan. Day breaks, a chart's grid comes up, and the globe turns to whichever world you point at.
      const aim = opening ? scrollState.aim : null;
      const facing = aim === null ? REALMS[COSMOS].place : aim === 0 ? ORIGIN : REALMS[aim].place;
      const dLat = facing.lat - view.lat;
      const dLonV = shortLon(facing.lon - view.lon);
      view.lat += dLat * 0.06;
      view.lon += dLonV * 0.06;
      const turning = Math.abs(dLat) + Math.abs(dLonV) > 0.02;
      const rChart = lerp(rGlobe, 0.42, wide);
      const routePose: Pose = { top: [gx, lerp(0.17, 0, wide) + rChart], r: rChart, lat: view.lat, lon: view.lon, roll: 0, sun: [-0.4, 0.44, 0.8], sunAt: [-0.62, 0.78], glare: 0.3, grid: 1 };

      let cam = mixPose(mixPose(heroPose, originPose, t1), routePose, t2);
      let er = cam.r;
      let ec: [number, number] = [cam.top[0], cam.top[1] - cam.r];
      let detail = 0;
      let fall = 0;
      scrollState.track.lat = lerp(ORIGIN.lat + 1.5, cam.lat, t1);
      scrollState.track.lon = shortLon(lerp(ORIGIN.lon + 1 + drift, cam.lon, t1));

      // the name behind the horizon: it comes up with the sun, and stays behind as you pull away
      const titleOn = opening && !gate ? 1 - smooth(0.02, 0.4, t1) : 0;
      if (titleOn > 0) {
        const up = reduce ? 1 : 1 - Math.pow(1 - smooth(0.25, 3.3, since), 3);
        titleEl.style.opacity = titleOn.toFixed(3);
        titleEl.style.transform = `translate3d(0, ${((1 - up) * fit.rise - t1 * vh * 0.42).toFixed(1)}px, 0) scale(${(1 + t1 * 0.2).toFixed(4)})`;
        titleText[1].style.opacity = Math.pow(rise, 1.6).toFixed(3);
      } else if (last.title !== 0) titleEl.style.opacity = "0";
      last.title = titleOn;

      if (gate) {
        if (last.gate !== gate) {
          el.style.setProperty("--gate", B.ui[0]);
          hud = { alt: gate.querySelector("[data-alt]"), coord: gate.querySelector("[data-coord]") };
          last.alt = last.coord = "";
        }
        gate.style.setProperty("--gp", p.toFixed(4));
        gate.style.setProperty("--gt", (smooth(0.02, 0.08, p) * (1 - smooth(DOWN, DOWN + 0.06, p))).toFixed(3));
        gate.style.setProperty("--ga", smooth(0.88, 0.98, p).toFixed(3));

        // where the camera is
        const turn = smooth(OUT, TURN, p);
        const dive = smooth(TURN, DOWN, p);
        const lat0 = fromOrbit ? view.lat : A.place.lat;
        const lon0 = fromOrbit ? view.lon : A.place.lon;
        const lat = lerp(lat0, B.place.lat, turn);
        const lon = lon0 + lonTravel(A, B, lon0) * turn;
        if (fromOrbit) {
          // leave the chart behind: the globe slides to the middle of the frame, and the grid fades
          const t = smooth(0, OUT, p);
          ec = [lerp(ec[0], 0, t), lerp(ec[1], 0, t)];
          er = geo(cam.r, rOrbit, t);
          cam = { ...cam, lat, lon, sun: cam.sun.map((v, k) => lerp(v, sunOrbit[k], t)), sunAt: cam.sunAt.map((v, k) => lerp(v, glareOrbit[k], t)), glare: lerp(cam.glare, 0.55, t), grid: cam.grid * (1 - smooth(0, 0.6, t)) };
        } else {
          ec = [0, 0];
          er = geo(rOrbit * 9, rOrbit, smooth(UP, OUT, p));
          cam = { ...cam, lat, lon, roll: 0, sun: sunOrbit, sunAt: glareOrbit, glare: 0.55 * smooth(UP + 0.04, OUT, p), grid: 0 };
          detail = 1 - smooth(UP, UP + 0.1, p);
        }
        if (p > TURN) {
          er = geo(rOrbit, rClose, dive * dive);
          cam.glare *= 1 - dive;
          detail = smooth(0.45, 0.9, dive);
          fall = dive;
        }

        // the instruments
        const km = fromOrbit || p >= UP ? (p < TURN ? ORBIT_KM : ORBIT_KM * Math.pow(1 - dive, 2.4)) : ORBIT_KM * Math.pow(smooth(0, UP, p), 2.2);
        const alt = fmtKm(km);
        if (hud.alt && alt !== last.alt) hud.alt.textContent = last.alt = alt;
        const coord = fmtCoord(p < UP && !fromOrbit ? A.place.lat : lat, p < UP && !fromOrbit ? A.place.lon : lon);
        scrollState.track.lat = lat;
        scrollState.track.lon = shortLon(lon);
        if (hud.coord && coord !== last.coord) hud.coord.textContent = last.coord = coord;

        // the veils at the two cuts
        const vUp = fromOrbit ? 0 : smooth(UP - 0.07, UP, p) * (1 - smooth(UP + 0.005, UP + 0.07, p));
        const vDown = smooth(DOWN - 0.1, DOWN, p) * (1 - smooth(DOWN + 0.005, DOWN + 0.08, p));
        const kind = p < (UP + TURN) / 2 ? (VEIL_UP[A.kind] ?? "cloud") : VEIL_DOWN[B.kind];
        if (veil.dataset.kind !== kind) veil.dataset.kind = kind;
        veil.style.opacity = Math.max(vUp, vDown).toFixed(3);
        veil.style.setProperty("--v", (p < (UP + TURN) / 2 ? (p - UP) / 0.14 + 0.5 : (p - DOWN) / 0.14 + 0.5).toFixed(3));

        // the world you're leaving
        if (shown === from && !fromOrbit) {
          const lv = smooth(0, UP, p);
          scenes[from].style.setProperty("--lv", lv.toFixed(4));
          if (A.kind === "ocean") d *= (1 - lv) * (1 - lv); // swimming up: the water lightens, the surface returns
          if (!reduce) scenes[from].style.transform = `scale(${(1 + 0.06 * lv * lv).toFixed(4)})`;
        }
        // space, while you travel
        if (shown === COSMOS) {
          scenes[COSMOS].style.setProperty("--lv", fromOrbit ? smooth(0, 0.08, p).toFixed(3) : "1");
          d = fromOrbit ? 1 : 0;
        }
        // the world you're arriving in
        if (shown === to && to !== from) {
          const arrive = smooth(DOWN + 0.01, 0.97, p);
          scenes[to].style.setProperty("--a", arrive.toFixed(4));
          d = 0;
          if (!reduce) scenes[to].style.transform = `scale(${(1.08 - 0.08 * arrive).toFixed(4)})`;
        }

        // things you pass on the way
        const inOrbit = smooth(OUT - 0.05, OUT + 0.03, p) * (1 - smooth(TURN, TURN + 0.06, p));
        const crossing = smooth(OUT - 0.04, TURN + 0.04, p);
        moon.style.opacity = inOrbit.toFixed(3);
        moon.style.transform = `translate3d(${(-crossing * 4).toFixed(2)}vw, ${(crossing * 2).toFixed(2)}vh, 0)`;
        iss.style.opacity = (smooth(0, 0.08, crossing) * (1 - smooth(0.9, 1, crossing))).toFixed(3);
        iss.style.transform = `translate3d(${lerp(-30, 125, crossing).toFixed(2)}vw, ${(Math.sin(crossing * Math.PI) * -10 + 18).toFixed(2)}vh, 0) rotate(${lerp(-14, 8, crossing).toFixed(2)}deg) scale(${(0.8 + 0.5 * Math.sin(crossing * Math.PI)).toFixed(3)})`;
        const flyby = smooth(DOWN - 0.12, DOWN + 0.01, p);
        const planes = B.kind === "forest" || B.kind === "sky";
        jet.style.opacity = planes ? (smooth(0, 0.15, flyby) * (1 - smooth(0.85, 1, flyby))).toFixed(3) : "0";
        jet.style.transform = `translate3d(${lerp(112, -40, flyby).toFixed(2)}vw, ${lerp(60, 30, flyby).toFixed(2)}vh, 0) scale(${lerp(0.4, 2.4, flyby * flyby).toFixed(3)})`;
        const seabirds = smooth(DOWN, 0.96, p);
        gulls.style.opacity = B.kind === "ocean" ? (smooth(0, 0.15, seabirds) * (1 - smooth(0.8, 1, seabirds))).toFixed(3) : "0";
        gulls.style.transform = `translate3d(${lerp(-25, 110, seabirds).toFixed(2)}vw, ${lerp(30, 16, seabirds).toFixed(2)}vh, 0) scale(${lerp(0.8, 1.6, seabirds).toFixed(3)})`;

        // debris streaming past: on the climb (bubbles, leaves, cloud) and on the dive (air)
        const climb = !fromOrbit ? smooth(0.02, 0.06, p) * (1 - smooth(UP, UP + 0.03, p)) : 0;
        const dropping = smooth(TURN + 0.07, TURN + 0.12, p) * (1 - smooth(DOWN, DOWN + 0.04, p));
        const amp = reduce ? 0 : Math.max(climb, dropping);
        const mode = climb > dropping ? `up-${A.kind}` : "down";
        if (amp > 0.01) {
          if (transit.dataset.kind !== mode) transit.dataset.kind = mode;
          last.debris = mode;
          const upward = mode === "down" || mode === "up-ocean"; // air streaks and bubbles go up; leaves and cloud fall away
          for (let i = 0; i < sprites.length; i++) {
            const sd = seeds[i];
            const s = (sd.z + p * 9 + time * 0.12) % 1;
            const tx = sd.x * vw + Math.sin(s * 5 + i) * 26;
            const ty = upward ? vh + 140 - s * (vh + 320) : -140 + s * (vh + 320);
            const rot = mode === "down" ? 0 : s * 220 * sd.spin;
            sprites[i].style.transform = `translate3d(${tx.toFixed(1)}px, ${ty.toFixed(1)}px, 0) rotate(${rot.toFixed(1)}deg) scale(${(sd.size * (0.7 + 0.7 * s)).toFixed(3)})`;
            sprites[i].style.opacity = (smooth(0, 0.1, s) * (1 - smooth(0.82, 1, s)) * amp).toFixed(3);
          }
        } else if (last.debris) {
          last.debris = "";
          for (const sp of sprites) sp.style.opacity = "0";
        }
      } else if (last.gate) {
        veil.style.opacity = "0";
        for (const o of [moon, iss, jet, gulls]) o.style.opacity = "0";
        for (const sp of sprites) sp.style.opacity = "0";
        last.debris = "";
      }
      last.gate = gate;

      // the world on screen
      if (Math.abs(d - last.d) > 0.0005) {
        scenes[shown].style.setProperty("--d", d.toFixed(4));
        last.d = d;
      }
      const busy = !!gate || Math.abs(scrollState.velocity) > 0.05 || (opening && (rise < 1 || turning));
      if (busy || frame % 2 === 0) {
        paint(shown, time, d, gate && shown === to ? smooth(DOWN + 0.01, 0.97, p) : 1, fall);
        if (showEarth) showEarth = paintEarth(time, ec, er, cam, detail);
      } else showEarth = last.earth;

      // ---- what's drawn on the globe: where home is, the orbit you're in, the route ahead ----
      const leaving = gate ? 1 - smooth(0, 0.1, p) : 1;
      const wHome = opening && showEarth ? smooth(0.8, 1, t1) * (1 - smooth(0.05, 0.45, t2)) * leaving : 0;
      const wRoute = opening && showEarth ? smooth(0.72, 1, t2) * leaving : 0;
      const annOn = wHome > 0.004 || wRoute > 0.004;
      if (annOn) {
        const cr = Math.cos(cam.roll * RAD);
        const sr = Math.sin(cam.roll * RAD);
        const sl = Math.sin(cam.lat * RAD);
        const cl = Math.cos(cam.lat * RAD);
        /** A point on (or above) the globe, in screen pixels. `out` is true when the planet isn't in the way. */
        const project = (lat: number, lon: number, alt = 0) => {
          const sp = Math.sin(lat * RAD);
          const cp = Math.cos(lat * RAD);
          const dl = (lon - cam.lon) * RAD;
          const mx0 = cp * Math.sin(dl);
          const my0 = cl * sp - sl * cp * Math.cos(dl);
          const z = sl * sp + cl * cp * Math.cos(dl);
          const k = 1 + alt;
          const qx = (mx0 * cr + my0 * sr) * k;
          const qy = (-mx0 * sr + my0 * cr) * k;
          return { x: vw / 2 + (ec[0] + qx * er) * vh, y: vh / 2 - (ec[1] + qy * er) * vh, z, out: z > 0 || qx * qx + qy * qy > 1 };
        };
        const trace = (pts: { lat: number; lon: number; alt?: number }[], lift = 0) => {
          let dPath = "";
          let pen = false;
          for (const pt of pts) {
            const q = project(pt.lat, pt.lon, (pt.alt ?? 0) + lift);
            if (q.out) {
              dPath += `${pen ? "L" : "M"}${q.x.toFixed(1)} ${q.y.toFixed(1)}`;
              pen = true;
            } else pen = false;
          }
          return dPath;
        };

        // the orbit, and you in it
        ring.style.opacity = (wHome * 0.55).toFixed(3);
        craft.style.opacity = "0";
        if (wHome > 0.004) {
          ring.setAttribute("d", trace(RING, 0.16));
          const th = time * 0.09 + 0.6;
          const inc = 51.6 * RAD;
          const q = project(Math.asin(Math.sin(inc) * Math.sin(th)) / RAD, 38 + Math.atan2(Math.cos(inc) * Math.sin(th), Math.cos(th)) / RAD, 0.16);
          if (q.out) {
            craft.style.opacity = wHome.toFixed(3);
            craft.style.transform = `translate3d(${q.x.toFixed(1)}px, ${q.y.toFixed(1)}px, 0)`;
          }
        }
        // the legs of the journey
        for (let i = 0; i < arcs.length; i++) {
          arcs[i].style.opacity = glows[i].style.opacity = wRoute.toFixed(3);
          if (wRoute > 0.004) {
            const leg = trace(LEGS[i]);
            arcs[i].setAttribute("d", leg);
            glows[i].setAttribute("d", leg);
          }
        }
        // the places: home shows in both views, the worlds only on the chart
        for (let i = 0; i < marks.length; i++) {
          const w = i === 0 ? Math.max(wHome, wRoute) : wRoute;
          if (w <= 0.004) {
            marks[i].style.opacity = "0";
            continue;
          }
          const q = project(STOPS[i].lat, STOPS[i].lon);
          marks[i].style.opacity = (w * smooth(0.03, 0.22, q.z)).toFixed(3);
          marks[i].style.transform = `translate3d(${q.x.toFixed(1)}px, ${q.y.toFixed(1)}px, 0)`;
          const flip = q.x > vw - 210;
          if (marks[i].hasAttribute("data-flip") !== flip) marks[i].toggleAttribute("data-flip", flip);
        }
        if (marks[0].hasAttribute("data-compact") !== wRoute > 0.5) marks[0].toggleAttribute("data-compact", wRoute > 0.5);
        const hot = aim ?? -1;
        if (hot !== last.hot) {
          marks.forEach((m, i) => m.toggleAttribute("data-hot", i === hot));
          arcs.forEach((a, i) => a.toggleAttribute("data-hot", i + 1 === hot));
          glows.forEach((a, i) => a.toggleAttribute("data-hot", i + 1 === hot));
          last.hot = hot;
        }
      }
      if (annOn !== last.ann) {
        ann.style.opacity = annOn ? "1" : "0";
        last.ann = annOn;
      }
      if (showEarth !== last.earth) {
        earthCanvas.style.opacity = showEarth ? "1" : "0";
        last.earth = showEarth;
      }
      last.shown = shown;

      setActive(gate && p >= DOWN ? to : from);
    };

    gsap.ticker.add(tick);
    return () => {
      gsap.ticker.remove(tick);
      window.removeEventListener(LOADER_DONE_EVENT, onIntro);
      window.removeEventListener("resize", fitTitle);
    };
  }, []);

  return (
    <div ref={root} aria-hidden className="stage">
      {REALMS.map((r, i) => {
        const Scene = SCENES[r.kind];
        return (
          <div key={r.kind} data-scene={r.kind} data-state={i === 0 ? "on" : "off"} className="scene-wrap">
            <div className={`scene scene-${r.kind}`}>
              <Scene />
            </div>
          </div>
        );
      })}

      {/* the name, behind the planet: the horizon cuts into it, the sunrise lights it */}
      <div data-title className="stage-title">
        <svg>
          <defs>
            <radialGradient id="title-sun" gradientUnits="userSpaceOnUse">
              <stop offset="0" stopColor="#fffaf0" />
              <stop offset=".07" stopColor="#ffe4b8" />
              <stop offset=".2" stopColor="#ffb873" />
              <stop offset=".38" stopColor="#d9794a" stopOpacity=".8" />
              <stop offset=".62" stopColor="#7387cf" stopOpacity=".36" />
              <stop offset="1" stopColor="#8fa8e8" stopOpacity=".14" />
            </radialGradient>
          </defs>
          <text className="t-dark">{title}</text>
        </svg>
        <svg className="t-glow">
          <text className="t-lit" fill="url(#title-sun)">
            {title}
          </text>
        </svg>
      </div>

      <canvas data-earth className="earth-gl" />

      {/* drawn on the globe: home, the orbit you're in, and the route to every world */}
      <div data-ann className="ann">
        <svg>
          <path data-ring className="ann-ring" />
          {REALMS.slice(1).map((r) => (
            <path key={r.id} data-glow className="ann-arc glow" style={{ stroke: r.ui[0] }} />
          ))}
          {REALMS.slice(1).map((r) => (
            <path key={r.id} data-arc className="ann-arc dash" style={{ stroke: r.ui[0] }} />
          ))}
        </svg>
        <i data-craft className="ann-craft" />
        <div data-mark className="ann-mark ann-home">
          <i className="ring" />
          <i className="dot" />
          <p>
            <b>{home}</b>
            Origin · {fmtCoord(ORIGIN.lat, ORIGIN.lon).replace(/\s+/, " ")}
          </p>
        </div>
        {REALMS.slice(1).map((r, i) => (
          <div key={r.id} data-mark className="ann-mark" style={{ ["--tint" as string]: r.ui[0] }}>
            <i className="dot" />
            <p>
              <b>
                0{i + 2} · {r.name}
              </b>
              {r.place.name}
            </p>
          </div>
        ))}
      </div>

      {/* what you meet on the way: the Moon, the space station, a jet, seabirds */}
      <div data-orbit className="orbit">
        <div data-moon className="orbit-moon" />
        <div data-iss className="orbit-iss">
          <Station />
        </div>
        <div data-jet className="orbit-jet">
          <Airliner />
        </div>
        <div data-gulls className="orbit-gulls">
          {[
            [0, 0],
            [26, 10],
            [-20, 14],
            [48, 22],
            [10, 30],
          ].map(([x, y], i) => (
            <svg key={i} viewBox="0 0 30 12" style={{ left: x * 1.6, top: y * 1.6, animationDelay: `${-i * 0.17}s` }}>
              <path d="M1 9Q7 1 15 8Q23 1 29 9" />
            </svg>
          ))}
        </div>
      </div>

      <div data-veil className="veil-layer">
        <i />
        <i />
      </div>
      <div data-transit className="transit">
        {Array.from({ length: SPRITES }, (_, i) => (
          <i key={i} />
        ))}
      </div>
      <div className="stage-vignette" />
    </div>
  );
}

/** The International Space Station, roughly to scale with itself: truss, eight solar wings, radiators, modules. */
function Station() {
  const wings = [22, 60, 214, 252];
  return (
    <svg viewBox="0 0 300 130">
      <defs>
        <linearGradient id="iss-pv" x1="0" x2="1" y1="0" y2="1">
          <stop offset="0" stopColor="#e0b766" />
          <stop offset=".45" stopColor="#8a6428" />
          <stop offset="1" stopColor="#3b2a12" />
        </linearGradient>
        <pattern id="iss-cells" width="5" height="5" patternUnits="userSpaceOnUse">
          <path d="M5 0H0V5" fill="none" stroke="#2a1d0b" strokeWidth=".7" />
        </pattern>
        <linearGradient id="iss-hull" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#9aa3ad" />
        </linearGradient>
      </defs>
      {wings.map((x) => (
        <g key={x}>
          <rect x={x} y="8" width="26" height="50" fill="url(#iss-pv)" />
          <rect x={x} y="8" width="26" height="50" fill="url(#iss-cells)" />
          <rect x={x} y="72" width="26" height="50" fill="url(#iss-pv)" />
          <rect x={x} y="72" width="26" height="50" fill="url(#iss-cells)" />
          <rect x={x + 12} y="56" width="2" height="18" fill="#bfc6cf" />
        </g>
      ))}
      <rect x="14" y="62" width="272" height="6" fill="url(#iss-hull)" />
      <rect x="112" y="26" width="9" height="36" fill="#eef2f6" />
      <rect x="179" y="68" width="9" height="36" fill="#eef2f6" />
      <rect x="128" y="54" width="44" height="22" rx="7" fill="url(#iss-hull)" />
      <rect x="143" y="34" width="14" height="62" rx="6" fill="url(#iss-hull)" />
      <rect x="166" y="58" width="34" height="14" rx="6" fill="url(#iss-hull)" />
      <rect x="100" y="58" width="30" height="14" rx="6" fill="#d7dde4" />
      <circle cx="150" cy="65" r="4" fill="#6c7a89" />
    </svg>
  );
}

/** A twin-engine airliner seen from above, with contrails. */
function Airliner() {
  return (
    <svg viewBox="0 0 240 90">
      <defs>
        <linearGradient id="jet-trail" x1="0" x2="1">
          <stop offset="0" stopColor="#fff" stopOpacity=".85" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect x="62" y="30" width="178" height="4" rx="2" fill="url(#jet-trail)" />
      <rect x="62" y="56" width="178" height="4" rx="2" fill="url(#jet-trail)" />
      <path d="M4 45c0-3 4-6 10-6h46c6 0 10 3 10 6s-4 6-10 6H14C8 51 4 48 4 45Z" fill="#f4f6f9" />
      <path d="M30 41 52 12h8L46 41ZM30 49l22 29h8L46 49Z" fill="#dfe4ea" />
      <path d="M58 42l10-12h5l-6 12ZM58 48l10 12h5l-6-12Z" fill="#cfd6de" />
      <rect x="44" y="28" width="10" height="5" rx="2" fill="#9aa3ad" />
      <rect x="44" y="57" width="10" height="5" rx="2" fill="#9aa3ad" />
      <circle cx="9" cy="45" r="1.6" fill="#3a4654" />
    </svg>
  );
}

/** Holds the backdrop on one world while a page is mounted (pages other than home). */
export function RealmLock({ realm }: { realm: RealmKind }) {
  useEffect(() => {
    setLock(realmIndex(realm));
    return () => setLock(null);
  }, [realm]);
  return null;
}
