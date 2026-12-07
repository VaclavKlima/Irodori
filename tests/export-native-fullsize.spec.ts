/* eslint-disable no-empty-pattern -- Playwright requires destructured fixture arguments. */
import { test } from '@playwright/test'
import { resolve } from 'node:path'
import { verifyUltraHdrBundle } from '../src/main/export/codec'
import { nativeEncoderPath } from '../src/main/export/encoder'
import { verifyFullsizeCodecParity } from './export-native-fullsize.helpers'

test('Full-size Sony native and WASM codecs reconstruct identical frozen input at all retained headrooms', async ({}, info) => {
  test.skip(
    !(
      (process.platform === 'linux' && process.arch === 'x64') ||
      (process.platform === 'darwin' && process.arch === 'arm64')
    ),
    'Native codec qualification requires macOS arm64 or Linux x64.',
  )
  test.setTimeout(600000)
  test.skip(
    process.platform === 'darwin' && !process.env.IRODORI_NATIVE_CODEC_CANDIDATE_BUNDLE,
    'The macOS Rust-host candidate was rejected; select its retained research bundle explicitly.',
  )
  const bundle = resolve(process.env.IRODORI_NATIVE_CODEC_CANDIDATE_BUNDLE ?? 'out/main/ultrahdr')
  await verifyUltraHdrBundle(bundle)
  const executable = await nativeEncoderPath(bundle)
  test.skip(!executable, 'A checksummed native codec candidate is required.')
  await verifyFullsizeCodecParity(info, bundle, executable!, 'exact')
})
