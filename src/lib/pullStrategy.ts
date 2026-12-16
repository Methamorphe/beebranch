import { useEffect, useState } from 'react'
import type { MessageKey } from '../i18n'
import { preferenceGet, preferenceSet } from '../ipc/commands'
import type { PullStrategy } from '../types/git'

const KEY = 'git.pullStrategy'
const CHANGED = 'beebranch:pull-strategy-changed'

export const PULL_STRATEGIES = [
  { value: 'auto', labelKey: 'ops.sync.strategy.auto' },
  { value: 'ffOrMerge', labelKey: 'ops.sync.strategy.ffOrMerge' },
  { value: 'ffOnly', labelKey: 'ops.sync.strategy.ffOnly' },
  { value: 'rebase', labelKey: 'ops.sync.strategy.rebase' },
  { value: 'merge', labelKey: 'ops.sync.strategy.merge' },
] as const satisfies readonly { value: PullStrategy; labelKey: MessageKey }[]

export function usePullStrategy() {
  const [strategy, setStrategy] = useState<PullStrategy>('auto')

  useEffect(() => {
    let disposed = false
    let changed = false
    const update = (event: Event) => {
      changed = true
      setStrategy((event as CustomEvent<PullStrategy>).detail)
    }
    window.addEventListener(CHANGED, update)
    void preferenceGet(KEY).then((value) => {
      if (!disposed && !changed) {
        setStrategy(PULL_STRATEGIES.find((entry) => entry.value === value)?.value ?? 'auto')
      }
    }).catch(() => undefined)
    return () => {
      disposed = true
      window.removeEventListener(CHANGED, update)
    }
  }, [])

  return strategy
}

export async function savePullStrategy(strategy: PullStrategy) {
  await preferenceSet(KEY, strategy)
  window.dispatchEvent(new CustomEvent(CHANGED, { detail: strategy }))
}
