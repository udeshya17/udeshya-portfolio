"use client";

import gsap from "gsap";
import { useEffect, useRef } from "react";
import type { Domain } from "@/lib/content/types";
import { Kicker, Reveal } from "../ui/primitives";

/* ------------------------------ the water column ------------------------------ */

const FLOOR = 3800; // metres: about the mean depth of the Pacific
/** How far down you are, from how far you've scrolled through this world. Slow at first: the sunlit water is the thinnest layer. */
const depthAt = (d: number) => FLOOR * Math.pow(Math.min(1, Math.max(0, d)), 1.5);
const ZONES = [
  { to: 200, name: "Sunlight zone", sub: "Epipelagic" },
  { to: 1000, name: "Twilight zone", sub: "Mesopelagic" },
  { to: Infinity, name: "Midnight zone", sub: "Bathypelagic" },
];
const zoneAt = (m: number) => ZONES.findIndex((z) => m < z.to);
const metres = (m: number) => Math.round(m).toLocaleString("en-US");
/** Where a depth sits on the gauge's scale, 0..1. Square-root, so the shallow zones get room. */
const onScale = (m: number) => Math.sqrt(Math.min(FLOOR, Math.max(0, m)) / FLOOR);

/* --------------------------------- specimens --------------------------------- */

function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const f2 = (v: number) => Number(v.toFixed(2));
const FOLDS = [6, 8, 5, 12, 7, 9, 10, 6, 8];
const HUES = ["#ffb45c", "#b9a6ff", "#ff7f9f", "#ffd166", "#8f9bff", "#5cf2c0", "#5ee7ff", "#d8ff6a", "#ff9a6a"];

/**
 * One domain, one organism. Each is grown from its index: a radiolarian's glass skeleton,
 * with its own symmetry, shell, lattice and spines. No two alike, all the same family.
 */
function Specimen({ index }: { index: number }) {
  const r = rng(101 + index * 37);
  const n = FOLDS[index % FOLDS.length];
  const step = (Math.PI * 2) / n;
  const outer = 50 + r() * 8;
  const waist = outer * (0.58 + r() * 0.2);
  const skip = n > 6 ? 2 + Math.floor(r() * 2) : 2;
  const reach = 20 + r() * 12;
  const forked = r() > 0.5;
  const at = (rad: number, k: number) => [f2(Math.cos(k * step - Math.PI / 2) * rad), f2(Math.sin(k * step - Math.PI / 2) * rad)];

  let shell = "";
  const lattice: string[] = [];
  const spines: string[] = [];
  const tips: number[][] = [];
  const pores: number[][] = [];
  for (let k = 0; k < n; k++) {
    const [x, y] = at(outer, k);
    const [cx, cy] = at(waist, k + 0.5);
    const [nx, ny] = at(outer, k + 1);
    shell += `${k ? "" : `M${x} ${y}`}Q${cx} ${cy} ${nx} ${ny}`;
    const [ax, ay] = at(waist * 0.94, k);
    const [bx, by] = at(waist * 0.94, k + skip);
    lattice.push(`M${ax} ${ay}L${bx} ${by}`);
    const long = outer + reach + (k % 2 ? 0 : 9);
    const [tx, ty] = at(long, k);
    spines.push(`M${x} ${y}L${tx} ${ty}`);
    tips.push([tx, ty]);
    if (forked) {
      const [f0x, f0y] = at(long - 9, k);
      const [f1x, f1y] = at(long - 2, k + 0.09);
      const [f2x, f2y] = at(long - 2, k - 0.09);
      spines.push(`M${f0x} ${f0y}L${f1x} ${f1y}M${f0x} ${f0y}L${f2x} ${f2y}`);
    }
    const [sx, sy] = at(waist * 0.5, k + 0.5);
    const [ex, ey] = at(outer + reach * 0.42, k + 0.5);
    spines.push(`M${sx} ${sy}L${ex} ${ey}`);
    pores.push(at((outer + waist) / 2 + 2, k + 0.5).concat(2.1), at(waist * 0.66, k).concat(1.3));
  }
  const id = `spec-${index}`;
  return (
    <svg viewBox="-100 -100 200 200" className="specimen" aria-hidden>
      <defs>
        <radialGradient id={id}>
          <stop offset="0" stopColor="#fff" stopOpacity=".95" />
          <stop offset=".4" stopColor="currentColor" stopOpacity=".75" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle r={f2(outer + reach + 14)} className="veil" />
      <g className="turn-b">
        <path d={spines.join("")} className="spines" />
        {tips.map(([x, y], k) => (
          <circle key={k} cx={x} cy={y} r="1.7" className="tip" />
        ))}
      </g>
      <g className="turn-a">
        <path d={`${shell}Z`} className="shell" />
        <path d={lattice.join("")} className="lattice" />
        <circle r={f2(waist * 0.94)} className="girdle" />
        {pores.map(([x, y, pr], k) => (
          <circle key={k} cx={x} cy={y} r={pr} className="pore" />
        ))}
      </g>
      <circle r={f2(waist * 0.5)} fill={`url(#${id})`} className="core" />
      <circle r="3.2" className="nucleus" />
    </svg>
  );
}

/* ----------------------------------- gauge ----------------------------------- */

const TICKS = [0, 200, 1000, 2000, 3000, FLOOR];

/** The dive computer. It reads how far you've sunk through this world and reports what the water is doing there. */
function Gauge({ root }: { root: React.RefObject<HTMLElement | null> }) {
  const el = useRef<HTMLElement>(null);

  useEffect(() => {
    const gauge = el.current;
    const section = root.current;
    const realm = section?.closest<HTMLElement>("[data-realm]");
    if (!gauge || !section || !realm) return;
    const q = (s: string) => gauge.querySelector<HTMLElement>(s)!;
    const depth = q("[data-depth]");
    const zone = q("[data-zone]");
    const sub = q("[data-sub]");
    const needle = q("[data-needle]");
    const fill = q("[data-fill]");
    const bar = q("[data-bar]");
    const pressure = q("[data-pressure]");
    const temp = q("[data-temp]");
    const light = q("[data-light]");
    const last = { m: -1, zone: -1 };
    let seen = false;
    const io = new IntersectionObserver(([e]) => (seen = e.isIntersecting));
    io.observe(section);

    const tick = () => {
      if (!seen) return;
      const rr = realm.getBoundingClientRect();
      const m = depthAt(-rr.top / Math.max(1, rr.height - window.innerHeight));
      if (Math.abs(m - last.m) < 0.5) return;
      last.m = m;
      depth.textContent = metres(m);
      const z = zoneAt(m);
      if (z !== last.zone) {
        last.zone = z;
        zone.textContent = ZONES[z].name;
        sub.textContent = ZONES[z].sub;
        gauge.dataset.zone = String(z);
      }
      const s = onScale(m);
      needle.style.transform = `translate3d(0, ${(s * 100).toFixed(2)}cqh, 0)`;
      fill.style.transform = `scaleY(${s.toFixed(4)})`;
      bar.style.transform = `scaleX(${s.toFixed(4)})`;
      pressure.textContent = `${(1 + m / 10.06).toFixed(m < 95 ? 1 : 0)} atm`;
      temp.textContent = `${(4 + 23.5 * Math.exp(-m / 420)).toFixed(1)} °C`;
      const lux = 100 * Math.exp(-m / 43.4);
      light.textContent = lux >= 10 ? `${lux.toFixed(0)} %` : lux >= 0.1 ? `${lux.toFixed(1)} %` : lux >= 0.001 ? `${lux.toFixed(3)} %` : "none";
    };
    gsap.ticker.add(tick);
    return () => {
      gsap.ticker.remove(tick);
      io.disconnect();
    };
  }, [root]);

  return (
    <aside ref={el} className="gauge" data-zone="0" aria-label="Depth gauge">
      <p className="gauge-label">Depth</p>
      <p className="gauge-depth">
        <span aria-hidden>−</span>
        <b data-depth>0</b>
        <span>m</span>
      </p>
      <p className="gauge-zone">
        <b data-zone>{ZONES[0].name}</b>
        <span data-sub>{ZONES[0].sub}</span>
      </p>
      <span className="gauge-bar" aria-hidden>
        <i data-bar />
      </span>

      <div className="gauge-scale" aria-hidden>
        <span className="track">
          <i data-fill />
        </span>
        {TICKS.map((t) => (
          <span key={t} className="tick" style={{ top: `${(onScale(t) * 100).toFixed(2)}%` }}>
            {metres(t)}
          </span>
        ))}
        <span data-needle className="needle" />
      </div>

      <dl className="gauge-readings">
        <div>
          <dt>Pressure</dt>
          <dd data-pressure>1.0 atm</dd>
        </div>
        <div>
          <dt>Water</dt>
          <dd data-temp>27.5 °C</dd>
        </div>
        <div>
          <dt>Sunlight</dt>
          <dd data-light>100 %</dd>
        </div>
      </dl>
    </aside>
  );
}

/* ---------------------------------- the dive ---------------------------------- */

/**
 * The domains, as a dive log. You're sinking through the Pacific (the stage darkens the water
 * as you go), so the page behaves like it: a dive computer rides down with you, and each domain
 * is something you pass on the way, logged at the depth where it drifts through the middle of
 * the screen. The gauge and the log read the same scroll, so the numbers always agree.
 */
export default function Multiverse({ domains }: { domains: Domain[] }) {
  const root = useRef<HTMLElement>(null);

  useEffect(() => {
    const el = root.current;
    const realm = el?.closest<HTMLElement>("[data-realm]");
    if (!el || !realm) return;
    const entries = Array.from(el.querySelectorAll<HTMLElement>(".dive-entry"));

    // log each sighting at the depth the gauge will read when it's in the middle of the screen
    const log = () => {
      const top = realm.getBoundingClientRect().top;
      const span = Math.max(1, realm.offsetHeight - window.innerHeight);
      for (const e of entries) {
        const r = e.getBoundingClientRect();
        const m = depthAt((r.top + r.height / 2 - top - window.innerHeight / 2) / span);
        const at = e.querySelector<HTMLElement>("[data-at]");
        if (at) at.textContent = `−${metres(m)} m`;
        const z = e.querySelector<HTMLElement>("[data-in]");
        if (z) z.textContent = ZONES[zoneAt(m)].name;
      }
    };
    log();
    const ro = new ResizeObserver(log);
    ro.observe(realm);

    // whatever is drifting through the middle of the screen is the one in your torch beam
    const io = new IntersectionObserver((list) => list.forEach((e) => e.target.toggleAttribute("data-near", e.isIntersecting)), { rootMargin: "-38% 0px -38% 0px" });
    entries.forEach((e) => io.observe(e));

    const ctx = gsap.context(() => {
      for (const e of entries) {
        gsap.fromTo(e.querySelector(".rule"), { scaleX: 0 }, { scaleX: 1, duration: 1.6, ease: "expo.out", scrollTrigger: { trigger: e, start: "top 88%", once: true } });
        gsap.fromTo(e.querySelectorAll(".rise"), { y: 46, opacity: 0 }, { y: 0, opacity: 1, duration: 1.3, stagger: 0.08, ease: "expo.out", scrollTrigger: { trigger: e, start: "top 84%", once: true } });
        // each organism drifts up past you a little faster than the page: it's nearer than the words
        gsap.fromTo(e.querySelector(".drift"), { yPercent: 26 }, { yPercent: -26, ease: "none", scrollTrigger: { trigger: e, start: "top bottom", end: "bottom top", scrub: true } });
      }
    }, el);
    return () => {
      ro.disconnect();
      io.disconnect();
      ctx.revert();
    };
  }, [domains]);

  return (
    <section ref={root} id="multiverse" className="dive">
      <div className="dive-inner">
        <Gauge root={root} />

        <div className="dive-log">
          <header className="dive-head">
            <Kicker className="mb-8">Dive log · Domains</Kicker>
            <Reveal as="h2" type="words" className="h-section h-col">
              {domains.length} domains, <span className="text-accent">all the way down.</span>
            </Reveal>
            <Reveal as="p" className="mt-6 max-w-xl text-lg leading-relaxed text-fog">
              Most engineers live in one domain. I travel between them, carrying patterns from fintech into healthcare, and from AI into everything. Here they are in the order you&apos;ll sink past them.
            </Reveal>
          </header>

          <ol className="dive-entries">
            {domains.map((d, i) => (
              <li key={d.name} className="dive-entry" style={{ ["--hue" as string]: HUES[i % HUES.length] }}>
                <span className="rule" aria-hidden />
                <p className="meta rise">
                  <span>Sighting {String(i + 1).padStart(2, "0")}</span>
                  <span data-in>{ZONES[0].name}</span>
                  <b data-at>−0 m</b>
                </p>
                <div className="spec rise">
                  <div className="drift">
                    <Specimen index={i} />
                  </div>
                </div>
                <div className="body">
                  <h3 className="rise">{d.name}</h3>
                  <p className="rise">{d.blurb}</p>
                  <ul className="rise">
                    {d.tags.map((t) => (
                      <li key={t}>{t}</li>
                    ))}
                  </ul>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}
