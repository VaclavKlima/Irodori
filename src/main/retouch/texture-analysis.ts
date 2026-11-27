import type { TextureRefinementResult, RetouchBounds } from '../../shared/retouch'
import {
  textureExtent,
  textureRect,
  validateTextureSuggestion,
  type TextureRect,
  type TextureSuggestion,
} from '../../shared/retouch-texture'

type View = 'original' | 'mask' | 'fill' | 'refined'
type Content = { type: 'inputText'; text: string } | { type: 'inputImage'; imageUrl: string }
const words = (text: string): Content => ({ type: 'inputText', text })
const picture = (png: Uint8Array): Content => ({
  type: 'inputImage',
  imageUrl: 'data:image/png;base64,' + Buffer.from(png).toString('base64'),
})
const tuple = (n: number) => ({
  type: 'array',
  minItems: n,
  maxItems: n,
  items: { type: 'integer', minimum: 0 },
})
const tool = (name: string, description: string, properties: Record<string, unknown>) => ({
  type: 'function',
  name,
  description,
  deferLoading: false,
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    properties,
    required: Object.keys(properties),
  },
})
export const textureNamespace = 'irodori_texture'
export const textureTools = [
  tool(
    'texture_context',
    'See the whole frozen original, coverage overlay and current fill. Coordinates refer to the native oriented photo.',
    {},
  ),
  tool(
    'texture_inspect',
    'Inspect any native rectangle [left, top, width, height] up to 900 × 900 pixels. Inspect original and fill near the defect, and inspect potential clean donor texture.',
    { view: { enum: ['original', 'mask', 'fill', 'refined'] }, box: tuple(4) },
  ),
  tool(
    'texture_preview',
    'Sample the original onto the existing fill. Supply one target polygon of [x,y] vertices, a clean donor [left,top,width,height] and surface rise per horizontal pixel. You may correct one inspected preview.',
    {
      target: { type: 'array', minItems: 3, maxItems: 16, items: tuple(2) },
      donor: tuple(4),
      slope: { type: 'number', minimum: -1, maximum: 1 },
    },
  ),
  tool(
    'texture_finish',
    'Choose the reviewed texture preview or keep the current fill. Give the photographer a short reason.',
    {
      choice: { enum: ['refined', 'fill'] },
      reason: { type: 'string', minLength: 1, maxLength: 600 },
    },
  ),
]
export const textureInstruction =
  'You are reviewing one frozen photograph in the Irodori Editor. Call irodori_texture.texture_context first. Red marks removal and green marks Protect. Use texture_inspect on the original and current fill at native size, and on clean donor areas anywhere in the photo. Select matching ripple scale, direction, grain and tone; preserve railings and other structure. If a suitable donor exists, call texture_preview, then inspect the changed area at native size for mirrored texture, seams and subject remnants. You may make one correction after inspection. End with texture_finish to recommend the reviewed texture or give a specific reason to keep the fill. The photographer chooses whether to apply.'

export function createTextureAnalysis(
  width: number,
  height: number,
  bounds: RetouchBounds,
  inspect: (view: View, box?: TextureRect) => Promise<{ png: Uint8Array; changed?: boolean }>,
  render: (suggestion: TextureSuggestion) => Promise<void>,
  prompt = '',
) {
  let opened = false,
    busy = false,
    calls = 0,
    attempts = 0,
    reviewed = false
  let target: TextureRect | undefined
  let verdict: TextureRefinementResult | undefined
  const nativeViews = new Set<View>()
  const intersects = (a: TextureRect, b: TextureRect) =>
    a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3]
  return {
    async call(name: string, args: Record<string, unknown>): Promise<Content[]> {
      if (busy || verdict || ++calls > 40)
        throw new Error('The texture request is busy or has ended.')
      busy = true
      try {
        const definition = textureTools.find((t) => t.name === name)
        if (
          !definition ||
          Object.keys(args).length !== definition.inputSchema.required.length ||
          definition.inputSchema.required.some((key) => !Object.hasOwn(args, key))
        )
          throw new Error('Invalid texture tool arguments.')
        if (name === 'texture_context') {
          const content: Content[] = [
            words(
              JSON.stringify({
                width,
                height,
                repairBounds: bounds,
                requestedRepair: prompt,
                legend: 'Red: removal. Green: Protect.',
              }),
            ),
          ]
          for (const view of ['original', 'mask', 'fill'] as const)
            content.push(words(view), picture((await inspect(view)).png))
          opened = true
          return content
        }
        if (!opened) throw new Error('Open the frozen texture context first.')
        if (name === 'texture_inspect') {
          const { box } = args,
            view = args.view as View
          if (
            !['original', 'mask', 'fill', 'refined'].includes(view) ||
            !textureRect(box, width, height) ||
            Math.max(box[2], box[3]) > 900 ||
            (view === 'refined' && !target)
          )
            throw new Error('Choose a valid native view and rectangle up to 900 × 900.')
          const { png, changed } = await inspect(view, box)
          if (intersects(box, [bounds.x, bounds.y, bounds.size, bounds.size])) nativeViews.add(view)
          if (view === 'refined' && changed && target && intersects(box, target)) reviewed = true
          return [words(view + ' at native pixels ' + JSON.stringify(box)), picture(png)]
        }
        if (name === 'texture_preview') {
          if (
            !nativeViews.has('original') ||
            !nativeViews.has('fill') ||
            attempts === 2 ||
            (attempts === 1 && !reviewed)
          )
            throw new Error(
              'Inspect original and fill at native size. One correction is available after inspecting the first refinement.',
            )
          const suggestion = args as unknown as TextureSuggestion
          validateTextureSuggestion(suggestion, width, height, bounds)
          await render(suggestion)
          const [x, y, w, h] = textureExtent(suggestion.target)
          const left = Math.max(x, bounds.x),
            top = Math.max(y, bounds.y)
          target = [
            left,
            top,
            Math.min(bounds.x + bounds.size, x + w) - left,
            Math.min(bounds.y + bounds.size, y + h) - top,
          ]
          attempts++
          reviewed = false
          return [
            words(
              'Refinement ' +
                attempts +
                ' rendered. Inspect the target at native size before choosing or correcting it.',
            ),
          ]
        }
        if (
          !['fill', 'refined'].includes(String(args.choice)) ||
          typeof args.reason !== 'string' ||
          !args.reason.trim() ||
          args.reason.length > 600 ||
          (args.choice === 'refined' && !reviewed)
        )
          throw new Error('Choose a reviewed refinement or keep the fill and provide a reason.')
        verdict = { available: args.choice === 'refined', message: args.reason.trim() }
        return [words('Review recorded.')]
      } finally {
        busy = false
      }
    },
    result() {
      if (!verdict) throw new Error('Console ended without a texture recommendation.')
      return verdict
    },
  }
}
export type TextureAnalysis = ReturnType<typeof createTextureAnalysis>
