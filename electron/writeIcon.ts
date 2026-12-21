// Build step: writes electron-dist/haniel.ico for the Start Menu and desktop shortcuts.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { orbIco } from './icon.ts'

writeFileSync(join(__dirname, 'haniel.ico'), orbIco(256))
