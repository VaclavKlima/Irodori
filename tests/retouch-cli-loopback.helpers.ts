import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { zstdDecompressSync } from 'node:zlib'

export const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')

// Only an artificial account in the test's private HOME. Never load a real login for loopback.
export function fixtureAccount() {
  const claims = {
    sub: 'irodori-fixture',
    email: 'retouch@example.invalid',
    exp: Math.floor(Date.now() / 1000) + 3600,
    'https://api.openai.com/auth': { chatgpt_plan_type: 'pro' },
  }
  const token = [{ alg: 'none', typ: 'JWT' }, claims, 'local-fixture']
    .map((part) => Buffer.from(JSON.stringify(part)).toString('base64url'))
    .join('.')
  return JSON.stringify({
    auth_mode: 'chatgpt',
    tokens: { id_token: token, access_token: token, refresh_token: 'unused' },
    last_refresh: new Date().toISOString(),
  })
}

async function boundedBody(req: IncomingMessage) {
  const limit = 1024 * 1024
  const chunks: Buffer[] = []
  let length = 0
  for await (const chunk of req) {
    length += chunk.length
    assert(length <= limit, 'Loopback request exceeds the fixture limit.')
    chunks.push(chunk)
  }
  const raw = Buffer.concat(chunks, length)
  return req.headers['content-encoding'] === 'zstd'
    ? zstdDecompressSync(raw, { maxOutputLength: limit })
    : raw
}

/** A fixed two-response exchange; the installed CLI performs the actual local image reads. */
export async function retouchLoopback(references: string[], output: Buffer, holdImage: boolean) {
  let responses = 0
  const imageRoutes: string[] = []
  const uploads: string[][] = []
  let toolReply = ''
  let failure: unknown
  let held: ServerResponse | undefined
  const sendImage = (res: ServerResponse) =>
    res
      .writeHead(200, { 'Content-Type': 'application/json' })
      .end(JSON.stringify({ created: 1, data: [{ b64_json: output.toString('base64') }] }))
  const handler = async (req: IncomingMessage, res: ServerResponse) => {
    const route = req.url ?? ''
    if (req.method !== 'POST') return res.writeHead(404).end()
    if (route === '/v1/responses') {
      const body = JSON.parse((await boundedBody(req)).toString('utf8'))
      assert(++responses <= 2, 'Unexpected additional model request.')
      if (responses === 1) {
        const tools =
          body.tools ??
          body.input.find((item: { type: string }) => item.type === 'additional_tools')?.tools
        assert(Array.isArray(tools), 'No tool inventory in Responses request.')
        assert(
          tools.some((tool: { name?: string }) => tool.name === 'image_gen'),
          'Codex did not offer the image_gen namespace.',
        )
      } else {
        const reply = body.input.findLast(
          (item: { type: string }) => item.type === 'function_call_output',
        )
        toolReply = JSON.stringify(reply?.output ?? '')
      }
      const item =
        responses === 1
          ? {
              type: 'function_call',
              call_id: 'call_fixture',
              namespace: 'image_gen',
              name: 'imagegen',
              arguments: JSON.stringify({
                prompt: 'Edit the test square.',
                referenced_image_paths: references,
              }),
            }
          : {
              type: 'message',
              id: 'msg_fixture',
              role: 'assistant',
              content: [{ type: 'output_text', text: 'Finished.' }],
            }
      const id = `resp_${responses}`
      const events = [
        { type: 'response.created', response: { id } },
        { type: 'response.output_item.done', item },
        {
          type: 'response.completed',
          response: { id, usage: { input_tokens: 0, output_tokens: 0, total_tokens: 0 } },
        },
      ]
      return res
        .writeHead(200, { 'Content-Type': 'text/event-stream' })
        .end(events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''))
    }
    if (route.startsWith('/v1/images/')) {
      imageRoutes.push(route)
      assert.equal(route, '/v1/images/edits', 'The edit must not fall back to pathless generation.')
      const { images } = JSON.parse((await boundedBody(req)).toString('utf8'))
      assert(Array.isArray(images))
      uploads.push(
        images.map(({ image_url }) => {
          const data = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(image_url)
          assert(data, 'Expected inline synthetic PNG bytes.')
          return sha256(Buffer.from(data[1], 'base64'))
        }),
      )
      if (holdImage) held = res
      else sendImage(res)
      return
    }
    throw new Error(`Unexpected loopback POST: ${route.split('?')[0]}`)
  }
  const server = createServer((req, res) => {
    void handler(req, res).catch((error: unknown) => {
      failure = error
      res.writeHead(400).end()
    })
  })
  server.on('connect', (_req, socket) => socket.destroy())
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return {
    origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    imageRoutes,
    uploads,
    check() {
      if (failure) throw failure
      return { responses, toolReply, imageHeld: held !== undefined }
    },
    finishImage() {
      assert(held)
      sendImage(held)
      held = undefined
    },
    async close() {
      server.closeAllConnections()
      await new Promise<void>((resolve) => server.close(() => resolve()))
    },
  }
}
