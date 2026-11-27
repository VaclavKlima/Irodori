// One local file for opening the requested blind pairs through a desktop file portal.
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'

const [directory, destination] = process.argv.slice(2)
const viewer = await readFile(join(directory, 'review.html'), 'utf8')
const trial = JSON.parse(viewer.match(/const trial = (\{[^\n]+\})\n/)[1])
const escape = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )
const sections = []
for (const item of trial.cases) {
  const panels = item.pair.map((letter) => item.versions.find((v) => v.letter === letter))
  assert(panels.every((v) => /^case-\d+-[A-Z]\.png$/.test(v.file)))
  const rows = []
  for (const detail of [null, ...item.views]) {
    const width = Math.min(560, item.width),
      height = Math.min(350, item.height)
    const images = await Promise.all(
      panels.map(async (v) => {
        const source = sharp(join(directory, v.file))
        if (detail)
          source.extract({
            left: Math.min(Math.max(0, Math.round(detail[1] - width / 2)), item.width - width),
            top: Math.min(Math.max(0, Math.round(detail[2] - height / 2)), item.height - height),
            width,
            height,
          })
        else source.resize({ width: 560, height: 400, fit: 'inside', withoutEnlargement: true })
        const { data, info } = await source.png().toBuffer({ resolveWithObject: true })
        return (
          '<figure><figcaption>' +
          escape(v.letter) +
          '</figcaption><img width="' +
          info.width +
          '" height="' +
          info.height +
          '" alt="Comparison ' +
          escape(v.letter) +
          '" src="data:image/png;base64,' +
          data.toString('base64') +
          '"></figure>'
        )
      }),
    )
    rows.push(
      '<h3>' +
        escape(detail ? detail[0] + ' · 100%' : 'Fit') +
        '</h3><div class="pair">' +
        images.join('') +
        '</div>',
    )
  }
  sections.push(
    '<section id="' +
      escape(item.id) +
      '"><h2>' +
      escape(item.title) +
      '</h2>' +
      rows.join('') +
      '</section>',
  )
}
const nav = trial.cases
  .map((c) => '<a href="#' + escape(c.id) + '">' + escape(c.title) + '</a>')
  .join(' · ')
await writeFile(
  destination,
  '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>SDR Retouch comparisons</title><style>:root{color-scheme:dark;font:16px/1.4 system-ui;background:#18191b;color:#eee}body{margin:16px}nav{position:sticky;top:0;padding:8px;background:#202123}a{color:#edcf89}section{scroll-margin-top:50px}h1,h2{font-weight:600}h3{font-size:16px;margin-bottom:4px}figure{margin:0}figcaption{font:14px monospace;padding:3px}.pair{display:flex;gap:6px;max-width:100%;overflow:auto}img{display:block;max-width:none}</style><h1>SDR Retouch comparisons</h1><nav>' +
    nav +
    '</nav>' +
    sections.join('') +
    '</html>',
  { mode: 0o600, flag: 'wx' },
)
