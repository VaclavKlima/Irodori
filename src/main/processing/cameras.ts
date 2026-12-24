import type { CameraProfile } from './contracts'
import type { RawSensorReader } from '../gpu/raw-source'
import { sonyZv1 } from './cameras/sony-zv1'
import { sonyDslrA900, verifiedA900Mode } from './cameras/sony-dslr-a900'

export const cameraProfiles: readonly CameraProfile[] =
  process.platform === 'darwin' && process.arch === 'arm64' ? [sonyZv1, sonyDslrA900] : [sonyZv1]
export function cameraProfile(make: string, model: string, profiles = cameraProfiles) {
  return profiles.find(
    (profile) =>
      profile.make.toLowerCase() === make.toLowerCase() && profile.aliases.includes(model),
  )
}

export function verifiedBayerMode(reader: RawSensorReader, unpacked: boolean) {
  const camera = reader.getIParams()
  const profile = cameraProfile(camera.normalized_make, camera.normalized_model)
  const gpu = profile?.gpu
  return !!(
    gpu &&
    reader.getColors() === gpu.colors &&
    !reader.getIsFoveon() &&
    reader.getPixelAspect() === gpu.pixelAspect &&
    reader.getCblack(4) === 0 &&
    reader.getCblack(5) === 0 &&
    gpu.cfa.every((value, i) => reader.color(i >> 1, i % 2) === value) &&
    profile.unpackFunction === reader.unpackFunctionName() &&
    (profile !== sonyDslrA900 || verifiedA900Mode(reader, unpacked))
  )
}
