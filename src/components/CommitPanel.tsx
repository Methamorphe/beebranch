import { useEffect, useRef, useState } from 'react'
import { listen } from '@tauri-apps/api/event'
import { commitConfig, commitCreate, commitGet, commitTemplate, saveCommitTemplate, statusGet, type CommitTemplateSettings } from '../ipc/commands'
import { presentError, type PresentedError } from '../ipc/client'
import { recoveryFor } from '../lib/errorRecovery'
import { ErrorNotice } from './ui/ErrorNotice'
import { useToasts, type ToastInput } from './ui/Toasts'
import { seedCommitDraft, readRecentCommitMessages, rememberCommitMessage, useCommitDraft } from '../lib/commitDraft'
import { useI18n, type I18n } from '../i18n'
import { COMMIT_TYPES, SUBJECT_LIMIT, applyCommitType, subjectRemaining } from '../lib/commitMessage'
import type { CommitConfigView, OperationProgress, StatusReport } from '../types/git'
import { ActionMenu } from './ActionMenu'
import { ToolbarIcon } from './ToolbarIcon'
import shared from './p1.module.css'
import styles from './CommitPanel.module.css'

/** SHA + Copy + Undo on the shared undo-offer channel; the journal must not replace it. */
export function showCommitCreatedToast(
  toasts: { show: (toast: ToastInput) => void },
  t: I18n['t'],
  outcome: { sha: string; signed?: boolean; undoId?: string; amend?: boolean },
  onUndo?: (expectedId: string) => Promise<unknown> | void,
) {
  const short = outcome.sha.slice(0, 12)
  const message = outcome.amend
    ? t('workbench.notice.amended', { sha: outcome.sha.slice(0, 10) })
    : `${t('common.commit')} ${short} ${t('commit.panel.created')}${
        outcome.signed ? ` ${t('commit.panel.signed')}` : ''
      }.`
  toasts.show({
    channel: 'undo-offer',
    tone: 'success',
    message,
    actions: [
      {
        label: t('commit.panel.copySha'),
        keepOpen: true,
        run: () => {
          void navigator.clipboard?.writeText(outcome.sha).catch(() => undefined)
        },
      },
    ],
    action:
      outcome.undoId && onUndo
        ? { label: t('commit.panel.undoCommit'), run: () => void onUndo(outcome.undoId!) }
        : undefined,
  })
}

type Props = {
  repoId: string
  generation: number
  onMutated: () => void
  /** Undo `expectedId` only; resolves to a falsy value when nothing was undone. */
  onUndo?: (expectedId: string) => Promise<unknown>
  /** Close the central file editor after a successful commit; the file list stays. */
  onCommitted?: () => void
  pushDestination?: string
  onPublish?: (sha: string) => Promise<void>
  compact?: boolean
  /**
   * Inside a collapsible section that already shows the title: the form
   * fills the section's height and the message field takes the slack.
   */
  embedded?: boolean
}

export function CommitPanel({ repoId, generation, onMutated, onUndo, onCommitted, pushDestination, onPublish, compact = false, embedded = false }: Props) {
  const { t, plural } = useI18n()
  const toasts = useToasts()
  const [draftMessage, setMessage] = useCommitDraft(repoId)
  const [amendDraft, setAmendDraft] = useState<{ sha: string; message: string } | null>(null)
  const [amend, setAmend] = useState(false)
  const [pushAfter, setPushAfter] = useState(false)
  const [keepMessage, setKeepMessage] = useState(false)
  const [allowEmpty, setAllowEmpty] = useState(false)
  const [skipHooks, setSkipHooks] = useState(false)
  const [template, setTemplate] = useState<Awaited<ReturnType<typeof commitTemplate>> | null>(null)
  const [templateDraft, setTemplateDraft] = useState<CommitTemplateSettings | null>(null)
  const [savingTemplate, setSavingTemplate] = useState(false)
  const [templateError, setTemplateError] = useState<string | null>(null)
  const [config, setConfig] = useState<CommitConfigView | null>(null)
  const [status, setStatus] = useState<StatusReport | null>(null)
  const [error, setError] = useState<PresentedError | null>(null)
  const [retry, setRetry] = useState<(() => void) | null>(null)
  const [busy, setBusy] = useState(false)
  const [hookLog, setHookLog] = useState<string[]>([])
  const hooking = useRef(false)
  const subjectRef = useRef<HTMLInputElement>(null)
  const [recentState, setRecentState] = useState(() => ({ repoId, items: readRecentCommitMessages(repoId) }))
  const recent = recentState.repoId === repoId ? recentState.items : readRecentCommitMessages(repoId)
  // Git executes the hooks itself: the backend announces them and streams their
  // output while the commit runs. The listener stays mounted so the first lines
  // emitted right after `commit_create` are not missed.
  useEffect(() => {
    let disposed = false
    let stop: (() => void) | null = null
    void listen<OperationProgress>('op://progress', (event) => {
      if (disposed || !hooking.current || event.payload.repoId !== repoId) {
        return
      }
      const line = `[${event.payload.stream}] ${event.payload.line}`
      setHookLog((current) => [...current.slice(-199), line])
    }).then((unlisten) => {
      if (disposed) {
        unlisten()
      } else {
        stop = unlisten
      }
    })
    return () => {
      disposed = true
      stop?.()
    }
  }, [repoId])

  useEffect(() => {
    let cancelled = false
    void Promise.all([commitConfig(repoId), statusGet(repoId, undefined, false, generation)])
      .then(([configValue, statusValue]) => {
        if (!cancelled) {
          setConfig(configValue)
          setStatus(statusValue.data)
        }
      })
      .catch((cause: unknown) => {
        if (!cancelled) {
          setError(presentError(cause))
        }
      })
    return () => {
      cancelled = true
    }
  }, [repoId, generation])

  const headSha = status?.branch.oid
  const editingAmend = amend && amendDraft?.sha === headSha ? amendDraft : null
  const message = amend ? editingAmend?.message ?? '' : draftMessage

  const firstBreak = message.indexOf('\n')
  const subject = firstBreak === -1 ? message : message.slice(0, firstBreak).replace(/\r$/, '')
  const suffix = message.slice(subject.length)
  const description = suffix.replace(/^\r?\n(?:\r?\n)?/, '')
  const writeMessage = (next: string) => {
    if (editingAmend) setAmendDraft({ ...editingAmend, message: next })
    else if (!amend) setMessage(next)
  }
  const insertMessage = (next: string) => {
    writeMessage(next)
    window.requestAnimationFrame(() => {
      const field = subjectRef.current
      if (!field) return
      field.focus()
      field.setSelectionRange(field.value.length, field.value.length)
    })
  }

  useEffect(() => {
    if (!amend || !headSha) return
    let disposed = false
    void commitGet(repoId, headSha).then(({ data }) => {
      if (!disposed) setAmendDraft((current) => current?.sha === headSha
        ? current : { sha: headSha, message: data.message.trimEnd() })
    }).catch((cause) => { if (!disposed) setError(presentError(cause)) })
    return () => { disposed = true }
  }, [amend, headSha, repoId])

  const canSubmit =
    !busy &&
    Boolean(status) &&
    (!amend || Boolean(editingAmend)) &&
    (status?.counts.conflicted ?? 0) === 0 &&
    (allowEmpty || amend || (status?.counts.staged ?? 0) > 0) &&
    (subject.trim().length > 0 || (amend && keepMessage))

  // The limit applies to the subject line only; the body is free-form.
  const remaining = subjectRemaining(message)

  useEffect(() => {
    let active = true
    void commitTemplate(repoId).then((value) => {
      if (!active) return
      setTemplate(value)
      seedCommitDraft(repoId, value.effective)
    }).catch(() => undefined)
    return () => { active = false }
  }, [repoId])

  const persistTemplate = async () => {
    if (!templateDraft) return
    setSavingTemplate(true)
    setTemplateError(null)
    try {
      await saveCommitTemplate(repoId, templateDraft)
      const value = await commitTemplate(repoId)
      setTemplate(value)
      setTemplateDraft(null)
    } catch (cause) {
      setTemplateError(presentError(cause).message)
    } finally {
      setSavingTemplate(false)
    }
  }

  const submit = async () => {
    if (!canSubmit) {
      return
    }
    setBusy(true)
    setError(null)
    setRetry(null)
    setHookLog([])
    hooking.current = true
    try {
      const result = await commitCreate({
        repoId,
        message,
        amend,
        keepMessage: amend && keepMessage,
        allowEmpty,
        skipHooks,
      })
      setHookLog([])
      if (!amend) setMessage(template?.effective ?? '')
      setAmendDraft(null)
      if (!(amend && keepMessage)) {
        rememberCommitMessage(repoId, message)
        setRecentState({ repoId, items: readRecentCommitMessages(repoId) })
      }
      setAmend(false)
      setKeepMessage(false)
      setAllowEmpty(false)
      setSkipHooks(false)
      showCommitCreatedToast(
        toasts,
        t,
        { sha: result.data.sha, signed: result.data.signed, undoId: result.undoId, amend },
        onUndo,
      )
      onMutated()
      onCommitted?.()
      setPushAfter(false)
      if (pushAfter && !amend) await onPublish?.(result.data.sha)
    } catch (cause) {
      const body = presentError(cause)
      setRetry(body.retryable ? () => { void submit() } : null)
      setError(body)
    } finally {
      hooking.current = false
      setBusy(false)
    }
  }

  return (
    <div className={compact ? `${styles.compact} ${embedded ? styles.embedded : ''}` : shared.root}>
      <div className={compact ? styles.stack : shared.columns}>
        <section className={shared.card}>
          {embedded ? null : <h2>{t('commit.panel.title')}</h2>}
          <div className={styles.messageFields} onKeyDown={(event) => {
            if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
              event.preventDefault()
              void submit()
            }
          }}>
            <input
              ref={subjectRef}
              type="text"
              value={subject}
              disabled={amend && !editingAmend}
              onChange={(event) => writeMessage(event.target.value + suffix)}
              placeholder={t('commit.panel.subject')}
              aria-label={t('commit.panel.subject')}
              spellCheck
            />
            <textarea
              rows={1}
              value={description}
              disabled={amend && !editingAmend}
              onChange={(event) => {
                const body = event.target.value
                writeMessage(body ? `${subject}\n\n${body}` : subject)
              }}
              placeholder={t('commit.panel.description')}
              aria-label={t('commit.panel.description')}
              spellCheck
            />
          </div>
          <div className={styles.messageTools}>
            <ActionMenu label={t('commit.panel.typeMenu')} triggerContent={<>{t('commit.panel.typeTrigger')}</>} triggerClassName={styles.helperMenu} menuClassName={styles.typeMenu} disabled={busy}>
              {COMMIT_TYPES.map((type) => (
                <button key={type} type="button" onClick={() => {
                  insertMessage(applyCommitType(message, type))
                }}>
                  <span className={styles.typePrefix}>{type}</span>
                  <span>{t(`commit.panel.type.${type}`)}</span>
                </button>
              ))}
            </ActionMenu>
            {recent.length > 0 ? (
              <ActionMenu label={t('commit.panel.recentMenu')} triggerContent={<>{t('commit.panel.recentTrigger')}</>} triggerClassName={styles.helperMenu} menuClassName={styles.recentMenu} disabled={busy}>
                {recent.map((item) => (
                  <button key={item} type="button" role="menuitem" title={item} onClick={() => insertMessage(item)}>
                    {item.split('\n')[0]}
                  </button>
                ))}
              </ActionMenu>
            ) : null}
            <ActionMenu
              label={[
                t('commit.panel.options'),
                amend && t('commit.panel.optionsAmend'),
                allowEmpty && t('commit.panel.optionsEmpty'),
                skipHooks && t('commit.panel.skipHooks'),
              ].filter(Boolean).join(' · ')}
              triggerClassName={styles.helperMenu}
              triggerContent={<span className={styles.optionsTrigger} data-active={amend || allowEmpty || skipHooks || undefined}>
                <ToolbarIcon name="settings" size={14} />{t('commit.panel.optionsTrigger')}
              </span>}
              menuClassName={styles.optionsMenu}
              closeOnAction={false}
              disabled={busy}
            >
              <div className={styles.optionList}>
                <label className={shared.checkbox}>
                  <input
                    type="checkbox"
                    checked={amend}
                    disabled={busy}
                    onChange={(event) => { setAmend(event.target.checked); setAmendDraft(null) }}
                  />
                  {t('commit.panel.amend')}
                </label>
                <label className={shared.checkbox}>
                  <input
                    type="checkbox"
                    checked={amend && keepMessage}
                    disabled={!amend || busy}
                    onChange={(event) => setKeepMessage(event.target.checked)}
                  />
                  {t('commit.panel.keepMessage')}
                </label>
                <label className={shared.checkbox}>
                  <input
                    type="checkbox"
                    checked={allowEmpty}
                    disabled={busy}
                    onChange={(event) => setAllowEmpty(event.target.checked)}
                  />
                  {t('commit.panel.allowEmpty')}
                </label>
                <label className={shared.checkbox} title={t('commit.panel.skipHooksHint')}>
                  <input
                    type="checkbox"
                    checked={skipHooks}
                    disabled={busy}
                    onChange={(event) => setSkipHooks(event.target.checked)}
                  />
                  {t('commit.panel.skipHooks')}
                </label>
              </div>
              {template ? (
                <details className={styles.identity}>
                  <summary><ToolbarIcon name="chevron" size={12} />{t('commit.panel.templateTitle')}</summary>
                  {template.unreadable ? <p role="status">{t('commit.panel.templateUnreadable')}</p> : null}
                  {templateDraft ? (
                    <div className={shared.stack}>
                      <label>
                        {t('commit.panel.templateTitle')}
                        <select value={templateDraft.mode} onChange={(event) => {
                          const mode = event.target.value as CommitTemplateSettings['mode']
                          setTemplateDraft({ ...templateDraft, mode })
                        }}>
                          <option value="git">{t('commit.panel.templateGit')}</option>
                          <option value="custom">{t('commit.panel.templateCustom')}</option>
                          <option value="off">{t('commit.panel.templateOff')}</option>
                        </select>
                      </label>
                      {templateDraft.mode === 'custom' ? (
                        <textarea aria-label={t('commit.panel.templateCustom')} value={templateDraft.text}
                          onChange={(event) => setTemplateDraft({ ...templateDraft, text: event.target.value })} />
                      ) : null}
                      <label className={shared.checkbox}>
                        <input type="checkbox" checked={templateDraft.stripComments}
                          onChange={(event) => setTemplateDraft({ ...templateDraft, stripComments: event.target.checked })} />
                        {t('commit.panel.templateStrip')}
                      </label>
                      {templateError ? <p role="alert">{templateError}</p> : null}
                      <button type="button" className={shared.secondary} disabled={savingTemplate}
                        onClick={() => void persistTemplate()}>{t('common.save')}</button>
                      <button type="button" className={shared.secondary} disabled={savingTemplate}
                        onClick={() => setTemplateDraft(null)}>{t('common.cancel')}</button>
                    </div>
                  ) : (
                    <button type="button" className={shared.secondary}
                      onClick={() => setTemplateDraft(template.settings)}>{t('commit.panel.templateEdit')}</button>
                  )}
                </details>
              ) : null}
              <details className={styles.identity}><summary><ToolbarIcon name="chevron" size={12} /><span>{t('commit.panel.identity')}</span></summary>
                {config ? (
                  <div className={shared.stack}>
                    <span>
                      <strong>{config.name}</strong> · {config.email}
                    </span>
                    <span>
                      {t('commit.panel.signature', {
                        state: config.signing
                          ? t('commit.panel.signatureEnabled')
                          : t('commit.panel.signatureDisabled'),
                      })}
                      {config.signingKey ? ` · ${t('commit.panel.signatureKey', { key: config.signingKey })}` : ''}
                      {config.signingFormat ? ` · ${t('commit.panel.signatureFormat', { format: config.signingFormat })}` : ''}
                    </span>
                  </div>
                ) : (
                  <p className={shared.notice}>{t('commit.panel.loadingConfig')}</p>
                )}

                <p className={shared.notice}>{t('commit.panel.hooksNotice')}</p>
              </details>
              <button type="button" className={shared.secondary} disabled={busy} onClick={() => setMessage(t('commit.panel.template'))}>{t('commit.panel.useTemplate')}</button>
            </ActionMenu>
            <p className={`${shared.counter} ${remaining < 0 ? shared.counterOver : ''}`} data-role="commit-subject-counter" data-over={remaining < 0 ? '' : undefined}>
              {remaining >= 0
                ? plural('commit.panel.subjectRemaining.one', 'commit.panel.subjectRemaining.other', remaining, { limit: SUBJECT_LIMIT })
                : plural('commit.panel.subjectOver.one', 'commit.panel.subjectOver.other', -remaining, { limit: SUBJECT_LIMIT })}
            </p>
          </div>
          <div className={styles.submitRow}>
            {onPublish && !amend ? (
              <label className={styles.publish} title={pushDestination
                ? `${t('commit.panel.pushAfter')} · ${pushDestination}`
                : t('commit.panel.publishAfter')}>
                <input type="checkbox" checked={pushAfter} disabled={busy}
                  onChange={(event) => setPushAfter(event.target.checked)} />
                <ToolbarIcon name="push" size={14} />
                <span className={styles.publishText}>
                  <span>{t(pushDestination ? 'commit.panel.pushAfter' : 'commit.panel.publishAfter')}</span>
                  {pushDestination ? <span className={styles.publishTarget} title={pushDestination}>{pushDestination}</span> : null}
                </span>
              </label>
            ) : null}
            <button type="button" className={`${shared.primary} ${styles.submit}`}
              disabled={!canSubmit}
              aria-keyshortcuts="Meta+Enter Control+Enter"
              title={t('commit.panel.submitTitle')}
              onClick={() => void submit()}>
              {busy
                ? t('commit.panel.creating')
                : amend
                  ? t('commit.panel.amendCommit')
                  : allowEmpty && !status?.counts.staged
                    ? t('commit.panel.createEmpty')
                    : status?.counts.staged
                      ? plural('commit.panel.createWithFiles.one', 'commit.panel.createWithFiles.other', status.counts.staged)
                      : t('commit.panel.needFiles')}
            </button>
          </div>
          <p className={styles.shortcutHint}><kbd>⌘</kbd>/<kbd>Ctrl</kbd> + <kbd>{t('commit.panel.enterKey')}</kbd> {t('commit.panel.toCommit')}</p>
          {hookLog.length > 0 && (busy || error) ? (
            <div className={styles.hookLog} role="status" aria-live="polite">
              <p className={styles.hookLogTitle}>
                {busy ? t('commit.panel.hooksRunning') : t('commit.panel.hooksOutput')}
              </p>
              <pre className={shared.output}>{hookLog.join('\n')}</pre>
            </div>
          ) : null}
          {status?.counts.conflicted ? <p className={shared.danger}>{t('commit.panel.conflictsHint')}</p> : null}
          {error ? (
            <div style={{ marginTop: 10 }}>
              <ErrorNotice error={error} action={recoveryFor(error, { onRetry: retry ?? undefined })} />
            </div>
          ) : null}
        </section>
      </div>
    </div>
  )
}
