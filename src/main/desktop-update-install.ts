import type { DesktopBuild } from './desktop-releases'
import type { ShutdownOutcome } from './shutdown'

// Main-only capabilities. Only the isolated test launcher supplies an installer;
// a signed v1 offer alone never authorizes replacement.
type Drained = () => Promise<void>

export interface UpdateHandoff {
  idle(): boolean
  shutdown(drained: Drained, authorized: () => boolean): Promise<ShutdownOutcome>
  retrySave(): Promise<boolean>
}

export interface VerifiedInstall {
  ready: boolean
  issuedAt: number
  expiresAt: number
  download(signal: AbortSignal, progress: (received: number) => void): Promise<boolean>
  discard(): Promise<void>
  restart(
    idle: UpdateHandoff['idle'],
    shutdown: (drained: Drained) => Promise<ShutdownOutcome>,
  ): Promise<ShutdownOutcome>
}

export interface UpdateInstaller {
  healthy?(): Promise<void>
  inspect(build: DesktopBuild, discovery: string): Promise<VerifiedInstall>
}
