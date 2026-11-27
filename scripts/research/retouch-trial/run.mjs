// Start the managed photo agent in a fresh App Server thread. All model-visible pixels come through the trial MCP.
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import {
  mkdtemp,
  mkdir,
  chmod,
  lstat,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { promisify } from 'node:util'
import { RetouchAppServer } from '../../../src/main/retouch/app-server.ts'
import { agentInstructions } from '../../../src/main/agent/policy.ts'
import { loadFrame, readJson, saveJson } from './frames.mjs'
import { names } from './tools.mjs'
import { hookConnection } from './hooks.mjs'
import { markingIdentity } from './marking.mjs'

const [action, specPath, outputPath] = process.argv.slice(2)
assert(['live', 'account'].includes(action), 'Use account or live MANIFEST NEW_OUTPUT_DIRECTORY.')
const live = action === 'live'
const profile =
  process.platform === 'darwin'
    ? join(homedir(), 'Library/Application Support/Irodori')
    : join(process.env.XDG_CONFIG_HOME ?? join(homedir(), '.config'), 'Irodori')
const dedicated = await realpath(join(profile, 'agent/codex'))
const auth = join(dedicated, 'auth.json')
const authStat = await lstat(auth)
assert(
  authStat.isFile() && authStat.size > 0 && authStat.size < 512 * 1024,
  'Reconnect ChatGPT in the Irodori Console.',
)
const preferences = await readFile(join(dedicated, 'config.toml'), 'utf8')
const setting = (name) =>
  preferences.match(new RegExp('^' + name + '\\s*=\\s*"([a-zA-Z0-9.:-]+)"', 'm'))?.[1]
const model = setting('model'),
  effort = setting('model_reasoning_effort')
const manifest = live ? await realpath(resolve(specPath)) : null,
  output = live ? resolve(outputPath) : null
let binding
if (live) {
  const frame = await loadFrame(manifest)
  binding = {
    session: randomUUID(),
    photo: frame.photo,
    revision: frame.revision,
    hashes: frame.hashes,
    task: frame.task,
    ...(frame.marking ? { marking: await markingIdentity(frame) } : {}),
  }
  await mkdir(output, { mode: 0o700 })
  await saveJson(join(output, 'binding.json'), binding)
}
const temporary = await mkdtemp(join(tmpdir(), 'irodori-trial-'))
const home = join(temporary, 'home'),
  cwd = join(temporary, 'workspace'),
  codex = join(temporary, 'profile')
const scope = 'irodori-sdr-trial'
const fsPolicy = { ':root': 'deny', ':minimal': 'read', ':workspace_roots': { '.': 'read' } }
const toml = (v) =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
    ? '{' +
      Object.entries(v)
        .map(([k, a]) => JSON.stringify(k) + '=' + toml(a))
        .join(',') +
      '}'
    : JSON.stringify(v)
const childEnv = { HOME: home, CODEX_HOME: codex, PATH: process.env.PATH, LANG: 'en_US.UTF-8' }
const controller = new AbortController()
const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(live ? 720000 : 60000)])
const interrupt = () => controller.abort(new Error('Trial interrupted.'))
process.once('SIGINT', interrupt)
process.once('SIGTERM', interrupt)
let client, threadId, turnId, hook, agentMessage
try {
  await Promise.all([home, cwd, codex].map((dir) => mkdir(dir, { mode: 0o700 })))
  await chmod(cwd, 0o500)
  if (live) {
    childEnv.CODEX_HOME = dedicated
    hook = await hookConnection(binding)
    childEnv.IRODORI_AGENT_CONNECTION = hook.connection
    childEnv.IRODORI_AGENT_TOOLS = JSON.stringify(names)
    childEnv.IRODORI_AGENT_REQUEST = join(temporary, 'request.json')
  } else await symlink(auth, join(codex, 'auth.json'))
  const instruction = join(codex, 'photo-agent.md')
  await writeFile(instruction, agentInstructions(true), { mode: 0o600 })
  const exec = promisify(execFile),
    exe = 'codex',
    options = { cwd, env: childEnv, timeout: 15000, signal, maxBuffer: 256 * 1024 }
  const { stdout: version } = await exec(exe, ['--version'], options)
  const { stdout: inventory } = await exec(
    exe,
    ['--no-daemon', '-C', cwd, 'features', 'list'],
    options,
  )
  const flags = {}
  for (const line of inventory.trim().split(/\r?\n/)) {
    const m = line.match(
      /^([a-z][a-z0-9_.]*)\s+(stable|under development|experimental|deprecated|removed)\s+(true|false)\s*$/,
    )
    assert(m, 'Unrecognized CLI feature inventory.')
    if (m[2] !== 'removed') flags[m[1]] = false
  }
  assert(
    flags.shell_tool === false && flags.image_generation === false,
    'Missing tool restrictions.',
  )
  if (live)
    for (const name of ['hooks', 'code_mode_host', 'code_mode_interrupt']) flags[name] = true
  const args = live
    ? [join(import.meta.dirname, 'mcp.mjs'), manifest, output, childEnv.IRODORI_AGENT_REQUEST]
    : []
  const servers = live
    ? {
        irodori: {
          command: process.execPath,
          args,
          enabled_tools: names,
          default_tools_approval_mode: 'approve',
          required: true,
          startup_timeout_sec: 30,
          tool_timeout_sec: 120,
        },
      }
    : {}
  const config = {
    default_permissions: scope,
    permissions: { [scope]: { filesystem: fsPolicy } },
    features: {
      ...flags,
      code_mode: { enabled: false, direct_only_tool_namespaces: ['mcp__irodori'] },
    },
    model_provider: 'openai',
    ...(model ? { model } : {}),
    ...(effort ? { model_reasoning_effort: effort } : {}),
    model_instructions_file: instruction,
    cli_auth_credentials_store: 'file',
    approval_policy: 'never',
    web_search: 'disabled',
    project_doc_max_bytes: 0,
    allow_login_shell: false,
    check_for_update_on_startup: false,
    'analytics.enabled': false,
    'agents.enabled': false,
    'plugins._default.enabled': false,
    'skills.include_instructions': false,
    'skills.bundled.enabled': false,
    mcp_servers: servers,
  }
  const overrides = Object.entries(config).flatMap(([key, value]) => [
    '-c',
    key + '=' + toml(value),
  ])
  const completions = new Map()
  let finish
  const completed = new Promise((resolve) => {
    finish = resolve
  })
  client = new RetouchAppServer(
    exe,
    ['--no-daemon', '--strict-config', '-C', cwd, ...overrides, 'app-server', '--stdio'],
    cwd,
    childEnv,
    (method, params) => {
      if (!threadId || params.threadId !== threadId) return
      if (method === 'turn/completed') {
        completions.set(params.turn.id, params.turn)
        if (turnId === params.turn.id) finish(params.turn)
      }
      if (method === 'item/completed' && params.item?.type === 'agentMessage')
        agentMessage = params.item.text?.slice(0, 1600)
      if (method === 'item/completed' && params.item?.type === 'mcpToolCall')
        console.log(basename(output), params.item.tool, params.item.status)
    },
  )
  const request = (method, params) => client.request(method, params, signal)
  await request('initialize', {
    clientInfo: { name: 'irodori-console-sdr-trial', version: '1' },
    capabilities: { experimentalApi: true },
  })
  client.notify('initialized')
  const { config: c } = await request('config/read', { cwd, includeLayers: false })
  const permissions = c.permissions?.[scope]
  assert(
    c.default_permissions === scope &&
      permissions?.filesystem?.[':root'] === 'deny' &&
      permissions.filesystem[':minimal'] === 'read' &&
      JSON.stringify(permissions.filesystem[':workspace_roots']) ===
        JSON.stringify(fsPolicy[':workspace_roots']) &&
      !Object.keys(permissions.network ?? {}).length,
    'Unexpected trial workspace permissions.',
  )
  assert(
    Object.keys(permissions.filesystem).every(
      (k) => Object.hasOwn(fsPolicy, k) || k === 'glob_scan_max_depth',
    ),
    'Unexpected readable root.',
  )
  for (const [k, v] of Object.entries(c.features)) {
    if (k === 'code_mode')
      assert(
        v.enabled === false && JSON.stringify(v.direct_only_tool_namespaces) === '["mcp__irodori"]',
        'Unexpected tool routing.',
      )
    else assert(v === (flags[k] ?? false), 'Unexpected enabled feature ' + k)
  }
  assert(
    c.approval_policy === 'never' &&
      c.web_search === 'disabled' &&
      c.project_doc_max_bytes === 0 &&
      c.allow_login_shell === false &&
      c.agents.enabled === false &&
      c.plugins._default.enabled === false &&
      c.skills.include_instructions === false &&
      c.skills.bundled.enabled === false &&
      c.model_instructions_file === instruction &&
      c.model_provider === 'openai' &&
      c.cli_auth_credentials_store === 'file',
    'Unexpected research policy.',
  )
  for (const [value, origin] of [
    [c.openai_base_url, 'https://api.openai.com'],
    [c.chatgpt_base_url, 'https://chatgpt.com'],
  ]) {
    if (value != null) assert(new URL(value).origin === origin, 'Unexpected account endpoint.')
  }
  assert.deepEqual(Object.keys(c.mcp_servers ?? {}), Object.keys(servers))
  if (live) {
    const server = c.mcp_servers.irodori
    assert.equal(server.command, process.execPath)
    assert.deepEqual(server.args, args)
    assert.deepEqual(server.enabled_tools.toSorted(), names.toSorted())
    assert(
      server.required && server.default_tools_approval_mode === 'approve',
      'Unexpected research tools policy.',
    )
  }
  const { account } = await request('account/read', { refreshToken: false })
  assert(account?.type === 'chatgpt', 'Reconnect ChatGPT in the dedicated Irodori Console.')
  console.log(
    version.trim(),
    '| Irodori ChatGPT sign-in |',
    model ?? 'profile default',
    effort ?? '',
  )
  if (live) {
    const started = await request('thread/start', {
      ephemeral: true,
      cwd,
      runtimeWorkspaceRoots: [cwd],
      permissions: scope,
    })
    threadId = started.thread?.id
    assert(
      threadId &&
        started.cwd === cwd &&
        started.activePermissionProfile?.id === scope &&
        started.approvalPolicy === 'never' &&
        started.modelProvider === 'openai' &&
        started.runtimeWorkspaceRoots?.length === 1 &&
        started.runtimeWorkspaceRoots[0] === cwd,
      'Unexpected research thread.',
    )
    hook.bind(threadId)
    const hooks = await request('hooks/list', { threadId })
    const active = hooks.data.flatMap((entry) => entry.hooks).filter((h) => h.enabled)
    assert.deepEqual(
      active.map((h) => h.eventName).sort(),
      ['interrupt', 'preToolUse', 'stop', 'userPromptSubmit'],
      'Missing managed Console hooks.',
    )
    assert(
      active.every(
        (h) => h.trustStatus === 'trusted' && h.sourcePath === join(dedicated, 'hooks.json'),
      ),
      'Review the installed Irodori hooks in the Console.',
    )
    const { data } = await request('mcpServerStatus/list', { threadId })
    const available = data.find((s) => s.name === 'irodori')
    assert.deepEqual(
      Object.keys(available?.tools ?? {}).sort(),
      names.toSorted(),
      'The trial MCP did not expose the four expected tools.',
    )
    const prompt = binding.marking
      ? 'Review one marking in the saved SDR photo. Open irodori_trial_context for the task. Inspect source and saved at native scale using the nativeDetail box. Request the single fixed preview with parent saved and a reason. Inspect p1 at native scale in the same box. Compare the two joins, direction, width, gradual change of brightness and pavement texture. Use irodori_trial_verdict to record whether p1 or saved looks cleaner for this marking, or reject both. Describe unrelated remnants separately. Use only the four trial tools.'
      : 'Work on the single photograph in the Irodori SDR quality trial. Open irodori_trial_context for the frozen task and coordinates. Inspect the original and saved fill at native size. Inspect clean donor areas including distant ones if appropriate. Use the preview tool to mark the defect, select clean source texture and supply both edges of supported bands. All coordinates are native pixels relative to the original trial frame. Inspect the rendered result at Fit and 100%, especially the target joins. You may revise it once after describing what is still wrong. Use irodori_trial_verdict to record your preference or rejection, addressing seams, repeated texture, broken lines and subject remnants. Use only the four trial tools; the preview is the deliverable.'
    const { turn } = await request('turn/start', {
      threadId,
      input: [{ type: 'text', text: prompt }],
    })
    turnId = turn.id
    const aborted = new Promise((_, reject) => {
      if (signal.aborted) reject(signal.reason)
      else signal.addEventListener('abort', () => reject(signal.reason), { once: true })
    })
    const final =
      completions.get(turnId) ?? (await Promise.race([completed, client.stopped(), aborted]))
    const receipt = {
      cli: version.trim(),
      model: started.model,
      effort: started.reasoningEffort ?? effort,
      threadId,
      turnId,
      status: final.status,
    }
    if (final.status !== 'completed') {
      const reason = String(final.error?.message ?? '')
        .replace(/Bearer\s+\S+/gi, '[redacted]')
        .slice(0, 420)
      throw Error(
        'Console turn ' +
          final.status +
          ' ' +
          JSON.stringify(final.error?.codexErrorInfo ?? '') +
          ' ' +
          reason,
      )
    }
    turnId = undefined
    const verdict = await readJson(join(output, 'agent-verdict.json')).catch(() => {
      throw Error('No recorded agent verdict. ' + (agentMessage ?? ''))
    })
    assert.equal(verdict.revision, binding.revision, 'Missing revision-bound verdict.')
    await saveJson(join(output, 'live-receipt.json'), receipt)
    console.log(binding.photo, verdict.choice)
  }
} catch (error) {
  if (live)
    await saveJson(join(output, 'incomplete.json'), {
      message: error.message,
      threadId,
      turnId,
    }).catch(() => {})
  console.error(error.message)
  process.exitCode = 1
} finally {
  await client?.stop(turnId ? { threadId, turnId } : undefined)
  await hook?.close()
  await chmod(cwd, 0o700).catch(() => {})
  await rm(temporary, { recursive: true, force: true })
}
