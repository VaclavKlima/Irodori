import { expect, test } from '@playwright/test'
import { AgentRequestGate, isLiveAgentCall } from '../src/main/agent/request-gate'
import type { EditorContextSnapshot } from '../src/shared/agent'
import { COLLECTION_CHUNK_SIZE } from '../src/shared/contracts'
import { agentSignInUrl, latestAgentSignInUrl } from '../src/main/agent/sign-in-links'
import { agentInstructions, agentTools } from '../src/main/agent/policy'

const a = 'a'.repeat(64),
  b = 'b'.repeat(64),
  session = '00000000-0000-0000-0000-000000000001'
const snapshot = (): EditorContextSnapshot => ({
  workspace: 'editor',
  activePhotoId: a,
  selectedIds: [a],
  transient: { crop: false, saving: false },
})

test('managed assistant chooses a coherent fresh edit and asks before replacing an existing look', () => {
  const instructions = agentInstructions(false)
  expect(instructions).toContain('choose and apply a coherent natural or expressive direction')
  expect(instructions).toContain('strong artistic changes are welcome')
  expect(instructions).toContain('ask whether to refine the current look or create a new one')
  expect(instructions).toContain(
    'An explicit style change or precise follow-up already gives direction',
  )
  expect(instructions).toContain('Preserve unrelated settings and existing work')
})

test('managed assistant uses discoverable operator guidance and confirmed visual evidence', () => {
  const instructions = agentInstructions(false)
  expect(agentTools).toEqual(
    expect.arrayContaining([
      'irodori_get_editing_guidance',
      'irodori_get_photo_presentation_context',
      'irodori_get_mask_preview',
    ]),
  )
  expect(new Set(agentTools).size).toBe(agentTools.length)
  expect(instructions).toContain('Live capabilities and complete typed schemas are authoritative')
  expect(instructions).toContain('do not guess successive payload shapes')
  expect(instructions).toContain('coherent partial patches or mask-operation batches')
  expect(instructions).toContain(
    'For each photo you will edit, capture its actual current appearance before the first mutation',
  )
  expect(instructions).toContain('compare it with that captured starting image')
  expect(instructions).toContain('not a historical revision')
  expect(instructions).toContain(
    'native regions when judging noise, texture, sharpness, mask edges',
  )
  expect(instructions).toContain('never silently replace a stale region with the whole image')
  expect(instructions).toContain(
    'An additional overview supplies scene context without replacing that region',
  )
})

test('managed assistant requires scene-coherence review and correction while preserving expressive intent', () => {
  const instructions = agentInstructions(false)
  expect(instructions).toContain('At the intended viewing size, check important faces')
  expect(instructions).toContain('readable detail and subject separation')
  expect(instructions).toContain(
    'assess brightness, color/warmth and local contrast against nearby, similarly lit surroundings',
  )
  expect(instructions).toContain('Respect existing shade, light direction and transitions')
  expect(instructions).toContain('do not force all regions to equal brightness')
  expect(instructions).toContain('Judge the photographic effect separately from mask accuracy')
  expect(instructions).toContain('disconnected, separately lit or pasted in')
  expect(instructions).toContain('reduce or revise the responsible adjustments')
  expect(instructions).toContain('inspect the confirmed correction and reassess before completion')
  expect(instructions).toContain(
    'Do not automatically change unrelated surroundings to compensate for an overdone subject',
  )
  expect(instructions).toContain(
    'Preserve bold, expressive editing through mood, contrast, palette and composition while retaining coherent subject/scene lighting',
  )
  expect(instructions).toContain(
    'Dramatic, cinematic or expressive styling alone does not request relighting',
  )
  expect(instructions).toContain('Relight only when explicitly requested')
  expect(instructions).toContain(
    'Local tonal edits may improve readability while preserving apparent scene lighting, without inventing a new light source',
  )
  expect(instructions).toContain(
    'intentional relighting must remain internally consistent across the affected subject and surroundings',
  )
  expect(instructions).toContain('with clean transitions and no pasted-in effect')
  expect(instructions).toContain('Avoid blanket slider caps or weak-setting defaults')
  expect(instructions).toContain('Preserve the lighting mood and natural darkness')
  expect(instructions).toContain(
    'For an observed regional problem, prefer a justified local adjustment',
  )
  expect(instructions).toContain('Crop only for a clear compositional benefit')
  expect(instructions).toContain(
    'After the last mutation or correction, inspect the latest confirmed whole-photo overview alongside any requested/native regions',
  )
  expect(instructions).toContain(
    'Before calling the edit finished, compare the confirmed result with the captured starting image',
  )
  expect(instructions).toContain('captured starting image and requested intent')
  expect(instructions).toContain(
    'verify that the intended improvement is visible and fits the photograph',
  )
})

test('managed assistant respects actual SDR proofing, missing capabilities and production feature requests', () => {
  const instructions = agentInstructions(false)
  expect(instructions).toContain('An explicit SDR deliverable takes precedence')
  expect(instructions).toContain('use an actual SDR output proof')
  expect(instructions).toContain('preserving the HDR master and workspace preference')
  expect(instructions).toContain('SDR images of an HDR source remain SDR evidence')
  expect(instructions).toContain(
    'When Irodori displays HDR and your image is SDR, tell the photographer',
  )
  expect(instructions).toContain(
    'revision-bound irodori_get_photo_statistics or irodori_get_photo_pixel',
  )
  expect(instructions).toContain('output/current requires matching target generation')
  expect(instructions).toContain('Use photo diagnostics for regional clipping and above-white maps')
  expect(instructions).toContain(
    'Report analysis refusals and brightness relative to reference white',
  )
  expect(instructions).toContain('Values establish neither HDR vision nor physical brightness')
  expect(instructions).toContain('Complete independent supported parts')
  expect(instructions).toContain('Make one concrete relevant feature request in this conversation')
  expect(instructions).toContain('including normal production use')
  expect(instructions).toContain('Do not substitute global changes for a requested spatial edit')
  expect(instructions).not.toContain('This is development mode')
  expect(agentInstructions(true)).toContain('This is development mode')
})

test('managed assistant keeps ownership, conflict, deletion and restricted-tool rules in standing instructions', () => {
  const instructions = agentInstructions(false)
  expect(instructions).toContain('fresh requestId and frozen editor context')
  expect(instructions).toContain('Pass that exact requestId to EVERY tool')
  expect(instructions).toContain('irodori_list_folder_photos')
  expect(instructions).toContain('irodori_navigate_folder')
  expect(instructions).toContain(
    'Edit requested photos by frozen ID without asking the user to switch',
  )
  expect(instructions).toContain("review and trust Irodori's hooks in /hooks")
  expect(instructions).toContain('refresh and retry at most once')
  expect(instructions).toContain('A second conflict requires pausing for the user')
  expect(instructions).toContain('Never change a crop while a transient crop session is open')
  expect(instructions).toContain('explicit user deletion request or a later in-Console agreement')
  expect(instructions).toContain('otherwise name it, ask and wait')
  expect(instructions).toContain(
    'Shell execution, file editing, web/browser/computer control, unrelated MCP servers, plugins and delegation are unavailable',
  )
  expect(instructions).toContain('never invent paths')
  expect(Buffer.byteLength(instructions, 'utf8')).toBeLessThan(8 * 1024)
})

test('sign-in opens the exact OSC hyperlink and rejects reconstructed, duplicated and unrelated URLs', () => {
  const link =
    'https://auth.openai.com/oauth/authorize?client_id=fixture&state=fixture&code_challenge=fixture&redirect_uri=http%3A%2F%2F127.0.0.1%3A1455%2Fauth%2Fcallback'
  const output = `\x1b]8;;${link}\x1b\\${link.slice(0, 90)}\x1b]8;;\x1b\\`
  expect(agentSignInUrl(link, output)).toBe(link)
  expect(latestAgentSignInUrl(output)).toBe(link)
  expect(() => agentSignInUrl(`${link}&client_id=duplicate`, output)).toThrow()
  for (const invalid of [
    'https://example.com/',
    'file:///etc/passwd',
    link.replace('127.0.0.1', 'example.com'),
    `${link}&client_id=duplicate`,
  ])
    expect(() => agentSignInUrl(invalid, `\x1b]8;;${invalid}\x1b\\`)).toThrow()
})

test('request targets and paged selection remain frozen after navigation, and unsupported tools cannot run', async () => {
  const current = snapshot()
  current.selectedIds = Array.from({ length: COLLECTION_CHUNK_SIZE + 3 }, (_, i) =>
    i.toString(16).padStart(64, '0'),
  )
  const gate = new AgentRequestGate(
    async () => current,
    async () => 7,
    true,
  )
  const starting = gate.begin(session, 'one')
  expect(gate.active).toBe(true)
  const context = await starting
  expect(gate.active).toBe(true)
  expect(context.selection).toHaveLength(COLLECTION_CHUNK_SIZE)
  expect(context.development).toBe(true)
  current.activePhotoId = b
  current.selectedIds = [b]
  current.workspace = 'library'
  expect(gate.context().active).toEqual({ photoId: a, revision: 7 })
  expect(gate.context(context.nextOffset!).selection).toHaveLength(3)
  let executed = false
  const execute = async () => {
    executed = true
    return {}
  }
  await expect(
    gate.run('irodori_update_edits', { requestId: context.requestId, photoId: b }, execute),
  ).rejects.toThrow('frozen targets')
  await expect(gate.run('exec_command', { requestId: context.requestId }, execute)).rejects.toThrow(
    'unavailable',
  )
  await expect(
    gate.run('irodori_get_edits', { requestId: 'old', photoId: a }, execute),
  ).rejects.toThrow('stale')
  expect(executed).toBe(false)
  gate.end()
  expect(gate.active).toBe(false)
})

test('frozen folder pages, moves and edits do not follow later imports or manual navigation', async () => {
  const current = snapshot()
  current.folderId = 'c'.repeat(64)
  const photos = Array.from({ length: COLLECTION_CHUNK_SIZE + 1 }, (_, index) => ({
    photoId: index.toString(16).padStart(64, '0'),
    filename: `photo-${index}.jpg`,
    revision: 3,
  }))
  current.activePhotoId = photos[0].photoId
  current.selectedIds = [photos[0].photoId]
  let revision = 3
  const moves: string[] = []
  const gate = new AgentRequestGate(
    async () => current,
    async () => revision,
    false,
    undefined,
    {
      snapshot: () => ({ name: 'Walk', photos: [...photos] }),
      navigate: async ({ photoId }) => {
        moves.push(photoId)
      },
    },
  )
  const { requestId } = await gate.begin(session, 'folder')
  expect(gate.active).toBe(true)
  current.folderId = 'd'.repeat(64)
  current.activePhotoId = b
  photos.push({ photoId: b, filename: 'new.jpg', revision })
  expect(gate.listFolderPhotos()).toMatchObject({
    total: COLLECTION_CHUNK_SIZE + 1,
    nextOffset: COLLECTION_CHUNK_SIZE,
    cursor: 0,
  })
  expect(gate.listFolderPhotos(COLLECTION_CHUNK_SIZE).photos).toEqual([
    { ...photos[COLLECTION_CHUNK_SIZE], index: COLLECTION_CHUNK_SIZE },
  ])
  for (const invalid of [-1, 0.5, 200]) expect(() => gate.listFolderPhotos(invalid)).toThrow()
  for (const steps of [0, -1, 1.5, '2', 200])
    await expect(gate.navigateFolder(steps)).rejects.toThrow()
  expect(moves).toEqual([])
  await gate.navigateFolder(COLLECTION_CHUNK_SIZE)
  await gate.navigateFolder(-2)
  expect(moves).toEqual([
    photos[COLLECTION_CHUNK_SIZE].photoId,
    photos[COLLECTION_CHUNK_SIZE - 2].photoId,
  ])
  expect(gate.context().active?.photoId).toBe(photos[0].photoId)
  const edit = (photoId: string) =>
    gate.run('irodori_update_edits', { requestId, photoId, expectedRevision: 3 }, async () => ({
      photoId,
      revision: 4,
    }))
  await expect(edit(b)).rejects.toThrow('frozen targets')
  await edit(photos[1].photoId)
  expect(gate.listFolderPhotos().photos[1].revision).toBe(4)
  revision++
  await expect(edit(photos[2].photoId)).rejects.toThrow('Revision conflict')
  gate.end(session, 'folder')
  expect(gate.active).toBe(false)
  expect(() => gate.listFolderPhotos()).toThrow()
})

test('one revision refresh is allowed and a second manual conflict pauses without overwriting', async () => {
  let revision = 0
  const gate = new AgentRequestGate(
    async () => snapshot(),
    async () => revision,
    false,
  )
  const { requestId } = await gate.begin(session, 'one')
  const args = { requestId, photoId: a, expectedRevision: 0 }
  let writes = 0
  const update = async () => {
    writes++
    return { photoId: a, revision: ++revision }
  }
  revision++
  await expect(gate.run('irodori_update_edits', args, update)).rejects.toThrow('Refresh')
  await gate.run('irodori_get_edits', { requestId, photoId: a }, async () => ({
    photoId: a,
    revision,
  }))
  await gate.run('irodori_update_edits', { ...args, expectedRevision: 1 }, update)
  expect(writes).toBe(1)
  revision++
  await expect(
    gate.run('irodori_update_edits', { ...args, expectedRevision: 2 }, update),
  ).rejects.toThrow('Paused')
  await expect(
    gate.run('irodori_get_edits', { requestId, photoId: a }, async () => ({})),
  ).rejects.toThrow('paused')
  expect(writes).toBe(1)
})

test('conversation stop fences queued calls and drains accepted calls without cancelling accepted jobs', async () => {
  const gate = new AgentRequestGate(
    async () => snapshot(),
    async () => 0,
    false,
  )
  const { requestId } = await gate.begin(session, 'one')
  let settle!: () => void
  const entered = new Promise<void>((resolve) => {
    settle = resolve
  })
  const accepted = gate.run('irodori_get_edits', { requestId, photoId: a }, async () => {
    expect(isLiveAgentCall()).toBe(true)
    await entered
    expect(isLiveAgentCall()).toBe(false)
    return {}
  })
  await Promise.resolve()
  await Promise.resolve()
  expect(isLiveAgentCall()).toBe(false)
  gate.stop()
  expect(gate.active).toBe(true)
  let drained = false
  const draining = gate.drain().then(() => {
    drained = true
  })
  await Promise.resolve()
  expect(drained).toBe(false)
  await expect(gate.run('irodori_get_edits', { requestId }, async () => ({}))).rejects.toThrow(
    'stale',
  )
  settle()
  await accepted
  await draining
  expect(drained).toBe(true)
  expect(gate.active).toBe(false)
})

test('transient crop and ended turns refuse requests; preparations and tasks cannot cross ownership', async () => {
  const current = snapshot()
  const gate = new AgentRequestGate(
    async () => current,
    async () => 0,
    false,
  )
  current.transient.crop = true
  await expect(gate.begin(session, 'crop')).rejects.toThrow('crop')
  expect(gate.active).toBe(false)
  current.transient.crop = false
  const { requestId } = await gate.begin(session, 'first')
  expect(gate.context().development).toBe(false)
  await expect(
    gate.run(
      'irodori_start_export',
      { requestId, exportRequest: { preparationId: 'foreign' } },
      async () => ({}),
    ),
  ).rejects.toThrow('preparation')
  await expect(
    gate.run('irodori_cancel_task', { requestId, taskId: 'foreign' }, async () => ({})),
  ).rejects.toThrow('conversation')
  gate.end(session, 'earlier-turn')
  expect(gate.context().requestId).toBe(requestId)
  gate.end(session, 'first')
  expect(() => gate.context()).toThrow('trusted prompt')
  const next = await gate.begin(session, 'second')
  expect(next.requestId).not.toBe(requestId)
})

test('a pending inspection is copied into a turn and cannot be retargeted or mutated by navigation', async () => {
  const current = snapshot()
  current.inspection = {
    photoId: a,
    gridIdentity: 'grid-a',
    region: { units: 'pixels', gridIdentity: 'grid-a', x: 10, y: 20, width: 30, height: 40 },
  }
  const gate = new AgentRequestGate(
    async () => current,
    async () => 7,
    false,
  )
  const context = await gate.begin(session, 'region')
  current.inspection.region.x = 100
  current.activePhotoId = b
  expect(context.inspection?.region.x).toBe(10)
  context.inspection!.region.x = 999
  expect(gate.context().inspection?.region.x).toBe(10)
  expect(gate.context().inspection?.photoId).toBe(a)
})

test('object-selection proposals belong to their creating turn and are consumed by acceptance', async () => {
  let revision = 4
  const gate = new AgentRequestGate(
    async () => snapshot(),
    async () => revision,
    true,
  )
  const first = await gate.begin(session, 'selection-one')
  const oldProposal = '00000000-0000-0000-0000-000000000010'
  await gate.run(
    'irodori_create_object_selection',
    { requestId: first.requestId, photoId: a, expectedRevision: revision },
    async () => ({ id: oldProposal, photoId: a, revision }),
  )
  const second = await gate.begin(session, 'selection-two')
  let commits = 0
  await expect(
    gate.run(
      'irodori_accept_object_selection',
      {
        requestId: second.requestId,
        photoId: a,
        expectedRevision: revision,
        proposalId: oldProposal,
      },
      async () => {
        commits++
        return {}
      },
    ),
  ).rejects.toThrow('current request')
  const currentProposal = '00000000-0000-0000-0000-000000000011'
  await gate.run(
    'irodori_create_object_selection',
    { requestId: second.requestId, photoId: a, expectedRevision: revision },
    async () => ({ id: currentProposal, photoId: a, revision }),
  )
  await gate.run(
    'irodori_accept_object_selection',
    {
      requestId: second.requestId,
      photoId: a,
      expectedRevision: revision,
      proposalId: currentProposal,
    },
    async () => {
      commits++
      return { photoId: a, revision: ++revision }
    },
  )
  await expect(
    gate.run(
      'irodori_accept_object_selection',
      {
        requestId: second.requestId,
        photoId: a,
        expectedRevision: revision,
        proposalId: currentProposal,
      },
      async () => {
        commits++
        return {}
      },
    ),
  ).rejects.toThrow('current request')
  expect(commits).toBe(1)
})
