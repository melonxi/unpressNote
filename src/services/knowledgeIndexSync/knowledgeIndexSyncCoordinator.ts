export type KnowledgeIndexOperation = 'upsert' | 'remove'
export type KnowledgeIndexSyncPhase =
  | 'pending'
  | 'indexing'
  | 'removing'
  | 'ready'
  | 'removed'
  | 'failed'

export interface KnowledgeIndexSyncJob {
  noteId: string
  requestId: string
  reason: string
  requestedAt: string
  attempts: number
  sourceRevision: string | null
}

export interface KnowledgeIndexSyncStatus {
  noteId: string
  phase: KnowledgeIndexSyncPhase
  operation: KnowledgeIndexOperation | null
  reason: string
  attempts: number
  updatedAt: string
  sourceRevision: string | null
  indexRevision: string | null
  error?: string
}

export interface KnowledgeIndexSyncPersistence {
  load(): KnowledgeIndexSyncJob[]
  save(jobs: KnowledgeIndexSyncJob[]): void
}

interface KnowledgeIndexSyncDependencies {
  resolveOperation(noteId: string): KnowledgeIndexOperation | Promise<KnowledgeIndexOperation>
  getSourceRevision?(noteId: string): string | null
  upsert(noteId: string, sourceRevision: string | null): Promise<void>
  remove(noteId: string): Promise<void>
  persistence: KnowledgeIndexSyncPersistence
  onStatus?(status: KnowledgeIndexSyncStatus): void
  debounceMs?: number
  retryBaseMs?: number
  maxAutomaticAttempts?: number
  now?: () => Date
}

interface ScheduleOptions {
  immediate?: boolean
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function normalizeSyncJob(value: unknown): KnowledgeIndexSyncJob | null {
  if (!value || typeof value !== 'object') return null
  const job = value as Partial<KnowledgeIndexSyncJob>
  if (!(
    typeof job.noteId === 'string'
    && job.noteId.length > 0
    && typeof job.requestId === 'string'
    && job.requestId.length > 0
    && typeof job.reason === 'string'
    && typeof job.requestedAt === 'string'
    && Number.isInteger(job.attempts)
    && Number(job.attempts) >= 0
  )) return null
  return {
    noteId: job.noteId,
    requestId: job.requestId,
    reason: job.reason,
    requestedAt: job.requestedAt,
    attempts: Number(job.attempts),
    // Jobs persisted by P0-1 did not carry a revision. Resume them
    // conservatively and resolve the current revision before indexing.
    sourceRevision: typeof job.sourceRevision === 'string' ? job.sourceRevision : null,
  }
}

export function createLocalStorageKnowledgeIndexSyncPersistence(
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>,
  key = 'knowledge-index-sync-jobs-v1',
): KnowledgeIndexSyncPersistence {
  return {
    load(): KnowledgeIndexSyncJob[] {
      try {
        const serialized = storage.getItem(key)
        if (!serialized) return []
        const parsed: unknown = JSON.parse(serialized)
        return Array.isArray(parsed)
          ? parsed.map(normalizeSyncJob).filter((job): job is KnowledgeIndexSyncJob => Boolean(job))
          : []
      } catch (error) {
        console.error('[knowledge-index-sync] failed to load pending jobs:', error)
        return []
      }
    },
    save(jobs: KnowledgeIndexSyncJob[]): void {
      try {
        if (jobs.length === 0) {
          storage.removeItem(key)
          return
        }
        storage.setItem(key, JSON.stringify(jobs))
      } catch (error) {
        console.error('[knowledge-index-sync] failed to persist pending jobs:', error)
      }
    },
  }
}

/**
 * Serializes RAG writes, coalesces editor updates per note, and retains failed
 * work so it can be resumed after the renderer restarts.
 */
export class KnowledgeIndexSyncCoordinator {
  private readonly resolveOperation: KnowledgeIndexSyncDependencies['resolveOperation']
  private readonly getSourceRevision: NonNullable<KnowledgeIndexSyncDependencies['getSourceRevision']>
  private readonly upsert: KnowledgeIndexSyncDependencies['upsert']
  private readonly remove: KnowledgeIndexSyncDependencies['remove']
  private readonly persistence: KnowledgeIndexSyncPersistence
  private readonly onStatus: NonNullable<KnowledgeIndexSyncDependencies['onStatus']>
  private readonly debounceMs: number
  private readonly retryBaseMs: number
  private readonly maxAutomaticAttempts: number
  private readonly now: () => Date

  private readonly pendingJobs = new Map<string, KnowledgeIndexSyncJob>()
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>()
  private executionTail: Promise<void> = Promise.resolve()
  private requestSequence = 0
  private disposed = false

  constructor({
    resolveOperation,
    getSourceRevision = () => null,
    upsert,
    remove,
    persistence,
    onStatus = () => {},
    debounceMs = 800,
    retryBaseMs = 1_000,
    maxAutomaticAttempts = 3,
    now = () => new Date(),
  }: KnowledgeIndexSyncDependencies) {
    this.resolveOperation = resolveOperation
    this.getSourceRevision = getSourceRevision
    this.upsert = upsert
    this.remove = remove
    this.persistence = persistence
    this.onStatus = onStatus
    this.debounceMs = Math.max(0, debounceMs)
    this.retryBaseMs = Math.max(0, retryBaseMs)
    this.maxAutomaticAttempts = Math.max(1, maxAutomaticAttempts)
    this.now = now

    for (const job of persistence.load()) {
      this.pendingJobs.set(job.noteId, job)
    }
  }

  getPendingJobs(): KnowledgeIndexSyncJob[] {
    return [...this.pendingJobs.values()].map((job) => ({ ...job }))
  }

  schedule(noteId: string, reason: string, { immediate = false }: ScheduleOptions = {}): Promise<void> | void {
    if (this.disposed) return
    const job = this.createJob(noteId, reason)
    this.replacePendingJob(job)
    if (immediate) return this.execute(job)
    this.arm(job, this.debounceMs)
  }

  async syncNow(noteId: string, reason: string): Promise<void> {
    await this.schedule(noteId, reason, { immediate: true })
  }

  async flush(noteId: string): Promise<void> {
    const job = this.pendingJobs.get(noteId)
    if (!job) return
    this.clearTimer(noteId)
    await this.execute(job)
  }

  async resumePending(): Promise<void> {
    const jobs = this.getPendingJobs()
    for (const job of jobs) {
      try {
        await this.execute(job)
      } catch (error) {
        console.error(`[knowledge-index-sync] failed to resume ${job.noteId}:`, error)
      }
    }
  }

  async waitForIdle(): Promise<void> {
    await this.executionTail
  }

  dispose(): void {
    this.disposed = true
    for (const timer of this.timers.values()) clearTimeout(timer)
    this.timers.clear()
  }

  private createJob(noteId: string, reason: string): KnowledgeIndexSyncJob {
    if (!noteId) throw new Error('Knowledge index sync requires a noteId')
    this.requestSequence += 1
    const timestamp = this.now().toISOString()
    return {
      noteId,
      requestId: `${timestamp}:${this.requestSequence}`,
      reason,
      requestedAt: timestamp,
      attempts: 0,
      sourceRevision: this.getSourceRevision(noteId),
    }
  }

  private replacePendingJob(job: KnowledgeIndexSyncJob): void {
    this.clearTimer(job.noteId)
    this.pendingJobs.set(job.noteId, job)
    this.persist()
    this.emit(job, 'pending', null)
  }

  private arm(job: KnowledgeIndexSyncJob, delayMs: number): void {
    this.clearTimer(job.noteId)
    const timer = setTimeout(() => {
      this.timers.delete(job.noteId)
      void this.execute(job).catch((error) => {
        console.error(`[knowledge-index-sync] ${job.noteId} failed:`, error)
      })
    }, Math.max(0, delayMs))
    this.timers.set(job.noteId, timer)
  }

  private execute(job: KnowledgeIndexSyncJob): Promise<void> {
    this.clearTimer(job.noteId)
    const execution = this.executionTail
      .catch(() => {})
      .then(async () => {
        const current = this.pendingJobs.get(job.noteId)
        if (!current || current.requestId !== job.requestId) return

        const operation = await this.resolveOperation(job.noteId)
        const sourceRevision = operation === 'upsert'
          ? this.getSourceRevision(job.noteId)
          : null
        const executableJob = sourceRevision === current.sourceRevision
          ? current
          : { ...current, sourceRevision }
        if (executableJob !== current) {
          this.pendingJobs.set(job.noteId, executableJob)
          this.persist()
        }
        this.emit(executableJob, operation === 'upsert' ? 'indexing' : 'removing', operation)

        try {
          if (operation === 'upsert') await this.upsert(job.noteId, executableJob.sourceRevision)
          else await this.remove(job.noteId)

          const latest = this.pendingJobs.get(job.noteId)
          if (latest?.requestId === job.requestId) {
            const latestSourceRevision = operation === 'upsert'
              ? this.getSourceRevision(job.noteId)
              : null
            if (operation === 'upsert' && latestSourceRevision !== executableJob.sourceRevision) {
              const replacement = this.createJob(job.noteId, 'source-changed-during-index')
              this.replacePendingJob(replacement)
              this.arm(replacement, 0)
              return
            }
            this.pendingJobs.delete(job.noteId)
            this.persist()
            this.emit(
              executableJob,
              operation === 'upsert' ? 'ready' : 'removed',
              operation,
            )
          }
        } catch (error) {
          const latest = this.pendingJobs.get(job.noteId)
          if (latest?.requestId === job.requestId) {
            const failedJob = { ...latest, attempts: latest.attempts + 1 }
            this.pendingJobs.set(job.noteId, failedJob)
            this.persist()
            this.emit(failedJob, 'failed', operation, errorMessage(error))

            if (!this.disposed && failedJob.attempts < this.maxAutomaticAttempts) {
              const retryDelay = this.retryBaseMs * (2 ** (failedJob.attempts - 1))
              this.arm(failedJob, retryDelay)
            }
          }
          throw error
        }
      })

    this.executionTail = execution.catch(() => {})
    return execution
  }

  private emit(
    job: KnowledgeIndexSyncJob,
    phase: KnowledgeIndexSyncPhase,
    operation: KnowledgeIndexOperation | null,
    error?: string,
  ): void {
    this.onStatus({
      noteId: job.noteId,
      phase,
      operation,
      reason: job.reason,
      attempts: job.attempts,
      updatedAt: this.now().toISOString(),
      sourceRevision: job.sourceRevision,
      indexRevision: phase === 'ready' ? job.sourceRevision : null,
      ...(error ? { error } : {}),
    })
  }

  private clearTimer(noteId: string): void {
    const timer = this.timers.get(noteId)
    if (timer) clearTimeout(timer)
    this.timers.delete(noteId)
  }

  private persist(): void {
    this.persistence.save(this.getPendingJobs())
  }
}
