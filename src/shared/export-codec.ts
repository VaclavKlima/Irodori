/** Frozen in export manifests and proof identities; also identifies the native build policy. */
export const EXPORT_CODEC_VERSION = 'libultrahdr-2.0.2-iso-smooth-q100-v3'

export function nativeCodecChecksum(sha256: string): string {
  return `# ${EXPORT_CODEC_VERSION}\n${sha256}  irodori-ultrahdr\n`
}
