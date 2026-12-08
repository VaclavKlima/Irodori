import type { DisplayTarget } from './hdr'

/** Shared preview preference and isolated diagnostic helpers; physical output is unverified. */
export type PreviewPreference = 'auto' | 'hdr' | 'sdr'
export interface DiagnosticTarget {
  generation: number
  requested: PreviewPreference
  mode: 'hdr' | 'sdr'
  headroom: number | null
  reason: string
  verified: false
}

export function linearHeadroom(stops: unknown): number | null {
  if (typeof stops !== 'number' || !Number.isFinite(stops) || stops < 0) return null
  const ratio = 2 ** stops
  return Number.isFinite(ratio) ? ratio : null
}

/** Both preview preferences are bounded by the same launch mode and physical output. */
export function hdrDisplaySupport({
  capabilities: caps,
  compositorMode,
  sdrCompatibility,
}: Pick<DisplayTarget, 'capabilities' | 'compositorMode' | 'sdrCompatibility'>) {
  const headroom = linearHeadroom(caps?.headroomStops)
  if (sdrCompatibility)
    return {
      headroom,
      unavailable: 'SDR compatibility mode is active. Quit and launch normally for HDR preview.',
    }
  let unavailable: string | null = null
  if (!caps?.hardware) unavailable = 'A hardware WebGPU adapter is unavailable.'
  else if (!caps.extended) unavailable = 'Extended canvas is unsupported.'
  // An SDR output can report a positive ratio (for example 80/77). Preserve it for diagnostics.
  else if (compositorMode === 'sdr')
    unavailable = 'GNOME is sending an SDR signal to the current monitor.'
  else if (compositorMode === 'unknown')
    unavailable = 'The GNOME output mode for the current monitor could not be confirmed.'
  else if (headroom === null) unavailable = 'Display headroom is unavailable.'
  else if (headroom <= 1) unavailable = 'The current monitor reports no HDR headroom.'
  return { headroom, unavailable: unavailable === null ? null : caps?.reason || unavailable }
}

export function diagnosticTarget(
  requested: PreviewPreference,
  stops: unknown,
  unavailable: string | null,
  generation: number,
): DiagnosticTarget {
  const headroom = linearHeadroom(stops)
  const reason =
    unavailable ||
    (requested === 'sdr'
      ? 'SDR comparison selected.'
      : headroom === null
        ? 'Display headroom is unavailable.'
        : headroom <= 1
          ? 'The display reports no HDR headroom.'
          : '')
  return {
    generation,
    requested,
    mode: reason ? 'sdr' : 'hdr',
    headroom,
    reason: reason || 'Extended canvas candidate; physical output is unverified.',
    verified: false,
  }
}

/** Extended sRGB/Display-P3 encoding, applied once before the float canvas. */
export function encodeDiagnosticChannel(linear: number): number {
  if (!Number.isFinite(linear)) throw new Error('Non-finite diagnostic channel.')
  const magnitude = Math.abs(linear)
  return (
    Math.sign(linear) *
    (magnitude <= 0.0031308 ? 12.92 * magnitude : 1.055 * magnitude ** (1 / 2.4) - 0.055)
  )
}

export const diagnosticLevels = [0, 0.18, 1, 2, 4, 16] as const
export const diagnosticColors = [
  { name: 'Neutral', rgb: [1, 1, 1] },
  { name: 'Red', rgb: [1, 0.1, 0.1] },
  { name: 'Green', rgb: [0.1, 1, 0.1] },
  { name: 'Blue', rgb: [0.1, 0.1, 1] },
] as const
