// The tagged checkout and its arm64 portable Ruby bottle. No shell profile,
// repository configuration or credentials from the build machine travel.
export { rubyDigest } from '../../../src/main/desktop-updates/homebrew/runtime-pins.ts'
export const catalog = 'packages.arm64_golden_gate.jws.json'
export const hashedInputs = [
  `inputs/${catalog}`,
  'mac-brew-inventory.py',
  'Photos/sony-zv1.ARW',
  'Photos/alpine-lake.jpg',
]

// Comparison input only. Never accepted by the installer.
export const candidate = {
  brewVersion: '7.0.22',
  brewCommit: '32a8866f741cf6a8768c5ce368005f2c52a9b1f0',
  inventory: '6010:243fdbfc3ab0cfaac70ebdda7863cec1b4be450d402822f414d6ab73252deb44',
}
