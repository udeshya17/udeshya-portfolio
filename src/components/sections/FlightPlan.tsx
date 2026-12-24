"use client";

import { scrollToId, setAim as aim } from "../scroll/scrollState";
import { FadeIn, Kicker, Reveal } from "../ui/primitives";
import { ORIGIN, REALMS } from "../world/realms";

const fmt = (lat: number, lon: number) => `${Math.abs(lat).toFixed(1)}°${lat < 0 ? "S" : "N"} ${Math.abs(lon).toFixed(1)}°${lon < 0 ? "W" : "E"}`;

/**
 * The flight plan. Behind this section the planet turns to daylight and the route is drawn on
 * it, leg by leg (the stage reads `data-pose`). Each stop here is a way in: point at one and
 * the globe turns to show you where it is; press it and you go.
 */
export default function FlightPlan() {
  return (
    <section id="route" data-pose="route" className="route">
      <div className="route-col">
        <Kicker className="mb-8">Flight plan</Kicker>
        <Reveal as="h2" type="words" className="h-section h-col">
          {REALMS.length} worlds, <span className="text-accent">one way down.</span>
        </Reveal>
        <Reveal as="p" className="mt-6 max-w-md text-[17px] leading-relaxed text-fog">
          From here the only way is down. You&apos;ll fall out of orbit into the Pacific, surface in a forest, climb above the clouds and end the night under the northern lights. Each place holds a part of my work.
        </Reveal>

        <FadeIn className="mt-12">
          <ol className="route-list" onPointerLeave={() => aim(null)}>
            {REALMS.map((r, i) => {
              const at = i ? r.place : ORIGIN;
              return (
                <li key={r.id} style={{ ["--tint" as string]: r.ui[0] }}>
                  <button
                    type="button"
                    data-cursor={i ? "Go" : "Top"}
                    onClick={() => scrollToId(r.id)}
                    onPointerEnter={() => aim(i)}
                    onFocus={() => aim(i)}
                    onBlur={() => aim(null)}
                  >
                    <span className="n">0{i + 1}</span>
                    <span className="dot" style={{ background: `radial-gradient(circle at 35% 30%, ${r.swatch[0]}, ${r.swatch[1]} 55%, ${r.swatch[2]})` }} />
                    <span className="what">
                      <b>{r.name}</b>
                      <span>{i ? r.nav : "You are here"}</span>
                    </span>
                    <span className="where">
                      {i ? r.place.name : "Low Earth orbit"}
                      <span>{fmt(at.lat, at.lon)}</span>
                    </span>
                    <span className="go" aria-hidden>
                      →
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </FadeIn>
      </div>
    </section>
  );
}
