import type { OperationRecord } from '../types/git'

/**
 * How long a journalled operation ran, in milliseconds.
 *
 * Finished records use `finishedAt`. A still-running one is measured against
 * now, so a push that has been on the wire for two minutes shows two minutes.
 */
export function operationElapsedMs(
  record: Pick<OperationRecord, 'startedAt' | 'updatedAt' | 'finishedAt' | 'state'>,
  nowMs = Date.now(),
): number {
  const endSeconds =
    record.finishedAt ?? (record.state === 'running' ? nowMs / 1000 : record.updatedAt)
  return Math.max(0, Math.round((endSeconds - record.startedAt) * 1000))
}
