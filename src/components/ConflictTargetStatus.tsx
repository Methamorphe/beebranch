import { useEffect, useState } from 'react'
import { useI18n } from '../i18n'
import { operationPreview, preferenceGet, preferenceSet } from '../ipc/commands'
import type { OperationPreview, RefEntry } from '../types/git'
import { ActionMenu } from './ActionMenu'
import { ToolbarIcon } from './ToolbarIcon'
import styles from './Workbench.module.css'

type Risk = Pick<OperationPreview, 'conflictCheck' | 'conflictedFiles'>
const predictions = new Map<string, Risk>()
const CACHE_LIMIT = 48

export function ConflictTargetStatus({ repoId, head, refs }: {
  repoId: string
  head?: string
  refs: RefEntry[]
}) {
  const { t } = useI18n()
  const key = `git.conflictTarget.${repoId}`
  const [targetRef, setTargetRef] = useState('')
  const [status, setStatus] = useState<{ key: string; risk: Risk } | null>(null)
  const [saveError, setSaveError] = useState(false)
  const branches = refs.filter((entry) =>
    (entry.kind === 'branch' || entry.kind === 'remoteBranch') && !entry.isHead && !entry.symref)
  const target = branches.find(({ fullName }) => fullName === targetRef)
  const targetSha = target?.targetOid
  const pair = head && targetSha ? `${repoId}:${head}:${targetSha}` : null

  useEffect(() => {
    let current = true
    void preferenceGet(key).then((value) => {
      if (current) setTargetRef((previous) => previous || value || '')
    }).catch(() => undefined)
    return () => { current = false }
  }, [key])

  useEffect(() => {
    if (!pair || !head || !targetSha) return
    const saved = predictions.get(pair)
    let obsolete = false
    const timer = window.setTimeout(async () => {
      if (saved) {
        setStatus({ key: pair, risk: saved })
        return
      }
      try {
        const { conflictCheck, conflictedFiles } = await operationPreview({
          repoId, operation: { kind: 'merge', source: targetSha, target: head },
        })
        if (obsolete) return
        const risk = { conflictCheck, conflictedFiles }
        if (predictions.size >= CACHE_LIMIT) {
          const oldest = predictions.keys().next().value
          if (oldest) predictions.delete(oldest)
        }
        predictions.set(pair, risk)
        setStatus({ key: pair, risk })
      } catch {
        if (!obsolete) setStatus({ key: pair, risk: { conflictCheck: 'unavailable', conflictedFiles: [] } })
      }
    }, saved ? 0 : 350)
    return () => {
      obsolete = true
      window.clearTimeout(timer)
    }
  }, [head, pair, repoId, targetSha])

  const save = async (value: string) => {
    setSaveError(false)
    try {
      await preferenceSet(key, value)
      setTargetRef(value)
    } catch {
      setSaveError(true)
    }
  }

  const risk = status?.key === pair ? status.risk : undefined
  return (
    <ActionMenu label={t('workbench.conflictTarget.title')}
      triggerClassName={styles.targetBranchStatus}
      triggerContent={<>
        <ToolbarIcon name={risk?.conflictCheck === 'conflicts' ? 'warning' : 'branch'} size={14} />
        {target ? <span>{target.name}</span> : null}
      </>}>
      {targetRef ? (
        <span role="status">
          {risk?.conflictCheck === 'clean' ? t('workbench.conflictTarget.clean')
            : risk?.conflictCheck === 'conflicts' ? t('workbench.conflictTarget.conflicts')
              : pair && !risk ? t('common.loading') : t('workbench.conflictTarget.unavailable')}
        </span>
      ) : null}
      {risk?.conflictedFiles.slice(0, 6).map((path) => <span key={path}>{path}</span>)}
      {saveError ? <span role="alert">{t('workbench.conflictTarget.saveFailed')}</span> : null}
      <label>
        {t('workbench.conflictTarget.title')}
        <select value={targetRef} onChange={(event) => void save(event.target.value)}>
          <option value="">{t('workbench.conflictTarget.off')}</option>
          {targetRef && !target ? <option value={targetRef}>{targetRef}</option> : null}
          {branches.map(({ fullName, name }) => <option key={fullName} value={fullName}>{name}</option>)}
        </select>
      </label>
    </ActionMenu>
  )
}
