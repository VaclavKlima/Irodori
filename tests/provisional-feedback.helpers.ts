// These factories also run inside isolated Electron and Chromium worlds. Keep
// their dependencies local so deterministic controls exercise the same logic.
export function nativeDelivery() {
  let release!: () => void
  const ready = new Promise<void>((done) => {
    release = done
  })
  let held = 0
  let open = false
  return {
    async deliver<T>(submit: () => Promise<T>): Promise<T> {
      // Start every request immediately. In particular a replacement must
      // still be able to cancel the previous worker, and errors must escape.
      const result = await submit()
      if (!open) {
        held++
        try {
          await ready
        } finally {
          held--
        }
      }
      return result
    },
    held: () => held,
    open() {
      open = true
      release()
    },
  }
}

interface Receipt {
  element: object
  source: string
  generation: string
  serial: string
  revision: string
  geometry: string
  completed: boolean
  via?: string
}

export interface TrustedPoint {
  at: number
  value: number
  serial?: number
  paint?: number
}

export interface DraftReceipt {
  source: string
  generation: string
  revision: number
  serial: number
  value?: number
}

export interface Destination {
  source: string
  revision: number
  generation: string
  geometry: string
}

/** Match a completed draft by its input occurrence, never by a search for
 * the first/last equal value. One fresh selection per trusted gesture. */
export function provisionalFeedback() {
  let replacement: number | undefined
  let normal: number | undefined
  let latest = 0
  let rollback = 0
  let stale = 0
  let blank = 0
  let arrived = false
  let renewedBlanks = 0
  let previous: Receipt | undefined
  let gap: number | undefined
  let blankMs = 0
  let maxBlankMs = 0
  const closeGap = (at: number) => {
    if (gap === undefined) return
    const duration = at - gap
    blankMs += duration
    maxBlankMs = Math.max(maxBlankMs, duration)
    gap = undefined
  }
  const sample = (
    at: number,
    events: TrustedPoint[],
    frames: Receipt[],
    draft: DraftReceipt | undefined,
    phase: {
      photo: string
      generation: string
      revision: number
      released: boolean
      cancelled: boolean
      interrupted: boolean
      destination?: Destination
      external?: boolean
    },
    same: (a: Receipt, b: Receipt) => boolean,
  ) => {
    const final = events.at(-1)
    const { photo, generation, revision, released, cancelled, interrupted } = phase
    const committed = released && !cancelled
    const shown = !!final && final.paint !== undefined
    const settled = shown || normal !== undefined || replacement !== undefined
    let wrong = false
    let reverted = false
    let current: Receipt | undefined
    // A switch may briefly show the outgoing frame or no frame, but
    // that exception ends on the first *completed* destination draw.
    // A destination layer never bypasses revision/target/grid checks.
    const destination = phase.destination
    if (destination) {
      const matches = (f: Receipt) =>
        f.source === destination.source &&
        f.revision === String(destination.revision) &&
        f.generation === destination.generation &&
        f.geometry === destination.geometry &&
        f.completed &&
        Number(f.serial) > 0
      const incoming = frames.some(matches)
      const switched = destination.source !== photo
      if (arrived && !frames.length && !draft) {
        blank++
        renewedBlanks++
        gap ??= at
      } else closeGap(at)
      if (
        draft ||
        frames.some((f) =>
          incoming || arrived || (switched && f.source === destination.source)
            ? !matches(f)
            : f.source !== photo ||
              f.generation !== generation ||
              ![revision, revision + 1].includes(Number(f.revision)),
        )
      )
        stale++
      arrived ||= incoming
      return
    }
    // Sample *all* layers. Even one wrong frame behind a correct receipt
    // is an unauthorized presentation, not an ordinary cache hit or gap.
    for (const f of frames) {
      if (f.source !== photo || f.generation !== generation) {
        wrong = true
      } else if (f.revision === String(revision)) {
        if (committed && settled && !interrupted) reverted = true
      } else if (committed && f.revision === String(revision + 1)) {
        if (f.completed && Number(f.serial) > 0) current = f
      } else if (!phase.external || f.revision !== String(revision + 2)) {
        wrong = true
      }
    }
    let point: TrustedPoint | undefined
    if (draft) {
      const event = events[draft.serial - 1]
      if (
        interrupted ||
        (released && cancelled) ||
        !Number.isSafeInteger(draft.serial) ||
        !event ||
        event.value !== draft.value ||
        draft.source !== photo ||
        draft.revision !== revision ||
        draft.generation !== generation
      ) {
        wrong = true
      } else if (
        draft.serial < latest ||
        normal !== undefined ||
        replacement !== undefined ||
        (committed && event !== final && event.paint === undefined)
      ) {
        reverted = true
      } else {
        point = event
      }
    }
    if (wrong) stale++
    if (reverted) rollback++
    if (!draft && !frames.length && !interrupted) {
      blank++
      gap ??= at
    } else closeGap(at)
    if (wrong || reverted || interrupted) {
      previous = undefined
      return
    }
    if (current && previous && same(current, previous)) {
      if (current.via === 'native') normal ??= at
      else replacement ??= at
    }
    previous = current
    if (point && draft && point.paint === undefined) {
      point.paint = at
      point.serial = latest = draft.serial
    }
    return point
  }
  return {
    sample,
    draftReady: (events: TrustedPoint[]) =>
      events.length > 0 &&
      events.at(-1)?.serial === events.length &&
      Number.isFinite(events.at(-1)?.paint),
    read: (at: number) => {
      closeGap(at)
      return {
        stale,
        rollback,
        blank,
        blankMs,
        maxBlankMs,
        replacement,
        normal,
        arrived,
        renewedBlanks,
      }
    },
  }
}
