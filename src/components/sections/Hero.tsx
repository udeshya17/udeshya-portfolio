"use client";

import gsap from "gsap";
import { SplitText } from "gsap/SplitText";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { Fragment, useEffect, useRef, useState } from "react";
import type { Profile } from "@/lib/content/types";
import { LOADER_DONE_EVENT, scrollState } from "../scroll/scrollState";
import SectionLink from "../ui/SectionLink";
import { Magnetic } from "../ui/primitives";

gsap.registerPlugin(SplitText);

/** "I turn *ambitious* ideas" -> the starred words catch the sunrise. */
function Headline({ text }: { text: string }) {
  const parts = text.split(/(\*[^*]+\*)/g).filter(Boolean);
  return (
    <>
      {parts.map((part, i) =>
        part.startsWith("*") && part.endsWith("*") ? (
          <span key={i} className="sunlit">
            {part.slice(1, -1)}
          </span>
        ) : (
          <Fragment key={i}>{part}</Fragment>
        ),
      )}
    </>
  );
}

/** The hats, one at a time: the title first, then every role. Its box is as wide as the longest, so nothing beside it moves. */
function Roles({ roles }: { roles: string[] }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (roles.length < 2) return;
    const id = window.setInterval(() => setI((v) => (v + 1) % roles.length), 2800);
    return () => window.clearInterval(id);
  }, [roles.length]);
  const longest = roles.reduce((n, r) => Math.max(n, r.length), 0);
  return (
    <span className="hero-role" style={{ width: `calc(${longest} * (1ch + 0.3em))` }}>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span key={roles[i % roles.length]} initial={{ y: "100%", opacity: 0 }} animate={{ y: "0%", opacity: 1 }} exit={{ y: "-100%", opacity: 0 }} transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}>
          {roles[i % roles.length]}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

const pad = (n: number, w = 2) => String(n).padStart(w, "0");
const coord = (v: number, pos: string, neg: string, w: number) => `${pad(Math.floor(Math.abs(v)), w)}.${pad(Math.floor((Math.abs(v) % 1) * 100))}°${v < 0 ? neg : pos}`;

/**
 * The flight instruments along the bottom of the opening shot. The ground track is the real
 * point the camera is over (the stage writes it), so it creeps east as the planet turns below.
 */
function Telemetry({ since }: { since: number | null }) {
  const alt = useRef<HTMLElement>(null);
  const track = useRef<HTMLElement>(null);
  const met = useRef<HTMLElement>(null);

  useEffect(() => {
    const t0 = performance.now();
    const tick = () => {
      const t = (performance.now() - t0) / 1000;
      if (alt.current) alt.current.textContent = `${(412.4 + Math.sin(t / 11) * 0.9).toFixed(1)} km`;
      const { lat, lon } = scrollState.track;
      if (track.current) track.current.textContent = `${coord(lat, "N", "S", 2)}  ${coord(lon, "E", "W", 3)}`;
      if (met.current && since) {
        const s = Math.max(0, Math.floor((Date.now() - since) / 1000));
        met.current.textContent = `T+ ${Math.floor(s / 86400).toLocaleString("en-US")}d ${pad(Math.floor(s / 3600) % 24)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`;
      }
    };
    const first = window.setTimeout(tick, 0);
    const id = window.setInterval(tick, 250);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(id);
    };
  }, [since]);

  return (
    <dl className="hero-telemetry">
      <div>
        <dt>Altitude</dt>
        <dd>
          <b ref={alt}>412.4 km</b>
        </dd>
      </div>
      <div className="max-sm:hidden">
        <dt>Velocity</dt>
        <dd>7.66 km/s</dd>
      </div>
      <div className="hero-cue">
        <SectionLink id="about" aria-label="Scroll to pull back from the planet" className="pointer-events-auto">
          <span className="line" aria-hidden />
          Scroll to pull back
        </SectionLink>
      </div>
      <div>
        <dt>Ground track</dt>
        <dd>
          <b ref={track}>--.--°N  ---.--°E</b>
        </dd>
      </div>
      {since ? (
        <div className="max-xl:hidden">
          <dt>Shipping since {new Date(since).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" })}</dt>
          <dd>
            <b ref={met}>T+</b>
          </dd>
        </div>
      ) : null}
    </dl>
  );
}

/**
 * The opening shot. The stage behind it does the heavy lifting: the night side of the Earth,
 * the sun breaking over the horizon, and the name rising from behind the planet. This lays the
 * words around that picture: the statement in the sky above the name, the rest on the ground below.
 */
export default function Hero({ profile, since }: { profile: Profile; since: number | null }) {
  const root = useRef<HTMLElement>(null);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    let unlisten = () => {};
    const ctx = gsap.context(() => {
      const split = SplitText.create(".hero-headline", { type: "lines", mask: "lines" });
      gsap.set(split.lines, { yPercent: 108 });
      gsap.set(".hero-fade", { opacity: 0, y: 22 });

      // the sunrise leads; the words follow it in
      const play = () => {
        gsap
          .timeline({ delay: 1.1 })
          .to(".hero-status", { opacity: 1, y: 0, duration: 1.2, ease: "expo.out" }, 0)
          .to(split.lines, { yPercent: 0, duration: 1.5, stagger: 0.13, ease: "expo.out" }, 0.15)
          .to(".hero-fade:not(.hero-status)", { opacity: 1, y: 0, duration: 1.3, stagger: 0.12, ease: "expo.out" }, 1.0);
      };
      if (scrollState.introDone) play();
      else {
        window.addEventListener(LOADER_DONE_EVENT, play, { once: true });
        unlisten = () => window.removeEventListener(LOADER_DONE_EVENT, play);
      }

      // as you pull back from the planet the words lift away
      const out = (target: string, end: string) =>
        gsap.to(target, { yPercent: -28, autoAlpha: 0, ease: "none", immediateRender: false, scrollTrigger: { trigger: el, start: "1% top", end, scrub: true } });
      out(".hero-sky", "34% top");
      out(".hero-ground", "24% top");
      out(".hero-instruments", "20% top");
    }, el);
    return () => {
      unlisten();
      ctx.revert();
    };
  }, [profile.headline]);

  return (
    <section ref={root} id="home" className="hero">
      {/* the sky: one line of status, and what I do */}
      <div className="hero-sky">
        <p className="hero-status hero-fade">
          <Roles roles={[profile.title, ...profile.roles.filter((r) => r && r !== profile.title)]} />
          <span className="rule" aria-hidden />
          <span className="live relative flex h-1.5 w-1.5" aria-hidden>
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-accent opacity-70" />
            <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-accent" />
          </span>
          Live from low Earth orbit
        </p>
        <h1 className="hero-headline">
          <Headline text={profile.headline || profile.title} />
        </h1>
        <p className="hero-fade hero-tagline lg:hidden">{profile.tagline}</p>
      </div>

      {/* the ground: the night side of the planet, below the horizon */}
      <div className="hero-ground">
        <p className="hero-fade hero-tagline max-lg:hidden">{profile.tagline}</p>

        <div className="hero-fade hero-actions">
          <Magnetic>
            <Link href="/contact" className="group relative inline-flex items-center gap-3 overflow-hidden rounded-full bg-bone py-2 pr-2 pl-7 text-[15px] font-semibold text-black">
              <span className="relative z-10">Start a project</span>
              <span className="relative z-10 flex h-10 w-10 items-center justify-center rounded-full bg-black text-bone transition-transform duration-500 group-hover:-rotate-45">→</span>
              <span className="absolute inset-0 translate-y-full bg-accent transition-transform duration-500 ease-out-expo group-hover:translate-y-0" />
            </Link>
          </Magnetic>
          <SectionLink id="projects" className="group inline-flex items-center gap-2 text-[15px] font-medium text-bone">
            <span className="bg-gradient-to-r from-bone to-bone bg-[length:0%_1px] bg-left-bottom bg-no-repeat pb-1 transition-[background-size] duration-500 group-hover:bg-[length:100%_1px]">View selected work</span>
            <span className="transition-transform duration-500 group-hover:translate-x-1">→</span>
          </SectionLink>
        </div>

        <div className="hero-fade hero-now max-lg:hidden">
          {profile.nowBuilding && (
            <>
              <p className="label">Now building</p>
              <p className="text">{profile.nowBuilding}</p>
            </>
          )}
          <p className="avail">
            <span className={`h-1.5 w-1.5 rounded-full ${profile.available ? "animate-pulse-dot bg-accent" : "bg-fog"}`} />
            {profile.available ? profile.availabilityText || "Available for new work" : "Currently booked"}
          </p>
        </div>
      </div>

      <div className="hero-instruments">
        <div className="hero-fade">
          <Telemetry since={since} />
        </div>
      </div>
    </section>
  );
}
