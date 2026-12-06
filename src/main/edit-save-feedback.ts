import type { EditSaveFailure, EditSaveStatus } from '../shared/status-bar'
import { CatalogWriterFailure } from './catalog/writer'

/** Observe publication, not input drafts, previews, or workspace checkpoints. The
 * writer still owns all errors and recovery. No status IPC for ordinary fast saves. */
export class EditSaveFeedback {
  private attempt = 0
  private slowWrites = 0
  private failures = new Map<string, EditSaveFailure>()
  constructor(
    private filename: (photoId: string) => string,
    private changed: (status: EditSaveStatus) => void,
    private delay = 500,
  ) {}

  snapshot(): EditSaveStatus {
    return { saving: this.slowWrites > 0, failures: [...this.failures.values()] }
  }

  dismiss(attempt: number) {
    for (const [photoId, failure] of this.failures) {
      if (attempt !== failure.attempt) continue
      this.failures.delete(photoId)
      this.changed(this.snapshot())
      break
    }
  }

  async observe<T>(photoId: string, write: () => Promise<T>): Promise<T> {
    let slow = false
    let failed = false
    const timer = setTimeout(() => {
      slow = true
      this.slowWrites++
      this.changed(this.snapshot())
    }, this.delay)
    try {
      return await write()
    } catch (error) {
      failed = true
      // Another edit (even on this photo) doesn't replay the rejected one.
      this.failures.set(photoId, {
        photoId,
        attempt: ++this.attempt,
        filename: this.filename(photoId),
        reason: error instanceof Error ? error.message : String(error),
        unconfirmed: error instanceof CatalogWriterFailure,
      })
      throw error
    } finally {
      clearTimeout(timer)
      if (slow) this.slowWrites--
      if (failed || slow) this.changed(this.snapshot())
    }
  }
}
