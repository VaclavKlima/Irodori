// Offline fixtures and an independent scalar compositing reference for issue #119.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const dataset = join(root, 'assets/tests/images/raster/wikimedia/object-selection')
const artifacts = join(root, 'artifacts/research/generative-retouch')
const maxCandidateSide = 2048
const maxCandidateBytes = 16 * 1024 * 1024
const controlColor = Buffer.from([214, 0, 255])
const cases = {
  'flamingo-remove': {
    fixture: 'flamingo-slimbridge',
    view: [700, 516],
    crop: { left: 424, top: 120, width: 1024, height: 1024 },
    instruction:
      'Remove the standing flamingo on the right, including its legs, and fill the area with the surrounding water, rocks and ground. Keep the feeding flamingo on the left.',
    contour: `
      M236 178 L248 174 L263 177 L291 158 L313 142 L344 126 L371 121 L420 122
      L440 130 L454 146 L463 165 L458 132 L463 110 L479 96 L497 91 L523 94
      L545 106 L560 119 L567 144 L566 172 L559 190 L551 192 L545 182 L532 157
      L512 150 L506 157 L506 179 L513 221 L512 241 L501 258 L480 269 L454 271
      L426 262 L405 256 L386 268 L360 272 L339 264 L319 248 L308 230 L302 223
      L289 220 L283 206 L281 194 L267 191 L251 194 L244 201 L233 197 Z
      M345 251 L361 251 L360 305 L362 335 L357 353 L349 466 L365 471 L374 483
      L368 491 L350 494 L335 495 L333 483 L338 470 L343 348 L344 330 L341 309 Z
      M389 247 L406 247 L406 270 L403 291 L404 320 L407 347 L413 393 L416 438
      L421 448 L447 449 L453 458 L444 468 L412 478 L400 472 L398 458
      L401 443 L397 399 L391 347 L389 328 L390 304 L385 282 Z`,
  },
  'mug-fill': {
    fixture: 'plain-mug',
    view: [525, 700],
    crop: { left: 0, top: 208, width: 960, height: 960 },
    instruction:
      'Fill the inside of the mug with clear still water just below the rim. Keep the rim, green handle, mug exterior and cloth as they are.',
    contour: `
      M118 223 C137 207 164 200 198 198 C227 194 271 193 308 196
      C328 197 345 201 355 209 C347 226 324 234 296 240
      C262 248 217 250 183 246 C153 244 128 234 118 223 Z`,
  },
}

const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')
const save = (directory, name, bytes) =>
  writeFile(join(directory, name), bytes, { mode: 0o600, flag: 'wx' })
const saveJson = (directory, name, value) =>
  save(directory, name, JSON.stringify(value, null, 2) + '\n')
const png = (pixels, width, height) =>
  sharp(pixels, { raw: { width, height, channels: 3 } })
    .png()
    .toBuffer()

async function prepareCase({ fixture, view, crop, instruction, contour }) {
  const { files } = JSON.parse(await readFile(join(dataset, 'manifest.json'), 'utf8'))
  const source = files.find(({ id }) => id === fixture)
  assert(source?.originalUnchanged && source.permission.testingAndBenchmarking)
  const original = await readFile(join(dataset, source.file))
  assert.equal(original.length, source.bytes)
  assert.equal(digest(original), source.sha256)

  const { data: photo, info } = await sharp(original, {
    failOn: 'warning',
    limitInputPixels: maxCandidateSide ** 2,
  })
    .autoOrient()
    .withIccProfile('srgb', { attach: false })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  const { width, height, channels } = info
  assert.equal(channels, 3)
  assert(crop.left + crop.width <= width && crop.top + crop.height <= height)

  const context = await sharp(photo, { raw: { width, height, channels } })
    .extract(crop)
    .png()
    .toBuffer()
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${crop.width}" height="${crop.height}">
    <rect width="100%" height="100%" fill="black"/>
    <g transform="translate(-${crop.left} -${crop.top}) scale(${width / view[0]} ${height / view[1]})">
      <path fill="white" d="${contour}"/>
    </g>
  </svg>`
  const coverage = await sharp(Buffer.from(svg)).toColourspace('b-w').blur(1.25).raw().toBuffer()
  assert.equal(coverage.length, crop.width * crop.height)
  const guide = await sharp(coverage, {
    raw: { width: crop.width, height: crop.height, channels: 1 },
  })
    .toColourspace('b-w')
    .png()
    .toBuffer()

  for (const bytes of [context, guide]) {
    const metadata = await sharp(bytes).metadata()
    assert.equal(metadata.format, 'png')
    assert.equal(metadata.hasAlpha, false)
    assert(
      !metadata.exif &&
        !metadata.iptc &&
        !metadata.xmp &&
        !metadata.icc &&
        !metadata.comments?.length,
    )
  }

  return {
    photo,
    coverage,
    context,
    guide,
    receipt: {
      source: {
        file: source.file,
        sha256: source.sha256,
        photographer: source.photographer,
        permission: source.permission.source,
        license: source.license,
        sourcePage: source.sourcePage,
      },
      width,
      height,
      crop,
      instruction,
      contextSha256: digest(context),
      maskGuideSha256: digest(guide),
    },
  }
}

const toLinear = Array.from({ length: 256 }, (_, byte) => {
  const channel = byte / 255
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
})

function toByte(value) {
  const srgb = value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055
  return Math.round(srgb * 255)
}

function verifySyntheticControl(photo, decoded, coverage, width, crop) {
  const full = coverage.indexOf(255)
  const fractional = coverage.findIndex((alpha) => alpha >= 64 && alpha <= 191)
  assert(full >= 0 && fractional >= 0, 'Expected full and fractional contour samples.')
  const photoOffset = (index) =>
    ((crop.top + Math.floor(index / crop.width)) * width + crop.left + (index % crop.width)) * 3
  const fullOffset = photoOffset(full)
  assert(!photo.subarray(fullOffset, fullOffset + 3).equals(controlColor))
  assert.deepEqual(decoded.subarray(fullOffset, fullOffset + 3), controlColor)

  const blueOffset = photoOffset(fractional) + 2
  const original = photo[blueOffset] / 255
  const weight = coverage[fractional] / 255
  const originalLinear =
    original <= 0.04045 ? original / 12.92 : Math.pow((original + 0.055) / 1.055, 2.4)
  const mixedLinear = weight + (1 - weight) * originalLinear
  // This sample blends against the control's white blue channel, so the result is above the sRGB toe.
  const expected = Math.round(255 * (1.055 * Math.pow(mixedLinear, 1 / 2.4) - 0.055))
  assert(photo[blueOffset] < expected && expected < 255)
  assert.equal(decoded[blueOffset], expected)
  return {
    fullCoverageRgb: Array.from(controlColor),
    fractionalCoverage: coverage[fractional],
    fractionalOriginalBlue: photo[blueOffset],
    fractionalExpectedBlue: expected,
    fractionalActualBlue: decoded[blueOffset],
  }
}

async function composite(prepared, bytes, synthetic) {
  assert(bytes.length <= maxCandidateBytes, 'Candidate exceeds 16 MiB.')
  const input = sharp(bytes, { failOn: 'warning', limitInputPixels: maxCandidateSide ** 2 })
  const metadata = await input.metadata()
  assert.equal(metadata.format, 'png', 'Use an opaque PNG candidate.')
  assert.equal(metadata.width, metadata.height, 'The candidate must match the square context.')
  assert(!metadata.pages || metadata.pages === 1, 'Use a single frame.')

  const { photo, coverage, receipt } = prepared
  const { width, height, crop } = receipt
  assert(
    metadata.width >= crop.width && metadata.width <= maxCandidateSide,
    'The candidate must cover the native context without enlargement (maximum 2048 pixels per side).',
  )
  assert(!metadata.hasAlpha || (await input.stats()).isOpaque, 'The candidate is transparent.')
  const replacement = await input
    .withIccProfile('srgb', { attach: false })
    .removeAlpha()
    .resize(crop.width, crop.height, { kernel: 'lanczos3' })
    .raw()
    .toBuffer()
  assert.equal(replacement.length, coverage.length * 3)
  const result = Buffer.from(photo)
  let coveredPixels = 0
  let featheredPixels = 0
  for (let index = 0; index < coverage.length; index++) {
    const opacity = coverage[index]
    if (opacity === 0) continue
    coveredPixels++
    if (opacity !== 255) featheredPixels++
    const patchOffset = index * 3
    const x = crop.left + (index % crop.width)
    const y = crop.top + Math.floor(index / crop.width)
    const offset = (y * width + x) * 3
    for (let channel = 0; channel < 3; channel++) {
      const original = toLinear[photo[offset + channel]]
      const next = toLinear[replacement[patchOffset + channel]]
      result[offset + channel] = toByte(original + (next - original) * (opacity / 255))
    }
  }

  assert(coveredPixels > featheredPixels && featheredPixels > 0)
  const compositePng = await png(result, width, height)
  const decoded = await sharp(compositePng).raw().toBuffer()
  assert.deepEqual(decoded, result)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const inside =
        x >= crop.left && x < crop.left + crop.width && y >= crop.top && y < crop.top + crop.height
      if (inside && coverage[(y - crop.top) * crop.width + x - crop.left] !== 0) continue
      const offset = (y * width + x) * 3
      assert(
        decoded[offset] === photo[offset] &&
          decoded[offset + 1] === photo[offset + 1] &&
          decoded[offset + 2] === photo[offset + 2],
        `Unexpected change outside coverage at ${x},${y}.`,
      )
    }
  }
  return {
    compositePng,
    coveredPixels,
    featheredPixels,
    unchangedOutsidePixels: width * height - coveredPixels,
    ...(synthetic && { control: verifySyntheticControl(photo, decoded, coverage, width, crop) }),
  }
}

const [command, caseName, candidatePath, ...extra] = process.argv.slice(2)
if (
  extra.length ||
  !(
    ((command === 'prepare' || command === 'verify') && !caseName && !candidatePath) ||
    (command === 'compose' && Object.hasOwn(cases, caseName) && candidatePath)
  )
) {
  throw new Error(
    'Usage: node scripts/research/generative-retouch/prepare-fixtures.mjs prepare|verify, or compose <flamingo-remove|mug-fill> <candidate.png>',
  )
}
await mkdir(artifacts, { recursive: true })
const directory = await mkdtemp(join(artifacts, `${command}-`))
for (const name of command === 'compose' ? [caseName] : Object.keys(cases)) {
  const output = join(directory, name)
  await mkdir(output, { mode: 0o700 })
  const prepared = await prepareCase(cases[name])
  await save(output, 'context.png', prepared.context)
  await save(output, 'mask-guide.png', prepared.guide)
  const receipt = prepared.receipt

  if (command !== 'prepare') {
    const candidate = candidatePath
      ? await stat(candidatePath).then((file) => {
          assert(file.isFile() && file.size <= maxCandidateBytes, 'Use a bounded candidate file.')
          return readFile(candidatePath)
        })
      : await sharp({
          create: { width: 1024, height: 1024, channels: 3, background: '#d600ff' },
        })
          .png()
          .toBuffer()
    const { compositePng, ...counts } = await composite(prepared, candidate, command === 'verify')
    await save(output, 'composite.png', compositePng)
    receipt.composite = {
      candidate: command === 'verify' ? 'synthetic magenta control' : 'provided PNG',
      candidateSha256: digest(candidate),
      sha256: digest(compositePng),
      ...counts,
    }
  }
  await saveJson(output, 'receipt.json', receipt)
}
console.log(directory)
