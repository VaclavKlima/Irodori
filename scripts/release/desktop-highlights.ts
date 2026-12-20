import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  compareStableVersions,
  highlightsFile,
  validateDesktopHistory,
  type DesktopRelease,
} from '../../src/main/desktop-releases.ts'
import { skyModelNotice } from '../../src/shared/sky-model-license.ts'

// First release writing each format pair, newest change first, independent of platform.
// The verification target checks the final pair against the application constants.
const formats = [
  { version: '0.3.9', catalogVersion: 34, settingsVersion: 22 },
  { version: '0.3.0', catalogVersion: 33, settingsVersion: 21 },
]

// The first bullet is the short, offline highlight. Keep instructions and links
// in the release notes, and expose upgrade warnings separately from feature copy.
function plain(markdown: string) {
  return markdown
    .replace(/([.!?])\s+\[[^\]]+\]\([^)]+\)\.\s*$/, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\*\*|`/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

export function desktopHistory(changelog: string, through: string): DesktopRelease[] {
  const history: DesktopRelease[] = []
  for (const section of changelog.split(/^## /m).slice(1)) {
    const header = /^(\d+\.\d+\.\d+) — (.+)/.exec(section)
    if (!header) continue
    const [, version, title] = header
    if (compareStableVersions(version, through) > 0) continue
    const format = formats.find((entry) => compareStableVersions(entry.version, version) <= 0)
    if (!format) continue
    const bullets = section.split(/^- /m).slice(1)
    const warning = bullets.find((line) => line.startsWith('**Before upgrading:**'))
    history.push({
      version,
      title: plain(title),
      highlight: plain(bullets[0] ?? ''),
      catalogVersion: format.catalogVersion,
      settingsVersion: format.settingsVersion,
      migrationWarning: warning ? plain(warning) : null,
    })
  }
  history.sort((a, b) => compareStableVersions(a.version, b.version))
  for (const { version } of [...formats, { version: through }]) {
    if (compareStableVersions(version, through) <= 0 && !history.some((r) => r.version === version))
      throw new Error(`Missing desktop changelog entry for ${version}.`)
  }
  validateDesktopHistory(history)
  return history
}

export async function stageDesktopHighlights(root: string, stage: string, version: string) {
  const history = desktopHistory(await readFile(join(root, 'CHANGELOG.md'), 'utf8'), version)
  const offline = JSON.stringify({ schema: 1, notice: skyModelNotice, history })
  await writeFile(join(stage, highlightsFile), offline)
  return offline
}
