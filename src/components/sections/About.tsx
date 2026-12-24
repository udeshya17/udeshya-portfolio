"use client";

import gsap from "gsap";
import Link from "next/link";
import { useEffect, useRef } from "react";
import type { Education, Experience, Profile, Stat } from "@/lib/content/types";
import { Clock } from "../nav/Navbar";
import { SocialLinks } from "../ui/SocialIcon";
import { Counter, FadeIn, Kicker } from "../ui/primitives";

/** Each word lights up as you scroll, the way the ground does when the sun reaches it. */
function Manifesto({ text }: { text: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ctx = gsap.context(() => {
      gsap.fromTo(
        el.querySelectorAll(".mw"),
        { opacity: 0.14 },
        { opacity: 1, stagger: 0.08, ease: "none", scrollTrigger: { trigger: el, start: "top 82%", end: "bottom 48%", scrub: 0.6 } },
      );
    }, el);
    return () => ctx.revert();
  }, [text]);
  const emphasis = /^(universe|universes|worlds|obsession|love|three|AI|India's|first)/i;
  return (
    <p ref={ref} className="origin-manifesto">
      {text.split(" ").map((w, i) => (
        <span key={i} className={`mw ${emphasis.test(w) ? "text-accent" : ""}`}>
          {w}{" "}
        </span>
      ))}
    </p>
  );
}

/**
 * Origin. Behind this section the camera pulls back from the horizon until the whole planet
 * fits in frame, home facing you and lit only by its own cities (the stage reads `data-pose`).
 * So the words keep to one side and leave the planet alone: who I am, set beside where I'm from.
 */
export default function About({
  profile,
  stats,
  education,
  current,
}: {
  profile: Profile;
  stats: Stat[];
  education: Education[];
  current?: Experience;
}) {
  const edu = education[0];
  return (
    <section id="about" data-pose="origin" className="origin">
      <div className="origin-col">
        <Kicker className="mb-9">Origin · {profile.location}</Kicker>
        <Manifesto text={profile.manifesto} />

        <FadeIn className="mt-16 md:mt-24">
          <p className="origin-summary">{profile.summary}</p>
        </FadeIn>

        {/* the numbers, as plain as an instrument reading */}
        <FadeIn className="mt-12 md:mt-16">
          <dl className="origin-stats">
            {stats.map((s, i) => (
              <div key={i}>
                <dd>
                  <Counter value={s.value} suffix={s.suffix} />
                </dd>
                <dt>{s.label}</dt>
              </div>
            ))}
          </dl>
        </FadeIn>

        {/* the dossier: who is making this journey with you */}
        <FadeIn className="mt-12 md:mt-16">
          <dl className="origin-dossier">
            <div>
              <dt>Engineer</dt>
              <dd>
                {profile.name}
                <span>{profile.title}</span>
              </dd>
            </div>
            {current && (
              <div>
                <dt>Posted at</dt>
                <dd>
                  {current.company}
                  <span>
                    {current.role}, since {current.start}
                  </span>
                </dd>
              </div>
            )}
            {profile.nowBuilding && (
              <div>
                <dt>Now building</dt>
                <dd>{profile.nowBuilding}</dd>
              </div>
            )}
            {edu && (
              <div>
                <dt>Trained at</dt>
                <dd>
                  {edu.school}
                  <span>
                    {edu.degree}, {edu.field} · {edu.start} to {edu.end} · {edu.score}
                  </span>
                </dd>
              </div>
            )}
            <div>
              <dt>Home base</dt>
              <dd>
                {profile.location}
                <span className="tabular-nums">
                  <Clock timezone={profile.timezone} />
                </span>
              </dd>
            </div>
            <div>
              <dt>Status</dt>
              <dd className="flex flex-wrap items-center gap-x-5 gap-y-3">
                <div className="flex items-center gap-2.5">
                  <i className={`block h-2 w-2 rounded-full ${profile.available ? "animate-pulse-dot bg-accent" : "bg-fog"}`} />
                  {profile.available ? profile.availabilityText || "Available for new work" : "Currently booked"}
                </div>
                <Link href="/contact" className="group inline-flex items-center gap-2 text-[15px] font-medium text-bone">
                  <span className="bg-gradient-to-r from-accent to-accent bg-[length:100%_1px] bg-left-bottom bg-no-repeat pb-0.5">Say hello</span>
                  <span className="text-accent transition-transform duration-500 group-hover:translate-x-1">→</span>
                </Link>
              </dd>
            </div>
            <div>
              <dt>Channels</dt>
              <dd>
                <SocialLinks socials={profile.socials} size="sm" />
              </dd>
            </div>
          </dl>
        </FadeIn>
      </div>
    </section>
  );
}
