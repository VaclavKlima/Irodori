// Render the two README layouts from one reviewed Editor capture. See README.md.
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const capture = process.argv[2]
if (!capture) throw new Error('Usage: node assets/readme/compose.mjs <1440x840-editor.png>')
const size = await sharp(capture).metadata()
if (size.width !== 1440 || size.height !== 840) throw new Error('Expected a 1440 × 840 capture.')

const local = (path) => fileURLToPath(new URL(path, import.meta.url))
const icon = await readFile(local('../app/icons/generated/icon-256.png'))
const png = (bytes) => `data:image/png;base64,${bytes.toString('base64')}`

async function lettering(text, weight, [x, y, px], color) {
  const image = sharp({
    text: {
      text: `<span foreground="${color}">${text}</span>`,
      font: `Lato ${weight} ${px}`,
      fontfile: local(`../app/fonts/lato/Lato-${weight}.ttf`),
      dpi: 72,
      rgba: true,
    },
  })
  const { data, info } = await image.png().toBuffer({ resolveWithObject: true })
  return `<image x="${x}" y="${y}" width="${info.width}" height="${info.height}" href="${png(data)}"/>`
}

const layouts = [
  {
    file: 'hero.webp',
    canvas: [1440, 528],
    crop: { left: 0, top: 0, width: 1440, height: 840 },
    screen: { x: 376, y: 51, width: 1044, angle: -2 },
    logo: [64, 59, 116],
    title: [69, 204, 121],
    tagline: [74, 321, 32],
    palette: [75, 414],
    shadeLeft: true,
  },
  {
    file: 'hero-compact.webp',
    canvas: [840, 620],
    // Drop the browser sidebar, not the photograph or its grading controls.
    crop: { left: 235, top: 54, width: 1205, height: 754 },
    screen: { x: 24, y: 226, width: 792, angle: 0 },
    logo: [46, 49, 112],
    title: [187, 48, 103],
    tagline: [190, 145, 38],
    palette: [51, 194],
    shadeLeft: false,
  },
]

for (const layout of layouts) {
  const [w, h] = layout.canvas
  const { x, y, angle, width: sw } = layout.screen
  const sh = Math.round((sw * layout.crop.height) / layout.crop.width)
  const screen = await sharp(capture).extract(layout.crop).resize(sw, sh).png().toBuffer()
  const [logoX, logoY, logoSize] = layout.logo
  const title = await lettering('Irodori', 'Bold', layout.title, '#fff8ee')
  const tagline = await lettering('Personal photo editing', 'Regular', layout.tagline, '#e6dcd5')
  const palette = ['#553c42', '#8f5e62', '#c58179', '#efa38e', '#e7c75c']
    .map((color, i) => `<rect x="${i * 34}" width="30" height="6" rx="3" fill="${color}"/>`)
    .join('')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
    <defs>
      <clipPath id="panel"><rect width="${w}" height="${h}" rx="22"/></clipPath>
      <clipPath id="screen"><rect width="${sw}" height="${sh}" rx="12"/></clipPath>
      <radialGradient id="glow" cx=".72" cy="0" r=".96">
        <stop stop-color="#795655"/><stop offset=".46" stop-color="#3a2d32"/><stop offset="1" stop-color="#18171c"/>
      </radialGradient>
      <linearGradient id="shade"><stop stop-color="#15151a"/>
        <stop offset=".22" stop-color="#19171c" stop-opacity=".96"/><stop offset=".42" stop-color="#19171c" stop-opacity=".5"/>
        <stop offset=".62" stop-color="#19171c" stop-opacity="0"/>
      </linearGradient>
      <linearGradient id="base" x2="0" y2="1"><stop offset=".61" stop-color="#141419" stop-opacity="0"/>
        <stop offset="1" stop-color="#141419" stop-opacity=".90"/></linearGradient>
      <filter id="shadow" x="-.15" y="-.2" width="1.3" height="1.5"><feGaussianBlur stdDeviation="16"/></filter>
    </defs>
    <g clip-path="url(#panel)">
      <rect width="${w}" height="${h}" fill="url(#glow)"/>
      <g transform="translate(${x} ${y}) rotate(${angle} ${sw / 2} ${sh / 2})">
        <rect y="12" width="${sw}" height="${sh}" rx="14" opacity=".8" filter="url(#shadow)"/>
        <image width="${sw}" height="${sh}" clip-path="url(#screen)" href="${png(screen)}"/>
        <rect x=".5" y=".5" width="${sw - 1}" height="${sh - 1}" rx="12" fill="none" stroke="#fff4e3" stroke-opacity=".21"/>
      </g>
      ${layout.shadeLeft ? `<rect width="${w}" height="${h}" fill="url(#shade)"/>` : ''}
      <rect width="${w}" height="${h}" fill="url(#base)"/>
      <image x="${logoX}" y="${logoY}" width="${logoSize}" height="${logoSize}" href="${png(icon)}"/>
      ${title}${tagline}
      <g transform="translate(${layout.palette.join(' ')})">${palette}</g>
    </g>
  </svg>`
  await sharp(Buffer.from(svg))
    .webp({ quality: 92, smartSubsample: true })
    .toFile(local(layout.file))
}
