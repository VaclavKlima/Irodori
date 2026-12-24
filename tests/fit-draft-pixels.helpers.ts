/** Controlled comparisons only. Copy the actual edit drawing buffer in the
 * submitting task, before WebGPU can recycle it. Leave production shaders
 * and attachments untouched and don't instrument ungated latency trials. */
export function observeFitDraftPixels() {
  const proto = GPUCanvasContext.prototype
  const { configure, getCurrentTexture } = proto
  const { submit } = GPUQueue.prototype
  const devices = new WeakMap<GPUCanvasContext, GPUDevice>()
  const pending = new Map<GPUQueue, { device: GPUDevice; texture: GPUTexture }>()
  let latest: Promise<string> | undefined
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
    // On both builds the draft slot immediately precedes the retained
    // canvas. It receives data-fit-edit only *after* its submission fence.
    const retained = document.querySelector('[data-testid="retained-preview"]')
    if (this.canvas !== retained?.previousElementSibling) return configure.call(this, configuration)
    devices.set(this, configuration.device)
    configure.call(this, {
      ...configuration,
      usage: (configuration.usage ?? GPUTextureUsage.RENDER_ATTACHMENT) | GPUTextureUsage.COPY_SRC,
    })
  }
  proto.getCurrentTexture = function () {
    const texture = getCurrentTexture.call(this)
    const device = devices.get(this)
    if (device) pending.set(device.queue, { device, texture })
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
  }
  return {
    read: async () => ({ count, hash: await latest, errors }),
    close() {
      pending.clear()
      proto.configure = configure
      proto.getCurrentTexture = getCurrentTexture
      GPUQueue.prototype.submit = submit
    },
  }
}
