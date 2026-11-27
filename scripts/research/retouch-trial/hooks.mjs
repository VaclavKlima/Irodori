// Receive the ordinary, already-trusted Irodori hook events on a private loopback endpoint.
import { createServer } from 'node:http'
import { randomBytes } from 'node:crypto'

export async function hookConnection(binding) {
  const token = randomBytes(32).toString('hex')
  let thread,
    turn,
    ended = false
  const server = createServer(async (req, res) => {
    try {
      if (
        req.method !== 'POST' ||
        req.url !== '/editor' ||
        req.headers.authorization !== 'Bearer ' + token
      )
        throw Error()
      let text = ''
      for await (const chunk of req) {
        text += chunk
        if (text.length > 8192) throw Error()
      }
      const event = JSON.parse(text)
      if (
        !thread ||
        event.sessionId !== thread ||
        typeof event.turnId !== 'string' ||
        !event.turnId ||
        (turn && event.turnId !== turn)
      )
        throw Error()
      let result
      if (event.operation === 'irodori_agent_begin_request' && !ended) {
        turn = event.turnId
        result = {
          requestId: binding.session,
          activePhotoId: binding.photo,
          revision: binding.revision,
          task: binding.task,
        }
      } else if (event.operation === 'irodori_agent_end_request' && turn) {
        ended = true
        result = { ended: true }
      } else throw Error()
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ result }))
    } catch {
      res.writeHead(403).end('{"error":"No matching trial request."}')
    }
  })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  return {
    connection: JSON.stringify({ port: server.address().port, token }),
    bind(id) {
      thread = id
    },
    close() {
      server.closeAllConnections()
      return new Promise((resolve) => server.close(resolve))
    },
  }
}
