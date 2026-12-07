import { ExifTool } from 'exiftool-vendored'
import { createHash } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'
import type { ExportWorkerPhase } from '../../shared/export'
import {
  ExportResourceError,
  exportSdrEncodePlan,
  requireExportAllocation,
} from '../../shared/export-resources'
import type { ManagedImageBytes } from '../../shared/resource-policy'
import { encodeExportHdr } from './encoder'
import { validatePrimary } from './jpeg'
import { exportRenditions } from './renditions'
import type { ExportDiagnostics, ExportRenderJob, ExportRenderResult } from './types'

/** Construct a small EXIF allowlist before HDR packaging; never copy source metadata wholesale. */
async function metadata(
  job: ExportRenderJob,
): Promise<Record<string, Record<string, string>> | undefined> {
  if (job.options.metadata === 'none' || job.source.photo.assetKind === 'derived') return undefined
  const tool = new ExifTool({ maxProcs: 1 })
  try {
    const tags = (await tool.readRaw(job.source.path, {
      readArgs: [
        '-n',
        '-Copyright',
        '-Artist',
        '-Make',
        '-Model',
        '-LensModel',
        '-DateTimeOriginal',
        '-FNumber',
        '-ExposureTime',
        '-ISO',
        '-FocalLength',
      ],
    })) as Record<string, unknown>
    const ifd0: Record<string, string> = {},
      ifd2: Record<string, string> = {}
    const copy = (name: string, dest: Record<string, string>, outputName = name) => {
      const value = tags[name]
      if ((typeof value === 'string' || typeof value === 'number') && String(value).length < 2048)
        dest[outputName] = String(value)
    }
    for (const name of ['Copyright', 'Artist']) copy(name, ifd0)
    if (job.options.metadata === 'camera-copyright') {
      for (const name of ['Make', 'Model']) copy(name, ifd0)
      for (const name of [
        'LensModel',
        'DateTimeOriginal',
        'FNumber',
        'ExposureTime',
        'FocalLength',
      ])
        copy(name, ifd2)
      copy('ISO', ifd2, 'ISOSpeedRatings')
    }
    return { IFD0: ifd0, IFD2: ifd2 }
  } finally {
    await tool.end()
  }
}

export async function renderExport(
  job: ExportRenderJob,
  onProgress?: (phase: ExportWorkerPhase) => void,
): Promise<ExportRenderResult> {
  const start = performance.now()
  sharp.concurrency(1)
  sharp.cache(false)
  const metadataStarted = performance.now()
  let metadataMs = 0,
    sdrEncodeMs = 0
  const admission =
    job.outputSharpeningAdmission ??
    job.detailAdmission ??
    job.cropAdmission ??
    job.resizeAdmission ??
    job.preparedMaskStack?.admission ??
    job.primaryPreparedMaskStack?.admission
  let sdrMemory: ReturnType<typeof exportSdrEncodePlan> | undefined
  const pendingTags = metadata(job).finally(() => {
    metadataMs = performance.now() - metadataStarted
  })
  const encodeSdr = async (
    rgb: Buffer,
    geometry: { width: number; height: number },
    exif: Awaited<ReturnType<typeof metadata>>,
    concurrent?: ManagedImageBytes,
  ) => {
    const started = performance.now()
    const plan = admission
      ? exportSdrEncodePlan(geometry.width, geometry.height, {
          policy: admission.policy,
          reservation: concurrent ?? {
            ramBytes:
              admission.reservation.ramBytes +
              rgb.byteLength +
              (job.hdr ? geometry.width * geometry.height * 8 : 0),
            vramBytes: admission.reservation.vramBytes,
          },
        })
      : undefined
    if (plan) requireExportAllocation(plan)
    sdrMemory = plan
    let encoder = sharp(rgb, { raw: { ...geometry, channels: 3 } }).withIccProfile('srgb')
    if (exif) encoder = encoder.withExif(exif)
    try {
      const output = await (
        job.inspection?.encoding === 'png'
          ? encoder.png()
          : encoder.jpeg({
              quality: job.options.quality,
              chromaSubsampling: '4:4:4',
              progressive: false,
              optimiseCoding: true,
            })
      ).toBuffer()
      if (plan && output.byteLength > plan.outputLimitBytes)
        throw new ExportResourceError('The SDR JPEG exceeded its admitted output storage.')
      return output
    } finally {
      sdrEncodeMs = performance.now() - started
    }
  }
  const [rendered, tags] = await Promise.allSettled([
    exportRenditions(job, undefined, (rgb, geometry, concurrent) =>
      pendingTags.then((exif) => encodeSdr(rgb, geometry, exif, concurrent)),
    ).then((rendition) => {
      onProgress?.('rendition-rendered')
      return rendition
    }),
    pendingTags,
  ])
  if (rendered.status === 'rejected') throw rendered.reason
  if (tags.status === 'rejected') throw tags.reason
  const rendition = rendered.value
  const { rgb, half, geometry, contentHeadroom } = rendition
  const diagnostics: ExportDiagnostics = {
    memory: admission ? { render: rendition.diagnostics.memory } : undefined,
    workingGrid: rendition.diagnostics.workingGrid,
    crop: rendition.diagnostics.crop,
    resize: rendition.diagnostics.resize,
    detail: rendition.diagnostics.detail,
    preparedMaskStack: rendition.diagnostics.preparedMaskStack,
    outputSharpening: rendition.diagnostics.outputSharpening,
    sourcePreparation: rendition.diagnostics.sourcePreparation,
    renderer: rendition.diagnostics.renderer,
    adapter: rendition.diagnostics.adapter,
    rendererFallback: rendition.diagnostics.rendererFallback,
    gpuMemoryBytes:
      Math.max(
        rendition.diagnostics.gpuPeakBytes ?? 0,
        rendition.diagnostics.resize?.gpuMemoryBytes ?? 0,
        rendition.diagnostics.outputSharpening?.memory.vramBytes ?? 0,
      ) || undefined,
    encoder: 'sdr',
    stages: {
      renditionMs: rendition.diagnostics.renderMs,
      resizeMs: rendition.diagnostics.resizeMs,
      outputSharpeningMs: rendition.diagnostics.outputSharpeningMs,
      gpuInitializeMs: rendition.diagnostics.gpuInitializeMs,
      gpuTilesMs: rendition.diagnostics.gpuTilesMs,
      gpuPackingMs: rendition.diagnostics.gpuPackingMs,
      metadataMs,
    },
  }
  const sdr = await (rendition.earlyPrimary ?? encodeSdr(rgb, geometry, tags.value))
  onProgress?.('sdr-jpeg-obtained')
  diagnostics.stages.sdrEncodeMs = sdrEncodeMs
  if (diagnostics.memory) diagnostics.memory.sdr = sdrMemory
  let stage: number
  let output = sdr
  let renderedPath: string | undefined,
    primaryWritten = false
  if (half) {
    stage = performance.now()
    const encoded = await encodeExportHdr(
      half,
      geometry.width,
      geometry.height,
      sdr,
      job.options.quality,
      contentHeadroom,
      job.directory,
      undefined,
      undefined,
      admission
        ? {
            policy: admission.policy,
            reservation: {
              ramBytes:
                admission.reservation.ramBytes + rgb.byteLength + half.byteLength + sdr.byteLength,
              vramBytes: admission.reservation.vramBytes,
            },
          }
        : undefined,
    )
    onProgress?.('hdr-encoded')
    output = encoded.output
    renderedPath = encoded.path
    primaryWritten = encoded.primaryWritten
    diagnostics.encoder = encoded.backend
    diagnostics.encoderMemory = encoded.memory
    if (diagnostics.memory) diagnostics.memory.hdr = encoded.admission
    diagnostics.encoderFallback = encoded.fallback
    diagnostics.stages.hdrEncodeMs = performance.now() - stage
    stage = performance.now()
    validatePrimary(output, sdr)
    diagnostics.stages.primaryValidationMs = performance.now() - stage
  }
  stage = performance.now()
  const info = await sharp(output).metadata()
  if (
    info.format !== (job.inspection?.encoding ?? 'jpeg') ||
    info.width !== geometry.width ||
    info.height !== geometry.height ||
    !info.icc ||
    info.isProgressive
  )
    throw new Error('Invalid exported JPEG.')
  const path =
    renderedPath ??
    join(job.directory, job.inspection?.encoding === 'png' ? 'output.png' : 'output.jpg')
  if (!renderedPath) await writeFile(path, output, { flag: 'wx' })
  // Retained only inside this disposable job directory, useful to correctness tests.
  if (!primaryWritten)
    await writeFile(
      join(job.directory, job.inspection?.encoding === 'png' ? 'sdr.png' : 'sdr.jpg'),
      sdr,
      { flag: 'wx' },
    )
  const sha256 = createHash('sha256').update(output).digest('hex')
  diagnostics.stages.validationAndWriteMs = performance.now() - stage
  diagnostics.stages.workerMs = performance.now() - start
  onProgress?.('output-validated-written')
  return {
    path,
    sha256,
    diagnostics,
    sourceGeometry: rendition.sourceGeometry,
    geometry: { width: geometry.width, height: geometry.height },
  }
}
