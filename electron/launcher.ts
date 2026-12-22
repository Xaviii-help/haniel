// Starts HANIEL's own server (OpenJarvis) the same way start.cmd does, in the background.
import { spawn } from 'node:child_process'
import { join } from 'node:path'

const ESPEAK = 'C:\\Program Files\\eSpeak NG'

export interface ServerCommand { command: string; args: string[]; cwd: string; env: NodeJS.ProcessEnv }

export function serverCommand(jarvisRoot: string, env: NodeJS.ProcessEnv): ServerCommand {
  return {
    command: 'uv',
    args: ['run', '--extra', 'desktop', '--extra', 'voice', 'haniel', 'start', '--engine', 'ollama'], // named: never swapped for a cloud engine
    cwd: jarvisRoot,
    env: {
      ...env,
      // 8K working memory keeps the model entirely on an 8 GB graphics card
      JARVIS_NUM_CTX: env.JARVIS_NUM_CTX || '8192',
      // OpenJarvis offers NVIDIA's cloud without a key; a dead local address keeps every chat on this PC
      NIM_HOST: 'http://127.0.0.1:9',
      // Kokoro needs eSpeak NG to pronounce unusual words
      PATH: [ESPEAK, env.PATH ?? ''].filter(Boolean).join(';'),
    },
  }
}

export async function serverHealthy(apiTarget: string): Promise<boolean> {
  try {
    const res = await fetch(`${apiTarget}/health`, { signal: AbortSignal.timeout(3000) })
    return res.ok
  } catch {
    return false
  }
}

/** False when the server fell back to a cloud engine (it does that if Ollama was down when it started). */
export function runsLocally(info: { engine?: string } | null): boolean {
  return info?.engine === 'ollama' || info?.engine === 'multi'
}

async function serverInfo(apiTarget: string): Promise<{ engine?: string } | null> {
  try {
    return await (await fetch(`${apiTarget}/v1/info`, { signal: AbortSignal.timeout(3000) })).json() as { engine?: string }
  } catch {
    return null
  }
}

function startOllama() {
  const exe = join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Ollama', 'ollama.exe')
  const child = spawn(exe, ['serve'], { windowsHide: true, detached: true, stdio: 'ignore' })
  child.on('error', () => { /* not installed there: ensureOllama times out */ })
  child.unref()
}

/** Makes sure Ollama answers, starting it if needed. Resolves false if it is not up within `timeoutMs`. */
export async function ensureOllama(url: string, start: () => void = startOllama, timeoutMs = 60000): Promise<boolean> {
  const up = async () => {
    try { return (await fetch(`${url}/api/version`, { signal: AbortSignal.timeout(2000) })).ok } catch { return false }
  }
  if (await up()) return true
  start()
  const end = Date.now() + timeoutMs
  while (Date.now() < end) {
    await new Promise((r) => setTimeout(r, 250))
    if (await up()) return true
  }
  return false
}

/** Starts Ollama, then the server, unless it is already up on the local engine. True when this call started it. */
export async function ensureServer(jarvisRoot: string, apiTarget: string, ollamaTarget: string, log: (m: string) => void): Promise<boolean> {
  if (!(await ensureOllama(ollamaTarget))) log('[haniel] Ollama did not start')
  if (await serverHealthy(apiTarget)) {
    const info = await serverInfo(apiTarget)
    if (!info || runsLocally(info)) return false
    log(`[haniel] server is on "${info.engine}", not the local engine: restarting it`)
    await stopServer(jarvisRoot, log)
  }
  const c = serverCommand(jarvisRoot, process.env)
  log(`[haniel] starting server: ${c.command} ${c.args.join(' ')}`)
  await new Promise<void>((resolve) => {
    // `haniel start` launches the server in the background and returns
    const child = spawn(c.command, c.args, { cwd: c.cwd, env: c.env, windowsHide: true, shell: true, stdio: 'ignore' })
    child.on('error', (err) => { log(`[haniel] could not start the server: ${err.message}`); resolve() })
    child.on('exit', () => resolve())
  })
  return true
}

export async function stopServer(jarvisRoot: string, log: (m: string) => void): Promise<void> {
  const c = serverCommand(jarvisRoot, process.env)
  await new Promise<void>((resolve) => {
    const child = spawn(c.command, ['run', 'haniel', 'stop'], { cwd: c.cwd, env: c.env, windowsHide: true, shell: true, stdio: 'ignore' })
    child.on('error', (err) => { log(`[haniel] could not stop the server: ${err.message}`); resolve() })
    child.on('exit', () => resolve())
  })
}

/** Arguments for the "start with Windows" entry. Electron quotes each one itself, so no quotes here. */
export function loginArgs(isPackaged: boolean, appPath: string): string[] {
  return isPackaged ? ['--startup'] : [appPath, '--startup']
}

/** Returns a check that restarts the server if it has died. Overlapping calls share one restart. */
export function serverKeeper(healthy: () => Promise<boolean>, start: () => Promise<unknown>, stopping: () => boolean): () => Promise<void> {
  let running: Promise<void> | null = null
  return () => {
    running ??= (async () => {
      if (stopping() || await healthy() || stopping()) return
      await start()
    })().finally(() => { running = null })
    return running
  }
}
