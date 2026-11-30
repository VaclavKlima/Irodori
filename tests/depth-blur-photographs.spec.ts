import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import sharp from 'sharp'
import { expect, test } from '@playwright/test'
import { generateDepth } from '../src/main/depth-blur/model'
import { composeDepth } from '../src/main/depth-blur/gpu'
import { defaultDepthControls, type DepthRender } from '../src/shared/depth-blur'
import { cropAdmission } from './crop-frame.helpers'
import { srgbLinear } from './export-reference'

const scenes = [
  {
    name: 'flamingo toes',
    file: 'Two_andeanflamingo_june2003_arp.jpg',
    mode: 'add' as const,
    far: 78,
    size: 13,
    grid: [700, 516],
    crop: { left: 361, top: 870, width: 290, height: 170 },
    path: [
      [437, 847],
      [437, 907],
      [436, 925],
      [436, 944],
      [444, 953],
      [455, 959],
      [471, 964],
      [482, 970],
      [493, 976],
    ],
  },
  {
    name: 'bicycle spokes',
    file: 'Bicycle_with_Mavic_CXP_14_wheels.jpg',
    mode: 'sampled' as const,
    far: 74,
    size: 5,
    grid: [514, 700],
    crop: { left: 625, top: 1177, width: 410, height: 240 },
    path: [
      [673, 1310],
      [696, 1310],
      [722, 1311],
      [760, 1311],
      [811, 1310],
      [867, 1309],
      [925, 1308],
      [986, 1307],
      [1030, 1307],
    ],
  },
]
for (const scene of scenes) {
  test(`native correction retains the traced ${scene.name} on the pinned photographic fixture`, async () => {
    const info = test.info()
    test.setTimeout(180000)
    const root = info.outputPath('native')
    await mkdir(root)
    const original = resolve(
      'assets/tests/images/raster/wikimedia/object-selection/originals',
      scene.file,
    )
    const encoded = await readFile(original)
    const { info: size, data } = await sharp(encoded)
      .autoOrient()
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true })
    const { width, height } = size
    const raw = join(root, 'input.rgba')
    await writeFile(raw, data)
    const { base, words } = await generateDepth(
      raw,
      width,
      height,
      createHash('sha256').update(encoded).digest('hex'),
      resolve('assets/app/depth-blur'),
    )
    expect([base.width, base.height]).toEqual(scene.grid)
    const render: DepthRender = {
      words,
      edit: {
        version: 1,
        base,
        strokes: [],
        controls: { ...defaultDepthControls, far: scene.far, near: 100, background: 100 },
      },
    }
    const linear = new Float32Array(data.length)
    const lookup = Float32Array.from({ length: 256 }, (_, v) => srgbLinear(v / 255))
    for (let i = 0; i < data.length; i++) linear[i] = i % 4 === 3 ? data[i] / 255 : lookup[data[i]]
    const frame = { width, height, data: linear.slice() }
    await composeDepth(frame, render, cropAdmission())
    const before = frame.data
    const points = scene.path.map(([x, y]) => ({ x: x + 0.5, y: y + 0.5 }))
    render.edit.strokes = [
      {
        id: randomUUID(),
        points,
        mode: scene.mode,
        size: scene.size,
        feather: 25,
        strength: scene.mode === 'add' ? 38 : 100,
        ...(scene.mode === 'sampled' ? { sampled: 78 } : {}),
      },
    ]
    if (scene.mode === 'add') {
      // The web and the two ankles need separate strokes from the long thin toe.
      for (const [size, path] of [
        [
          15,
          [
            [438, 923],
            [435, 946],
            [425, 961],
            [420, 968],
          ],
        ],
        [
          15,
          [
            [432, 953],
            [442, 961],
            [458, 965],
            [472, 969],
          ],
        ],
        [
          17,
          [
            [516, 851],
            [518, 885],
            [515, 907],
            [518, 934],
            [530, 944],
          ],
        ],
        [
          14,
          [
            [518, 912],
            [534, 917],
            [551, 920],
            [576, 926],
            [592, 928],
          ],
        ],
        [
          12,
          [
            [530, 941],
            [545, 942],
            [558, 936],
            [575, 931],
            [593, 929],
          ],
        ],
      ] as const)
        render.edit.strokes.push({
          id: randomUUID(),
          mode: 'add',
          size,
          feather: 65,
          strength: 38,
          points: path.map(([x, y]) => ({ x: x + 0.5, y: y + 0.5 })),
        })
    }
    const corrected = { width, height, data: linear.slice() }
    await composeDepth(corrected, render, cropAdmission())
    let generatedError = 0,
      correctedError = 0,
      samples = 0
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1],
        b = points[i],
        n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y))
      for (let step = 0; step < n; step++) {
        const x = Math.floor(a.x + ((b.x - a.x) * step) / n),
          y = Math.floor(a.y + ((b.y - a.y) * step) / n),
          p = (width * y + x) * 4
        for (let c = 0; c < 3; c++) {
          generatedError += Math.abs(before[p + c] - linear[p + c])
          correctedError += Math.abs(corrected.data[p + c] - linear[p + c])
          samples++
        }
      }
    }
    expect(generatedError / samples).toBeGreaterThan(0.005)
    expect(correctedError).toBe(0)
    const crop = scene.crop
    const panel = (pixels: Float32Array) => {
      const bytes = Buffer.alloc(crop.width * crop.height * 3)
      for (let y = 0; y < crop.height; y++)
        for (let x = 0; x < crop.width; x++)
          for (let c = 0; c < 3; c++) {
            const v = pixels[((y + crop.top) * width + x + crop.left) * 4 + c]
            bytes[(y * crop.width + x) * 3 + c] = Math.round(
              255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055),
            )
          }
      return bytes
    }
    const board = Buffer.concat([linear, before, corrected.data].map(panel))
    const path = join(root, 'native-original-generated-corrected.png')
    await sharp(board, { raw: { width: crop.width, height: 3 * crop.height, channels: 3 } })
      .png()
      .toFile(path)
    await info.attach('native-original-generated-corrected', { path, contentType: 'image/png' })
  })
}
