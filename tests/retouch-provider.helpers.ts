import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'

export type RetouchTestProviderMode =
  'valid' | 'invalid' | 'bad-config' | 'foreign-endpoint' | 'cancel' | 'shifted-context'

/** Install an isolated executable for Irodori's normal selected-Codex path. */
export async function installRetouchTestProvider(
  userDataDir: string,
  mode: RetouchTestProviderMode = 'valid',
  version = '0.170.0',
) {
  const agent = join(userDataDir, 'agent')
  const home = join(agent, 'codex')
  const executable = join(agent, 'codex-fixture.mjs')
  const outside = join(agent, 'outside.png')
  const log = join(agent, 'retouch-codex-calls.txt')
  const candidate = await sharp({
    create: { width: 1024, height: 1024, channels: 3, background: '#987723' },
  })
    .png()
    .toBuffer()
  await mkdir(home, { recursive: true })
  await Promise.all([
    writeFile(join(home, 'auth.json'), '{"auth_mode":"chatgpt"}', { mode: 0o600 }),
    writeFile(join(agent, 'conversation.json'), JSON.stringify({ id: null, executable })),
    writeFile(outside, candidate),
    writeFile(executable, fakeCodex(mode, outside, log, candidate, version), { mode: 0o700 }),
  ])
  return { executable, log, candidate }
}

function fakeCodex(
  mode: RetouchTestProviderMode,
  outside: string,
  log: string,
  selected: Buffer,
  version: string,
) {
  return `#!/usr/bin/env node
import { appendFileSync, mkdirSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import assert from 'node:assert/strict'
const mode = ${JSON.stringify(mode)}
const outside = ${JSON.stringify(outside)}
const log = ${JSON.stringify(log)}
const selected = Buffer.from(${JSON.stringify(selected.toString('base64'))}, 'base64')
async function shiftedContext(input) {
  const sharp = (await import(${JSON.stringify(import.meta.resolve('sharp'))})).default
  const { data, info } = await sharp(input).toColourspace('srgb').removeAlpha().raw()
    .toBuffer({ resolveWithObject: true })
  const gains = [0.96, 1.065, 1.1]
  const biases = [0.005, 0.015, 0.015]
  for (let index = 0; index < data.length; index++) {
    const encoded = data[index] / 255
    const linear = encoded <= 0.04045 ? encoded / 12.92 : ((encoded + 0.055) / 1.055) ** 2.4
    const channel = index % 3
    const shifted = Math.min(1, linear * gains[channel] + biases[channel])
    const result = shifted <= 0.0031308 ? shifted * 12.92 : 1.055 * shifted ** (1 / 2.4) - 0.055
    data[index] = Math.round(result * 255)
  }
  return sharp(data, { raw: info }).png().toBuffer()
}
const flags = Object.fromEntries('hooks shell_tool unified_exec_tty apps plugins view_image browser_use computer_use request_permissions_tool'.split(' ').map((name) => [name, false]))
if (process.argv.includes('--version')) { console.log('codex-cli', ${JSON.stringify(version)}); process.exit() }
if (process.argv.includes('features')) {
  console.log('image_generation stable true')
  for (const name of Object.keys(flags)) console.log(name, 'stable false')
  process.exit()
}
const threadId = '11111111-1111-1111-1111-111111111111'
const turnId = '22222222-2222-2222-2222-222222222222'
const oldTurn = '33333333-3333-3333-3333-333333333333'
const cwd = process.cwd()
const response = (message) => process.stdout.write(JSON.stringify(message) + '\\n')
const notice = (method, params) => response({ method, params })
let publishCandidate
const texture = readdirSync(cwd).length===0
let step=0,box,suggestion
const invoke=(tool,args,turn=turnId)=>response({id:'tool-'+(++step),method:'item/tool/call',params:{threadId,turnId:turn,callId:'call-'+step,namespace:'irodori_texture',tool,arguments:args}})
for await (const line of createInterface({ input: process.stdin })) {
  const { id, method, params, result } = JSON.parse(line)
  if (typeof id==='string' && id.startsWith('tool-')) {
    if(step===1) {assert.equal(result.success,false);invoke('texture_context',{});continue}
    assert.equal(result.success,true,JSON.stringify(result.contentItems[0]))
    if(step===2) {
      const {repairBounds:b}=JSON.parse(result.contentItems[0].text), edge=Math.min(900,b.size)
      box=[b.x+Math.floor((b.size-edge)/2),b.y+Math.floor((b.size-edge)/2),edge,edge]
      suggestion={target:[[b.x,b.y],[b.x+b.size,b.y],[b.x+b.size,b.y+b.size],[b.x,b.y+b.size]],donor:[0,0,16,16],slope:0.1}
      invoke('texture_inspect',{view:'original',box})
    } else if(step===3) invoke('texture_inspect',{view:'original',box:[0,0,16,16]})
    else if(step===4) invoke('texture_inspect',{view:'fill',box})
    else if(step===5) invoke('texture_preview',suggestion)
    else if(step===6) invoke('texture_inspect',{view:'refined',box})
    else if(step===7) invoke('texture_finish',{choice:'refined',reason:'The sampled texture follows the surface.'})
    else notice('turn/completed',{threadId,turn:{id:turnId,status:'completed'}})
    continue
  }
  if (id === undefined) continue
  const reply = (result) => response({ id, result })
  appendFileSync(log, method + '\\n')
  if (method === 'initialize') reply({})
  if (method === 'config/read') reply({ config: {
    default_permissions: 'irodori-retouch',
    permissions: { 'irodori-retouch': { filesystem: {
      ':root': mode === 'bad-config' ? 'read' : 'deny', ':minimal': 'read', ':workspace_roots': { '.': 'read' },
    } } },
    project_doc_max_bytes: 0, approval_policy: 'never', web_search: 'disabled',
    model_provider: 'openai', cli_auth_credentials_store: 'file',
    ...(mode === 'foreign-endpoint' ? {openai_base_url:'http://127.0.0.1:1/v1'} : {}),
    agents: { enabled: false }, skills: { include_instructions: false, bundled: { enabled: false } },
    plugins: { _default: { enabled: false } },
    features: { ...flags, image_generation: !texture, code_mode: { enabled: false, direct_only_tool_namespaces: [texture?'irodori_texture':'image_gen'] } },
  } })
  if (method === 'account/read') reply({ account: { type: 'chatgpt' } })
  if (method === 'thread/start' && texture) {
    assert.equal(params.dynamicTools.length,1)
    assert.equal(params.dynamicTools[0].name,'irodori_texture')
    assert.deepEqual(params.dynamicTools[0].tools.map(t=>t.name),['texture_context','texture_inspect','texture_preview','texture_finish'])
  }
  if (method === 'thread/start') reply({
    thread: { id: threadId }, cwd, runtimeWorkspaceRoots: [cwd],
    activePermissionProfile: { id: 'irodori-retouch', extends: null },
    approvalPolicy: 'never', modelProvider: 'openai', instructionSources: [],
  })
  if(method==='turn/start' && texture) {
    reply({turn:{id:turnId}})
    invoke('texture_context',{},oldTurn)
    continue
  }
  if (method === 'turn/start') {
    assert.deepEqual(readdirSync(cwd).sort(), ['context.png', 'guide.png'])
    assert(params.input[0].text.includes('Red marks the repair area'))
    const paths = ['context.png', 'guide.png'].map((name) => join(cwd, name))
    const refs = paths.map((path) => ({ path, sha256: createHash('sha256').update(readFileSync(path)).digest('hex') }))
    appendFileSync(log, 'approved-guide ' + refs[1].sha256 + '\\n')
    if (params.input[0].text.includes('Blue marks alignment guides')) appendFileSync(log, 'alignment-instructions\\n')
    const root = join(process.env.CODEX_HOME, 'generated_images', threadId)
    mkdirSync(root, { recursive: true })
    const first = join(root, 'first.png')
    const last = join(root, 'last.png')
    const context = readFileSync(paths[0])
    writeFileSync(first, context)
    writeFileSync(last, mode === 'shifted-context' ? await shiftedContext(context) : selected)
    const link = join(root, 'symlink.png')
    symlinkSync(outside, link)
    const event = (savedPath, inputImages = refs, itemTurn = turnId) => notice('item/completed', {
      threadId, turnId: itemTurn, item: { type: 'imageGeneration', status: 'completed', savedPath, inputImages,
        ...(savedPath === last && mode === 'valid' ? { result: 'x'.repeat(2 * 1024 * 1024) } : {}),
      },
    })
    publishCandidate = () => event(last)
    const finish = (resultTurn) => notice('turn/completed', { threadId, turn: { id: resultTurn, status: 'completed' } })
    reply({ turn: { id: turnId } })
    finish(oldTurn)
    event(first, refs, oldTurn)
    if (mode === 'valid' || mode === 'shifted-context') {
      event(first)
      event(last)
      event(first, refs.slice(0, 1))
      event(outside)
      event(link)
      finish(turnId)
      event(first)
    } else if (mode === 'invalid') {
      event(last, [{ ...refs[0], sha256: '0'.repeat(64) }, refs[1]])
      event(outside)
      event(link)
      finish(turnId)
    }
  }
  if (method === 'turn/interrupt') {
    assert.deepEqual(params, { threadId, turnId })
    publishCandidate?.()
    appendFileSync(log, 'late-candidate' + '\\n')
    notice('turn/completed', { threadId, turn: { id: turnId, status: 'completed' } })
    reply({})
  }
}
`
}
