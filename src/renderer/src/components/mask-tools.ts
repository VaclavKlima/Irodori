import { ArrowDownToLine, Brush, Circle, Palette, Sun, ScanSearch } from 'lucide-react'
import { maskCapabilities } from '../../../shared/masks'
import { skyModelNotice } from '../../../shared/sky-model-license'
import type { CommandMenuAction } from './ui/CommandMenu'
import type { ObjectSelectionController } from '../hooks/useObjectSelection'

type CreationContext = {
  available: boolean
  objectSelection?: Pick<ObjectSelectionController, 'available' | 'active' | 'start'>
  maskCount: number
  busy: boolean
}
type InvocationContext = CreationContext & {
  createBrush: () => void
  createGradient: (kind: 'linear' | 'radial') => void
  createRange: (kind: 'color' | 'luminance') => void
}

// Only implemented tools enter the chooser; future tools share this invocation path.
const tools = [
  {
    id: 'sky',
    label: 'Select Sky',
    icon: Sun,
    start: (context: InvocationContext) => void context.objectSelection?.start(undefined, 'sky'),
  },
  {
    id: 'background',
    label: 'Select Background',
    icon: ScanSearch,
    start: (context: InvocationContext) =>
      void context.objectSelection?.start(undefined, 'background'),
  },
  {
    id: 'object',
    label: 'Select object…',
    icon: ScanSearch,
    start: (context: InvocationContext) => void context.objectSelection?.start(),
  },
  {
    id: 'brush',
    label: 'Brush',
    icon: Brush,
    start: (context: InvocationContext) => context.createBrush(),
  },
  {
    id: 'linear',
    label: 'Linear gradient',
    icon: ArrowDownToLine,
    start: (context: InvocationContext) => context.createGradient('linear'),
  },
  {
    id: 'color-range',
    label: 'Color range…',
    icon: Palette,
    start: (context: InvocationContext) => context.createRange('color'),
  },
  {
    id: 'luminance-range',
    label: 'Luminance range…',
    icon: Sun,
    start: (context: InvocationContext) => context.createRange('luminance'),
  },
  {
    id: 'radial',
    label: 'Radial gradient',
    icon: Circle,
    start: (context: InvocationContext) => context.createGradient('radial'),
  },
] as const
export type MaskToolId = (typeof tools)[number]['id']

export function maskCreationActions(context: CreationContext): CommandMenuAction<MaskToolId>[] {
  const reason = context.objectSelection?.active
    ? 'Finish or cancel the object selection first.'
    : context.maskCount >= maskCapabilities.maxMasks
      ? `A photograph can have up to ${maskCapabilities.maxMasks} masks.`
      : context.busy
        ? 'Wait for the current edit to finish.'
        : undefined
  return tools.flatMap((tool) => {
    const selection = tool.id === 'object' || tool.id === 'sky' || tool.id === 'background'
    if (selection && !context.objectSelection) return []
    const available = selection ? context.objectSelection?.available : context.available
    const { id, label, icon } = tool
    return [
      {
        id,
        label,
        icon,
        description: id === 'sky' ? skyModelNotice : undefined,
        disabledReason:
          reason ?? (available ? undefined : 'Wait for a supported photograph to be ready.'),
      },
    ]
  })
}

export function startMaskCreation(id: MaskToolId, context: InvocationContext) {
  const action = maskCreationActions(context).find((action) => action.id === id)
  if (action && !action.disabledReason) tools.find((tool) => tool.id === id)?.start(context)
}
