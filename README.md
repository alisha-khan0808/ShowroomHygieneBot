# Showroom Hygiene Bot

A WhatsApp bot for showroom hygiene checks across branches, built from `Showroom_Hygiene_Bot_PRD.md`.
The owner manages branches, staff and tasks by chat. Employees pick tasks from a shared branch checklist and
submit live-camera photos with GPS. Photos are checked for live capture, time, location and reuse. An optional
Claude content check (`PHOTO_AI_CHECK=on`) is off by default.
Stored photos are JPEGs of at most 300 KB (detailed photos land at 200–300 KB, 1600 px), with all metadata removed.
Staff get reminders, the owner gets overdue alerts, and a daily report arrives at 20:30 IST.
The bot speaks English, Hindi, Hinglish and Marathi, typed or by voice note.

## Stack

* Next.js 15 (App Router) on Vercel, TypeScript
* Supabase Postgres (schema in `supabase/migrations`) and a private Supabase Storage bucket for photos
* Meta WhatsApp Cloud API
* Claude (`@anthropic-ai/sdk`): structured intent parsing, report insight, optional photo check
* OpenAI speech-to-text for voice notes (swappable in `src/providers/stt.ts`)

## Layout

```
src/app/            routes: WhatsApp webhook, jobs endpoint, capture page, evidence viewer, submissions API
src/bot/            conversation layer: router, rule parser, owner/employee/onboarding flows, confirmations
src/domain/         business logic: onboarding, scheduling, reservations, capture, verification, reminders, reports
src/jobs/           durable job queue, outbound message outbox, minute tick
src/providers/      WhatsApp, Claude, STT, storage adapters (+ mocks used by tests)
src/i18n/           all user-facing text in 4 languages
scripts/            migrate.ts, setup.ts (initial business/branches/tasks + branch QR codes)
tests/              acceptance tests AT01–AT18 on an in-memory Postgres (PGlite)
docs/               RUNBOOK.md (operations), templates.md (WhatsApp templates to register)
```

## Run it on your computer (no accounts needed)

Local mode runs everything on your machine: an embedded database in `.data/`, photos saved to disk, and a
browser page that stands in for WhatsApp. Requires **Node.js 20.9+**.

```
npm install
npm run dev
```

Then open http://localhost:3000/dev/chat. `.env.local` already contains `LOCAL_MODE=1`.

* On first start it creates demo data: owner **+919000000001**, employees **Ravi** (Baner) and **Asha**
  (Wakad), two branches, and a "Demo floor check" task due within the hour. To use your own business
  data, put a `setup.local.json` (same format as `scripts/setup.example.json`) in the project folder before the first start.
* Pick a person on the left and chat. Owner: `status`, `report`, `invite Neha 9800000005 to Baner`, `tasks`.
  Employee: `checklist` → pick a task → **Start** → open the camera link.
* The camera page checks GPS against the branch. Click **Move branches to my location** first, so the
  check passes where you are. Allow camera and location access when the browser asks.
* Reminders, alerts and the 20:30 report run on the scheduler: click **Run scheduler now**.
* Without `ANTHROPIC_API_KEY`, a built-in parser is used. It understands the commands and common everyday
  sentences ("What's left at Baner?", "Give Baner 30 more minutes for floor cleaning", typed "yes" / "cancel");
  send `help` for more. Add your key to `.env.local` to let Claude understand anything else.
* `npm run local:reset` deletes the local data. It is recreated on the next start.

## Setup for real WhatsApp (production)

Requires **Node.js 20.9+** (Next.js 15 and Vercel need it).

1. `npm install`
2. Copy `.env.example` to `.env.local` and fill it in. For Claude, set `ANTHROPIC_API_KEY` in the deployment.
   For local runs you can sign in instead: `ant auth login` (or set `ANTHROPIC_API_KEY`).
3. Create a Supabase project and a **private** storage bucket named `evidence`.
4. `npm run db:migrate` (with `DATABASE_URL` set)
5. Copy `scripts/setup.example.json` to `setup.json`, enter your business, owner number, branches
   (with GPS coordinates) and starting tasks, then run `npm run setup -- setup.json`. It prints each branch's
   join link and saves QR code PNGs.
6. Deploy to Vercel with the same environment variables.
7. In Meta's developer dashboard, set the webhook URL to `{APP_URL}/api/whatsapp/webhook`, use
   `WHATSAPP_VERIFY_TOKEN`, and subscribe to `messages`.
8. Schedule a call every minute to `POST {APP_URL}/api/internal/jobs` with `Authorization: Bearer $CRON_SECRET`
   (see `supabase/migrations/0003_cron.sql.example`).
9. Register the message templates in `docs/templates.md`.

## Using it

Owner (examples; free-form text and voice also work):

* `invite Ravi 9800000001 to Baner` — sends a one-time join link for that number only
* `add task Glass cleaning at Baner due 10:00, 14:00 daily area glass doors criteria no smudges`
* `extend Floor cleaning at Wakad by 30` · `reopen Floor cleaning at Baner` · `pause task Floor cleaning`
* `status` · `report` · `photo Floor cleaning at Baner` · `rotate qr Baner` · `disable branch Wakad`

Every change shows a summary with **Confirm / Edit / Cancel** before it runs.

Employees: `checklist` (or `kaam`, `काम`, `यादी`) → pick a task → **Start** → camera page → photo is checked →
done, or a retake with the reason.

## Development

```
npm run typecheck
npm test            # 65 tests, about 1 minute
npm run dev
```

Tests use mocks for WhatsApp, Claude, STT and storage. No network or API keys are needed.
`AI_PROVIDER=mock`, `WHATSAPP_PROVIDER=mock` and `STORAGE_PROVIDER=memory` give the same offline behaviour in dev.

## Claude usage

* Intent parsing (`src/providers/ai.ts`): a deterministic rule parser handles common commands first.
  Claude handles free-form text and is called with a strict Zod output schema. If Claude is unavailable,
  the rule parser result is used.
* Photo check (off by default; set `PHOTO_AI_CHECK=on` to enable): Claude returns area / quality / cleanliness
  against the task's criteria. When off, a photo is accepted once the live capture, time, location and reuse
  checks pass; a reused photo still goes to the owner for review. Reuse and location checks always run first,
  so no tokens are spent on photos that already fail.
* Models are configurable per use (`ANTHROPIC_*_MODEL`, default `claude-opus-5-5`). Server-side fallback to
  another model on overload is on by default (`ANTHROPIC_SERVER_FALLBACKS=true`).
