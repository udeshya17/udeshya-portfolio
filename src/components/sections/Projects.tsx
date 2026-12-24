"use client";

import gsap from "gsap";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { Project } from "@/lib/content/types";
import { scrollState } from "../scroll/scrollState";
import { BrowserFrame } from "../ui/ProjectVisual";
import { FadeIn, Kicker } from "../ui/primitives";

const EASE = [0.16, 1, 0.3, 1] as const;
const STEP = 90; // svh of scroll per project
const CEILING = 4000; // metres: where the fall starts
const DROP = 450; // metres you fall between one project and the next
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const smooth = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** Each project holds in front of you for a while, then gives way quickly: 0.4 -> 0.4, but 1.5 -> the same 1.5 by a steeper road. */
const hold = (f: number) => Math.floor(f) + smooth(0.22, 0.78, f - Math.floor(f));
const metres = (m: number) => Math.round(m).toLocaleString("en-US");
const fade = { in: { opacity: 0, y: 14 }, show: { opacity: 1, y: 0 }, out: { opacity: 0, y: -10 } };

/**
 * Selected work, falling. You're dropping through the evening sky over Cappadocia (the stage
 * paints it), and each project is a window hanging in the air: it comes up at you from the
 * cloud deck, small and hazed by distance, holds in front of you, then goes past overhead.
 * An altimeter tape runs with the fall and marks where each one hangs, so the scroll reads
 * as height lost rather than pages turned.
 */
export default function Projects({ projects }: { projects: Project[] }) {
  const section = useRef<HTMLElement>(null);
  const cards = useRef<(HTMLDivElement | null)[]>([]);
  const [active, setActive] = useState(0);

  const featured = projects.filter((p) => p.featured);
  const shown = (featured.length >= 3 ? featured : projects).slice(0, 8);
  const rest = projects.filter((p) => !shown.includes(p));
  const n = shown.length;
  const p = shown[active] ?? shown[0];
  const floor = CEILING - Math.max(0, n - 1) * DROP;
  const top = CEILING + 600; // the tape runs a little past both ends
  const ticks = Array.from({ length: Math.round((top - (floor - 600)) / 100) + 1 }, (_, i) => top - i * 100);

  useEffect(() => {
    const el = section.current;
    if (!el || n < 1) return;
    const tape = el.querySelector<HTMLElement>("[data-tape]");
    const strip = el.querySelector<HTMLElement>("[data-strip]");
    const alts = Array.from(el.querySelectorAll<HTMLElement>("[data-alt]"));
    const sink = el.querySelector<HTMLElement>("[data-sink]");
    const bar = el.querySelector<HTMLElement>("[data-bar]");
    let current = -1;
    const last = { alt: -1, t: performance.now(), rate: 0, text: "", sink: "" };

    const tick = () => {
      const r = el.getBoundingClientRect();
      const vh = window.innerHeight;
      if (r.bottom < -vh || r.top > vh * 2) return; // far away: nothing to draw
      const travel = r.height - vh;
      const prog = travel > 0 ? clamp01(-r.top / travel) : 0;
      const f = prog * Math.max(0, n - 1);
      const g = hold(f);

      cards.current.forEach((c, i) => {
        if (!c) return;
        const o = i - g; // <0: gone past overhead, 0: in front of you, >0: still below
        let y: number, s: number, tilt: number, op: number;
        if (o >= 0) {
          // coming up from the deck: small, tipped back, and the colour of the air between you
          y = o * 82;
          s = 1 - Math.min(o, 1.2) * 0.3;
          tilt = Math.min(o, 1) * 24;
          op = 1 - (o - 0.3) / 0.6;
        } else {
          // going past: it swells, tips forward and leaves over your head
          y = o * 120;
          s = 1 - o * 0.1;
          tilt = o * 18;
          op = 1 + o * 1.8;
        }
        c.style.transform = `translate3d(0, ${y.toFixed(2)}%, 0) rotateX(${tilt.toFixed(2)}deg) scale(${s.toFixed(4)})`;
        c.style.opacity = clamp01(op).toFixed(3);
        c.style.zIndex = String(100 - Math.round(Math.abs(o) * 10));
        c.style.pointerEvents = Math.abs(o) < 0.4 ? "auto" : "none";
        c.style.setProperty("--o", o.toFixed(3));
        c.style.setProperty("--haze", clamp01(o * 1.1).toFixed(3));
      });

      const i = Math.round(g);
      if (i !== current) {
        current = i;
        setActive(i);
      }

      // the altimeter: height falls evenly with the scroll, so the tape never sticks
      const alt = CEILING - f * DROP;
      const now = performance.now();
      if (last.alt >= 0 && now > last.t) last.rate += (((last.alt - alt) / (now - last.t)) * 1000 - last.rate) * 0.12;
      last.alt = alt;
      last.t = now;
      const text = metres(alt);
      if (text !== last.text) {
        last.text = text;
        for (const a of alts) a.textContent = text;
      }
      const rate = Math.abs(last.rate) < 0.5 ? 0 : last.rate;
      const sinkText = rate ? `${rate > 0 ? "↓" : "↑"} ${Math.abs(rate).toFixed(0)} m/s` : "holding";
      if (sink && sinkText !== last.sink) sink.textContent = last.sink = sinkText;
      if (tape && strip) {
        const unit = strip.offsetHeight / (ticks.length - 1); // px per 100 m
        strip.style.transform = `translate3d(0, ${(tape.clientHeight / 2 - ((top - alt) / 100) * unit).toFixed(1)}px, 0)`;
      }
      if (bar) bar.style.transform = `scaleX(${prog.toFixed(4)})`;
    };
    gsap.ticker.add(tick);
    return () => gsap.ticker.remove(tick);
  }, [n, top, ticks.length]);

  const goTo = (i: number) => {
    const el = section.current;
    if (!el) return;
    const travel = el.offsetHeight - window.innerHeight;
    const y = el.getBoundingClientRect().top + window.scrollY + (travel * i) / Math.max(1, n - 1);
    if (scrollState.lenis) scrollState.lenis.scrollTo(y, { duration: 1.4 });
    else window.scrollTo({ top: y, behavior: "smooth" });
  };

  if (!p) return null;

  return (
    <>
      <section ref={section} id="projects" className="work" style={{ height: `${100 + Math.max(0, n - 1) * STEP}svh` }}>
        <div className="work-frame">
          <div aria-hidden className="work-scrim" />

          <div className="work-grid">
            {/* where you are in the fall */}
            <header className="work-head">
              <Kicker>Selected work</Kicker>
              <div className="work-tabs" role="tablist" aria-label="Featured projects">
                {shown.map((x, i) => (
                  <button key={x.slug} role="tab" aria-selected={i === active} aria-label={x.name} onClick={() => goTo(i)}>
                    <span />
                  </button>
                ))}
                <span className="count">
                  {String(active + 1).padStart(2, "0")} / {String(n).padStart(2, "0")}
                </span>
              </div>
              <p className="work-alt" aria-hidden>
                Alt <b data-alt>{metres(CEILING)}</b> m
              </p>
            </header>

            {/* the windows */}
            <div className="work-stage">
              <div className="work-cards">
                {shown.map((x, i) => (
                  <div
                    key={x.slug}
                    ref={(node) => {
                      cards.current[i] = node;
                    }}
                    className="work-card"
                    style={{ opacity: i ? 0 : 1, ["--hue" as string]: x.accent }}
                  >
                    <Link href={`/projects/${x.slug}`} aria-label={`Open ${x.name} case study`} data-cursor="Open" tabIndex={i === active ? 0 : -1}>
                      <BrowserFrame p={x} index={i} auto={i === active} className="h-full" />
                    </Link>
                    <span aria-hidden className="glint" />
                    <span aria-hidden className="haze" />
                  </div>
                ))}
              </div>
            </div>

            {/* the words */}
            <div className="work-copy">
              <AnimatePresence mode="wait">
                <motion.div key={p.slug} initial="in" animate="show" exit="out">
                  <motion.p variants={fade} transition={{ duration: 0.5, ease: EASE }} className="meta">
                    <span style={{ background: p.accent, boxShadow: `0 0 12px ${p.accent}` }} />
                    {p.category} · {p.year}
                  </motion.p>
                  <div className="overflow-hidden">
                    <motion.h3 variants={{ in: { y: "105%" }, show: { y: "0%" }, out: { y: "-105%" } }} transition={{ duration: 0.7, ease: EASE }}>
                      {p.name}
                    </motion.h3>
                  </div>
                  <motion.p variants={fade} transition={{ duration: 0.6, delay: 0.08, ease: EASE }} className="tagline">
                    {p.tagline}
                  </motion.p>
                  <motion.p variants={fade} transition={{ duration: 0.6, delay: 0.14, ease: EASE }} className="blurb">
                    {p.description}
                  </motion.p>
                  {p.results.length > 0 && (
                    <motion.dl variants={fade} transition={{ duration: 0.6, delay: 0.18, ease: EASE }} className="facts">
                      {p.results.slice(0, 3).map((m) => (
                        <div key={m.label}>
                          <dd>{m.value}</dd>
                          <dt>{m.label}</dt>
                        </div>
                      ))}
                    </motion.dl>
                  )}
                  <motion.div variants={{ in: { opacity: 0, y: 10 }, show: { opacity: 1, y: 0 }, out: { opacity: 0 } }} transition={{ duration: 0.6, delay: 0.24, ease: EASE }} className="actions">
                    <Link href={`/projects/${p.slug}`} className="group inline-flex items-center gap-3 rounded-full bg-bone py-2 pr-2 pl-6 text-[15px] font-semibold text-black">
                      Read case study
                      <span className="flex h-9 w-9 items-center justify-center rounded-full bg-black text-bone transition-transform duration-500 group-hover:-rotate-45">→</span>
                    </Link>
                    {p.url && (
                      <a href={p.url} target="_blank" rel="noreferrer" className="text-[15px] font-medium text-bone underline decoration-white/30 underline-offset-[6px] hover:decoration-bone">
                        Visit live site ↗
                      </a>
                    )}
                  </motion.div>
                </motion.div>
              </AnimatePresence>
            </div>

            {/* the altimeter: a tape that runs past a fixed pointer, with each project hung at its height */}
            <aside className="work-tape" aria-hidden>
              <div data-tape className="window">
                <div data-strip className="strip" style={{ height: `calc(${ticks.length - 1} * var(--u))` }}>
                  {ticks.map((m, i) => (
                    <span key={m} className={m % 500 ? "tick" : "tick major"} style={{ top: `calc(${i} * var(--u))` }}>
                      {m % 500 ? null : metres(m)}
                    </span>
                  ))}
                  {shown.map((x, i) => (
                    <button
                      key={x.slug}
                      type="button"
                      tabIndex={-1}
                      className="mark"
                      data-on={i === active || undefined}
                      style={{ top: `calc(${(top - (CEILING - i * DROP)) / 100} * var(--u))`, ["--hue" as string]: x.accent }}
                      onClick={() => goTo(i)}
                    >
                      {String(i + 1).padStart(2, "0")}
                    </button>
                  ))}
                </div>
              </div>
              <p className="readout">
                <span>Altitude</span>
                <b>
                  <i data-alt>{metres(CEILING)}</i> m
                </b>
                <em data-sink>holding</em>
              </p>
            </aside>
          </div>

          <div className="work-bar">
            <div data-bar />
          </div>
        </div>
      </section>

      {rest.length > 0 && (
        <section className="more">
          <div className="more-in">
            <FadeIn className="more-head">
              <h3>
                More <span className="text-accent">work</span>
              </h3>
              <p>{rest.length} more case studies, further down</p>
            </FadeIn>
            <FadeIn>
              <ul>
                {rest.map((x, i) => (
                  <li key={x.slug} style={{ ["--hue" as string]: x.accent }}>
                    <Link href={`/projects/${x.slug}`} data-cursor="Open">
                      <span className="n">{String(n + i + 1).padStart(2, "0")}</span>
                      <span className="what">
                        <b>{x.name}</b>
                        <span>{x.tagline}</span>
                      </span>
                      <span className="year">{x.year}</span>
                      <span className="go" aria-hidden>
                        →
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </FadeIn>
          </div>
        </section>
      )}
    </>
  );
}
