/** Controlled comparisons only. Copy the actual edit drawing buffer in the
 * submitting task, before WebGPU can recycle it. Leave production shaders
 * and attachments untouched and don't instrument ungated latency trials. */
export function observeFitDraftPixels() {
  const proto = GPUCanvasContext.prototype
  const { configure, getCurrentTexture } = proto
  const { submit, onSubmittedWorkDone } = GPUQueue.prototype
  const devices = new WeakMap<GPUCanvasContext, GPUDevice>()
  const pending = new Map<
    GPUQueue,
    { device: GPUDevice; texture: GPUTexture; canvas: GPUCanvasContext['canvas'] }
  >()
  const drawn = new WeakMap<GPUCanvasContext['canvas'], Promise<string>>()
  const pairs = new Map<Promise<string>, number>()
  let tick = 0,
    mismatches = 0
  let latest: Promise<string> | undefined
  let gate: { wait: Promise<void>; open: () => void; queue?: GPUQueue; held?: boolean } | undefined
  let count = 0
  const errors: string[] = []
  const copy = async (device: GPUDevice, texture: GPUTexture) => {
    const { width, height } = texture
    const bytes = width * 8
    const bytesPerRow = Math.ceil(bytes / 256) * 256
    if (texture.format !== 'rgba16float' || bytes * height > 48 * 1024 ** 2)
      throw new Error('Invalid Fit edit drawing buffer')
    const buffer = device.createBuffer({
      size: bytesPerRow * height,
      usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    })
    try {
      const encoder = device.createCommandEncoder()
      encoder.copyTextureToBuffer({ texture }, { buffer, bytesPerRow }, [width, height])
      submit.call(device.queue, [encoder.finish()])
      await buffer.mapAsync(GPUMapMode.READ)
      const data = buffer.getMappedRange()
      const pixels = new Uint8Array(bytes * height)
      for (let y = 0; y < height; y++)
        pixels.set(new Uint8Array(data, y * bytesPerRow, bytes), y * bytes)
      buffer.unmap()
      const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', pixels))
      return Array.from(hash, (n) => n.toString(16).padStart(2, '0')).join('')
    } finally {
      buffer.destroy()
    }
  }
  proto.configure = function (configuration) {
    // The reviewed single-buffer build has no slot marker.
    const retained = document.querySelector('[data-testid="retained-preview"]')
    if (
      this.canvas !== retained?.previousElementSibling &&
      !(this.canvas instanceof HTMLCanvasElement && this.canvas.hasAttribute('data-fit-buffer'))
    )
      return configure.call(this, configuration)
    devices.set(this, configuration.device)
    configure.call(this, {
      ...configuration,
      usage: (configuration.usage ?? GPUTextureUsage.RENDER_ATTACHMENT) | GPUTextureUsage.COPY_SRC,
    })
  }
  proto.getCurrentTexture = function () {
    const texture = getCurrentTexture.call(this)
    const device = devices.get(this)
    if (device) pending.set(device.queue, { device, texture, canvas: this.canvas })
    return texture
  }
  GPUQueue.prototype.submit = function (commands) {
    submit.call(this, commands)
    const frame = pending.get(this)
    if (!frame) return
    pending.delete(this)
    count++
    latest = copy(frame.device, frame.texture).catch((error: unknown) => {
      errors.push(String(error))
      return ''
    })
    drawn.set(frame.canvas, latest)
    if (gate && !gate.held) gate.queue = this
  }
  return {
    read: async () => ({ count, hash: await latest, errors }),
    // Delay only the hook's completion callback. The real queue, including
    // the copy of the exact surface submitted, has already completed.
    holdNext: () => {
      let open!: () => void
      const wait = new Promise<void>((resolve) => {
        open = resolve
      })
      gate = { open, wait }
      const observe = () => {
        const canvas = document.querySelector<HTMLCanvasElement>('[data-fit-edit]')
        const serial = canvas && JSON.parse(canvas.dataset.fitEdit!).serial
        const pixels = canvas && drawn.get(canvas)
        const graph = document.querySelector<SVGSVGElement>('svg[data-fit-edit-serial]')
        if (
          !canvas?.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) ||
          !pixels ||
          (serial !== 1 && serial !== 3) ||
          graph?.dataset.fitEditSerial !== String(serial) ||
          graph.querySelectorAll('path[d]').length !== 3 ||
          (pairs.has(pixels) && pairs.get(pixels) !== serial)
        )
          mismatches++
        else pairs.set(pixels, serial)
        tick = requestAnimationFrame(observe)
      }
      observe()
      GPUQueue.prototype.onSubmittedWorkDone = async function () {
        const hold = gate?.queue === this ? gate : undefined
        if (hold) GPUQueue.prototype.onSubmittedWorkDone = onSubmittedWorkDone
        await onSubmittedWorkDone.call(this)
        if (hold) {
          hold.held = true
          await hold.wait
        }
      }
    },
    held: () => !!gate?.held,
    resume: () => gate?.open(),
    pairs: async () => {
      cancelAnimationFrame(tick)
      return {
        mismatches,
        samples: await Promise.all(
          Array.from(pairs, async ([hash, serial]) => ({ serial, hash: await hash })),
        ),
      }
    },
    visible: async () => {
      const canvas = document.querySelector<HTMLCanvasElement>('[data-fit-edit]')
      if (!canvas?.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }))
        throw Error('No visible draft')
      return { hash: await drawn.get(canvas), serial: JSON.parse(canvas.dataset.fitEdit!).serial }
    },
    close() {
      cancelAnimationFrame(tick)
      gate?.open()
      pending.clear()
      proto.configure = configure
      proto.getCurrentTexture = getCurrentTexture
      GPUQueue.prototype.submit = submit
      GPUQueue.prototype.onSubmittedWorkDone = onSubmittedWorkDone
    },
  }
}
