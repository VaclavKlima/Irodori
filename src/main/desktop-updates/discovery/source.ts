import { createPublicKey } from 'node:crypto'
import { maxDesktopFeedBytes } from './releases.ts'

export const desktopFeedEndpoint = 'https://irodoriapp.github.io/Irodori/updates/desktop-v1.signed'
export const brewFeedName = 'homebrew-v1.json'

/** Reviewed, public build input. No URL or trust configuration is read from the profile. */
export interface DesktopUpdateConfig {
  minimumRevision: number
  publicKeys: string[]
  installation: 'manual'
}

export function desktopPublicKey(encoded: string) {
  if (typeof encoded !== 'string' || encoded.length !== 60)
    throw new Error('Expected a base64 Ed25519 SPKI public key.')
  const key = createPublicKey({
    format: 'der',
    type: 'spki',
    key: Buffer.from(encoded, 'base64'),
  })
  if (
    key.asymmetricKeyType !== 'ed25519' ||
    key.export({ type: 'spki', format: 'der' }).toString('base64') !== encoded
  )
    throw new Error('Invalid desktop release verification key.')
  return key
}

export function desktopUpdateSource(config: DesktopUpdateConfig) {
  const { minimumRevision, publicKeys, installation } = config
  if (
    Object.keys(config).length !== 3 ||
    installation !== 'manual' ||
    !Number.isSafeInteger(minimumRevision) ||
    minimumRevision < 1 ||
    !Array.isArray(publicKeys) ||
    !publicKeys.length ||
    publicKeys.length > 4 ||
    new Set(publicKeys).size !== publicKeys.length
  )
    throw new Error('Invalid desktop release configuration.')
  const keys = publicKeys.map(desktopPublicKey)
  return { minimumRevision, keys, installation }
}

export function fetchDesktopFeed(signal: AbortSignal, request = fetch) {
  return fetchMetadata(desktopFeedEndpoint, signal, request)
}

// One common response for all registered Macs. Never send the installed
// version, identifiers, or profile contents to the service.
export function fetchBrewFeed(signal: AbortSignal, request = fetch) {
  return fetchMetadata(new URL(brewFeedName, desktopFeedEndpoint).href, signal, request)
}

async function fetchMetadata(endpoint: string, signal: AbortSignal, request: typeof fetch) {
  signal.throwIfAborted()
  // Node's fetch, independent of Electron's browsing session, cookies and sign-in.
  const response = await request(endpoint, {
    signal,
    redirect: 'error',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    cache: 'no-store',
    headers: { Accept: 'application/octet-stream', 'Accept-Encoding': 'identity' },
  })
  const length = response.headers.get('content-length')
  const encoding = response.headers.get('content-encoding')
  const reader = response.body?.getReader()
  try {
    if (
      !reader ||
      response.status !== 200 ||
      response.redirected ||
      response.headers.has('content-range') ||
      (encoding && encoding !== 'identity') ||
      (length !== null && (!/^\d+$/.test(length) || Number(length) > maxDesktopFeedBytes))
    )
      throw new Error('Invalid desktop release response.')
    const bytes = Buffer.alloc(maxDesktopFeedBytes)
    let offset = 0
    for (;;) {
      signal.throwIfAborted()
      const { done, value } = await reader.read()
      if (done) break
      if (offset + value.length > bytes.length)
        throw new Error('Oversized desktop release response.')
      bytes.set(value, offset)
      offset += value.length
    }
    if (length !== null && Number(length) !== offset)
      throw new Error('Incomplete desktop response.')
    return bytes.subarray(0, offset)
  } finally {
    void reader?.cancel().catch(() => undefined)
  }
}
