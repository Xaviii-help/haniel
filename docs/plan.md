# HANIEL Status Window Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A new full-screen "status window" chat app for the local HANIEL (OpenJarvis) server, with 《Notice》/《Answer》 dialogue boxes and live vital stats.

**Architecture:** A Vite + React + TypeScript single-page app in `W:\Jarvis\haniel-ui`, served by Vite on port 5199 with a proxy to the OpenJarvis API on `127.0.0.1:8000` (HTTP + WebSocket). A small `src/lib` layer (API client, SSE parser, conversation log, event feed) is pure and unit-tested; React hooks own polling and the send flow; components only render.

**Tech Stack:** Vite, React 19, TypeScript, Vitest + @testing-library/react + jsdom, react-markdown + remark-gfm. Plain CSS with custom properties.

**Spec:** `W:\Jarvis\haniel-ui\docs\design.md`

## Global Constraints

- All code lives in `W:\Jarvis\haniel-ui`; never edit files under `W:\Jarvis\src` or `W:\Jarvis\frontend`. (`/haniel-ui/` is already in `W:\Jarvis\.git\info\exclude`.)
- `haniel-ui` is its own Git repository (`git init` in Task 1); all commits happen there.
- Dev server: port **5199**, `strictPort: true`, host `127.0.0.1`. Proxy `/v1`, `/api`, `/health` to `http://127.0.0.1:8000`, with `ws: true` for `/v1/agents/events`.
- The UI sends **no system message**; persona comes from the server.
- History sent per chat request: last **10 exchanges (20 messages)** plus the new message. Notices are never sent.
- localStorage key for the log: `haniel-log-v1`.
- Health poll every **3 s** until healthy; vitals poll every **5 s**; after **5** consecutive health failures status is `offline` (still polling).
- Copy: placeholder `Speak, Master…`; tool start `Skill [<tool>] activated…`; tool end `Skill [<tool>] complete.`; connect `Connection to HANIEL established.`; error `Request failed: <reason>`; research box label `Research Report`; GPU label `GPU load (avg)`.
- No analytics, no external requests from the UI other than to its own origin. No Tensura assets.
- Node ≥ 22 (machine has 26). Use `npm`.

## Review Focus

1. **Server not running when the page opens** → header shows `Awakening…`, input disabled, page recovers by itself once `/health` succeeds (no reload). Test in Task 4.
2. **Very long reply or Markdown with code/links** → renders inside the 《Answer》 box without breaking layout; links open in a new tab. Test in Task 6.
3. **Corrupt or old-format localStorage** → app starts with an empty log instead of crashing. Test in Task 2.
4. **User sends while a request is already in flight** (double Enter) → second send is ignored, only one request goes out. Test in Task 5.
5. **Chat request fails or server dies mid-request** → red error notice, "Analysing" notice closed, input re-enabled. Test in Task 5.

---

### Task 1: Scaffold the app and its own Git repo

**Files:**
- Create: `haniel-ui/package.json`, `haniel-ui/vite.config.ts`, `haniel-ui/tsconfig.json`, `haniel-ui/index.html`, `haniel-ui/src/main.tsx`, `haniel-ui/src/App.tsx`, `haniel-ui/src/test/setup.ts`, `haniel-ui/.gitignore`
- Test: `haniel-ui/src/App.test.tsx`

**Interfaces:**
- Produces: `App` default export (`src/App.tsx`); npm scripts `dev`, `build`, `test` (`vitest run`).

- [ ] **Step 1:** In `W:\Jarvis\haniel-ui`: `git init`, `npm create vite@latest . -- --template react-ts` (keep `docs/`), then `npm i react-markdown remark-gfm` and `npm i -D vitest @testing-library/react @testing-library/jest-dom @testing-library/user-event jsdom`. `.gitignore` includes `node_modules`, `dist`.
- [ ] **Step 2:** `vite.config.ts`: server `{ host: '127.0.0.1', port: 5199, strictPort: true, proxy: { '/v1/agents/events': { target: 'ws://127.0.0.1:8000', ws: true }, '/v1': 'http://127.0.0.1:8000', '/api': 'http://127.0.0.1:8000', '/health': 'http://127.0.0.1:8000' } }`; `test: { environment: 'jsdom', setupFiles: './src/test/setup.ts' }` (setup imports `@testing-library/jest-dom/vitest`). The events entry must come before `/v1`.
- [ ] **Step 3: Write the failing test** `App.test.tsx`: renders `<App />`, `expect(screen.getByText('HANIEL')).toBeInTheDocument()`.
- [ ] **Step 4:** Run `npm test` → FAIL (template App has no "HANIEL").
- [ ] **Step 5:** Replace template `App.tsx` with a placeholder rendering `HANIEL`; delete template assets/CSS.
- [ ] **Step 6:** Run `npm test` → PASS; `npm run build` → succeeds.
- [ ] **Step 7: Commit** `git add -A && git commit -m "scaffold haniel-ui"`.

### Task 2: Conversation log model

**Files:**
- Create: `src/lib/conversation.ts`
- Test: `src/lib/conversation.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type EntryKind = 'user' | 'answer' | 'notice';
  export interface LogEntry { id: string; kind: EntryKind; text: string; ts: number;
    label?: string;            // e.g. 'Research Report' on answers
    tone?: 'info' | 'error';   // notices only
    pending?: boolean; }       // the live "Analysing…" notice
  export interface ChatMessage { role: 'user' | 'assistant'; content: string }
  export const LOG_KEY = 'haniel-log-v1';
  export const MAX_EXCHANGES = 10;
  export function buildHistory(log: LogEntry[], newText: string): ChatMessage[];
  export function loadLog(storage?: Storage): LogEntry[];
  export function saveLog(log: LogEntry[], storage?: Storage): void;
  export function makeEntry(kind: EntryKind, text: string, extra?: Partial<LogEntry>): LogEntry;
  ```

- [ ] **Step 1: Write the failing tests:**
  - `buildHistory skips notices and maps kinds`: log [user 'a', notice 'n', answer 'b'] + 'c' → `[{user,a},{assistant,b},{user,c}]`.
  - `buildHistory keeps only last 10 exchanges`: 15 user/answer pairs + 'new' → length 21, first item is pair #6's user text, last is `{user,'new'}`.
  - `loadLog returns [] for missing, corrupt JSON, or non-array`: storage values `null`, `'{bad'`, `'{"a":1}'` → `[]`.
  - `loadLog drops entries without id/kind/text` and `saveLog/loadLog round-trip` (pending entries are not persisted: saved log with a pending notice loads without it).
- [ ] **Step 2:** `npx vitest run src/lib/conversation.test.ts` → FAIL (module missing).
- [ ] **Step 3:** Implement in `conversation.ts` (`makeEntry` uses `crypto.randomUUID()` and `Date.now()`; storage defaults to `window.localStorage`).
- [ ] **Step 4:** Run the test file → PASS.
- [ ] **Step 5: Commit** `feat: conversation log model`.

### Task 3: API client and SSE parsing

**Files:**
- Create: `src/lib/sse.ts`, `src/lib/api.ts`
- Test: `src/lib/sse.test.ts`, `src/lib/api.test.ts`

**Interfaces:**
- Consumes: `ChatMessage` (Task 2).
- Produces:
  ```ts
  // sse.ts
  export interface SSEMessage { event?: string; data: string }
  export async function* readSSE(body: ReadableStream<Uint8Array>): AsyncGenerator<SSEMessage>;
  // api.ts
  export interface ServerInfo { model: string; agent: string; engine: string }
  export interface Vitals { gpuAvgPct: number | null; powerW: number | null; tokPerSec: number | null;
    totalTokens: number | null; savedUsd: number | null; savedVs: string | null }
  export type ResearchEvent = { type: string; [k: string]: unknown };
  export async function checkHealth(signal?: AbortSignal): Promise<boolean>;
  export async function fetchInfo(): Promise<ServerInfo>;
  export async function fetchVitals(): Promise<Vitals>;
  export async function sendChat(model: string, messages: ChatMessage[], signal?: AbortSignal): Promise<string>;
  export async function* streamResearch(query: string, model: string, signal?: AbortSignal): AsyncGenerator<ResearchEvent>;
  ```

- [ ] **Step 1: Write the failing tests** (mock `globalThis.fetch` with `vi.fn`, bodies built from `new Response(string).body`):
  - `readSSE splits events across chunk boundaries`: two chunks `'data: {"a":1}\n\nda'`, `'ta: [DONE]\n\n'` → yields `{data:'{"a":1}'}` then `{data:'[DONE]'}`; `event:` lines set `event`.
  - `sendChat posts stream:true with no system message and joins content chunks`: body has `stream: true`, `model`, `messages` equal to input (no `role:'system'`); SSE chunks with `choices[0].delta.content` `"Hel"`, `null`, `"lo"`, then `[DONE]` → resolves `"Hello"`.
  - `sendChat throws "Request failed: 500"` on non-OK.
  - `checkHealth` → `true` on 200, `false` on 503 and on fetch rejection.
  - `fetchVitals maps server fields`: stats `{avg_gpu_utilization_pct: 29.88, avg_throughput_tok_per_sec: 11.3, total_tokens: 7525}`, energy `{avg_power_w: 6.14}`, savings `per_provider` `[{label:'GPT-5.6 Sol', total_cost:0.05},{label:'X', total_cost:0.2}]` → `{gpuAvgPct:29.88, tokPerSec:11.3, totalTokens:7525, powerW:6.14, savedUsd:0.2, savedVs:'X'}`; any failing endpoint yields `null` for its fields, not a throw.
  - `streamResearch posts {query, model} to /api/research and stops at type 'done'`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement. All URLs are relative (`/health`, `/v1/info`, `/v1/chat/completions`, `/v1/telemetry/stats`, `/v1/telemetry/energy`, `/v1/savings`, `/api/research`). `sendChat` sends `{model, messages, stream: true}`; skips unparsable chunks. `savedUsd/savedVs` = provider with max `total_cost`.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Commit** `feat: api client and sse parser`.

### Task 4: Server status, vitals and event feed hooks

**Files:**
- Create: `src/lib/events.ts`, `src/hooks/useServerStatus.ts`, `src/hooks/useVitals.ts`
- Test: `src/lib/events.test.ts`, `src/hooks/useServerStatus.test.ts`

**Interfaces:**
- Consumes: `checkHealth`, `fetchInfo`, `fetchVitals`, `Vitals`, `ServerInfo` (Task 3).
- Produces:
  ```ts
  // events.ts
  export interface ServerEvent { type: string; timestamp: number; data: Record<string, unknown> }
  export function noticeForEvent(ev: ServerEvent): string | null;
  export function connectEvents(onEvent: (ev: ServerEvent) => void): () => void; // returns disconnect
  // hooks
  export type Connection = 'awakening' | 'online' | 'offline';
  export function useServerStatus(): { connection: Connection; info: ServerInfo | null; justConnected: boolean };
  export function useVitals(enabled: boolean): Vitals | null;
  ```

- [ ] **Step 1: Write the failing tests:**
  - `noticeForEvent`: `{type:'tool_call_start', data:{tool:'web_search'}}` → `'Skill [web_search] activated…'`; `tool_call_end` → `'Skill [web_search] complete.'`; `inference_start` → `null`; tool event with no `tool` → `null`.
  - `useServerStatus` (fake timers, mocked api): health false ×2 then true → starts `'awakening'`, becomes `'online'` after third poll (≈6 s) **without remount**, `info` loaded once; 5 consecutive failures → `'offline'` and polling continues; recovering from offline → `'online'`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement. `connectEvents` opens `new WebSocket(\`${location.protocol==='https:'?'wss':'ws'}://${location.host}/v1/agents/events\`)`, parses JSON, reconnects with backoff 1 s → 2 s → … capped 15 s, stops after disconnect is called. `useServerStatus` polls every 3 s while not online and every 15 s once online (so it notices the server dying). `useVitals` polls every 5 s while `enabled`.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Commit** `feat: server status, vitals and event feed`.

### Task 5: Dialogue controller (send flow)

**Files:**
- Create: `src/hooks/useDialogue.ts`
- Test: `src/hooks/useDialogue.test.ts`

**Interfaces:**
- Consumes: Task 2 (`LogEntry`, `buildHistory`, `loadLog`, `saveLog`, `makeEntry`), Task 3 (`sendChat`, `streamResearch`), Task 4 (`connectEvents`, `noticeForEvent`).
- Produces:
  ```ts
  export function useDialogue(opts: { model: string | null; deepResearch: boolean }): {
    log: LogEntry[]; busy: boolean; elapsed: number;   // seconds since send while busy
    send(text: string): void; clear(): void; addNotice(text: string, tone?: 'info'|'error'): void };
  ```

- [ ] **Step 1: Write the failing tests** (mock api + events modules):
  - `send adds user entry, pending Analysing notice, then answer`: after resolve, log kinds = `['user','answer']` plus no pending entry left; `sendChat` called once with `buildHistory(previousLog, text)`.
  - `ignores send while busy`: call `send` twice synchronously → `sendChat` called once.
  - `ignores empty/whitespace text and null model`.
  - `failure`: `sendChat` rejects `Error('Request failed: 500')` → last entry is notice tone `'error'` text `'Request failed: 500'`, `busy` false, no pending entry.
  - `tool events become notices only while busy`: emitted `tool_call_start` while in flight → notice `'Skill [web_search] activated…'` appears before the answer; same event after completion → no new entry.
  - `deepResearch true` → uses `streamResearch`; `search_call` events with `arguments.query` → notice `Searching: <query>`; final event `type:'done'` with `content`/`report` text → answer entry `label:'Research Report'`.
  - `log persists via saveLog and reloads on mount`; `clear()` empties it.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement. Subscribe to `connectEvents` on mount; route events through `noticeForEvent` only while a request is in flight. The pending notice text is `Analysing…` and the UI shows `elapsed`; `elapsed` ticks every 1 s while busy. Use an `AbortController` per request; abort on unmount. For research `done`, take the report text from the first non-empty of `content`, `report`, `answer` (check `W:\Jarvis\frontend\src\types` `ResearchEvent` for exact field names and use those).
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Commit** `feat: dialogue send flow`.

### Task 6: Status window components

**Files:**
- Create: `src/components/Header.tsx`, `src/components/SkillsPanel.tsx`, `src/components/VitalStats.tsx`, `src/components/Dialogue.tsx`, `src/components/MessageBox.tsx`, `src/components/InputBar.tsx`; modify `src/App.tsx`
- Test: `src/components/components.test.tsx`

**Interfaces:**
- Consumes: Tasks 4–5 hooks and types.
- Produces: `App` composes `Header({connection, model})`, `SkillsPanel({deepResearch, onToggleDeepResearch})`, `VitalStats({vitals})`, `Dialogue({log, elapsed, onClear})`, `InputBar({disabled, onSend})`. App adds the `Connection to HANIEL established.` notice when `justConnected` flips true.

- [ ] **Step 1: Write the failing tests:**
  - Header shows `HANIEL`, `Manas (Local AI)`, `Special S`, the model, and `Awakening…` / `Online` / `Offline` per prop.
  - SkillsPanel shows `Haniel, Lord of Glory` and `Michael, Lord of Justice` (clicking one reveals its traits: Haniel → Balance, Protection, Perception, Recovery; Michael → Justice, Decisiveness, Command, Guardian), `Web Search` with `Equipped`, `Voice` with `Sealed`, and a Deep Research switch (`role="switch"`, `aria-checked`) that calls `onToggleDeepResearch`.
  - VitalStats shows `GPU load (avg)`, `—` for null values, `29.9%`, `6.1 W`, `11.3 tok/s`, `$0.20 vs X`.
  - Dialogue renders notice boxes titled `《Notice》` and answer boxes titled `《Answer》` (or `《Research Report》` when `label` set); pending notice shows `Analysing… 12s` for `elapsed=12`; answer Markdown renders a `<code>` block and a link with `target="_blank"` and `rel="noreferrer"`; a 5,000-character unbroken word does not overflow (box has `overflow-wrap:anywhere` class).
  - Dialogue header has a `Clear log` button that calls `onClear` (wired to `useDialogue().clear`).
  - InputBar: placeholder `Speak, Master…`; Enter calls `onSend` with trimmed text and clears; Shift+Enter inserts newline; disabled prop disables textarea and button.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement components and wire `App`: `useServerStatus` → `useVitals(connection==='online')`, `useDialogue({model: info?.model ?? null, deepResearch})`; InputBar disabled unless online and not busy. Dialogue auto-scrolls to bottom on new entries.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Commit** `feat: status window components`.

### Task 7: Theme and layout

**Files:**
- Create: `src/styles/theme.css`; modify `src/main.tsx` to import it
- Test: none automated (visual); verified in Task 8.

- [ ] **Step 1:** Write `theme.css`: CSS variables (`--bg` navy-black, `--frame` cyan, `--glow`, `--text`, `--muted`, `--error` red); full-viewport grid: header row, left column (~340 px) with Skills + Vitals, right column Dialogue with InputBar pinned bottom; below 820 px wide the columns stack (status above dialogue). Boxes: 1 px cyan border with glow, small corner brackets via `::before/::after`, title row with 《 》. Subtle grid/scan-line background via `repeating-linear-gradient`. Fade/slide-in animation for new boxes; respect `prefers-reduced-motion`. Monospace for stats. `.wrap-anywhere { overflow-wrap: anywhere }`. System fonts only (no downloads).
- [ ] **Step 2:** `npm test` (still green) and `npm run build` succeed.
- [ ] **Step 3: Commit** `style: status window theme`.

### Task 8: Launcher and end-to-end check

**Files:**
- Create: `haniel-ui/start.cmd`, `C:\Users\Cyril Lazo\.local\bin\haniel-ui.cmd`

- [ ] **Step 1:** `start.cmd` (in `W:\Jarvis\haniel-ui`): if `curl -s -o nul -w "%{http_code}" http://127.0.0.1:8000/health` is not `200`, run `uv run --extra desktop haniel start` from `W:\Jarvis`; if `node_modules` is missing run `npm install`; then `start "" http://127.0.0.1:5199` and `npm run dev`. `haniel-ui.cmd` in `.local\bin` just calls `W:\Jarvis\haniel-ui\start.cmd`.
- [ ] **Step 2: Verify in the browser** (server running): open `http://127.0.0.1:5199`; header shows `Online` and `qwen3.5:9b`; send "What is your name?" → `Analysing… Ns` then a 《Answer》 naming HANIEL; send "Search the web for today's top tech headline" → a `Skill [web_search] activated…` notice appears if the agent searched; vitals show numbers; reload keeps the log; toggle Deep Research and ask a question → `Searching:` notices and a `Research Report` box.
- [ ] **Step 3: Verify recovery:** `haniel stop`, reload page → `Awakening…`, input disabled; `haniel start` → becomes `Online` without reload.
- [ ] **Step 4: Commit** `feat: launcher`.
