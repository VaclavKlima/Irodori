/* eslint-disable no-empty-pattern -- Playwright requires destructured fixture arguments. */
import { expect, test } from '@playwright/test'
import { resolve } from 'node:path'
import { verifyUltraHdrBundle } from '../src/main/export/codec'
import { nativeEncoderPath, selectedExportEncoder } from '../src/main/export/encoder'
import { verifyFullsizeCodecParity } from './export-native-fullsize.helpers'

test('the shipped native encoder preserves the SDR primary and full-size Sony HDR fidelity', async ({}, info) => {
  test.skip(
    !(
      (process.platform === 'darwin' && process.arch === 'arm64') ||
      (process.platform === 'linux' && process.arch === 'x64')
    ),
    'The shipped encoder is WASM on this host.',
  )
  test.setTimeout(600000)
  expect(selectedExportEncoder()).toBe('native')
  const bundle = resolve('out/main/ultrahdr')
  await verifyUltraHdrBundle(bundle)
  const executable = await nativeEncoderPath(bundle)
  if (!executable) throw new Error('The production build is missing its native encoder.')
  await verifyFullsizeCodecParity(info, bundle, executable, 'source-fidelity')
})
