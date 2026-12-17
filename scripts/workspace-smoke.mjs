import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'

export async function runRepositoryWorkspaceSmoke({ client, evaluate, screenshot, waitFor, delay, outDir }) {
  const results = {}
  const check = async (name, expression) => {
    results[name] = Boolean(await evaluate(client, expression))
    if (!results[name]) throw new Error('Repository workspace: ' + name)
  }
  /** Confirm the pre-operation bar opened by the last action. */
  const confirmPreview = async () => {
    await waitFor(client, `(() => { const bar = document.querySelector('[role="alertdialog"]'); const button = bar ? [...bar.querySelectorAll('button')].at(-1) : null; return Boolean(button) && !button.disabled })()`, 'operation preview')
    await evaluate(client, `(() => { const bar = document.querySelector('[role="alertdialog"]'); [...bar.querySelectorAll('button')].at(-1).click(); return true })()`)
    await delay(60)
  }
  const click = async (selector) => {
    const clicked = await evaluate(client, `(() => { const element = document.querySelector(${JSON.stringify(selector)}); element?.click(); return Boolean(element) })()`)
    if (!clicked) throw new Error('Missing action: ' + selector)
    await delay(80)
  }
  const verifyInlineWidth = async (id) => {
    for (const width of [180, 210, 320]) {
      await evaluate(client, `document.querySelector('aside[aria-label="Explorateur du dépôt"]').style.width = '${width}px'`)
      await delay(40)
      const overflow = await evaluate(client, `(() => {
        const tool = document.querySelector('[data-repository-tool="${id}"]')
        const bounds = tool.getBoundingClientRect()
        return Array.from(tool.querySelectorAll('*')).filter((element) => {
          const r = element.getBoundingClientRect()
          return r.width > 0 && r.height > 0 && (r.left < bounds.left - 1 || r.right > bounds.right + 1)
        }).map((element) => ({ tag:element.tagName, cls:element.className, text:element.textContent.slice(0,80) }))
      })()`)
      if (overflow.length) throw new Error('Overflow ' + id + ' at ' + width + ': ' + JSON.stringify(overflow.slice(0,8)))
      await check(id + '-fits-' + width, `document.querySelector('[data-repository-tool="${id}"]').getBoundingClientRect().width <= ${width}`)
    }
    await evaluate(client, `document.querySelector('aside[aria-label="Explorateur du dépôt"]').style.width = ''`)
  }
  await evaluate(client, `(() => {
    window.__workspaceCanvas = document.querySelector('canvas')
    window.__workspaceCalls = []
    window.__workspaceStashes = [{ selector:'stash@{0}', sha:'0000000000000000000000000000000000000001', timestamp:1700000000, message:'WIP on main: saved changes' }]
    const original = window.__TAURI_INTERNALS__.invoke
    window.__TAURI_INTERNALS__.invoke = async (command, args) => {
      window.__workspaceCalls.push([command, args])
      if (command === 'stash_list') return window.__workspaceStashes
      if (command === 'branch_checkout') return { data:null, generation:4 }
      if (command === 'stash_apply') return { data:{ applied:true, conflicts:[], output:'' }, generation:4 }
      if (command === 'stash_pop') { window.__workspaceStashes = []; return { data:{ applied:true, conflicts:[], output:'' }, generation:4 } }
      if (command === 'stash_create') {
        window.__workspaceStashes = [{ selector:'stash@{0}', sha:'0000000000000000000000000000000000000001', timestamp:1700000000, message:'WIP on main: new stash' }]
        return { data:'stash@{0}', generation:4 }
      }
      if (command === 'stash_drop') { window.__workspaceStashes = []; return { data:'dropped', generation:4 } }
      if (command === 'branch_create') {
        return { data: { name: args.request.name, exists:false, current:true, merged:false, ahead:0, behind:0, worktreeDirty:false }, generation:4 }
      }
      if (command === 'history_hard_reset_preview') {
        return {branch:'main', target:args.request.revision, staged:['staged.txt'],
          unstaged:['local.txt'], collisions:window.__hardResetCollision ? ['build/cache'] : [], token:'reviewed-reset'}
      }
      if (command === 'history_hard_reset') return {data:null, generation:4}
      if (command === 'history_cherry_pick') return { data:null, generation:4 }
      if (command === 'sync_pull') {
        return { data:{ kind:'pull', output:'', cancelled:false, headBefore:'aaaa', headAfter:'bbbb', behindUpstream:0 }, generation:4 }
      }
      if (command === 'sync_push') {
        return { data:{ kind:'push', output:'', cancelled:false }, generation:4 }
      }
      const result = await original(command, args)
      if (command === 'branch_integration_preview' && window.__workspaceFastForwardMoved) {
        return { ...result, fastForward:false, behind:1 }
      }
      if (command === 'diff_get' && window.__workspaceSingleDiff) result.data.files = result.data.files.slice(0, 1)
      if (command === 'repo_refresh') result.generation = window.__workspaceRefresh = (window.__workspaceRefresh ?? 90) + 1
      if (window.__withoutUpstream && ['repo_refresh', 'repo_get_state'].includes(command)) {
        return { ...result, state:{ ...result.state, head:{ ...result.state.head, upstream:undefined } } }
      }
      if (command === 'graph_page' && result.rows?.length) result.rows[0] = { ...result.rows[0], stash:'stash@{0}' }
      return result
    }
    window.__generationOverride = 4
    window.__emitTauriEvent('repo://changed', { repoId:'repo_demo', generation:4, areas:['state'] })
    return true
  })()`)
  await waitFor(client, `document.querySelector('[data-stash="stash@{0}"]') !== null`, 'stash in repository tree')
  const rowHeight = Number(await evaluate(client, `document.querySelector('canvas').dataset.rowHeight`))
  if (!rowHeight) throw new Error('Repository workspace: canvas row height')
  await check('one-repository-explorer', `document.querySelectorAll('aside[aria-label="Explorateur du dépôt"]').length === 1`)
  await check('destination-rail', `document.querySelector('aside button[data-view="workspaces"]') !== null`)
  const toolbarPull = `[...document.querySelectorAll('[aria-label="Actions Git"] button')].find((button) => button.textContent.trim() === 'Pull')`
  const pullCalls = `window.__workspaceCalls.filter(([command]) => command === 'sync_pull')`
  await waitFor(client, `${toolbarPull}?.disabled === false`, 'pull available')
  await evaluate(client, `${toolbarPull}.click()`)
  await waitFor(client, `${pullCalls}.length === 1 && ${toolbarPull}?.disabled === false`, 'direct pull')
  await check('pull-runs-on-current-branch-without-confirmation', `(() => {
    const { remote, branch, expectedLocalBranch } = ${pullCalls}[0][1].request
    return remote === 'origin' && branch === 'main' && expectedLocalBranch === 'main'
      && !document.querySelector('[role="alertdialog"]')
      && document.querySelector('canvas') === window.__workspaceCanvas
  })()`)

  const refreshRepo = `document.querySelector('button[aria-label^="Rafraîchir l"]')`
  await evaluate(client, `window.__withoutUpstream = true; ${refreshRepo}.click()`)
  await waitFor(client, `${toolbarPull}?.disabled === false`, 'pull available without upstream')
  await evaluate(client, `${toolbarPull}.click()`)
  await waitFor(client, `document.body.innerText.includes('Configurez une branche distante suivie')`, 'missing upstream feedback')
  await check('pull-without-upstream-keeps-toolbar-and-history', `
    ${pullCalls}.length === 1 && Boolean(${toolbarPull})
    && !document.querySelector('[role="alertdialog"]')
    && document.querySelector('canvas') === window.__workspaceCanvas
  `)
  await evaluate(client, `window.__withoutUpstream = false; ${refreshRepo}.click()`)
  await waitFor(client, `${toolbarPull}?.disabled === false`, 'repository refreshed with upstream')
  await check('no-extra-branch-panel', `!document.querySelector('#branch-list-panel')`)
  await check('repository-sections', `['local','remotes','tags','stash','worktrees','submodules','mrs','prs','search'].every((id) => document.querySelector('[data-repository-section="' + id + '"]')) && !document.querySelector('[data-repository-section="operations"]')`)
  await check('graph-fills-height', `document.querySelector('canvas').getBoundingClientRect().height > 600`)
  await check('repo-tabs-fill-header', `(() => {
    const header = document.querySelector('header').getBoundingClientRect()
    const tab = document.querySelector('[aria-label="Dépôts ouverts"] > div').getBoundingClientRect()
    return Math.abs(header.height - tab.height) <= 1
  })()`)
  await client.send('Input.dispatchMouseEvent', { type:'mouseMoved', x: 8, y: 200 })
  await evaluate(client, `document.querySelector('[aria-label="Dépôts ouverts"]').style.maxWidth = '80px'`)
  await waitFor(client, `document.querySelector('[data-tab-overlay][data-overflow="true"]') !== null`, 'repo tab overlay overflow')
  await delay(80)
  await check('repo-tabs-overlay-keeps-header-height', `(() => {
    const strip = document.querySelector('[aria-label="Dépôts ouverts"]')
    const tab = strip.querySelector(':scope > div')
    const header = document.querySelector('header')
    const bar = document.querySelector('[data-tab-overlay]')
    strip.scrollLeft = 24
    return Math.abs(header.getBoundingClientRect().height - tab.getBoundingClientRect().height) <= 1
      && getComputedStyle(strip).overflowX === 'hidden'
      && strip.offsetHeight - strip.clientHeight === 0
      && Number(getComputedStyle(bar).opacity) < 0.05
  })()`)
  await screenshot('ux-topbar-overflow.png')
  const overflowHover = await evaluate(client, `(() => {
    const strip = document.querySelector('[aria-label="Dépôts ouverts"]').getBoundingClientRect()
    return { x: strip.left + Math.min(48, strip.width / 2), y: strip.top + strip.height / 2 }
  })()`)
  await client.send('Input.dispatchMouseEvent', { type:'mouseMoved', x: overflowHover.x, y: overflowHover.y })
  await delay(180)
  await check('repo-tabs-overlay-appears-on-hover', `Number(getComputedStyle(document.querySelector('[data-tab-overlay]')).opacity) > 0.9`)
  await screenshot('ux-topbar-overflow-hover.png')
  await evaluate(client, `document.querySelector('[aria-label="Dépôts ouverts"]').style.maxWidth = ''`)
  await client.send('Input.dispatchMouseEvent', { type:'mouseMoved', x: 8, y: 200 })
  await delay(80)
  // Dwell on the feature badge: only its ancestry should keep full contrast.
  await evaluate(client, `(() => { const canvas = document.querySelector('canvas'); canvas.parentElement.scrollTop = 0; canvas.parentElement.dispatchEvent(new Event('scroll')); })()`)
  await delay(60)
  await check('graph-head-x-published', `Number(document.querySelector('canvas').dataset.headX) > 0`)
  await check('wip-node-aligns-with-head-lane', `(() => {
    const canvas = document.querySelector('canvas')
    const marker = document.querySelector('[data-role="wip-node"]')
    if (!canvas || !marker) return false
    const headX = Number(canvas.dataset.headX)
    const canvasLeft = canvas.getBoundingClientRect().left
    const box = marker.getBoundingClientRect()
    return Math.abs(box.left + box.width / 2 - (canvasLeft + headX)) <= 2
  })()`)
  await check('graph-chip-stem-reaches-node', `(() => {
    const canvas = document.querySelector('canvas')
    const ctx = canvas.getContext('2d')
    if (!canvas || !ctx) return false
    const scale = canvas.width / canvas.getBoundingClientRect().width
    const headX = Number(canvas.dataset.headX)
    const rowH = Number(canvas.dataset.rowHeight)
    const y = Math.round((rowH / 2) * scale)
    for (const dx of [16, 20, 24, 28, 36, 48]) {
      const x = Math.round((headX - dx) * scale)
      if (x < 0) continue
      const px = ctx.getImageData(x, y, 1, 1).data
      if (px[3] > 80 && px[0] + px[1] + px[2] > 80) return true
    }
    return false
  })()`)
  await check('graph-chip-stem-inactive-is-dim', `(() => {
    const canvas = document.querySelector('canvas')
    const ctx = canvas.getContext('2d')
    if (!canvas || !ctx) return false
    const scale = canvas.width / canvas.getBoundingClientRect().width
    const headX = Number(canvas.dataset.headX)
    const rowH = Number(canvas.dataset.rowHeight)
    const sample = (row) => {
      const y = Math.round((row * rowH + rowH / 2) * scale)
      let max = 0
      for (const dx of [16, 20, 24, 28, 36, 48]) {
        const x = Math.round((headX - dx) * scale)
        if (x < 0) continue
        max = Math.max(max, ctx.getImageData(x, y, 1, 1).data[3])
      }
      return max
    }
    const head = sample(0)
    const other = sample(5)
    return head > 80 && other > 0 && other < head * 0.45
  })()`)
  await check('wip-has-no-stem', `!document.querySelector('[data-role="wip-stem"], [data-role="wip-link"]')`)
  const featurePoint = await evaluate(client, `(() => { const b = document.querySelector('canvas').getBoundingClientRect(); return { x:b.left+20, y:b.top+12*${rowHeight}+15 } })()`)
  await client.send('Input.dispatchMouseEvent', { type:'mouseMoved', x:featurePoint.x, y:featurePoint.y })
  await delay(100)
  await check('graph-branch-focus-waits-for-dwell', `!document.querySelector('canvas').dataset.branchFocus`)
  await evaluate(client, `(() => {
    const canvas = document.querySelector('canvas')
    window.__focusPixels = (row) => {
      const scale = canvas.width / canvas.getBoundingClientRect().width
      return Array.from(canvas.getContext('2d').getImageData(0, Math.round(row * ${rowHeight} * scale), canvas.width, Math.round(${rowHeight} * scale)).data).join(',')
    }
    window.__beforeFocus = [window.__focusPixels(2), window.__focusPixels(13)]
  })()`)
  await delay(500)
  await check('graph-branch-focus-activates', `document.querySelector('canvas').dataset.branchFocus === '000000000000000000000000000000000000000d'`)
  await check('graph-branch-focus-dims-unrelated-row', `window.__focusPixels(2) !== window.__beforeFocus[0]`)
  await check('graph-branch-focus-preserves-ancestor-row', `window.__focusPixels(13) === window.__beforeFocus[1]`)
  await screenshot('workspace-branch-focus.png')
  await client.send('Input.dispatchMouseEvent', { type:'mouseMoved', x:featurePoint.x, y:featurePoint.y - 12 * rowHeight - 40 })
  await delay(60)
  await check('graph-branch-focus-clears-on-leave', `!document.querySelector('canvas').dataset.branchFocus && window.__focusPixels(2) === window.__beforeFocus[0]`)
  await client.send('Input.dispatchMouseEvent', { type:'mouseMoved', x:featurePoint.x, y:featurePoint.y })
  await evaluate(client, `document.querySelector('canvas').parentElement.dispatchEvent(new Event('scroll'))`)
  await delay(500)
  await check('graph-branch-focus-cancels-pending-on-scroll', `!document.querySelector('canvas').dataset.branchFocus`)
  await screenshot('workspace-tree.png')
  await evaluate(client, `document.documentElement.dataset.density = 'compact'`)
  await delay(300)
  await screenshot('workspace-graph-compact.png')
  await evaluate(client, `document.documentElement.dataset.density = 'comfortable'`)

  // A tag row reveals the commit the tag points at: an annotated tag stores a
  // tag object, which is never a row of the history. The reveal runs in an
  // effect after the click, and the mock tag targets a commit below the fold.
  await click('[data-repository-section="tags"] button[aria-expanded]')
  await click('[data-ref="refs/tags/v0.1"]')
  await waitFor(client, `document.querySelector('[data-role="graph-selection"]').textContent === 'Commit 301 — fix graph lanes'`, 'tag reveals its commit')
  await check('tag-row-reveals-commit', `(() => {
    const row = document.querySelector('[data-ref="refs/tags/v0.1"]')
    const selection = document.querySelector('[data-role="graph-selection"]').textContent
    const canvas = document.querySelector('canvas')
    let scroller = canvas && canvas.parentElement
    while (scroller && !(scroller.scrollHeight > scroller.clientHeight)) scroller = scroller.parentElement
    return row.getAttribute('aria-current') === 'true'
      && selection === 'Commit 301 — fix graph lanes'
      && Boolean(scroller) && scroller.scrollTop > 0
      && Boolean(document.querySelector('aside[aria-label="Détail du commit"]'))
  })()`)
  await click('[data-repository-section="tags"] button[aria-expanded]')

  for (const id of ['remotes', 'tags', 'stash']) {
    await click(`[data-repository-section="${id}"] button[aria-expanded]`)
    await check(id + '-expands-in-place', `document.querySelector('#repository-${id}').hidden === false && document.querySelector('canvas') === window.__workspaceCanvas && document.querySelector('canvas').getBoundingClientRect().height > 600 && !document.querySelector('[data-central-editor]')`)
    await click(`[data-repository-section="${id}"] button[aria-expanded]`)
  }
  await click('[data-repository-section="remotes"] button[aria-expanded]')
  await click('[data-repository-section="remotes"] [data-add]')
  await waitFor(client, `document.querySelector('#remote-dialog-title') !== null`, 'add remote dialog')
  await check('remote-add-opens-dialog', `document.querySelector('#remote-dialog-title').textContent.includes('Ajouter un remote') && document.querySelector('canvas') === window.__workspaceCanvas`)
  await evaluate(client, `[...document.querySelectorAll('[role="dialog"] button')].find((button) => button.textContent.trim() === 'Annuler')?.click()`)
  await waitFor(client, `document.querySelector('#remote-dialog-title') === null`, 'remote dialog closed')
  await click('[data-repository-section="remotes"] button[aria-expanded]')
  for (const id of ['worktrees', 'submodules', 'mrs', 'prs', 'search']) {
    await click(`[data-repository-section="${id}"]`)
    await waitFor(client, `document.querySelector('[data-central-editor="${id}"]') !== null`, 'center ' + id)
    await check(id + '-opens-in-center', `document.querySelector('canvas').closest('[hidden]') !== null && Boolean(document.querySelector('[data-central-editor="${id}"]'))`)
    await click('[data-central-close]')
    await waitFor(client, `document.querySelector('[data-central-editor]') === null`, 'closed ' + id)
  }
  // Sync, activity, tools and patches left the repository navigator. They open
  // from the left menu, still beside the graph.
  if (await evaluate(client, `document.querySelector('aside[aria-label="Navigation principale"]').dataset.compact === 'true'`)) {
    await click('aside[aria-label="Navigation principale"] button[aria-label="Agrandir la navigation"]')
  }
  for (const id of ['sync', 'activity', 'tools', 'patches']) {
    await click(`aside[aria-label="Navigation principale"] button[data-view="${id}"]`)
    await waitFor(client, `document.querySelector('[data-repository-tool="${id}"]') !== null`, 'inline ' + id)
    await check(id + '-opens-beside-graph', `document.querySelector('canvas') === window.__workspaceCanvas && document.querySelector('canvas').getBoundingClientRect().height > 600 && !document.querySelector('[data-central-editor]')`)
    await verifyInlineWidth(id)
    if (id === 'sync') {
      // A forced push asks once: the force bar replaces the push summary, so
      // accepting it must send the push instead of opening a second bar.
      await waitFor(client, `(() => {
        const panel = document.querySelector('[data-repository-tool="sync"]')
        const push = [...panel.querySelectorAll('button')].find((button) => button.textContent.trim() === 'Push')
        return Boolean(push) && !push.disabled
      })()`, 'sync push enabled')
      await evaluate(client, `(() => {
        window.__syncOriginalInvoke = window.__TAURI_INTERNALS__.invoke
        window.__TAURI_INTERNALS__.invoke = async (command, args) => {
          if (command === 'sync_push') {
            window.__workspaceCalls.push([command, args])
            return { data:{ kind:'push', output:'', cancelled:false }, generation: 6 }
          }
          return window.__syncOriginalInvoke(command, args)
        }
        return true
      })()`)
      await check('sync-force-option', `(() => {
        const panel = document.querySelector('[data-repository-tool="sync"]')
        const label = [...panel.querySelectorAll('label')].find((entry) => entry.textContent.includes('force-with-lease'))
        const box = label?.querySelector('input[type="checkbox"]')
        if (!box) return false
        box.click()
        return box.checked
      })()`)
      await evaluate(client, `(() => {
        const panel = document.querySelector('[data-repository-tool="sync"]')
        const push = [...panel.querySelectorAll('button')].find((button) => button.textContent.trim() === 'Push')
        push.click()
        return true
      })()`)
      await waitFor(client, `document.querySelector('[role="alertdialog"]')?.innerText.includes('Force push') === true`, 'force push bar')
      await check('force-push-asks-before-sending', `(() => {
        const dialog = document.querySelector('[role="alertdialog"]')
        return Boolean(dialog)
          && dialog.innerText.includes('Force push')
          && !dialog.innerText.includes('Attention')
          && !(window.__workspaceCalls ?? []).some(([command, args]) => command === 'sync_push' && args.request.force === true)
      })()`)
      await evaluate(client, `([...document.querySelectorAll('[role="alertdialog"] button')].find((button) => button.textContent.trim() === 'Force push')).click()`)
      await waitFor(client, `document.querySelector('[role="alertdialog"]')?.innerText.includes('Attention') === true`, 'force push warning')
      await evaluate(client, `([...document.querySelectorAll('[role="alertdialog"] button')].find((button) => button.textContent.trim() === 'Confirmer')).click()`)
      await waitFor(client, `(window.__workspaceCalls ?? []).some(([command, args]) => command === 'sync_push' && args.request.force === true)`, 'force push sent')
      await check('force-push-asks-once', `!document.querySelector('[role="alertdialog"]')`)
      await check('force-push-sends-lease-confirmation', `(() => {
        const call = [...(window.__workspaceCalls ?? [])].reverse().find(([command, args]) => command === 'sync_push' && args.request.force === true)
        return Boolean(call) && call[1].request.confirmation.acknowledged === true && call[1].request.branch === 'main'
      })()`)
      await evaluate(client, `(() => { window.__TAURI_INTERNALS__.invoke = window.__syncOriginalInvoke; return true })()`)
      await delay(120)
    }
  }
  if (await evaluate(client, `document.querySelector('aside[aria-label="Navigation principale"]').dataset.compact !== 'true'`)) {
    await click('aside[aria-label="Navigation principale"] button[aria-label="Réduire la navigation"]')
  }
  await click('[data-repository-section="local"] [data-ref="refs/heads/feature"]')
  await waitFor(client, `document.querySelector('aside[aria-label="Détail du commit"]') !== null`, 'selected branch commit')
  await check('single-click-selects-without-checkout', `!window.__workspaceCalls.some(([name]) => name === 'branch_checkout')`)
  await evaluate(client, `(() => {
    window.__operationOverride = null; window.__conflictsOverride = { files:[] }
    window.__generationOverride = 5
    window.__emitTauriEvent('repo://changed', { repoId:'repo_demo', generation:5, areas:['state'] })
    return true
  })()`)
  await waitFor(client, `!document.body.innerText.includes('Opération en cours :')`, 'clean branch checkout state')
  const beforeCheckout = await evaluate(client, `(window.__workspaceCalls ?? []).filter(([name]) => name === 'branch_checkout').length`)
  await evaluate(client, `document.querySelector('[data-repository-section="local"] [data-ref="refs/heads/feature"]').dispatchEvent(new MouseEvent('dblclick', { bubbles:true }))`)
  await waitFor(client, `(window.__workspaceCalls ?? []).filter(([name]) => name === 'branch_checkout').length > ${beforeCheckout}`, 'direct branch checkout')
  await check('checkout-switches-without-asking', `!document.querySelector('[role="alertdialog"]') && (window.__workspaceCalls ?? []).some(([name, args]) => name === 'operation_preview' && args.request.operation.kind === 'checkout')`)
  await check('checkout-keeps-workspace', `document.querySelector('canvas') === window.__workspaceCanvas && !document.querySelector('[data-central-editor]')`)
  // A checkout Git would refuse still reads its summary first and never switches.
  await evaluate(client, `(() => {
    window.__checkoutInvoke = window.__TAURI_INTERNALS__.invoke
    window.__TAURI_INTERNALS__.invoke = async (command, args) => {
      if (command === 'operation_preview' && args.request.operation.kind === 'checkout') {
        return { commits:0, behind:0, files:0, additions:0, deletions:0, conflictCheck:'clean', conflictedFiles:[],
          stashesLocalChanges:false, upstreamMissing:false,
          blockedReason:'Terminez l’opération Git en cours avant de changer de branche.' }
      }
      return window.__checkoutInvoke(command, args)
    }
    return true
  })()`)
  await evaluate(client, `document.querySelector('[data-repository-section="local"] [data-ref="refs/heads/feature"]').dispatchEvent(new MouseEvent('dblclick', { bubbles:true }))`)
  await waitFor(client, `document.querySelector('[role="alertdialog"]')?.innerText.includes('Terminez l’opération') === true`, 'blocked checkout summary')
  await check('blocked-checkout-does-not-switch', `(window.__workspaceCalls ?? []).filter(([name]) => name === 'branch_checkout').length === ${beforeCheckout + 1}`)
  await evaluate(client, `([...document.querySelectorAll('[role="alertdialog"] button')].find((button) => button.textContent.trim() === 'Annuler')).click()`)
  await evaluate(client, `(() => { window.__TAURI_INTERNALS__.invoke = window.__checkoutInvoke; return true })()`)
  await delay(60)

  // The commit indicator stays scoped, while the panel must also list the
  // repository's pipelines: a run on another branch cannot stay invisible.
  await evaluate(client, `(() => {
    window.__pipelineInvoke = window.__TAURI_INTERNALS__.invoke
    window.__TAURI_INTERNALS__.invoke = async (command, args) => {
      if (command === 'pipeline_overview') {
        const { data: { head } } = await window.__pipelineInvoke('refs_get', args)
        return { provider:'gitlab', projectId:7, projectPath:'team/app', projectName:'app',
          projectWebUrl:'https://gitlab.example.test/team/app', branch:head.name, sha:head.oid,
          pipelines:[{ id:2301, status:'pending', refName:head.name, sha:head.oid,
            webUrl:'https://gitlab.example.test/p/2301', detailedStatus:'pending' }] }
      }
      if (command === 'pipeline_recent') {
        return [
          { id:2301, status:'running', refName:'main',
            sha:'9789562500000000000000000000000000000000',
            webUrl:'https://gitlab.example.test/p/2301', detailedStatus:'running' },
          { id:2300, status:'running', refName:'release/dev',
            sha:'9004a54200000000000000000000000000000000',
            webUrl:'https://gitlab.example.test/p/2300', detailedStatus:'running' },
        ]
      }
      if (command === 'pipeline_jobs') return []
      return window.__pipelineInvoke(command, args)
    }
    window.__generationOverride = 6
    window.__emitTauriEvent('repo://changed', { repoId:'repo_demo', generation:6, areas:['state'] })
    return true
  })()`)
  await waitFor(client, `document.querySelector('[aria-label^="État des pipelines du dépôt"]')?.textContent.includes('En attente')`, 'pipeline indicator')
  await evaluate(client, `document.querySelector('[aria-label^="État des pipelines du dépôt"]').click()`)
  await waitFor(client, `Boolean(document.querySelector('[role="tablist"] [role="tab"]'))`, 'pipeline scopes')
  await check('pipeline-panel-scopes', `(() => {
    const tabs = [...document.querySelectorAll('[role="tablist"] [role="tab"]')].map((tab) => tab.textContent.trim())
    return tabs.includes('Commit') && tabs.includes('Dépôt')
  })()`)
  await evaluate(client, `[...document.querySelectorAll('[role="tablist"] [role="tab"]')].find((tab) => tab.textContent.trim() === 'Dépôt').click()`)
  await waitFor(client, `document.body.innerText.includes('#2300')`, 'repository pipelines')
  await check('pipeline-repository-lists-other-branches', `(() => {
    const text = document.querySelector('[role="tablist"]').parentElement.innerText
    return text.includes('main') && text.includes('release/dev') && text.includes('#2300')
  })()`)
  await evaluate(client, `document.querySelector('[popover]:popover-open')?.hidePopover()`)
  await evaluate(client, `(() => { window.__TAURI_INTERNALS__.invoke = window.__pipelineInvoke; return true })()`)
  await delay(60)

  // The left navigator lists the repository's pipelines and opens one's jobs
  // without leaving the tool.
  await evaluate(client, `(() => {
    window.__historyInvoke = window.__TAURI_INTERNALS__.invoke
    window.__historyCalls = []
    window.__TAURI_INTERNALS__.invoke = async (command, args) => {
      if (command === 'pipeline_history') {
        window.__historyCalls.push(args.page ?? 1)
        if ((args.page ?? 1) > 1) return { items: [], nextPage: undefined }
        return {
          provider: 'gitlab',
          projectId: 7,
          projectPath: 'team/app',
          items: [
            { id:2303, status:'success', refName:'release/test',
              sha:'9789562500000000000000000000000000000000',
              updatedAt:'2026-11-04T16:40:00Z' },
            { id:2300, status:'running', refName:'release/dev',
              sha:'9004a54200000000000000000000000000000000',
              updatedAt:'2026-11-04T16:30:00Z' },
          ],
          nextPage: 2,
        }
      }
      if (command === 'pipeline_jobs') {
        return [
          { id:1, name:'compile', stage:'build', status:'success', duration:12.5 },
          { id:2, name:'smoke', stage:'test', status:'running', duration:3 },
        ]
      }
      if (command === 'gitlab_job_log') {
        window.__jobLogCalls = [...(window.__jobLogCalls ?? []), args.input]
        return { text: 'Compiling bee\\nbuild ok', truncated:false, bytes:24,
          sourceUrl:'https://gitlab.example.test/jobs/1', offset:0 }
      }
      return window.__historyInvoke(command, args)
    }
    return true
  })()`)
  await evaluate(client, `document.querySelector('[data-repository-section="pipelines"]').click()`)
  await waitFor(client, `Boolean(document.querySelector('[data-central-editor="pipelines"]'))`, 'pipeline history tool')
  await waitFor(client, `document.querySelector('[data-central-editor="pipelines"]').innerText.includes('#2300')`, 'pipeline history rows')
  await check('pipelines-history-lists-refs', `(() => {
    const text = document.querySelector('[data-central-editor="pipelines"]').innerText
    return text.includes('release/test') && text.includes('release/dev') && text.includes('#2303')
  })()`)
  await evaluate(client, `[...document.querySelectorAll('[data-central-editor="pipelines"] button')].find((button) => button.textContent.trim() === 'Charger plus').click()`)
  await waitFor(client, `window.__historyCalls.includes(2)`, 'pipeline history next page')
  await check('pipelines-history-keeps-first-page', `(() => {
    const text = document.querySelector('[data-central-editor="pipelines"]').innerText
    return text.includes('#2303') && text.includes('#2300')
  })()`)
  await evaluate(client, `document.querySelector('[data-central-editor="pipelines"] [data-pipeline="2300"]').click()`)
  await waitFor(client, `document.querySelector('[data-central-editor="pipelines"]').innerText.includes('smoke')`, 'pipeline jobs')
  await check('pipelines-history-opens-jobs', `(() => {
    const text = document.querySelector('[data-central-editor="pipelines"]').innerText
    const lower = text.toLowerCase()
    return text.includes('#2300') && lower.includes('build') && lower.includes('compile') && lower.includes('test')
  })()`)
  await evaluate(client, `[...document.querySelectorAll('[data-central-editor="pipelines"] button')].find((button) => button.textContent.includes('compile')).click()`)
  await waitFor(client, `document.querySelector('[role="dialog"]')?.innerText.includes('Compiling bee') === true`, 'job log dialog')
  await check('pipelines-job-log-in-app', `(() => {
    const call = (window.__jobLogCalls ?? [])[0]
    return Boolean(call) && call.projectId === 7 && call.jobId === 1
  })()`)
  await evaluate(client, `[...document.querySelectorAll('[role="dialog"] button')].find((button) => button.textContent.trim() === 'Fermer').click()`)
  await waitFor(client, `!document.querySelector('[role="dialog"]')`, 'job log closed')
  await check('pipelines-history-keeps-list', `document.querySelector('[data-central-editor="pipelines"]').innerText.includes('#2303')`)
  await click('[data-central-close]')
  await waitFor(client, `document.querySelector('[data-central-editor]') === null`, 'pipelines closed')
  await evaluate(client, `(() => { window.__TAURI_INTERNALS__.invoke = window.__historyInvoke; return true })()`)

  // Issue #19: drag a graph branch onto a left-panel local branch.
  await evaluate(client, `(() => { const c = document.querySelector('canvas'); c.parentElement.scrollTop = 0; c.parentElement.dispatchEvent(new Event('scroll')); })()`)
  await delay(80)
  // The navigator keeps its own scroll position, and focusing a section button
  // scrolls its row into view. Bring the drop target back on screen before
  // measuring: the first-open auto-fetch banner shortens the pane enough that
  // the local branches can sit above the fold.
  const navDrop = await evaluate(client, `(() => {
    const row = document.querySelector('[data-repository-section="local"] [data-ref="refs/heads/main"]')
    row.scrollIntoView({ block: 'center', inline: 'nearest' })
    const bounds = document.querySelector('canvas').getBoundingClientRect()
    const rowBounds = row.getBoundingClientRect()
    return {
      source: { x: bounds.left + 20, y: bounds.top + 12 * ${rowHeight} + 15 },
      target: { x: rowBounds.left + rowBounds.width / 2, y: rowBounds.top + rowBounds.height / 2 },
    }
  })()`)
  await client.send('Input.dispatchMouseEvent', { type:'mousePressed', button:'left', clickCount:1, buttons:1, x: navDrop.source.x, y: navDrop.source.y })
  for (const ratio of [0.2, 0.4, 0.6, 0.8, 1]) {
    await client.send('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      button: 'left',
      buttons: 1,
      x: navDrop.source.x + (navDrop.target.x - navDrop.source.x) * ratio,
      y: navDrop.source.y + (navDrop.target.y - navDrop.source.y) * ratio,
    })
    await delay(45)
  }
  await check(
    'navigator-drop-highlight',
    `document.querySelector('[data-repository-section="local"] [data-ref="refs/heads/main"][data-drop="true"]') !== null`,
  )
  await check(
    'navigator-drop-ghost',
    `(() => { const ghost = document.querySelector('[class*=dragGhost]'); return Boolean(ghost && ghost.innerText.includes('feature') && ghost.innerText.includes('main')) })()`,
  )
  await client.send('Input.dispatchMouseEvent', { type:'mouseReleased', button:'left', clickCount:1, buttons:0, x: navDrop.target.x, y: navDrop.target.y })
  await waitFor(client, `document.querySelector('[role="menu"]') !== null`, 'navigator drop menu')
  await check(
    'navigator-drop-menu',
    `(() => {
      const menu = document.querySelector('[role="menu"]')
      return Boolean(menu && menu.innerText.includes('Fusionner feature dans main') && menu.innerText.includes('Avance rapide : main sur feature') && menu.innerText.includes('Rebaser feature sur main'))
    })()`,
  )
  await evaluate(client, `document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`)
  await delay(80)
  await check('navigator-drop-cancel', `!document.querySelector('[role="menu"]')`)

  // Fusionner always creates a merge commit. Avance rapide is the action
  // that moves the branch without one.
  await client.send('Input.dispatchMouseEvent', { type:'mousePressed', button:'left', clickCount:1, buttons:1, x: navDrop.source.x, y: navDrop.source.y })
  for (const ratio of [0.2, 0.4, 0.6, 0.8, 1]) {
    await client.send('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      button: 'left',
      buttons: 1,
      x: navDrop.source.x + (navDrop.target.x - navDrop.source.x) * ratio,
      y: navDrop.source.y + (navDrop.target.y - navDrop.source.y) * ratio,
    })
    await delay(45)
  }
  await client.send('Input.dispatchMouseEvent', { type:'mouseReleased', button:'left', clickCount:1, buttons:0, x: navDrop.target.x, y: navDrop.target.y })
  await waitFor(client, `document.querySelector('[role="menu"]') !== null`, 'navigator drop menu again')
  await evaluate(client, `([...document.querySelectorAll('[role="menu"] button')].find((button) => button.textContent.includes('Fusionner feature dans main'))).click()`)
  await waitFor(client, `(window.__workspaceCalls ?? []).some(([command]) => command === 'branch_integration_start')`, 'direct merge')
  await check('navigator-drop-merge-applies-at-once', `!document.querySelector('[role="alertdialog"]')`)
  await check('navigator-drop-merge-creates-a-merge-commit', `(() => {
    const call = (window.__workspaceCalls ?? []).find(([command]) => command === 'branch_integration_start')
    return Boolean(call) && call[1].request.mode === 'merge'
      && call[1].request.source === 'feature' && call[1].request.target === 'main'
      && call[1].request.fastForward === 'never' && call[1].request.confirmation.acknowledged === true
  })()`)
  await waitFor(client, `document.body.innerText.includes('Fusion de feature appliqué')`, 'merge notice')

  // The fast-forward action stays a separate choice and sends `--ff-only`.
  await evaluate(client, `(() => {
    window.__mergeStarts = (window.__workspaceCalls ?? []).filter(([command]) => command === 'branch_integration_start').length
    return true
  })()`)
  await client.send('Input.dispatchMouseEvent', { type:'mousePressed', button:'left', clickCount:1, buttons:1, x: navDrop.source.x, y: navDrop.source.y })
  for (const ratio of [0.2, 0.4, 0.6, 0.8, 1]) {
    await client.send('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      button: 'left',
      buttons: 1,
      x: navDrop.source.x + (navDrop.target.x - navDrop.source.x) * ratio,
      y: navDrop.source.y + (navDrop.target.y - navDrop.source.y) * ratio,
    })
    await delay(45)
  }
  await client.send('Input.dispatchMouseEvent', { type:'mouseReleased', button:'left', clickCount:1, buttons:0, x: navDrop.target.x, y: navDrop.target.y })
  await waitFor(client, `document.querySelector('[role="menu"]') !== null`, 'navigator drop menu for fast-forward')
  await evaluate(client, `([...document.querySelectorAll('[role="menu"] button')].find((button) => button.textContent.includes('Avance rapide : main sur feature'))).click()`)
  await waitFor(client, `(window.__workspaceCalls ?? []).filter(([command]) => command === 'branch_integration_start').length > window.__mergeStarts`, 'fast-forward merge')
  await check('navigator-drop-fast-forward-sends-ff-only', `(() => {
    const calls = (window.__workspaceCalls ?? []).filter(([command]) => command === 'branch_integration_start')
    const call = calls[calls.length - 1]
    return Boolean(call) && call[1].request.mode === 'merge' && call[1].request.fastForward === 'only'
      && call[1].request.confirmation.acknowledged === true && !document.querySelector('[role="alertdialog"]')
  })()`)

  const openFeatureContext = async () => {
    await evaluate(client, `(() => {
      const row = document.querySelector('[data-repository-section="local"] [data-ref="refs/heads/feature"]')
      row.dispatchEvent(new MouseEvent('contextmenu', {bubbles:true, cancelable:true, clientX:220, clientY:350}))
    })()`)
    await waitFor(client, `Boolean(document.querySelector('[role="menu"]'))`, 'feature context menu')
  }
  await openFeatureContext()
  await waitFor(client, `document.querySelector('[role="menu"]').innerText.includes('Avance rapide : main sur feature')`, 'eligible context fast-forward')
  await check('context-merge-targets-current-branch', `document.querySelector('[role="menu"]').innerText.includes('Fusionner feature dans main')`)
  await evaluate(client, `[...document.querySelectorAll('[role="menu"] button')].find((item) => item.textContent.trim() === 'Fusionner feature dans main').click()`)
  await waitFor(client, `(window.__workspaceCalls ?? []).filter(([cmd,args]) => cmd === 'branch_integration_start' && args.request.mode === 'merge' && args.request.fastForward === 'never' && args.request.source === 'feature' && args.request.target === 'main').length === 2`, 'right-click merges into current branch')
  await openFeatureContext()
  await evaluate(client, `[...document.querySelectorAll('[role="menu"] button')].find((item) => item.textContent.trim() === 'Rebaser main sur feature').click()`)
  await waitFor(client, `Boolean(document.querySelector('[role="alertdialog"]'))`, 'reviewed context rebase')
  await check('rebase-requires-review', `!window.__workspaceCalls.some(([cmd,args]) => cmd === 'branch_integration_start' && args.request.mode === 'rebase')`)
  await evaluate(client, `[...document.querySelectorAll('[role="alertdialog"] button')].find((item) => item.textContent.trim() === 'Rebaser').click()`)
  await waitFor(client, `window.__workspaceCalls.some(([cmd,args]) => cmd === 'branch_integration_start' && args.request.mode === 'rebase' && args.request.source === 'main' && args.request.target === 'feature' && args.request.expected?.sourceSha && args.request.expected?.targetSha)`, 'rebase pins both reviewed tips')
  await openFeatureContext()
  await waitFor(client, `document.querySelector('[role="menu"]').innerText.includes('Avance rapide : main sur feature')`, 'fast-forward initially available')
  await evaluate(client, `(() => {
    window.__workspaceFastForwardMoved = true
    const action = [...document.querySelectorAll('[role="menu"] button')]
      .find((item) => item.textContent.includes('Avance rapide : main sur feature'))
    action.click()
  })()`)
  await waitFor(client, `document.body.innerText.includes('L’avance rapide n’est plus possible')`, 'branches diverged after the menu opened')
  await check('stale-fast-forward-does-not-run-merge', `window.__workspaceCalls.filter(([cmd,args]) =>
    cmd === 'branch_integration_start' && args.request.fastForward === 'only').length === 1`)
  await evaluate(client, `window.__workspaceFastForwardMoved = false`)

  await openFeatureContext()
  await evaluate(client, `[...document.querySelectorAll('[role="menu"] button')]
    .find((button) => button.textContent.trim() === 'Cherry-picker ce commit').click()`)
  await waitFor(client, `window.__workspaceCalls.some(([command]) => command === 'history_cherry_pick')`, 'direct cherry-pick')
  await check('single-cherry-pick-runs-without-confirmation', `
    window.__workspaceCalls.find(([command]) => command === 'history_cherry_pick')?.[1].request.shas.length === 1
    && !document.querySelector('[role="alertdialog"]')
  `)

  const openHardReset = async () => {
    await openFeatureContext()
    await evaluate(client, `[...document.querySelectorAll('[role="menu"] button')]
      .find((button) => button.textContent.includes('Réinitialiser main sur ce commit')).click()`)
    await evaluate(client, `[...document.querySelectorAll('[role="menu"] button')]
      .find((button) => button.textContent.includes('Hard — réinitialise')).click()`)
    await waitFor(client, `document.querySelector('[role="alertdialog"]')?.textContent.includes('staged.txt')`, 'hard reset preview')
  }
  await evaluate(client, 'window.__hardResetCollision = true')
  await openHardReset()
  await check('hard-reset-refuses-a-collision-before-confirmation', `(() => {
    const dialog = document.querySelector('[role="alertdialog"]')
    return dialog.innerText.includes('build/cache')
      && [...dialog.querySelectorAll('button')].find((button) => button.textContent === 'Réinitialiser (hard)').disabled
      && !window.__workspaceCalls.some(([command]) => command === 'history_hard_reset')
  })()`)
  await evaluate(client, `[...document.querySelectorAll('[role="alertdialog"] button')]
    .find((button) => button.textContent === 'Annuler').click()`)
  await evaluate(client, 'window.__hardResetCollision = false')
  await openHardReset()
  await check('hard-reset-requires-explicit-confirmation', `!window.__workspaceCalls.some(([command]) => command === 'history_hard_reset')`)
  await evaluate(client, `[...document.querySelectorAll('[role="alertdialog"] button')]
    .find((button) => button.textContent === 'Réinitialiser (hard)').click()`)
  await waitFor(client, `window.__workspaceCalls.some(([command,args]) => command === 'history_hard_reset'
    && args.request.token === 'reviewed-reset' && args.request.confirmation.acknowledged)`, 'apply reviewed hard reset')

  await click('[data-repository-section="stash"] button[aria-expanded]')
  await click('[data-stash="stash@{0}"]')
  await check('stash-selects-in-graph', `document.querySelector('[data-stash="stash@{0}"]').getAttribute('aria-current') === 'true' && !document.querySelector('[data-repository-tool="stash"], [data-central-editor]')`)
  const stashMenu = async () => {
    await evaluate(client, `document.querySelector('[data-stash="stash@{0}"]').dispatchEvent(new MouseEvent('contextmenu', { bubbles:true, cancelable:true, clientX:120, clientY:300 }))`)
    await waitFor(client, `document.querySelector('[role="menu"]') !== null`, 'stash actions')
  }
  await stashMenu()
  await check('stash-actions-on-object', `['Appliquer le stash','Appliquer et supprimer','Supprimer le stash'].every((text) => document.querySelector('[role="menu"]').textContent.includes(text))`)
  await evaluate(client, `Array.from(document.querySelectorAll('[role="menu"] button')).find((button) => button.textContent.includes('Appliquer')).click()`)
  await waitFor(client, `window.__workspaceCalls.some(([name]) => name === 'stash_apply')`, 'direct stash apply')
  await check('stash-apply-has-no-dedicated-view', `!document.querySelector('[data-repository-tool="stash"], [data-central-editor]')`)
  await screenshot('workspace-stash.png')
  // The graph row exposes the same stash operations as its repository entry.
  await evaluate(client, `(() => {
    const canvas = document.querySelector('canvas'); canvas.parentElement.scrollTop = 0
    const box = canvas.getBoundingClientRect()
    canvas.dispatchEvent(new MouseEvent('contextmenu', { bubbles:true, cancelable:true, clientX:box.left + box.width * .7, clientY:box.top + 15 }))
    return true
  })()`)
  await waitFor(client, `document.querySelector('[role="menu"]') !== null`, 'stash graph menu')
  await check('stash-actions-in-graph', `document.querySelector('[role="menu"]').textContent.includes('Appliquer et supprimer le stash')`)
  await evaluate(client, `Array.from(document.querySelectorAll('[role="menu"] button')).find((button) => button.textContent.includes('Appliquer et supprimer')).click()`)
  await waitFor(client, `document.querySelector('[role="alertdialog"]')?.innerText.includes('src/main.rs') === true`, 'stash pop preview lists conflicts')
  await check('stash-pop-preview-summary', `(() => {
    const bar = document.querySelector('[role="alertdialog"]')
    return bar.innerText.includes('conflit') && bar.innerText.includes('2 fichiers')
  })()`)
  await confirmPreview()
  await waitFor(client, `window.__workspaceCalls.some(([name]) => name === 'stash_pop') && !document.querySelector('[data-stash="stash@{0}"]')`, 'direct stash pop')
  await click('[data-repository-section="stash"] button[aria-label="Stash +"]')
  await waitFor(client, `window.__workspaceCalls.some(([name]) => name === 'stash_create') && Boolean(document.querySelector('[data-stash="stash@{0}"]'))`, 'direct stash create')
  await check('stash-create-has-no-form', `!document.querySelector('[data-repository-tool="stash"], [data-central-editor], [role="dialog"]')`)
  await stashMenu()
  await evaluate(client, `Array.from(document.querySelectorAll('[role="menu"] button')).find((button) => button.textContent.trim() === 'Supprimer le stash').click()`)
  await waitFor(client, `document.querySelector('[role="alertdialog"]') !== null`, 'stash deletion confirmation')
  await evaluate(client, `Array.from(document.querySelectorAll('[role="alertdialog"] button')).find((button) => button.textContent.trim() === 'Supprimer').click()`)
  await waitFor(client, `document.querySelector('[role="alertdialog"]')?.innerText.includes('Attention') === true`, 'stash deletion warning step')
  await evaluate(client, `Array.from(document.querySelectorAll('[role="alertdialog"] button')).find((button) => button.textContent.trim() === 'Confirmer').click()`)
  await waitFor(client, `window.__workspaceCalls.some(([name]) => name === 'stash_drop') && !document.querySelector('[data-stash="stash@{0}"]')`, 'direct stash delete')
  await check('stash-delete-keeps-graph', `document.querySelector('canvas') === window.__workspaceCanvas && !document.querySelector('[data-central-editor]')`)


  await evaluate(client, `Array.from(document.querySelectorAll('aside[aria-label="Détail du commit"] button')).find((button) => button.textContent.includes('Voir le diff complet')).click()`)
  // The inspector already lists the commit files, so the diff must not open a second rail.
  await waitFor(client, `document.querySelector('[data-central-editor="diff"]') !== null && document.querySelector('aside[aria-label="Fichiers modifiés"]') === null`, 'multi-file diff')
  await waitFor(client, `document.querySelector('aside[aria-label="Détail du commit"] [data-diff-file="assets/logo.png"]') !== null`, 'image file in the diff list')
  await evaluate(client, `document.querySelector('aside[aria-label="Détail du commit"] [data-diff-file="assets/logo.png"]').click()`)
  await waitFor(client, `document.querySelectorAll('[data-image-view] img').length === 2`, 'image diff sides')
  await check('image-diff-shows-both-sides', `(() => {
    const captions = [...document.querySelectorAll('[data-image-view] figcaption')].map((node) => node.textContent)
    return captions.length === 2 && captions.some((text) => text.includes('Avant')) && captions.some((text) => text.includes('Après'))
  })()`)
  await check('diff-file-list-compact', `(() => {
    const rail = document.querySelector('aside[aria-label="Fichiers modifiés"]')
    const list = document.querySelector('aside[aria-label="Détail du commit"] section[aria-label="Fichiers modifiés"]')
    const editor = document.querySelector('[data-central-editor="diff"]')
    if (rail || !list || !editor) return false
    const listBox = list.getBoundingClientRect()
    const editorBox = editor.getBoundingClientRect()
    return listBox.width > 0 && listBox.left >= editorBox.right - 8
  })()`)
  await screenshot('workspace-compact-file-list.png')
  await evaluate(client, `(() => {
    window.__workspaceSingleDiff = true; window.__generationOverride = 120
    window.__emitTauriEvent('repo://changed', { repoId:'repo_demo', generation:120, areas:['state'] })
    return true
  })()`)
  await waitFor(client, `!document.querySelector('[data-image-view]') && document.body.innerText.includes('windowed diff payload') && !document.querySelector('aside[aria-label="Fichiers modifiés"]')`, 'single-file diff uses full width')
  await check('single-file-diff-no-redundant-list', `Boolean(document.querySelector('[data-central-editor="diff"]')) && !document.querySelector('aside[aria-label="Fichiers modifiés"]')`)
  await screenshot('workspace-single-file-diff.png')
  // The region choice leaves an unsaved draft: the discard prompt is accepted
  // by the smoke's dialog handler, as a user would.
  await click('button[aria-label="Fermer le panneau et revenir à l’arbre"]')
  await evaluate(client, `(() => { window.__workspaceSingleDiff = false; return true })()`)

  await click('[data-role="worktree"]')
  await waitFor(client, `document.querySelector('button[title="src/module-1.ts"]') !== null`, 'working files')
  await check('worktree-single-click-opens-files', `document.querySelector('input[aria-label="Résumé du commit"]') !== null`)
  await check('wip-message-not-editable-until-double-click', `!document.querySelector('[data-role="worktree"] input')`)
  await evaluate(client, `document.querySelector('[data-wip-draft]').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`)
  await waitFor(client, `document.querySelector('[data-role="worktree"] input') !== null`, 'wip message field')
  await check('wip-message-double-click-edits', `document.activeElement === document.querySelector('[data-role="worktree"] input')`)
  await evaluate(client, `(() => {
    const input = document.querySelector('[data-role="worktree"] input')
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
    setter.call(input, 'Message depuis le graphe')
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    return true
  })()`)
  await check('wip-message-syncs-with-commit-panel', `document.querySelector('input[aria-label="Résumé du commit"]')?.value === 'Message depuis le graphe'`)
  await evaluate(client, `(() => {
    const area = document.querySelector('input[aria-label="Résumé du commit"]')
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
    setter.call(area, 'Depuis le panneau')
    area.dispatchEvent(new Event('input', { bubbles: true }))
    return true
  })()`)
  await check('commit-panel-syncs-with-wip', `document.querySelector('[data-wip-draft]')?.textContent === 'Depuis le panneau'`)
  await evaluate(client, `(() => {
    const area = document.querySelector('input[aria-label="Résumé du commit"]')
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
    setter.call(area, '')
    area.dispatchEvent(new Event('input', { bubbles: true }))
    return true
  })()`)
  await evaluate(client, `document.querySelector('canvas').focus()`)
  await client.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowDown', windowsVirtualKeyCode: 40 })
  await client.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowDown', windowsVirtualKeyCode: 40 })
  await delay(60)
  await check('status-arrow-from-canvas-opens-first-file', `document.activeElement === document.querySelector('section[aria-label="À préparer"] button[title="notes/file-0.md"]') && document.activeElement?.tagName !== 'CANVAS'`)
  await click('button[title="src/module-1.ts"]')
  await waitFor(client, `document.querySelector('[data-central-editor] [data-diff-emphasis]') !== null`, 'central code diff')
  await check('diff-replaces-center', `document.querySelector('canvas').closest('[hidden]') !== null && Boolean(document.querySelector('[data-central-editor]'))`)
  await check('diff-keeps-repository-and-files', `Boolean(document.querySelector('aside[aria-label="Explorateur du dépôt"]')) && Boolean(document.querySelector('aside[aria-label="Préparation du prochain commit"]'))`)
  await check('status-arrow-moves-to-next-file', `(() => {
    const path = document.querySelector('section[aria-label="À préparer"] button[title="src/module-1.ts"]')
    path.focus()
    path.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }))
    return document.activeElement === document.querySelector('section[aria-label="À préparer"] button[title="src/module-2.ts"]')
  })()`)
  await waitFor(client, `document.querySelector('section[aria-label="À préparer"] button[title="src/module-2.ts"]')?.closest('[data-selected="true"]') !== null`, 'arrow selected next file')
  await check('status-arrow-skips-row-checkbox', `!(document.activeElement instanceof HTMLInputElement && document.activeElement.type === 'checkbox')`)
  await check('status-arrow-from-checkbox-moves-file', `(() => {
    const box = document.querySelector('input[aria-label="Sélectionner src/module-2.ts"]')
    box.focus()
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }))
    return document.activeElement === document.querySelector('section[aria-label="À préparer"] button[title="src/module-4.ts"]')
  })()`)
  await waitFor(client, `document.querySelector('section[aria-label="À préparer"] button[title="src/module-4.ts"]')?.closest('[data-selected="true"]') !== null`, 'arrow selected file after checkbox')
  await click('section[aria-label="À préparer"] button[title="src/module-23.ts"]')
  await waitFor(client, `document.querySelector('section[aria-label="À préparer"] [data-nav-key="worktree:src/module-23.ts"][data-selected="true"]') !== null`, 'last unstaged file')
  await check('status-arrow-crosses-to-staged', `(() => {
    const path = document.querySelector('section[aria-label="À préparer"] button[title="src/module-23.ts"]')
    path.focus()
    path.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }))
    return document.activeElement === document.querySelector('section[aria-label="Prêts à committer"] button[title="src/module-3.ts"]')
  })()`)
  await check('status-arrow-keeps-file-context', `document.activeElement?.tagName !== 'CANVAS' && document.activeElement?.id !== 'main-content'`)
  await click('section[aria-label="À préparer"] button[title="src/module-1.ts"]')
  await evaluate(client, `document.getElementById('main-content').focus()`)
  await client.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowDown', windowsVirtualKeyCode: 40 })
  await client.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowDown', windowsVirtualKeyCode: 40 })
  await delay(60)
  await check('status-arrow-from-main-stays-in-list', `document.activeElement === document.querySelector('section[aria-label="À préparer"] button[title="src/module-2.ts"]') && document.activeElement?.id !== 'main-content'`)
  await screenshot('workspace-status-arrow-nav.png')

  // Panel sections: each one collapses to its heading (its bulk action stays
  // reachable), the boundary between two open sections moves with the
  // keyboard, and both choices are remembered.
  await click('section[aria-label="Prêts à committer"] button[aria-label="Replier Prêts à committer"]')
  await waitFor(client, `document.querySelector('section[aria-label="Prêts à committer"]')?.dataset.collapsed === 'true'`, 'status section collapsed')
  await check('status-section-collapses', `(() => {
    const section = document.querySelector('section[aria-label="Prêts à committer"]')
    return section.querySelector('button[title="src/module-3.ts"]') === null
      && section.querySelector('button[aria-label="Déplier Prêts à committer"]')?.getAttribute('aria-expanded') === 'false'
      && section.getBoundingClientRect().height < 48
      && [...section.querySelectorAll('button')].some((button) => button.textContent.includes('Tout retirer'))
  })()`)
  await screenshot('workspace-status-section-collapsed.png')
  await waitFor(client, `(window.__preferenceSets ?? []).some((entry) => entry.input?.key === 'ui.status.sections' && JSON.parse(entry.input.value).collapsed.index === true)`, 'status section preference saved')
  await click('section[aria-label="Prêts à committer"] button[aria-label="Déplier Prêts à committer"]')
  await waitFor(client, `document.querySelector('section[aria-label="Prêts à committer"] button[title="src/module-3.ts"]') !== null`, 'status section expanded')
  const resizeHandle = '[role="separator"][aria-label="Redimensionner À préparer et Prêts à committer"]'
  const stagingHeight = `document.querySelector('section[aria-label="À préparer"]').getBoundingClientRect().height`
  await delay(120)
  const heightBefore = await evaluate(client, stagingHeight)
  await evaluate(client, `document.querySelector('${resizeHandle}').focus()`)
  for (let i = 0; i < 4; i += 1) {
    await client.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40, modifiers: 8 })
    await client.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40, modifiers: 8 })
    await delay(60)
  }
  const sectionResize = { before: heightBefore, after: await evaluate(client, stagingHeight) }
  results['status-section-resizes'] = sectionResize.after > sectionResize.before + 40
  if (!results['status-section-resizes']) throw new Error('Repository workspace: status-section-resizes ' + JSON.stringify(sectionResize))
  await screenshot('workspace-status-section-resized.png')
  await evaluate(client, `document.querySelector('[role="separator"][aria-label="Redimensionner À préparer et Prêts à committer"]').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`)
  await check('status-commit-section', `document.querySelector('section[aria-label="Nouveau commit"] input[aria-label="Résumé du commit"]') !== null`)

  // Space / Enter on a focused file row stage or unstage it (real CDP keys).
  const pressKey = async (key, code, windowsVirtualKeyCode, modifiers = 0, text) => {
    await client.send('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', key, code, windowsVirtualKeyCode, modifiers, text })
    await client.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode, modifiers })
    await delay(120)
  }
  await evaluate(client, `window.__p1Calls = []; document.querySelector('section[aria-label="À préparer"] button[title="src/module-1.ts"]').focus()`)
  await pressKey(' ', 'Space', 32, 0, ' ')
  await waitFor(client, `(window.__p1Calls ?? []).some(([action, args]) => action === 'stage' && args.request.selections.some((item) => item.path === 'src/module-1.ts'))`, 'space stages the focused file')
  await check('status-space-stages-file', 'true')
  await evaluate(client, `window.__p1Calls = []; document.querySelector('section[aria-label="Prêts à committer"] button[title="src/module-3.ts"]').focus()`)
  await pressKey('Enter', 'Enter', 13, 0, '\r')
  await waitFor(client, `(window.__p1Calls ?? []).some(([action, args]) => action === 'unstage' && args.request.selections.some((item) => item.path === 'src/module-3.ts'))`, 'enter unstages the focused file')
  await check('status-enter-unstages-file', 'true')
  await check('status-folder-clips-start', `getComputedStyle(document.querySelector('section[aria-label="À préparer"] button[title="src/module-2.ts"] span')).direction === 'rtl'`)
  // Commit type menu prefixes the subject and replaces an existing type.
  const typeCommitDraft = (value) => evaluate(client, `(() => { const area = document.querySelector('input[aria-label="Résumé du commit"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(area, ${JSON.stringify(value)}); area.dispatchEvent(new Event('input', { bubbles: true })); return true })()`)
  const pickCommitType = (type) => evaluate(client, `(() => {
    const trigger = document.querySelector('button[aria-label="Type de commit (Conventional Commits)"]')
    const menu = trigger && document.getElementById(trigger.getAttribute('popovertarget'))
    const item = menu && [...menu.querySelectorAll('button')].find((button) => button.firstElementChild?.textContent === ${JSON.stringify(type)})
    item?.click(); return Boolean(item)
  })()`)
  await click('button[aria-label="Type de commit (Conventional Commits)"]')
  await check('commit-type-menu-uses-interface-font', `(() => {
    const prefix = document.querySelector('[popover]:popover-open button span')
    const editor = document.querySelector('input[aria-label="Résumé du commit"]')
    return Boolean(prefix && editor && getComputedStyle(prefix).fontFamily === getComputedStyle(editor).fontFamily)
  })()`)
  await evaluate(client, `document.querySelector('[popover]:popover-open').hidePopover()`)
  await check('commit-publish-is-an-opt-in-beside-submit', `(() => {
    const publish = [...document.querySelectorAll('label')].find((label) => /^(Pousser après le commit|Publier la branche après le commit)/.test(label.textContent.trim()))
    const submit = document.querySelector('button[aria-keyshortcuts="Meta+Enter Control+Enter"]')
    return Boolean(publish && submit && !publish.querySelector('input').checked
      && publish.parentElement === submit.parentElement)
  })()`)
  await click('button[aria-label="Options du commit"]')
  await check('commit-options-open-in-popover', `document.querySelectorAll('[popover]:popover-open input[type="checkbox"]').length === 4`)
  await screenshot('workspace-commit-options.png')
  await evaluate(client, `document.querySelector('[popover]:popover-open').hidePopover()`)
  await typeCommitDraft('ajouter le bouton HEAD')
  await pickCommitType('feat')
  await check('commit-type-prefixes-subject', `document.querySelector('input[aria-label="Résumé du commit"]').value === 'feat: ajouter le bouton HEAD'`)
  await pickCommitType('fix')
  await check('commit-type-replaces-prefix', `document.querySelector('input[aria-label="Résumé du commit"]').value === 'fix: ajouter le bouton HEAD'`)
  const descriptionHeight = `document.querySelector('textarea[aria-label="Description (facultative)"]').getBoundingClientRect().height`
  await check('commit-description-has-more-room-at-desktop-size', `(${descriptionHeight}) >= 56`)
  await client.send('Emulation.setDeviceMetricsOverride', {
    width: 2400, height: 1600, deviceScaleFactor: 1, mobile: false,
  })
  await check('commit-section-height-is-capped-in-tall-windows', `(() => {
    const section = document.querySelector('[data-section="commit"]')
    const submit = section.querySelector('button[aria-keyshortcuts="Meta+Enter Control+Enter"]')
    const bounds = section.getBoundingClientRect()
    return bounds.height <= 238 && (${descriptionHeight}) >= 56 && submit.getBoundingClientRect().bottom <= bounds.bottom
  })()`)
  await client.send('Emulation.setDeviceMetricsOverride', {
    width: 390, height: 640, deviceScaleFactor: 1, mobile: false,
  })
  await delay(80)
  await evaluate(client, `document.querySelector('input[aria-label="Résumé du commit"]').focus()`)
  await pressKey('Tab', 'Tab', 9)
  await waitFor(client, `document.activeElement?.matches('textarea[aria-label="Description (facultative)"]')`, 'narrow commit description focus')
  await client.send('Input.insertText', { text: 'Explication sur petit écran.' })
  await check('commit-description-editable-at-390', `(() => {
    const subject = document.querySelector('input[aria-label="Résumé du commit"]')
    const body = document.querySelector('textarea[aria-label="Description (facultative)"]')
    const bounds = body.getBoundingClientRect()
    return subject.value === 'fix: ajouter le bouton HEAD' && body.value === 'Explication sur petit écran.'
      && subject.parentElement === body.parentElement && bounds.height >= 36 && bounds.height <= 38 && bounds.left >= 0 && bounds.right <= innerWidth
  })()`)
  await check('commit-editor-and-action-visible-at-390', `(() => {
    const editor = document.querySelector('input[aria-label="Résumé du commit"]')
    const section = editor.closest('[data-section="commit"]')
    const submit = section.querySelector('button[aria-keyshortcuts="Meta+Enter Control+Enter"]')
    const visibleBottom = Math.min(innerHeight, section.getBoundingClientRect().bottom)
    return section.getBoundingClientRect().height <= 174
      && editor.getBoundingClientRect().top >= section.getBoundingClientRect().top
      && submit.getBoundingClientRect().bottom <= visibleBottom
  })()`)
  await evaluate(client, `document.querySelectorAll('[data-toasts] button[aria-label="Fermer"]').forEach((button) => button.click())`)
  await screenshot('workspace-commit-narrow.png')
  await client.send('Emulation.setDeviceMetricsOverride', {
    width: 1440, height: 900, deviceScaleFactor: 1, mobile: false,
  })
  await evaluate(client, `(() => {
    const body = document.querySelector('textarea[aria-label="Description (facultative)"]')
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(body, '')
    body.dispatchEvent(new Event('input', { bubbles: true }))
  })()`)
  await typeCommitDraft('')
  await screenshot('workspace-diff.png')
  await evaluate(client, `Array.from(document.querySelectorAll('button')).find((item) => item.textContent.trim() === 'Côte à côte')?.click()`)
  await delay(80)
  await check('diff-split-preference', `(window.__preferenceSets ?? []).some((entry) => entry.input?.key === 'ui.diff.mode' && entry.input.value === 'split')`)
  await check('diff-split-selected', `Array.from(document.querySelectorAll('button')).some((item) => item.textContent.trim() === 'Côte à côte' && item.getAttribute('aria-pressed') === 'true')`)
  // A working-copy refresh used to remount the viewer and drop the mode.
  await evaluate(client, `(() => {
    window.__generationOverride = 5
    window.__emitTauriEvent('repo://changed', { repoId:'repo_demo', generation:5, areas:['worktree'] })
    return true
  })()`)
  await delay(120)
  await check('diff-split-survives-refresh', `Array.from(document.querySelectorAll('button')).some((item) => item.textContent.trim() === 'Côte à côte' && item.getAttribute('aria-pressed') === 'true')`)
  await click('button[aria-label="Fermer l’aperçu"]')
  await waitFor(client, `Array.from(document.querySelectorAll('button')).every((item) => item.textContent.trim() !== 'Côte à côte')`, 'diff preview closed')
  await click('button[title="src/module-1.ts"]')
  await waitFor(client, `Array.from(document.querySelectorAll('button')).some((item) => item.textContent.trim() === 'Côte à côte' && item.getAttribute('aria-pressed') === 'true')`, 'diff split restored')
  await check('diff-split-persisted', `Array.from(document.querySelectorAll('button')).some((item) => item.textContent.trim() === 'Côte à côte' && item.getAttribute('aria-pressed') === 'true')`)
  await click('button[aria-label="Fermer l’aperçu"]')
  await check('closing-diff-restores-same-graph', `document.querySelector('canvas') === window.__workspaceCanvas && !document.querySelector('canvas').closest('[hidden]')`)

  // Right-clicking a file row exposes the same actions as the `···` popover,
  // plus the worktree deletion that only lives in the menu.
  await evaluate(client, `(() => {
    const row = document.querySelector('button[title="src/module-1.ts"]').closest('div[class*="fileRow"]')
    row.dispatchEvent(new MouseEvent('contextmenu', { bubbles:true, cancelable:true, clientX:200, clientY:300 }))
    return true
  })()`)
  await waitFor(client, `Boolean(document.querySelector('[role="menu"]'))`, 'file context menu')
  await check('file-context-menu-actions', `(() => {
    const menu = document.querySelector('[role="menu"]')
    const labels = [...menu.querySelectorAll('button')].map((button) => button.textContent.trim())
    return menu.getAttribute('aria-label') === 'Actions sur le fichier src/module-1.ts'
      && labels.includes('Préparer')
      && labels.includes('Copier le chemin')
      && labels.includes('Supprimer le fichier…')
  })()`)
  await screenshot('workspace-file-context-menu.png')
  await evaluate(client, `([...document.querySelectorAll('[role="menu"] button')].find((button) => button.textContent.trim() === 'Supprimer le fichier…')).click()`)
  await waitFor(client, `Boolean(document.querySelector('[role="alertdialog"]'))`, 'file delete confirmation')
  await check('file-delete-confirmation', `(() => {
    const dialog = document.querySelector('[role="alertdialog"]')
    return dialog.innerText.includes('Supprimer le fichier')
      && dialog.innerText.includes('src/module-1.ts')
      && dialog.innerText.includes('irréversible')
  })()`)
  await evaluate(client, `([...document.querySelectorAll('[role="alertdialog"] button')].find((button) => button.textContent.trim() === 'Supprimer')).click()`)
  await waitFor(client, `document.querySelector('[role="alertdialog"]')?.innerText.includes('Attention') === true`, 'file delete warning step')
  await screenshot('workspace-delete-warning.png')
  await evaluate(client, `Array.from(document.querySelectorAll('[role="alertdialog"] button')).find((button) => button.textContent.trim() === 'Confirmer').click()`)
  await waitFor(client, `(window.__p1Calls ?? []).some(([action]) => action === 'delete')`, 'file delete call')
  await check('file-delete-call', `(() => {
    const call = (window.__p1Calls ?? []).find(([action]) => action === 'delete')
    return Boolean(call)
      && call[1].request.path === 'src/module-1.ts'
      && call[1].request.confirmation.acknowledged === true
  })()`)
  await waitFor(client, `document.querySelector('[role="alertdialog"]') === null`, 'delete confirmation closed')

  // Publishing a local branch is one explicit decision: the first push creates
  // the remote ref and records the upstream, so it asks before sending.
  await evaluate(client, `(() => {
    const canvas = document.querySelector('canvas')
    canvas.parentElement.scrollTop = 0
    canvas.parentElement.dispatchEvent(new Event('scroll'))
    return true
  })()`)
  await delay(80)
  const publishPoint = await evaluate(client, `(() => {
    const b = document.querySelector('canvas').getBoundingClientRect()
    return { x:b.left+20, y:b.top+12*${rowHeight}+15 }
  })()`)
  await client.send('Input.dispatchMouseEvent', { type:'mouseMoved', x:publishPoint.x, y:publishPoint.y })
  await delay(100)
  await evaluate(client, `(() => {
    document.querySelector('canvas').dispatchEvent(new MouseEvent('contextmenu', { bubbles:true, cancelable:true, clientX:${publishPoint.x}, clientY:${publishPoint.y} }))
    return true
  })()`)
  await waitFor(client, `Boolean(document.querySelector('[role="menu"]'))`, 'branch context menu')
  await check('branch-menu-offers-publish', `[...document.querySelectorAll('[role="menu"] button')].some((button) => button.textContent.includes('Publier vers origin/feature'))`)
  await evaluate(client, `([...document.querySelectorAll('[role="menu"] button')].find((button) => button.textContent.includes('Publier vers origin/feature'))).click()`)
  await waitFor(client, `Boolean(document.querySelector('[role="alertdialog"]'))`, 'publish branch dialog')
  await check('branch-publish-dialog-explains-upstream', `(() => {
    const dialog = document.querySelector('[role="alertdialog"]')
    return dialog.innerText.includes('Publier la branche feature')
      && dialog.innerText.includes('origin/feature')
      && dialog.innerText.includes('Tirer depuis cette branche par défaut')
      && !(window.__workspaceCalls ?? []).some(([command, args]) => command === 'sync_push' && args.request.branch === 'feature')
  })()`)
  await delay(175)
  await screenshot('workspace-publish-dialog.png')
  await evaluate(client, `([...document.querySelectorAll('[role="alertdialog"] button')].find((button) => button.textContent.trim() === 'Publier la branche')).click()`)
  await waitFor(client, `(window.__workspaceCalls ?? []).some(([command, args]) => command === 'sync_push' && args.request.branch === 'feature' && args.request.setUpstream === true)`, 'publish branch push')
  await waitFor(client, `document.querySelector('[role="alertdialog"]') === null`, 'publish dialog closed')
  await check('branch-publish-sets-upstream', `true`)

  // Creating a branch the remote does not know yet offers its first push.
  await click('button[aria-label="Créer une branche"]')
  await waitFor(client, `Boolean(document.querySelector('input[aria-label="Nom de la nouvelle branche"]'))`, 'inline branch form')
  await evaluate(client, `(() => {
    const input = document.querySelector('input[aria-label="Nom de la nouvelle branche"]')
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'publish/inline')
    input.dispatchEvent(new Event('input', { bubbles: true }))
    return true
  })()`)
  await delay(50)
  await click('button[aria-label="Créer la branche"]')
  await waitFor(client, `(window.__workspaceCalls ?? []).some(([command, args]) => command === 'branch_create' && args.request.name === 'publish/inline')`, 'branch create call')
  await waitFor(client, `Boolean(document.querySelector('[role="alertdialog"]'))`, 'publish dialog after branch creation')
  await check('branch-creation-offers-publish', `(() => {
    const dialog = document.querySelector('[role="alertdialog"]')
    return dialog.innerText.includes('Publier la branche publish/inline')
      && dialog.innerText.includes('origin/publish/inline')
      && !(window.__workspaceCalls ?? []).some(([command, args]) => command === 'sync_push' && args.request.branch === 'publish/inline')
  })()`)
  await screenshot('workspace-branch-created-publish.png')
  await evaluate(client, `([...document.querySelectorAll('[role="alertdialog"] button')].find((button) => button.textContent.trim() === 'Publier la branche')).click()`)
  await waitFor(client, `(window.__workspaceCalls ?? []).some(([command, args]) => command === 'sync_push' && args.request.branch === 'publish/inline' && args.request.setUpstream === true)`, 'branch creation publish push')

  // A push Git can send as-is leaves nothing to decide: the summary bar only
  // belongs to a push it would refuse, or to a forced one.
  await evaluate(client, `(() => {
    window.__pushOriginalInvoke = window.__TAURI_INTERNALS__.invoke
    window.__TAURI_INTERNALS__.invoke = async (command, args) => {
      if (command === 'sync_push') {
        window.__workspaceCalls.push([command, args])
        return { data:{ kind:'push', output:'', cancelled:false }, generation: 6 }
      }
      return window.__pushOriginalInvoke(command, args)
    }
    return true
  })()`)
  await evaluate(client, `([...document.querySelectorAll('[aria-label="Actions Git"] button')].find((button) => button.textContent.trim() === 'Push')).click()`)
  await waitFor(client, `(window.__workspaceCalls ?? []).some(([command, args]) => command === 'sync_push' && args.request.branch === 'main' && !args.request.force)`, 'fast-forward push')
  await check('push-fast-forward-has-no-bar', `!document.querySelector('[role="alertdialog"]')`)
  await check('push-fast-forward-is-previewed', `(window.__workspaceCalls ?? []).some(([command]) => command === 'operation_preview')`)
  await evaluate(client, `(() => { window.__TAURI_INTERNALS__.invoke = window.__pushOriginalInvoke; return true })()`)
  await delay(150)

  // The toolbar Push follows the same rule for a checked-out branch that has
  // no upstream: a dialog instead of the sync panel, and a push with -u.
  await evaluate(client, `(() => {
    window.__publishOriginalInvoke = window.__TAURI_INTERNALS__.invoke
    window.__TAURI_INTERNALS__.invoke = async (command, args) => {
      if (command === 'remote_add') {
        window.__originConfigured = args.request.name === 'origin'
        return { data:[], generation:6 }
      }
      if (command === 'sync_push') {
        window.__workspaceCalls.push([command, args])
        if (window.__publishShouldFail) throw {
          code:'auth.ssh_key', category:'auth', retryable:false, message:'La clé SSH a été refusée.',
        }
        await new Promise((resolve) => { window.__finishFirstPush = resolve })
        return { data:{ kind:'push', output:'', cancelled:false }, generation:6 }
      }
      const result = await window.__publishOriginalInvoke(command, args)
      if (command === 'refs_get') {
        return { ...result, data:{ ...result.data, remotes:[],
          entries:result.data.entries.filter((entry) => entry.kind !== 'remoteBranch'),
          remoteUrls:window.__originConfigured ? [{name:'origin', url:'https://example.test/empty.git', direction:'push'}] : [] } }
      }
      if ((command === 'repo_get_state' || command === 'repo_refresh') && result?.state?.head?.kind === 'branch') {
        return { ...result, state:{ ...result.state, head:{ ...result.state.head, upstream: undefined } } }
      }
      return result
    }
    window.__emitTauriEvent('repo://changed', { repoId:'repo_demo', generation:5, areas:['state'] })
    return true
  })()`)
  await delay(250)
  const toolbarPush = `[...document.querySelectorAll('[aria-label="Actions Git"] button')].find((button) => button.textContent.trim() === 'Push')`
  await evaluate(client, `(${toolbarPush}).click()`)
  await waitFor(client, `document.querySelector('[data-channel="app-error"]')?.textContent.includes('Ajoutez un remote')`, 'no remote gives a visible instruction')
  await check('toolbar-push-without-remote-keeps-the-graph', `Boolean(${toolbarPush}) && !document.querySelector('[role="alertdialog"]')`)
  await click('[data-channel="app-error"] button[aria-label="Fermer"]')
  await click('[data-repository-section="remotes"] [data-add]')
  await waitFor(client, `Boolean(document.querySelector('[role="dialog"] #remote-dialog-title'))`, 'add origin from the repository explorer')
  await evaluate(client, `(() => {
    const dialog = document.querySelector('[role="dialog"]')
    const inputs = dialog.querySelectorAll('input')
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
    for (const [index, value] of ['origin', 'https://example.test/empty.git'].entries()) {
      set.call(inputs[index], value)
      inputs[index].dispatchEvent(new Event('input', { bubbles:true }))
    }
  })()`)
  await evaluate(client, `[...document.querySelectorAll('[role="dialog"] button')].find((button) => button.textContent.trim() === 'Ajouter').click()`)
  await waitFor(client, `window.__originConfigured && !document.querySelector('[role="dialog"] #remote-dialog-title')`, 'save an origin with no remote-tracking refs')
  await evaluate(client, `(${toolbarPush}).click()`)
  await waitFor(client, `Boolean(document.querySelector('[role="alertdialog"]'))`, 'toolbar publish dialog')
  await check('toolbar-push-asks-to-publish', `(() => {
    const dialog = document.querySelector('[role="alertdialog"]')
    return dialog.innerText.includes('Publier la branche main')
      && dialog.innerText.includes('origin/main')
  })()`)
  await delay(175)
  await screenshot('workspace-first-push-after-origin.png')
  await evaluate(client, `([...document.querySelectorAll('[role="alertdialog"] button')].find((button) => button.textContent.trim() === 'Publier la branche')).click()`)
  await waitFor(client, `Boolean(window.__finishFirstPush) && document.querySelector('[role="alertdialog"][aria-busy="true"]') !== null`, 'publication stays visible during push')
  await check('toolbar-publish-stays-visible-and-disables-repeat', `[...document.querySelectorAll('[role="alertdialog"] button')].every((button) => button.disabled) && (${toolbarPush}).disabled`)
  await evaluate(client, `window.__finishFirstPush()`)
  await waitFor(client, `(window.__workspaceCalls ?? []).some(([command, args]) => command === 'sync_push' && args.request.branch === 'main' && args.request.setUpstream === true)`, 'toolbar publish push')
  await waitFor(client, `!document.querySelector('[role="alertdialog"]') && document.querySelector('[data-channel="repobar-notice"]')?.textContent.includes('Branche main poussée vers origin')`, 'toolbar publish reports success')
  await evaluate(client, `window.__publishShouldFail = true; (${toolbarPush}).click()`)
  await waitFor(client, `Boolean(document.querySelector('[role="alertdialog"]'))`, 'retry publication target')
  await evaluate(client, `[...document.querySelectorAll('[role="alertdialog"] button')].find((button) => button.textContent.trim() === 'Publier la branche').click()`)
  await waitFor(client, `!document.querySelector('[role="alertdialog"]') && document.querySelector('[data-channel="app-error"]')?.textContent.includes('La clé SSH a été refusée')`, 'toolbar publish reports a failed push')
  await check('toolbar-publish-failure-keeps-the-graph', `Boolean(${toolbarPush})`)
  await click('[data-channel="app-error"] button[aria-label="Fermer"]')
  await evaluate(client, `(() => {
    window.__TAURI_INTERNALS__.invoke = window.__publishOriginalInvoke
    window.__emitTauriEvent('repo://changed', { repoId:'repo_demo', generation:5, areas:['state'] })
    return true
  })()`)
  await delay(200)

  // The subject counter watches the first line only and warns past 72 chars.
  const setCommitMessage = async (subject, body = '') => {
    const changed = await typeCommitDraft(subject)
    await evaluate(client, `(() => {
      const field = document.querySelector('textarea[aria-label="Description (facultative)"]')
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(field, ${JSON.stringify(body)})
      field.dispatchEvent(new Event('input', { bubbles: true }))
    })()`)
    return changed
  }
  const readCounter = () => evaluate(client, `(() => {
    const counter = document.querySelector('[data-role="commit-subject-counter"]')
    return counter ? { text: counter.textContent.trim(), over: counter.dataset.over !== undefined, color: getComputedStyle(counter).color } : null
  })()`)
  if (!(await setCommitMessage('x'.repeat(43), 'Corps libre, sans limite de longueur.'))) {
    throw new Error('commit composer missing for the subject counter')
  }
  const assertCounter = (name, value, detail) => {
    results[name] = Boolean(value)
    if (!value) throw new Error('Repository workspace: ' + name + ' — ' + JSON.stringify(detail))
  }
  await delay(40)
  const counterUnder = await readCounter()
  assertCounter('commit-counter-counts-subject-only',
    counterUnder?.text === '29 caractères restants' && !counterUnder.over, counterUnder)
  await setCommitMessage('x'.repeat(80))
  await delay(40)
  const counterOver = await readCounter()
  assertCounter('commit-counter-warns-over-limit',
    counterOver?.text === '8 caractères au-delà de la limite (72)' && counterOver.over && counterOver.color !== counterUnder.color, counterOver)
  await setCommitMessage('')

  await evaluate(client, `(() => {
    window.__operationOverride = { kind:'merge' }; window.__conflictsOverride = { files:['src/main.rs', 'src/lib.rs'] }
    window.__generationOverride = 6
    window.__emitTauriEvent('repo://changed', { repoId:'repo_demo', generation:6, areas:['state'] })
    return true
  })()`)
  await waitFor(client, `document.body.innerText.includes('Opération en cours :')`, 'merge conflict state')
  await evaluate(client, `Array.from(document.querySelectorAll('main button')).find((button) => button.textContent.trim() === 'Résoudre').click()`)
  await waitFor(client, `document.querySelector('[data-central-editor] [aria-label="Résoudre les conflits par région"]') !== null`, 'central conflict regions')
  await check('conflict-inspector-on-right', `(() => {
    const editor = document.querySelector('[data-central-editor]').getBoundingClientRect()
    const files = document.querySelector('#conflict-files').getBoundingClientRect()
    return files.width > 0 && files.left >= editor.right - 1
  })()`)
  // Stress the layout without changing the conflict fixture or the saved draft.
  await evaluate(client, `document.querySelector('[data-conflict-pane] code').append('x'.repeat(4000))`)
  await waitFor(client, `[...document.querySelectorAll('[data-conflict-pane]')].every(pane =>
    pane.clientWidth > 0 && Math.abs(pane.scrollWidth - pane.clientWidth * 1.75) <= 2)`, 'bounded comparison width')
  await evaluate(client, `document.querySelector('[data-conflict-pane]').scrollLeft = 10000`)
  await waitFor(client, `(() => {
    const [a, b] = document.querySelectorAll('[data-conflict-pane]')
    return a.scrollLeft > 0 && a.scrollLeft === b.scrollLeft &&
      a.querySelector('input').getBoundingClientRect().left >= a.getBoundingClientRect().left
  })()`, 'synchronized comparison with visible checkboxes')
  await evaluate(client, `document.querySelectorAll('[data-conflict-pane]')[1].scrollLeft = 0`)
  await waitFor(client, `document.querySelector('[data-conflict-pane]').scrollLeft === 0`, 'reverse comparison scroll')
  await evaluate(client, `document.querySelector('[data-conflict-pane] code').lastChild.remove()`)
  await click('[data-region="0"] input[aria-label*="theirs"]')
  await evaluate(client, `(() => {
    const grid = document.querySelector('[data-result]')
    grid.style.width = '480px'
    grid.style.maxHeight = '380px'
  })()`)
  await check('compact-comparison-stacks-sides', `(() => {
    const [a, b] = document.querySelectorAll('[data-conflict-pane]')
    return b.getBoundingClientRect().top >= a.getBoundingClientRect().bottom && a.clientWidth > 0
  })()`)
  await click('[data-result] > div:first-child button:nth-child(2)')
  await waitFor(client, `document.querySelector('[data-kind="focus"] code')?.getBoundingClientRect().height > 0`, 'compact result visible')
  await click('[data-result] > div:first-child button:first-child')
  await evaluate(client, `document.querySelector('[data-result]').removeAttribute('style')`)
  await check('conflict-line-choice-writes-marker-free-result', `document.querySelector('[data-kind="focus"] code')?.textContent === 'theirs'`)
  await click('[data-conflict-path="src/lib.rs"]')
  await waitFor(client, `document.querySelector('[data-conflict-path="src/lib.rs"][aria-current="true"]') !== null`, 'second conflict')
  await click('[data-conflict-path="src/main.rs"]')
  await waitFor(client, `document.querySelector('[data-region="0"] input[aria-label*="theirs"]:checked:not(:disabled)') !== null`, 'conflict draft restored')
  await click('#conflict-files button[data-kind="close"]')
  await check('closing-files-keeps-draft-and-editor', `document.querySelector('#conflict-files').getBoundingClientRect().width === 0 && document.querySelector('[data-kind="focus"] code')?.textContent === 'theirs'`)
  await click('[aria-controls="conflict-files"]')
  await check('files-reopen-with-selection', `document.querySelector('#conflict-files').getBoundingClientRect().width > 0 && document.querySelector('[data-conflict-path="src/main.rs"][aria-current="true"]') !== null`)
  await check('conflicts-replace-center', `document.querySelector('canvas').closest('[hidden]') !== null && !document.querySelector('[class*="historyTool"]')`)
  await screenshot('workspace-conflicts.png')
  await evaluate(client, `(() => {
    const confirm = window.confirm
    const close = document.querySelector('[data-central-close]')
    try {
      window.confirm = () => false
      close.click()
    } finally { window.confirm = confirm }
  })()`)
  await check('canceling-close-keeps-conflict-draft', `document.querySelector('[data-kind="focus"] code')?.textContent === 'theirs'`)
  await evaluate(client, `(() => {
    const confirm = window.confirm
    try {
      window.confirm = () => true
      document.querySelector('[data-central-close]').click()
    } finally { window.confirm = confirm }
  })()`)
  await check('closing-conflicts-restores-graph', `document.querySelector('canvas') === window.__workspaceCanvas && !document.querySelector('[data-central-editor]')`)
  await check('operation-shown-once', `Array.from(document.querySelectorAll('body *')).filter((element) => element.children.length === 0 && /Opération en cours|opération : merge|Opération : merge/.test(element.textContent) && element.getBoundingClientRect().width > 2).length === 1`)

  // The built-in terminal opens a PTY in the repository folder and closes it
  // when its view goes away.
  const openPaletteView = async (label) => {
    await evaluate(client, `document.querySelector('button[aria-label="Rechercher une commande"]').click()`)
    await waitFor(client, `document.querySelector('[role="combobox"]') !== null`, 'command palette')
    await evaluate(client, `(() => {
      const input = document.querySelector('[role="combobox"]')
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
      setter.call(input, ${JSON.stringify(label)})
      input.dispatchEvent(new Event('input', { bubbles: true }))
      return true
    })()`)
    await delay(80)
    await evaluate(client, `document.querySelector('[role="combobox"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`)
  }
  await openPaletteView('Terminal')
  await waitFor(client, `document.querySelector('[data-terminal]') !== null`, 'terminal view')
  await check('terminal-opens-a-pty', `(window.__terminalCalls ?? []).some(([action, args]) => action === 'open' && args.request.repoId === 'repo_demo' && args.request.rows > 0 && args.request.cols > 0)`)
  await check('terminal-shows-the-shell', `document.querySelector('[data-terminal]').innerText.includes('/bin/sh')`)
  await openPaletteView('Historique')
  await waitFor(client, `document.querySelector('[data-terminal]') === null`, 'terminal closed')
  await check('terminal-closes-its-pty', `(window.__terminalCalls ?? []).some(([action]) => action === 'close')`)

  // `?` outside a field opens the shortcut reference; Escape closes it.
  await evaluate(client, `document.activeElement?.blur()`)
  await client.send('Input.dispatchKeyEvent', { type:'keyDown', key:'?', text:'?', windowsVirtualKeyCode:191, modifiers:8 })
  await client.send('Input.dispatchKeyEvent', { type:'keyUp', key:'?', windowsVirtualKeyCode:191, modifiers:8 })
  await delay(100)
  await check('shortcut-help-opens', `document.querySelectorAll('[aria-labelledby="shortcut-help-title"] li').length >= 15`)
  await screenshot('workspace-shortcut-help.png')
  await client.send('Input.dispatchKeyEvent', { type:'keyDown', key:'Escape', windowsVirtualKeyCode:27 })
  await client.send('Input.dispatchKeyEvent', { type:'keyUp', key:'Escape', windowsVirtualKeyCode:27 })
  await delay(80)
  await check('shortcut-help-closes', `!document.querySelector('[aria-labelledby="shortcut-help-title"]')`)

  // A failed action reports through a dismissible toast carrying its remediation.
  await evaluate(client, `(() => {
    window.__toastInvoke = window.__TAURI_INTERNALS__.invoke
    window.__TAURI_INTERNALS__.invoke = (command, args) => command === 'sync_fetch_all'
      ? Promise.reject({ code:'auth.failed', category:'auth', message:'L\\'authentification Git a échoué.', remediation:'Vérifiez le token.' })
      : window.__toastInvoke(command, args)
    return true
  })()`)
  await evaluate(client, `Array.from(document.querySelectorAll('button')).find((button) => button.textContent.trim() === 'Fetch').click()`)
  await waitFor(client, `Array.from(document.querySelectorAll('[data-toasts] [role="alert"]')).some((toast) => toast.textContent.includes('authentification'))`, 'error toast')
  await check('error-toast-shows-remediation', `Array.from(document.querySelectorAll('[data-toasts] [role="alert"]')).some((toast) => toast.textContent.includes('Vérifiez le jeton ou l\\'identifiant enregistré pour cet hôte.'))`)
  await screenshot('workspace-error-toast.png')
  await evaluate(client, `(() => { document.querySelectorAll('[data-toasts] button[aria-label="Fermer"]').forEach((button) => button.click()); window.__TAURI_INTERNALS__.invoke = window.__toastInvoke; return true })()`)
  await delay(60)
  await check('error-toast-dismisses', `!document.querySelector('[data-toasts] [role="alert"]')`)

  // The chosen strategy applies directly, with Git reporting the result.
  await evaluate(client, `(() => {
    window.__beforePullInvoke = window.__TAURI_INTERNALS__.invoke
    window.__strategyPullCalls = []
    window.__TAURI_INTERNALS__.invoke = (command, args) => {
      if (command === 'sync_pull') {
        window.__strategyPullCalls.push(args.request)
        return Promise.resolve({ data: { kind: 'pull', localChangesRestored: true } })
      }
      return window.__beforePullInvoke(command, args)
    }
  })()`)
  await evaluate(client, `${toolbarPull}.click()`)
  await waitFor(client, `window.__strategyPullCalls.length === 1 && ${toolbarPull}?.disabled === false`, 'pull with Git configuration')
  await check('pull-uses-git-config-without-confirmation', `
    window.__strategyPullCalls[0].strategy === 'auto' && !document.querySelector('[role="alertdialog"]')
  `)
  await check('pull-split-defaults-to-git-config', `(() => {
    const arrow = document.querySelector('button[aria-label="Stratégie de pull · Suivre la configuration Git"]')
    return arrow?.previousElementSibling?.textContent.trim() === 'Pull' && arrow.textContent.trim() === ''
  })()`)
  await click('button[aria-label="Stratégie de pull · Suivre la configuration Git"]')
  await check('pull-menu-explains-each-strategy', `(() => {
    const choices = [...document.querySelectorAll('[popover]:popover-open button')]
    return choices.length === 5 && choices.every((choice) => choice.querySelectorAll('span > span').length === 2)
      && choices.find((choice) => choice.getAttribute('aria-current') === 'true')?.textContent.includes('Utilise les réglages de pull')
  })()`)
  await evaluate(client, `[...document.querySelectorAll('[popover]:popover-open button')].find((button) => button.textContent.trim().startsWith('Rebaser les commits locaux')).click()`)
  await waitFor(client, `document.querySelector('button[aria-label="Stratégie de pull · Rebaser les commits locaux"]') !== null`, 'rebase strategy preference')
  await check('pull-strategy-selection-only-saves-app-preference', `window.__preferenceStore['git.pullStrategy'] === 'rebase'
    && window.__strategyPullCalls.length === 1`)
  await evaluate(client, `${toolbarPull}.click()`)
  await waitFor(client, `window.__strategyPullCalls.length === 2 && ${toolbarPull}?.disabled === false`, 'pull with rebase')
  await check('pull-uses-rebase-without-confirmation', `
    window.__strategyPullCalls[1].strategy === 'rebase' && !document.querySelector('[role="alertdialog"]')
  `)
  await click('button[aria-label="Stratégie de pull · Rebaser les commits locaux"]')
  await evaluate(client, `[...document.querySelectorAll('[popover]:popover-open button')].find((button) => button.textContent.trim().startsWith('Suivre la configuration Git')).click()`)
  await waitFor(client, `document.querySelector('button[aria-label="Stratégie de pull · Suivre la configuration Git"]') !== null`, 'reset pull strategy')
  await evaluate(client, 'window.__TAURI_INTERNALS__.invoke = window.__beforePullInvoke')

  // Clicking a repository tab while settings are open leaves them for the graph.
  await click('button[aria-label="Profils et réglages"]')
  await waitFor(client, `document.querySelector('#settings-panel-appearance') !== null`, 'settings page')
  // The Git settings expose the sparse preview and a reviewed Gitflow plan.
  await evaluate(client, `(() => {
    window.__workflowInvoke = window.__TAURI_INTERNALS__.invoke
    window.__workflowCalls = []
    let settings = { enabled: false, production: 'main', integration: 'develop' }
    window.__TAURI_INTERNALS__.invoke = (command, args) => {
      if (command === 'git_executable') return Promise.resolve({ active: '/usr/bin/git', version: '2.51.0', fallback: false })
      if (command === 'sparse_view') return Promise.resolve({ enabled: true, rules: ['/*', '!/*/', '/src'], paths: ['src'] })
      if (command === 'sparse_preview') return Promise.resolve({ hiddenCount: 2, examples: ['docs/review.md'], collisions: ['docs/draft.md'] })
      if (command === 'refs_get') return Promise.resolve(window.__workflowInvoke(command, args)).then((result) => {
        const main = result.data.entries.find(({ fullName }) => fullName === 'refs/heads/main')
        const develop = { ...main, fullName: 'refs/heads/develop', name: 'develop', isHead: false }
        return { ...result, data: { ...result.data, entries: [...result.data.entries, develop] } }
      })
      if (command === 'gitflow_view') return Promise.resolve({ settings })
      if (command === 'gitflow_preview') return Promise.resolve({
        source: args.source, sourceSha: '3'.repeat(40),
        steps: [{ branch: 'develop', before: '4'.repeat(40) }],
      })
      if (command === 'gitflow_run') {
        window.__workflowCalls.push(args.action)
        if (args.action.kind === 'configure') {
          const { enabled, production, integration } = args.action
          settings = { enabled, production, integration }
        }
        return Promise.resolve({ data: { settings } })
      }
      return window.__workflowInvoke(command, args)
    }
    return true
  })()`)
  await click('#settings-tab-git')
  await waitFor(client, `document.body.innerText.includes('/usr/bin/git')`, 'application Git settings')
  await check('repository-settings-are-first', `document.querySelector('[role="tablist"] [role="tab"]').id === 'settings-tab-identity'`)
  await check('global-git-settings-exclude-repository-actions', `!document.querySelector('[aria-label="Gitflow"], [aria-label="Extraction sélective"]')`)
  await click('#settings-tab-gitflow')
  await waitFor(client, `document.querySelector('[aria-label="Gitflow"]') !== null`, 'Gitflow repository settings')
  await check('gitflow-disabled-hides-configuration', `!document.querySelector('[aria-label="Gitflow"] select')`)
  await evaluate(client, `[...document.querySelectorAll('[aria-label="Gitflow"] button')].find((button) => button.textContent.trim() === 'Activer Gitflow').click()`)
  await waitFor(client, `document.querySelector('[aria-label="Gitflow"] select') !== null`, 'Gitflow activation')
  await check('gitflow-activates-conventional-branches-in-one-click', `window.__workflowCalls.some(({ kind, enabled, production, integration }) =>
    kind === 'configure' && enabled && production === 'main' && integration === 'develop')`)
  await click('#settings-tab-sparse')
  await waitFor(client, `document.querySelector('#settings-panel-sparse textarea')?.value === 'src'`, 'sparse checkout paths')
  await evaluate(client, `window.__sparseTop = document.querySelector('#settings-panel-sparse textarea').getBoundingClientRect().top`)
  await evaluate(client, `[...document.querySelectorAll('button')].find((button) => button.textContent.trim() === 'Prévisualiser les règles').click()`)
  await waitFor(client, `document.querySelector('[role="alertdialog"]')?.textContent.includes('docs/draft.md')`, 'sparse collision preview')
  await check('confirmation-does-not-shift-settings', `document.querySelector('#settings-panel-sparse textarea').getBoundingClientRect().top === window.__sparseTop`)
  await delay(160)
  await screenshot('workspace-confirmation-card.png')
  await client.send('Emulation.setDeviceMetricsOverride', {
    width: 390, height: 900, deviceScaleFactor: 1, mobile: false,
  })
  await check('confirmation-card-fits-390', `(() => {
    const { left, right, width } = document.querySelector('[role="alertdialog"]').getBoundingClientRect()
    return left >= 8 && right <= innerWidth - 8 && width <= 440
  })()`)
  await client.send('Emulation.setDeviceMetricsOverride', {
    width: 1440, height: 900, deviceScaleFactor: 1, mobile: false,
  })
  await check('sparse-collision-disables-apply', `[...document.querySelectorAll('[role="alertdialog"] button')].find((button) => button.textContent.trim() === 'Appliquer au dépôt').disabled`)
  await evaluate(client, `[...document.querySelectorAll('[role="alertdialog"] button')].find((button) => button.textContent.trim() === 'Annuler').click()`)
  await click('#settings-tab-gitflow')
  await waitFor(client, `document.querySelector('[aria-label="Gitflow"] select') !== null`, 'configured Gitflow')
  await evaluate(client, `(() => {
    const field = [...document.querySelectorAll('[aria-label="Gitflow"] label')].find((label) => label.textContent.trim() === 'Nom de la branche').querySelector('input')
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, 'review')
    field.dispatchEvent(new Event('input', { bubbles: true }))
    return true
  })()`)
  await evaluate(client, `[...document.querySelectorAll('button')].find((button) => button.textContent.trim() === 'Démarrer la branche').click()`)
  await waitFor(client, `window.__workflowCalls.some(({ kind }) => kind === 'start') && [...document.querySelectorAll('[aria-label="Gitflow"] select')].some((select) => select.value === 'feature/review')`, 'Gitflow start')
  await evaluate(client, `[...document.querySelectorAll('button')].find((button) => button.textContent.trim() === 'Terminer la branche').click()`)
  await waitFor(client, `document.querySelector('[role="alertdialog"]')?.textContent.includes('4444444444')`, 'Gitflow review')
  await check('gitflow-finish-waits-for-plan-confirmation', `!window.__workflowCalls.some(({ kind }) => kind === 'finish')`)
  await evaluate(client, `[...document.querySelectorAll('[role="alertdialog"] button')].find((button) => button.textContent.trim() === 'Annuler').click()`)
  await evaluate(client, 'window.__TAURI_INTERNALS__.invoke = window.__workflowInvoke')
  await click('[aria-label="Dépôts ouverts"] button[aria-current="page"]')
  await waitFor(client, `document.querySelector('#settings-panel-appearance') === null && document.querySelector('canvas') !== null`, 'graph after clicking a repository tab')
  await check('repository-tab-click-leaves-settings', `document.querySelector('#settings-panel-appearance') === null && document.querySelector('canvas') !== null`)
  // HEAD button scrolls back to the checked-out commit; Mod+Shift+H does the same.
  await evaluate(client, `(() => { const c = document.querySelector('canvas'); c.parentElement.scrollTop = 12000; c.parentElement.dispatchEvent(new Event('scroll')); })()`)
  await delay(80)
  await click('button[title="Sélectionner le commit extrait et y défiler"]')
  await delay(120)
  await check('graph-head-button-reveals-head', `document.querySelector('canvas').parentElement.scrollTop < 400 && Boolean(document.querySelector('aside[aria-label="Détail du commit"]'))`)
  await evaluate(client, `(() => { const c = document.querySelector('canvas'); c.parentElement.scrollTop = 12000; c.parentElement.dispatchEvent(new Event('scroll')); document.activeElement?.blur() })()`)
  await delay(80)
  await client.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'H', code: 'KeyH', windowsVirtualKeyCode: 72, modifiers: 4 | 8 })
  await client.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'H', code: 'KeyH', windowsVirtualKeyCode: 72, modifiers: 4 | 8 })
  await delay(150)
  await check('graph-head-shortcut-reveals-head', `document.querySelector('canvas').parentElement.scrollTop < 400`)
  // Match the native debug window's default width, then verify the menu and
  // the author column through the rendered graph instead of the preference alone.
  await client.send('Emulation.setDeviceMetricsOverride', { width:1280, height:800, deviceScaleFactor:1, mobile:false })
  await delay(120)
  const authorHeader = `document.querySelector('[data-column="author"]')`
  const graphOptions = '[aria-label="Options d’affichage du graphe"]'
  await check('graph-author-visible-at-native-default-size', `(() => {
    const author = ${authorHeader}
    const clip = author.closest('[data-role="graph-head"]').getBoundingClientRect()
    const rect = author.getBoundingClientRect()
    return author.textContent === 'Auteur' && rect.width >= 88 && rect.right <= clip.right + 1
  })()`)
  await click(`button${graphOptions}`)
  await waitFor(client, `Boolean(document.querySelector('div${graphOptions}:popover-open'))`, 'graph display options')
  const option = (name) => `[...document.querySelectorAll('div${graphOptions}:popover-open label')].find((label) => label.textContent.includes(${JSON.stringify(name)}))?.querySelector('input')`
  await waitFor(client, `!(${option('Mettre en évidence mes commits')}).disabled`, 'commit identity for highlighting')
  await check('graph-menu-explains-selection-and-identity', `(() => {
    const menu = document.querySelector('div${graphOptions}:popover-open')
    return menu.innerText.includes('un par un') && menu.innerText.includes('alice@example.test')
  })()`)
  await screenshot('workspace-graph-options.png')
  await check('graph-highlight-explains-when-no-commit-matches', `document.querySelector('div${graphOptions}:popover-open').innerText.includes('Aucun commit chargé n’a alice@example.test comme adresse d’auteur')`)
  await evaluate(client, `(${option('Afficher la colonne Auteur')}).click()`)
  await check('graph-author-toggle-hides-the-column', `!${authorHeader}.textContent && !(${option('Afficher la colonne Auteur')}).checked`)
  await waitFor(client, `JSON.parse(window.__preferenceStore['ui.layout']).graphAuthorVisible === false`, 'save author visibility')
  await evaluate(client, `(${option('Afficher la colonne Auteur')}).click()`)
  await check('graph-author-toggle-restores-the-column', `${authorHeader}.textContent === 'Auteur' && (${option('Afficher la colonne Auteur')}).checked`)
  await evaluate(client, `(${option('Sélectionner plusieurs commits')}).click()`)
  await client.send('Input.dispatchKeyEvent', { type:'rawKeyDown', key:'Escape', code:'Escape', windowsVirtualKeyCode:27 })
  await client.send('Input.dispatchKeyEvent', { type:'keyUp', key:'Escape', code:'Escape', windowsVirtualKeyCode:27 })
  for (const index of [1, 2]) {
    const point = await evaluate(client, `(() => {
      const canvas = document.querySelector('canvas')
      const columns = document.querySelector('[data-role="graph-columns"]')
      return {
        x:columns.children[2].getBoundingClientRect().left + 20,
        y:canvas.getBoundingClientRect().top + (${index} + 0.5) * Number(canvas.dataset.rowHeight),
      }
    })()`)
    await client.send('Input.dispatchMouseEvent', { type:'mousePressed', button:'left', buttons:1, clickCount:1, ...point })
    await client.send('Input.dispatchMouseEvent', { type:'mouseReleased', button:'left', clickCount:1, ...point })
  }
  await check('graph-multi-select-picks-two-without-modifiers', `document.body.innerText.includes('2 commit(s) sélectionné(s)')`)
  await click(`button${graphOptions}`)
  await evaluate(client, `(${option('Sélectionner plusieurs commits')}).click()`)
  await evaluate(client, `(${option('Afficher la colonne Auteur')}).click()`)
  await evaluate(client, `[...document.querySelectorAll('div${graphOptions}:popover-open button')].find((button) => button.textContent.includes('Rétablir les colonnes')).click()`)
  await check('graph-reset-restores-author-and-closes-menu', `${authorHeader}.textContent === 'Auteur' && !document.querySelector('div${graphOptions}:popover-open')`)
  await client.send('Emulation.setDeviceMetricsOverride', { width:1440, height:900, deviceScaleFactor:1, mobile:false })
  const { runHubsSmoke } = await import('./hubs-smoke.mjs')
  await runHubsSmoke({ client, evaluate, screenshot, waitFor, delay, check, click })
  for (const width of [1440,1024,390]) {
    await client.send('Emulation.setDeviceMetricsOverride', { width, height:900, deviceScaleFactor:1, mobile:false })
    await delay(80)
    await check('viewport-' + width, `document.documentElement.scrollWidth <= innerWidth && document.querySelector('canvas').getBoundingClientRect().height > 500`)
  }
  await writeFile(join(outDir, 'workspace-checks.json'), JSON.stringify(results, null, 2))
  console.log(JSON.stringify({ ok:true, checks:Object.keys(results).length, results }, null, 2))
}
