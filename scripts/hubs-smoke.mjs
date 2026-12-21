export async function runHubsSmoke({ client, evaluate, screenshot, waitFor, delay, check, click }) {
  await check('integrations-accessible', `(() => {
    const link = document.querySelector('[data-view="integrations"]')
    const rect = link?.getBoundingClientRect()
    return Boolean(rect && rect.height > 0 && rect.top >= 0 && rect.bottom <= innerHeight)
  })()`)
  const openForge = async (provider) => {
    await click('[data-view="integrations"]')
    await click(`[data-forge-link="${provider}"]`)
  }
  for (const provider of ['gitlab', 'github']) {
    await openForge(provider)
    await waitFor(client, `document.querySelector('#${provider}-tab-projects[aria-selected="true"]') !== null`, provider + ' hub')
    await waitFor(client, `document.querySelector('#${provider}-panel-projects').textContent.includes('team/')`, provider + ' repositories')
    await check(provider + '-repositories-tab', `document.querySelector('#${provider}-panel-projects').hidden === false && document.querySelector('#${provider}-panel-reviews').hidden === true`)
    await screenshot('hub-' + provider + '-projects.png')
    await click(`#${provider}-tab-reviews`)
    await waitFor(client, `document.querySelector('#${provider}-tab-reviews[aria-selected="true"]') !== null`, provider + ' reviews')
    await check(provider + '-reviews-default', `document.querySelector('#${provider}-panel-reviews').hidden === false && document.querySelector('canvas').closest('[hidden]') !== null`)
    await check(provider + '-name-visible', `document.querySelector('[data-forge="${provider}"] header h2').textContent === ${JSON.stringify(provider === 'gitlab' ? 'GitLab' : 'GitHub')}`)
    await screenshot('hub-' + provider + '-reviews.png')
    await click(`#${provider}-tab-connection`)
    await check(provider + '-connection-tab', `document.querySelector('#${provider}-panel-connection').hidden === false`)
    await screenshot('hub-' + provider + '-connection.png')
    for (const width of [1024, 390]) {
      await client.send('Emulation.setDeviceMetricsOverride', { width, height:900, deviceScaleFactor:1, mobile:false })
      await delay(60)
      for (const tab of ['projects', 'connection', 'reviews']) {
        await click(`#${provider}-tab-${tab}`)
        await check(provider + '-' + tab + '-fits-' + width, `document.documentElement.scrollWidth <= innerWidth && (() => {
          const root = document.querySelector('[data-forge="${provider}"]')
          return root.scrollWidth <= root.clientWidth + 1
        })()`)
      }
    }
    await client.send('Emulation.setDeviceMetricsOverride', { width:1440, height:900, deviceScaleFactor:1, mobile:false })
    await click('button[aria-label="Fermer le panneau et revenir à l’arbre"]')
    // Exercise browser authorization from the primary connection action.
    await evaluate(client, `(() => { window.__${provider}Disconnected = true; window.__${provider === 'gitlab' ? 'gitlabDevicePolls' : 'devicePolls'} = 0; return true })()`)
    await openForge(provider)
    await click(`#${provider}-tab-connection`)
    await waitFor(client, `document.querySelector('#${provider}-panel-connection').hidden === false`, provider + ' sign in')
    await check(provider + '-manual-form-collapsed', `!document.querySelector('#${provider}-panel-connection details[class*="advanced"]').open`)
    await screenshot('hub-' + provider + '-sign-in.png')
    await evaluate(client, `Array.from(document.querySelectorAll('#${provider}-panel-connection button')).find((button) => button.textContent.includes(${JSON.stringify(provider === 'gitlab' ? 'Se connecter avec GitLab.com' : 'Se connecter avec GitHub')})).click()`)
    await waitFor(client, `document.querySelector('#${provider}-panel-connection').textContent.includes('${provider === 'gitlab' ? 'WXYZ-9876' : 'ABCD-1234'}')`, provider + ' device code')
    await waitFor(client, `document.querySelector('#${provider}-tab-projects[aria-selected="true"]') !== null`, provider + ' authorization complete')
    await check(provider + '-authorization-keeps-hub', `Boolean(document.querySelector('[data-forge="${provider}"]')) && window.__openUrls.some((url) => url.includes('${provider}.com'))`)
    await evaluate(client, `(() => { window.__${provider}Disconnected = false; return true })()`)
    await click('button[aria-label="Fermer le panneau et revenir à l’arbre"]')
  }

  await evaluate(client, `(() => {
    const original = window.__TAURI_INTERNALS__.invoke
    const repos = {
      gitlab: [51, 'team/gl-first', 'team/gl-second', 'https://gitlab.example.test'],
      github: [61, 'team/gh-first', 'team/gh-second', 'https://github.com'],
      azure: [71, 'Trace/front', 'Trace/api', 'https://dev.azure.com/atelier'],
    }
    const links = new Map()
    const counts = {}
    window.__forgeCalls = []
    let azureConnected = true
    let extraRepo
    const project = ([id, first, second, base], page) => {
      const pathWithNamespace = page === 2 ? second : first
      return {id:id + page - 1, name:pathWithNamespace.split('/').at(-1), pathWithNamespace,
        webUrl:base + '/' + pathWithNamespace, defaultBranch:'main', lastActivityAt:'2026-07-03T10:00:00Z'}
    }
    const azureSession = () => azureConnected
      ? {connected:true, instance:{id:'azure_test', baseUrl:repos.azure[3], displayName:'Atelier'}, user:{id:5, name:'Alex Martin', username:'alex'}}
      : {connected:false}
    window.__TAURI_INTERNALS__.invoke = async (command, args) => {
      window.__forgeCalls.push([command,args])
      const provider = command.split('_')[0]
      if (command === 'repo_open' && args.path === '/tmp/forge-secondary') {
        const first = await original(command,args)
        extraRepo = {...first, repo:{...first.repo, repoId:'repo_forge_secondary', name:'forge-secondary', worktree:args.path}, state:{...first.state, operation:null, conflicts:{files:[]}}}
        return extraRepo
      }
      if (['repo_get_state','repo_refresh'].includes(command) && args.repoId === 'repo_forge_secondary') return extraRepo
      if (command === 'repo_close_checked' && args.repoId === 'repo_forge_secondary') return true
      if (command === 'azure_status') return azureSession()
      if (command === 'azure_disconnect') { azureConnected = false; return true }
      if (command === 'azure_configure' || command === 'azure_connect_from_git') { azureConnected = true; return azureSession() }
      if (command === 'branch_preflight' && args.name === 'feature/login') return {exists:false}
      if (command === 'refs_get') {
        const refs = await original(command,args)
        const base = refs.data.entries.find((entry) => entry.kind === 'remoteBranch')
        return {...refs, data:{...refs.data, entries:[...refs.data.entries, {...base, remote:'origin',
          fullName:'refs/remotes/origin/feature/login', name:'origin/feature/login'}]}}
      }
      if (command === 'branch_checkout_at' || command === 'sync_fetch') return {data:null, generation:8}
      if (command === 'worktree_add') return {data:{entries:[]}, generation:8}
      if (command === 'azure_pr_diff') return {files:[], truncated:false}
      if (repos[provider] && command.endsWith('_projects_page')) {
        const {page, search} = args.input
        if (provider === 'gitlab' && !search && page === 1 && !window.__initialForgeLoaded) {
          await new Promise((resolve) => { window.__finishInitialForgeLoad = resolve })
          window.__initialForgeLoaded = true
        }
        if (search === 'hors-ligne') throw {code:'network.unavailable', message:'Catalogue inaccessible'}
        const items = search === 'introuvable' ? [] : [project(repos[provider], page)]
        return {items, page, perPage:1, nextPage:page === 1 && items.length ? 2 : undefined, notModified:false, fromCache:false}
      }
      if (repos[provider] && command.endsWith('_repo_link_get')) return links.get(provider + ':' + args.repoId) ?? null
      if (repos[provider] && command.endsWith('_repo_link')) return null
      if (repos[provider] && command.endsWith('_repo_link_manual')) {
        const {repoId, projectId} = args
        const remote = project(repos[provider], projectId - repos[provider][0] + 1)
        const link = {repoId, projectId, instanceId:provider + '_test', name:remote.name, webUrl:remote.webUrl, pathWithNamespace:remote.pathWithNamespace, matchKind:'manual'}
        links.set(provider + ':' + repoId, link)
        return link
      }
      if (repos[provider] && /_(mr|pr)_page$/.test(command)) {
        const projectId = args.input.projectId ?? repos[provider][0]
        const items = [{
          id:42, iid:42, projectId, title:'Revue de démonstration', description:'Changements de la branche.',
          state:'opened', sourceBranch:'feature/login', targetBranch:'main', draft:false,
          author:{id:1, username:'alex', name:'Alex'}, webUrl:repos[provider][3] + '/review/42',
          userNotesCount:0, labels:[], assignees:[], reviewers:[], hasConflicts:false, workInProgress:false,
          sha:'1'.repeat(40),
        }]
        counts[provider] = items[0]
        return {items, page:1, perPage:25, notModified:false, fromCache:false}
      }
      if (repos[provider] && /_(mr|pr)_get$/.test(command)) return counts[provider]
      if (repos[provider] && /_(mr|pr)_(pipelines|approvals|discussions|jobs)$/.test(command)) {
        if (command.endsWith('_discussions')) return {items:[], page:1, perPage:25, notModified:false, fromCache:false}
        if (command.endsWith('_approvals')) return {state:{approved:false, approvedBy:[], approvalsRequired:0, approvalsLeft:0}}
        if (command.endsWith('_jobs')) return {items:[]}
        return []
      }
      return original(command,args)
    }
    window.__forgeOriginalInvoke = original
  })()`)
  const findButton = (selector, label) => evaluate(client, `(() => {
    const target = [...document.querySelectorAll(${JSON.stringify(selector)})].find((item) => item.textContent.trim() === ${JSON.stringify(label)})
    if (!target || target.disabled) return false
    target.click()
    return true
  })()`)
  const setField = (selector, value, submit = false) => evaluate(client, `(() => {
    const field = document.querySelector(${JSON.stringify(selector)})
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value').set.call(field, ${JSON.stringify(value)})
    field.dispatchEvent(new Event(field.tagName === 'SELECT' ? 'change' : 'input', { bubbles:true }))
    if (${submit}) setTimeout(() => field.form.requestSubmit(), 0)
  })()`)
  const cancel = () => findButton('[role="alertdialog"] button', 'Annuler')
  const confirm = (label) => findButton('[role="alertdialog"] button', label)
  const openAssociation = async (provider, suffix) => {
    await click(`#${provider}-panel-projects button[aria-label*="${suffix}"]`)
    await waitFor(client, `Boolean(document.querySelector('[role="alertdialog"]'))`, provider + ' association confirmation')
  }
  for (const [provider, first, second] of [['gitlab','gl-first','gl-second'],['github','gh-first','gh-second'],['azure','front','api']]) {
    const panel = '#' + provider + '-panel-projects'
    await openForge(provider)
    if (provider === 'gitlab') {
      await waitFor(client, `document.querySelector('${panel} [role="status"] img')?.complete && Boolean(window.__finishInitialForgeLoad)`, 'animated repository loading state')
      await check('repositories-loader-uses-beebranch-mark', `(() => {
        const status = document.querySelector('${panel} [role="status"]')
        return status.textContent.includes('Chargement des dépôts') && status.querySelector('img').naturalWidth > 0
      })()`)
      await check('repository-tab-pads-hover-area', `(() => {
        const style = getComputedStyle(document.querySelector('#gitlab-tab-projects'))
        return parseFloat(style.paddingInlineStart) >= 8 && parseFloat(style.paddingInlineEnd) >= 8
      })()`)
      await delay(1100)
      await screenshot('hub-gitlab-loading.png')
      await evaluate(client, 'window.__finishInitialForgeLoad()')
    }
    await waitFor(client, `Boolean(document.querySelector('${panel} button[aria-label*="${first}"]:not(:disabled)'))`, provider + ' catalogue loaded')
    await click(`${panel} label input[type="checkbox"]`)
    await waitFor(client, `Boolean(document.querySelector('${panel} button[aria-expanded="true"]'))`, provider + ' repository group')
    await click(`${panel} button[aria-expanded="true"]`)
    await check(provider + '-group-collapses-with-lucide', `document.querySelector('${panel} button[aria-expanded="false"] svg') !== null && document.querySelector('${panel} article') === null`)
    await click(`${panel} button[aria-expanded="false"]`)
    await click(`${panel} label input[type="checkbox"]`)
    await check(provider + '-official-brand', `(() => {
      const brand = document.querySelector('[data-forge-link="${provider}"] [data-brand="${provider}"]')
      return '${provider}' === 'github' ? getComputedStyle(brand.firstElementChild).maskImage !== 'none' : brand.querySelector('img')?.naturalWidth > 0
    })()`)
    await openAssociation(provider, first)
    await check(provider + '-association-target', `document.querySelector('[role="alertdialog"]').textContent.includes('beebranch-demo')`)
    await cancel()
    await check(provider + '-association-cancel', `!window.__forgeCalls.some(([cmd]) => cmd === '${provider}_repo_link_manual')`)
    await openAssociation(provider, first)
    await confirm('Confirmer l’association')
    await waitFor(client, `document.querySelector('section[aria-label="Association du dépôt"]').textContent.includes('${first}')`, provider + ' association saved')
    await check(provider + '-association-local-scope', `window.__forgeCalls.some(([cmd,args]) => cmd === '${provider}_repo_link_manual' && args.repoId === 'repo_demo')`)
    await setField(`${panel} input[type="search"]`, 'recherche', true)
    await waitFor(client, `window.__forgeCalls.some(([cmd,args]) => cmd === '${provider}_projects_page' && args.input.search === 'recherche')`, provider + ' search')
    await setField(`${panel} input[type="search"]`, 'brouillon non soumis')
    await evaluate(client, `[...document.querySelectorAll('${panel} button')].find((item) => item.textContent.includes('2') && item.parentElement.id === '${provider}-panel-projects').click()`)
    await waitFor(client, `window.__forgeCalls.some(([cmd,args]) => cmd === '${provider}_projects_page' && args.input.page === 2 && args.input.search === 'recherche')`, provider + ' applied search paginates')
    await waitFor(client, `Boolean(document.querySelector('${panel} button[aria-label*="${second}"]:not(:disabled)'))`, provider + ' second page')
    await openAssociation(provider, second)
    await check(provider + '-replace-mentions-previous-link', `document.querySelector('[role="alertdialog"]').textContent.includes('${first}')`)
    await confirm('Confirmer l’association')
    await waitFor(client, `document.querySelector('section[aria-label="Association du dépôt"]').textContent.includes('${second}')`, provider + ' replacement saved')
    await setField(`${panel} input[type="search"]`, 'hors-ligne', true)
    await waitFor(client, `document.querySelector('${panel}').textContent.includes('Catalogue inaccessible')`, provider + ' visible catalogue error')
    await setField(`${panel} input[type="search"]`, 'introuvable', true)
    await waitFor(client, `document.querySelector('${panel} article') === null && !document.querySelector('${panel}').textContent.includes('Catalogue inaccessible')`, provider + ' empty search clears the error')
    if (provider === 'azure') {
      await click('#azure-tab-reviews')
      await waitFor(client, `Boolean([...document.querySelectorAll('#azure-panel-reviews button')].find((item) => item.textContent.includes('Revue de démonstration')))`, 'Azure pull request listed')
      await check('azure-reviews-use-linked-repository', `window.__forgeCalls.some(([cmd,args]) => cmd === 'azure_pr_page' && args.input.projectId === 72 && args.input.repoId === 'repo_demo')`)
      await evaluate(client, `[...document.querySelectorAll('#azure-panel-reviews button')].find((item) => item.textContent.includes('Revue de démonstration')).click()`)
      await waitFor(client, `window.__forgeCalls.some(([cmd,args]) => cmd === 'azure_pr_get' && args.projectId === 72)`, 'Azure pull request detail')
      await waitFor(client, `Boolean(document.querySelector('[aria-label="Détail de la revue"]'))`, 'Azure review controls')
      await findButton('[aria-label="Détail de la revue"] button', 'Diff')
      await waitFor(client, `window.__forgeCalls.some(([cmd,args]) => cmd === 'azure_pr_diff' && args.input.projectId === 72)`, 'Azure diff for associated repository')
      await findButton('[aria-label="Détail de la revue"] button', 'Discussions (0)')
      await waitFor(client, `window.__forgeCalls.some(([cmd,args]) => cmd === 'azure_pr_discussions' && args.input.projectId === 72)`, 'Azure discussions for associated repository')
      await findButton('[aria-label="Détail de la revue"] button', 'Jobs')
      await waitFor(client, `window.__forgeCalls.some(([cmd,args]) => cmd === 'azure_pr_jobs' && args.input.projectId === 72)`, 'Azure jobs for associated repository')
      await findButton('#azure-panel-reviews button', 'Checkout la branche')
      await waitFor(client, `window.__forgeCalls.some(([cmd,args]) => cmd === 'branch_checkout_at' && args.request.repoId === 'repo_demo' && args.request.start === 'refs/remotes/origin/feature/login')`, 'atomic review checkout')
      await check('azure-remote-review-checkout-runs-once', `window.__forgeCalls.filter(([cmd]) => cmd === 'branch_checkout_at').length === 1 && !window.__forgeCalls.some(([cmd]) => cmd === 'branch_create' || cmd === 'branch_checkout')`)
      await evaluate(client, `window.__pickerSelection = '/tmp/forge-review-worktree'`)
      await findButton('#azure-panel-reviews button', 'Checkout dans un worktree')
      await waitFor(client, `window.__forgeCalls.some(([cmd,args]) => cmd === 'worktree_add' && args.request.repoId === 'repo_demo' && args.request.path === '/tmp/forge-review-worktree')`, 'review worktree checkout')
      await screenshot('hub-azure-reviews.png')
      await click('#azure-tab-connection')
      await findButton('#azure-panel-connection button', 'Déconnecter')
      await waitFor(client, `Boolean(document.querySelector('[role="alertdialog"]'))`, 'Azure disconnect confirmation')
      await cancel()
      await check('azure-disconnect-cancelled', `!window.__forgeCalls.some(([cmd]) => cmd === 'azure_disconnect')`)
      await findButton('#azure-panel-connection button', 'Déconnecter')
      await confirm('Déconnecter')
      await waitFor(client, `document.querySelector('[data-forge-link="azure"] small').textContent === 'Non connecté'`, 'Azure rail after disconnection')
      await click('#azure-tab-projects')
      await findButton('#azure-panel-projects button', 'Configurer la connexion')
      await setField('#azure-panel-connection input[placeholder^="https://dev.azure.com"]', 'https://dev.azure.com/atelier')
      await setField('#azure-panel-connection input[type="password"]', 'test-pat')
      await evaluate(client, `document.querySelector('#azure-panel-connection form').requestSubmit()`)
      await waitFor(client, `document.querySelector('[data-forge-link="azure"] small').dataset.state === 'connected'`, 'Azure rail after token connection')
      await screenshot('hub-azure-projects.png')
      await evaluate(client, `window.__pickerSelection = '/tmp/forge-secondary'`)
      await click('header button[aria-label="Ouvrir un dépôt"]')
      await waitFor(client, `Boolean(document.querySelector('button[title="/tmp/forge-secondary"][aria-current="page"]'))`, 'second local repository opened')
      await openForge('azure')
      const picker = 'select[aria-label="Dépôt local"]'
      await waitFor(client, `document.querySelector('${picker}')?.value === 'repo_forge_secondary'`, 'second repository selected')
      await waitFor(client, `document.querySelector('section[aria-label="Association du dépôt"]').textContent.includes('Aucune association')`, 'second repository has no link')
      await click('#azure-tab-reviews')
      await setField(picker, 'repo_demo')
      await waitFor(client, `document.querySelector('${picker}')?.value === 'repo_demo' && document.querySelector('#azure-tab-reviews').getAttribute('aria-selected') === 'true' && document.querySelector('section[aria-label="Association du dépôt"]').textContent.includes('Trace/api')`, 'switch keeps review tab and restores first repository link')
      await check('azure-switches-local-repository-within-hub', `document.querySelector('[data-central-editor="azure"]')?.textContent.includes('Intégrations')`)
      await click('button[aria-label="Fermer forge-secondary"]')
      await waitFor(client, `!document.querySelector('button[title="/tmp/forge-secondary"]')`, 'second repository closed')

    }
    await click('button[aria-label="Fermer le panneau et revenir à l’arbre"]')
  }
  await evaluate(client, `window.__TAURI_INTERNALS__.invoke = window.__forgeOriginalInvoke`)

  await evaluate(client, `(() => {
    const original = window.__TAURI_INTERNALS__.invoke
    window.__workspaceHubCalls = []
    window.__hubWorkspaces = []
    const hubViews = new Map()
    window.__TAURI_INTERNALS__.invoke = async (command, args) => {
      window.__workspaceHubCalls.push([command,args])
      if (command === 'repo_open' && args.path.startsWith('/tmp/hub-')) {
        const base = await original(command, args)
        const name = args.path.split('/').at(-1)
        const view = { ...base, repo: { ...base.repo, name, repoId:name, worktree:args.path } }
        hubViews.set(name, view)
        return view
      }
      if (command === 'repo_get_state' && hubViews.has(args.repoId)) return hubViews.get(args.repoId)
      if (command === 'workspace_list') return window.__hubWorkspaces
      if (command === 'workspace_create') {
        const created = { id:'ws_hub_' + window.__hubWorkspaces.length, name:args.request.name, repos:[], createdAt:1, updatedAt:1 }
        window.__hubWorkspaces = [...window.__hubWorkspaces, created]; return created
      }
      if (command === 'workspace_add_repo') {
        if (args.request.path === '/tmp/not-git') throw { code:'repo.not_git', message:'Not a Git repository' }
        const workspace = window.__hubWorkspaces.find((item) => item.id === args.request.workspaceId)
        const updated = { ...workspace, repos:[...workspace.repos, { path:args.request.path, name:args.request.path.split('/').at(-1), addedAt:1 }] }
        window.__hubWorkspaces = window.__hubWorkspaces.map((item) => item.id === updated.id ? updated : item)
        return updated
      }
      if (command === 'workspace_status') {
        const workspace = window.__hubWorkspaces.find((item) => item.id === args.request.workspaceId)
        return (workspace?.repos ?? []).map((repo) => ({ path:repo.path, name:repo.name, available:true, repoId:'repo_demo', state:{ head:{kind:'branch', name:'main'}, worktree:{staged:0,unstaged:0,untracked:0,conflicted:0}, conflicts:{files:[]} } }))
      }
      return original(command,args)
    }
    return true
  })()`)
  await click('button[aria-label="Sélecteur de workspace"]')
  await evaluate(client, `Array.from(document.querySelectorAll('[role="menu"] button')).find((button) => button.textContent.includes('Gérer les workspaces')).click()`)
  await waitFor(client, `document.querySelector('input[aria-label="Nom du nouveau workspace"]') !== null`, 'workspace creation')
  await screenshot('hub-workspace-create.png')
  const picker = async (selection) => {
    await evaluate(client, `(() => { window.__pickerSelection = ${JSON.stringify(selection)}; return true })()`)
    await evaluate(client, `Array.from(document.querySelectorAll('[data-central-editor="workspaces"] button')).find((button) => button.textContent.includes('Choisir des dépôts')).click()`)
    await delay(100)
  }
  await picker(null)
  await check('workspace-picker-cancel-no-mutation', `!window.__workspaceHubCalls.some(([name]) => name === 'workspace_create' || name === 'workspace_add_repo')`)
  await picker(['/tmp/hub-one', '/tmp/hub-two', '/tmp/hub-one'])
  await check('workspace-native-multiple-picker', `window.__pickerCalls.at(-1).directory === true && window.__pickerCalls.at(-1).multiple === true`)
  await check('workspace-draft-deduplicated', `document.querySelectorAll('[class*="draftRepo"]').length === 2 && !window.__workspaceHubCalls.some(([name]) => name === 'workspace_add_repo')`)
  await evaluate(client, `(() => {
    const input = document.querySelector('input[aria-label="Nom du nouveau workspace"]')
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'Mon équipe')
    input.dispatchEvent(new Event('input', {bubbles:true})); return true
  })()`)
  await screenshot('hub-workspace-ready.png')
  await evaluate(client, `Array.from(document.querySelectorAll('[data-central-editor="workspaces"] button')).find((button) => button.textContent.trim() === 'Créer et ouvrir').click()`)
  await waitFor(client, `document.querySelector('#workspace-detail-title')?.textContent === 'Mon équipe'`, 'created workspace')
  await check('workspace-created-with-picked-folders', `window.__workspaceHubCalls.filter(([name]) => name === 'workspace_add_repo').length === 2 && window.__hubWorkspaces[0].repos.length === 2`)
  await check('workspace-manual-path-optional', `!document.querySelector('details[class*="manualPath"]')?.open`)
  await screenshot('hub-workspace-created.png')
  await picker(['/tmp/hub-two', '/tmp/hub-three'])
  await waitFor(client, `window.__hubWorkspaces[0].repos.length === 3`, 'add repository with native picker')
  await check('workspace-existing-add-deduplicated', `window.__workspaceHubCalls.filter(([name]) => name === 'workspace_add_repo').length === 3`)
  const openAll = 'button[title="Ouvrir tous les dépôts du workspace"]'
  await waitFor(client, `document.querySelector('${openAll}')?.disabled === false`, 'missing workspace tab')
  await evaluate(client, `window.__beforeOpenAll = window.__workspaceHubCalls.length`)
  await click(openAll)
  await waitFor(client, `document.querySelector('button[title="Tous les dépôts sont déjà ouverts"]')?.disabled`, 'all workspace tabs open')
  await check('workspace-open-only-missing', `(() => {
    const calls = window.__workspaceHubCalls.slice(window.__beforeOpenAll)
    const opens = calls.filter(([name]) => name === 'repo_open')
    return opens.length === 1 && opens[0][1].path === '/tmp/hub-three' && !calls.some(([name]) => name === 'repo_close_checked')
  })()`)
  const beforeLimit = await evaluate(client, `window.__workspaceHubCalls.filter(([name]) => name === 'workspace_add_repo').length`)
  await picker(Array.from({length:21}, (_, index) => '/tmp/hub-over-limit-' + index))
  await waitFor(client, `document.querySelector('[data-central-editor="workspaces"] [role="alert"]')?.textContent.includes('maximum 20')`, 'workspace repository limit')
  await check('workspace-picker-enforces-limit', `window.__workspaceHubCalls.filter(([name]) => name === 'workspace_add_repo').length === ${beforeLimit}`)
  await picker('/tmp/not-git')
  await waitFor(client, `document.querySelector('[data-central-editor="workspaces"] [role="alert"]')?.textContent.includes("Ce dossier n'est pas un dépôt Git.")`, 'invalid folder feedback')
  await check('workspace-invalid-folder-keeps-repositories', `window.__hubWorkspaces[0].repos.length === 3`)
  for (const width of [1440, 1024, 390]) {
    await client.send('Emulation.setDeviceMetricsOverride', { width, height:900, deviceScaleFactor:1, mobile:false })
    await delay(60)
    await check('workspace-manager-fits-' + width, `document.documentElement.scrollWidth <= innerWidth && (() => {
      const root = document.querySelector('[class*="workspaceDetail"]').parentElement
      return root.scrollWidth <= root.clientWidth + 1
    })()`)
  }
  await client.send('Emulation.setDeviceMetricsOverride', { width:1440, height:900, deviceScaleFactor:1, mobile:false })
  await click('button[aria-label="Fermer le panneau et revenir à l’arbre"]')
}
