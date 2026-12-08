import type {
  ResourceAdapterIdentity,
  ResourcePolicySnapshot,
} from '../../../shared/resource-policy'

export interface RasterPresentationBudget {
  readonly gpuBytes: number
  readonly policy?: ResourcePolicySnapshot
  /** Defined only for the replaceable Editor WebGL surface; null means unidentified. */
  readonly editorAdapter?: ResourceAdapterIdentity | null
  /** Comparison has already reserved both complete slots in the shared inventory. */
  readonly reservedSlot?: boolean
}

export function rasterGl(canvas: HTMLCanvasElement) {
  return canvas.getContext('webgl2', {
    alpha: true,
    premultipliedAlpha: false,
    antialias: false,
    preserveDrawingBuffer: true,
  })
}

/** ANGLE sometimes exposes an explicit PCI device ID. A GPU name or architecture is not proof. */
export function rasterAdapterIdentity(renderer: string): ResourceAdapterIdentity | null {
  const match =
    /^ANGLE \((AMD|ATI Technologies Inc\.|Intel|NVIDIA), .*?\(0x(?:0000)?([0-9a-f]{4})\)\)*, /i.exec(
      renderer,
    )
  if (!match || /swiftshader|llvmpipe|software/i.test(renderer)) return null
  return {
    vendor: /^ati/i.test(match[1]) ? 'amd' : match[1].toLowerCase(),
    device: `0x${match[2].toLowerCase()}`,
    architecture: '',
    description: renderer.slice(0, 256),
  }
}

export function rasterContextAdapter(canvas: HTMLCanvasElement) {
  const gl = rasterGl(canvas)
  if (!gl) throw new Error('WebGL2 raster presentation is unavailable.')
  const debug = gl.getExtension('WEBGL_debug_renderer_info')
  return debug
    ? rasterAdapterIdentity(String(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)))
    : null
}

/** Freeze at open/retry, on the actual presentation context, before any image texture upload. */
export async function rasterPresentationBudget(
  canvas: HTMLCanvasElement,
  owner: 'editor' | 'proof' | { slotBytes: number; externalBytes: number },
): Promise<RasterPresentationBudget> {
  const adapter = rasterContextAdapter(canvas)
  const policy = await window.irodori.getResourcePolicy(adapter)
  const gpuBytes = policy.vram.effectiveBytes
  if (typeof owner === 'object')
    return {
      policy,
      gpuBytes: Math.min(
        owner.slotBytes,
        Math.max(0, Math.floor((gpuBytes - owner.externalBytes) / 2)),
      ),
      reservedSlot: true,
    }
  return owner === 'editor' ? { policy, gpuBytes, editorAdapter: adapter } : { policy, gpuBytes }
}
