import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { cropGeometry, identityCrop } from '../../shared/crop'
import { workingSize } from '../../shared/upscaling'
import { workingGridControls, workingGridKey } from '../prepared-preview-lineage'
import { PreviewProcess } from '../preview-process'
import {
  validateWorkingAsset,
  workingSourceIdentity,
  type WorkingAsset,
  type WorkingGridSource,
} from '../working-assets'
import type { ExportRenderJob } from './types'
import { matchesExportWorkingAsset } from './detail-policy'

/** Prepare each authored rendition on its own linear grid, reusing an exact Editor lease when available. */
export async function prepareExportGrid(
  job: ExportRenderJob,
  workerPath: string,
  signal: AbortSignal,
) {
  const { source } = job,
    options = source.processing,
    controls = workingGridControls(options)!
  const admission =
    job.resizeAdmission ?? job.detailAdmission ?? job.cropAdmission ?? job.outputSharpeningAdmission
  if (!admission) throw new Error('Working image enlargement requires frozen resource admission.')
  const crop = options.crop ?? identityCrop
  const decoder = new PreviewProcess(workerPath)
  async function prepare(
    hdr: boolean,
  ): Promise<{ asset: WorkingAsset; source: WorkingGridSource; reused: boolean }> {
    const lease = source.hdr && !hdr ? job.primaryWorkingAsset : job.workingAsset
    const base = workingSourceIdentity(source.photo.id, options, hdr)
    if (
      lease?.gridSource &&
      Boolean(lease.asset.hdr) === hdr &&
      lease.identity === workingGridKey(base, cropGeometry(lease.gridSource, crop), controls)
    ) {
      const expected = workingSize(cropGeometry(lease.gridSource, crop), controls.upscaling)
      if (expected.width !== lease.asset.width || expected.height !== lease.asset.height)
        throw new Error('Invalid cached working grid.')
      await validateWorkingAsset(lease.asset, signal)
      return { asset: lease.asset, source: lease.gridSource, reused: true }
    }
    const root = join(job.directory, hdr ? 'working-hdr' : 'working-primary')
    await mkdir(root)
    let native: WorkingAsset | undefined =
      hdr && options.metadata.mergeMaster && !options.depthBlur && !options.retouch?.length
        ? options.workingAsset
        : undefined
    if (!native && lease && !lease.detailSource && matchesExportWorkingAsset(source, lease, !hdr))
      native = lease.asset
    if (!native) {
      const directory = join(root, 'native')
      await mkdir(directory)
      const frame = await decoder.renderFull(source.path, directory, signal, {
        ...options,
        crop: undefined,
        upscaling: undefined,
        noiseReduction: undefined,
        detailSharpening: undefined,
        adjustments: undefined,
        prepareLinear: true,
        workingOnly: hdr,
        retouchAdmission: admission,
        depthAdmission: admission,
      })
      if (!frame.linear || Boolean(frame.linear.hdr) !== hdr)
        throw new Error('The native working source is unavailable.')
      native = {
        ...frame.linear,
        path: join(directory, 'linear.f32'),
        width: frame.width,
        height: frame.height,
      }
    }
    const frame = await decoder.prepareCropPreview(
      source.path,
      root,
      {
        ...admission!,
        asset: native,
        settings: crop,
        options: { ...options, adjustments: undefined },
        workingOnly: hdr,
        backend: 'gpu',
      },
      signal,
    )
    if (!frame.linear) throw new Error('The enlarged working source is unavailable.')
    return {
      asset: {
        ...frame.linear,
        width: frame.width,
        height: frame.height,
        path: join(root, 'linear.f32'),
      },
      reused: false,
      source: {
        width: native.width,
        height: native.height,
        maskGeometry: native.maskGeometry ?? native.hdr?.maskGeometry,
      },
    }
  }
  try {
    const working = await prepare(source.hdr)
    const primary = working.asset.hdr?.source.display ? await prepare(false) : undefined
    if (
      primary &&
      (primary.asset.width !== working.asset.width || primary.asset.height !== working.asset.height)
    )
      throw new Error('The authored SDR primary and HDR working dimensions disagree.')
    if (source.hdr) options.workingAsset = working.asset
    const { width, height } = cropGeometry(working.source, crop)
    return {
      source: working.source,
      primary: source.hdr ? primary?.asset : working.asset,
      diagnostics: {
        method: controls.upscaling.method,
        scale: controls.upscaling.scale,
        input: { width, height },
        output: { width: working.asset.width, height: working.asset.height },
        sha256: working.asset.sha256,
        reused: working.reused && (!primary || primary.reused),
      },
    }
  } finally {
    await decoder.close(true)
  }
}
