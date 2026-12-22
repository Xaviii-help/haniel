// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, vi } from 'vitest'
import { AppLauncher, deadNames, launchTarget, matchApps, parseApps, startMenuLinks } from './apps.ts'

const RAW = [
  ['Discord', 'com.squirrel.Discord.Discord'], ['Google Chrome', 'Chrome'], ['NBA 2K26', 'steam://rungameid/3472040'],
  ['Roblox', 'com.Roblox.Player'], ['Roblox Player', 'C:\\r\\RobloxPlayerBeta.exe'], ['Roblox Studio', 'C:\\r\\RobloxStudioBeta.exe'],
  ['Audacity', '{6D}\\Audacity.exe'], ['Audacity 4.0', '{6D}\\Audacity4.exe'], ['Visual Studio Code', 'Microsoft.VisualStudioCode'],
  ['OBS Studio', '{6D}\\obs64.exe'], ['Obsidian', 'md.obsidian'], ['Minecraft Launcher', 'M.1'], ['Minecraft for Windows', 'M.2'], ['Command Prompt', '{1A}\\cmd.exe'],
  ['Spotify', 'SpotifyAB!Spotify'], ['NBA 2K26 Bonus Content', 'steam://rungameid/9'], ['Word', 'W.15'], ['Run', 'R'],
  ['Uninstall', 'W:\\MuMu\\uninstall.exe'], ['Uninstall Node.js', 'M.3'], ['Install Additional Tools for Node.js', 'M.4'],
  ['Node.js website', 'https://nodejs.org/'], ['ReadMe', '{7C}\\ReadMe.pdf'], ['WinRAR help', '{6D}\\WinRAR.chm'], ['Website', '{7C}\\Maono.url'], ['Samples', '{7C}\\SDK\\Samples'],
].map(([Name, AppID]) => ({ Name, AppID }))
const APPS = parseApps(JSON.stringify(RAW))
const names = (q: string) => matchApps(q, APPS).map((a) => a.name)

test('uninstallers, installers, documents and web links are never offered', () => {
  expect(APPS.map((a) => a.name)).not.toEqual(expect.arrayContaining([expect.stringMatching(/install|website|readme|help|samples/i)]))
  expect(APPS).toHaveLength(17)
  expect(parseApps('garbage')).toEqual([])
  expect(parseApps('{"Name":"Solo","AppID":"s"}')).toHaveLength(1) // PowerShell drops the list around a single item
})

test('names match the way people say them', () => {
  expect(names('discord')).toEqual(['Discord'])
  expect(names('chrome')).toEqual(['Google Chrome'])
  expect(names('NBA 2K 26')).toEqual(['NBA 2K26'])
  expect(names('nba')).toEqual(['NBA 2K26'])
  expect(names('vs code')).toEqual(['Visual Studio Code'])
  expect(names('obs')).toEqual(['OBS Studio'])
  expect(names('discorde')).toEqual(['Discord']) // misheard by one letter
  expect(names('roblox')).toEqual(['Roblox']) // an exact name wins
})

test('several fits are all returned, nonsense returns nothing', () => {
  expect(names('minecraft')).toEqual(['Minecraft Launcher', 'Minecraft for Windows'])
  expect(names('photoshop')).toEqual([])
  expect(names('a')).toEqual([])
  expect(names('')).toEqual([])
})

test('only an entry of the list can become something to start', () => {
  expect(launchTarget({ name: 'x', id: 'steam://rungameid/3472040' })).toEqual({ url: 'steam://rungameid/3472040' })
  expect(launchTarget({ name: 'x', id: 'steam://run/1//-evil' })).toBeNull()
  expect(launchTarget({ name: 'x', id: 'http://x.com' })).toBeNull()
  expect(launchTarget({ name: 'Chrome', id: 'Chrome' })).toEqual({ shell: 'shell:AppsFolder\\Chrome' })
})

function setup() {
  const start = vi.fn(async () => true)
  let raw = RAW
  const list = vi.fn(async () => JSON.stringify(raw))
  let now = 0
  const l = new AppLauncher({ list, start, now: () => now })
  return { l, start, list, install: (Name: string) => { raw = [...raw, { Name, AppID: Name }] }, pass: (ms: number) => { now += ms } }
}

test('opens one app, or several joined by "and" only when all of them are known', async () => {
  const { l, start } = setup()
  expect(await l.open('Discord')).toEqual({ status: 'opened', names: ['Discord'] })
  expect(await l.open('Discord and Spotify')).toEqual({ status: 'opened', names: ['Discord', 'Spotify'] })
  expect(start).toHaveBeenCalledTimes(3)
  expect(await l.open('Discord and tell me a joke')).toEqual({ status: 'none' })
  expect(start).toHaveBeenCalledTimes(3)
})

test('asks when several fit, and understands the answer for a minute', async () => {
  const { l, start, pass } = setup()
  expect(await l.open('minecraft')).toEqual({ status: 'choose', names: ['Minecraft Launcher', 'Minecraft for Windows'] })
  expect(start).not.toHaveBeenCalled()
  expect(await l.choose('what is the capital of Japan')).toEqual({ status: 'none' })
  await l.open('minecraft')
  expect(await l.choose('the launcher')).toEqual({ status: 'opened', names: ['Minecraft Launcher'] })
  await l.open('minecraft')
  expect(await l.choose('the second one')).toEqual({ status: 'opened', names: ['Minecraft for Windows'] })
  await l.open('minecraft')
  pass(61000)
  expect(await l.choose('the first one')).toEqual({ status: 'none' })
})

test('a newly installed app is found without a restart; a failed start is reported', async () => {
  const { l, start, install, list } = setup()
  await l.open('discord')
  install('Blender')
  expect(await l.open('blender')).toEqual({ status: 'opened', names: ['Blender'] })
  expect(list).toHaveBeenCalledTimes(2)
  start.mockResolvedValueOnce(false)
  expect(await l.open('discord')).toEqual({ status: 'failed', names: ['Discord'] })
})

test('a shortcut counts as dead only when every shortcut of that name points to a missing program', () => {
  const links = [
    { name: 'Roblox', target: 'C:\\old\\RobloxPlayerBeta.exe' }, { name: 'Roblox Player', target: 'C:\\new\\RobloxPlayerBeta.exe' },
    { name: 'Both', target: 'C:\\old\\b.exe' }, { name: 'Both', target: 'C:\\new\\b.exe' },
    { name: 'Store App', target: '' }, { name: 'Shared', target: '\\\\nas\\x.exe' },
  ]
  expect([...deadNames(links, (p) => p.startsWith('C:\\new'))]).toEqual(['Roblox'])
})

test('a dead "Roblox" shortcut is skipped and the player opens, not the studio', async () => {
  const start = vi.fn(async () => true)
  const l = new AppLauncher({ list: async () => JSON.stringify(RAW), start, dead: async () => new Set(['Roblox']) })
  expect(await l.open('roblox')).toEqual({ status: 'opened', names: ['Roblox Player'] })
  expect(start).toHaveBeenCalledWith({ name: 'Roblox Player', id: 'C:\\r\\RobloxPlayerBeta.exe' })
})

test('Start menu shortcuts are found in subfolders, read once, and unreadable ones or folders are skipped', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'haniel-links-'))
  mkdirSync(join(dir, 'Roblox'))
  for (const f of ['Roblox.lnk', 'Roblox/Roblox Player.lnk', 'bad.lnk', 'note.txt']) writeFileSync(join(dir, f), 'x')
  const read = vi.fn((f: string) => { if (f.includes('bad')) throw new Error('unreadable'); return 'C:\\x.exe' })
  const names = async () => (await startMenuLinks([dir, join(dir, 'missing')], read)).map((l) => l.name).sort()
  expect(await names()).toEqual(['Roblox', 'Roblox Player'])
  expect(await names()).toEqual(['Roblox', 'Roblox Player'])
  expect(read.mock.calls.filter(([f]) => !f.includes('bad'))).toHaveLength(2)
  rmSync(dir, { recursive: true })
})
