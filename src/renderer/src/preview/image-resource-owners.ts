import {
  validateManagedImageBytes,
  type ManagedImageBytes,
  type ResourceAdapterIdentity,
} from '../../../shared/resource-policy'

export interface ImageResourceOwner {
  release(): void
  /** Freeze live ownership before clearing fields; keep it charged until the real drain. */
  retire(drained: Promise<unknown>): void
}

/** Logical ownership upper bounds, independent of DOM membership and process RSS. */
export class ImageResourceOwners {
  private readonly owners = new Map<ImageResourceOwner, () => ManagedImageBytes>()
  private editor?: { owner: ImageResourceOwner; adapter: ResourceAdapterIdentity | null }
  get editorRaster() {
    return this.editor
  }
  register(
    read: () => ManagedImageBytes,
    editorAdapter?: ResourceAdapterIdentity | null,
  ): ImageResourceOwner {
    let released = false,
      retired = false
    const release = () => {
      if (released) return
      released = true
      this.owners.delete(owner)
      if (this.editor?.owner === owner) this.editor = undefined
    }
    const owner: ImageResourceOwner = {
      release,
      retire: (drained) => {
        if (released || retired) return
        const bytes = this.copy(read())
        retired = true
        if (this.editor?.owner === owner) this.editor = undefined
        this.owners.set(owner, () => bytes)
        void drained.then(release, release)
      },
    }
    this.owners.set(owner, read)
    if (editorAdapter !== undefined) this.editor = { owner, adapter: editorAdapter }
    return owner
  }
  snapshot(except?: ImageResourceOwner): ManagedImageBytes {
    let ramBytes = 0,
      vramBytes = 0
    for (const [owner, read] of this.owners) {
      if (owner === except) continue
      const bytes = this.copy(read())
      ramBytes += bytes.ramBytes
      vramBytes += bytes.vramBytes
    }
    return this.copy({ ramBytes, vramBytes })
  }
  private copy(bytes: ManagedImageBytes): ManagedImageBytes {
    validateManagedImageBytes(bytes)
    return Object.freeze({ ramBytes: bytes.ramBytes, vramBytes: bytes.vramBytes })
  }
}

export const imageResourceOwners = new ImageResourceOwners()
