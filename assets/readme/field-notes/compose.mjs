// Rebuild the README gallery from its three public practice JPEGs, never from camera originals.
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const local = (path) => fileURLToPath(new URL(path, import.meta.url))
const photos = [
  ['dragon-after-dark.jpg', 'SHADOWS', 'Dragon after dark'],
  ['clouds-over-the-bay.jpg', 'HIGHLIGHTS', 'Clouds over the bay'],
  ['wings-on-a-fingertip.jpg', 'CROP', 'Wings on a fingertip'],
]

async function label(text, x, y, size, { yellow = false, tracking = 0 } = {}) {
  const content = text.replaceAll('&', '&amp;')
  const { data, info } = await sharp({
    text: {
      text: `<span foreground="${yellow ? '#e7c75c' : '#fff8ee'}" letter_spacing="${Math.round(tracking * 1024)}">${content}</span>`,
      font: `Lato Bold ${size}`,
      fontfile: local('../../app/fonts/lato/Lato-Bold.ttf'),
      dpi: 72,
      rgba: true,
    },
  })
    .png()
    .toBuffer({ resolveWithObject: true })
  return `<image x="${x}" y="${y}" width="${info.width}" height="${info.height}" href="data:image/png;base64,${data.toString('base64')}"/>`
}

async function card(index, x, y, w, h, captionX, captionY, titleSize) {
  const [file, tool, title] = photos[index]
  const photo = await sharp(local(file)).resize(w, h, { fit: 'cover' }).png().toBuffer()
  const tag = await label(`0${index + 1}   /   ${tool}`, captionX, captionY, 16, {
    yellow: true,
    tracking: 1.1,
  })
  return `<g transform="translate(${x} ${y})">
    <clipPath id="frame${index}"><rect width="${w}" height="${h}" rx="12"/></clipPath>
    <image width="${w}" height="${h}" clip-path="url(#frame${index})" href="data:image/png;base64,${photo.toString('base64')}"/>
    <rect x=".5" y=".5" width="${w - 1}" height="${h - 1}" rx="12" fill="none" stroke="#fff5e2" stroke-opacity=".22"/>
  </g>${tag}${await label(title, captionX - 1, captionY + 25, titleSize)}`
}

for (const compact of [false, true]) {
  const [w, h, pad, swatch] = compact ? [600, 856, 30, 22] : [1248, 475, 40, 30]
  const cards = []
  for (const index of photos.keys()) {
    if (!compact) {
      const x = pad + index * 396
      cards.push(await card(index, x, 125, 376, 251, x, 395, 29))
    } else if (index === 0) {
      cards.push(await card(index, pad, 121, 540, 361, pad, 501, 29))
    } else {
      const y = index === 1 ? 577 : 714
      cards.push(`<path d="M30 ${y - 12} h540" stroke="#493c40"/>`)
      cards.push(await card(index, pad, y, 180, 120, 233, y + 33, 27))
    }
  }
  const palette = ['#663b3a', '#b96247', '#d6ae77', '#558f8a', '#e7c75c']
    .map(
      (fill, i) =>
        `<rect x="${w - pad - (5 - i) * (swatch + 4) + 4}" y="${compact ? 34 : 79}" width="${swatch}" height="6" rx="3" fill="${fill}"/>`,
    )
    .join('')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
    <defs><radialGradient id="glow" cx=".84" cy="0" r=".95">
      <stop stop-color="#4c3639"/><stop offset=".55" stop-color="#2a2329"/><stop offset="1" stop-color="#16151a"/>
    </radialGradient></defs>
    <rect width="${w}" height="${h}" rx="20" fill="url(#glow)"/>
    ${await label('IRODORI   /   FIELD NOTES', pad, compact ? 27 : 30, 16, { yellow: true, tracking: 1.65 })}
    ${await label('Japan & Czechia', pad - 2, 58, compact ? 43 : 47)}
    ${palette}${cards.join('')}
  </svg>`
  await sharp(Buffer.from(svg))
    .webp({ quality: 91, smartSubsample: true })
    .toFile(local(compact ? 'gallery-compact.webp' : 'gallery.webp'))
}
