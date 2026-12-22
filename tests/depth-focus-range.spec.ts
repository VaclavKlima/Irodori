import type { ElectronApplication, Locator, Page } from '@playwright/test'
import { build } from 'esbuild'
import { testUiMode } from '../scripts/test-ui-mode.mjs'
import { minimumAdjustmentWindow } from './adjustment-input.helpers'
import { activateButton } from './button.helpers'
import { depthPresentationInfo, observeDepthRequests } from './depth-blur-feedback.helpers'
import { expect, test } from './electron.fixture'
import { importPhotos } from './import.helpers'
import { captureWindow } from './window-capture.helpers'

const flamingos =
  'assets/tests/images/raster/wikimedia/object-selection/originals/Two_andeanflamingo_june2003_arp.jpg'

test('a late Depth Photo projection cannot carry a normal surface into a different owner', async ({
  irodori: { page },
}) => {
  // Isolate hook lifetime from Metal timing. The real two-wait gesture and
  // pixel checks live in masked-preview-confirmation-ui.
  await page.evaluate(() => document.body.append(document.createElement('iframe')))
  const frame = page.frames().find((f) => f.parentFrame() === page.mainFrame())!
  await frame.setContent('<div id="fixture"></div>')
  const bundle = await build({
    stdin: {
      resolveDir: process.cwd(),
      loader: 'tsx',
      contents: `
import {createRoot} from 'react-dom/client'
import {flushSync} from 'react-dom'
import {useDepthPhotoDraft} from './src/renderer/src/hooks/useDepthPhotoDraft'

window.exercise=async change=>{
  const pending=[], closed=[], draws=[]
  const root=createRoot(document.getElementById('fixture'))
  const identity='/library/one/linear'
  const main={current:{dataset:{quality:'normal',targetGeneration:'1',presentedSettingsRevision:'2',
    presentedSourceIdentity:identity,requestedSourceIdentity:identity}}}
  const draft={owner:'editor',draftId:'a',gridIdentity:'grid',generation:3,
    photoId:'one',expectedRevision:2,view:'photo',controls:{background:5}}
  const state={photoId:'one',revision:2,settings:{processing:'hdr-v1'}}
  const source={generation:3,edit:{base:'base',strokes:[]},geometry:{}}
  const parameters={}, target={generation:1}
  window.irodori={
    requestDepthBlurFrame:async(d,token)=>({photoId:d.photoId,settingsRevision:d.expectedRevision,
      requestId:token,linear:{hdr:{},url:'linear'}}),
    releaseFullPreview:async()=>{}
  }
  window.prepare=()=>new Promise(resolve=>{
    const index=pending.length
    pending.push(()=>resolve({close:()=>closed.push(index),draw:c=>draws.push(c.background)}))
  })
  function Fixture({next}){
    const d={...draft,...next.draft}
    const depth={draft:d,view:d.view,feedback:next.live&&{generation:3,controls:{background:42}}}
    const result=useDepthPhotoDraft(depth,next.source||source,next.parameters||parameters,
      next.state||state,next.target||target,true,!next.live,main)
    return <canvas ref={result.canvas} data-ready={result.ready} />
  }
  const render=next=>flushSync(()=>root.render(<Fixture next={next}/>))
  const tick=()=>new Promise(resolve=>setTimeout(resolve,0))
  render({})
  await tick()
  const next={
    control:{},
    map:{source:{...source,edit:{...source.edit,strokes:[{mode:'add'}]}}},
    grid:{draft:{gridIdentity:'other'}},
    target:{target:{generation:2}},
    tool:{draft:{view:'map'}},
    photo:{draft:{photoId:'two'},state:{...state,photoId:'two'}},
    revision:{draft:{expectedRevision:3},state:{...state,revision:3}},
    processing:{parameters:{exposureEv:1}},
    draft:{draft:{draftId:'b'}}
  }[change]
  render({...next,live:true})
  await tick()
  for(const resolve of pending.slice().reverse()) resolve()
  // Wait for React to consume the resolved promises, not a physical paint.
  await tick()
  render({...next,live:true})
  await tick()
  const canvas=document.querySelector('canvas')
  const result={ready:canvas.dataset.ready,stamp:!!canvas.dataset.depthDraft,
    draws,created:pending.length,closed:[...closed]}
  flushSync(()=>root.unmount())
  return result
}`,
    },
    plugins: [
      {
        name: 'defer-depth-photo',
        setup(b) {
          b.onResolve({ filter: /\/preview\/(depth-photo-draft|hdr-preview-resources)$/ }, () => ({
            path: 'projection',
            namespace: 'fixture',
          }))
          b.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({
            contents: `
export const prepareDepthPhoto=()=>window.prepare()
export const liveRendererImageBytes=()=>({ramBytes:0,vramBytes:0})`,
          }))
        },
      },
    ],
    bundle: true,
    jsx: 'automatic',
    write: false,
    format: 'iife',
  })
  await frame.evaluate(bundle.outputFiles[0].text)
  for (const change of [
    'control',
    'map',
    'grid',
    'target',
    'tool',
    'photo',
    'revision',
    'processing',
    'draft',
  ]) {
    const result = await frame.evaluate(
      (key) => (window as unknown as { exercise: (k: string) => Promise<unknown> }).exercise(key),
      change,
    )
    expect(result, change).toEqual(
      change === 'control'
        ? { ready: 'true', stamp: true, draws: [42], created: 1, closed: [] }
        : {
            ready: 'false',
            stamp: false,
            draws: [],
            created: change === 'tool' ? 1 : 2,
            closed: [0],
          },
    )
  }
})

async function openRange(app: ElectronApplication, page: Page) {
  await importPhotos(app, page, [flamingos], false, 'keyboard')
  await minimumAdjustmentWindow(app, page)
  await activateButton(page.getByRole('tab', { name: 'Blur', exact: true }))
  const panel = page.getByRole('region', { name: 'Depth Blur' })
  const button = (name: string) => panel.getByRole('button', { name, exact: true })
  await activateButton(button('Generate depth map'))
  const surface = page.getByTestId('depth-surface')
  await expect(surface).toHaveAttribute('data-ready', 'true', { timeout: 60_000 })
  test
    .info()
    .annotations.push({ type: 'presentation', description: await depthPresentationInfo(page) })
  const group = panel.getByRole('group', { name: 'Focus range' })
  const bar = group.getByTestId('depth-focus-bar')
  const far = group.getByRole('slider', { name: 'Far focus boundary' })
  const near = group.getByRole('slider', { name: 'Near focus boundary' })
  const farValue = group.getByRole('spinbutton', { name: 'Far value' })
  const nearValue = group.getByRole('spinbutton', { name: 'Near value' })
  const interval = group.getByTitle('Drag to move the focus range')
  const expectRange = async (lo: number, hi: number) => {
    await expect(far).toHaveAttribute('aria-valuenow', String(lo))
    await expect(near).toHaveAttribute('aria-valuenow', String(hi))
    await expect(farValue).toHaveValue(String(lo))
    await expect(nearValue).toHaveValue(String(hi))
    const track = (await bar.boundingBox())!
    const outline = (await interval.boundingBox())!
    expect(Math.abs(outline.x - track.x - (lo * track.width) / 100)).toBeLessThan(1)
    expect(Math.abs(outline.width - ((hi - lo) * track.width) / 100)).toBeLessThan(1)
  }
  return {
    panel,
    button,
    surface,
    group,
    bar,
    far,
    near,
    farValue,
    nearValue,
    interval,
    expectRange,
  }
}

test('drags both grips and the interval with local feedback and one photo refresh on release', async ({
  irodori: { app, page },
}, info) => {
  const { panel, button, surface, group, bar, far, near, interval, expectRange } = await openRange(
    app,
    page,
  )
  const background = panel.getByRole('spinbutton', { name: 'Background blur value' })
  await background.fill('80')
  await background.press('Enter')
  await activateButton(button('Photo'))
  await expect(surface).toHaveAttribute('data-depth-view', 'photo')
  await expect(surface).toHaveAttribute('data-ready', 'true', { timeout: 60_000 })
  const inspector = page.getByTestId('inspector-scroll')
  await inspector.evaluate((element) => {
    element.scrollTop = 0
  })
  const groupBox = (await group.boundingBox())!
  const inspectorBox = (await inspector.boundingBox())!
  const consoleBox = (await page.getByTestId('console-panel').boundingBox())!
  expect(groupBox.x).toBeGreaterThanOrEqual(inspectorBox.x)
  expect(groupBox.x + groupBox.width).toBeLessThanOrEqual(inspectorBox.x + inspectorBox.width)
  expect(groupBox.y).toBeGreaterThanOrEqual(inspectorBox.y)
  expect(groupBox.y + groupBox.height).toBeLessThanOrEqual(consoleBox.y)
  await expect(bar).toHaveCSS('height', '24px')
  await expectRange(40, 60)
  if (testUiMode() === 'foreground')
    await captureWindow(app, page, info.outputPath('depth-focus-at-1100x700.png'))

  const track = (await bar.boundingBox())!
  const start = async (owner: Locator) => {
    const box = (await owner.boundingBox())!
    const x = box.x + box.width / 2
    // At coincidence the two tabs must each win a real pointer hit.
    const y =
      owner === far
        ? track.y - 4
        : owner === near
          ? track.y + track.height + 4
          : track.y + track.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    return (delta: number) => page.mouse.move(x + (delta / 100) * track.width, y, { steps: 8 })
  }
  const requests = await observeDepthRequests(app)
  const counts = () =>
    requests.evaluate((r) => {
      const c = r.counts()
      return { controls: c.controls ?? 0, frames: c['depth:frame'] ?? 0 }
    })
  const main = page.getByTestId('main-preview')
  const original = await main.getAttribute('data-preview-request-id')
  try {
    await requests.evaluate((r) => r.arm(['controls']))
    const move = await start(interval)
    await move(8)
    await expectRange(48, 68)
    await move(15)
    await expectRange(55, 75)
    expect(await counts()).toEqual({ controls: 0, frames: 0 })
    await expect(main).toHaveAttribute('data-preview-request-id', original!)
    await page.mouse.up()
    await expect.poll(() => requests.evaluate((r) => r.held('controls'))).toBe(true)
    await expectRange(55, 75)
    expect(await counts()).toEqual({ controls: 1, frames: 0 })
    await requests.evaluate((r) => r.release('controls'))
    await expect.poll(counts).toEqual({ controls: 1, frames: 1 })
    await expect(main).not.toHaveAttribute('data-preview-request-id', original!)
    await expect(surface).toHaveAttribute('data-ready', 'true')

    const drag = async (owner: Locator, delta: number, lo: number, hi: number) => {
      const before = await counts()
      const move = await start(owner)
      await move(delta)
      await expectRange(lo, hi)
      expect(await counts()).toEqual(before)
      await page.mouse.up()
      await expect
        .poll(counts)
        .toEqual({ controls: before.controls + 1, frames: before.frames + 1 })
    }
    await drag(interval, 32, 80, 100)
    await drag(interval, -86, 0, 20)
    await drag(far, 32, 20, 20)
    await drag(near, 26, 20, 46)
    await drag(near, -33, 20, 20)
    await drag(far, -10, 10, 20)
    const before = await counts()
    const cancelled = await start(interval)
    await cancelled(18)
    await expectRange(28, 38)
    await page.keyboard.press('Escape')
    await page.mouse.up()
    await expectRange(10, 20)
    expect(await counts()).toEqual(before)
  } finally {
    await requests.evaluate((r) => r.close())
  }
})

test('edits focus by keyboard and number, follows a sampled photo depth, and applies one undoable pass', async ({
  irodori: { app, page },
}) => {
  const { button, surface, far, near, farValue, nearValue, expectRange } = await openRange(
    app,
    page,
  )
  const [photo] = (await page.evaluate(() => window.irodori.listPhotos())).photos
  const history = () => page.evaluate((id) => window.irodori.getEdits(id), photo.id)
  const baseline = await history()
  const requests = await observeDepthRequests(app)
  const count = () => requests.evaluate((r) => r.counts().controls ?? 0)
  try {
    await button('Overlay').focus()
    await page.keyboard.press('Tab')
    await expect(far).toBeFocused()
    await page.keyboard.down('ArrowLeft')
    await page.keyboard.down('ArrowLeft')
    await expectRange(38, 60)
    expect(await count()).toBe(0)
    await page.keyboard.up('ArrowLeft')
    await expect.poll(count).toBe(1)
    await expect(far).toHaveAttribute('aria-disabled', 'false')
    await page.keyboard.press('Tab')
    await expect(near).toBeFocused()
    await page.keyboard.down('ArrowUp')
    await expectRange(38, 61)
    await page.keyboard.press('Escape')
    await page.keyboard.up('ArrowUp')
    await expectRange(38, 60)
    expect(await count()).toBe(1)
    await near.press('Shift+ArrowRight')
    await expectRange(39, 61)
    await expect(near).toHaveAttribute('aria-disabled', 'false')
    await far.press('Shift+ArrowLeft')
    await expectRange(38, 60)
    await expect(farValue).toBeEditable()

    await farValue.fill('48.5')
    await farValue.press('Escape')
    await expectRange(38, 60)
    await farValue.fill('85')
    await expect(farValue).toHaveAttribute('aria-invalid', 'true')
    await farValue.press('Tab')
    await expectRange(38, 60)
    expect(await count()).toBe(3)
    await farValue.fill('40.5')
    await farValue.press('Enter')
    await expectRange(40.5, 60)
    await expect(nearValue).toBeEditable()
    await nearValue.fill('60.5')
    await nearValue.press('Tab')
    await expectRange(40.5, 60.5)
    await expect.poll(count).toBe(5)

    await activateButton(button('Photo'))
    await expect(surface).toHaveAttribute('data-depth-view', 'photo')
    await expect(surface).toHaveAttribute('data-ready', 'true')
    await activateButton(button('Click to focus'))
    await surface.click()
    await expect.poll(() => requests.evaluate((r) => r.counts().focus ?? 0)).toBe(1)
    await expect(far).not.toHaveAttribute('aria-valuenow', '40.5')
    const draft = await page.evaluate(
      (s) => window.irodori.openDepthBlur(s.photoId, s.revision, crypto.randomUUID()),
      baseline,
    )
    expect(draft.controls.near - draft.controls.far).toBe(20)
    await expectRange(draft.controls.far, draft.controls.near)
    expect((await history()).revision).toBe(baseline.revision)
    await activateButton(button('Apply'))
    await expect(button('Edit depth map')).toBeVisible()
    const saved = await history()
    expect(saved.revision).toBe(baseline.revision + 1)
    expect(saved.settings.depthBlur?.controls).toEqual(draft.controls)
    const undone = await page.evaluate((s) => window.irodori.undoEdit(s.photoId, s.revision), saved)
    expect(undone.settings.depthBlur).toBeUndefined()
  } finally {
    await requests.evaluate((r) => r.close())
  }
})
