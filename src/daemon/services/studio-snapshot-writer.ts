"use strict";

const { performance } = require("node:perf_hooks");
const { writeStudioProjectStateAsync } = require("../project");

function cloneSnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== "object") {
    return null;
  }
  return structuredClone(snapshot);
}

class StudioSnapshotWriter {
  pendingWrites: Map<string, any>;
  app: any;
  logSync: (event: string, details?: Record<string, unknown>) => void;
  initialStudioSyncReason: string;
  writeProjectStateAsync: (project: any, snapshot: any, options?: any) => Promise<any[]>;

  constructor(options: {
    app: any;
    logSync: (event: string, details?: Record<string, unknown>) => void;
    initialStudioSyncReason: string;
    writeProjectStateAsync?: (project: any, snapshot: any, options?: any) => Promise<any[]>;
  }) {
    this.app = options.app;
    this.logSync = options.logSync;
    this.initialStudioSyncReason = options.initialStudioSyncReason;
    this.writeProjectStateAsync = options.writeProjectStateAsync || writeStudioProjectStateAsync;
    this.pendingWrites = new Map();
  }

  mergeReason(existingReason: string | null | undefined, nextReason: string): string {
    if (existingReason === this.initialStudioSyncReason || nextReason === this.initialStudioSyncReason) {
      return this.initialStudioSyncReason;
    }
    if (existingReason === "manual" || nextReason === "manual") {
      return "manual";
    }
    return nextReason;
  }

  captureRevision(session, reason: string, writeNow: boolean, revisionNumber: number, queuedAt?: number) {
    const now = Date.now();
    return {
      reason,
      snapshot: cloneSnapshot(session.lastStudioSnapshot),
      snapshotHash: session.lastStudioHash || null,
      writeNow: Boolean(writeNow),
      queuedAt: queuedAt ?? now,
      updatedAt: now,
      revision: revisionNumber
    };
  }

  schedule(session, reason, writeNow) {
    const sessionId = session.id;
    const existing = this.pendingWrites.get(sessionId);

    if (existing) {
      const nextRevisionNumber = (existing.revision || 0) + 1;
      existing.revision = nextRevisionNumber;

      if (existing.running) {
        const mergedReason = existing.nextRevision
          ? this.mergeReason(existing.nextRevision.reason, reason)
          : reason;
        const mergedWriteNow = Boolean(writeNow) || Boolean(existing.nextRevision?.writeNow);
        existing.nextRevision = this.captureRevision(
          session,
          mergedReason,
          mergedWriteNow,
          nextRevisionNumber,
          existing.nextRevision?.queuedAt
        );
        existing.updatedAt = existing.nextRevision.updatedAt;
        this.logSync("disk_write_queued_behind_active", {
          sessionId,
          reason: mergedReason,
          snapshotHash: existing.nextRevision.snapshotHash,
          revision: nextRevisionNumber
        });
        return existing.promise;
      }

      if (existing.timer) {
        clearTimeout(existing.timer);
      }
      const mergedReason = this.mergeReason(existing.currentRevision?.reason ?? existing.reason, reason);
      const mergedWriteNow = Boolean(writeNow) || Boolean(existing.currentRevision?.writeNow);
      const delayMs = mergedWriteNow ? 0 : 300;
      const revision = this.captureRevision(
        session,
        mergedReason,
        mergedWriteNow,
        nextRevisionNumber,
        existing.currentRevision?.queuedAt ?? existing.queuedAt
      );
      existing.currentRevision = revision;
      existing.reason = revision.reason;
      existing.snapshotHash = revision.snapshotHash;
      existing.updatedAt = revision.updatedAt;
      existing.timer = setTimeout(() => {
        void this.flush(sessionId);
      }, delayMs);
      if (typeof existing.timer.unref === "function") {
        existing.timer.unref();
      }
      this.logSync("disk_write_coalesced", {
        sessionId,
        reason: revision.reason,
        snapshotHash: revision.snapshotHash,
        revision: nextRevisionNumber,
        delayMs
      });
      return existing.promise;
    }

    const delayMs = writeNow ? 0 : 300;
    const revision = this.captureRevision(session, reason, Boolean(writeNow), 1);
    let resolveWrite: () => void = () => {};
    const job: any = {
      sessionId,
      reason: revision.reason,
      snapshotHash: revision.snapshotHash,
      queuedAt: revision.queuedAt,
      updatedAt: revision.updatedAt,
      timer: null,
      running: false,
      revision: 1,
      currentRevision: revision,
      activeRevision: null,
      nextRevision: null,
      lastError: null,
      promise: new Promise<void>((resolve) => {
        resolveWrite = resolve;
      }),
      resolve: resolveWrite
    };

    job.timer = setTimeout(() => {
      void this.flush(sessionId);
    }, delayMs);
    if (typeof job.timer.unref === "function") {
      job.timer.unref();
    }
    this.pendingWrites.set(sessionId, job);
    this.logSync("disk_write_scheduled", {
      sessionId,
      reason: revision.reason,
      snapshotHash: revision.snapshotHash,
      revision: 1,
      delayMs
    });
    return job.promise;
  }

  async flush(sessionId) {
    const job = this.pendingWrites.get(sessionId);
    if (!job) {
      return Promise.resolve();
    }
    if (job.running) {
      return job.promise;
    }
    job.running = true;
    if (job.timer) {
      clearTimeout(job.timer);
      job.timer = null;
    }

    let didStartDiskWrite = false;
    try {
      let activeRevision = job.currentRevision || null;
      job.currentRevision = null;

      while (true) {
        const session = this.app.sessions.get(sessionId);
        if (!activeRevision && session?.lastStudioSnapshot) {
          activeRevision = this.captureRevision(session, job.reason, true, job.revision || 1, job.queuedAt);
        }
        const reason = activeRevision?.reason || job.reason;
        const snapshot = activeRevision?.snapshot ?? null;
        const snapshotHash = activeRevision?.snapshotHash ?? null;

        job.activeRevision = activeRevision;
        job.reason = reason;
        job.snapshotHash = snapshotHash;

        const project = session ? this.app.getProjectById(session.projectId) : null;
        if (!session || !project || !snapshot) {
          this.logSync("disk_write_skipped", {
            sessionId,
            reason: !session ? "no_session" : (project ? "no_snapshot" : "no_project"),
            requestedReason: reason
          });
          job.nextRevision = null;
          break;
        }

        const startedAt = Date.now();
        const perfStartedAt = performance.now();
        this.logSync("disk_write_start", {
          sessionId,
          reason,
          snapshotHash,
          revision: activeRevision?.revision ?? null
        });
        this.app.lastDiskWriteTime = Date.now();
        didStartDiskWrite = true;
        let changes = [];
        let writeFailed = false;
        try {
          changes = await this.writeProjectStateAsync(project, snapshot, {
            onFileChange: (change) => {
              if (typeof this.app.recordDaemonDiskWrite === "function") {
                this.app.recordDaemonDiskWrite(change);
              }
              this.app.recordActivity(change, {
                direction: "studio_to_pc",
                source: "studio_snapshot",
                reason,
                sessionId
              });
            }
          });
        } catch (error) {
          writeFailed = true;
          job.lastError = error;
          session.lastDiskWriteFailedHash = snapshotHash;
          if (typeof this.app.recordPerformance === "function") {
            this.app.recordPerformance("studio_snapshot.write.duration", performance.now() - perfStartedAt);
          }
          this.app.markSyncDegraded(session, `Failed to write Studio snapshot to disk: ${error.message}`, {
            code: "DISK-WRITE",
            observedHash: snapshotHash
          });
          this.app.recordError({
            component: "daemon",
            severity: "error",
            code: "DISK-WRITE",
            message: error.message,
            sessionId,
            projectId: project.id,
            context: { reason, snapshotHash, revision: activeRevision?.revision ?? null },
            stack: error.stack
          });
        }

        if (!writeFailed) {
          job.lastError = null;
          session.lastDiskWriteFailedHash = null;
          session.lastAppliedAt = new Date().toISOString();
          const sync = this.app.ensureSessionSyncState(session);
          sync.lastPersistedHash = snapshotHash;
          if (reason === "manual" || reason === this.initialStudioSyncReason) {
            this.app.markSyncVerified(session, snapshotHash);
          } else if (!job.nextRevision && snapshotHash && session.lastStudioHash === snapshotHash) {
            sync.lastObservedHash = snapshotHash;
          }
          if (reason === this.initialStudioSyncReason || (session.connectionState !== "ready" && session.truthSource === "studio")) {
            this.app.markSessionReady(session, reason);
          }
          this.logSync("disk_write_complete", {
            sessionId,
            timestamp: session.lastAppliedAt,
            snapshotHash,
            revision: activeRevision?.revision ?? null,
            durationMs: Date.now() - startedAt,
            changedFiles: changes.length
          });
          if (typeof this.app.recordPerformance === "function") {
            this.app.recordPerformance("studio_snapshot.write.duration", performance.now() - perfStartedAt);
          }
        }

        if (job.nextRevision) {
          activeRevision = job.nextRevision;
          job.nextRevision = null;
          continue;
        }
        break;
      }
    } finally {
      if (didStartDiskWrite) {
        this.app.lastDiskWriteTime = Date.now();
      }
      job.running = false;
      job.activeRevision = null;
      if (this.pendingWrites.get(sessionId) === job) {
        this.pendingWrites.delete(sessionId);
      }
      job.resolve();
      if (typeof this.app.flushDeferredWorkspaceEvents === "function") {
        this.app.flushDeferredWorkspaceEvents();
      }
    }

    return job.promise;
  }

  async flushSession(sessionId, timeoutMs = 5000) {
    const job = this.pendingWrites.get(sessionId);
    if (!job) {
      return {
        ok: true,
        flushed: false,
        timedOut: false,
        error: null
      };
    }

    const effectiveTimeoutMs = Number.isFinite(Number(timeoutMs)) && Number(timeoutMs) > 0
      ? Number(timeoutMs)
      : 5000;
    const flushPromise = this.flush(sessionId);
    let timedOut = false;
    let timer: NodeJS.Timeout | null = null;

    await Promise.race([
      flushPromise,
      new Promise<void>((resolve) => {
        timer = setTimeout(() => {
          timedOut = true;
          resolve();
        }, effectiveTimeoutMs);
        if (typeof timer.unref === "function") {
          timer.unref();
        }
      })
    ]);

    if (timer) {
      clearTimeout(timer);
    }

    if (timedOut) {
      return {
        ok: false,
        flushed: false,
        timedOut: true,
        error: `Timed out waiting ${effectiveTimeoutMs}ms to flush pending Studio snapshot writes.`
      };
    }

    if (job.lastError) {
      return {
        ok: false,
        flushed: false,
        timedOut: false,
        error: job.lastError.message || String(job.lastError)
      };
    }

    return {
      ok: true,
      flushed: true,
      timedOut: false,
      error: null
    };
  }

  async drain(timeoutMs = 5000) {
    const jobs = Array.from(this.pendingWrites.values());
    if (jobs.length === 0) {
      return;
    }

    for (const job of jobs) {
      void this.flush(job.sessionId);
    }

    await Promise.race([
      Promise.all(jobs.map((job) => job.promise)),
      new Promise<void>((resolve) => setTimeout(resolve, timeoutMs))
    ]);
  }
}

module.exports = {
  StudioSnapshotWriter
};
