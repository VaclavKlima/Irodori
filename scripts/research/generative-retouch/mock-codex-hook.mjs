import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { createInterface } from 'node:readline'
import { setTimeout as delay } from 'node:timers/promises'
import { zstdDecompressSync } from 'node:zlib'

// #119 uses an artificial account and serves only fixtures on loopback.
const codexVersion = execFileSync('codex', ['--version'], {
  encoding: 'utf8',
  timeout: 5000,
}).trim()
assert.equal(codexVersion, 'codex-cli 0.170.0')
const startedAt = performance.now()
const png =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg=='
const pngBytes = Buffer.from(png, 'base64')
const referenceSha = createHash('sha256').update(pngBytes).digest('hex')
const token = [
  { alg: 'none', typ: 'JWT' },
  {
    sub: 'fixture-user',
    email: 'fixture@example.invalid',
    exp: Math.floor(Date.now() / 1000) + 7200,
    'https://api.openai.com/auth': {
      chatgpt_plan_type: 'pro',
      chatgpt_account_id: 'fixture-account',
    },
  },
  'synthetic-signature',
]
  .map((part) =>
    Buffer.from(typeof part === 'string' ? part : JSON.stringify(part)).toString('base64url'),
  )
  .join('.')
function event(type, payload) {
  return `event: ${type}\ndata: ${JSON.stringify({ type, ...payload })}\n\n`
}
function fixtureSse(responseNumber, reference) {
  const id = `resp_${responseNumber}`
  return (
    event('response.created', { response: { id } }) +
    (responseNumber === 1
      ? event('response.output_item.done', {
          item: {
            type: 'function_call',
            call_id: 'call_fixture',
            name: 'imagegen',
            namespace: 'image_gen',
            arguments: JSON.stringify({
              prompt: 'Edit the approved synthetic fixture.',
              referenced_image_paths: [reference],
            }),
          },
        })
      : event('response.output_item.done', {
          item: {
            type: 'message',
            role: 'assistant',
            id: 'msg_fixture',
            content: [{ type: 'output_text', text: 'Done.' }],
          },
        })) +
    event('response.completed', {
      response: { id, usage: { input_tokens: 0, output_tokens: 0, total_tokens: 0 } },
    })
  )
}
const home = await realpath(await mkdtemp(join(tmpdir(), 'irodori-retouch-hook-')))
const reference = join(home, 'fixture.png')
const hookScript = join(home, 'guard.mjs')
const hookLog = join(home, 'hook-invocations')
const configPath = join(home, 'config.toml')
let routeLog = []
let responses = 0
let mockFailure
const proxy = createServer(async (req, res) => {
  const path = req.url
  routeLog.push([req.method, path])
  if (req.method !== 'POST') {
    res.writeHead(404).end()
    return
  }
  const chunks = []
  let length = 0
  for await (const piece of req) {
    length += piece.length
    if (length > 1024 * 1024) {
      res.writeHead(413).end()
      return
    }
    chunks.push(piece)
  }
  if (path === '/v1/responses') {
    if (responses === 0) {
      try {
        const raw = Buffer.concat(chunks)
        const body =
          req.headers['content-encoding'] === 'zstd'
            ? zstdDecompressSync(raw, { maxOutputLength: 1024 * 1024 })
            : raw
        const { tools } = JSON.parse(body)
        assert(tools.some(({ type, name }) => type === 'namespace' && name === 'image_gen'))
      } catch (error) {
        mockFailure = error
        res.writeHead(400).end()
        return
      }
    }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    res.end(fixtureSse(++responses, reference))
    return
  }
  if (['/v1/images/edits', '/v1/images/generations'].includes(path)) {
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ created: 1, data: [{ b64_json: png }] }))
    return
  }
  res.writeHead(404, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify({ error: { message: 'Fixture has no route for this request' } }))
})
proxy.on('connect', (_request, socket) => socket.destroy())
await Promise.all([
  writeFile(reference, pngBytes),
  writeFile(
    join(home, 'auth.json'),
    JSON.stringify({
      auth_mode: 'chatgpt',
      OPENAI_API_KEY: null,
      tokens: {
        id_token: token,
        access_token: token,
        refresh_token: 'unused-fixture-token',
        account_id: 'fixture-account',
      },
      last_refresh: new Date().toISOString(),
    }),
    { mode: 0o600 },
  ),
  writeFile(
    hookScript,
    `import { appendFile } from 'node:fs/promises'
let input = ''
for await (const chunk of process.stdin) input += chunk
const event = JSON.parse(input)
await appendFile(${JSON.stringify(hookLog)}, JSON.stringify({name: event.tool_name, hook: event.hook_event_name}) + '\\n')
if (process.env.IR_TEST_HOOK === 'deny') {
  console.log(JSON.stringify({hookSpecificOutput:{hookEventName:'PreToolUse',permissionDecision:'deny',permissionDecisionReason:'Explicit fixture denial'}}))
} else if (process.env.IR_TEST_HOOK === 'malformed') {
  console.log('{"hookSpecificOutput":')
} else if (process.env.IR_TEST_HOOK === 'error') {
  console.error('fixture process failed')
  process.exitCode = 1
} else if (process.env.IR_TEST_HOOK === 'timeout') {
  await new Promise((resolve) => setTimeout(resolve, 10000))
}
`,
  ),
])
proxy.listen(0, '127.0.0.1')
await once(proxy, 'listening')
const base = `http://127.0.0.1:${proxy.address().port}`
const config = `model = "gpt-5.4"
openai_base_url = "${base}/v1"
chatgpt_base_url = "${base}/backend-api"
cli_auth_credentials_store = "file"
approval_policy = "never"
sandbox_mode = "read-only"
web_search = "disabled"
[features]
hooks = true
image_generation = true
apps = false
plugins = false
view_image = false
shell_tool = false
request_permissions_tool = false
memories = false
`
const shQuote = (value) => "'" + value.replaceAll("'", "'\\''") + "'"
const hook = [process.execPath, hookScript].map(shQuote).join(' ')
await writeFile(
  join(home, 'hooks.json'),
  JSON.stringify({
    hooks: {
      PreToolUse: [{ matcher: '*', hooks: [{ type: 'command', command: hook, timeout: 3 }] }],
    },
  }),
)
await writeFile(configPath, config)
function makeClient(mode) {
  const child = spawn('codex', ['app-server', '--stdio'], {
    cwd: home,
    detached: true,
    env: {
      PATH: process.env.PATH,
      HOME: home,
      CODEX_HOME: home,
      LANG: 'en_US.UTF-8',
      IR_TEST_HOOK: mode,
      HTTP_PROXY: base,
      HTTPS_PROXY: base,
      ALL_PROXY: base,
      NO_PROXY: '127.0.0.1',
    },
    stdio: ['pipe', 'pipe', 'pipe'],
  })
  const pending = new Map()
  const notifications = []
  let diagnostics = ''
  child.on('error', (error) => {
    diagnostics += error.message
  })
  let requestId = 0
  child.stderr.on('data', (value) => {
    diagnostics += value
  })
  const reader = createInterface({ input: child.stdout, crlfDelay: Infinity })
  reader.on('line', (line) => {
    const obj = JSON.parse(line)
    if (obj.id && pending.has(obj.id)) {
      const callback = pending.get(obj.id)
      pending.delete(obj.id)
      callback(obj)
    } else {
      notifications.push(obj)
    }
  })
  return {
    notifications,
    get diagnostics() {
      return diagnostics
    },
    request(method, params) {
      const id = ++requestId
      const request = { id, method, params }
      return new Promise((resolve, reject) => {
        const timeout = setTimeout(
          () => reject(new Error(`Timeout ${method}: ${diagnostics}`)),
          12000,
        )
        pending.set(id, (result) => {
          clearTimeout(timeout)
          if (result.error) reject(new Error(JSON.stringify(result.error)))
          else resolve(result.result)
        })
        child.stdin.write(JSON.stringify(request) + '\n')
      })
    },
    notify(method) {
      child.stdin.write(JSON.stringify({ method }) + '\n')
    },
    async stop() {
      if (!child.pid || child.exitCode !== null || child.signalCode !== null) return
      const signalGroup = (signal) => {
        try {
          process.kill(-child.pid, signal)
        } catch (error) {
          if (error.code !== 'ESRCH') throw error
        }
      }
      const closed = once(child, 'close')
      child.stdin.end()
      try {
        signalGroup('SIGTERM')
        if (await Promise.race([closed.then(() => false), delay(1000, true, { ref: false })])) {
          signalGroup('SIGKILL')
          await closed
        }
      } finally {
        signalGroup('SIGKILL')
      }
    },
  }
}
async function withClient(mode, inspect) {
  const client = makeClient(mode)
  try {
    await client.request('initialize', {
      clientInfo: { name: 'irodori-retouch-feasibility', version: '1' },
      capabilities: {},
    })
    client.notify('initialized')
    return await inspect(client)
  } finally {
    await client.stop()
  }
}
try {
  const handler = await withClient('allow', async (client) => {
    const { data } = await client.request('hooks/list', { cwds: [home] })
    assert.equal(data[0].hooks.length, 1)
    const [hook] = data[0].hooks
    assert.equal(hook.trustStatus, 'untrusted')
    assert.equal(hook.sourcePath, join(home, 'hooks.json'))
    return hook
  })
  // Trust only this exact command in the temporary synthetic profile.
  await writeFile(
    configPath,
    config +
      `[hooks.state.${JSON.stringify(handler.key)}]\ntrusted_hash = ${JSON.stringify(handler.currentHash)}\n`,
  )
  const cases = []
  for (const mode of ['allow', 'deny', 'malformed', 'error', 'timeout']) {
    routeLog = []
    responses = 0
    await withClient(mode, async (client) => {
      const result = await client.request('thread/start', { ephemeral: true, cwd: home })
      const threadId = result.thread.id
      const config = await client.request('hooks/list', { threadId })
      assert.equal(config.data[0].hooks[0].trustStatus, 'trusted')
      const started = await client.request('turn/start', {
        threadId,
        input: [{ type: 'text', text: 'Run the synthetic fixture.' }],
      })
      const end = Date.now() + 20000
      while (!client.notifications.some((n) => n.method === 'turn/completed') && Date.now() < end) {
        await delay(50)
      }
      const completed = client.notifications.find((n) => n.method === 'turn/completed')
      assert.equal(mockFailure, undefined)
      assert.equal(completed?.params.turn.status, 'completed', client.diagnostics)
      const images = client.notifications.filter(
        (n) => n.method === 'item/completed' && n.params?.item?.type === 'imageGeneration',
      )
      const imageRequests = routeLog.filter(
        ([method, path]) => method === 'POST' && path.startsWith('/v1/images/'),
      )
      if (mode === 'deny') {
        assert.deepEqual(imageRequests, [])
        assert.equal(images.length, 0)
      } else {
        assert.deepEqual(imageRequests, [['POST', '/v1/images/edits']])
        assert.equal(images.length, 1)
        const { item } = images[0].params
        assert.equal(images[0].params.threadId, threadId)
        assert.equal(images[0].params.turnId, started.turn.id)
        assert.equal(item.status, 'completed')
        assert.deepEqual(item.inputImages, [{ path: reference, sha256: referenceSha }])
        const savedPath = await realpath(item.savedPath)
        assert(savedPath.startsWith(join(home, 'generated_images', threadId) + sep))
        assert((await readFile(savedPath)).equals(pngBytes))
      }
      cases.push({
        hookMode: mode,
        trustStatus: config.data[0].hooks[0].trustStatus,
        imageRequests: imageRequests.length,
        verifiedImageResult: images.length === 1,
      })
    })
  }
  const hookEvents = (await readFile(hookLog, 'utf8'))
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
  assert.deepEqual(
    hookEvents,
    cases.map(() => ({ name: 'image_genimagegen', hook: 'PreToolUse' })),
  )
  console.log(
    JSON.stringify(
      {
        cli: codexVersion,
        platform: `${process.platform} ${process.arch}`,
        node: process.version,
        elapsedSeconds: Math.round((performance.now() - startedAt) / 100) / 10,
        provider: 'loopback fixture',
        cases,
        outcome: 'A trusted hook failure permits image dispatch.',
      },
      null,
      2,
    ),
  )
} finally {
  proxy.closeAllConnections()
  await new Promise((resolve) => proxy.close(resolve))
  await rm(home, { recursive: true, force: true })
}
