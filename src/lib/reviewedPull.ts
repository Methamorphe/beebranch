import type { ConfirmOperation } from '../components/OperationConfirm'
import { t } from '../i18n'
import { IpcError } from '../ipc/client'
import { operationPreview, syncFetch, syncPull } from '../ipc/commands'
import type { PullStrategy } from '../types/git'

export async function preparePull(
  input: { repoId: string; remote: string; branch: string; strategy: PullStrategy },
  confirm: ConfirmOperation,
  allowRecheck = true,
) {
  const { repoId, remote, branch, strategy } = input
  const operation = { kind: 'pull', remote, branch } as const
  await syncFetch(repoId, remote)
  const preview = await operationPreview({ repoId, operation })

  // An up-to-date branch needs no integration. For a known fast-forward,
  // enforce that execution cannot fall back to a merge or rewrite commits.
  const harmless = !preview.blockedReason && preview.pullHeads
    && (preview.commits === 0 || (preview.behind === 0 && (preview.pullFastForward || strategy === 'ffOnly' || strategy === 'ffOrMerge')))
  if (!harmless && !(await confirm({
    title: t('workbench.operationPreview.title.pull', { branch, remote }),
    confirmLabel: t('workbench.operationPreview.action.pull'),
    operation,
    preview,
  }))) return null

  if (!preview.pullHeads) return null
  const expectedHeads = preview.pullHeads
  return async (): Promise<Awaited<ReturnType<typeof syncPull>> | null> => {
    try {
      return await syncPull({ ...input, expectedHeads, strategy: harmless ? 'ffOnly' : strategy })
    } catch (error) {
      if (!allowRecheck || !(error instanceof IpcError) || error.app.code !== 'git.pull_preview_outdated') throw error
      const refreshed = await preparePull(input, confirm, false)
      return refreshed ? refreshed() : null
    }
  }
}
