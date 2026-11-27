// Produce one local file so a sandboxed browser does not need access to neighboring photographs.
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'
import { hash, loadFrame, readJson, rgb, view } from './frames.mjs'
import { verifyMarkingReview } from './marking.mjs'

const [spec, dir, destination, contextPath] = process.argv.slice(2)
const f = await loadFrame(spec)
const bridge = f.photo === 'bridge'
assert(bridge || f.photo === 'crosswalk')
const verdict = await readJson(join(dir, 'agent-verdict.json'))
const identity = await verifyMarkingReview(f, dir, verdict)
const scores = await readJson(join(dir, bridge ? 'holdout-scores.json' : 'crosswalk-scores.json'))
assert.deepEqual(scores.method, identity)
const p1 = await rgb(join(dir, 'p1.png')).toBuffer()
const [x, y, w, h] = f.detail
const src = (bytes) => 'data:image/png;base64,' + bytes.toString('base64')
const crop = async (data, box = f.detail) => src(await view(f, data, box, false, null))
const figure = (name, url, box = f.detail) =>
  '<figure><figcaption>' +
  name +
  '</figcaption><img width="' +
  box[2] +
  '" height="' +
  box[3] +
  '" alt="' +
  name +
  '" src="' +
  url +
  '"></figure>'
const versions = [
  ['Original with subject', f.source],
  ['Saved fill', f.fill],
  ['Revised marking', p1],
]
const nativeStrip = async (box) =>
  (
    await Promise.all(
      versions.map(async ([name, data]) => figure(name, await crop(data, box), box)),
    )
  ).join('')
const native = await nativeStrip(f.detail)
const overview = src(await view(f, f.source, null, false, 510))
const title = bridge ? 'Bridge lane marking' : 'Street crosswalk'
const hint = bridge
  ? 'Follow the thin pale stripe from the left across the space where the person stood. Look at how it fades into the darker pavement on the right.'
  : 'Follow both edges of the marked stripe from the left into the space behind the bag. Look for a step or a sudden change in paint width or pavement texture.'
let additional,
  fullOriginal = ''
if (bridge) {
  const reference = await rgb(await readFile(contextPath)).toBuffer()
  assert.equal(
    hash(reference),
    scores.cleanRgbSha256,
    'Use the same clean reference verified by the scorer.',
  )
  additional =
    '<details><summary>Show the real bridge before the person was added</summary>' +
    figure('Clean photograph at 100%', await crop(reference)) +
    '</details>'
} else {
  const context = await readJson(contextPath)
  const overviewBytes = await readFile(context.overview)
  assert.equal(hash(overviewBytes), context.overviewSha256)
  const small = await sharp(overviewBytes)
    .autoOrient()
    .resize({ width: 440, height: 300, fit: 'inside', withoutEnlargement: true })
    .png()
    .toBuffer()
  fullOriginal =
    '<figure><figcaption>Full original photograph</figcaption><div class="overview"><img alt="Street scene before removing the woman with the bag" src="' +
    src(small) +
    '"></div></figure>'
  const previous = await readJson(join(context.previousSession, 'p2.json'))
  const bytes = await readFile(join(context.previousSession, 'p2.png'))
  assert.equal(previous.revision, f.revision)
  assert.equal(hash(bytes), previous.pngSha256)
  additional =
    '<details><summary>Compare with the earlier B you reviewed</summary>' +
    figure('Earlier B at the same left join', await crop(await rgb(bytes).toBuffer())) +
    '</details>' +
    '<details><summary>Show the opposite end of the stripe at 100%</summary><div class="strip">' +
    (await nativeStrip(context.farDetail)) +
    '</div></details>'
}
const style =
  'html{color-scheme:dark;font:16px/1.45 system-ui,sans-serif;background:#191a1b;color:#f2f0ed}body{margin:0 auto;max-width:1250px;padding:18px}h1{font-size:24px;margin:0}h2{font-size:18px;margin:15px 0 3px}p{max-width:80ch;margin:5px 0 12px}.strip{display:flex;flex-wrap:wrap;gap:12px;align-items:flex-start}figure{margin:0}figcaption{font-weight:600;margin:4px 0}img{display:block}.overview{position:relative;width:fit-content;max-width:100%}.overview img{max-width:100%;max-height:36vh;height:auto;width:auto}.locator{position:absolute;box-sizing:border-box;border:2px solid #ffe26b;box-shadow:0 0 0 1px #151515}details{margin-top:18px}summary{cursor:pointer;color:#ffe394}section{overflow:auto}'
const locator =
  'left:' +
  (100 * x) / f.width +
  '%;top:' +
  (100 * y) / f.height +
  '%;width:' +
  (100 * w) / f.width +
  '%;height:' +
  (100 * h) / f.height +
  '%'
const html =
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src &apos;none&apos;; img-src data:; style-src &apos;unsafe-inline&apos;"><title>' +
  title +
  '</title><style>' +
  style +
  '</style></head><body><h1>' +
  title +
  '</h1><p>' +
  hint +
  '</p><div class="strip">' +
  fullOriginal +
  '<figure><figcaption>Original context</figcaption><div class="overview"><img alt="Original photograph with a box around the comparison area" src="' +
  overview +
  '"><span class="locator" style="' +
  locator +
  '"></span></div></figure></div><section><h2>Same detail at 100%</h2><div class="strip">' +
  native +
  '</div></section>' +
  additional +
  '</body></html>'
await writeFile(destination, html, { flag: 'wx', mode: 0o600 })
