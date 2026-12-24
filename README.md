# Udeshya Sharma: Multiverse Portfolio

A scroll-driven portfolio built as one continuous journey. A fixed WebGL stage sits behind the page (hand-written fragment shaders, no 3D library) and the scroll is the camera: you start in orbit, then fall through four places on a real Earth (NASA Blue Marble and Black Marble maps), with a flight between each.

| # | World | Where | What's there |
|---|-------|-------|--------------|
| 01 | First Light | Low Earth orbit | Hero, Origin, Flight plan |
| 02 | The Deep | Pacific Ocean | Domains (dive log), Skills |
| 03 | Old Forest | Black Forest, Germany | Experience, Process |
| 04 | Skyfall | Cappadocia, Türkiye | Projects, Services |
| 05 | Northern Lights | Tromsø, Norway | Stats, Testimonials, Contact |

The opening, in three shots (`src/components/world/Stage.tsx` frames the planet, `src/app/opening.css` lays the words around it):

- **Orbit.** The night side of the Earth from low orbit, city lights below. After the loader the sun breaks over the horizon and the first name rises from *behind* the planet, lit from where the sun is. Live telemetry along the bottom: altitude, velocity, ground track, and a mission clock counting from the earliest role in `experience`.
- **Origin.** Scrolling pulls the camera back and rolls it until the whole planet fits, home facing you (`ORIGIN` in `src/components/world/realms.ts`), with the orbit drawn around it. The manifesto, stats and dossier keep to the left.
- **Flight plan.** Day breaks, a graticule comes up, and the route to every world is drawn on the globe as great-circle arcs. Hover a stop and the globe turns to face it; click and you go.

Then the first descent: **Domains** is a dive log. A dive computer rides down with you (depth, zone, pressure, water temperature, sunlight) and each domain is logged at the depth where it passes the middle of the screen, each with its own generated radiolarian.

Other features:
- Animated loading screen.
- Navbar with a world menu and page links; it hides on scroll down. Phones get a bottom dock.
- Full-screen menu with social icons and a live clock.
- The UI accent colour shifts with each world.
- Magnetic buttons, a custom cursor, and smooth scrolling (Lenis + GSAP ScrollTrigger).

## Pages

| Route | What it is |
|---|---|
| `/` | The five-world journey |
| `/projects` | Filterable archive; hover a frame to scroll the live site |
| `/projects/[slug]` | Case study with a pinned browser frame where the real website scrolls as you scroll |
| `/contact` | Contact form (saved to the admin inbox, optional email via Resend), socials, FAQ |
| `/admin` | Content management (below) |

**Live website previews:** any project with a live URL gets a full-page screenshot, captured once via the Microlink API, compressed with sharp, and stored. You can also upload your own, or refresh one from admin.

## Stack

Next.js 16 (App Router, Cache Components) · React 19 · TypeScript · Tailwind CSS v4 · WebGL (hand-written GLSL fragment shaders, no 3D library) · GSAP (ScrollTrigger, SplitText) · Lenis · Motion · MongoDB (optional)

## Run locally

```bash
npm install
cp .env.example .env.local   # then set ADMIN_PASSWORD and SESSION_SECRET
npm run dev                  # http://localhost:3000
```

## Admin panel (`/admin`)

Log in with `ADMIN_PASSWORD`. From there you can edit:

- **Inbox:** messages from the contact form
- Profile, hero roles, tagline, "now building" note, availability, social links (icons auto-detected for 30+ platforms)
- Projects as full case studies (overview, challenge, solution, features, metrics, gallery, screenshots), services, process, testimonials, FAQ, contact-page settings
- Highlight counters, domains, skills, experience, projects (with image upload), education
- LeetCode / GitHub usernames for the live stats, plus a "refresh now" button
- **Résumé:** drag in a new PDF; every download button serves it immediately
- SEO title, description, and site URL

Saving updates the live site instantly. "Reset to defaults" restores the content seeded from the résumé.

## Storage

| Setting | Where data lives | Use for |
|---|---|---|
| `MONGODB_URI` unset | `./data/` (gitignored) | VPS, Docker, local |
| `MONGODB_URI` set | MongoDB collection `site` | Vercel and other serverless hosts (read-only filesystem) |

The bundled résumé lives at `assets/resume.pdf` and is served until you upload a new one.

## Environment variables

| Variable | Required | Purpose |
|---|---|---|
| `ADMIN_PASSWORD` | yes (for `/admin`) | Admin login |
| `SESSION_SECRET` | recommended | Signs the admin session cookie (`openssl rand -hex 32`) |
| `MONGODB_URI`, `MONGODB_DB` | on serverless | Persistent storage |
| `GITHUB_TOKEN` | optional | Higher GitHub rate limits + official contribution calendar |
| `RESEND_API_KEY`, `CONTACT_NOTIFY_EMAIL` | optional | Email me when someone submits the contact form |
| `MICROLINK_API_KEY` | optional | Higher limits for website-preview capture |
| `NEXT_PUBLIC_SITE_URL` | optional | Canonical URL for social previews |

## Deploy

Free on **Vercel + MongoDB Atlas**. Step-by-step guide: **[DEPLOY.md](./DEPLOY.md)**.

## Where things live

```
src/components/universes.ts       # per-section 3D config: shape, colors, position
src/components/three/shapes.ts    # procedural point-cloud generators
src/components/three/Scene.tsx    # WebGL scene + morphing shader + post-processing
src/components/three/SetPieces.tsx # black hole, planet, glass bubbles, crystal, fireflies
src/components/pages/*            # /projects, /projects/[slug], /contact
src/components/sections/*         # page sections
src/lib/content/defaults.ts       # seed content (from the résumé)
src/app/admin/*                   # admin UI + server actions
```

To add a universe, add an entry to `UNIVERSES`, add a shape to `shapes.ts`, and render a `<section id="…" data-universe>` in the same order.
