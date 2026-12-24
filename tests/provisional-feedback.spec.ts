import { expect, test } from '@playwright/test'
import { fitPaint } from './fit-paint.helpers'
import { nativeDelivery, provisionalFeedback } from './provisional-feedback.helpers'

test('a native delivery barrier holds every completed request without delaying dispatch or cancellation', async () => {
  const gate = nativeDelivery()
  const dispatched: number[] = []
  const delivered: number[] = []
  const submit = (value: number) =>
    gate
      .deliver(async () => {
        dispatched.push(value)
        return value
      })
      .then((v) => delivered.push(v))
  const pending = [submit(1), submit(2)]
  try {
    await expect(
      gate.deliver(async () => {
        throw Error('cancelled')
      }),
    ).rejects.toThrow('cancelled')
    expect(dispatched).toEqual([1, 2])
    expect(gate.held()).toBe(2)
    expect(delivered).toEqual([])
  } finally {
    gate.open()
    await Promise.all(pending)
  }
  expect(delivered).toEqual([1, 2])
  expect(gate.held()).toBe(0)
})

test('a second native reply, replacement Fit and repeated input are distinct from the final draft', () => {
  const phase = {
    photo: 'B',
    generation: '7',
    revision: 2,
    released: true,
    cancelled: false,
    interrupted: false,
  }
  const frame = {
    element: {},
    source: 'B',
    generation: '7',
    revision: '3',
    serial: '9',
    geometry: '100x75',
    completed: true,
    via: 'native',
  }
  const events = [
    { value: 1, at: 0 },
    { value: 2, at: 1 },
    { value: 1, at: 2 },
  ]
  const { same } = fitPaint()
  for (const via of ['native', 'interactive-fit']) {
    const probe = provisionalFeedback()
    for (const at of [3, 4]) probe.sample(at, events, [{ ...frame, via }], undefined, phase, same)
    expect(probe.draftReady(events)).toBe(false)
    expect(probe.read(5)).toMatchObject({
      normal: via === 'native' ? 4 : undefined,
      replacement: via === 'native' ? undefined : 4,
    })
  }
  const draft = { source: 'B', generation: '7', revision: 2, serial: 1, value: 1 }
  const probe = provisionalFeedback()
  probe.sample(3, events, [], draft, { ...phase, released: false }, same)
  expect(probe.draftReady(events)).toBe(false)
  probe.sample(4, events, [], { ...draft, serial: 3 }, phase, same)
  expect(probe.draftReady(events)).toBe(true)
  expect(events[0]).toMatchObject({ paint: 3, serial: 1 })
  expect(events[2]).toMatchObject({ paint: 4, serial: 3 })
  probe.sample(5, events, [], draft, phase, same)
  probe.sample(6, events, [frame, { ...frame, revision: '2' }], undefined, phase, same)
  expect(probe.read(7)).toMatchObject({ stale: 0, rollback: 2, blank: 0 })
})

test('wrong surfaces cannot hide behind valid ones; hidden-only samples are gaps, not edits', () => {
  const phase = {
    photo: 'B',
    generation: '7',
    revision: 2,
    released: true,
    cancelled: false,
    interrupted: false,
  }
  const frame = {
    element: {},
    source: 'B',
    generation: '7',
    revision: '2',
    serial: '9',
    geometry: '100x75',
    completed: true,
    via: 'gpu',
  }
  const wrong = { ...frame, source: 'C' }
  const draft = { source: 'B', generation: '7', revision: 2, serial: 1, value: 1 }
  const events = [{ value: 1, at: 0 }]
  const { same } = fitPaint()
  const probe = provisionalFeedback()
  probe.sample(3, events, [wrong], undefined, phase, same)
  probe.sample(4, events, [frame, wrong], draft, phase, same)
  probe.sample(5, events, [{ ...frame, generation: '6' }], undefined, phase, same)
  probe.sample(6, events, [{ ...frame, revision: '1' }], undefined, phase, same)
  probe.sample(7, events, [], undefined, phase, same)
  probe.sample(12, events, [], undefined, phase, same)
  const switching = { ...phase, interrupted: true, switchTo: 'C' }
  probe.sample(18, events, [wrong], undefined, switching, same)
  probe.sample(19, events, [wrong], draft, switching, same)
  probe.sample(20, events, [frame], draft, { ...phase, cancelled: true }, same)
  expect(probe.draftReady(events)).toBe(false)
  expect(probe.read(21)).toMatchObject({
    stale: 6,
    rollback: 0,
    blank: 2,
    blankMs: 11,
    maxBlankMs: 11,
  })
})
