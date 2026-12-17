# HANIEL UI: Status Window design

Date: 2026-12-17

## Intent
The user renamed their local OpenJarvis assistant to HANIEL and gave it a persona that
combines two angelic skills from *That Time I Got Reincarnated as a Slime* (Tensura):
Haniel, Lord of Glory, and Michael, Lord of Justice. They want a new interface, built from
scratch, that feels like Tensura: a game-style **status window** combined with the
**Great Sage / Ciel style 《Notice》 / 《Answer》 messages** that speak inside it. The stock
OpenJarvis window stays installed but is no longer the one they use.

## Goals
- One full-screen "status window" that is also the chat.
- HANIEL's replies appear as 《Answer》 boxes; system events (thinking, skill use, errors,
  connection) appear as 《Notice》 boxes.
- Live, real numbers in the status panel (no fake decoration).
- Skill toggles that actually change behaviour.
- Survives a slow server start: keeps retrying until the server is ready, never shows a
  stale "no models" state.
- Starts with one command: `haniel-ui`.

## Non-goals
- No data sources, messaging channels, agents manager, logs page, leaderboard, analytics,
  giveaways or onboarding wizard.
- No editing of OpenJarvis's own code; everything lives in `W:\Jarvis\haniel-ui`.
- No cloud models or API-key management in v1.
- No mobile layout beyond not breaking on narrow windows.

## Anti-goals (failure even if it works)
- Copying Tensura's actual art, logos, fonts or screenshots. The look is original,
  *inspired by* the light novel/anime UI.
- Fake stats or fake "skill activated" notices for things that did not happen.
- Popups, banners or anything that sends data off the PC besides HANIEL's own web search.

## Constraints (verified against the running server)
- Server: OpenJarvis API at `http://127.0.0.1:8000`. CORS rejects unknown origins, so the
  app must call it through a dev-server proxy on the same origin (as the stock window does).
- Chat: `POST /v1/chat/completions` (OpenAI format). With `stream: true` and no `tools`
  in the request, the server runs the configured agent (orchestrator, web_search enabled)
  and sends the **final answer as one content chunk**, then a final chunk with `usage`,
  then `data: [DONE]`. There is no token-by-token streaming in agent mode.
- Live events: WebSocket `ws://127.0.0.1:8000/v1/agents/events` broadcasts JSON
  `{type, timestamp, data}` for `inference_start`, `inference_end`, `tool_call_start`,
  `tool_call_end` (and agent tick events). Verified for inference events; tool events are
  in the forwarded set. Events are global (not tagged per chat request).
- Deep research: `POST /api/research` with `{query, model?}`, SSE stream of typed events
  (`search_call`, `search_result`, ... , `done`), the same one the stock window uses.
- Status data: `GET /v1/info` (model, agent, engine), `GET /v1/models`,
  `GET /v1/telemetry/stats` (tokens, throughput tok/s, avg GPU utilisation %, energy),
  `GET /v1/telemetry/energy` (avg power W, energy), `GET /v1/savings` (cost vs cloud
  providers), `GET /health`.
- Local model is `qwen3.5:9b`; the model list also contains ~26 NVIDIA NIM cloud entries
  (owned_by `nim`) that do not work without a key. Treat `owned_by == "openjarvis"` (or
  the model in `/v1/info`) as HANIEL's core.
- Machine: Windows 11, Node 26, uv; RTX 5050 8 GB.

## Approaches considered
1. **New standalone app in `W:\Jarvis\haniel-ui` (chosen).** Built from scratch, talks to
   the same server via a proxy, ignored by Git so `git pull` never conflicts.
2. Reskin the stock window. Faster start, but keeps all its screens and every upstream
   update can break the theme. Rejected.
3. Single static HTML page. Blocked by the server's CORS policy without changing
   OpenJarvis code. Rejected.

## Decisions (how)
- Vite + React + TypeScript (same toolchain the stock window already runs on this PC).
  Plain CSS with custom properties; no UI kit. Vitest for unit tests of the logic layer.
- Vite dev server on port **5199**, proxying `/v1`, `/api`, `/health` (HTTP) and
  `/v1/agents/events` (WebSocket) to `127.0.0.1:8000`.
- Launcher `haniel-ui.cmd` in `%USERPROFILE%\.local\bin` (already on PATH): if `/health`
  fails, start the server with `uv run --extra desktop haniel start` in `W:\Jarvis`; start
  the Vite server; open the browser.
- Conversation history kept in the browser's `localStorage` (one running log; a "Clear
  log" action). No server-side history in v1.

## The screen
```
┌─ HANIEL ─────────────────────────── 《 Status 》 ─┐
│ Name: HANIEL        Race: Manas (Local AI)        │
│ Core: qwen3.5:9b    Rank: Special S   ● Online    │
├─ Ultimate Skills ───────┬─ Dialogue ──────────────┤
│ ◆ Haniel, Lord of Glory │ 《Notice》               │
│   Balance · Protection  │ Skill [Web Search]      │
│ ◆ Michael, Lord of      │ activated…              │
│   Justice · Command     │ 《Answer》               │
│ Unique Skills           │ …                       │
│ ◇ Web Search   [ON]     │                         │
│ ◇ Deep Research [OFF]   │                         │
├─ Vital Stats ───────────┤ ┌─────────────────────┐ │
│ GPU load / Power / tok/s│ │ Speak, Master…    ➤ │ │
│ Saved vs cloud          │ └─────────────────────┘ │
└─────────────────────────┴─────────────────────────┘
```

### Header (identity)
Name HANIEL, Race "Manas (Local AI)", Core = model from `/v1/info`, Rank "Special S"
(flavour), connection light: Online (health ok), Awakening… (server not ready, retrying),
Offline (after repeated failures, still retrying).

### Left panel
- **Ultimate Skills** (flavour, from the persona): Haniel, Lord of Glory (balance,
  protection, perception, recovery) and Michael, Lord of Justice (justice, decisiveness,
  command, guardian). Each expands to show its traits. Not toggles.
- **Unique Skills** (real):
  - Web Search: shown ON/OFF from server config is not readable via API, so v1 shows it as
    "Equipped" (always available to the orchestrator agent), not a toggle.
  - Deep Research: a real toggle. When ON, messages go to `/api/research` instead of chat.
  - Voice: shown as "Sealed" (not available in v1).
- **Vital Stats** (polled every 5 s while visible): GPU utilisation bar, average power (W),
  throughput (tok/s), total tokens, "Saved vs cloud" (largest provider cost from
  `/v1/savings`, labelled with that provider). Values show "—" until data exists.

### Dialogue (right panel)
- User messages: a simple right-aligned line, no box.
- 《Answer》 boxes: HANIEL's reply, rendered as Markdown (links, lists, bold, code).
- 《Notice》 boxes, generated only from real events:
  - "Analysing…" when the request is sent (replaced/closed when the answer arrives).
  - From the event feed while a request is in flight: `tool_call_start` →
    "Skill [<tool name>] activated…"; `tool_call_end` → "Skill [<tool>] complete."
  - Deep research events: search queries and hit counts as notices.
  - Errors: "Request failed: <reason>" as a red-tinted notice.
  - Connection: "Connection to HANIEL established." on first successful health check.
- The first reply after start can take a while (model loading); the Analysing notice
  shows elapsed seconds.

### Input
Bottom of the dialogue panel. Placeholder "Speak, Master…". Enter sends, Shift+Enter new
line. Disabled with a notice while the server is not ready or a request is in flight.

## Look
Dark navy-black background, thin glowing cyan frame lines, small corner brackets on boxes,
《 》 bracket headings, a subtle scan-line/grid texture, monospace for stats, a clean sans for
text. Boxes fade/slide in. Original design; no Tensura assets.

## Resilience
- On load and every 3 s until healthy: `GET /health`. While unhealthy, header says
  Awakening… and the input is disabled. Once healthy, load `/v1/info` and models.
- WebSocket reconnects with backoff.
- A failed chat request shows an error notice and re-enables input.

## Calls made after review (designer's calls, user may override)
- **Conversation sent with each message:** the last 10 user/《Answer》 exchanges (20
  messages) plus the new message. 《Notice》 lines are display-only and never sent. Deep
  Research reports are saved in the log as 《Answer》 boxes (labelled "Research Report") and
  count as conversation. The full log stays in localStorage for display; only the window is
  sent, so speed stays steady on the 9B model.
- **Persona:** lives on the server (`~/.openjarvis/SOUL.md` + `[agent].default_system_prompt`
  in `config.toml`). The UI sends **no** system message, so the server's HANIEL persona
  applies. Deep Research (`/api/research`) runs its own research agent and may answer in a
  neutral voice; that is accepted for v1 and the box is labelled "Research Report".
- **Skill notices:** the event feed is server-wide. The UI only turns `tool_call_*` events
  into notices while its own request is in flight. If another client (stock window, CLI)
  runs a tool at the same moment, a notice could appear that is not from HANIEL's request;
  this rare overlap is accepted for v1. Notices never claim a tool ran when no event came.
- **GPU figure:** `/v1/telemetry/stats` gives average GPU utilisation during model runs
  since the server started, not a live reading. Label it "GPU load (avg)".

## Left to the builder
Exact colours, fonts available offline, animation timings, component structure, test
layout, Markdown renderer choice (a small, maintained one).
