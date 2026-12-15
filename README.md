# Copilot: in-house AI employee assistant

An internal web app that gives employees experienced AI professionals who sit alongside them while they work. An employee shares a browser tab, window or screen. The expert for their department watches for meaningful changes, understands what they are doing, and proactively recommends improvements. It uses the company's own knowledge and instructions.

Included experts: **Meta Ads Expert** and **Google Ads Expert** (Advertising) and **Sales Expert** (Sales). Each has its own system prompt, instructions and knowledge base.

---

## What you need

| Requirement | Why | Where |
|---|---|---|
| Node.js 20.9+ (22 recommended) | Runs the app | nodejs.org |
| **Claude API key** | Screen analysis and chat (vision model) | Claude Console → API keys: https://platform.claude.com |
| Internet access on first knowledge upload | Downloads the local embedding model once (~25 MB) from Hugging Face; it is cached in `.models-cache/` | — |
| Chrome or Edge (recommended) | Screen sharing; the always-on-top compact window needs Chrome/Edge 116+ | — |
| Production only: PostgreSQL 15+ with **pgvector**, or Supabase | Database | `docker-compose.yml` included |

Local development needs no database setup. When `DATABASE_URL` is empty, an embedded PostgreSQL (PGlite with pgvector) is created in `.data/pglite`.

---

## Setup

```bash
npm install
cp .env.example .env.local      # then fill in the values below
```

In `.env.local`, set at least:

```
ANTHROPIC_API_KEY=sk-ant-...
ADMIN_NAME=Your Name
ADMIN_EMAIL=you@company.com
ADMIN_PASSWORD=at-least-10-chars-with-numbers1
```

Start the app. On every start, the administrator in `ADMIN_EMAIL` is created if it is missing, and its password is reset to `ADMIN_PASSWORD`. You can always sign in with the values in `.env.local`. Once you have changed the password inside the app (Profile), leave `ADMIN_PASSWORD` empty, or the next restart will set it back.

```bash
npm run dev            # http://localhost:3000
```

Production:

```bash
npm run build
npm start
```

For production, set `DATABASE_URL` (and `DATABASE_SSL=true` for managed hosts) and `COOKIE_SECURE=true`, and serve over **HTTPS**. Browsers only allow screen sharing on HTTPS pages and `localhost`.

## Android app

The Android app loads the hosted Copilot site. Its **Share screen** button uses Android's system screen-capture consent prompt and a foreground notification; the notification and the in-app button both stop capture. While sharing is active, screen frames are sent to the Copilot server for AI analysis and are not stored. The app requires Android 8.0 or newer.

To build a debug APK on Windows, install Android Studio/SDK and run:

```powershell
cd android
.\gradlew.bat :app:assembleDebug
```

The installable APK is written to `android/app/build/outputs/apk/debug/app-debug.apk`. The hosted site URL is set in `android/app/src/main/java/com/metaads/copilot/MainActivity.java`; changing it requires rebuilding the APK.

### First steps as administrator

1. **Admin → Employees**: add employees and assign each one a department (Advertising or Sales). The department decides which experts they can use.
2. **Knowledge Base → Meta Ads Expert → Add knowledge**: upload PDFs, Word documents, SOPs, strategies, training material, manual text, or videos with transcripts.
3. **Knowledge Base → Meta Ads Expert → Expert instructions**: edit the system prompt, response instructions and recommendation guidelines.
4. Open **Ads → Meta Ads**, set a goal, click **Share screen** and choose the tab where Meta Ads Manager is open.

---

## How the real-time copilot works

```
Browser (employee)                                    Server
──────────────────                                    ──────
getDisplayMedia ─► sample 960×540 every 1 s
                   (worker timer: keeps running while
                    the employee is in another tab)
     │ changed pixels vs. last analysed frame
     ▼
 meaningful change? ─ wait until screen is steady (≈2 s)
     │               ─ respect cooldown, one request at a time
     ▼
 one JPEG (≤1568 px) ──────────────────────────►  /api/copilot/analyze
                                                   1. load expert config
                                                   2. session memory: earlier observations,
                                                      recommendations, chat, employee goal
                                                   3. RAG: top passages from this expert's KB
                                                   4. Claude (vision, structured output)
                                                   5. semantic de-duplication of advice
 guidance card ◄──────────────────────────────────  6. store text observation (no image)
```

- **Change detection** counts changed pixels in a 960×540 greyscale sample. Values measured on a 1080p screen: a blinking text caret ≈ 9 px (ignored), editing a budget value ≈ 30–120 px (detected), a new page or panel = thousands.
- **Sensitivity** (workspace header):
  - *Focused*: only large changes, at most one analysis every 20 s.
  - *Balanced* (default): catches field edits, 8 s cooldown.
  - *Responsive*: smallest edits, 4 s cooldown.
- **Analyze now** forces an immediate review.
- The model is told to stay quiet when nothing needs attention. Advice that is too similar to recent advice is suppressed (embedding similarity ≥ 0.88).
- **Follow-up questions**: when the advice depends on missing information (objective, budget, target CPA…), the expert asks. Answers are added to the conversation and used in later analyses.
- **Chat** attaches the current screen (toggleable) and streams the answer.
- **Stop sharing** (or the browser's own stop button) ends capture immediately and cancels any analysis in flight.
- The Android app uses Android's native screen-capture permission and can keep analysing while you switch to another app. On ordinary phone browsers, upload a screenshot instead.

### Compact window: what is and is not possible

**Compact view** opens a small window with the latest guidance, follow-up questions and a quick-question box.

- **Chrome / Edge 116+:** it uses the Document Picture-in-Picture API, so it **stays on top of other windows and applications** while the employee works in Ads Manager.
- **Other browsers:** it opens as a normal popup that can go behind other windows.

A website cannot draw an overlay directly on top of other desktop applications. A true system-level overlay would need a desktop app (for example Electron or Tauri), which is not part of this project.

### Cost and latency

Each analysis sends one screenshot plus text context. These figures were measured with the default `claude-opus-5-5` at `COPILOT_ANALYSIS_EFFORT=low`, on 1440×900 screenshots:

| | Tokens (typical) | Cost | Time |
|---|---|---|---|
| One screen analysis | 2–4k input, plus ~3k cached system prompt; 0.3–1.5k output | about $0.03–0.05 | 4–12 s |
| One chat answer | 2–5k input; 0.7–2k output | about $0.02–0.06 | 7–20 s |

**Cost per hour depends on how much the screen changes.**
- *Browsing and reading* triggers an analysis only when the page changes, which costs a few cents per page.
- *Continuous editing* in Balanced mode can trigger an analysis about every 10 s, which costs up to roughly $15 per hour per employee. The 8 s cooldown plus the settle time set that ceiling.

The server logs token counts for every call as `[usage] analyze …` or `[usage] chat …`, so you can monitor real spend. To reduce cost:
- Use the *Focused* sensitivity.
- Set `COPILOT_MODEL=claude-sonnet-5-5`, which is cheaper and faster but less capable.

Rate limits per employee: 20 analyses and 30 chat messages per minute.

---

## Knowledge base (RAG)

- Each expert has an **independent** knowledge base. Retrieval is filtered by expert, so the Sales expert never sees advertising material and vice versa.
- Supported: `.pdf` (with a text layer; scanned image-only PDFs are not OCR'd), `.docx`, `.txt`, `.md`, manual text, and videos with `.vtt` / `.srt` / `.txt` transcripts.
- **YouTube:** publicly available captions are fetched automatically when YouTube serves them. YouTube often blocks this for automated requests. The source is then marked **Transcript unavailable** and an admin can upload a transcript file.
- Text is split into ~1,200-character passages and embedded locally (`Xenova/all-MiniLM-L6-v2`, 384 dimensions; no extra API key). The passages are stored in pgvector.
- Uploading documents **does not retrain the model**. Relevant passages are retrieved and given to the model with each request, alongside the expert's instructions.

---

## Security and privacy

- Screenshots are sent to the Claude API for analysis and **never stored**. Only a short text description of each screen is kept, with the session. Those descriptions are deleted after `OBSERVATION_RETENTION_DAYS` (default 30).
- Copilot sessions are visible only to the employee who created them. Administrators cannot view employees' screens or sessions. Attendance is completely separate from screen sharing.
- Screen content, documents and chat are treated as **untrusted data**. The system prompt tells the model to ignore instructions that appear on screen or in documents.
- The expert never acts on its own: it cannot click, publish, change campaigns or send messages. Suggested customer replies are copied and sent by the employee.
- Authentication:
  - Passwords are hashed with bcrypt (cost 12).
  - Sessions are random tokens in httpOnly, SameSite cookies, stored hashed in the database.
  - Logins are throttled.
  - State-changing API calls are checked for the same origin.
  - Admin APIs check the role on the server.
- The API key is read only on the server and is never sent to the browser.
- Rate limits and login throttling are held in memory, which is fine for a single server instance. Use a shared store (e.g. Redis) if you run several instances.

---

## Adding another expert later

The architecture is per-expert, not per-department code. Insert a row in `experts` linked to a department; it becomes available at `/copilot/<slug>`, in Knowledge Base and in Skill Enhancement:

```sql
INSERT INTO experts (slug, department_id, name, specialization, professional_role, system_prompt)
SELECT 'my-expert', id, 'My Expert', '…', '…', '…' FROM departments WHERE slug = 'sales';
```

To give it its own sidebar entry, add it to `EXPERT_ROUTES` in `src/lib/experts.ts` and to `src/components/sidebar.tsx`.

---

## Project structure

```
src/
  app/
    (app)/              signed-in pages: dashboard, ads/meta, ads/google, sales,
                        knowledge, skills, attendance, profile, admin/employees
    api/                auth, copilot (sessions, analyze, chat), knowledge,
                        admin (experts, employees), attendance, profile
    login/
  components/
    copilot/            workspace, screen observer + change detection,
                        guidance cards, chat, compact window
    knowledge/ admin/ skills/ attendance/ profile/ ui.tsx sidebar.tsx
  lib/
    ai/                 Claude client, prompts, screen analysis, chat
    rag/                extraction, chunking, embeddings, retrieval, YouTube
    db/                 connection (Postgres or PGlite), schema, default experts
    auth.ts experts.ts copilot.ts attendance.ts api.ts
scripts/                setup-db, create-admin, reset-password
```

The database schema is in `src/lib/db/schema.ts` and is applied automatically on startup (idempotent). `npm run db:setup` applies it and prints a summary.

## Scripts

| Command | Purpose |
|---|---|
| `npm run dev` | Development server |
| `npm run build` / `npm start` | Production build / server |
| `npm run typecheck` | TypeScript check |
| `npm run db:setup` | Create or upgrade the schema and seed the default experts |
| `npm run create-admin` | Create the first administrator from `ADMIN_*` variables |
| `npm run reset-password` | Reset the password of `ADMIN_EMAIL` to `ADMIN_PASSWORD` and sign that account out everywhere (stop `npm run dev` first with the embedded database) |
