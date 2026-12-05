import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import {
  chmod,
  mkdir,
  mkdtemp,
  open,
  readdir,
  realpath,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises'
import { basename, delimiter, dirname, join } from 'node:path'
import { promisify } from 'node:util'
import { bundledNodeExecutable, discoverCodex } from '../agent/config'
import { object, RetouchAppServer } from './app-server'
import {
  textureNamespace,
  textureTools,
  textureInstruction,
  type TextureAnalysis,
} from './texture-analysis'
import type { TextureRefinementResult } from '../../shared/retouch'
import { assertCandidateHeader, verifyCandidate } from './candidate'

export function retouchGenerationAvailable(allowLinuxDevelopment = false) {
  return (
    (process.platform === 'darwin' && process.arch === 'arm64') ||
    (allowLinuxDevelopment && process.platform === 'linux' && process.arch === 'x64')
  )
}

export interface RetouchProviderInput {
  context: Uint8Array
  guide: Uint8Array
  side: number
  instruction: string
  alignmentGuides?: boolean
}

export type RetouchProviderPhase = 'connecting' | 'generating' | 'validating'
export interface RetouchProviderResult {
  png: Uint8Array
  sha256: string
}

export class RetouchProviderError extends Error {
  constructor(
    readonly code: 'sign-in' | 'unavailable' | 'timeout' | 'failed',
    message: string,
    cause?: unknown,
  ) {
    super(message, { cause })
  }
}

const run = promisify(execFile)
const maxAuthBytes = 512 * 1024
const jobTimeout = 120_000
const supportedVersion = /^codex-cli 0\.17\d\.(?:0|[1-9]\d*)$/
const permissionName = 'irodori-retouch'
const filesystem = { ':root': 'deny', ':minimal': 'read', ':workspace_roots': { '.': 'read' } }
const directNamespace = (generation: boolean) => (generation ? 'image_gen' : textureNamespace)
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const signIn = () =>
  new RetouchProviderError('sign-in', 'Sign in to ChatGPT in the Irodori Console, then retry.')

function digest(bytes: Uint8Array) {
  return createHash('sha256').update(bytes).digest('hex')
}

async function readPrivateFile(path: string, limit: number) {
  if ((await realpath(path)) !== path) throw new Error('Unexpected Retouch file location.')
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const stat = await file.stat()
    if (!stat.isFile() || stat.nlink !== 1 || stat.size < 1 || stat.size > limit)
      throw new Error('Invalid Retouch file size or type.')
    const bytes = Buffer.alloc(stat.size + 1)
    let length = 0
    while (length < bytes.length) {
      const { bytesRead } = await file.read(bytes, length, bytes.length - length, length)
      if (!bytesRead) break
      length += bytesRead
    }
    if (length !== stat.size) throw new Error('The Retouch file changed during validation.')
    return bytes.subarray(0, length)
  } finally {
    await file.close()
  }
}

function toml(value: unknown): string {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return `{${Object.entries(value)
      .map(([key, entry]) => `${JSON.stringify(key)}=${toml(entry)}`)
      .join(',')}}`
  }
  return JSON.stringify(value)
}

export async function retouchLaunchArguments(
  executable: string,
  cwd: string,
  env: NodeJS.ProcessEnv,
  signal: AbortSignal,
  generation: boolean,
) {
  const options = { cwd, env, signal, timeout: 10_000, maxBuffer: 256 * 1024 }
  const { stdout: version } = await run(executable, ['--version'], options)
  if (!supportedVersion.test(version.trim()))
    throw new RetouchProviderError(
      'unavailable',
      'Retouch requires a stable Codex CLI release in the 0.170.x–0.179.x range.',
    )
  const { stdout } = await run(executable, ['--no-daemon', '-C', cwd, 'features', 'list'], options)
  const flags: Record<string, boolean> = {}
  for (const line of stdout.trim().split(/\r?\n/)) {
    const match = line.match(
      /^([a-z][a-z0-9_.]*)\s+(stable|under development|experimental|deprecated|removed)\s+(true|false)\s*$/,
    )
    if (!match) throw new Error('Invalid Codex feature inventory.')
    if (match[2] !== 'removed') flags[match[1]] = generation && match[1] === 'image_generation'
  }
  if (flags.image_generation !== generation || flags.hooks !== false || flags.shell_tool !== false)
    throw new Error('The required Retouch features are unavailable.')
  const overrides = Object.entries({
    default_permissions: permissionName,
    permissions: { [permissionName]: { filesystem } },
    features: {
      ...flags,
      code_mode: { enabled: false, direct_only_tool_namespaces: [directNamespace(generation)] },
    },
    model: 'gpt-6.2-sol',
    model_provider: 'openai',
    cli_auth_credentials_store: 'file',
    approval_policy: 'never',
    web_search: 'disabled',
    check_for_update_on_startup: false,
    project_doc_max_bytes: 0,
    allow_login_shell: false,
    'analytics.enabled': false,
    'agents.enabled': false,
    'plugins._default.enabled': false,
    'skills.include_instructions': false,
    'skills.bundled.enabled': false,
  }).flatMap(([key, value]) => ['-c', `${key}=${toml(value)}`])
  return {
    args: ['--no-daemon', '--strict-config', '-C', cwd, ...overrides, 'app-server', '--stdio'],
    flags,
    version: version.trim(),
  }
}

export function verifyRetouchRestrictions(
  config: Record<string, unknown>,
  flags: Record<string, boolean>,
) {
  const permissions = object(config.permissions)
  const actual = object(object(permissions[permissionName]).filesystem)
  const features = object(config.features)
  const mode = object(features.code_mode)
  const disabled = [
    'hooks',
    'shell_tool',
    'unified_exec_tty',
    'apps',
    'plugins',
    'view_image',
    'browser_use',
    'computer_use',
    'request_permissions_tool',
  ]
  if (
    config.default_permissions !== permissionName ||
    actual[':root'] !== 'deny' ||
    actual[':minimal'] !== 'read' ||
    Object.keys(actual).some(
      (key) => !Object.hasOwn(filesystem, key) && key !== 'glob_scan_max_depth',
    ) ||
    JSON.stringify(actual[':workspace_roots']) !== '{".":"read"}' ||
    Object.keys(object(object(permissions[permissionName]).network)).length !== 0 ||
    config.project_doc_max_bytes !== 0 ||
    config.approval_policy !== 'never' ||
    config.web_search !== 'disabled' ||
    config.model_provider !== 'openai' ||
    config.cli_auth_credentials_store !== 'file' ||
    object(config.agents).enabled !== false ||
    object(config.skills).include_instructions !== false ||
    object(object(config.skills).bundled).enabled !== false ||
    object(object(config.plugins)._default).enabled !== false ||
    features.image_generation !== flags.image_generation ||
    mode.enabled !== false ||
    JSON.stringify(mode.direct_only_tool_namespaces) !==
      JSON.stringify([directNamespace(flags.image_generation)]) ||
    disabled.some((key) => features[key] !== false) ||
    Object.entries(features).some(
      ([key, value]) => key !== 'code_mode' && value !== false && flags[key] !== true,
    ) ||
    Object.values(object(config.mcp_servers)).some((entry) => object(entry).enabled !== false)
  )
    throw new Error('Codex did not apply the required Retouch restrictions.')
}

function verifyAccountEndpoints(config: Record<string, unknown>) {
  for (const [value, origin] of [
    [config.openai_base_url, 'https://api.openai.com'],
    [config.chatgpt_base_url, 'https://chatgpt.com'],
  ]) {
    if (value === null || value === undefined) continue
    const url = typeof value === 'string' ? new URL(value) : undefined
    if (!url || url.origin !== origin || url.username || url.password)
      throw new Error('Codex selected an unexpected account endpoint.')
  }
}

type Reference = { path: string; sha256: string }

function prompt(references: Reference[], instruction: string, alignmentGuides?: boolean) {
  return [
    'Use image_gen.imagegen to edit the square photograph crop for Irodori.',
    `Set referenced_image_paths to exactly these two PNG files in this order: ${JSON.stringify(references.map(({ path }) => path))}.`,
    'The first PNG is the photograph. The second is a guide only. Red marks the repair area. Green marks protected detail to keep. Leave black surroundings unchanged. Follow the guide without drawing its markings into the photograph.',
    ...(alignmentGuides
      ? [
          'Blue marks alignment guides, shown as magenta where blue overlaps red. Continue the visible straight edges through the repair along these guides. Match the width, color, spacing and perspective of the original features at both ends. Render the actual features rather than the guide markings.',
        ]
      : []),
    'Match the original framing, subject scale, perspective, lighting, and background structure. Return a photorealistic opaque square with no border or annotations.',
    `Requested repair: ${JSON.stringify(instruction)}`,
  ].join('\n')
}

function waitForTurn(
  client: RetouchAppServer,
  completed: Promise<Record<string, unknown>>,
  signal: AbortSignal,
) {
  return new Promise<Record<string, unknown>>((resolve, reject) => {
    const abort = () => reject(signal.reason)
    signal.addEventListener('abort', abort, { once: true })
    if (signal.aborted) abort()
    void Promise.race([completed, client.stopped()])
      .then(resolve, reject)
      .finally(() => {
        signal.removeEventListener('abort', abort)
      })
  })
}

export class CodexRetouchProvider {
  private running = false
  private readonly directory: string

  constructor(
    private profile: string,
    private executable?: () => string | undefined,
    private validate = verifyCandidate,
    private allowLinuxDevelopment = false,
  ) {
    this.directory = join(profile, 'agent', 'retouch-jobs')
  }

  async open() {
    const root = await realpath(this.directory).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return undefined
      throw error
    })
    if (!root) return
    const directories = await readdir(root)
    await Promise.all(
      directories
        .filter((entry) => /^job-[a-z0-9]{6}$/i.test(entry))
        .map((entry) => removeJob(join(root, entry))),
    )
  }

  async generate(
    input: RetouchProviderInput,
    cancellation: AbortSignal,
    onProgress?: (phase: RetouchProviderPhase) => void,
  ): Promise<RetouchProviderResult> {
    return this.run(input, cancellation, onProgress)
  }

  async refine(
    analysis: TextureAnalysis,
    cancellation: AbortSignal,
  ): Promise<TextureRefinementResult> {
    if (process.platform !== 'linux' || !this.allowLinuxDevelopment)
      throw new RetouchProviderError(
        'unavailable',
        'Texture analysis requires the Bazzite Retouch development opt-in.',
      )
    return this.run(analysis, cancellation)
  }

  private async run(
    input: TextureAnalysis,
    cancellation: AbortSignal,
  ): Promise<TextureRefinementResult>
  private async run(
    input: RetouchProviderInput,
    cancellation: AbortSignal,
    onProgress?: (phase: RetouchProviderPhase) => void,
  ): Promise<RetouchProviderResult>
  private async run(
    input: RetouchProviderInput | TextureAnalysis,
    cancellation: AbortSignal,
    onProgress?: (phase: RetouchProviderPhase) => void,
  ): Promise<RetouchProviderResult | TextureRefinementResult> {
    const analysis = 'call' in input ? input : undefined
    if (this.running) throw new RetouchProviderError('failed', 'A Retouch job is already running.')
    if (!retouchGenerationAvailable(this.allowLinuxDevelopment))
      throw new RetouchProviderError(
        'unavailable',
        'Retouch generation is unavailable on this device.',
      )
    this.running = true
    const deadline = AbortSignal.timeout(analysis ? 300_000 : jobTimeout)
    const signal = AbortSignal.any([cancellation, deadline])
    let job: string | undefined
    let client: RetouchAppServer | undefined
    let activeTurn: { threadId: string; turnId: string } | undefined
    let stopTools: (() => void) | undefined
    let ready = false
    try {
      signal.throwIfAborted()
      onProgress?.('connecting')
      if ('context' in input) {
        assertCandidateHeader(input.context, input.side, 1024, true)
        assertCandidateHeader(input.guide, input.side, 1024, true)
        if (!input.instruction.trim() || input.instruction.length > 2000)
          throw new Error('Invalid Retouch instruction.')
      }
      const executable = await discoverCodex(this.executable?.()).catch(() => {
        throw new RetouchProviderError(
          'unavailable',
          'Install Codex or choose its executable in the Irodori Console.',
        )
      })
      let authPath: string
      try {
        const dedicatedHome = await realpath(join(this.profile, 'agent', 'codex'))
        authPath = join(dedicatedHome, 'auth.json')
        const auth = await readPrivateFile(authPath, maxAuthBytes)
        if (object(JSON.parse(auth.toString('utf8'))).auth_mode !== 'chatgpt') throw signIn()
      } catch {
        throw signIn()
      }
      await mkdir(this.directory, { recursive: true, mode: 0o700 })
      job = await realpath(await mkdtemp(join(this.directory, 'job-')))
      const home = join(job, 'home'),
        codex = join(job, 'codex'),
        cwd = join(job, 'workspace')
      await Promise.all([home, codex, cwd].map((path) => mkdir(path, { mode: 0o700 })))
      // Codex follows the credential link for atomic renewal and commit locking.
      // Both depend on one sign-in file. The link and credentials are outside the model workspace.
      await symlink(authPath, join(codex, 'auth.json'))
      const references =
        'context' in input
          ? await Promise.all(
              (
                [
                  ['context.png', input.context],
                  ['guide.png', input.guide],
                ] as const
              ).map(async ([name, bytes]) => {
                const path = join(cwd, name)
                await writeFile(path, bytes, { mode: 0o400, flag: 'wx' })
                return { path, sha256: digest(bytes) }
              }),
            )
          : []
      await chmod(cwd, 0o500)
      const env = {
        HOME: home,
        CODEX_HOME: codex,
        PATH: [dirname(bundledNodeExecutable()), process.env.PATH].filter(Boolean).join(delimiter),
        LANG: 'en_US.UTF-8',
      }
      const { args, flags } = await retouchLaunchArguments(executable, cwd, env, signal, !analysis)
      const scope: { threadId?: string; turnId?: string } = {}
      const completions = new Map<unknown, Record<string, unknown>>()
      let finish!: (params: Record<string, unknown>) => void
      const completed = new Promise<Record<string, unknown>>((resolve) => {
        finish = resolve
      })
      const images: Record<string, unknown>[] = []
      signal.throwIfAborted()
      let confirmTurn!: () => void
      const turnReady = new Promise<void>((resolve) => {
        confirmTurn = resolve
      })
      let acceptingTools = true
      stopTools = () => {
        acceptingTools = false
        confirmTurn()
      }
      client = new RetouchAppServer(
        executable,
        args,
        cwd,
        env,
        (method, params) => {
          if (signal.aborted || !scope.threadId || params.threadId !== scope.threadId) return
          if (method === 'turn/completed') {
            const id = object(params.turn).id
            if (!completions.has(id) && completions.size < 32) {
              completions.set(id, params)
              if (scope.turnId === id) finish(params)
            }
          }
          if (
            method === 'item/completed' &&
            object(params.item).type === 'imageGeneration' &&
            (!scope.turnId || params.turnId === scope.turnId) &&
            !completions.has(params.turnId)
          ) {
            if (images.length >= 32) throw new Error('Too many generated images.')
            const { status, savedPath, inputImages } = object(params.item)
            images.push({ turnId: params.turnId, item: { status, savedPath, inputImages } })
          }
        },
        analysis
          ? async (params) => {
              if (!scope.threadId || params.threadId !== scope.threadId)
                throw new Error('Inactive texture thread.')
              await turnReady
              signal.throwIfAborted()
              if (
                !acceptingTools ||
                !scope.turnId ||
                params.turnId !== scope.turnId ||
                completions.has(scope.turnId) ||
                params.namespace !== textureNamespace ||
                typeof params.tool !== 'string'
              )
                throw new Error('Inactive texture turn.')
              const contentItems = await analysis.call(params.tool, object(params.arguments))
              signal.throwIfAborted()
              return { success: true, contentItems }
            }
          : undefined,
      )
      await client.request(
        'initialize',
        {
          clientInfo: { name: 'irodori-retouch', version: '1' },
          capabilities: { experimentalApi: true },
        },
        signal,
      )
      client.notify('initialized')
      const { config } = await client.request('config/read', { cwd, includeLayers: false }, signal)
      verifyRetouchRestrictions(object(config), flags)
      verifyAccountEndpoints(object(config))
      const { account } = await client
        .request('account/read', { refreshToken: false }, signal)
        .catch((error) => {
          signal.throwIfAborted()
          throw new RetouchProviderError('sign-in', signIn().message, error)
        })
      if (object(account).type !== 'chatgpt') throw signIn()
      const started = await client.request(
        'thread/start',
        {
          ...(analysis
            ? {
                dynamicTools: [
                  {
                    type: 'namespace',
                    name: textureNamespace,
                    description: 'Review and sample texture on this frozen Irodori photograph.',
                    tools: textureTools,
                  },
                ],
              }
            : {}),
          ephemeral: true,
          cwd,
          runtimeWorkspaceRoots: [cwd],
          permissions: permissionName,
        },
        signal,
      )
      const threadId = object(started.thread).id
      const activeProfile = object(started.activePermissionProfile)
      if (
        typeof threadId !== 'string' ||
        !uuid.test(threadId) ||
        started.cwd !== cwd ||
        activeProfile.id !== permissionName ||
        activeProfile.extends !== null ||
        JSON.stringify(started.runtimeWorkspaceRoots) !== JSON.stringify([cwd]) ||
        started.approvalPolicy !== 'never' ||
        started.modelProvider !== 'openai' ||
        JSON.stringify(started.instructionSources) !== '[]'
      )
        throw new Error('Codex did not open the approved Retouch workspace.')
      scope.threadId = threadId
      ready = true
      onProgress?.('generating')
      const { turn } = await client.request(
        'turn/start',
        {
          threadId,
          input: [
            {
              type: 'text',
              text:
                'context' in input
                  ? prompt(references, input.instruction, input.alignmentGuides)
                  : textureInstruction,
            },
          ],
        },
        signal,
      )
      const turnId = object(turn).id
      if (typeof turnId !== 'string' || !uuid.test(turnId)) throw new Error('Invalid Codex turn.')
      scope.turnId = turnId
      confirmTurn()
      activeTurn = { threadId, turnId }
      const finished = completions.get(turnId) ?? (await waitForTurn(client, completed, signal))
      if (object(object(finished.turn).error).codexErrorInfo === 'unauthorized') throw signIn()
      if (object(finished.turn).id !== turnId || object(finished.turn).status !== 'completed')
        throw new Error('Codex did not complete the approved Retouch turn.')
      acceptingTools = false
      activeTurn = undefined
      await client.stop()
      client = undefined
      signal.throwIfAborted()
      if (analysis) return analysis.result()
      if (!('context' in input)) throw new Error('Invalid Retouch job.')
      onProgress?.('validating')
      await Promise.all(
        references.map(async ({ path, sha256 }) => {
          if (digest(await readPrivateFile(path, 16 * 1024 * 1024)) !== sha256)
            throw new Error('The approved Retouch inputs changed.')
        }),
      )
      const root = join(codex, 'generated_images', threadId)
      for (const event of images.reverse()) {
        signal.throwIfAborted()
        if (event.turnId !== turnId) continue
        const item = object(event.item)
        if (item.status !== 'completed' || !matchingReferences(item.inputImages, references))
          continue
        const path = item.savedPath
        if (
          typeof path !== 'string' ||
          path !== join(root, basename(path)) ||
          !path.endsWith('.png')
        )
          continue
        try {
          const png = await readPrivateFile(path, 16 * 1024 * 1024)
          assertCandidateHeader(png, input.side, 2048)
          await this.validate(png, signal)
          signal.throwIfAborted()
          return { png, sha256: digest(png) }
        } catch {
          // Only a complete, matching, verified PNG can be offered as the candidate.
          signal.throwIfAborted()
        }
      }
      throw new RetouchProviderError(
        'failed',
        'Codex did not return a valid candidate for the approved crop and guide. Retry to generate again.',
      )
    } catch (error) {
      cancellation.throwIfAborted()
      if (deadline.aborted)
        throw new RetouchProviderError(
          'timeout',
          analysis
            ? 'Console texture analysis timed out.'
            : 'Codex Retouch timed out after 120 seconds. Retry to generate again.',
        )
      if (error instanceof RetouchProviderError) throw error
      throw new RetouchProviderError(
        ready ? 'failed' : 'unavailable',
        ready
          ? analysis
            ? error instanceof Error &&
              /^(?:Codex |Console ended |Invalid Codex turn|The Codex connection)/.test(
                error.message,
              )
              ? error.message
              : 'Console could not complete the texture review.'
            : 'Codex could not complete this Retouch job. Retry to generate again.'
          : 'Codex could not start an isolated Retouch job. Check the Console connection and retry.',
        error,
      )
    } finally {
      try {
        stopTools?.()
        await client?.stop(activeTurn)
      } finally {
        try {
          if (job) await removeJob(job)
        } finally {
          this.running = false
        }
      }
    }
  }
}

async function removeJob(job: string) {
  if ((await realpath(job).catch(() => undefined)) === job) {
    const workspace = join(job, 'workspace')
    if ((await realpath(workspace).catch(() => undefined)) === workspace)
      await chmod(workspace, 0o700)
    await rm(job, { recursive: true, force: true })
  }
}

function matchingReferences(value: unknown, approved: Reference[]) {
  return (
    Array.isArray(value) &&
    value.length === approved.length &&
    approved.every((ref, index) => {
      const actual = object(value[index])
      return actual.path === ref.path && actual.sha256 === ref.sha256
    })
  )
}
