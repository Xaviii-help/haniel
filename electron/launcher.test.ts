// @vitest-environment node
import { expect, test } from 'vitest'
import { serverCommand } from './launcher.ts'

test('HANIEL’s server is started the same way start.cmd does, with 8K memory and eSpeak on the path', () => {
  const c = serverCommand('W:\\Jarvis', { PATH: 'C:\\Windows', JARVIS_NUM_CTX: undefined })
  expect(c.command).toBe('uv')
  expect(c.args).toEqual(['run', '--extra', 'desktop', '--extra', 'voice', 'haniel', 'start'])
  expect(c.cwd).toBe('W:\\Jarvis')
  expect(c.env.JARVIS_NUM_CTX).toBe('8192')
  expect(c.env.PATH!.split(';')[0]).toBe('C:\\Program Files\\eSpeak NG')
  expect(c.env.PATH).toContain('C:\\Windows')
})

test('a working-memory size Master already set is kept', () => {
  expect(serverCommand('W:\\Jarvis', { PATH: '', JARVIS_NUM_CTX: '4096' }).env.JARVIS_NUM_CTX).toBe('4096')
})

import { loginArgs } from './launcher.ts'

test('the login entry passes the app folder once, unquoted: Electron adds the quotes itself', () => {
  expect(loginArgs(false, 'W:\\Jarvis\\haniel-ui')).toEqual(['W:\\Jarvis\\haniel-ui', '--startup'])
  expect(loginArgs(true, 'C:\\whatever')).toEqual(['--startup'])
})
