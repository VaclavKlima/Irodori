import { agentDepthTools, agentRetouchTools, agentTools } from '../src/main/agent/policy.ts'
import { maskBrushIdSchema, maskStrokeSchema } from '../src/shared/mask-brush.ts'
import { presetGroupKeys } from '../src/shared/preset-controls.ts'
import { presetIcons, presetColors } from '../src/shared/preset-appearance.ts'
import { retouchLimits } from '../src/shared/retouch.ts'
import { skyModelNotice } from '../src/shared/sky-model-license.ts'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

const profile =
  process.env.IRODORI_PROFILE ??
  (process.platform === 'win32'
    ? join(process.env.APPDATA ?? homedir(), 'Irodori')
    : process.platform === 'darwin'
      ? join(homedir(), 'Library', 'Application Support', 'Irodori')
      : join(process.env.XDG_CONFIG_HOME ?? join(homedir(), '.config'), 'Irodori'))
const photoId = { type: 'string', pattern: '^[a-f0-9]{64}$' }
const expectedRevision = { type: 'integer', minimum: 0 }
const schema = (properties, required = Object.keys(properties)) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
})
const retouchId = { type: 'string', format: 'uuid' }
const retouchRectangle = {
  x: { type: 'number', minimum: 0, maximum: 1 },
  y: { type: 'number', minimum: 0, maximum: 1 },
  width: { type: 'number', exclusiveMinimum: 0, maximum: 1 },
  height: { type: 'number', exclusiveMinimum: 0, maximum: 1 },
}
const retouchCoverage = {
  oneOf: [
    schema({ kind: { const: 'rectangle' }, ...retouchRectangle }),
    schema({ kind: { enum: ['mask', 'object'] }, id: maskBrushIdSchema }),
  ],
}
const retouchStrokes = {
  type: 'array',
  maxItems: retouchLimits.strokes,
  items: maskStrokeSchema,
  description:
    'Ordered Paint and Erase corrections on draft coverage only. Use short strokes with mapped canonical points.',
}
const retouchFeatherPx = {
  type: 'number',
  minimum: 0,
  maximum: retouchLimits.featherPx,
  multipleOf: 0.5,
  description: 'Feather the final draft coverage in canonical source pixels. Defaults to zero.',
}
const retouchGuidePoint = schema({ x: retouchRectangle.x, y: retouchRectangle.y })
const retouchAlignmentGuides = {
  type: 'array',
  maxItems: retouchLimits.alignmentGuides,
  items: schema({ from: retouchGuidePoint, to: retouchGuidePoint }),
  description:
    'Pair visible ends of each interrupted straight edge on opposite sides of the repair. Trace both edges of a stripe when both pairs are visible. Map the endpoints to normalized canonical coordinates using irodori_get_mask_context. Blue guide lines appear only inside replacement coverage.',
}
const retouchObservation = { type: 'string', minLength: 1, maxLength: 1000 }
const retouchDraftTarget = { photoId, expectedRevision, retouchId }
const inspection = schema(
  {
    region: schema({
      units: { enum: ['pixels', 'normalized'] },
      x: { type: 'number', minimum: 0 },
      y: { type: 'number', minimum: 0 },
      width: { type: 'number', exclusiveMinimum: 0 },
      height: { type: 'number', exclusiveMinimum: 0 },
      gridIdentity: { type: 'string' },
    }),
    resolutionPercent: { type: 'number', exclusiveMinimum: 0, maximum: 100 },
    encoding: {
      oneOf: [
        schema(
          { format: { const: 'jpeg' }, quality: { type: 'integer', minimum: 1, maximum: 100 } },
          ['format'],
        ),
        schema({ format: { const: 'png' } }),
      ],
    },
    comparison: { enum: ['after', 'before', 'pair'] },
    hdr: { type: 'boolean' },
  },
  [],
)
const mergeSettings = schema({
  mode: { enum: ['hdr', 'noise'] },
  referenceId: photoId,
  autoAlign: { type: 'boolean' },
  autoCrop: { type: 'boolean' },
  deghost: { type: 'boolean' },
  strength: { type: 'integer', minimum: 0, maximum: 100 },
})
const reviewId = { type: 'string' }
const browseQuery = schema({
  search: { type: 'string', maxLength: 500 },
  grouping: { enum: ['date', 'month', 'year'] },
})
const gradientPoint = schema({
  x: { type: 'number', minimum: -1, maximum: 2 },
  y: { type: 'number', minimum: -1, maximum: 2 },
})
const maskGradient = {
  oneOf: [
    schema({ kind: { const: 'linear' }, start: gradientPoint, end: gradientPoint }),
    schema({
      kind: { const: 'radial' },
      center: gradientPoint,
      radiusX: { type: 'number', exclusiveMinimum: 0, maximum: 2 },
      radiusY: { type: 'number', exclusiveMinimum: 0, maximum: 2 },
      rotation: { type: 'number', minimum: -180, maximum: 180 },
      feather: { type: 'integer', minimum: 0, maximum: 100 },
    }),
  ],
}
const maskComponentId = maskBrushIdSchema
const maskRange = {
  oneOf: [
    schema({
      version: { const: 1 },
      kind: { const: 'color' },
      samples: {
        type: 'array',
        minItems: 1,
        maxItems: 5,
        items: schema({
          a: { type: 'number', minimum: -1e7, maximum: 1e7 },
          b: { type: 'number', minimum: -1e7, maximum: 1e7 },
        }),
      },
      range: { type: 'integer', minimum: 0, maximum: 100 },
      softness: { type: 'integer', minimum: 0, maximum: 100 },
    }),
    schema({
      version: { const: 1 },
      kind: { const: 'luminance' },
      lower: { type: 'number', minimum: 0 },
      upper: { anyOf: [{ type: 'number', minimum: 0 }, { type: 'null' }] },
      softness: { type: 'integer', minimum: 0, maximum: 100 },
    }),
  ],
}
const maskName = { type: 'string', minLength: 1, maxLength: 100 }
const maskOperator = { enum: ['add', 'subtract', 'intersect'] }
const maskEdge = schema(
  {
    featherPx: { type: 'number', minimum: 0, maximum: 64, multipleOf: 0.5 },
    shiftPx: { type: 'integer', minimum: -16, maximum: 16 },
  },
  [],
)
const maskStroke = maskStrokeSchema
const selectionTarget = {
  oneOf: [
    schema({ kind: { const: 'new-mask' } }),
    schema(
      {
        kind: { const: 'new-component' },
        maskId: maskComponentId,
        parentId: maskComponentId,
        componentId: maskComponentId,
        name: maskName,
        operator: maskOperator,
      },
      ['kind', 'maskId', 'componentId', 'name', 'operator'],
    ),
    schema(
      {
        kind: { const: 'replace-component' },
        maskId: maskComponentId,
        componentId: maskComponentId,
        replacePrimary: { const: true },
      },
      ['kind', 'maskId'],
    ),
  ],
}
const colorAmount = { type: 'integer', minimum: -100, maximum: 100 }
const curveChannel = { enum: ['master', 'red', 'green', 'blue'] }
const curvePoints = {
  type: 'array',
  minItems: 2,
  maxItems: 16,
  items: schema({
    input: { type: 'number', minimum: -16, maximum: 64 },
    output: { type: 'number', minimum: -16, maximum: 64 },
  }),
}
const colorMixerRange = schema(
  { hue: colorAmount, saturation: colorAmount, luminance: colorAmount },
  [],
)
const gradingTone = schema(
  {
    hue: { type: 'number', minimum: 0, maximum: 359.9, multipleOf: 0.1 },
    saturation: { type: 'integer', minimum: 0, maximum: 100 },
    luminance: colorAmount,
  },
  [],
)
const colorMixer = schema(
  {
    version: { const: 1 },
    ranges: schema(
      Object.fromEntries(
        ['red', 'orange', 'yellow', 'green', 'aqua', 'blue', 'purple', 'magenta'].map((id) => [
          id,
          colorMixerRange,
        ]),
      ),
      [],
    ),
  },
  [],
)
const colorGrading = schema(
  {
    version: { const: 1 },
    tones: schema(
      Object.fromEntries(['shadows', 'midtones', 'highlights'].map((id) => [id, gradingTone])),
      [],
    ),
    blending: { type: 'integer', minimum: 0, maximum: 100 },
    balance: colorAmount,
  },
  [],
)
const exportOptionsSchema = schema(
  {
    version: { const: 1 },
    format: { enum: ['jpeg', 'heic'], default: 'jpeg' },
    output: { enum: ['auto', 'sdr', 'hdr'] },
    quality: { type: 'integer', minimum: 1, maximum: 100 },
    size: {
      oneOf: [
        schema({ mode: { const: 'original' } }),
        schema(
          {
            mode: { const: 'longest' },
            edge: { type: 'integer', minimum: 1, maximum: 32768 },
            allowEnlargement: {
              type: 'boolean',
              deprecated: true,
              description:
                'Obsolete. Omit this field and use Editor Upscaling via irodori_update_edits.',
            },
            method: { const: 'lanczos3', default: 'lanczos3' },
          },
          ['mode', 'edge'],
        ),
        schema(
          {
            mode: { const: 'fit' },
            width: { type: 'integer', minimum: 1, maximum: 32768 },
            height: { type: 'integer', minimum: 1, maximum: 32768 },
            allowEnlargement: {
              type: 'boolean',
              deprecated: true,
              description:
                'Obsolete. Omit this field and use Editor Upscaling via irodori_update_edits.',
            },
            method: { const: 'lanczos3', default: 'lanczos3' },
          },
          ['mode', 'width', 'height'],
        ),
      ],
    },
    names: {
      oneOf: [
        schema({ mode: { const: 'original' }, suffix: { type: 'string', maxLength: 100 } }),
        schema({
          mode: { const: 'sequence' },
          prefix: { type: 'string', minLength: 1, maxLength: 100 },
        }),
      ],
    },
    metadata: { enum: ['camera-copyright', 'copyright', 'none'] },
    existing: { enum: ['rename', 'skip'] },
    outputSharpening: {
      enum: ['off', 'low', 'standard', 'high'],
      default: 'off',
      description:
        'Export-only sharpening at final output size. Standard is the suggested starting point when sharpening is requested without a strength. Does not change saved detail sharpening.',
    },
  },
  ['version', 'output', 'quality', 'size', 'names', 'metadata', 'existing'],
)
let tools = [
  {
    name: 'irodori_get_editor_context',
    description:
      'Read the active photograph, confirmed revisions, frozen selection page, workspace, transient editing state and development mode. Selection paging never retargets an active managed request.',
    inputSchema: schema({ offset: { type: 'integer', minimum: 0 } }, []),
  },
  {
    name: 'irodori_get_editing_guidance',
    description:
      'Read on-demand Irodori operator guidance for one editing topic, including coordinate conventions, limitations and valid tool examples. Use when the chosen photographic goal needs unfamiliar controls. Static guidance does not inspect or edit a photograph.',
    inputSchema: schema({
      topic: {
        enum: [
          'tone',
          'color',
          'white-balance',
          'crop',
          'mask-brush',
          'mask-object',
          'mask-range',
          'mask-compound',
          'detail',
          'depth-blur',
          'inspection',
          'export',
          'presets',
        ],
      },
    }),
  },
  {
    name: 'irodori_get_photo_presentation_context',
    description:
      'Read the live workspace display target and the last reported application frame only when it belongs to this photo, revision and display-target generation. A target HDR mode does not establish a presented HDR frame. Other or stale frames return not-current. No source decoding, display preference changes or physical-output certification; image delivery HDR qualification remains separate.',
    inputSchema: schema({ photoId, expectedRevision }),
  },
  {
    name: 'irodori_get_mask_preview',
    description:
      'Inspect an existing root mask as grayscale coverage, SDR orange overlay or a matched pair. Read confirmed edits for maskId and preview context for grid-bound regions. Uses saved shape, current crop/lens/flip and shared GPU mask processing, including inversion, compounds, ranges and edges. Disabled or neutral root shapes remain inspectable; metadata distinguishes their actual effect. PNG only, default 1024 fit without enlargement, 100 percent photo-native, 8 MiB/image and 16 MiB/pair. Oversized requests fail without silent reduction. No edits, history entries, drafts or workspace selection changes.',
    inputSchema: schema(
      {
        photoId,
        expectedRevision,
        maskId: { type: 'string', format: 'uuid' },
        view: { enum: ['coverage', 'overlay', 'pair'], default: 'pair' },
        inspection: schema(
          {
            region: inspection.properties.region,
            resolutionPercent: inspection.properties.resolutionPercent,
          },
          [],
        ),
      },
      ['photoId', 'expectedRevision', 'maskId'],
    ),
  },
  {
    name: 'irodori_get_preview_context',
    description:
      'Read authoritative oriented, lens-corrected, cropped and upscaled working dimensions and grid identity, inspection formats, payload limits and HDR availability. Coordinates are independent of screen zoom/pan. Read before requesting a region.',
    inputSchema: schema({ photoId, expectedRevision }),
  },
  {
    name: 'irodori_get_photo_preview',
    description:
      'Inspect the complete photograph or a grid-bound pixel/normalized region. Optional inspection controls resolutionPercent independently from JPEG quality or lossless SDR PNG, comparison after/before/pair, and strict HDR. 100 percent is photo-native; omitted resolution fits the selected extent within 1024 pixels without enlargement. Before is a neutral rendition of the confirmed revision with current crop, lens and working size, not a historical revision. Extended payload limits are 8 MiB per image and 16 MiB per pair; oversized requests fail without reducing quality/resolution. HDR delivery requires a qualified client; SDR images cannot establish physical HDR luminance. Omit inspection for legacy whole-image SDR JPEG 1024/q80/1 MiB.',
    inputSchema: schema({ photoId, expectedRevision, inspection }, ['photoId', 'expectedRevision']),
  },
  {
    name: 'irodori_get_output_proof',
    description:
      'Encode/decode a frozen JPEG or HEIC export using shared Output preview including output sharpening. Prepare export first; use a unique UUID proofToken. Optional inspection shares photo region/grid, resolution, JPEG/PNG, matched neutral Before/After and HDR contracts. Regions map into the decoded export grid; 100 percent is export-native and may differ from photo-native. Both complete pair members are separately encoded/decoded with identical export settings before region extraction. Export quality in options and transfer JPEG quality in inspection are independent. No destination/history/preference writes. Omit inspection for legacy compact SDR overview. HDR vision remains capability gated.',
    inputSchema: schema(
      {
        preparationId: { type: 'string' },
        photoId,
        options: exportOptionsSchema,
        proofToken: { type: 'string', pattern: '^[a-f0-9-]{36}$' },
        inspection,
      },
      ['preparationId', 'photoId', 'options', 'proofToken'],
    ),
  },
  {
    name: 'irodori_get_edit_clipboard',
    description:
      'Read the session-local copied-edit source and available groups; copied settings remain main-owned.',
    inputSchema: schema({}),
  },
  {
    name: 'irodori_copy_edits',
    description:
      'Flush pending edits for this photo and copy its confirmed settings into a frozen session clipboard. Later source edits do not change the copy.',
    inputSchema: schema({ photoId }),
  },
  {
    name: 'irodori_prepare_paste_edits',
    description:
      'Freeze the complete destination selection, revisions and explicit groups. Defaults in the UI exclude Upscaling, crop, white balance and lens. Reports incompatible targets without silently dropping them. No photograph is changed.',
    inputSchema: schema({
      pasteRequest: schema({
        clipboardId: { type: 'string' },
        photoIds: { type: 'array', minItems: 1, maxItems: 100000, items: photoId },
        groups: {
          type: 'array',
          minItems: 1,
          uniqueItems: true,
          items: {
            enum: [
              'light',
              'curves',
              'color',
              'mixer',
              'grading',
              'noise',
              'sharpening',
              'upscaling',
              'crop',
              'white-balance',
              'lens',
            ],
          },
        },
      }),
    }),
  },
  {
    name: 'irodori_dispose_paste_preparation',
    description: 'Discard an unused paste preparation without changing photos.',
    inputSchema: schema({ preparationId: { type: 'string' } }),
  },
  {
    name: 'irodori_start_paste_edits',
    description:
      'Apply a prepared frozen copy as a bounded cancellable background task. Revision conflicts and incompatible targets are retained per photo. Each changed photo receives one ordinary Undo/Redo step. Restart retains completed results and does not replay unfinished edits.',
    inputSchema: schema({ preparationId: { type: 'string' } }),
  },
  {
    name: 'irodori_get_edit_application_results',
    description:
      'Read retained per-photo results in frozen selection order, including applied, unchanged, conflicts, unavailable, failed and unfinished outcomes.',
    inputSchema: schema({ taskId: { type: 'string' }, offset: { type: 'integer', minimum: 0 } }, [
      'taskId',
    ]),
  },

  {
    name: 'irodori_get_export_capabilities',
    description:
      'Read JPEG and system HEIC export availability, supported output-sharpening strengths and default, and operator, adapter and rendering versions. HDR export is independent of the current monitor.',
    inputSchema: schema({}),
  },
  {
    name: 'irodori_get_export_preferences',
    description:
      'Read the remembered authorized destination ID and its availability, and Last custom settings. Destination paths cannot be supplied through MCP; the user authorizes folders in the application.',
    inputSchema: schema({}),
  },
  {
    name: 'irodori_prepare_export',
    description:
      'Prepare the complete ordered photo ID set and freeze committed revisions without source leases. Returns a preparation ID, target count and HDR eligibility. Preparation expires after 15 minutes.',
    inputSchema: schema({ ids: { type: 'array', minItems: 1, maxItems: 100000, items: photoId } }),
  },
  {
    name: 'irodori_dispose_export_preparation',
    description: 'Discard an unused export preparation without changing export preferences.',
    inputSchema: schema({ preparationId: { type: 'string' } }),
  },
  {
    name: 'irodori_start_export',
    description:
      'Revalidate a preparation and authorized destination, atomically accept immutable output settings and source leases, and enqueue a background task. Custom format selects jpeg (default) or heic. Custom outputSharpening selects off, low, standard or high at the final output size without changing photo edits; omitted means off. Quick presets use JPEG, Auto output and sharpening off. Explicit HDR rejects unsupported sources. Custom options require version, output, quality, size, names, metadata and existing fields; the same application validator serves UI and MCP. No arbitrary write paths or replacement are allowed.',
    inputSchema: schema({
      exportRequest: schema(
        {
          preparationId: { type: 'string' },
          destinationId: { type: 'string' },
          action: { enum: ['maximum', 'high', 'smaller', 'custom', 'last-custom'] },
          options: exportOptionsSchema,
        },
        ['preparationId', 'destinationId', 'action'],
      ),
    }),
  },
  {
    name: 'irodori_get_export_results',
    description:
      'Read retained per-file export results in frozen selection order, including exported, skipped, failed and cancelled outcomes, plus the frozen output-sharpening strength and operator version.',
    inputSchema: schema({ taskId: { type: 'string' }, offset: { type: 'integer', minimum: 0 } }, [
      'taskId',
    ]),
  },
  {
    name: 'irodori_get_photo_actions_context',
    description:
      'Read canonical photo, selection and persisted photo-group targets, counts, revisions, target equivalence and per-command availability. Uses stored catalog facts only; no decoding. Unrelated imports may update revisions without changing targetIdentity. Mutations still revalidate their targets.',
    inputSchema: schema({
      photoId: { anyOf: [photoId, { type: 'null' }] },
      selectedIds: { type: 'array', items: photoId, uniqueItems: true },
    }),
  },
  {
    name: 'irodori_get_browse_summary',
    description:
      'Read matching Library sections and selected counts by camera calendar date, month, or year. Search uses case-insensitive literal terms across filename, camera, lens, format and capture date.',
    inputSchema: schema(
      { query: browseQuery, selectedIds: { type: 'array', items: photoId, uniqueItems: true } },
      ['query'],
    ),
  },
  {
    name: 'irodori_get_browse_chunk',
    description:
      'Read 60 individual photos in capture date descending order, including hidden stack members and merge results. Optional catalog revision rejects stale reads.',
    inputSchema: schema(
      { query: browseQuery, offset: { type: 'integer', minimum: 0 }, expectedRevision },
      ['query'],
    ),
  },
  {
    name: 'irodori_locate_browse_photo',
    description:
      'Locate a photo in the current Library search order without changing selection or active photo.',
    inputSchema: schema({ query: browseQuery, photoId, expectedRevision }, ['query', 'photoId']),
  },
  {
    name: 'irodori_get_browse_range',
    description:
      'Read inclusive individual photo references in search order. Browser ranges never expand stacks; a missing anchor falls back to the target.',
    inputSchema: schema({ query: browseQuery, fromId: photoId, toId: photoId }),
  },
  {
    name: 'irodori_get_browse_section',
    description:
      'Read every matching photo reference in a date, month, year or unknown section, including unloaded photos.',
    inputSchema: schema({ query: browseQuery, sectionKey: { type: 'string' } }),
  },
  {
    name: 'irodori_list_stacks',
    description: 'Read stack summaries and the gallery revision for manual grouping.',
    inputSchema: schema({}),
  },
  {
    name: 'irodori_get_photo_stack',
    description: 'Read a photo’s stack and its current revision.',
    inputSchema: schema({ photoId }),
  },
  {
    name: 'irodori_get_stack_members',
    description: 'Read 60 ordered stack members, cover first.',
    inputSchema: schema({ stackId: { type: 'string' }, offset: { type: 'integer', minimum: 0 } }, [
      'stackId',
    ]),
  },
  {
    name: 'irodori_get_stack_snapshot',
    description:
      'Read every current stack member in persisted order, including originals and previous merge results. Requires the displayed stack revision; stale or missing stacks fail.',
    inputSchema: schema({ stackId: { type: 'string' }, expectedRevision }),
  },
  {
    name: 'irodori_group_photos',
    description:
      'Group ungrouped photos with a selected cover. expectedRevision comes from list_stacks.',
    inputSchema: schema({
      ids: { type: 'array', items: photoId, minItems: 2, uniqueItems: true },
      coverId: photoId,
      expectedRevision,
    }),
  },
  {
    name: 'irodori_ungroup_stack',
    description:
      'Ungroup a stack, remembering this manual choice for automatic scans. Requires the stack revision.',
    inputSchema: schema({ stackId: { type: 'string' }, expectedRevision }),
  },
  {
    name: 'irodori_remove_from_stack',
    description: 'Remove one member without deleting its photo. Requires the stack revision.',
    inputSchema: schema({ photoId, expectedRevision }),
  },
  {
    name: 'irodori_set_stack_cover',
    description: 'Choose a member as cover using the stack revision.',
    inputSchema: schema({ stackId: { type: 'string' }, photoId, expectedRevision }),
  },
  {
    name: 'irodori_set_stack_expanded',
    description:
      'Persist inline expansion using the stack revision; preserves selections and active photo.',
    inputSchema: schema({
      stackId: { type: 'string' },
      expanded: { type: 'boolean' },
      expectedRevision,
    }),
  },
  {
    name: 'irodori_get_gallery_summary',
    description:
      'Read visible/stored totals and coherent catalog/stack revisions without decoding originals.',
    inputSchema: schema({ selectedIds: { type: 'array', items: photoId } }, []),
  },
  {
    name: 'irodori_get_gallery_chunk',
    description: 'Read up to 60 gallery records at a coherent catalog and stack revision.',
    inputSchema: schema({
      offset: { type: 'integer', minimum: 0 },
      galleryRevision: schema({ catalogRevision: expectedRevision, revision: expectedRevision }),
    }),
  },
  {
    name: 'irodori_list_gallery',
    description: 'Read 60 visible photo rows, with parent stack and stored-photo totals.',
    inputSchema: schema({ offset: { type: 'integer', minimum: 0 } }, []),
  },
  {
    name: 'irodori_locate_gallery_photo',
    description: 'Locate or navigate a visible row; hidden photos use their cover position.',
    inputSchema: schema({ photoId, direction: { type: 'integer', enum: [-1, 0, 1] } }, ['photoId']),
  },
  {
    name: 'irodori_get_gallery_range',
    description:
      'Read an inclusive gallery range in gallery order. Included covers select all current stack members, including collapsed or unloaded members, in persisted order. Hidden boundaries use their covers; member-only ranges remain individual.',
    inputSchema: schema({ fromId: photoId, toId: photoId }),
  },
  {
    name: 'irodori_group_capture_sequences',
    description:
      'Start a cancellable metadata-only scan of managed originals for verified Sony ZV-1A ARW continuous captures. BRK remains unverified.',
    inputSchema: schema({}),
  },
  {
    name: 'irodori_get_active_merge_review',
    description: 'Read the active merge review without starting or recomputing processing.',
    inputSchema: schema({}),
  },
  {
    name: 'irodori_get_merge_diagnostics',
    description:
      'Read alignment diagnostics and structured failure for the current review revision, including after failure. No paths are returned.',
    inputSchema: schema({ reviewId, expectedRevision }),
  },
  {
    name: 'irodori_create_merge_review',
    description:
      'Validate 2–32 Sony RAW photo IDs and lease their sources for HDR or noise stacking.',
    inputSchema: schema({
      ids: { type: 'array', items: photoId, minItems: 2, maxItems: 32, uniqueItems: true },
      mode: { enum: ['hdr', 'noise'] },
    }),
  },
  {
    name: 'irodori_update_merge_review',
    description:
      'Update bounded merge settings using the current review revision; cancels superseded preparation.',
    inputSchema: schema({ reviewId, expectedRevision, settings: mergeSettings }),
  },
  {
    name: 'irodori_request_merge_preview',
    description:
      'Prepare and validate the native merge. Returns full-resolution result, reference and overlay URLs and the reviewed recipe.',
    inputSchema: schema({ reviewId, expectedRevision }),
  },
  {
    name: 'irodori_start_merge',
    description:
      'Freeze the prepared recipe and publish a new editable master as a background task.',
    inputSchema: schema({ reviewId, expectedRevision }),
  },
  {
    name: 'irodori_dispose_merge_review',
    description: 'Cancel review preparation and release source leases.',
    inputSchema: schema({ reviewId }),
  },
  {
    name: 'irodori_get_merge_provenance',
    description: 'Read permanent recipe, source capture metadata and source availability.',
    inputSchema: schema({ photoId }),
  },
  {
    name: 'irodori_list_tasks',
    description: 'Read background task progress and result photo IDs.',
    inputSchema: schema({}),
  },
  {
    name: 'irodori_get_task_errors',
    description: 'Read up to 60 background task errors.',
    inputSchema: schema({ taskId: { type: 'string' }, offset: { type: 'integer', minimum: 0 } }, [
      'taskId',
    ]),
  },
  {
    name: 'irodori_cancel_task',
    description: 'Cancel a background task, waiting for durable publication when necessary.',
    inputSchema: schema({ taskId: { type: 'string' } }),
  },
  {
    name: 'irodori_dismiss_task',
    description: 'Dismiss a finished task.',
    inputSchema: schema({ taskId: { type: 'string' } }),
  },
  {
    name: 'irodori_get_preview_diagnostics',
    description:
      'Read preview preparation, cache, loading and presentation diagnostics for the active photo.',
    inputSchema: schema({}),
  },
  {
    name: 'irodori_get_display_state',
    description:
      'Read the requested preference, detected monitor/adapter capabilities, target, actual frame presentation and unverified physical-output status.',
    inputSchema: schema({}),
  },
  {
    name: 'irodori_set_preview_preference',
    description: 'Set workspace Auto, HDR, or SDR preference without changing photo edits.',
    inputSchema: schema({ preference: { enum: ['auto', 'hdr', 'sdr'] } }),
  },
  {
    name: 'irodori_get_photo_diagnostics',
    description:
      'Read exact histogram bins and clipping counts for the committed whole photo, a rectangle, or the pixels covered by one saved root mask. Use irodori_get_edits for mask IDs and irodori_get_preview_context to verify the current grid. Choose region or maskId. The current Console turn’s frozen rectangle for the same photo applies only when both are omitted. Returns labeled SDR PNG overlays for available output clipping and HDR content above reference white. Read presentation context for the current display generation or select a fixed SDR target. This read leaves edits and display settings intact.',
    inputSchema: {
      ...schema(
        {
          photoId,
          expectedRevision,
          region: inspection.properties.region,
          maskId: maskBrushIdSchema,
          gridIdentity: { type: 'string', pattern: '^[a-f0-9]{64}$' },
          target: { enum: ['current', 'sdr'], default: 'current' },
          targetGeneration: { type: 'integer', minimum: 0 },
        },
        ['photoId', 'expectedRevision'],
      ),
      not: { required: ['region', 'maskId'] },
      dependencies: { gridIdentity: ['maskId'] },
    },
  },
  {
    name: 'irodori_get_photo_statistics',
    description:
      'Exact committed statistics. Omit domain for compatible SDR sRGB bins. working-hdr is scene-linear; content-hdr is fixed Rec.2020 HDR content; output is the presented rendition. Current display diagnostics require targetGeneration from display state.',
    inputSchema: schema(
      {
        photoId,
        expectedRevision,
        domain: { enum: ['working-hdr', 'content-hdr', 'output'] },
        target: { enum: ['sdr', 'current'] },
        targetGeneration: { type: 'integer', minimum: 0 },
      },
      ['photoId', 'expectedRevision'],
    ),
  },
  {
    name: 'irodori_get_photo_pixel',
    description:
      'Sample committed HDR edits at integer native-image coordinates, including merged masters. working-hdr is scene-linear; content-hdr is fixed Rec.2020 HDR content; output is the presented rendition. Returns linear RGB, alpha and brightness relative to reference white. Current output requires targetGeneration from display state.',
    inputSchema: schema(
      {
        photoId,
        expectedRevision,
        x: { type: 'integer', minimum: 0 },
        y: { type: 'integer', minimum: 0 },
        domain: { enum: ['working-hdr', 'content-hdr', 'output'] },
        target: { enum: ['sdr', 'current'] },
        targetGeneration: { type: 'integer', minimum: 0 },
      },
      ['photoId', 'expectedRevision', 'x', 'y', 'domain'],
    ),
  },
  {
    name: 'irodori_list_photos',
    description: 'List imported photos, 60 per chunk.',
    inputSchema: schema({ offset: { type: 'integer', minimum: 0 } }, []),
  },
  {
    name: 'irodori_get_edit_capabilities',
    description:
      'Read supported global color operators, versioned semantics, source domains, range/tone IDs, parameter units and limits. White-balance provider support is returned by irodori_get_edits for each photo.',
    inputSchema: schema({}),
  },
  {
    name: 'irodori_get_edits',
    description: 'Read confirmed settings and revision.',
    inputSchema: schema({ photoId }),
  },
  {
    name: 'irodori_get_crop_context',
    description:
      'Read authoritative oriented and lens-corrected native dimensions, crop geometry and the confirmed revision. Use this source geometry when constructing a crop patch; export never fits invalid framing automatically.',
    inputSchema: schema({ photoId, expectedRevision }),
  },
  {
    name: 'irodori_propose_white_balance',
    description:
      'Read a neutral white-balance proposal from a supported single RAW capture before creative edits. Coordinates refer to the oriented, lens-corrected native image. Inspect validity, then apply its combined whiteBalance with irodori_update_edits at the same expected revision.',
    inputSchema: schema({
      photoId,
      expectedRevision,
      sample: schema({
        x: { type: 'number', minimum: 0, maximum: 1 },
        y: { type: 'number', minimum: 0, maximum: 1 },
        diameter: { type: 'integer', enum: [7, 15, 31] },
      }),
    }),
  },
  {
    name: 'irodori_sample_curve_tone',
    description:
      'Read a revision-bound 5 by 5 tone sample from the prepared working source, after white balance and Light. Master samples linear luminance before Master; RGB samples its working-space channel after Master. Normalized coordinates refer to the uncropped, oriented and lens-corrected source. Transparent samples are ignored. This operation changes no edits.',
    inputSchema: schema({
      photoId,
      expectedRevision,
      curveSample: schema({
        channel: curveChannel,
        x: { type: 'number', minimum: 0, maximum: 1 },
        y: { type: 'number', minimum: 0, maximum: 1 },
      }),
    }),
  },
  {
    name: 'irodori_get_edit_history',
    description: 'Read ordered settings snapshots and history cursor.',
    inputSchema: schema({ photoId }),
  },
  {
    name: 'irodori_propose_retouch',
    description:
      'Hand a Retouch Remove or Fill proposal to the Editor for manual control. Use a bounded rectangle in canonical normalized source coordinates from the mask context. The user reviews inputs, generates, and applies in the Editor.',
    inputSchema: schema(
      {
        photoId,
        expectedRevision,
        region: schema(retouchRectangle),
        mode: { enum: ['remove', 'fill'] },
        prompt: { type: 'string', maxLength: 2000 },
      },
      ['photoId', 'expectedRevision', 'region', 'mode', 'prompt'],
    ),
  },
  {
    name: 'irodori_prepare_retouch',
    description:
      'Prepare a requested Retouch edit on the frozen active Editor photograph. Use Inspect region as a location hint. For a discrete object over texture or lines such as crosswalk stripes, use a tight object selection created by this request or a suitable mask. Use targetStrokes to fill missed parts or erase overreach. Keep visible stripe and curb segments outside replacement coverage. In a requested alignment test, use experimental alignmentGuides to connect corresponding visible ends across the repair. Use a rectangle for a rectangular defect or fill area, mapped via irodori_get_mask_context. Add Protect and optional protectStrokes for nearby details. Apply a small feather where needed and inspect both returned images. The guide uses red for replacement, green for Protect, and blue for alignment. Confirm coverage and check that any blue lines follow the visible edges before generating. Prepare changes only the draft.',
    inputSchema: schema(
      {
        photoId,
        expectedRevision,
        target: retouchCoverage,
        protect: retouchCoverage,
        targetStrokes: retouchStrokes,
        protectStrokes: retouchStrokes,
        targetFeatherPx: retouchFeatherPx,
        protectFeatherPx: retouchFeatherPx,
        alignmentGuides: retouchAlignmentGuides,
        mode: { enum: ['remove', 'fill'] },
        prompt: { type: 'string', maxLength: 2000 },
      },
      ['photoId', 'expectedRevision', 'target', 'mode', 'prompt'],
    ),
  },
  {
    name: 'irodori_generate_retouch',
    description:
      'Generate once for an explicit user Retouch edit request. Submit only after inspecting the exact prepared context and guide. Confirm both coverage and protection and describe what the images show. The approved crop and guide use the signed-in account’s Codex allowance. After a ready result, inspect the candidate. Report failures without automatically generating again.',
    inputSchema: schema({
      ...retouchDraftTarget,
      selectionReview: schema({
        coversTarget: { const: true },
        protectsSurroundings: { const: true },
        observation: retouchObservation,
      }),
    }),
  },
  {
    name: 'irodori_inspect_retouch',
    description:
      'Compare the current edit and the rendered candidate at matching 100% native coordinates in SDR. Start with the complete repair context. Optionally inspect a smaller overlapping output pixel rectangle for an edge. Verify the requested change, retained detail and protection, and the brightness, color and texture along each edge. For guided repairs, check that the reconstructed edges join the visible ends and preserve the line width and direction. Keep the latest reviewToken for Apply. Discard and report any unacceptable or uncertain result.',
    inputSchema: schema(
      {
        ...retouchDraftTarget,
        region: schema({
          x: { type: 'integer', minimum: 0 },
          y: { type: 'integer', minimum: 0 },
          width: { type: 'integer', minimum: 1 },
          height: { type: 'integer', minimum: 1 },
        }),
      },
      Object.keys(retouchDraftTarget),
    ),
  },
  {
    name: 'irodori_apply_retouch',
    description:
      'Save one verified candidate as one Undo step after inspecting its matched comparison. Use the latest reviewToken and describe concrete image evidence for the requested change, edge blend and details kept. Use irodori_get_photo_preview at the confirmed revision to inspect the saved result in the same region. Report what was applied and any remaining visible issues.',
    inputSchema: schema({
      ...retouchDraftTarget,
      reviewToken: retouchId,
      candidateReview: schema({
        matchesIntent: { const: true },
        edgesBlend: { const: true },
        protectsSurroundings: { const: true },
        observation: retouchObservation,
      }),
    }),
  },
  {
    name: 'irodori_discard_retouch',
    description:
      'Discard a prepared selection or candidate from this request without changing saved edits. Report any visible seam, incorrect selection, missing protected detail or other reason the candidate was discarded.',
    inputSchema: schema(retouchDraftTarget),
  },
  {
    name: 'irodori_get_mask_context',
    description:
      'Read revision-bound canonical/current cropped-output dimensions and map up to 128 normalized compact-preview positions to canonical source coordinates for brush strokes or gradients. With ordinary mapped points, brushExamples.paint/erase contain complete strokes using the first actual mapped point; choose radius/feather for the intended correction. allowOutsidePhoto defaults false (0–1); true permits -1–2 gradient positions, subject to mapped source bounds, without brush examples. Main applies the exact crop/lens/flip pull mapping; the response omits full geometry. Reuse prepared source data; no photo edit.',
    inputSchema: schema(
      {
        photoId,
        expectedRevision,
        allowOutsidePhoto: { type: 'boolean', default: false },
        points: {
          type: 'array',
          maxItems: 128,
          items: schema({
            x: { type: 'number', minimum: -1, maximum: 2 },
            y: { type: 'number', minimum: -1, maximum: 2 },
          }),
        },
      },
      ['photoId', 'expectedRevision'],
    ),
  },
  {
    name: 'irodori_sample_mask_range',
    description:
      'Read a fixed 7 by 7 native source neighborhood without editing. First get irodori_get_mask_context for this revision and its renderingIdentity. The point is normalized CURRENT CROPPED OUTPUT, not canonical stroke coordinates; main applies crop/lens/flip mapping. Sampling uses the canonical neutral source before creative edits, independent of SDR/HDR display. color contains brightness-normalized Oklab a/L,b/L for Color range samples, or null when color is undefined; luminance is source-white percent (100 = white; HDR may exceed 100). Fully transparent neighborhoods fail explicitly. Use returned values in range mask mutations.',
    inputSchema: schema({
      photoId,
      expectedRevision,
      rangeSample: schema({
        renderingIdentity: { type: 'string', minLength: 1, maxLength: 1024 },
        point: schema({
          x: { type: 'number', minimum: 0, maximum: 1 },
          y: { type: 'number', minimum: 0, maximum: 1 },
        }),
      }),
    }),
  },
  {
    name: 'irodori_get_object_selection_context',
    description:
      'Read object-selection capabilities and the frozen photograph/revision/grid. Optionally map a normalized current-photo box and points into canonical source coordinates. Use returned canonical box/points for selection prompts; no edit or inference.',
    inputSchema: schema(
      {
        photoId,
        expectedRevision,
        box: {
          type: 'array',
          minItems: 4,
          maxItems: 4,
          items: { type: 'number', minimum: 0, maximum: 1 },
        },
        points: {
          type: 'array',
          maxItems: 128,
          items: schema({
            x: { type: 'number', minimum: 0, maximum: 1 },
            y: { type: 'number', minimum: 0, maximum: 1 },
          }),
        },
      },
      ['photoId', 'expectedRevision'],
    ),
  },
  {
    name: 'irodori_create_object_selection',
    description:
      'Generate an editable selection proposal on the confirmed canonical grid. Set selection:"sky" to automatically find visible sky and disconnected openings, or selection:"background" for the background around a salient foreground subject; omit prompts for these modes. With selection omitted, use SAM 2 box/positive/negative prompts for an indicated object. Returns native canonical coverage separately from metadata; no history edit until explicit acceptance. Inspect coverage and native boundaries before accepting; Paint/Erase repairs mistakes. Optional maskId refines the legacy root. selectionTarget freezes a new-mask, new-component (maskId, componentId, optional parentId, name, operator), or replace-component destination. Existing corrections and controls are retained; acceptance cannot retarget it. replacePrimary:true explicitly replaces another starting source on acceptance. Object guides have six slots maximum; box uses two.',
    inputSchema: schema(
      {
        photoId,
        expectedRevision,
        gridIdentity: { type: 'string', pattern: '^[a-f0-9]{64}$' },
        maskId: { type: 'string', format: 'uuid' },
        selectionTarget,
        selection: { type: 'string', enum: ['sky', 'background'], description: skyModelNotice },
        prompts: schema(
          {
            box: {
              type: 'array',
              minItems: 4,
              maxItems: 4,
              items: { type: 'number', minimum: 0, maximum: 1 },
            },
            positivePoints: {
              type: 'array',
              maxItems: 6,
              items: {
                type: 'array',
                minItems: 2,
                maxItems: 2,
                items: { type: 'number', minimum: 0, maximum: 1 },
              },
            },
            negativePoints: {
              type: 'array',
              maxItems: 6,
              items: {
                type: 'array',
                minItems: 2,
                maxItems: 2,
                items: { type: 'number', minimum: 0, maximum: 1 },
              },
            },
          },
          ['positivePoints', 'negativePoints'],
        ),
      },
      ['photoId', 'expectedRevision', 'gridIdentity'],
    ),
  },
  {
    name: 'irodori_accept_object_selection',
    description:
      'Accept an inspected proposal as one shared Undo step. Creates a named Object mask or replaces the requested mask base while retaining manual strokes, controls and ordering. Refuses stale revision/source/grid. No model execution on history or export.',
    inputSchema: schema({
      photoId,
      expectedRevision,
      proposalId: { type: 'string', format: 'uuid' },
    }),
  },
  {
    name: 'irodori_cancel_object_selection',
    description:
      'Cancel pending object inference and discard its temporary proposal without changing accepted masks or history.',
    inputSchema: schema({ photoId }),
  },
  {
    name: 'irodori_mutate_masks',
    description:
      'Commit bounded mask operations as one photo-wide Undo step. Top-first list order applies bottom-to-top. Partial color updates accept relative temperature, tint, saturation and vibrance, each integer -100 to +100 with 0 neutral. Positive temperature warms and positive tint adds magenta; these are relative units, not Kelvin or camera white balance. Each mask applies Texture, color balance, Light, saturation/vibrance, color.colorMixer and color.colorGrading and blends coverage once. Mixer ranges and grading tones accept the same partial patches as global edits. ' +
      'Root texture accepts an integer -100 to +100, neutral 0; negative softens fine detail, positive enhances it. Texture runs on the cropped working grid and does not recover missing detail. Texture belongs to roots, never coverage components. Global white balance is unchanged. Geometry is normalized to the oriented uncorrected source, radius is a fraction of its shorter dimension. Whole-mask edge updates accept featherPx (0–64 in half-pixel steps) and shiftPx (-16–16 integer canonical source pixels); positive shift grows the affected region after inversion. Coverage order at every node is primary base/gradient and primary strokes, ordered child operands, result corrections, inversion, shift, then feather. Add uses max(A,B), Subtract A*(1-B), Intersect A*B. Disabled operands are skipped. component-add/copy/update/duplicate/remove/reorder manage owned editable groups, preserving the fixed starting coverage. Copies share immutable content without live dependencies or source Light/Color. Limits include disabled parts: 32 nodes per root, 256 per photograph, depth 8. Untargeted strokes address the root result; componentId and strokeTarget explicitly target primary or result corrections. These controls do not recover missing fine detail. Read current masks and revision with irodori_get_edits. Use the separate object-selection tools for AI proposals. ' +
      "Color/luminance range sources use range:{version:1,kind:color,samples:[{a,b}],range,softness} or range:{version:1,kind:luminance,lower,upper,softness}; kind values are strings. Color samples are brightness-normalized Oklab a/L,b/L returned by irodori_sample_mask_range, not RGB or ordinary Oklab. One to five samples form a union; Range/Softness are integer 0–100. Luminance bounds use source-white percent, 100=white and upper:null means all brighter values. Selection stays tied to the neutral source before edits, independently of display mode. Range replaces the whole source record; changing an existing source kind requires replacePrimary:true, preserving manual corrections, operands and adjustments. Only one generated, gradient or range source may occupy each node. Optional gradient on create atomically creates a neutral linear/radial mask; gradient on update replaces its entire geometry. One gradient per coverage node, mutually exclusive with that node's generated object base. Linear coverage fades from full-strength start to zero-strength end; radial selects inside. Coordinates and radii use normalized oriented source axes; rotations use degrees, Feather integer percent. Endpoint separation and both semiaxes require at least one source pixel.",
    inputSchema: schema({
      photoId,
      expectedRevision,
      maskMutation: schema({
        operations: {
          type: 'array',
          minItems: 1,
          maxItems: 64,
          items: {
            type: 'object',
            oneOf: [
              schema(
                {
                  kind: { const: 'create' },
                  id: { type: 'string', format: 'uuid' },
                  name: { type: 'string', minLength: 1, maxLength: 100 },
                  gradient: maskGradient,
                  range: maskRange,
                },
                ['kind', 'id', 'name'],
              ),
              schema(
                {
                  kind: { const: 'update' },
                  componentId: maskComponentId,
                  id: { type: 'string', format: 'uuid' },
                  name: { type: 'string', minLength: 1, maxLength: 100 },
                  enabled: { type: 'boolean' },
                  inverted: { type: 'boolean' },
                  gradient: maskGradient,
                  range: maskRange,
                  replacePrimary: { const: true },
                  texture: colorAmount,
                  color: schema(
                    {
                      temperature: colorAmount,
                      tint: colorAmount,
                      saturation: colorAmount,
                      vibrance: colorAmount,
                      colorMixer,
                      colorGrading,
                    },
                    [],
                  ),
                  edge: schema(
                    {
                      featherPx: { type: 'number', minimum: 0, maximum: 64, multipleOf: 0.5 },
                      shiftPx: { type: 'integer', minimum: -16, maximum: 16 },
                    },
                    [],
                  ),
                  light: schema(
                    {
                      exposureEv: { type: 'number', minimum: -5, maximum: 5, multipleOf: 0.01 },
                      contrast: colorAmount,
                      highlights: colorAmount,
                      shadows: colorAmount,
                      whites: colorAmount,
                      blacks: colorAmount,
                    },
                    [],
                  ),
                },
                ['kind', 'id'],
              ),
              schema({
                kind: { const: 'duplicate' },
                id: { type: 'string', format: 'uuid' },
                newId: { type: 'string', format: 'uuid' },
                name: { type: 'string', minLength: 1, maxLength: 100 },
              }),
              schema({ kind: { const: 'delete' }, id: { type: 'string', format: 'uuid' } }),
              schema({
                kind: { const: 'reorder' },
                ids: {
                  type: 'array',
                  maxItems: 32,
                  uniqueItems: true,
                  items: { type: 'string', format: 'uuid' },
                },
              }),
              schema(
                {
                  kind: { const: 'stroke' },
                  id: maskComponentId,
                  componentId: maskComponentId,
                  strokeTarget: {
                    enum: ['primary', 'result'],
                    description:
                      'Default result: after operands, before inversion/edges. Primary: before operands. Omit componentId for the root; otherwise use a confirmed owned component UUID.',
                  },
                  stroke: maskStroke,
                },
                ['kind', 'id', 'stroke'],
              ),
              schema(
                {
                  kind: { const: 'component-add' },
                  id: maskComponentId,
                  componentId: maskComponentId,
                  parentId: maskComponentId,
                  name: maskName,
                  operator: maskOperator,
                  gradient: maskGradient,
                  range: maskRange,
                  stroke: maskStroke,
                },
                ['kind', 'id', 'componentId', 'name', 'operator'],
              ),
              schema(
                {
                  kind: { const: 'component-copy' },
                  id: maskComponentId,
                  componentId: maskComponentId,
                  parentId: maskComponentId,
                  name: maskName,
                  operator: maskOperator,
                  sourceMaskId: maskComponentId,
                  sourceComponentId: maskComponentId,
                },
                ['kind', 'id', 'componentId', 'name', 'operator', 'sourceMaskId'],
              ),
              schema(
                {
                  kind: { const: 'component-update' },
                  id: maskComponentId,
                  componentId: maskComponentId,
                  name: maskName,
                  enabled: { type: 'boolean' },
                  inverted: { type: 'boolean' },
                  operator: maskOperator,
                  edge: maskEdge,
                  gradient: maskGradient,
                  range: maskRange,
                  replacePrimary: { const: true },
                  clearPrimary: { const: true },
                },
                ['kind', 'id', 'componentId'],
              ),
              schema({
                kind: { const: 'component-duplicate' },
                id: maskComponentId,
                componentId: maskComponentId,
                newId: maskComponentId,
                name: maskName,
              }),
              schema({
                kind: { const: 'component-remove' },
                id: maskComponentId,
                componentId: maskComponentId,
              }),
              schema(
                {
                  kind: { const: 'component-reorder' },
                  id: maskComponentId,
                  parentId: maskComponentId,
                  ids: { type: 'array', maxItems: 31, uniqueItems: true, items: maskComponentId },
                },
                ['kind', 'id', 'ids'],
              ),
            ],
          },
        },
      }),
    }),
  },
  {
    name: 'irodori_update_edits',
    description:
      'Commit one nondestructive edit using the expected revision. Mixer ranges and grading tones accept partial fields and retain other settings. One call is one photo-wide history entry. Conflicts require reloading settings; irodori_get_edit_capabilities describes units and ranges.',
    inputSchema: schema({
      photoId,
      expectedRevision,
      patch: schema(
        {
          curves: schema(
            {
              version: { const: 1 },
              master: curvePoints,
              red: curvePoints,
              green: curvePoints,
              blue: curvePoints,
            },
            [],
          ),
          exposureEv: { type: 'number', minimum: -5, maximum: 5, multipleOf: 0.01 },
          contrast: { type: 'integer', minimum: -100, maximum: 100 },
          highlights: { type: 'integer', minimum: -100, maximum: 100 },
          shadows: { type: 'integer', minimum: -100, maximum: 100 },
          whites: { type: 'integer', minimum: -100, maximum: 100 },
          blacks: { type: 'integer', minimum: -100, maximum: 100 },
          saturation: { type: 'integer', minimum: -100, maximum: 100 },
          vibrance: { type: 'integer', minimum: -100, maximum: 100 },
          noiseReduction: schema(
            {
              version: { const: 1 },
              luminance: { type: 'integer', minimum: 0, maximum: 100 },
              chroma: { type: 'integer', minimum: 0, maximum: 100 },
            },
            [],
          ),
          detailSharpening: schema(
            {
              version: { const: 1 },
              amount: { type: 'integer', minimum: 0, maximum: 100 },
              radius: {
                type: 'number',
                minimum: 0.5,
                maximum: 3,
                multipleOf: 0.1,
                description: 'Gaussian radius in working pixels. At 1× sharpening precedes crop.',
              },
              threshold: { type: 'integer', minimum: 0, maximum: 100 },
            },
            [],
          ),
          colorMixer,
          colorGrading,
          upscaling: schema({
            version: { const: 1 },
            method: { const: 'lanczos3' },
            scale: {
              type: 'number',
              minimum: 1,
              maximum: 32768,
              description:
                'Multiplier of the committed crop, limited by working image dimensions and memory.',
            },
          }),
          crop: schema({
            version: { const: 1 },
            quarterTurns: { type: 'integer', enum: [0, 1, 2, 3] },
            angle: { type: 'number', minimum: -45, maximum: 45, multipleOf: 0.01 },
            centerX: { type: 'number', exclusiveMinimum: 0, exclusiveMaximum: 1 },
            centerY: { type: 'number', exclusiveMinimum: 0, exclusiveMaximum: 1 },
            width: { type: 'number', exclusiveMinimum: 0, maximum: 1 },
            height: { type: 'number', exclusiveMinimum: 0, maximum: 1 },
            aspectRatio: {
              oneOf: [{ type: 'null' }, { type: 'number', minimum: 1 / 32768, maximum: 32768 }],
            },
          }),

          whiteBalance: {
            oneOf: [
              schema({ mode: { const: 'as-shot' } }),
              schema({
                mode: { const: 'custom' },
                kelvin: { type: 'integer', minimum: 2000, maximum: 25000, multipleOf: 50 },
                tint: { type: 'integer', minimum: -100, maximum: 100 },
              }),
            ],
          },
          lens: schema(
            {
              distortion: { type: 'boolean' },
              vignetting: { type: 'boolean' },
              chromaticAberration: { type: 'boolean' },
            },
            [],
          ),
        },
        [],
      ),
    }),
  },
  ...['undo', 'redo'].map((direction) => ({
    name: `irodori_${direction}_edit`,
    description: `${direction === 'undo' ? 'Undo' : 'Redo'} one shared edit.`,
    inputSchema: schema({ photoId, expectedRevision }),
  })),
]
const presetId = { type: 'string', format: 'uuid' }
const expectedPresetRevision = { type: 'integer', minimum: 1 }
const presetAppearance = {
  ...schema(
    {
      icon: {
        type: 'string',
        enum: presetIcons.map((icon) => icon.id),
        description: presetIcons.map((icon) => `${icon.id}: ${icon.label}`).join('; '),
      },
      color: {
        type: 'string',
        enum: presetColors.map((color) => color.id),
        description: presetColors.map((color) => `${color.id}: ${color.label}`).join('; '),
      },
    },
    [],
  ),
  minProperties: 1,
  description:
    'Optional visual marker only. New presets default to general/neutral; omitted fields on updates retain their current values. Choose a suitable scenario and named color for a new look, such as sunset/amber for Golden Hour. No photo processing is implied.',
}
const presetGroups = {
  type: 'array',
  minItems: 1,
  maxItems: 11,
  uniqueItems: true,
  items: {
    enum: [
      'light',
      'curves',
      'color',
      'mixer',
      'grading',
      'noise',
      'sharpening',
      'upscaling',
      'crop',
      'white-balance',
      'lens',
    ],
  },
}
// Keep source an explicit object: object unions without a top-level type become
// `unknown | unknown` in the Console's generated tool declarations.
const completeGroup = (value) => {
  if (value.type === 'object')
    return {
      ...value,
      required: Object.keys(value.properties),
      properties: Object.fromEntries(
        Object.entries(value.properties).map(([key, field]) => [key, completeGroup(field)]),
      ),
    }
  return value.const !== undefined
    ? { ...value, type: typeof value.const === 'number' ? 'integer' : typeof value.const }
    : value
}
const presetFields = Object.fromEntries(
  Object.entries(
    tools.find((tool) => tool.name === 'irodori_update_edits').inputSchema.properties.patch
      .properties,
  ).map(([key, field]) => [
    key,
    key === 'lens' ? { ...field, minProperties: 1 } : completeGroup(field),
  ]),
)
presetFields.whiteBalance = {
  ...schema(
    {
      mode: { type: 'string', enum: ['as-shot', 'custom'] },
      kelvin: { type: 'integer', minimum: 2000, maximum: 25000, multipleOf: 50 },
      tint: { type: 'integer', minimum: -100, maximum: 100 },
    },
    ['mode'],
  ),
  allOf: [
    {
      if: { properties: { mode: { const: 'custom' } } },
      then: { required: ['kelvin', 'tint'] },
      else: { properties: { kelvin: false, tint: false } },
    },
  ],
}
presetFields.crop.properties.aspectRatio = {
  type: ['number', 'null'],
  minimum: 1 / 32768,
  maximum: 32768,
}
const presetSource = {
  ...schema(
    {
      mode: { type: 'string', enum: ['photo', 'explicit'] },
      photoId,
      groups: presetGroups,
      settingsVersion: { type: 'integer', enum: [12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22] },
      values: {
        ...schema(presetFields, []),
        description:
          'Complete included groups only. Every nested control and version is required. Values for excluded groups are rejected.',
      },
      referencePhotoId: photoId,
    },
    ['mode', 'groups'],
  ),
  description:
    'Photo capture: {mode:"photo",photoId,groups}. Explicit look: {mode:"explicit",settingsVersion:22,groups,values}; referencePhotoId is required for white-balance/lens. No photo is changed. All included groups must be complete.',
  allOf: [
    {
      if: { properties: { mode: { const: 'photo' } } },
      then: {
        required: ['photoId'],
        properties: { settingsVersion: false, values: false, referencePhotoId: false },
      },
      else: {
        required: ['settingsVersion', 'values'],
        properties: { photoId: false },
        allOf: [
          ...Object.entries(presetGroupKeys).map(([group, keys]) => ({
            if: { properties: { groups: { contains: { const: group } } } },
            then: { properties: { values: { required: keys } } },
            else: {
              properties: {
                values: { properties: Object.fromEntries(keys.map((key) => [key, false])) },
              },
            },
          })),
          {
            if: { properties: { groups: { contains: { enum: ['white-balance', 'lens'] } } } },
            then: { required: ['referencePhotoId'] },
          },
        ],
      },
    },
  ],
}
tools.push(
  {
    name: 'irodori_list_presets',
    description:
      'List local presets, including their scenario icon and named color, alphabetically by name in bounded searchable chunks (60 rows). Use the store revision to detect ordering changes. This never changes photos or grants deletion permission.',
    inputSchema: schema(
      {
        presetQuery: schema(
          {
            search: { type: 'string', maxLength: 500 },
            offset: { type: 'integer', minimum: 0 },
            expectedStoreRevision: { type: 'integer', minimum: 0 },
          },
          [],
        ),
      },
      [],
    ),
  },
  {
    name: 'irodori_get_preset',
    description:
      'Inspect a complete stored preset definition, appearance, included groups, compatibility and its independent preset revision. Inspection never changes a photo.',
    inputSchema: schema({ presetId }),
  },
  {
    name: 'irodori_create_preset',
    description:
      'Save a unique trimmed name from confirmed photo edits or a complete explicit look. Use source.mode="photo" with photoId/groups, or source.mode="explicit" with settingsVersion:22, groups and values. For example, groups:["color"] needs values:{saturation:5,vibrance:22}. Choose appearance:{icon,color} to match the requested intent when creating a look, such as sunset/amber for Golden Hour. No photo or clipboard changes. Camera-dependent explicit groups require a verified referencePhotoId. Store no calibration tables or paths.',
    inputSchema: schema({
      presetRequest: schema(
        {
          name: { type: 'string', minLength: 1, maxLength: 100 },
          source: presetSource,
          appearance: presetAppearance,
        },
        ['name', 'source'],
      ),
    }),
  },
  {
    name: 'irodori_update_preset',
    description:
      'Edit a preset name, appearance or definition at expectedPresetRevision. Appearance accepts a partial {icon,color}; omitted fields retain their current values. Preserve the marker unless the user asks to change it. Replacement source uses mode="photo" with photoId/groups or mode="explicit" with settingsVersion:22, groups and complete values. Preset revisions are independent of photo-edit revisions. No photo/history changes; accepted jobs keep the old frozen definition.',
    inputSchema: schema({
      presetRequest: schema(
        {
          presetId,
          expectedPresetRevision,
          name: { type: 'string', minLength: 1, maxLength: 100 },
          source: presetSource,
          appearance: presetAppearance,
        },
        ['presetId', 'expectedPresetRevision'],
      ),
    }),
  },
  {
    name: 'irodori_delete_preset',
    description:
      'Delete exactly this preset ID at expectedPresetRevision. An explicit user instruction to delete the identified preset authorizes deletion without another prompt. Otherwise identify its name and ID, ask in Console and wait for agreement. Listing, creating or applying presets grants no deletion permission. The server enforces identity/revision, not inferred conversational consent. Applied history and accepted jobs survive deletion.',
    inputSchema: schema({ presetId, expectedPresetRevision }),
  },
  {
    name: 'irodori_prepare_preset_application',
    description:
      'Freeze the preset definition and complete destination photo IDs/revisions, including hidden/unloaded selections. Report incompatibilities without dropping targets. No photo changes.',
    inputSchema: schema({
      presetApplication: schema({
        presetId,
        expectedPresetRevision,
        photoIds: {
          type: 'array',
          minItems: 1,
          maxItems: 100000,
          uniqueItems: true,
          items: photoId,
        },
      }),
    }),
  },
  {
    name: 'irodori_start_preset_application',
    description:
      'Apply a frozen preset preparation through the shared cancellable edit-application service. Each changed photo receives one Undo step; unchanged photos receive none. Conflicts, incompatible and unfinished targets retain results across restart.',
    inputSchema: schema({ preparationId: { type: 'string' } }),
  },
  {
    name: 'irodori_dispose_preset_preparation',
    description: 'Discard an unused preset preparation without changing photos or presets.',
    inputSchema: schema({ preparationId: { type: 'string' } }),
  },
)
const checkpointId = { type: 'string', format: 'uuid' }
const expectedCheckpointRevision = { type: 'integer', minimum: 1 }
const comparisonId = { type: 'string', format: 'uuid' }
const comparisonSource = {
  ...schema(
    {
      kind: { type: 'string', enum: ['checkpoint', 'current'] },
      checkpointId,
      expectedCheckpointRevision,
      expectedRevision,
    },
    ['kind'],
  ),
  allOf: [
    {
      if: { properties: { kind: { const: 'checkpoint' } } },
      then: {
        required: ['checkpointId', 'expectedCheckpointRevision'],
        properties: { expectedRevision: false },
      },
      else: {
        required: ['expectedRevision'],
        properties: { checkpointId: false, expectedCheckpointRevision: false },
      },
    },
  ],
}
const comparisonInspection = schema(
  Object.fromEntries(Object.entries(inspection.properties).filter(([key]) => key !== 'comparison')),
  [],
)
tools.push(
  {
    name: 'irodori_list_edit_checkpoints',
    description:
      'List this photo’s complete named edit checkpoints newest first in bounded searchable chunks of 60. Saved checkpoints survive Undo branching and restart. Listing never applies settings.',
    inputSchema: schema(
      {
        photoId,
        checkpointQuery: schema(
          {
            search: { type: 'string', maxLength: 500 },
            offset: { type: 'integer', minimum: 0 },
            expectedStoreRevision: { type: 'integer', minimum: 0 },
            anchorId: checkpointId,
          },
          [],
        ),
      },
      ['photoId'],
    ),
  },
  {
    name: 'irodori_get_edit_checkpoint',
    description:
      'Read one saved checkpoint and its complete settings, captured photo revision and independent checkpoint metadata revision. Never changes photo history.',
    inputSchema: schema({ photoId, checkpointId }),
  },
  {
    name: 'irodori_create_edit_checkpoint',
    description:
      'Save all confirmed edits of this photo, including masks, under a unique name at expectedRevision. Contents remain immutable; later edits and Undo branches cannot replace this version. Creates no photo history step.',
    inputSchema: schema({
      photoId,
      name: { type: 'string', minLength: 1, maxLength: 100 },
      expectedRevision,
    }),
  },
  {
    name: 'irodori_rename_edit_checkpoint',
    description:
      'Rename exactly this checkpoint at expectedCheckpointRevision. Changes metadata only; does not replace saved settings or change photo history.',
    inputSchema: schema({
      photoId,
      checkpointId,
      expectedCheckpointRevision,
      name: { type: 'string', minLength: 1, maxLength: 100 },
    }),
  },
  {
    name: 'irodori_delete_edit_checkpoint',
    description:
      'Delete this identified checkpoint at expectedCheckpointRevision. An explicit user deletion instruction authorizes deletion; otherwise name it and ask in Console, then wait for agreement. Listing, saving and restoring grant no deletion permission. Current edits and Undo history remain intact.',
    inputSchema: schema({ photoId, checkpointId, expectedCheckpointRevision }),
  },
  {
    name: 'irodori_restore_edit_checkpoint',
    description:
      'Explicitly restore all settings of this checkpoint at expectedCheckpointRevision and current photo expectedRevision. Adds one ordinary Undo step; identical settings add none. Undo returns the preceding complete edit. Saved checkpoints remain unchanged.',
    inputSchema: schema({ photoId, checkpointId, expectedCheckpointRevision, expectedRevision }),
  },
  {
    name: 'irodori_prepare_edit_comparison',
    description:
      'Freeze explicit baseline and target sources from named checkpoints or Current edits of the same photo. Returns a comparison ID, labelled exact snapshot identities and common native grid context. Incompatible geometry and stale sources fail explicitly. Never changes settings/history. Handles belong to this request; dispose when finished.',
    inputSchema: schema({ photoId, baseline: comparisonSource, target: comparisonSource }),
  },
  {
    name: 'irodori_get_edit_comparison_preview',
    description:
      'Inspect the two frozen versions as labelled A/B images using one shared native region, resolution, encoding and rendition. Use the prepared comparison grid, resolutionPercent:100 and a bounded region for exact detail inspection. JPEG remains lossy; PNG is lossless SDR. Limits are 8 MiB/image and 16 MiB/pair without silent reduction. HDR client delivery remains unavailable; SDR results are labelled explicitly.',
    inputSchema: schema({ photoId, comparisonId, inspection: comparisonInspection }, [
      'photoId',
      'comparisonId',
    ]),
  },
  {
    name: 'irodori_dispose_edit_comparison',
    description:
      'Cancel and release this request’s frozen comparison and prepared assets without changing edits or checkpoints.',
    inputSchema: schema({ photoId, comparisonId }),
  },
)
const depthTarget = {
  photoId,
  expectedRevision,
  draftId: retouchId,
  gridIdentity: { type: 'string', pattern: '^[0-9a-f]{64}$' },
  generation: { type: 'integer', minimum: 0 },
}
const depthNumber = { type: 'number', minimum: 0, maximum: 100 }
const depthPoint = schema({ x: { type: 'number', minimum: 0 }, y: { type: 'number', minimum: 0 } })
const depthView = { enum: ['photo', 'map', 'overlay'] }
const depthBrush = schema(
  {
    id: retouchId,
    mode: { enum: ['add', 'subtract', 'sampled', 'restore'] },
    size: { type: 'number', minimum: 0.5, maximum: 2048 },
    feather: depthNumber,
    strength: depthNumber,
    sampled: depthNumber,
    points: { type: 'array', minItems: 1, maxItems: 4096, items: depthPoint },
  },
  ['id', 'mode', 'size', 'feather', 'strength', 'points'],
)
tools.push(
  {
    name: 'irodori_open_depth_blur',
    description:
      'Generate or reopen a Depth Blur pass for the frozen active Editor photo. Returns draftId, generation, gridIdentity, native cropped photo dimensions and Far–Near controls.',
    inputSchema: schema({ photoId, expectedRevision }),
  },
  {
    name: 'irodori_draw_depth_stroke',
    description:
      'Draw one dab or ordered freehand path in native photo pixel-edge coordinates. Size is a canonical photo pixel diameter. Add/Subtract move depth by strength on the 0–100 Far–Near scale. Use the same stroke UUID and payload to retry exactly once. Paint sampled depth requires sampled.',
    inputSchema: schema({ ...depthTarget, stroke: depthBrush }),
  },
  {
    name: 'irodori_edit_depth_blur',
    description:
      'Sample or click to focus on the corrected map, set the protected interval and independent foreground/background blur, show a view in the editor, undo/redo strokes, or apply/cancel your pass.',
    inputSchema: schema({
      ...depthTarget,
      action: {
        oneOf: [
          schema({ kind: { enum: ['undo', 'redo', 'apply', 'cancel'] } }),
          schema({ kind: { enum: ['sample', 'focus'] }, point: depthPoint }),
          schema({ kind: { const: 'show' }, view: depthView }),
          schema({
            kind: { const: 'controls' },
            controls: schema({
              far: depthNumber,
              near: depthNumber,
              foreground: depthNumber,
              background: depthNumber,
              style: { enum: ['soft', 'round', 'six-blade', 'motion'] },
              angle: { type: 'number', minimum: -180, maximum: 180 },
            }),
          }),
        ],
      },
    }),
  },
  {
    name: 'irodori_inspect_depth_blur',
    description:
      'Inspect an SDR PNG of the draft Photo, corrected Viridis Map or 50% pre-blur Overlay. Bounds address the returned native photo grid. Set maxEdge to the longest crop side for 100% inspection (up to 2048).',
    inputSchema: schema(
      {
        ...depthTarget,
        view: depthView,
        bounds: schema({
          x: { type: 'integer', minimum: 0 },
          y: { type: 'integer', minimum: 0 },
          width: { type: 'integer', minimum: 1 },
          height: { type: 'integer', minimum: 1 },
        }),
        maxEdge: { type: 'integer', minimum: 1, maximum: 2048 },
      },
      [...Object.keys(depthTarget), 'view'],
    ),
  },
)
const managed = process.env.IRODORI_AGENT_CONNECTION !== undefined
if (managed) {
  tools.push(
    {
      name: 'irodori_list_folder_photos',
      description:
        'Read the folder frozen at submission: name, total, zero-based navigation cursor and up to 60 filenames, IDs and edit revisions in Editor order including stack members. Use nextOffset to continue. Only work on the requested photos. All Photos grants no folder access.',
      inputSchema: schema({ offset: { type: 'integer', minimum: 0 } }, []),
    },
    {
      name: 'irodori_navigate_folder',
      description:
        'Show a photo in the Editor when the user asks to move. Signed steps from the last successful move or original active photo: 1 next, -1 previous, 5 forward five. With no starting photo, 1 opens the first and -1 the last. No wrapping. Returns index, filename, photoId and revision. Does not change the frozen active ID or selection. No need to navigate before editing.',
      inputSchema: schema({ steps: { type: 'integer', not: { const: 0 } } }),
    },
  )
  const allowed = new Set(agentTools)
  tools = tools
    .filter((tool) => allowed.has(tool.name))
    .map((tool) => ({
      ...tool,
      inputSchema: {
        ...tool.inputSchema,
        properties: {
          ...tool.inputSchema.properties,
          requestId: { type: 'string', format: 'uuid' },
        },
        required: [...tool.inputSchema.required, 'requestId'],
      },
    }))
} else {
  const restricted = new Set([...agentRetouchTools, ...agentDepthTools])
  tools = tools.filter((tool) => !restricted.has(tool.name))
}
const toolTimeouts = new Map([
  ['irodori_open_depth_blur', 240000],
  ['irodori_inspect_depth_blur', 180000],
  ['irodori_request_merge_preview', 1800000],
  ['irodori_prepare_retouch', 170000],
  ['irodori_generate_retouch', 170000],
  ['irodori_inspect_retouch', 170000],
  ['irodori_apply_retouch', 170000],
])
const retouchPairLabels = new Map([
  ['irodori_prepare_retouch', ['context', 'guide']],
  ['irodori_inspect_retouch', ['current', 'candidate']],
])
const server = new Server(
  { name: 'irodori-editor', version: '1.0.0' },
  { capabilities: { tools: {} } },
)
server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools }))
server.setRequestHandler(CallToolRequestSchema, async (request) => {
  try {
    const toolName = request.params.name
    if (!tools.some((tool) => tool.name === toolName)) throw new Error('Unknown editor tool.')
    const connection = JSON.parse(
      managed
        ? process.env.IRODORI_AGENT_CONNECTION
        : await readFile(join(profile, 'editor', 'connection.json'), 'utf8'),
    )
    if (
      connection.version !== 1 ||
      !Number.isInteger(connection.port) ||
      connection.port < 1 ||
      connection.port > 65535 ||
      !/^[a-f0-9]{64}$/.test(connection.token)
    )
      throw new Error('Invalid editor connection file.')
    const response = await fetch(`http://127.0.0.1:${connection.port}/editor`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${connection.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...request.params.arguments, operation: toolName }),
      signal: AbortSignal.timeout(toolTimeouts.get(toolName) ?? 120000),
      redirect: 'error',
    })
    const result = await response.json()
    if (result.failure)
      return {
        isError: true,
        content: [{ type: 'text', text: result.failure.message }],
        structuredContent: result.failure,
      }
    if (!response.ok || result.error) throw new Error(result.error ?? 'Editor request failed.')
    if (toolName === 'irodori_inspect_depth_blur') {
      const { data, ...image } = result.result.image
      if (typeof data !== 'string' || data.length > Math.ceil((8 * 1024 ** 2) / 3) * 4)
        throw new Error('Invalid depth preview payload.')
      const metadata = { draft: result.result.draft, image }
      return {
        structuredContent: metadata,
        content: [
          { type: 'text', text: JSON.stringify(metadata) },
          { type: 'image', mimeType: 'image/png', data },
        ],
      }
    }
    if (toolName === 'irodori_create_object_selection') {
      const { data, ...metadata } = result.result
      if (
        typeof data !== 'string' ||
        data.length > Math.ceil((8 * 1024 * 1024) / 3) * 4 ||
        Buffer.from(data, 'base64').byteLength > 8 * 1024 * 1024 ||
        metadata.mimeType !== 'image/png'
      )
        throw new Error('Invalid object-selection coverage image.')
      return {
        content: [
          { type: 'text', text: JSON.stringify(metadata) },
          { type: 'image', mimeType: 'image/png', data },
        ],
        structuredContent: metadata,
      }
    }
    const retouchLabels = retouchPairLabels.get(toolName)
    if (
      retouchLabels ||
      [
        'irodori_get_photo_preview',
        'irodori_get_output_proof',
        'irodori_get_mask_preview',
        'irodori_get_edit_comparison_preview',
        'irodori_get_photo_diagnostics',
      ].includes(toolName)
    ) {
      const diagnostic = toolName === 'irodori_get_photo_diagnostics'
      const key = diagnostic ? 'images' : 'members'
      if (diagnostic && !Array.isArray(result.result[key]))
        throw new Error('Invalid diagnostic overlays.')
      if (Array.isArray(result.result[key])) {
        const { [key]: members, ...metadata } = result.result
        if (members.length < (diagnostic ? 0 : 1) || members.length > 2)
          throw new Error('Invalid inspection members.')
        if (
          diagnostic &&
          (new Set(members.map((member) => member.label)).size !== members.length ||
            members.some(
              (member) =>
                !['clipping', 'above-white'].includes(member.label) ||
                member.mimeType !== 'image/png',
            ))
        )
          throw new Error('Invalid diagnostic overlay labels or formats.')
        if (
          retouchLabels &&
          (members.length !== retouchLabels.length ||
            members.some(({ label }, index) => label !== retouchLabels[index]))
        )
          throw new Error('A complete labelled Retouch image pair is required.')
        if (
          toolName === 'irodori_get_edit_comparison_preview' &&
          (members.length !== 2 || members[0].label !== 'a' || members[1].label !== 'b')
        )
          throw new Error('A complete labelled edit comparison is required.')
        let total = 0
        const content = []
        const labelled = []
        for (const member of members) {
          const { data, ...details } = member
          if (
            typeof data !== 'string' ||
            data.length > Math.ceil((8 * 1024 * 1024) / 3) * 4 ||
            !['image/jpeg', 'image/png'].includes(member.mimeType)
          )
            throw new Error('Invalid inspection image payload.')
          if (
            toolName === 'irodori_get_mask_preview' &&
            (member.mimeType !== 'image/png' || !['coverage', 'overlay'].includes(member.label))
          )
            throw new Error('Invalid mask inspection image.')
          if (toolName === 'irodori_prepare_retouch' && member.mimeType !== 'image/png')
            throw new Error('Invalid Retouch preparation image.')
          const bytes = Buffer.from(data, 'base64').byteLength
          if (bytes > 8 * 1024 * 1024 || bytes !== member.byteLength)
            throw new Error('Invalid inspection image length.')
          total += bytes
          labelled.push(details)
          content.push(
            { type: 'text', text: JSON.stringify({ ...metadata, ...details }) },
            { type: 'image', mimeType: member.mimeType, data },
          )
        }
        if (total > 16 * 1024 * 1024) throw new Error('Inspection pair exceeds 16 MiB.')
        const structuredContent = { ...metadata, [key]: labelled }
        return {
          content: content.length
            ? content
            : [{ type: 'text', text: JSON.stringify(structuredContent) }],
          structuredContent,
        }
      }
      if (retouchLabels) throw new Error('Retouch inspection members are missing.')
      if (toolName === 'irodori_get_mask_preview')
        throw new Error('Mask inspection members are missing.')
      const { data, ...metadata } = result.result
      if (
        typeof data !== 'string' ||
        data.length > 1398104 ||
        Buffer.from(data, 'base64').byteLength > 1024 * 1024
      )
        throw new Error('Invalid compact photo preview payload.')
      return {
        content: [
          { type: 'text', text: JSON.stringify(metadata) },
          { type: 'image', mimeType: 'image/jpeg', data },
        ],
        structuredContent: metadata,
      }
    }
    return {
      content: [{ type: 'text', text: JSON.stringify(result.result) }],
      structuredContent: result.result,
    }
  } catch (error) {
    return { isError: true, content: [{ type: 'text', text: String(error) }] }
  }
})
await server.connect(new StdioServerTransport())
