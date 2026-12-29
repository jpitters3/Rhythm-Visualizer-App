# Panafide — App Overview

> Generated 2026-12-26 from a code and docs audit of this repository.

---

## What Panafide Is

**Panafide** is a mobile-first web app for **handpan players** (and steel-tongue-drum players) — a niche but passionate musician community. It combines a rhythm/note-grid visualizer, ear training, guided courses, and microphone-driven transcription into a single practice companion, all built around a proprietary teaching approach: **the Panafide Method** ("Find Your Flow").

In short: a handpan player holds their phone, plays their instrument, and the app listens, transcribes what they played onto a visual note/rhythm grid, and turns practice into structured, game-like learning.

Tagline positioning (from marketing docs): *"You just felt it in person — here's the tool that keeps the momentum going at home."*

---

## Purpose

1. **Make handpan practice structured.** The handpan is a young instrument with no established notation system. Panafide's note grid (dubbed the *T-grid*) is its visual notation: notes as columns, rhythm as rows.
2. **Teach through the Panafide Method.** A guided curriculum (`js/features/method`, `docs/rhythm-and-flow-curriculum.html`) that takes players from first touch to "flow."
3. **Connect teachers and students.** Course marketplace, assignments, student management, and coaching tools let handpan teachers run their studios through the app.
4. **Capture a niche first.** The workshop-to-app funnel: every in-person workshop attendee is a warm lead for a free account, a course purchase, and a community member.

---

## Feature Map

### Core Studio & Composition
- **Note/rhythm grid** (`js/engine/notegrid.js`, `rhythm-core.js`) — the heart of the app: compose phrases, visualize rhythm, subdivisions, measure sections, version history, autosave.
- **Virtual hands** (`js/features/handpan/virtual-hands.js`) — a photo-realistic hand overlay showing which hand plays which note.
- **Handpan library** (`js/features/handpan`) — catalog your own pans (top/bottom note layouts, photos with circular crop, note map), share pans, pin a pan, import handpans.
- **Groove generator** (`js/engine/groove-generator.js`), MIDI import/export, WAV download, audio export (`js/audio/audio-export.js`).
- **Song composer** (`js/features/composer`) — multi-phrase songs, sections, colors.
- **Presentation mode** (`js/features/studio/presentation-mode.js`) — display patterns fullscreen for teaching.

### Listen & Transcribe
- **Live transcription** (`js/features/listen`) — microphone input, pitch detection (`js/audio/pitch-detector.js`), strike detection with a Web Worker (`strike-detector.js` / `strike-worker.js`), clap detection, tempo detection, and quantization (`transcribe-quantize.js`). Turns what you play on a real handpan into notation.
- **Guided calibration** (`js/audio/guided-calibration.html`) — tune the app to your specific pan (scale calibrations, calibration profiles).
- **Follow mode** (`listen-follow.js`, `live-follower.js`) — the app follows along while you play.
- **Listen & teach modes** — `listen-teach.js`, `listen-view.js` for lesson contexts.

### Learning, Courses & Games
- **Method curriculum** (`js/features/method`) — the Panafide Method course flow.
- **Course marketplace** (`js/features/courses`) — full CRUD for creators, free and paid courses, sections/lessons, lesson videos, glossary, lesson completion tracking, course updates/announcements.
- **Practice tools** (`js/features/practice`) — exercises, exercise editor, flash cards, technique flash cards, pattern of the week.
- **Games** (`js/features/games`) — Chord Wheel, Chord Play-Along, Rhythm Ear training (with levels), Create-a-Rhythm game, Simon-style turns, **Pan Hero** (gated).

### Teaching & Coaching
- **Teaching studio** (`js/features/teaching`) — student management, assignments (with video submissions), teacher invitations.
- **Coaching mode** (`js/features/coaching`) — coaching sessions, diagnostics (`coaching-diagnostics.js`), calibration optimization, coach results (gated: Panafide+).
- **Play-along mode** (`js/features/play-along`) — play along with backing patterns (gated).

### Community & Engagement
- **Community feed** (`js/features/community`) — posts, notifications.
- **AI Assistant** (`js/features/ai-assistant`) — Pro-tier gated AI help.
- **Onboarding tour, push notifications, practice reminders** (`js/features/account`).
- **Home dashboard** (`js/features/home`, `js/features/dashboard`), release notes, app-update prompts.

### Accounts & Monetization
- **Auth** (`js/core/auth.js`, `passkeys.js`) — Supabase Auth with passkey support.
- **Billing** (`js/features/billing`) — plans page, Stripe checkout, manage subscription, upgrade/congrats modals.
- **Tiers** (`js/core/gated-feature.js`): `player` (free) → `player_plus` (Panafide+) → `pro` (Panafide Pro).

---

## Framework & Tech Stack

| Layer | Technology | Where |
|---|---|---|
| **Framework** | Svelte 5 (vanilla JS with Svelte mount, not SvelteKit) | `package.json`, `js/**` (`.js` + `.html` Svelte-style modules) |
| **Build tool** | Vite 7 with custom plugins | `vite-plugins/build-version.js`, `html-includes.js` |
| **Backend / DB** | Supabase — Postgres, Auth, Storage, Realtime | `supabase/`, `js/core/supabase-client.js`, `js/types/database.ts` |
| **Edge Functions** | Supabase Deno functions: `stripe-checkout`, `stripe-webhook`, `stripe-subscription`, `ai-assistant`, `sync-tekmatix`, `send-notification-email`, `send-practice-reminders`, `detect-tonefields`, `shared-handpan`, etc. | `supabase/functions/` |
| **Payments** | Stripe (via Supabase Edge Functions) | `js/features/billing/monetization.js` |
| **PWA** | Service worker + manifest (installable, offline shell) | `public/sw.js`, `public/manifest.json` |
| **Audio** | Web Audio API, Web Worker strike detection, `fix-webm-duration` for recordings | `js/audio/` |
| **Testing** | Playwright (95+ spec files, unit tests via `node --test`), visual regression snapshots | `tests/` |
| **Tooling** | ESLint, husky + lint-staged, svelte-check, TypeScript typecheck of JSDoc | `package.json` scripts |
| **Deploy** | Netlify (`dist/`, `.netlify/`), custom domain via `CNAME` | `dist/CNAME`, `netlify.toml` |
| **External LMS** | Tekmatix integration (program enrollments grant Plus/Pro) | `supabase/functions/sync-tekmatix`, `js/features/billing/monetization.js` |

The architecture is modular vanilla-JS ES modules organized by layer (`core` / `engine` / `features` / `audio` / `ui` / `data` / `types`) with a lightweight event bus (`js/core/bus.js`) and reactive stores (`js/core/stores.js`) in place of a full framework runtime.

---

## Monetization

Already-built infrastructure (per `plan/product_analysis_v2.md`, monetization is ~9/10 complete):

### 1. Freemium Subscription — Panafide+ (live, Stripe-wired)
| Feature | Free (`player`) | Plus (`player_plus`) | Pro (`pro`) |
|---|---|---|---|
| AI Assistant | — | — | ✅ |
| Custom handpan scales | 1 | ✅ | ✅ |
| Saved phrases (cloud patterns) | 5 | ✅ | ✅ |
| Compositions | 1 | ✅ | ✅ |
| Version history | 3 entries | ✅ | ✅ |
| MIDI export | — | ✅ | ✅ |
| WAV download | — | ✅ | ✅ |
| Coaching mode, Pan Hero, Play-Along | — | ✅ | ✅ |
| Video mode & saved video sessions | — | — | ✅ |
| Courses (free) | ✅ | ✅ | ✅ |
| Courses (paid) | individual purchase* | ✅ included | ✅ included |

*Per-course Stripe checkout exists in the marketplace UI but currently shows "coming soon" — the plumbing is the biggest open monetization gap.

Mechanics: context-aware upgrade modal (names the locked feature), Stripe Checkout via the `stripe-checkout` edge function, webhook-driven tier updates, self-serve management via `stripe-subscription`, admin bypass.

### 2. Panafide Pro (tier defined, not yet sold publicly)
Pro is currently granted through **private programs** (private students get Pro via Tekmatix enrollment; group students get Plus). The upgrade modal shows "Panafide Pro: Coming Soon" for direct purchases. Launching Pro as a public tier is the natural next revenue line.

### 3. Course Marketplace
Teachers/creators publish courses. Free courses unlock instantly; paid courses are bundled with Plus/Pro or sold individually (checkout to be wired). Revenue share on marketplace sales is a natural extension.

### 4. Teacher/Studio Revenue (B2B-ish)
- Teachers run their studios through student management, assignments, and video submissions.
- **Tekmatix integration**: external program enrollments auto-grant Plus/Pro (`subscription_source: 'tekmatix'`) — the app acts as the value-add companion for paid coaching programs.
- Paid teacher tools (e.g., video mode is free for teacher-role accounts as a hook).

### 5. Workshop-to-App Funnel
The recommended acquisition engine: in-person handpan workshops → free accounts + course access for attendees → subscription and community conversion at near-zero acquisition cost.

### 6. Additional levers (not yet built)
- AI Assistant rate-limited freemium (daily cap instead of hard gate)
- Marketplace revenue share for handpan teachers
- Affiliate/handpan-maker partnerships (handpan sharing, detect-tonefields feature)
- Pattern/song pack one-off purchases
- Gift subscriptions

---

## Key Documents

- `plan/product_analysis_v2.md` — current-state audit (March 2026)
- `plan/product_analysis.md.resolved`, `plan/v1-launch.md` — earlier assessments
- `plan/client-plus-access.md` — Plus access via programs
- `plan/online-jam-sessions.md`, `plan/coaching_mode_feature_plan.md.resolved` — roadmap
- `docs/marketing/` — brochure, teacher guide, workshop flyer, messaging playbook (PDFs)
- `docs/panafide-method.html`, `docs/rhythm-and-flow-curriculum.html` — method & curriculum
- `docs/funnel-roadmap.html` — acquisition funnel
