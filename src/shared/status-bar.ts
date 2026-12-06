export interface PerformanceSample {
  /** 100% is one logical core. Null until two recent samples are available. */
  cpuPercent: number | null
  /** Sum of resident sizes, not a unique physical-memory footprint. */
  residentBytes: number
  processCount: number
}

export interface EditSaveFailure {
  attempt: number
  photoId: string
  filename: string
  reason: string
  unconfirmed: boolean
}

export interface EditSaveStatus {
  saving: boolean
  failures: EditSaveFailure[]
}
