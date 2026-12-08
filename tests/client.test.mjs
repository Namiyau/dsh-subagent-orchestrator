import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'

const clientPath = new URL('../client.js', import.meta.url)
const source = fs.readFileSync(clientPath, 'utf8')

function sameDeps(left, right) {
  return Array.isArray(left) && Array.isArray(right)
    && left.length === right.length
    && left.every((value, index) => Object.is(value, right[index]))
}

class HookRenderer {
  constructor(component, React) {
    this.component = component
    this.React = React
    this.hooks = []
    this.cursor = 0
    this.props = null
    this.tree = null
    this.pendingEffects = []
    this.rendering = false
    this.flushing = false
    this.pending = false
  }

  schedule() {
    this.pending = true
    if (!this.rendering && !this.flushing) this.render(this.props)
  }

  render(props = this.props) {
    this.props = props
    this.pending = true
    let passes = 0
    while (this.pending) {
      if (++passes > 30) throw new Error('mock React exceeded render limit')
      this.pending = false
      this.cursor = 0
      this.pendingEffects = []
      this.rendering = true
      this.tree = this.component(this.props)
      this.rendering = false
      const effects = this.pendingEffects
      this.flushing = true
      for (const run of effects) run()
      this.flushing = false
    }
    return this.tree
  }

  unmount() {
    for (const hook of this.hooks) hook?.cleanup?.()
  }
}

function createElement(type, props, ...children) {
  const nextProps = { ...(props || {}) }
  if (children.length === 1) nextProps.children = children[0]
  else if (children.length > 1) nextProps.children = children
  return { type, props: nextProps, children }
}

function createReact(rendererRef) {
  return {
    createElement,
    useState(initial) {
      const renderer = rendererRef.current
      const index = renderer.cursor++
      if (!Object.hasOwn(renderer.hooks, index)) {
        renderer.hooks[index] = typeof initial === 'function' ? initial() : initial
      }
      const setState = nextValue => {
        const previous = renderer.hooks[index]
        renderer.hooks[index] = typeof nextValue === 'function' ? nextValue(previous) : nextValue
        renderer.schedule()
      }
      return [renderer.hooks[index], setState]
    },
    useRef(initial) {
      const renderer = rendererRef.current
      const index = renderer.cursor++
      if (!Object.hasOwn(renderer.hooks, index)) renderer.hooks[index] = { current: initial }
      return renderer.hooks[index]
    },
    useCallback(callback, deps) {
      const renderer = rendererRef.current
      const index = renderer.cursor++
      const previous = renderer.hooks[index]
      if (!previous || !sameDeps(previous.deps, deps)) renderer.hooks[index] = { callback, deps }
      return renderer.hooks[index].callback
    },
    useEffect(effect, deps) {
      const renderer = rendererRef.current
      const index = renderer.cursor++
      const previous = renderer.hooks[index]
      if (!previous || !sameDeps(previous.deps, deps)) {
        const record = { deps, cleanup: previous?.cleanup }
        renderer.hooks[index] = record
        renderer.pendingEffects.push(() => {
          record.cleanup?.()
          record.cleanup = effect()
        })
      }
    },
  }
}

function response(body) {
  return { ok: true, status: 200, json: async () => ({ ok: true, ...body }) }
}

function stateFor(sessionId, options = {}) {
  const sessionLayer = options.sessionLayer || { enabled: false, strategy: 1, limits: {}, models: null }
  const projectLayer = options.projectLayer || { enabled: false, strategy: 2, limits: {}, models: null }
  const effective = options.effective || { enabled: false, strategy: 0, source: 'official', sources: {} }
  return {
    rootSessionId: sessionId,
    requestedSessionId: sessionId,
    projectPath: `project-${sessionId}`,
    source: effective.source,
    effective,
    sessionLayer,
    projectLayer,
    actualLimits: { maxDepth: 2, maxActive: 4, maxLaunches: null, tokenBudget: null },
    actualModels: null,
    capped: { maxDepth: false, maxActive: false, models: false },
    nativeModelSelection: { enabled: false, routes: [] },
    catalogStatus: options.catalogStatus || 'ready',
    catalog: options.catalog || {
      groups: [{
        provider: 'provider-p', providerName: 'Provider P', models: [
          { id: 'model-q', name: 'Model Q', available: true, efforts: [{ id: 'high', name: 'High' }] },
        ],
      }],
    },
    metrics: { active: 0, launches: 0, tokens: 0, rootStatus: 'idle', waiting: false },
    tree: options.tree || { nodes: [{ id: sessionId, root: true, name: 'lead', status: 'idle', depth: 0, model: {} }] },
    batches: [],
    log: [],
    presets: options.presets || [],
    now: Date.now(),
  }
}

function makeHarness(fetchImpl) {
  const rendererRef = { current: null }
  const React = createReact(rendererRef)
  let definition
  vm.runInNewContext(source, {
    window: { __ModuleLoader__: { load: value => { definition = value } } },
    fetch: fetchImpl,
    setInterval: () => 1,
    clearInterval: () => {},
    setTimeout: () => 1,
    clearTimeout: () => {},
  }, { filename: 'client.js' })
  assert.ok(definition, 'client registers its module')
  const module = definition.factory(name => {
    assert.equal(name, 'react')
    return React
  })
  let component
  const ctx = {
    locale: { bind: () => key => key, register: () => {} },
    slots: {
      inject: (_slot, callback) => callback(),
      register: (_definition, view) => { component = view },
    },
    effect: effect => effect(),
  }
  module.apply(ctx)
  assert.equal(typeof component, 'function', 'view registered')
  let renderer = new HookRenderer(component, React)
  rendererRef.current = renderer
  const remount = props => {
    renderer.unmount()
    renderer = new HookRenderer(component, React)
    rendererRef.current = renderer
    renderer.remount = remount
    if (props !== undefined) renderer.render(props)
    return renderer
  }
  renderer.remount = remount
  return renderer
}

function childrenOf(node) {
  if (Array.isArray(node)) return node
  if (!node || typeof node !== 'object') return []
  return node.children || []
}

function textOf(node) {
  if (Array.isArray(node)) return node.map(textOf).join('')
  if (node === null || node === undefined || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  return childrenOf(node).map(textOf).join('')
}

function walk(node, predicate, result = []) {
  if (Array.isArray(node)) {
    for (const child of node) walk(child, predicate, result)
    return result
  }
  if (!node || typeof node !== 'object') return result
  if (predicate(node)) result.push(node)
  for (const child of childrenOf(node)) walk(child, predicate, result)
  return result
}

function clickButton(renderer, text) {
  const button = walk(renderer.tree, node => node.type === 'button' && textOf(node) === text)[0]
  assert.ok(button, `button ${text} exists`)
  button.props.onClick?.()
  return button
}

const tick = () => new Promise(resolve => setImmediate(resolve))
async function waitUntil(predicate, attempts = 30) {
  for (let index = 0; index < attempts; index += 1) {
    if (predicate()) return
    await tick()
  }
  throw new Error('timed out waiting for client render')
}
function deferred() {
  let resolve
  let reject
  const promise = new Promise((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

async function testOldSessionStateCannotOverwriteNewSession() {
  const oldState = deferred()
  const calls = []
  const renderer = makeHarness(async (_url, init) => {
    const requestValue = JSON.parse(init.body)
    calls.push(requestValue)
    if (requestValue.op === 'state' && requestValue.sessionId === 'old') return oldState.promise
    if (requestValue.op === 'state') return response({ state: stateFor(requestValue.sessionId) })
    throw new Error(`unexpected op: ${requestValue.op}`)
  })

  renderer.render({ sessionId: 'old', t: key => key })
  renderer.render({ sessionId: 'new', t: key => key })
  await tick()
  assert.ok(calls.some(call => call.op === 'state' && call.sessionId === 'new'), 'new session starts its own request without waiting for old request')
  assert.match(textOf(renderer.tree), /project-new/)

  oldState.resolve(response({ state: stateFor('old') }))
  await tick()
  assert.match(textOf(renderer.tree), /project-new/)
  assert.doesNotMatch(textOf(renderer.tree), /project-old/)
  renderer.unmount()
}

async function testStaleSessionErrorIgnored() {
  const oldState = deferred()
  const renderer = makeHarness(async (_url, init) => {
    const requestValue = JSON.parse(init.body)
    if (requestValue.op !== 'state') throw new Error(`unexpected op: ${requestValue.op}`)
    if (requestValue.sessionId === 'old') return oldState.promise
    return response({ state: stateFor(requestValue.sessionId) })
  })
  renderer.render({ sessionId: 'old', t: key => key })
  renderer.render({ sessionId: 'new', t: key => key })
  await tick()
  oldState.reject(new Error('stale old-session failure'))
  await tick()
  assert.match(textOf(renderer.tree), /project-new/)
  assert.doesNotMatch(textOf(renderer.tree), /stale old-session failure/)
  renderer.unmount()
}

async function testSaveUsesDraftSnapshotAndPreservesLaterEdits() {
  const saveResponse = deferred()
  let setRequest
  const renderer = makeHarness(async (_url, init) => {
    const requestValue = JSON.parse(init.body)
    if (requestValue.op === 'state') return response({ state: stateFor(requestValue.sessionId) })
    if (requestValue.op === 'set') {
      setRequest = requestValue
      return saveResponse.promise
    }
    throw new Error(`unexpected op: ${requestValue.op}`)
  })
  renderer.render({ sessionId: 'save-snapshot', t: key => key })
  await tick()
  clickButton(renderer, 'strategy3')
  clickButton(renderer, 'save')
  assert.equal(setRequest.sessionId, 'save-snapshot')
  assert.equal(setRequest.scope, 'session')
  assert.equal(setRequest.config.strategy, 3)
  clickButton(renderer, 'strategy2')

  const savedLayer = { enabled: false, strategy: 3, limits: {}, models: null }
  saveResponse.resolve(response({ state: stateFor('save-snapshot', { sessionLayer: savedLayer }) }))
  await tick()
  const strategy2 = walk(renderer.tree, node => node.type === 'button' && textOf(node) === 'strategy2')[0]
  assert.equal(strategy2.props['aria-pressed'], 'true', 'a later local edit is not overwritten by the save response')
  assert.match(textOf(renderer.tree), /unsavedDraft/, 'later local edit remains visibly unsaved')
  renderer.unmount()
}

async function testOldMutationCannotSetCurrentToastOrBusy() {
  const saveResponse = deferred()
  const renderer = makeHarness(async (_url, init) => {
    const requestValue = JSON.parse(init.body)
    if (requestValue.op === 'state') return response({ state: stateFor(requestValue.sessionId) })
    if (requestValue.op === 'set' && requestValue.sessionId === 'old') return saveResponse.promise
    throw new Error(`unexpected op: ${requestValue.op}`)
  })
  renderer.render({ sessionId: 'old', t: key => key })
  await tick()
  clickButton(renderer, 'strategy3')
  clickButton(renderer, 'save')
  renderer.render({ sessionId: 'new', t: key => key })
  await tick()
  saveResponse.resolve(response({ state: stateFor('old') }))
  await tick()
  assert.match(textOf(renderer.tree), /project-new/)
  const toast = walk(renderer.tree, node => node.type?.name === 'Toast')[0]
  assert.notEqual(toast.props.text, 'saved', 'stale mutation toast is hidden from the new session')
  const applyProjectButton = walk(renderer.tree, node => node.type === 'button' && textOf(node) === 'applyProject')[0]
  assert.equal(applyProjectButton.props.disabled, false, 'the old operation does not leave the new session busy')
  renderer.unmount()
}

async function testMutationLockSurvivesSessionSwitchAndRemount() {
  const saveResponses = [deferred(), deferred()]
  const setRequests = []
  const serverStates = new Map([['locked-session', stateFor('locked-session')]])
  const renderer = makeHarness(async (_url, init) => {
    const requestValue = JSON.parse(init.body)
    if (requestValue.op === 'state') return response({ state: serverStates.get(requestValue.sessionId) || stateFor(requestValue.sessionId) })
    if (requestValue.op === 'set') {
      setRequests.push(requestValue)
      return saveResponses[setRequests.length - 1].promise
    }
    throw new Error(`unexpected op: ${requestValue.op}`)
  })
  renderer.render({ sessionId: 'locked-session', t: key => key })
  await tick()
  clickButton(renderer, 'strategy3')
  clickButton(renderer, 'save')
  assert.equal(setRequests.length, 1)

  renderer.render({ sessionId: 'other-session', t: key => key })
  await tick()
  renderer.render({ sessionId: 'locked-session', t: key => key })
  await waitUntil(() => textOf(renderer.tree).includes('project-locked-session'))
  let saveButton = walk(renderer.tree, node => node.type === 'button' && textOf(node) === 'saving')[0]
  assert.equal(saveButton?.props.disabled, true, 'the mutation lock follows the stable session ID across identity generations')
  saveButton.props.onClick?.()
  await tick()
  assert.equal(setRequests.length, 1, 'a second save cannot overlap the pending write after switching away and back')

  const savedState = stateFor('locked-session', { sessionLayer: { enabled: true, strategy: 3, limits: {}, models: null } })
  serverStates.set('locked-session', savedState)
  saveResponses[0].resolve(response({ state: savedState }))
  await waitUntil(() => walk(renderer.tree, node => node.type === 'button' && textOf(node) === 'applyProject' && node.props.disabled === false).length > 0)
  assert.equal(walk(renderer.tree, node => node.type === 'button' && textOf(node) === 'strategy3')[0]?.props['aria-pressed'], 'true', 'the current generation receives the saved response')
  assert.doesNotMatch(textOf(renderer.tree), /unsavedDraft/, 'a confirmed same-session save clears its unchanged draft after switching back')

  clickButton(renderer, 'strategy2')
  clickButton(renderer, 'save')
  assert.equal(setRequests.length, 2)
  const remounted = renderer.remount({ sessionId: 'locked-session', t: key => key })
  await waitUntil(() => textOf(remounted.tree).includes('project-locked-session'))
  saveButton = walk(remounted.tree, node => node.type === 'button' && textOf(node) === 'saving')[0]
  assert.equal(saveButton?.props.disabled, true, 'a component remount retains the in-flight session lock')
  saveButton.props.onClick?.()
  await tick()
  assert.equal(setRequests.length, 2, 'remounting cannot issue a competing write for the same session')

  const remountedSavedState = stateFor('locked-session', { sessionLayer: { enabled: true, strategy: 2, limits: {}, models: null } })
  serverStates.set('locked-session', remountedSavedState)
  saveResponses[1].resolve(response({ state: remountedSavedState }))
  await waitUntil(() => walk(remounted.tree, node => node.type === 'button' && textOf(node) === 'strategy2' && node.props['aria-pressed'] === 'true').length > 0)
  const applyButton = walk(remounted.tree, node => node.type === 'button' && textOf(node) === 'applyProject')[0]
  assert.equal(applyButton?.props.disabled, false, 'the shared lock is released when the original request settles')
  remounted.unmount()
}

async function testRemountDraftSurvivesOldSaveResponse() {
  const saveResponse = deferred()
  let serverState = stateFor('remount-session')
  const renderer = makeHarness(async (_url, init) => {
    const requestValue = JSON.parse(init.body)
    if (requestValue.op === 'state') return response({ state: serverState })
    if (requestValue.op === 'set') return saveResponse.promise
    throw new Error(`unexpected op: ${requestValue.op}`)
  })
  renderer.render({ sessionId: 'remount-session', t: key => key })
  await tick()
  clickButton(renderer, 'strategy3')
  clickButton(renderer, 'save')

  const remounted = renderer.remount({ sessionId: 'remount-session', t: key => key })
  await waitUntil(() => textOf(remounted.tree).includes('project-remount-session'))
  clickButton(remounted, 'strategy2') // revision 1 again in this mount, while the old save is still pending
  assert.equal(walk(remounted.tree, node => node.type === 'button' && textOf(node) === 'strategy2')[0]?.props['aria-pressed'], 'true')

  serverState = stateFor('remount-session', { sessionLayer: { enabled: true, strategy: 3, limits: {}, models: null } })
  saveResponse.resolve(response({ state: serverState }))
  await waitUntil(() => textOf(remounted.tree).includes('unsavedDraft'))
  assert.equal(walk(remounted.tree, node => node.type === 'button' && textOf(node) === 'strategy2')[0]?.props['aria-pressed'], 'true', 'the old save response cannot overwrite the new mount draft even when revision numbers collide')
  remounted.unmount()
}

async function testStaleResultCannotOpenInNewSession() {
  const resultResponse = deferred()
  const treeWithResult = sessionId => ({ nodes: [
    { id: sessionId, root: true, name: 'lead', status: 'idle', depth: 0, model: {} },
    { id: 'child-1', root: false, name: 'child', status: 'completed', depth: 1, model: {}, tokens: 0, startedAt: 1, endedAt: 2, resultPreview: 'preview', activationKey: 'activation-1' },
  ] })
  const renderer = makeHarness(async (_url, init) => {
    const requestValue = JSON.parse(init.body)
    if (requestValue.op === 'state') {
      return response({ state: stateFor(requestValue.sessionId, { tree: treeWithResult(requestValue.sessionId) }) })
    }
    if (requestValue.op === 'result' && requestValue.sessionId === 'old') return resultResponse.promise
    throw new Error(`unexpected op: ${requestValue.op}`)
  })
  renderer.render({ sessionId: 'old', t: key => key })
  await tick()
  clickButton(renderer, 'viewResult')
  renderer.render({ sessionId: 'new', t: key => key })
  await tick()
  resultResponse.resolve(response({ result: { id: 'child-1', name: 'child', text: 'stale result payload' } }))
  await tick()
  const modal = walk(renderer.tree, node => node.type?.name === 'Modal')[0]
  assert.equal(modal.props.open, false, 'stale result response does not open a modal in the new session')
  assert.doesNotMatch(textOf(renderer.tree), /stale result payload/)
  const currentResultButton = walk(renderer.tree, node => node.type === 'button' && textOf(node) === 'viewResult')[0]
  assert.equal(currentResultButton.props.disabled, false, 'stale result busy state is session-scoped')
  renderer.unmount()
}

async function testOldCatalogCannotOverwriteNewSession() {
  const catalogResponse = deferred()
  let oldStateResolved
  const oldState = new Promise(resolve => { oldStateResolved = resolve })
  const renderer = makeHarness(async (_url, init) => {
    const requestValue = JSON.parse(init.body)
    if (requestValue.op === 'state' && requestValue.sessionId === 'old') return oldState
    if (requestValue.op === 'catalog' && requestValue.sessionId === 'old') return catalogResponse.promise
    if (requestValue.op === 'state') return response({ state: stateFor(requestValue.sessionId) })
    throw new Error(`unexpected op: ${requestValue.op}`)
  })

  renderer.render({ sessionId: 'old', t: key => key })
  oldStateResolved(response({ state: stateFor('old', { catalogStatus: 'idle' }) }))
  await tick()
  renderer.render({ sessionId: 'new', t: key => key })
  await tick()
  assert.match(textOf(renderer.tree), /project-new/)
  catalogResponse.resolve(response({ state: stateFor('old', { catalogStatus: 'ready' }) }))
  await tick()
  assert.match(textOf(renderer.tree), /project-new/)
  assert.doesNotMatch(textOf(renderer.tree), /project-old/)
  renderer.unmount()
}

async function testOldCatalogCannotCancelSameSessionRefresh() {
  const newerState = deferred()
  const catalogResponse = deferred()
  let stateCalls = 0
  const renderer = makeHarness(async (_url, init) => {
    const requestValue = JSON.parse(init.body)
    if (requestValue.op === 'catalog') return catalogResponse.promise
    if (requestValue.op !== 'state') throw new Error(`unexpected op: ${requestValue.op}`)
    stateCalls += 1
    if (stateCalls === 1) return response({ state: stateFor('catalog-race', { catalogStatus: 'idle' }) })
    return newerState.promise
  })
  renderer.render({ sessionId: 'catalog-race', t: key => key })
  await tick()
  assert.equal(stateCalls, 1)
  clickButton(renderer, 'refresh')
  assert.equal(stateCalls, 2)
  catalogResponse.resolve(response({ state: stateFor('catalog-race', { catalogStatus: 'ready' }) }))
  await tick()
  newerState.resolve(response({ state: stateFor('catalog-race', { sessionLayer: { enabled: true, strategy: 3, limits: {}, models: null }, catalogStatus: 'ready' }) }))
  await tick()
  assert.equal(walk(renderer.tree, node => node.type === 'button' && textOf(node) === 'strategy3')[0]?.props['aria-pressed'], 'true', 'older catalog payload cannot invalidate a newer same-session state refresh')
  renderer.unmount()
}

async function testImportDraftDoesNotLeakAcrossSessions() {
  const renderer = makeHarness(async (_url, init) => {
    const requestValue = JSON.parse(init.body)
    if (requestValue.op !== 'state') throw new Error(`unexpected op: ${requestValue.op}`)
    return response({ state: stateFor(requestValue.sessionId) })
  })
  renderer.render({ sessionId: 'import-old', t: key => key })
  await tick()
  clickButton(renderer, 'import')
  const textarea = walk(renderer.tree, node => node.type === 'textarea')[0]
  assert.ok(textarea)
  textarea.props.onChange({ target: { value: '{"format":"from-old-session"}' } })

  renderer.render({ sessionId: 'import-new', t: key => key })
  await tick()
  const modal = walk(renderer.tree, node => node.type?.name === 'Modal')[0]
  const currentTextarea = walk(renderer.tree, node => node.type === 'textarea')[0]
  assert.equal(modal.props.open, false, 'import modal is hidden when the session changes')
  assert.equal(currentTextarea.props.value, '', 'import text is isolated to the session where it was entered')
  renderer.unmount()
}

async function testPresetControlsAreSessionScoped() {
  const renderer = makeHarness(async (_url, init) => {
    const requestValue = JSON.parse(init.body)
    if (requestValue.op !== 'state') throw new Error(`unexpected op: ${requestValue.op}`)
    const presets = requestValue.sessionId === 'preset-old' ? ['old-preset'] : ['new-preset']
    return response({ state: stateFor(requestValue.sessionId, { presets }) })
  })
  renderer.render({ sessionId: 'preset-old', t: key => key })
  await tick()
  const oldName = walk(renderer.tree, node => node.type === 'input' && node.props.placeholder === 'presetName')[0]
  const oldSelect = walk(renderer.tree, node => node.type === 'select')[0]
  assert.ok(oldName && oldSelect)
  oldName.props.onChange({ target: { value: 'old draft name' } })
  oldSelect.props.onChange({ target: { value: 'old-preset' } })

  renderer.render({ sessionId: 'preset-new', t: key => key })
  await tick()
  const newName = walk(renderer.tree, node => node.type === 'input' && node.props.placeholder === 'presetName')[0]
  const newSelect = walk(renderer.tree, node => node.type === 'select')[0]
  const applyButton = walk(renderer.tree, node => node.type === 'button' && textOf(node) === 'applyPreset')[0]
  assert.equal(newName.props.value, '', 'preset-name draft is not carried into a different session')
  assert.equal(newSelect.props.value, '', 'selected preset is not carried into a different session')
  assert.equal(applyButton.props.disabled, true, 'new session cannot accidentally apply the previous session preset')
  renderer.unmount()
}

async function testDraftSourceActionsSnapshot() {
  const received = []
  const currentState = stateFor('draft-source')
  const renderer = makeHarness(async (_url, init) => {
    const requestValue = JSON.parse(init.body)
    received.push(requestValue)
    if (requestValue.op === 'state') return response({ state: currentState })
    if (['copy', 'apply-project', 'preset-save'].includes(requestValue.op)) return response({ state: currentState })
    throw new Error(`unexpected op: ${requestValue.op}`)
  })
  renderer.render({ sessionId: 'draft-source', t: key => key })
  await tick()
  clickButton(renderer, 'strategy3')

  clickButton(renderer, 'copyConfig')
  await tick()
  const copyRequest = received.find(call => call.op === 'copy')
  assert.equal(copyRequest.sessionId, 'draft-source')
  assert.equal(copyRequest.from, 'session')
  assert.equal(copyRequest.to, 'project')
  assert.equal(copyRequest.config.strategy, 3, 'copy sends the request-time source draft layer')

  clickButton(renderer, 'applyProject')
  await tick()
  const applyRequest = received.find(call => call.op === 'apply-project')
  assert.equal(applyRequest.config.strategy, 3, 'apply-project receives the draft layer snapshot')

  const presetInput = walk(renderer.tree, node => node.type === 'input' && node.props.placeholder === 'presetName')[0]
  assert.ok(presetInput)
  presetInput.props.onChange({ target: { value: 'draft-preset' } })
  clickButton(renderer, 'savePreset')
  await tick()
  const presetRequest = received.find(call => call.op === 'preset-save')
  assert.equal(presetRequest.scope, 'session')
  assert.equal(presetRequest.name, 'draft-preset')
  assert.equal(presetRequest.config.strategy, 3, 'preset-save receives the draft layer snapshot')
  renderer.unmount()
}

async function testScopeDraftsPolicyLabelsAndModelCheckboxNames() {
  const sessionLayer = { enabled: false, strategy: 1, limits: {}, models: null }
  const projectLayer = { enabled: false, strategy: 2, limits: {}, models: null }
  const effective = { enabled: false, strategy: 0, source: 'official', sources: {} }
  const renderer = makeHarness(async (_url, init) => {
    const requestValue = JSON.parse(init.body)
    if (requestValue.op === 'state') {
      return response({ state: stateFor(requestValue.sessionId, { sessionLayer, projectLayer, effective }) })
    }
    throw new Error(`unexpected op: ${requestValue.op}`)
  })
  renderer.render({ sessionId: 'one', t: key => key })
  await tick()

  clickButton(renderer, 'strategy3')
  const switchControl = walk(renderer.tree, node => typeof node.type === 'function' && node.props?.label === 'enabled')[0]
  assert.ok(switchControl)
  assert.equal(switchControl.props.checked, false)
  switchControl.props.onChange()
  assert.match(textOf(renderer.tree), /unsavedDraft/)
  assert.match(textOf(renderer.tree), /draftOnlyHint/)
  assert.match(textOf(renderer.tree), /disabledState/, 'draft-enabled must not be shown as effective-enabled')

  clickButton(renderer, 'projectScope')
  assert.equal(walk(renderer.tree, node => node.type === 'button' && textOf(node) === 'strategy2')[0]?.props['aria-pressed'], 'true')
  clickButton(renderer, 'strategy0')
  clickButton(renderer, 'sessionScope')
  assert.equal(walk(renderer.tree, node => node.type === 'button' && textOf(node) === 'strategy3')[0]?.props['aria-pressed'], 'true', 'session draft survives a scope switch')
  const restoredSwitch = walk(renderer.tree, node => typeof node.type === 'function' && node.props?.label === 'enabled')[0]
  assert.equal(restoredSwitch.props.checked, true, 'session enabled draft survives a scope switch')

  clickButton(renderer, 'modelsCustom')
  const modelCheckbox = walk(renderer.tree, node => node.type === 'input' && node.props.type === 'checkbox' && node.props['aria-label'] === 'provider-p/model-q')[0]
  assert.ok(modelCheckbox, 'model checkbox has a readable provider/model accessible name')
  renderer.unmount()
}

await testOldSessionStateCannotOverwriteNewSession()
await testStaleSessionErrorIgnored()
await testSaveUsesDraftSnapshotAndPreservesLaterEdits()
await testOldMutationCannotSetCurrentToastOrBusy()
await testMutationLockSurvivesSessionSwitchAndRemount()
await testRemountDraftSurvivesOldSaveResponse()
await testStaleResultCannotOpenInNewSession()
await testOldCatalogCannotOverwriteNewSession()
await testOldCatalogCannotCancelSameSessionRefresh()
await testImportDraftDoesNotLeakAcrossSessions()
await testPresetControlsAreSessionScoped()
await testDraftSourceActionsSnapshot()
await testScopeDraftsPolicyLabelsAndModelCheckboxNames()
console.log('CLIENT TESTS PASSED')
