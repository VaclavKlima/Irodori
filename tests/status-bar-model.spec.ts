import { expect, test } from '@playwright/test'
import { EditSaveFeedback } from '../src/main/edit-save-feedback'
import { CatalogWriterFailure } from '../src/main/catalog/writer'
import { ownedProcesses, PerformanceSampler } from '../src/main/performance-sample'
import type { EditSaveStatus } from '../src/shared/status-bar'

test('samples only Irodori and live descendants; excludes other apps and the sampler itself', async () => {
  const tree = (time: string) =>
    ownedProcesses(
      `9 2 3:00.00 4096 Fri Dec 4 08:00:00 2026
     12 9 2:30.00 2048 Fri Dec 4 08:01:00 2026
     13 12 ${time} 1024 Fri Dec 4 08:02:00 2026
     14 9 0:00.05 64 Fri Dec 4 08:03:00 2026
     21 2 2-03:00:00 32768 Fri Dec 4 08:00:00 2026`,
      9,
      14,
    )
  let at = 0,
    calls = 0
  const sampler = new PerformanceSampler(
    async () => tree(++calls === 1 ? '00:01:00' : '00:01:03'),
    () => at,
  )
  expect(calls).toBe(0)
  const first = sampler.sample()
  expect(sampler.sample()).toBe(first)
  expect(await first).toEqual({ processCount: 3, residentBytes: 7168 * 1024, cpuPercent: null })
  at = 700
  await sampler.sample()
  expect(calls).toBe(1)
  at = 2000
  expect((await sampler.sample()).cpuPercent).toBe(150)
  at = 20000
  expect((await sampler.sample()).cpuPercent).toBeNull()
  expect(() => ownedProcesses('9 1 0:00.00 100 start', 10)).toThrow('unavailable')
})

test('a recycled PID cannot donate another process’s accumulated CPU time', async () => {
  let at = 0
  const sampler = new PerformanceSampler(
    async () =>
      ownedProcesses(
        `9 2 0:00.00 1 start\n12 9 ${at ? '03:00.00 4 new\n13 9 0:00.50 1 child' : '00:01.00 2 old'}`,
        9,
      ),
    () => at,
  )
  await sampler.sample()
  at = 2000
  expect(await sampler.sample()).toEqual({ cpuPercent: 25, processCount: 3, residentBytes: 6144 })
})

test('fast publications are silent; a slow write reports saving only until it settles', async () => {
  const events: EditSaveStatus[] = []
  const saves = new EditSaveFeedback(
    (id) => id,
    (status) => events.push(status),
    5,
  )
  expect(await saves.observe('photo', async () => 1)).toBe(1)
  expect(events).toEqual([])
  let release!: () => void
  const write = saves.observe('photo', () => new Promise<void>((resolve) => (release = resolve)))
  try {
    await expect.poll(() => saves.snapshot().saving).toBe(true)
  } finally {
    release()
    await write
  }
  expect(events).toEqual([
    { saving: true, failures: [] },
    { saving: false, failures: [] },
  ])
})

test('failures retain the photo and reason until acknowledged; a lost acknowledgement is not a rejected save', async () => {
  const saves = new EditSaveFeedback(
    (id) => `${id}.jpg`,
    () => {},
  )
  const fail = (id: string, reason: Error) =>
    saves.observe(id, async () => {
      throw reason
    })
  await expect(fail('first', new Error('Read-only folder'))).rejects.toThrow('Read-only')
  const first = saves.snapshot().failures[0]
  expect(first).toMatchObject({
    photoId: 'first',
    filename: 'first.jpg',
    reason: 'Read-only folder',
    unconfirmed: false,
  })
  await expect(fail('first', new Error('Disconnected'))).rejects.toThrow()
  await expect(fail('second', new CatalogWriterFailure('Acknowledgement lost'))).rejects.toThrow()
  await saves.observe('first', async () => 1)
  saves.dismiss(first.attempt)
  const failures = saves.snapshot().failures
  expect(failures.map((f) => [f.filename, f.unconfirmed])).toEqual([
    ['first.jpg', false],
    ['second.jpg', true],
  ])
  for (const failure of failures) saves.dismiss(failure.attempt)
  expect(saves.snapshot()).toEqual({ saving: false, failures: [] })
})
