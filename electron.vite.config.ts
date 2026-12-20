import react from '@vitejs/plugin-react'
import { defineConfig } from 'electron-vite'
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { cp, mkdir } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { desktopUpdateSource } from './src/main/desktop-update-source'
import { nativeEncoderPath } from './src/main/export/encoder'
import { nativeCpuExecutable } from './src/main/native-cpu-executable'
import { prepareNativeRawExecutable } from './src/main/native-raw-executable'

export default defineConfig(({ command }) => {
  const nonce = command === 'serve' ? randomBytes(18).toString('base64') : undefined
  // Release engineering supplies only a reviewed public configuration at build time.
  const input = command === 'build' && process.env.IRODORI_DESKTOP_UPDATE_CONFIG
  const updateConfig = input ? JSON.parse(readFileSync(input, 'utf8')) : null
  if (input) desktopUpdateSource(updateConfig)

  return {
    main: {
      define: { __IRODORI_DESKTOP_UPDATE_CONFIG__: JSON.stringify(updateConfig) },
      plugins: [
        {
          name: 'irodori-opencv-runtime',
          async closeBundle() {
            const codecBundle = resolve('vendor/ultrahdr')
            const encoder = await nativeEncoderPath(codecBundle)
            if (process.platform === 'linux' && process.arch === 'x64') {
              const raw = await prepareNativeRawExecutable(resolve('vendor'))
              if (raw.status !== 'ready')
                throw new Error(
                  'The Linux native RAW decoder is missing or invalid. Run npm run build:raw-native before building Irodori.',
                )
              await cp('vendor/native-raw/linux-x64', 'out/main/native-raw/linux-x64', {
                recursive: true,
              })
            }
            if (
              (process.platform === 'linux' && process.arch === 'x64') ||
              (process.platform === 'darwin' && process.arch === 'arm64')
            ) {
              if (!encoder)
                throw new Error(
                  'The native HDR codec is missing. Supply the pinned source archives and run npm run build:export-native before building Irodori.',
                )
              try {
                await nativeCpuExecutable(resolve('vendor'))
              } catch (cause) {
                throw new Error(
                  'The native HDR mask helper is missing or invalid. Run npm run build:cpu-native before building Irodori.',
                  { cause },
                )
              }
              await cp(
                `vendor/native-cpu-render/${process.platform}-${process.arch}`,
                `out/main/native-cpu-render/${process.platform}-${process.arch}`,
                {
                  recursive: true,
                },
              )
              execFileSync(process.execPath, ['scripts/build-heic.mjs'], { stdio: 'inherit' })
            }
            await cp('assets/app/depth-blur', 'out/main/depth-model', { recursive: true })
            await cp('assets/app/object-selection', 'out/main/object-selection-model', {
              recursive: true,
            })
            await cp('scripts/agent-hook.mjs', 'out/main/agent-hook.mjs')
            await mkdir('out/main/opencv', { recursive: true })
            await cp('vendor/opencv', 'out/main/opencv', { recursive: true })
            // The WASM runtime and notices are shared; ship only the validated host's native codec.
            const nativeCodecs = join(codecBundle, 'native')
            const selectedHost = encoder && dirname(encoder)
            await cp(codecBundle, 'out/main/ultrahdr', {
              recursive: true,
              filter: (source) => dirname(source) !== nativeCodecs || source === selectedHost,
            })
            await cp('vendor/merge-kernels', 'out/main/merge-kernels', { recursive: true })
          },
        },
      ],
      build: {
        rollupOptions: {
          external: ['webgpu', 'node-pty', 'onnxruntime-node'],
          input: {
            index: 'src/main/index.ts',
            'preview-worker': 'src/main/preview-worker.ts',
            'retouch-crop-worker': 'src/main/retouch/crop-worker.ts',
            'agent-worker': 'src/main/agent/worker.ts',
            'retouch-candidate-worker': 'src/main/retouch/candidate-worker.ts',
            'depth-worker': 'src/main/depth-blur/worker.ts',
            'object-selection-worker': 'src/main/object-selection/worker.ts',
            'mask-edge-worker': 'src/main/mask-edges/worker.ts',
            'clipping-coverage-worker': 'src/main/clipping-coverage/worker.ts',
            'editor-mcp': 'scripts/editor-mcp.mjs',
            'catalog-worker': 'src/main/catalog-worker.ts',
            'export-worker': 'src/main/export/worker.ts',
            'merge-worker': 'src/main/merge/worker.ts',
            'alignment-worker': 'src/main/merge/alignment-worker.ts',
            'hdr-diagnostic': 'src/main/hdr-diagnostic.ts',
          },
        },
      },
    },
    preload: {
      build: {
        rollupOptions: {
          input: {
            index: 'src/preload/index.ts',
            'hdr-diagnostic': 'src/preload/hdr-diagnostic.ts',
          },
          output: { format: 'cjs', entryFileNames: '[name].cjs' },
        },
      },
    },
    renderer: {
      build: {
        rollupOptions: {
          input: {
            index: 'src/renderer/index.html',
            'hdr-diagnostic': 'src/renderer/hdr-diagnostic.html',
          },
        },
      },
      html: { cspNonce: nonce },
      plugins: [
        react(),
        {
          name: 'irodori-development-csp',
          apply: 'serve',
          transformIndexHtml: {
            order: 'pre',
            handler: (html) =>
              html.replace("script-src 'self'", `script-src 'self' 'nonce-${nonce}'`),
          },
        },
      ],
      server: {
        host: '127.0.0.1',
        port: Number(process.env.IRODORI_DEV_PORT ?? 5173),
        strictPort: false,
      },
    },
  }
})
