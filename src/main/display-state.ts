import { readFile, writeFile, rename } from 'node:fs/promises'
import { join } from 'node:path'
import {
  HDR_OUTPUT_VERSION,
  SDR_TARGET,
  type CompositorOutputMode,
  type DisplayCapabilities,
  type DisplayTarget,
} from '../shared/hdr'
import { linearHeadroom, type PreviewPreference } from '../shared/hdr-display'

function hdrUnavailable(
  caps: DisplayCapabilities,
  headroom: number | null,
  compositor: CompositorOutputMode | undefined,
): string | null {
  if (!caps.hardware) return 'A hardware WebGPU adapter is unavailable.'
  if (!caps.extended) return 'Extended canvas is unsupported.'
  if (compositor === 'sdr') return 'GNOME is sending an SDR signal to the current monitor.'
  if (compositor === 'unknown')
    return 'The GNOME output mode for the current monitor could not be confirmed.'
  if (headroom === null) return 'Display headroom is unavailable.'
  return headroom > 1 ? null : 'The current monitor reports no HDR headroom.'
}

export class DisplayState {
  private presentation?: import('../shared/preview-diagnostics').PreviewPresentation
  reportPresentation(value: import('../shared/preview-diagnostics').PreviewPresentation) {
    if (value.targetGeneration !== this.state.generation) return
    this.presentation = value
    this.changed(this.get())
  }
  private preference: PreviewPreference = 'auto'
  private capabilities: DisplayCapabilities = {
    headroomStops: null,
    hardware: false,
    extended: false,
    p3: false,
    reason: 'Checking display capabilities.',
  }
  private state: DisplayTarget = {
    ...SDR_TARGET,
    requested: 'auto',
    reason: this.capabilities.reason,
  }
  private tail: Promise<unknown> = Promise.resolve()
  constructor(
    private profile: string,
    private changed: (state: DisplayTarget) => void,
    private refresh?: () => void,
    private compositorMode?: (monitor: DisplayCapabilities['monitor']) => CompositorOutputMode,
  ) {}
  async open() {
    try {
      const value = JSON.parse(
        await readFile(join(this.profile, 'preview-preference.json'), 'utf8'),
      )
      if (['auto', 'hdr', 'sdr'].includes(value.preference)) this.preference = value.preference
    } catch {
      /* Missing or damaged workspace preferences use Auto. */
    }
    this.recompute()
  }
  get() {
    return { ...this.state, capabilities: this.capabilities, presentation: this.presentation }
  }
  retry() {
    this.recompute()
    this.refresh?.()
    return this.get()
  }
  set(preference: PreviewPreference) {
    if (!['auto', 'hdr', 'sdr'].includes(preference))
      return Promise.reject(new Error('Invalid preview preference.'))
    const work = this.tail.then(async () => {
      const path = join(this.profile, 'preview-preference.json')
      await writeFile(`${path}.tmp`, JSON.stringify({ version: 1, preference }))
      await rename(`${path}.tmp`, path)
      this.preference = preference
      this.recompute()
      this.refresh?.()
      return this.get()
    })
    this.tail = work.catch(() => undefined)
    return work
  }
  report(value: DisplayCapabilities) {
    if (
      !value ||
      ['hardware', 'extended', 'p3'].some(
        (key) => typeof value[key as keyof DisplayCapabilities] !== 'boolean',
      ) ||
      !(
        value.headroomStops === null ||
        (typeof value.headroomStops === 'number' && Number.isFinite(value.headroomStops))
      ) ||
      typeof value.reason !== 'string' ||
      value.reason.length > 512
    )
      throw new Error('Invalid display capabilities.')
    if (JSON.stringify(value) === JSON.stringify(this.capabilities)) return this.get()
    this.capabilities = { ...value }
    this.recompute()
    return this.get()
  }
  invalidate(reason: string) {
    this.capabilities = { ...this.capabilities, extended: false, reason }
    this.recompute()
  }
  compositorChanged() {
    if (this.compositorMode?.(this.capabilities.monitor) !== this.state.compositorMode)
      this.recompute()
  }
  private recompute() {
    const caps = this.capabilities,
      headroom = linearHeadroom(caps.headroomStops),
      compositorMode = this.compositorMode?.(caps.monitor)
    // Chromium can report log2(80/77) stops for a gamma-2.2 SDR output. Keep that
    // reported headroom, but don't treat it as an HDR signal or invent a cutoff.
    const unavailable = hdrUnavailable(caps, headroom, compositorMode)
    const hdr = this.preference !== 'sdr' && unavailable === null
    this.state = {
      generation: this.state.generation + 1,
      requested: this.preference,
      mode: hdr ? 'hdr' : 'sdr',
      ...(compositorMode !== undefined && { compositorMode }),
      colorSpace: caps.p3 && caps.hardware ? 'display-p3' : 'srgb',
      peak: hdr ? Math.min(100, headroom!) : 1,
      headroom,
      reason:
        this.preference === 'sdr'
          ? 'SDR comparison selected.'
          : unavailable === null
            ? 'Experimental HDR; physical luminance is unverified.'
            : caps.reason || unavailable,
      physicalOutputVerified: false,
      outputVersion: HDR_OUTPUT_VERSION,
    }
    this.changed(this.get())
  }
}
