import { useEffect, useState } from 'react'
import { useI18n } from '../i18n'
import { historyHardResetPreview } from '../ipc/commands'
import { presentError, type PresentedError } from '../ipc/client'
import type { HardResetPreview } from '../types/git'
import { ConfirmBar } from './ConfirmBar'

export function HardResetBar({ repoId, revision, branch, onCancel, onConfirm }: {
  repoId: string
  revision: string
  branch: string
  onCancel: () => void
  onConfirm: (preview: HardResetPreview) => void
}) {
  const { t } = useI18n()
  const [result, setResult] = useState<{ preview: HardResetPreview } | { error: PresentedError } | null>(null)

  useEffect(() => {
    let active = true
    void historyHardResetPreview(repoId, revision).then(
      (preview) => { if (active) setResult({ preview }) },
      (cause) => { if (active) setResult({ error: presentError(cause) }) },
    )
    return () => { active = false }
  }, [repoId, revision])

  const preview = result && 'preview' in result ? result.preview : null
  const error = result && 'error' in result ? result.error : null
  const branchChanged = preview && preview.branch !== branch
  const blocked = Boolean(branchChanged || preview?.collisions.length)
  const files = [
    { key: 'staged' as const, label: t('workbench.hardReset.staged') },
    { key: 'unstaged' as const, label: t('workbench.hardReset.unstaged') },
    { key: 'collisions' as const, label: t('workbench.hardReset.collisions') },
  ]

  return <ConfirmBar
    open
    title={t('workbench.hardReset.title', { branch })}
    consequence={t('workbench.hardReset.summary', { target: (preview?.target ?? revision).slice(0, 10) })}
    tone="danger"
    confirmLabel={t('workbench.hardReset.confirm')}
    confirmDisabled={!preview || blocked}
    onCancel={onCancel}
    onConfirm={() => { if (preview && !blocked) onConfirm(preview) }}
  >
    {!result && <p role="status">{t('common.loading')}</p>}
    {error && <p role="alert">{error.message}</p>}
    {branchChanged && <p role="alert">{t('workbench.hardReset.branchChanged')}</p>}
    {preview && !blocked && <p>{t('workbench.hardReset.backup')}</p>}
    {preview && files.map(({ key, label }) => preview[key].length > 0 && (
      <details key={key} open={key === 'collisions' || undefined}>
        <summary>{label} ({preview[key].length})</summary>
        <pre>{preview[key].join('\n')}</pre>
      </details>
    ))}
  </ConfirmBar>
}
