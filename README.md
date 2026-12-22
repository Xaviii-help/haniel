# HANIEL

A personal AI companion for Windows that runs on your own PC. It sits in the tray, and a small
golden core appears when you call it. Inspired by the Great Sage / Raphael / Ciel from *Tensura*.

This repository holds the desktop app. The AI server behind it is
[OpenJarvis](https://github.com/open-jarvis/OpenJarvis) (Apache 2.0), and the model runs in
[Ollama](https://ollama.com). Neither is included here.

## What it does

- **Voice:** listens in Filipino and English (Whisper) and answers aloud (Kokoro)
- **Apps:** "Open Discord", "Close Roblox", "Isara mo yung Chrome"
- **Music:** play, pause, skip, or "Play Blinding Lights on Spotify"
- **Screen:** answers questions about what is on your screen, only when asked
- **Agents:** research, coding, analysis, memory, system and creative agents for bigger tasks
- **Memory:** plain notes in an Obsidian vault
- **Light on games:** the model leaves the graphics card about 10 seconds after an answer

The model, speech and memory stay on the PC. Web searches go online, and so does Spotify.

| Key | Action |
|---|---|
| Ctrl+Alt+V | Talk / send |
| Ctrl+Alt+E | Ask about the screen |
| Ctrl+Alt+S | Stop speaking |
| Ctrl+Alt+R | Repeat the last answer |
| Ctrl+Alt+X | Cancel |
| Ctrl+Alt+G | Open or close the main interface |

## Setting it up on another PC

You need Windows 10 or 11, [Git](https://git-scm.com), [Node.js](https://nodejs.org),
[uv](https://docs.astral.sh/uv/), [Ollama](https://ollama.com) and eSpeak NG
(`winget install eSpeak-NG.eSpeak-NG`). It was built on a graphics card with 8 GB of memory.

This app must sit in a folder called `haniel-ui` inside OpenJarvis:

```powershell
git clone https://github.com/open-jarvis/OpenJarvis Jarvis
cd Jarvis
git checkout 17e9a265e9d64273fcb1f17873fc70e032347472
git clone https://github.com/Xaviii-help/haniel haniel-ui
git apply haniel-ui/setup/haniel-command.patch
uv sync --extra desktop --extra voice
ollama pull qwen3.5:9b
```

Copy HANIEL's settings and personality. This replaces any OpenJarvis settings already there:

```powershell
New-Item -ItemType Directory -Force "$HOME\.openjarvis"
Copy-Item haniel-ui\setup\config.toml, haniel-ui\setup\SOUL.md "$HOME\.openjarvis"
```

Then build the app and add its shortcuts:

```powershell
powershell -ExecutionPolicy Bypass -File haniel-ui\install-app.ps1
```

Memories are kept in `W:\HANIEL Vault`. If the PC has no W: drive, change `DEFAULT_VAULT` in
`server/vaultPlugin.ts` before building.

## Development

```powershell
npm test
npm run build:app
```

`electron/` is the desktop side, `src/core/` the interface, `src/overlay/` the floating core,
`src/agents/` the agents, `server/` the memory vault, and `docs/` the design notes.
