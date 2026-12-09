import azure from '../assets/forges/azure-devops.svg'
import github from '../assets/forges/github.svg'
import gitlab from '../assets/forges/gitlab.svg'
import styles from './IntegrationsPanel.module.css'

import type { ForgeProvider } from '../lib/forgeProjects'

const logos = { azure, gitlab }

export function ForgeBrand({ provider }: { provider: ForgeProvider }) {
  // The original brand assets have different amounts of clear space.
  return <span className={styles.brand} data-brand={provider} aria-hidden="true">
    {provider === 'github'
      ? <span className={styles.githubMark} style={{ maskImage: `url("${github}")` }} />
      : <img src={logos[provider]} alt="" />}
  </span>
}
