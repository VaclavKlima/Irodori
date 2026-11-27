// Browser portals can grant an HTML document without granting its sibling images.
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { appendFile, lstat, readFile, realpath } from 'node:fs/promises'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'

const dir = await realpath(process.argv[2])
const html = await readFile(join(dir, 'review.html'), 'utf8')
const data = JSON.parse(html.match(/const trial = (\{[^\n]+\})\n/)[1])
const template = await readFile(join(import.meta.dirname, 'review.html'), 'utf8')
const page = Buffer.from(
  template.replace('/* REVIEW_DATA */ null', JSON.stringify(data).replaceAll('<', '\\u003c')),
)
const files = new Set(['review.html', ...data.cases.flatMap((c) => c.versions.map((v) => v.file))])
assert([...files].every((f) => f === 'review.html' || /^case-\d+-[A-Z]\.png$/.test(f)))
const prefix = '/' + randomBytes(18).toString('hex') + '/'
const server = createServer(async (req, res) => {
  try {
    if (
      req.headers.host !== server.address().address + ':' + server.address().port ||
      !req.url.startsWith(prefix)
    ) {
      res.writeHead(404).end()
      return
    }
    const name = req.url.slice(prefix.length) || 'review.html'
    if (name === 'verdict' && req.method === 'POST') {
      assert.equal(req.headers.origin, 'http://' + req.headers.host)
      let text = ''
      for await (const b of req) {
        text += b
        if (text.length > 10000) throw Error('Too large.')
      }
      const v = JSON.parse(text),
        photo = data.cases.find((c) => c.id === v.photo)
      const valid = (letter) => photo?.versions.some((e) => e.letter === letter)
      assert(
        v.reviewId === data.reviewId &&
          valid(v.left) &&
          valid(v.right) &&
          v.left !== v.right &&
          ['left', 'right', 'tie', 'unsure', 'reject'].includes(v.choice) &&
          typeof v.notes === 'string' &&
          v.notes.length <= 2000,
      )
      await appendFile(
        join(dir, 'photographer-verdicts.jsonl'),
        JSON.stringify({
          reviewId: data.reviewId,
          photo: v.photo,
          left: v.left,
          right: v.right,
          choice: v.choice,
          notes: v.notes,
          at: new Date().toISOString(),
        }) + '\n',
        { mode: 0o600 },
      )
      res.writeHead(204).end()
      return
    }
    if (!['GET', 'HEAD'].includes(req.method) || !files.has(name)) {
      res.writeHead(404).end()
      return
    }
    if (name === 'review.html') {
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Length': page.length,
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
      })
      res.end(req.method === 'HEAD' ? undefined : page)
      return
    }
    const file = join(dir, name),
      stat = await lstat(file)
    assert(stat.isFile())
    res.writeHead(200, {
      'Content-Type': name.endsWith('.png') ? 'image/png' : 'text/html; charset=utf-8',
      'Content-Length': stat.size,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Cache-Control': 'private, max-age=300',
    })
    if (req.method === 'HEAD') {
      res.end()
      return
    }
    await pipeline(createReadStream(file), res)
  } catch {
    if (!res.headersSent) res.writeHead(400)
    res.end()
  }
})
server.listen(0, '127.0.0.1', () =>
  console.log('http://127.0.0.1:' + server.address().port + prefix),
)
