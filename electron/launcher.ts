// Starts HANIEL's own server (OpenJarvis) the same way start.cmd does, in the background.
import { spawn } from 'node:child_process'

const ESPEAK = 'C:\\Program Files\\eSpeak NG'

export interface ServerCommand { command: string; args: string[]; cwd: string; env: NodeJS.ProcessEnv }

export function serverCommand(jarvisRoot: string, env: NodeJS.ProcessEnv): ServerCommand {
  return {
    command: 'uv',
    args: ['run', '--extra', 'desktop', '--extra', 'voice', 'haniel', 'start'],
    cwd: jarvisRoot,
    env: {
      ...env,
      // 8K working memory keeps the model entirely on an 8 GB graphics card
      JARVIS_NUM_CTX: env.JARVIS_NUM_CTX || '8192',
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

/** Starts the server unless it is already up. Resolves true when this call started it. */
export async function ensureServer(jarvisRoot: string, apiTarget: string, log: (m: string) => void): Promise<boolean> {
  if (await serverHealthy(apiTarget)) return false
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
