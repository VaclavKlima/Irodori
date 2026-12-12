import { expect, test } from '@playwright/test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { AjvJsonSchemaValidator } from '@modelcontextprotocol/sdk/validation/ajv'
import type { JsonSchemaType } from '@modelcontextprotocol/sdk/validation'
import { randomBytes, randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import { startEditorEndpoint } from '../src/main/editor-endpoint'
import { AgentRequestGate } from '../src/main/agent/request-gate'
import { agentTools } from '../src/main/agent/policy'
import type { EditState } from '../src/shared/edits'
import type { EditorContextSnapshot } from '../src/shared/agent'
import { cropGeometry, identityCrop } from '../src/shared/crop'
import { identityMaskGeometry, maskCanonicalPoint } from '../src/shared/mask-geometry'
import type { MaskPoint, MaskStroke } from '../src/shared/masks'
import { maskStrokeSchema } from '../src/shared/mask-brush'
import { generatedMask } from './helpers/generated-mask'
import { prepareMaskBaseReplacement } from '../src/main/mask-store'
import {
  validateMaskRangeSampleRequest,
  type MaskRangeSampleRequest,
  type MaskRangeSampleResult,
} from '../src/shared/mask-range-sampling'
import {
  defaultColorMaskRange,
  defaultLuminanceMaskRange,
  maskRangeColorFromHex,
} from '../src/shared/mask-ranges'
import { transferFixture } from './edit-transfer.helpers'

for (const managed of [false, true])
  test(`${managed ? 'managed' : 'standalone'} MCP advertises complete brush schemas and atomically validates generated-mask cleanup`, async () => {
    const f = await fixture(managed),
      photoId = f.t.ids[0],
      id = randomUUID(),
      componentId = randomUUID(),
      unrelatedId = randomUUID()
    try {
      const tools = (await f.client.listTools()).tools,
        schema = tools.find((tool) => tool.name === 'irodori_mutate_masks')!.inputSchema,
        validate = new AjvJsonSchemaValidator().getValidator(schema as JsonSchemaType)
      expect(schema.required).toEqual(
        managed
          ? ['photoId', 'expectedRevision', 'maskMutation', 'requestId']
          : ['photoId', 'expectedRevision', 'maskMutation'],
      )
      const mutation = schema.properties!.maskMutation as {
        additionalProperties: boolean
        properties: {
          operations: {
            minItems: number
            maxItems: number
            items: {
              oneOf: {
                properties: Record<string, unknown>
                required: string[]
                additionalProperties: boolean
              }[]
            }
          }
        }
      }
      expect(mutation.additionalProperties).toBe(false)
      expect(mutation.properties.operations).toMatchObject({ minItems: 1, maxItems: 64 })
      const operations = mutation.properties.operations.items.oneOf,
        brush = operations.find(
          (op) => (op.properties.kind as { const: string }).const === 'stroke',
        )!,
        add = operations.find(
          (op) => (op.properties.kind as { const: string }).const === 'component-add',
        )!
      expect(brush.additionalProperties).toBe(false)
      expect(brush.required).toEqual(['kind', 'id', 'stroke'])
      expect(brush.properties.stroke).toEqual(maskStrokeSchema)
      expect(add.properties.stroke).toEqual(maskStrokeSchema)
      expect(brush.properties.componentId).toMatchObject({
        format: 'uuid',
        pattern: expect.any(String),
      })
      expect(brush.properties.strokeTarget).toMatchObject({ enum: ['primary', 'result'] })

      const initial = await f.call<EditState>('irodori_mutate_masks', {
        photoId,
        expectedRevision: 0,
        maskMutation: {
          operations: [
            { kind: 'create', id, name: 'Generated subject' },
            {
              kind: 'update',
              id,
              light: { exposureEv: 0.6, shadows: 12 },
              color: { temperature: 8, tint: -3, saturation: -10 },
            },
            {
              kind: 'component-add',
              id,
              componentId,
              name: 'Editable part',
              operator: 'subtract',
              stroke: { mode: 'add', radius: 0.1, feather: 0, points: [{ x: 0.7, y: 0.8 }] },
            },
            { kind: 'create', id: unrelatedId, name: 'Untouched' },
            {
              kind: 'stroke',
              id: unrelatedId,
              stroke: { mode: 'add', radius: 0.1, feather: 1, points: [{ x: 0.1, y: 0.1 }] },
            },
          ],
        },
      })
      // Seed a deterministic generated base through the actual catalog owner.
      // Inference and pixel processing are unchanged and qualified separately.
      const base = generatedMask(8, 6, (x, y) => (x < 4 && y < 4 ? 255 : 0)),
        history = await f.t.library.getEditHistory(photoId),
        settings = {
          ...initial.settings,
          maskStack: prepareMaskBaseReplacement(initial.settings.maskStack, id, base),
        }
      await f.t.library.catalogCommands.command({
        operation: 'edits.commit',
        payload: {
          history: {
            ...history,
            settings,
            cursor: history.cursor + 1,
            snapshots: [...history.snapshots, { settings, createdAt: new Date().toISOString() }],
          },
          expectedRevision: initial.revision,
          maskBases: [base],
        },
      })
      // External catalog publication invalidates the previous managed turn.
      // Freeze a fresh request rather than bypassing its revision fence.
      if (managed) {
        f.gate.end()
        Object.assign(f.context, await f.gate.begin(session, 'generated-mask-cleanup'))
      }
      const before = await f.t.library.getEdits(photoId),
        beforeHistory = await f.t.library.getEditHistory(photoId),
        context = await f.call<MappedContext>('irodori_get_mask_context', {
          photoId,
          expectedRevision: before.revision,
          points: [{ x: 0, y: 0.25 }],
        })
      expect(context.points).toEqual([{ x: 0.25, y: 0.25 }])
      expect(context.brushExamples!.paint.points).toEqual(context.points)
      expect(context.brushExamples!.erase.points).toEqual(context.points)
      const valid = { kind: 'stroke', id, stroke: context.brushExamples!.paint },
        args = (operation: unknown) => ({
          photoId,
          expectedRevision: before.revision,
          maskMutation: {
            operations: [{ kind: 'update', id, name: 'Must not persist' }, operation],
          },
          ...(managed ? { requestId: f.context.requestId } : {}),
        })
      const invalid: [unknown, string][] = [
        [{ ...valid, id: 'bad' }, '.id'],
        [{ ...valid, id: randomUUID() }, '.id'],
        [{ ...valid, componentId: 'bad' }, '.componentId'],
        [{ ...valid, componentId: unrelatedId }, '.componentId'],
        [{ ...valid, componentId: randomUUID() }, '.componentId'],
        [{ ...valid, strokeTarget: 'all' }, '.strokeTarget'],
        [{ ...valid, unexpected: true }, '.unexpected'],
        [{ ...valid, stroke: { ...valid.stroke, mode: 'erase' } }, '.stroke.mode'],
        [
          { ...valid, stroke: { mode: 'add', radius: 0.1, points: context.points } },
          '.stroke.feather',
        ],
        [{ ...valid, stroke: { radius: 0.1, feather: 0, points: context.points } }, '.stroke.mode'],
        [{ ...valid, stroke: { mode: 'add', radius: 0.1, feather: 0 } }, '.stroke.points'],
        [{ ...valid, stroke: { ...valid.stroke, radius: 1e-320 } }, '.stroke.radius'],
        [{ ...valid, stroke: { ...valid.stroke, radius: 0.51 } }, '.stroke.radius'],
        [{ ...valid, stroke: { ...valid.stroke, feather: -1 } }, '.stroke.feather'],
        [{ ...valid, stroke: { ...valid.stroke, points: [] } }, '.stroke.points'],
        [
          { ...valid, stroke: { ...valid.stroke, points: Array(4097).fill({ x: 0.5, y: 0.5 }) } },
          '.stroke.points',
        ],
        [{ ...valid, stroke: { ...valid.stroke, pressure: 1 } }, '.stroke.pressure'],
        [
          { ...valid, stroke: { ...valid.stroke, points: [{ x: 2, y: 0.5 }] } },
          '.stroke.points[0].x',
        ],
        [
          { ...valid, stroke: { ...valid.stroke, points: [{ x: 0.2, y: null }] } },
          '.stroke.points[0].y',
        ],
        [
          { ...valid, stroke: { ...valid.stroke, points: [{ x: 0.2, y: 0.3, pressure: 1 }] } },
          '.stroke.points[0].pressure',
        ],
        [
          {
            kind: 'component-add',
            id,
            componentId: randomUUID(),
            name: 'Part',
            operator: 'add',
            stroke: { ...valid.stroke, feather: 2 },
          },
          '.stroke.feather',
        ],
      ]
      for (const [operation, field] of invalid) {
        const rejected = await f.raw('irodori_mutate_masks', args(operation))
        expect(rejected.isError).toBe(true)
        expect(JSON.stringify(rejected.content)).toContain(`maskMutation.operations[1]${field}:`)
        expect(JSON.stringify(rejected.content)).toContain('Minimal valid operation:')
        expect(await f.t.library.getEdits(photoId)).toEqual(before)
        expect(await f.t.library.getEditHistory(photoId)).toEqual(beforeHistory)
      }
      // Discovery rejects unsupported fields/ranges while runtime additionally checks
      // Float32 representability and the existence/ownership of confirmed UUIDs.
      for (const [operation, field] of invalid)
        if (
          !['.id', '.componentId'].includes(field) &&
          !JSON.stringify(operation).includes('1e-320')
        )
          expect(validate(args(operation)).valid).toBe(false)

      const cleanup = [
        { ...valid, strokeTarget: 'primary' },
        { ...valid, stroke: context.brushExamples!.erase },
        { ...valid, componentId, strokeTarget: 'primary' },
        { ...valid, componentId, strokeTarget: 'result', stroke: context.brushExamples!.erase },
      ]
      const request = { ...args(valid), maskMutation: { operations: cleanup } }
      expect(validate(request).valid).toBe(true)
      const changed = await f.call<EditState>('irodori_mutate_masks', request)
      expect(changed.revision).toBe(before.revision + 1)
      expect((await f.t.library.getEditHistory(photoId)).snapshots).toHaveLength(
        beforeHistory.snapshots.length + 1,
      )
      const resolved = f.t.library.resolvedMasks(photoId, changed.settings.maskStack),
        subject = resolved.find((mask) => mask.id === id)!,
        saved = before.settings.maskStack.find((mask) => mask.id === id)!
      expect(subject.base).toEqual(base)
      expect(subject.light).toEqual(saved.light)
      expect(subject.color).toEqual(saved.color)
      expect(subject.strokes).toEqual([context.brushExamples!.paint])
      expect(subject.resultStrokes).toEqual([context.brushExamples!.erase])
      expect(subject.operands![0].strokes.at(-1)).toEqual(context.brushExamples!.paint)
      expect(subject.operands![0].resultStrokes).toEqual([context.brushExamples!.erase])
      expect(changed.settings.maskStack.find((mask) => mask.id === unrelatedId)).toEqual(
        before.settings.maskStack.find((mask) => mask.id === unrelatedId),
      )
      const stale = await f.raw('irodori_mutate_masks', request)
      expect(stale.isError).toBe(true)
      expect(JSON.stringify(stale.content)).toMatch(/conflict|revision/i)
      const undone = await f.call<EditState>('irodori_undo_edit', {
        photoId,
        expectedRevision: changed.revision,
      })
      expect(undone.settings).toEqual(before.settings)
      const redone = await f.call<EditState>('irodori_redo_edit', {
        photoId,
        expectedRevision: undone.revision,
      })
      expect(redone.settings).toEqual(changed.settings)
      await f.t.originalsUnchanged()
      const finalHistory = await f.t.library.getEditHistory(photoId)
      await f.t.restart()
      expect((await f.t.library.getEdits(photoId)).settings).toEqual(changed.settings)
      expect(await f.t.library.getEditHistory(photoId)).toEqual(finalHistory)
      expect(f.t.library.resolvedMasks(photoId, changed.settings.maskStack)).toEqual(resolved)
      expect((await f.t.library.getEdits(f.t.ids[1])).revision).toBe(0)
    } finally {
      await f.close()
    }
  })

test('MCP brush examples use revision-mapped crop, rotation, decoder flip and lens coordinates', async () => {
  const f = await fixture(),
    photoId = f.t.ids[0],
    id = randomUUID()
  try {
    const crop = cropGeometry(
      { width: 6, height: 8 },
      { ...identityCrop, quarterTurns: 1, angle: 10, width: 0.5, height: 0.5 },
    )
    Object.assign(f.prepared, { canonicalWidth: 6, canonicalHeight: 8, flip: 4, crop })
    f.prepared.correction.distortion.fill(0.8)
    const initial = await f.call<EditState>('irodori_mutate_masks', {
      photoId,
      expectedRevision: 0,
      maskMutation: { operations: [{ kind: 'create', id, name: 'Mapped brush' }] },
    })
    const input = { x: 0.25, y: 0.75 },
      context = await f.call<MappedContext>('irodori_get_mask_context', {
        photoId,
        expectedRevision: initial.revision,
        points: [input],
      }),
      m = crop.outputToSource,
      u = m[0] * input.x * crop.width + m[1] * input.y * crop.height + m[4],
      v = m[2] * input.x * crop.width + m[3] * input.y * crop.height + m[5]
    // Independent constant radial-scale reference in the oriented 6×8 grid.
    expect(context.points[0].x).toBeCloseTo(0.1 + (0.8 * u) / 6, 12)
    expect(context.points[0].y).toBeCloseTo(0.1 + (0.8 * v) / 8, 12)
    expect(context.points[0]).not.toEqual(input)
    const brush = context.brushExamples!
    expect(brush.paint.points).toEqual(context.points)
    expect(brush.erase.points).toEqual(context.points)
    const edited = await f.call<EditState>('irodori_mutate_masks', {
      photoId,
      expectedRevision: context.revision,
      maskMutation: {
        operations: [
          { kind: 'stroke', id, stroke: brush.paint },
          { kind: 'stroke', id, stroke: brush.erase },
        ],
      },
    })
    expect(f.t.library.resolvedMasks(photoId, edited.settings.maskStack)[0].resultStrokes).toEqual([
      brush.paint,
      brush.erase,
    ])
    const stale = await f.raw('irodori_get_mask_context', {
      photoId,
      expectedRevision: context.revision,
      points: [input],
    })
    expect(stale.isError).toBe(true)
    const extended = await f.call<MappedContext>('irodori_get_mask_context', {
      photoId,
      expectedRevision: edited.revision,
      allowOutsidePhoto: true,
      points: [input],
    })
    expect(extended.brushExamples).toBeUndefined()
    const noPoints = await f.call<MappedContext>('irodori_get_mask_context', {
      photoId,
      expectedRevision: edited.revision,
    })
    expect(noPoints.brushExamples).toBeUndefined()
  } finally {
    await f.close()
  }
})

const session = '00000000-0000-0000-0000-000000000001'
interface MappedContext {
  photoId: string
  revision: number
  width: number
  height: number
  canonicalWidth: number
  canonicalHeight: number
  points: MaskPoint[]
  renderingIdentity: string
  brushExamples?: { paint: MaskStroke; erase: MaskStroke }
}

async function fixture(managed = true) {
  const t = await transferFixture(2),
    snapshot: EditorContextSnapshot = {
      workspace: 'editor',
      activePhotoId: t.ids[0],
      selectedIds: [],
      transient: { crop: false, saving: false },
    },
    gate = new AgentRequestGate(
      async () => snapshot,
      async (id) => (await t.library.getEdits(id)).revision,
      false,
    ),
    token = randomBytes(32).toString('hex'),
    prepared = {
      ...identityMaskGeometry(8, 6),
      crop: cropGeometry({ width: 8, height: 6 }, { ...identityCrop, width: 0.5 }),
      correction: {
        width: 8,
        height: 6,
        left: 0,
        top: 0,
        distortion: Array.from({ length: 4096 }, () => 1),
      },
    }
  // This service target qualifies transport, authorization and persisted history.
  // Rendering targets qualify real source preparation and GPU geometry separately.
  t.library.fullPreviews.getMaskContext = async (photoId, revision) => {
    const state = await t.library.getEdits(photoId)
    if (state.revision !== revision) throw new Error('Mask context revision conflict.')
    return {
      photoId,
      revision,
      geometry: prepared,
      width: prepared.crop.width,
      height: prepared.crop.height,
      renderingIdentity: 'prepared-mask-context-fixture',
    }
  }
  t.library.fullPreviews.validateMaskEdit = async (id, revision) => {
    if ((await t.library.getEdits(id)).revision !== revision)
      throw new Error('Mask context revision conflict.')
  }
  const rangeRequests: MaskRangeSampleRequest[] = []
  t.library.maskRanges.sample = async (value) => {
    const request = validateMaskRangeSampleRequest(value)
    const context = await t.library.fullPreviews.getMaskContext(
      request.photoId,
      request.expectedRevision,
    )
    if (request.renderingIdentity !== context.renderingIdentity)
      throw new Error('Range sample rendering identity changed.')
    rangeRequests.push(request)
    return {
      photoId: request.photoId,
      revision: request.expectedRevision,
      sourceIdentity: 'canonical-neutral-range-fixture',
      canonicalPoint: maskCanonicalPoint(
        { x: request.point.x * context.width, y: request.point.y * context.height },
        context.geometry,
      ),
      color: maskRangeColorFromHex('#19854A'),
      luminance: 200,
      validPixels: 49,
    }
  }
  const endpoint = await startEditorEndpoint(t.root, t.library, undefined, {
      agentGate: (supplied) => (supplied === token ? gate : undefined),
    }),
    client = new Client({ name: 'masks-managed-parity', version: '1' }),
    transport = new StdioClientTransport({
      command: process.execPath,
      args: [resolve('scripts/editor-mcp.mjs')],
      env: {
        ...(process.env as Record<string, string>),
        IRODORI_PROFILE: t.root,
        ...(managed
          ? { IRODORI_AGENT_CONNECTION: JSON.stringify(endpoint.agentConnection(token)) }
          : {}),
      },
    }),
    context = await gate.begin(session, 'mask-request')
  await client.connect(transport)
  const raw = (name: string, args: Record<string, unknown> = {}) =>
    client.callTool({
      name,
      arguments: { ...(managed ? { requestId: context.requestId } : {}), ...args },
    })
  const call = async <T>(name: string, args: Record<string, unknown> = {}): Promise<T> => {
    const result = await raw(name, args)
    expect(result.isError, JSON.stringify(result.content)).not.toBe(true)
    return result.structuredContent as unknown as T
  }
  return {
    t,
    gate,
    snapshot,
    endpoint,
    token,
    context,
    rangeRequests,
    prepared,
    client,
    raw,
    call,
    async close() {
      gate.stop()
      await gate.settled()
      await client.close()
      await endpoint.close()
      await t.close()
    },
  }
}

test('managed MCP maps bounded points, freezes targets and shares mask operations with the application API and history', async () => {
  const f = await fixture(),
    [photoId, otherId] = f.t.ids,
    a = randomUUID(),
    b = randomUUID()
  try {
    const tools = (await f.client.listTools()).tools
    expect(tools.map((tool) => tool.name).sort()).toEqual([...agentTools].sort())
    for (const name of [
      'irodori_get_mask_context',
      'irodori_sample_mask_range',
      'irodori_mutate_masks',
    ])
      expect(tools.find((tool) => tool.name === name)?.inputSchema.required).toContain('requestId')
    const mutationSchema = tools.find((tool) => tool.name === 'irodori_mutate_masks')!
      .inputSchema as unknown as {
      properties: {
        maskMutation: {
          properties: {
            operations: {
              items: {
                oneOf: {
                  properties: Record<string, { const?: string }>
                  required: string[]
                  additionalProperties: boolean
                }[]
              }
            }
          }
        }
      }
    }
    const duplicateSchema =
      mutationSchema.properties.maskMutation.properties.operations.items.oneOf.find(
        (operation) => operation.properties.kind.const === 'duplicate',
      )!
    expect(duplicateSchema.required).toEqual(['kind', 'id', 'newId', 'name'])
    expect(Object.keys(duplicateSchema.properties)).toEqual(['kind', 'id', 'newId', 'name'])
    expect(duplicateSchema.additionalProperties).toBe(false)
    f.snapshot.activePhotoId = otherId
    const frozen = await f.call<{ active: { photoId: string } }>('irodori_get_editor_context')
    expect(frozen.active.photoId).toBe(photoId)
    const outside = await f.raw('irodori_get_mask_context', {
      photoId: otherId,
      expectedRevision: 0,
    })
    expect(outside.isError).toBe(true)
    expect(JSON.stringify(outside.content)).toContain('frozen targets')
    const context = await f.call<MappedContext>('irodori_get_mask_context', {
      photoId,
      expectedRevision: 0,
      points: [
        { x: 0, y: 0 },
        { x: 0.5, y: 0.5 },
        { x: 1, y: 1 },
      ],
    })
    expect(context).toMatchObject({
      photoId,
      revision: 0,
      width: 4,
      height: 6,
      canonicalWidth: 8,
      canonicalHeight: 6,
      points: [
        { x: 0.25, y: 0 },
        { x: 0.5, y: 0.5 },
        { x: 0.75, y: 1 },
      ],
    })
    for (const key of ['geometry', 'distortion', 'correction', 'path'])
      expect(JSON.stringify(context)).not.toContain(`"${key}"`)
    expect(JSON.stringify(context).length).toBeLessThan(1600)
    const first = await f.call<EditState>('irodori_mutate_masks', {
      photoId,
      expectedRevision: 0,
      maskMutation: {
        operations: [
          { kind: 'create', id: a, name: 'Trunk' },
          {
            kind: 'stroke',
            id: a,
            stroke: { mode: 'add', radius: 0.05, feather: 0.7, points: [context.points[1]] },
          },
          {
            kind: 'update',
            id: a,
            light: {
              exposureEv: 0.6,
              contrast: 5,
              highlights: -10,
              shadows: 15,
              whites: 2,
              blacks: -3,
            },
            color: { temperature: 14, tint: 3, saturation: -8 },
          },
          { kind: 'create', id: b, name: 'Reflection' },
          {
            kind: 'stroke',
            id: b,
            stroke: { mode: 'add', radius: 0.1, feather: 0.5, points: [context.points[0]] },
          },
          { kind: 'update', id: b, color: { temperature: -12, saturation: -15 } },
        ],
      },
    })
    expect(first.revision).toBe(1)
    expect(first.maskContent).toBeUndefined()
    expect(first.settings.maskStack.map((mask) => mask.id)).toEqual([b, a])
    expect(first.settings.maskStack[0].color).toEqual({
      temperature: -12,
      tint: 0,
      saturation: -15,
    })
    expect(first.settings.maskStack[1].color).toEqual({
      temperature: 14,
      tint: 3,
      saturation: -8,
    })
    const uiState = await f.t.library.getEdits(photoId)
    expect(uiState.settings).toEqual(first.settings)
    expect(uiState.maskContent).toHaveLength(2)
    expect(
      f.t.library.resolvedMasks(photoId, uiState.settings.maskStack)[1].resultStrokes![0].points,
    ).toEqual([context.points[1]])
    expect((await f.t.library.getEditHistory(photoId)).snapshots).toHaveLength(2)
    const reordered = await f.call<EditState>('irodori_mutate_masks', {
      photoId,
      expectedRevision: 1,
      maskMutation: { operations: [{ kind: 'reorder', ids: [a, b] }] },
    })
    expect(reordered.settings.maskStack.map((mask) => mask.id)).toEqual([a, b])
    expect(reordered.maskContent).toBeUndefined()
    const global = await f.call<EditState>('irodori_update_edits', {
      photoId,
      expectedRevision: 2,
      patch: { exposureEv: 0.25 },
    })
    expect(global.revision).toBe(3)
    expect(global.maskContent).toBeUndefined()
    const undone = await f.call<EditState>('irodori_undo_edit', { photoId, expectedRevision: 3 })
    expect(undone.settings.maskStack).toEqual(reordered.settings.maskStack)
    expect(undone.settings.exposureEv).toBe(0)
    expect(undone.maskContent).toBeUndefined()
    const redone = await f.call<EditState>('irodori_redo_edit', { photoId, expectedRevision: 4 })
    expect(redone.settings).toEqual(global.settings)
    expect(redone.maskContent).toBeUndefined()
    const read = await f.call<EditState>('irodori_get_edits', { photoId })
    expect(read.maskContent).toBeUndefined()
    expect(read.settings).toEqual((await f.t.library.getEdits(photoId)).settings)
    expect(JSON.stringify(read)).not.toContain('"points"')
    expect((await f.t.library.getEdits(otherId)).revision).toBe(0)
    await f.t.originalsUnchanged()
  } finally {
    await f.close()
  }
})

test('range sampling MCP requires frozen request ownership and forwards only confirmed geometry and bounded points', async () => {
  const f = await fixture(),
    [photoId, otherId] = f.t.ids
  try {
    const tools = (await f.client.listTools()).tools
    const tool = tools.find((candidate) => candidate.name === 'irodori_sample_mask_range')!
    expect(tool.inputSchema.required).toEqual(
      expect.arrayContaining(['photoId', 'expectedRevision', 'rangeSample', 'requestId']),
    )
    expect(tool.inputSchema.additionalProperties).toBe(false)
    const context = await f.call<MappedContext>('irodori_get_mask_context', {
      photoId,
      expectedRevision: 0,
    })
    const rangeSample = { renderingIdentity: context.renderingIdentity, point: { x: 0.2, y: 0.75 } }
    f.snapshot.activePhotoId = otherId
    const sampled = await f.call<MaskRangeSampleResult>('irodori_sample_mask_range', {
      photoId,
      expectedRevision: 0,
      rangeSample,
    })
    expect(sampled).toMatchObject({
      photoId,
      revision: 0,
      canonicalPoint: { x: 0.35, y: 0.75 },
      luminance: 200,
      validPixels: 49,
    })
    expect(sampled.color).toEqual(maskRangeColorFromHex('#19854A'))
    expect(f.rangeRequests).toEqual([{ photoId, expectedRevision: 0, ...rangeSample }])
    for (const key of ['path', 'geometry', 'distortion', 'correction', 'pixels'])
      expect(JSON.stringify(sampled)).not.toContain(`"${key}"`)
    expect((await f.t.library.getEditHistory(photoId)).snapshots).toHaveLength(1)
    for (const args of [
      { photoId: otherId, expectedRevision: 0, rangeSample },
      { photoId, expectedRevision: 0, rangeSample, requestId: randomUUID() },
      {
        photoId,
        expectedRevision: 0,
        rangeSample: { ...rangeSample, path: '/not-an-application-path' },
      },
      { photoId, expectedRevision: 0, rangeSample: { ...rangeSample, point: { x: 1.01, y: 0.5 } } },
      {
        photoId,
        expectedRevision: 0,
        rangeSample: { ...rangeSample, point: { ...rangeSample.point, canonical: true } },
      },
      {
        photoId,
        expectedRevision: 0,
        rangeSample: { ...rangeSample, renderingIdentity: 'stale-grid' },
      },
    ])
      expect((await f.raw('irodori_sample_mask_range', args)).isError).toBe(true)
    expect(f.rangeRequests).toHaveLength(1)
    const changed = await f.t.library.updateEdits(photoId, { exposureEv: 1 }, 0)
    expect(
      (await f.raw('irodori_sample_mask_range', { photoId, expectedRevision: 0, rangeSample }))
        .isError,
    ).toBe(true)
    const read = await f.call<EditState>('irodori_get_edits', { photoId })
    const after = await f.call<MaskRangeSampleResult>('irodori_sample_mask_range', {
      photoId,
      expectedRevision: read.revision,
      rangeSample,
    })
    expect(after.sourceIdentity).toBe(sampled.sourceIdentity)
    expect(after.color).toEqual(sampled.color)
    expect(after.revision).toBe(changed.revision)
    expect((await f.t.library.getEditHistory(photoId)).snapshots).toHaveLength(2)
    await f.t.originalsUnchanged()
  } finally {
    await f.close()
  }
})

test('range MCP creates standalone and intersecting sources atomically and preserves existing masks through shared Undo', async () => {
  const f = await fixture(),
    photoId = f.t.ids[0],
    existing = randomUUID(),
    rangeId = randomUUID(),
    partId = randomUUID()
  try {
    const before = await f.call<EditState>('irodori_mutate_masks', {
      photoId,
      expectedRevision: 0,
      maskMutation: {
        operations: [
          {
            kind: 'create',
            id: existing,
            name: 'Existing spatial mask',
            gradient: { kind: 'linear', start: { x: 0, y: 0 }, end: { x: 1, y: 1 } },
          },
        ],
      },
    })
    const color = defaultColorMaskRange(maskRangeColorFromHex('#19854A'))
    const created = await f.call<EditState>('irodori_mutate_masks', {
      photoId,
      expectedRevision: before.revision,
      maskMutation: {
        operations: [
          { kind: 'create', id: rangeId, name: 'Source greens', range: color },
          {
            kind: 'component-add',
            id: existing,
            componentId: partId,
            name: 'Bright only',
            operator: 'intersect',
            range: { ...defaultLuminanceMaskRange, lower: 100, upper: null },
          },
          { kind: 'update', id: rangeId, light: { exposureEv: 0.5 } },
        ],
      },
    })
    expect(created.revision).toBe(before.revision + 1)
    expect(created.settings.maskStack[0]).toMatchObject({
      id: rangeId,
      range: color,
      light: { exposureEv: 0.5 },
    })
    const spatial = created.settings.maskStack[1]
    expect(spatial.gradient).toEqual(before.settings.maskStack[0].gradient)
    expect(spatial.operands![0]).toMatchObject({
      id: partId,
      operator: 'intersect',
      range: { kind: 'luminance', lower: 100, upper: null },
    })
    expect((await f.t.library.getEditHistory(photoId)).snapshots).toHaveLength(3)
    const undone = await f.call<EditState>('irodori_undo_edit', {
      photoId,
      expectedRevision: created.revision,
    })
    expect(undone.settings).toEqual(before.settings)
    const redone = await f.call<EditState>('irodori_redo_edit', {
      photoId,
      expectedRevision: undone.revision,
    })
    expect(redone.settings).toEqual(created.settings)
    const replaced = await f.call<EditState>('irodori_mutate_masks', {
      photoId,
      expectedRevision: redone.revision,
      maskMutation: {
        operations: [
          {
            kind: 'component-update',
            id: existing,
            componentId: existing,
            range: color,
            replacePrimary: true,
          },
        ],
      },
    })
    expect(replaced.settings.maskStack[1].gradient).toBeUndefined()
    expect(replaced.settings.maskStack[1].range).toEqual(color)
    expect(replaced.settings.maskStack[1].operands).toEqual(spatial.operands)
    const invalid = await f.raw('irodori_mutate_masks', {
      photoId,
      expectedRevision: replaced.revision,
      maskMutation: {
        operations: [{ kind: 'update', id: rangeId, range: { ...color, samples: [] } }],
      },
    })
    expect(invalid.isError).toBe(true)
    expect((await f.t.library.getEdits(photoId)).revision).toBe(replaced.revision)
    await f.t.originalsUnchanged()
  } finally {
    await f.close()
  }
})

test('local Texture updates use the advertised root schema, reject invalid batches and share manual history', async () => {
  const f = await fixture(),
    photoId = f.t.ids[0],
    id = randomUUID()
  try {
    const tools = (await f.client.listTools()).tools
    const descriptor = tools.find((tool) => tool.name === 'irodori_mutate_masks')!
    const validate = new AjvJsonSchemaValidator().getValidator(
      descriptor.inputSchema as JsonSchemaType,
    )
    const request = {
      photoId,
      expectedRevision: 0,
      maskMutation: {
        operations: [
          { kind: 'create', id, name: 'Texture subject' },
          { kind: 'update', id, texture: 25 },
        ],
      },
    }
    expect(validate({ ...request, requestId: f.context.requestId }).valid).toBe(true)
    const created = await f.call<EditState>('irodori_mutate_masks', request)
    expect(created.settings.maskStack[0].texture).toBe(25)
    for (const texture of [101, -101, 0.25, '25']) {
      const rejected = await f.raw('irodori_mutate_masks', {
        photoId,
        expectedRevision: created.revision,
        maskMutation: {
          operations: [
            { kind: 'update', id, texture: -25 },
            { kind: 'update', id, texture },
          ],
        },
      })
      expect(rejected.isError).toBe(true)
      expect((await f.t.library.getEdits(photoId)).settings).toEqual(created.settings)
    }
    const manual = await f.t.library.mutateMasks(photoId, created.revision, {
      operations: [{ kind: 'update', id, texture: -25 }],
    })
    expect((await f.call<EditState>('irodori_get_edits', { photoId })).settings).toEqual(
      manual.settings,
    )
    const reset = await f.call<EditState>('irodori_mutate_masks', {
      photoId,
      expectedRevision: manual.revision,
      maskMutation: { operations: [{ kind: 'update', id, texture: 0 }] },
    })
    expect(reset.settings.maskStack[0].texture).toBe(0)
    const undone = await f.call<EditState>('irodori_undo_edit', {
      photoId,
      expectedRevision: reset.revision,
    })
    expect(undone.settings).toEqual(manual.settings)
    const redone = await f.call<EditState>('irodori_redo_edit', {
      photoId,
      expectedRevision: undone.revision,
    })
    expect(redone.settings).toEqual(reset.settings)
    await f.t.originalsUnchanged()
  } finally {
    await f.close()
  }
})

test('MCP creative color patches preserve other bands, tones, masks and global edits', async () => {
  const f = await fixture(),
    photoId = f.t.ids[0],
    id = randomUUID(),
    copy = randomUUID()
  try {
    const before = await f.t.library.getEdits(photoId)
    const request = {
      photoId,
      expectedRevision: before.revision,
      maskMutation: {
        operations: [
          { kind: 'create', id, name: 'Sky' },
          {
            kind: 'update',
            id,
            color: {
              vibrance: 17,
              colorMixer: { ranges: { blue: { hue: 15, saturation: -5 } } },
              colorGrading: { tones: { shadows: { hue: 207.5, saturation: 12 } }, balance: 8 },
            },
          },
          { kind: 'duplicate', id, newId: copy, name: 'Water' },
        ],
      },
    }
    const schema = (await f.client.listTools()).tools.find(
      (tool) => tool.name === 'irodori_mutate_masks',
    )!.inputSchema
    const validate = new AjvJsonSchemaValidator().getValidator(schema as JsonSchemaType)
    expect(validate({ ...request, requestId: f.context.requestId }).valid).toBe(true)
    const saved = await f.call<EditState>('irodori_mutate_masks', request)
    expect(saved.settings.maskStack[0].color).toEqual(saved.settings.maskStack[1].color)
    const changed = await f.call<EditState>('irodori_mutate_masks', {
      photoId,
      expectedRevision: saved.revision,
      maskMutation: {
        operations: [
          {
            kind: 'update',
            id: copy,
            color: {
              colorMixer: { ranges: { blue: { luminance: -20 }, aqua: { hue: 12 } } },
              colorGrading: { tones: { highlights: { saturation: 8 } }, blending: 72 },
            },
          },
        ],
      },
    })
    expect(changed.settings.maskStack[0].color).toMatchObject({
      vibrance: 17,
      colorMixer: {
        ranges: { blue: { hue: 15, saturation: -5, luminance: -20 }, aqua: { hue: 12 } },
      },
      colorGrading: {
        tones: { shadows: { hue: 207.5, saturation: 12 }, highlights: { saturation: 8 } },
        blending: 72,
        balance: 8,
      },
    })
    expect(changed.settings.maskStack[1]).toEqual(saved.settings.maskStack[1])
    expect(changed.settings).toEqual({ ...before.settings, maskStack: changed.settings.maskStack })
    for (const color of [
      { vibrance: -101 },
      { colorMixer: { ranges: { pink: { hue: 1 } } } },
      { colorGrading: { blending: 101 } },
    ]) {
      const bad = {
        photoId,
        expectedRevision: changed.revision,
        maskMutation: { operations: [{ kind: 'update', id, color }] },
      }
      expect(validate({ ...bad, requestId: f.context.requestId }).valid).toBe(false)
      expect((await f.raw('irodori_mutate_masks', bad)).isError).toBe(true)
    }
    expect((await f.t.library.getEdits(photoId)).revision).toBe(changed.revision)
    const undone = await f.call<EditState>('irodori_undo_edit', {
      photoId,
      expectedRevision: changed.revision,
    })
    expect(undone.settings).toEqual(saved.settings)
    const redone = await f.call<EditState>('irodori_redo_edit', {
      photoId,
      expectedRevision: undone.revision,
    })
    expect(redone.settings).toEqual(changed.settings)
  } finally {
    await f.close()
  }
})

test('local Color partial updates, validation and reset share manual history without changing global white balance', async () => {
  const f = await fixture(),
    photoId = f.t.ids[0],
    id = randomUUID()
  try {
    const before = await f.t.library.getEdits(photoId)
    const created = await f.call<EditState>('irodori_mutate_masks', {
      photoId,
      expectedRevision: before.revision,
      maskMutation: { operations: [{ kind: 'create', id, name: 'Foliage' }] },
    })
    for (const color of [{ temperature: 101 }, { tint: 0.5 }, { kelvin: 5500 }]) {
      const refused = await f.raw('irodori_mutate_masks', {
        photoId,
        expectedRevision: created.revision,
        maskMutation: { operations: [{ kind: 'update', id, color }] },
      })
      expect(refused.isError).toBe(true)
      expect((await f.t.library.getEdits(photoId)).revision).toBe(created.revision)
    }
    const colored = await f.call<EditState>('irodori_mutate_masks', {
      photoId,
      expectedRevision: created.revision,
      maskMutation: {
        operations: [{ kind: 'update', id, color: { temperature: -20, saturation: -12 } }],
      },
    })
    const manual = await f.t.library.mutateMasks(photoId, colored.revision, {
      operations: [{ kind: 'update', id, color: { tint: 4 } }],
    })
    expect(manual.settings.maskStack[0].color).toEqual({
      temperature: -20,
      tint: 4,
      saturation: -12,
    })
    expect(manual.settings.whiteBalance).toEqual(before.settings.whiteBalance)
    const refreshed = await f.call<EditState>('irodori_get_edits', { photoId })
    expect(refreshed.settings).toEqual(manual.settings)
    const reset = await f.call<EditState>('irodori_mutate_masks', {
      photoId,
      expectedRevision: manual.revision,
      maskMutation: {
        operations: [{ kind: 'update', id, color: { temperature: 0, tint: 0, saturation: 0 } }],
      },
    })
    expect(reset.revision).toBe(manual.revision + 1)
    expect(reset.settings.maskStack[0].color).toEqual({ temperature: 0, tint: 0, saturation: 0 })
    const undone = await f.call<EditState>('irodori_undo_edit', {
      photoId,
      expectedRevision: reset.revision,
    })
    expect(undone.settings).toEqual(manual.settings)
    const redone = await f.call<EditState>('irodori_redo_edit', {
      photoId,
      expectedRevision: undone.revision,
    })
    expect(redone.settings).toEqual(reset.settings)
    expect((await f.t.library.getEditHistory(photoId)).snapshots).toHaveLength(5)
    await f.t.originalsUnchanged()
  } finally {
    await f.close()
  }
})

test('mask MCP enforces point bounds, exact-instance credentials and one-refresh conflict protection', async () => {
  const f = await fixture(),
    photoId = f.t.ids[0],
    id = randomUUID()
  try {
    const invalidPoints = await f.raw('irodori_get_mask_context', {
      photoId,
      expectedRevision: 0,
      points: Array.from({ length: 129 }, () => ({ x: 0.5, y: 0.5 })),
    })
    expect(invalidPoints.isError).toBe(true)
    expect(JSON.stringify(invalidPoints.content)).toContain('128')
    const connection = f.endpoint.agentConnection(f.token)
    const unauthenticated = await fetch(`http://127.0.0.1:${connection.port}/editor`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${'0'.repeat(64)}` },
      body: JSON.stringify({
        operation: 'irodori_mutate_masks',
        photoId,
        expectedRevision: 0,
        requestId: f.context.requestId,
        maskMutation: { operations: [{ kind: 'create', id, name: 'Wrong instance' }] },
      }),
    })
    expect(unauthenticated.status).toBe(403)
    const stale = await f.raw('irodori_mutate_masks', {
      photoId,
      expectedRevision: 0,
      requestId: randomUUID(),
      maskMutation: { operations: [{ kind: 'create', id, name: 'Stale' }] },
    })
    expect(stale.isError).toBe(true)
    expect((await f.t.library.getEdits(photoId)).revision).toBe(0)
    await f.call<EditState>('irodori_mutate_masks', {
      photoId,
      expectedRevision: 0,
      maskMutation: { operations: [{ kind: 'create', id, name: 'Subject' }] },
    })
    await f.t.library.updateEdits(photoId, { contrast: 5 }, 1)
    const conflicted = await f.raw('irodori_mutate_masks', {
      photoId,
      expectedRevision: 1,
      maskMutation: { operations: [{ kind: 'update', id, light: { exposureEv: 0.4 } }] },
    })
    expect(conflicted.isError).toBe(true)
    expect(JSON.stringify(conflicted.content)).toContain('Refresh')
    const refreshed = await f.call<EditState>('irodori_get_edits', { photoId })
    expect(refreshed.revision).toBe(2)
    const applied = await f.call<EditState>('irodori_mutate_masks', {
      photoId,
      expectedRevision: 2,
      maskMutation: { operations: [{ kind: 'update', id, light: { exposureEv: 0.4 } }] },
    })
    expect(applied.revision).toBe(3)
    await f.t.library.updateEdits(photoId, { contrast: 10 }, 3)
    const paused = await f.raw('irodori_mutate_masks', {
      photoId,
      expectedRevision: 3,
      maskMutation: { operations: [{ kind: 'delete', id }] },
    })
    expect(paused.isError).toBe(true)
    expect(JSON.stringify(paused.content)).toContain('Paused')
    expect((await f.raw('irodori_get_edits', { photoId })).isError).toBe(true)
    const preserved = await f.t.library.getEdits(photoId)
    expect(preserved.revision).toBe(4)
    expect(preserved.settings.maskStack[0]).toMatchObject({ id, light: { exposureEv: 0.4 } })
    expect((await f.t.library.getEditHistory(photoId)).snapshots).toHaveLength(5)
  } finally {
    await f.close()
  }
})

test('managed MCP maps extended gradient points explicitly and commits complete gradient geometry atomically', async () => {
  const f = await fixture(),
    photoId = f.t.ids[0],
    id = randomUUID()
  try {
    const tools = (await f.client.listTools()).tools
    const contextSchema = tools.find(
      (tool) => tool.name === 'irodori_get_mask_context',
    )!.inputSchema
    expect(contextSchema.properties).toHaveProperty('allowOutsidePhoto')
    const args = {
      photoId,
      expectedRevision: 0,
      points: [
        { x: -1, y: 0.2 },
        { x: 2, y: 0.8 },
      ],
    }
    expect((await f.raw('irodori_get_mask_context', args)).isError).toBe(true)
    const context = await f.call<MappedContext>('irodori_get_mask_context', {
      ...args,
      allowOutsidePhoto: true,
    })
    expect(context.points).toEqual([
      { x: expect.closeTo(-0.25, 12), y: expect.closeTo(0.2, 12) },
      { x: expect.closeTo(1.25, 12), y: expect.closeTo(0.8, 12) },
    ])
    expect(
      (await f.raw('irodori_get_mask_context', { ...args, allowOutsidePhoto: 'true' })).isError,
    ).toBe(true)
    const gradient = { kind: 'linear', start: context.points[0], end: context.points[1] }
    const created = await f.call<EditState>('irodori_mutate_masks', {
      photoId,
      expectedRevision: 0,
      maskMutation: { operations: [{ kind: 'create', id, name: 'Sky gradient', gradient }] },
    })
    expect(created.revision).toBe(1)
    expect(created.settings.maskStack[0].gradient).toEqual(gradient)
    expect((await f.t.library.getEditHistory(photoId)).snapshots).toHaveLength(2)
    const next = {
      kind: 'radial',
      center: { x: 0.5, y: 0.5 },
      radiusX: 0.4,
      radiusY: 0.4,
      rotation: 30,
      feather: 50,
    }
    const changed = await f.call<EditState>('irodori_mutate_masks', {
      photoId,
      expectedRevision: 1,
      maskMutation: { operations: [{ kind: 'update', id, gradient: next }] },
    })
    expect(changed.settings.maskStack[0].gradient).toEqual(next)
    const partial = await f.raw('irodori_mutate_masks', {
      photoId,
      expectedRevision: 2,
      maskMutation: {
        operations: [{ kind: 'update', id, gradient: { kind: 'radial', feather: 10 } }],
      },
    })
    expect(partial.isError).toBe(true)
    const brush = await f.raw('irodori_mutate_masks', {
      photoId,
      expectedRevision: 2,
      maskMutation: {
        operations: [
          {
            kind: 'stroke',
            id,
            stroke: { mode: 'add', radius: 0.1, feather: 0.5, points: [context.points[0]] },
          },
        ],
      },
    })
    expect(brush.isError).toBe(true)
    expect((await f.t.library.getEdits(photoId)).revision).toBe(2)
    const undone = await f.call<EditState>('irodori_undo_edit', { photoId, expectedRevision: 2 })
    expect(undone.settings.maskStack[0].gradient).toEqual(gradient)
  } finally {
    await f.close()
  }
})

test('MCP edits independent copied groups and explicit result corrections through shared Undo/Redo', async () => {
  const f = await fixture()
  try {
    const photoId = f.t.ids[0],
      source = randomUUID(),
      destination = randomUUID(),
      component = randomUUID()
    const radial = {
      kind: 'radial' as const,
      center: { x: 0.5, y: 0.5 },
      radiusX: 0.4,
      radiusY: 0.4,
      rotation: 0,
      feather: 50,
    }
    const created = await f.call<EditState>('irodori_mutate_masks', {
      photoId,
      expectedRevision: 0,
      maskMutation: {
        operations: [
          { kind: 'create', id: source, name: 'Bird', gradient: radial },
          { kind: 'create', id: destination, name: 'Water', gradient: radial },
          { kind: 'update', id: destination, light: { exposureEv: -1 } },
          {
            kind: 'component-copy',
            id: destination,
            componentId: component,
            sourceMaskId: source,
            name: 'Protected bird',
            operator: 'subtract',
          },
        ],
      },
    })
    expect(created.revision).toBe(1)
    const water = created.settings.maskStack.find((mask) => mask.id === destination)!
    expect(water.operands?.[0]).toMatchObject({
      id: component,
      operator: 'subtract',
      gradient: radial,
    })
    expect(water.operands?.[0]).not.toHaveProperty('light')
    const changed = await f.call<EditState>('irodori_mutate_masks', {
      photoId,
      expectedRevision: 1,
      maskMutation: {
        operations: [
          { kind: 'update', id: source, gradient: { ...radial, feather: 0 } },
          {
            kind: 'component-update',
            id: destination,
            componentId: component,
            operator: 'intersect',
            name: 'Restricted water',
          },
          {
            kind: 'stroke',
            id: destination,
            componentId: component,
            strokeTarget: 'result',
            stroke: { mode: 'subtract', radius: 0.1, feather: 0, points: [{ x: 0.5, y: 0.5 }] },
          },
        ],
      },
    })
    const copy = changed.settings.maskStack.find((mask) => mask.id === destination)!.operands![0]
    expect(copy.gradient).toEqual(radial)
    expect(copy.head).toBeNull()
    expect(copy.resultHead).toHaveLength(64)
    const resolved = f.t.library
      .resolvedMasks(photoId, changed.settings.maskStack)
      .find((mask) => mask.id === destination)!
    expect(resolved.operands![0].resultStrokes).toHaveLength(1)
    const undone = await f.call<EditState>('irodori_undo_edit', { photoId, expectedRevision: 2 })
    expect(undone.settings).toEqual(created.settings)
    const redone = await f.call<EditState>('irodori_redo_edit', { photoId, expectedRevision: 3 })
    expect(redone.settings).toEqual(changed.settings)
    expect((await f.t.library.getEditHistory(photoId)).snapshots).toHaveLength(3)
  } finally {
    await f.close()
  }
})
