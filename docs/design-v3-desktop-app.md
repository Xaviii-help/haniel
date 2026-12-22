# HANIEL desktop companion: assessment, architecture and roadmap

Date: 2026-12-21. Source: Master's "PROJECT HANIEL" master prompt. Builds on the amber core
(`design-v2-amber.md`); the page keeps its look.

## 1. Assessment of what exists
| Area | State today |
|---|---|
| Interface | Amber core page (`index.html`, `src/core/*`): canvas scene with 6 states, radial skills, chat, notices, volume panel, constellation, Release GPU. Vanilla TS + a little React for the transcript. 104 tests. |
| AI | OpenJarvis server on 127.0.0.1:8000 (`haniel start`), Ollama qwen3.5:9b, 8K context, orchestrator agent with web_search; Deep Research endpoint; persona in `~/.openjarvis/SOUL.md`. |
| Voice | Local Whisper (CPU) through `/v1/speech/transcribe`; local Kokoro TTS (`bf_emma`) through `/v1/speech/synthesize`; sentence pipeline, voice-reactive core. No cloud audio. |
| Memory | Obsidian vault `W:\HANIEL Vault`: recall per message, "remember …", automatic learning, duplicate check, constellation + Obsidian graph. Served by a Vite middleware. |
| Hosting | Vite dev server on 5199 (proxies to 8000/11434, serves `/vault`). Browser tab. No desktop integration. |
| Hardware | RTX 5050 8 GB, 16 GB RAM, shared with games (Roblox, MuMu, Valorant…). Model load ≈30 s; reply ≈3 s once loaded; one model at a time. |

## 2. Architecture
```
Electron main (Node)                      Renderer (existing page, sandboxed)
 ├ app lifecycle, single instance          ├ core scene, chat, voice, memory UI
 ├ settings service (JSON, validated)      ├ preload bridge: window.haniel (IPC only,
 ├ local server :5199                      │   allow-listed channels, no Node)
 │   static dist/ + proxies 8000/11434     └ pauses itself when hidden
 │   + /vault (vault.ts)
 ├ HANIEL server launcher (haniel start)
 ├ tray, global shortcuts, login item
 ├ [P5] overlay window (mini core)
 ├ [P6+] task manager, orchestrator, skills, notifications (main or worker)
 └ IPC: validated sender origin
OpenJarvis server :8000  ── agents, tools, speech, memory stores
Ollama :11434            ── qwen3.5:9b
```
Rules: contextIsolation on, nodeIntegration off, sandbox on, every IPC handler checks the sender
origin is `http://127.0.0.1:5199`, no remote content, mic allowed for our origin only, screen capture
denied until Phase 8 makes it explicit.

## 3. Dependencies
- **electron** (dev dependency, ~100 MB download, runs the app). That's the only new package for
  Phase 1. The proxy and WebSocket pass-through are ~60 lines on Node's own `http`/`net`; the
  Electron files are bundled with **esbuild**, already installed through Vite.
- Later, likely: **uiohook-napi** (Phase 2, only if modifier-only keys like Right Alt are kept; native
  module with prebuilt Windows binaries). Nothing else planned.

## 4. External services
None required: model, speech and memory are all local. Optional and configurable later: a cloud model
API key (stored with Electron `safeStorage`), a weather source (Open-Meteo needs no key). Web search
already goes out to You.com/DuckDuckGo through OpenJarvis.

## 5. Limitations (honest)
- **Right Alt / Right Ctrl / Right Shift alone** can't be Electron global shortcuts (it only takes
  key + modifier combos). Doing it needs a low-level keyboard hook (uiohook-napi). Hooks are what
  Discord push-to-talk uses, but some anti-cheat (Valorant's Vanguard) can be strict; Right Ctrl/Shift
  are also used by many games. Phase 2 will offer combos by default and modifier-only keys as opt-in.
- **Web Speech API** doesn't work in Electron (it needs Google's servers) and would send audio to the
  cloud. HANIEL keeps local Whisper.
- **"Parallel" agents share one 9B model on one GPU.** They can be scheduled concurrently, but Ollama
  runs them mostly one after another; parallelism helps with web search / IO, not model thinking.
  Each extra agent call costs seconds. Simple requests will use no sub-agents.
- **Lowering game volume** needs Windows audio-session control (native code). Windows' own
  "communications ducking" setting is the zero-code option; a built-in toggle comes later if wanted.
- **Overlay over exclusive full-screen games** isn't possible for any normal window; borderless /
  windowed full-screen works. Voice-only mode still works in exclusive full screen.
- **Memory storage stays the Obsidian vault** (Master's choice), not a new SQLite store; categories,
  editing and deletion are added on top of it. OpenJarvis keeps its own SQLite for traces/agents.

## 6. Prioritised plan
1. **Phase 1 – Desktop foundation (now):** Electron app serving the page + proxies + vault; tray
   (Show, Release GPU, Start with Windows, Open vault, Quit); hide-on-close; global shortcut to
   show/hide the main window (default **Alt+Space**, configurable); single instance; login item that
   only starts the tray and, after 60 s, HANIEL's server; secure preload; page pauses animation, music
   and polling while hidden; no click-to-awaken in the app; Start Menu/desktop shortcuts; `haniel-ui`
   opens the app.
2. Phase 2 – Voice hotkey: press-to-talk/stop, cancel, mic selection, works with the window hidden.
3. Phase 5 (moved up) – Floating mini core overlay, click-through, draggable, mirrors core state.
4. Phase 4 – Voice output controls: output device, speed, repeat last, interrupt, queue.
5. Phase 3 – AI: model picker, cancel, streaming where OpenJarvis supports it.
6. Phase 6 – Orchestrator + agents (research/coding/analytical/memory/system/creative), agent nodes
   in the core, permissions.
7. Phase 7 – Skill registry, memory categories/editing/privacy controls.
8. Phase 8 – Background tasks, notifications, opt-in screen context.
9. Phase 9 – Performance, full-screen, security review.

## Phase 1 calls (Master can override)
- Main-window shortcut Alt+Space (replaces Windows' window menu on that key while HANIEL runs).
- Quit stops HANIEL's server if the app started it; closing the window only hides it.
- Chat log and sound/voice settings start fresh in the app (browser storage isn't readable); the
  vault is shared. Only one of app / browser version can run at a time (both use port 5199).
- Window: borderless, centred, ~80% of the screen, on top while shown; F still goes full screen.

## Ambient Mode (2026-12-22): the default experience

- Starting HANIEL opens nothing. The floating core is the interface; the main interface opens only from
  the tray, its own hotkey (`showHotkey`, Ctrl+Alt+G) or by voice ("open the main interface").
- One engine: the hidden main page (`src/core/main.ts`) owns mic, chat, memory and speech in both modes.
  `electron/ambient.ts` decides when the core shows and what it says; `electron/coreWindow.ts` is its
  window (never focusable, click-through except on the orb); `src/overlay/` only draws.
- `src/core/quick.ts` routes simple questions straight to the local model and live-information ones to
  the web-searching agent. Direct answers are not counted in the server's token statistics.
- While the main interface is closed its sphere, constellation and music are off.
- Exit stops HANIEL's server and unloads the model. Ollama itself keeps running: other programs may use it.
