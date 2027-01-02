import type { DesktopBuild } from './discovery/releases'
import type { ShutdownOutcome } from '../shutdown'

// Main-only capabilities. A signed v1 offer alone never authorizes replacement.
export const restartLifetime = 120_000
type Drained = (authorized: () => boolean) => Promise<void>

export interface Discovery {
  installed: string
  digest: string
  revision: number
  issuedAt: number
  expiresAt: number
}

export interface UpdateHandoff {
  idle(): boolean
  shutdown(drained: () => Promise<void>, authorized: () => boolean): Promise<ShutdownOutcome>
  retrySave(): Promise<boolean>
}

export interface VerifiedInstall {
  ready: boolean
  issuedAt: number
  expiresAt: number
  download(signal: AbortSignal, progress: (received: number) => void): Promise<boolean>
  discard(): Promise<void>
  /** Retire only a known, completed cache entry. Never infer restart consent. */
  expire?(): Promise<void>
  restart(
    idle: UpdateHandoff['idle'],
    shutdown: (drained: Drained) => Promise<ShutdownOutcome>,
    deadline: number,
  ): Promise<ShutdownOutcome>
}

export interface UpdateInstaller {
  healthy?(): Promise<void>
  needsRegistration?(): Promise<boolean>
  inspect(build: DesktopBuild, discovery: Discovery, signal: AbortSignal): Promise<VerifiedInstall>
}
