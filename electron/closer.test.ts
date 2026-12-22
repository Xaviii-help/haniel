// @vitest-environment node
import { expect, test, vi } from 'vitest'
import { AppCloser, closeScript, parseWindows } from './closer.ts'

const W = (pid: number, proc: string, about: string, title = 'x', hwnd = pid * 10) => ({ pid, proc, about, title, hwnd })
const OPEN = [W(1, 'chrome', 'Google Chrome', 'YouTube - Google Chrome'), W(1, 'chrome', 'Google Chrome', 'Gmail', 11), W(2, 'Discord', 'Discord'),
  W(3, 'RobloxPlayerBeta', 'Roblox Game Client'), W(4, 'RobloxStudioBeta', 'Roblox Studio'), W(5, 'NBA2K26', ''), W(6, 'ApplicationFrameHost', 'Application Frame Host', 'Settings'),
  W(7, 'explorer', 'Windows Explorer', 'Downloads'), W(8, 'javaw', 'OpenJDK Platform binary', 'Minecraft 1.21')]
const setup = (after: { hwnd: number[]; pid: number[] } = { hwnd: [], pid: [] }) => {
  const close = vi.fn(async (_w: { hwnd: number; pid: number }[]) => JSON.stringify(after))
  return { close, c: new AppCloser({ list: async () => JSON.stringify(OPEN), close }) }
}

test('an app is found by the name people use, and all its windows are asked to close', async () => {
  for (const [q, pid] of [['Chrome', 1], ['discord', 2], ['Roblox', 3], ['roblox studio', 4], ['NBA 2K26', 5], ['Settings', 6], ['File Explorer', 7], ['Minecraft', 8]] as const) {
    const { c, close } = setup()
    expect(await c.close(q), q).toMatchObject({ status: 'done' })
    expect(close.mock.calls[0][0].map((w) => w.pid), q).toEqual(OPEN.filter((w) => w.pid === pid).map((w) => w.pid))
  }
})

test('a web page title never closes the whole browser', async () => {
  const { c, close } = setup()
  expect(await c.close('YouTube')).toEqual({ status: 'none' })
  expect(close).not.toHaveBeenCalled()
})

test('it reports what really happened', async () => {
  expect(await setup().c.close('Discord')).toEqual({ status: 'done', closed: ['Discord'], background: [], waiting: [] })
  expect(await setup({ hwnd: [], pid: [2] }).c.close('Discord')).toEqual({ status: 'done', closed: [], background: ['Discord'], waiting: [] })
  expect(await setup({ hwnd: [20], pid: [2] }).c.close('Discord')).toEqual({ status: 'done', closed: [], background: [], waiting: ['Discord'] })
  const broken = new AppCloser({ list: async () => JSON.stringify(OPEN), close: async () => '' })
  expect(await broken.close('Discord')).toEqual({ status: 'done', closed: [], background: [], waiting: ['Discord'] })
})

test('two at once, and asking when unsure', async () => {
  const a = setup()
  expect(await a.c.close('Discord and Chrome')).toMatchObject({ closed: ['Discord', 'Google Chrome'] })
  const list = JSON.stringify([W(1, 'one', 'Paint Classic'), W(2, 'two', 'Paint Studio')])
  const close = vi.fn(async () => '{"hwnd":[],"pid":[]}')
  const c = new AppCloser({ list: async () => list, close })
  expect(await c.close('paint')).toEqual({ status: 'choose', names: ['Paint Classic', 'Paint Studio'] })
  expect(close).not.toHaveBeenCalled()
  expect(await c.choose('the second one')).toMatchObject({ closed: ['Paint Studio'] })
  expect(await c.choose('the second one')).toEqual({ status: 'none' })
})

test('broken lists are ignored, and nothing is ever forced', () => {
  expect(parseWindows('nope')).toEqual([])
  expect(parseWindows('[{"pid":"1","hwnd":2,"proc":"x"}]')).toEqual([])
  expect(closeScript).not.toMatch(/Stop-Process|taskkill|TerminateProcess|\.Kill\(/i)
})
