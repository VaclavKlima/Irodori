import { inverseMatrix } from '../../../shared/white-balance'
import type { RawSensorReader } from '../../gpu/raw-source'
import type { CameraProfile } from '../contracts'

// Only the full 12-bit, single-image, zero-margin packed mode verified on
// _DSC7969.ARW. The smaller default crop is not the active sensor grid.
export const sonyDslrA900: CameraProfile = {
  id: 'sony-dslr-a900-packed12',
  version: '1',
  make: 'Sony',
  aliases: ['DSLR-A900'],
  unpackFunction: 'packed_load_raw()',
  gpu: { algorithm: 'bayer-ahd', cfa: [0, 1, 3, 2], colors: 3, pixelAspect: 1 },
  whiteBalance: 'sony-dslr-a900-white-balance',
  // The measured blue response is negative at 2000/2050 K and +100 tint.
  minimumKelvin: 2100,
  coordinates: 'active-sensor',
  orientation: 'decoder-flip-once',
}

// Keep sensor readers and checks out of the serializable camera descriptor.
// The WASM reader publishes its actual row pitch only after unpack.
export function verifiedA900Mode(reader: RawSensorReader, unpacked: boolean) {
  const info = reader.getIParams()
  if (
    info.raw_count !== 1 ||
    info.dng_version !== 0 ||
    reader.getRawWidth() !== 6080 ||
    reader.getRawHeight() !== 4048 ||
    reader.getActiveWidth() !== 6080 ||
    reader.getActiveHeight() !== 4048 ||
    reader.getLeftMargin() !== 0 ||
    reader.getTopMargin() !== 0 ||
    reader.getFlip() !== 0 ||
    reader.getRawPitch() !== (unpacked ? 12160 : 0) ||
    reader.getBlack() !== 128 ||
    reader.getColorMaximum() !== 4095 ||
    reader.getCamMul(1) !== reader.getCamMul(3) ||
    !reader.getCamXyz
  )
    return false
  for (let c = 0; c < 4; c++) {
    const gain = reader.getCamMul(c)
    if (
      reader.getBlackLevel(c) !== 128 ||
      reader.getLinearMax(c) !== 3840 ||
      !Number.isFinite(gain) ||
      gain <= 0
    )
      return false
  }
  // Validate the file's matrices, not a hard-coded copy of this fixture's WB.
  const channels = [0, 1, 2]
  try {
    inverseMatrix(channels.flatMap((r) => channels.map((c) => reader.getCamXyz!(r, c))))
    inverseMatrix(channels.flatMap((r) => channels.map((c) => reader.getRgbCam(r, c))))
  } catch {
    return false
  }
  return true
}
