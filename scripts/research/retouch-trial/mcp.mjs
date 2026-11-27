import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import { appendFile } from 'node:fs/promises'
import { join } from 'node:path'
import { readJson } from './frames.mjs'
import { definitions, markingDefinitions } from './tools.mjs'
import { openSession } from './session.mjs'

const [manifest, directory, requestFile] = process.argv.slice(2)
const server = new Server(
  { name: 'irodori-retouch-trial', version: '1' },
  { capabilities: { tools: {} } },
)
let session,
  queue = Promise.resolve()
const trialTools = (await readJson(manifest)).marking ? markingDefinitions : definitions
server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: trialTools }))
server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
  const result = queue.then(async () => {
    try {
      const owner = await readJson(requestFile)
      if (
        !owner.turnId ||
        !owner.sessionId ||
        !owner.requestId ||
        params.arguments?.requestId !== owner.requestId
      )
        throw Error('The trusted prompt does not own this trial.')
      session ??= openSession(manifest, directory)
      return { content: await (await session)(params.name, params.arguments ?? {}) }
    } catch (error) {
      const reason =
        error.code && error.code !== 'ERR_ASSERTION'
          ? 'Trial evidence unavailable.'
          : error.message.slice(0, 420)
      await appendFile(
        join(directory, 'refusals.jsonl'),
        JSON.stringify({
          name: params.name,
          reason,
          regions: params.name === 'irodori_trial_preview' ? params.arguments?.regions : undefined,
        }) + '\n',
        { mode: 0o600 },
      )
      return { isError: true, content: [{ type: 'text', text: reason }] }
    }
  })
  queue = result.catch(() => {})
  return result
})
await server.connect(new StdioServerTransport())
