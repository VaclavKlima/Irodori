import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

export const pageFiles = {
  '.nojekyll': '',
  '.gitattributes': 'updates/desktop-v1.signed binary\nupdates/homebrew-v1.json binary\n',
  'index.html':
    '<!doctype html><html lang="en"><meta charset="utf-8"><title>Irodori updates</title>' +
    '<a href="https://github.com/IrodoriApp/Irodori#install-irodori">Download and install Irodori</a></html>\n',
}

// The archive directory also contains private qualification inputs. Never publish
// that tree or re-read the feed from its source after verifying its signature.
export async function stagePages(root: string, bytes: Uint8Array) {
  await mkdir(root)
  await mkdir(join(root, 'updates'))
  for (const [file, text] of Object.entries(pageFiles))
    await writeFile(join(root, file), text, { flag: 'wx' })
  await writeFile(join(root, 'updates', 'desktop-v1.signed'), bytes, { flag: 'wx' })
}
