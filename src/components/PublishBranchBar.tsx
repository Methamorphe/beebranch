import { useState } from 'react'
import { useI18n } from '../i18n'
import { ConfirmBar } from './ConfirmBar'
import styles from './PublishBranchBar.module.css'

/**
 * A local branch and the remote that should receive it.
 *
 * `setUpstream` records that remote as the tracking upstream. A push to a
 * second remote leaves it false so the branch keeps pulling from the first.
 */
export type PublishTarget = {
  branch: string
  destinationBranch?: string
  remote: string
  /** Remotes the user can switch to. A single entry hides the picker. */
  remotes: string[]
  setUpstream: boolean
}

export type PublishChoice = { remote: string; setUpstream: boolean }

type Props = {
  target: PublishTarget | null
  onCancel: () => void
  onConfirm: (choice: PublishChoice) => Promise<void>
}

/**
 * Offers the push that shares a local branch. The first push can record the
 * remote as the tracking upstream; a later push to another remote does not,
 * unless the checkbox says so.
 */
export function PublishBranchBar({ target, onCancel, onConfirm }: Props) {
  if (!target) return null
  const key = `${target.branch}\0${target.destinationBranch ?? ''}\0${target.remote}\0${String(target.setUpstream)}\0${target.remotes.join('\0')}`
  return <PublishForm key={key} target={target} onCancel={onCancel} onConfirm={onConfirm} />
}

function PublishForm({ target, onCancel, onConfirm }: {
  target: PublishTarget
  onCancel: () => void
  onConfirm: (choice: PublishChoice) => Promise<void>
}) {
  const { t } = useI18n()
  const [remote, setRemote] = useState(target.remote)
  const [track, setTrack] = useState(target.setUpstream)
  const [busy, setBusy] = useState(false)
  const remotes = target.remotes.length > 0 ? target.remotes : [target.remote]
  const selected = remotes.includes(remote) ? remote : target.remote
  const destination = { branch: target.destinationBranch ?? target.branch, remote: selected }
  return (
    <ConfirmBar
      open
      title={t('workbench.publish.title', { branch: target.branch })}
      consequence={<span className={styles.destination}>
        {t('workbench.publish.destination')}
        <code>{destination.remote}/{destination.branch}</code>
      </span>}
      confirmLabel={t(target.destinationBranch ? 'workbench.publish.confirmExisting' : 'workbench.publish.confirm')}
      tone="primary"
      busy={busy}
      onCancel={onCancel}
      onConfirm={() => {
        if (busy) return
        setBusy(true)
        void onConfirm({ remote: selected, setUpstream: track }).finally(() => setBusy(false))
      }}
    >
      <div className={styles.options}>
        {remotes.length > 1 ? (
          <label>
            {t('workbench.publish.remoteLabel')}
            <select
              disabled={busy}
              value={selected}
              aria-label={t('workbench.publish.remoteLabel')}
              onChange={(event) => setRemote(event.target.value)}
            >
              {remotes.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <label className={styles.tracking}>
          <input
            type="checkbox"
            disabled={busy}
            checked={track}
            onChange={(event) => setTrack(event.target.checked)}
          />
          {t('workbench.publish.trackLabel')}
        </label>
      </div>
    </ConfirmBar>
  )
}
