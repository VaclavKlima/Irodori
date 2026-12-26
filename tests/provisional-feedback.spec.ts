import { expect, test } from '@playwright/test'
import { fitPaint } from './fit-paint.helpers'
import { nativeDelivery, provisionalFeedback } from './provisional-feedback.helpers'
import { directionalResponses, preparedFeedback } from './prepared-feedback.helpers'

test('prepared feedback rejects frozen, mismatched and late changes; no held frames required', () => {
  const inputs = [1, 2, 1, 0, 1, 2].map((ev, i) => ({ ev, at: 10 * i }))
  const counts = () => directionalResponses(inputs, 60).map((s) => s.count)
  const probe = preparedFeedback()
  const draw = (serial: number) => ({
    serial,
    value: inputs[serial - 1].ev,
    graphSerial: serial,
    graph: `g${serial}`,
    image: `p${serial}`,
    authorized: true,
  })
  expect(counts()).toEqual([0, 0, 0])
  probe.sample(inputs, 1, false, { ...draw(1), graphSerial: 2 })
  probe.sample(inputs, 11, false, { ...draw(2), authorized: false })
  probe.sample(inputs, 21, false, draw(1))
  probe.sample(inputs, 23, false, { ...draw(3), image: 'p1' })
  probe.sample(inputs, 31, false, { ...draw(4), graph: 'g1' })
  probe.sample(inputs, 61, true, draw(6))
  expect(counts()).toEqual([0, 0, 0])
  expect(probe.read()).toMatchObject({ stale: 1, postRelease: 1 })
  const live = preparedFeedback()
  for (let i = 0; i < inputs.length; i++) live.sample(inputs, i * 10 + 3, false, draw(i + 1))
  expect(counts()).toEqual([2, 2, 2])
  expect(live.read()).toEqual({ held: 0, stale: 0, postRelease: 0 })
  live.sample(inputs, 59, false, draw(3))
  expect(live.read().stale).toBe(1)
})

for (const fault of [
  'frozen',
  'same pixels',
  'stale graph',
  'wrong occurrence',
  'post-release',
  'none',
] as const) {
  test(`directional acceptance independently checks ${fault}`, () => {
    const inputs = [1, 2, 1, -1, 1, 2].map((ev, i) => ({ ev, at: 10 * i }))
    const probe = preparedFeedback()
    for (const [i, p] of inputs.entries()) {
      if (fault === 'frozen') continue
      probe.sample(inputs, p.at + 1, fault === 'post-release', {
        authorized: true,
        serial: fault === 'wrong occurrence' ? 1 : i + 1,
        value: p.ev,
        graphSerial: i + 1,
        graph: fault === 'stale graph' ? 'unchanged' : `graph:${p.ev}`,
        image: fault === 'same pixels' ? 'frozen' : `image:${p.ev}`,
      })
    }
    const segments = directionalResponses(inputs, 60)
    const accepted =
      segments.length === 3 && segments.every((s) => s.count > 0) && !probe.read().stale
    expect(accepted).toBe(fault === 'none')
    if (fault === 'frozen') expect(segments.every((s) => s.firstMs === null)).toBe(true)
    if (fault === 'none') expect(probe.read().held).toBe(0)
  })
}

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
  const switching = {
    ...phase,
    interrupted: true,
    destination: {
      source: 'C',
      generation: '7',
      revision: 2,
      geometry: '100x75',
    },
  }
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

test('destination settlement ends the switch exemption for every visible layer', () => {
  const observer = provisionalFeedback()
  const frame = {
    source: 'jpeg',
    revision: '4',
    generation: '9',
    serial: '5',
    geometry: '600:400:1200:800:2',
    element: {},
    completed: true,
  }
  const phase = {
    photo: 'raw',
    revision: 2,
    generation: '9',
    interrupted: true,
    released: true,
    cancelled: false,
    destination: { ...frame, revision: 4 },
  }
  const raw = { ...frame, source: 'raw', revision: '2' }
  const send = (at: number, ...frames: (typeof frame)[]) =>
    observer.sample(at, [], frames, undefined, phase, fitPaint().same)
  send(1, raw)
  send(2)
  send(3, frame)
  send(4, frame)
  expect(observer.read(4)).toMatchObject({ arrived: true, stale: 0, blank: 0 })
  send(5, raw)
  send(6, frame, raw)
  send(7, { ...frame, generation: '8' })
  send(8, { ...frame, revision: '3' })
  send(9, frame, { ...frame, geometry: 'stretched' })
  send(10)
  send(11)
  send(12)
  send(13, frame)
  expect(observer.read(13)).toMatchObject({ stale: 5, blank: 3, blankMs: 3 })
})
