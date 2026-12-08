import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { EventEmitter } from 'node:events'

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'sao-recover-test-'))
process.env.DSH_PROFILE_DIR = temp
process.env.DSH_SUBAGENT_ORCHESTRATOR_END_GRACE_MS = '300' // retry delay is therefore exactly 50ms for deterministic ordering tests
const RECOVERY_RETRY_DELAY_MS = 50
const data = path.join(temp, 'plugin-data', 'subagent-orchestrator')
fs.mkdirSync(path.join(data, 'pending'), { recursive: true })
fs.writeFileSync(path.join(data, 'pending', 'root-recover.json'), JSON.stringify({
  format: 'subagent-orchestrator-pending',
  version: 1,
  rootId: 'root-recover',
  updatedAt: Date.now(),
  items: [{ batchId: 'batch-old', activationKeys: ['child-old::run-old'], text: '[batch] recovered result\n### agent-old — completed\nrecovered output', createdAt: Date.now(), attempts: 0, kind: 'results' }],
}), 'utf8')

const rootSession = {
  id: 'root-recover',
  header: { id: 'root-recover', cwd: path.join(temp, 'project'), createdAt: Date.now() },
  snapshotEvents: () => [],
}
const rootAgent = {
  id: 'root-recover',
  session: rootSession,
  options: { provider: 'p', model: 'm' },
  model: { current: () => ({ provider: 'p', model: 'm' }), select: () => {} },
  status: 'idle',
  followups: [],
  steers: [],
  attemptedDeliveryIds: [],
  failNextFollowup: false,
  followup(message) {
    this.attemptedDeliveryIds.push(message.id)
    if (this.failNextFollowup) {
      this.failNextFollowup = false
      return Promise.reject(new Error('simulated follow-up rejection'))
    }
    this.followups.push(message)
    return Promise.resolve()
  },
  steer(message) { this.steers.push(message) },
}
const childEvents = []
let throwChildSnapshot = false
const childSession = {
  id: 'child-recover',
  header: { id: 'child-recover', parentSession: 'root-recover', origin: 'subagent', delegationDepth: 1, cwd: path.join(temp, 'project') },
  snapshotEvents: () => { if (throwChildSnapshot) throw new Error('snapshot fixture failure'); return childEvents.slice() },
}
const childAgent = {
  id: 'child-recover', session: childSession,
  options: { provider: 'p', model: 'm', subagentDepth: 1 },
  model: { current: () => ({ provider: 'p', model: 'm' }), select: () => {} },
  status: 'running',
}
const agents = new Map([['root-recover', rootAgent], ['child-recover', childAgent]])
const listeners = new Map()
let cleanup
let route
let planTool
let durableChildEvents = []
let persistenceReads = 0
let persistenceReadOutcomes = []
let persistenceReadGate = null
let persistenceReadStartedObserver = null
let persistenceCloses = 0
let persistenceOpenId
let persistenceOpenMode

const ctx = {
  logger: { warn() {}, info() {} },
  agents: { get: id => agents.get(id), list: () => [...agents.values()] },
  subagents: { resolveMaxDepth: () => 2, maxActiveSubagents: 4, namesOf: agent => ({ self: agent.id === 'child-recover' ? 'agent-recover' : 'lead' }) },
  llm: { listProviders: () => [], listModels: async () => [], resolveModelInfo: async () => ({}) },
  tools: {
    guard: () => () => {},
    register: (definition, options) => { planTool = { definition, options }; return () => { planTool = undefined } },
  },
  systemPrompt: { getSectionOrder: () => 50, section: () => () => {} },
  webServer: { register: value => { route = value; return () => { route = undefined } } },
  workingDirectory: { get: () => path.join(temp, 'project') },
  get: name => {
    if (name === 'sessions') return { get: id => agents.get(id)?.session }
    if (name === 'sessionPersistence') return {
      open: async (id, access) => {
        persistenceOpenId = id
        persistenceOpenMode = access
        return {
          read: async (_offset, _limit, { signal } = {}) => {
            persistenceReads += 1
            persistenceReadStartedObserver?.(persistenceReads)
            const gate = persistenceReadGate
            if (gate) {
              gate.signal = signal
              gate.started.resolve()
              await gate.release.promise // deliberately ignore abort to exercise the post-cleanup guard
              gate.finished.resolve()
            }
            const outcome = persistenceReadOutcomes.shift()
            if (outcome === 'error') throw new Error('transient persisted-log read failure')
            return { eventState: {}, events: outcome === 'empty' ? [] : durableChildEvents }
          },
          close: async () => { persistenceCloses += 1 },
        }
      },
    }
    if (name === 'subagentModelSelection') return { allowedRoutes: () => undefined }
    return undefined
  },
  on: (name, fn) => {
    if (!listeners.has(name)) listeners.set(name, [])
    listeners.get(name).push(fn)
    return () => {
      const list = listeners.get(name) ?? []
      const index = list.indexOf(fn)
      if (index >= 0) list.splice(index, 1)
    }
  },
  effect: fn => {
    const dispose = fn()
    cleanup = dispose
    return () => { dispose?.() }
  },
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
function deferred() {
  let resolve
  let reject
  const promise = new Promise((resolvePromise, rejectPromise) => { resolve = resolvePromise; reject = rejectPromise })
  return { promise, resolve, reject }
}
function holdTimersWithDelay(delayMs) {
  const originalSetTimeout = globalThis.setTimeout
  const originalClearTimeout = globalThis.clearTimeout
  const held = new Set()
  let active = true
  globalThis.setTimeout = (callback, delay, ...args) => {
    if (active && delay === delayMs) {
      const handle = { callback, args, cancelled: false }
      held.add(handle)
      return handle
    }
    return originalSetTimeout(callback, delay, ...args)
  }
  globalThis.clearTimeout = handle => {
    if (held.delete(handle)) {
      handle.cancelled = true
      return
    }
    return originalClearTimeout(handle)
  }
  return {
    get count() { return held.size },
    releaseAll() {
      for (const handle of [...held]) {
        held.delete(handle)
        if (!handle.cancelled) handle.callback(...handle.args)
      }
    },
    restore() {
      active = false
      globalThis.setTimeout = originalSetTimeout
      globalThis.clearTimeout = originalClearTimeout
    },
  }
}
async function waitUntil(predicate, timeoutMs = 6000) {
  const deadline = Date.now() + timeoutMs
  while (!(await predicate())) {
    if (Date.now() >= deadline) throw new Error('timed out waiting for recovery condition')
    await sleep(20)
  }
}

function request(payload) {
  return new Promise((resolve, reject) => {
    const req = new EventEmitter()
    req.method = 'POST'
    let timeout
    const res = {
      status: 200,
      writeHead(status) { this.status = status },
      end(body) { clearTimeout(timeout); resolve({ status: this.status, body: JSON.parse(body) }) },
    }
    timeout = setTimeout(() => reject(new Error('API timeout')), 3000)
    route.handler(req, res, { principal: { kind: 'owner' } })
    req.emit('data', Buffer.from(JSON.stringify(payload)))
    req.emit('end')
  })
}

function emit(name, payload) {
  for (const listener of listeners.get(name) ?? []) listener(payload)
}

async function main() {
  const { apply } = await import('../index.js?recover-test')
  apply(ctx)
  assert.ok(route)
  await sleep(1300)
  assert.equal(rootAgent.followups.length, 1, 'pending results must be delivered on activation')
  assert.match(rootAgent.followups[0].content[0].text, /recovered output/)
  assert.equal(fs.existsSync(path.join(data, 'pending', 'root-recover.json')), false, 'pending file removed after successful recovery')
  await cleanup?.()

  // An active batch and run association survive a hot unload/reload.
  const { apply: applyAgain } = await import('../index.js?recover-active')
  applyAgain(ctx)
  await request({ op: 'set', sessionId: 'root-recover', scope: 'session', config: { enabled: true, strategy: 2, limits: { maxDepth: 2, maxActive: 4, maxLaunches: 10 }, models: null } })
  childEvents.length = 0
  const activePlan = await planTool.definition.execute({ name: 'active-reload', children: ['agent-recover'] }, { agent: rootAgent })
  emit('subagent/start', { runId: 'run-active-reload', provider: 'spawn', parentSessionId: 'root-recover', id: 'child-recover', local: true })
  const checkpointFile = path.join(data, 'checkpoints', 'root-recover.json')
  await cleanup?.()
  assert.equal(fs.existsSync(checkpointFile), true, 'hot unload writes active batch checkpoint')
  const checkpoint = JSON.parse(fs.readFileSync(checkpointFile, 'utf8'))
  assert.ok(checkpoint.batches.some(batch => batch.id === activePlan.batch_id && batch.children.some(child => child.runId === 'run-active-reload')))

  // The native end event lands while the plugin is unloaded; only the committed session log remains.
  childEvents.push(
    { type: 'assistant/message', seq: 0, time: Date.now(), data: { message: { content: [{ type: 'text', text: 'result recovered from the unload gap' }] } } },
    { type: 'turn/end', seq: 1, time: Date.now(), data: { turn: 1, reason: { kind: 'completed' } } },
  )
  throwChildSnapshot = true
  const { apply: applyReloaded } = await import('../index.js?recover-active-reloaded')
  applyReloaded(ctx)
  await waitUntil(async () => {
    const current = await request({ op: 'state', sessionId: 'root-recover' })
    return current.body.state.log.some(entry => entry.kind === 'recovery-skip' && /Agent is resident/.test(entry.text))
  })
  assert.equal(rootAgent.followups.length, 1, 'a resident Agent with turn/end is not assumed terminal')
  const liveState = await request({ op: 'state', sessionId: 'root-recover' })
  const liveNode = liveState.body.state.tree.nodes.find(node => node.id === 'child-recover' && node.activationKey?.includes('run-active-reload'))
  assert.equal(liveNode.active, true, 'the child remains unresolved while its Agent is resident')

  agents.delete('child-recover')
  throwChildSnapshot = false
  durableChildEvents = childEvents.slice()
  await request({ op: 'state', sessionId: 'root-recover' }) // re-schedule once the Agent is confirmed absent
  await waitUntil(() => rootAgent.followups.length === 2)
  assert.match(rootAgent.followups.at(-1).content[0].text, /result recovered from the unload gap/)
  assert.match(rootAgent.followups.at(-1).content[0].text, /not a replay of the original subagent\/end event/)
  const restoredState = await request({ op: 'state', sessionId: 'root-recover' })
  const restoredBatch = restoredState.body.state.batches.find(batch => batch.id === activePlan.batch_id)
  const recoveredNode = restoredState.body.state.tree.nodes.find(node => node.id === 'child-recover' && node.activationKey?.includes('run-active-reload'))
  assert.equal(recoveredNode.recoveredFromSessionLog, true, 'recovery is explicitly marked as reconstructed from the session log')
  assert.equal(restoredBatch.closed, true, 'restored batch closes only after reconstructed result delivery')
  assert.equal(restoredBatch.deliveredCount, 1)
  agents.set('child-recover', childAgent)

  const beforeFreshActivation = rootAgent.followups.length
  await planTool.definition.execute({ name: 'fresh-after-reconstruction', children: ['agent-recover'] }, { agent: rootAgent })
  emit('subagent/start', { runId: 'run-fresh-after-reconstruction', provider: 'spawn', parentSessionId: 'root-recover', id: 'child-recover', local: true })
  const freshState = await request({ op: 'state', sessionId: 'root-recover' })
  const freshNode = freshState.body.state.tree.nodes.find(node => node.id === 'child-recover' && node.activationKey?.includes('run-fresh-after-reconstruction'))
  assert.equal(freshNode.recoveredFromSessionLog, false, 'a new activation does not inherit the previous activation recovery marker')
  emit('subagent/end', {
    runId: 'run-fresh-after-reconstruction', provider: 'spawn', parentSessionId: 'root-recover', id: 'child-recover', local: true,
    stopReason: 'completed', lastAssistantMessage: [{ type: 'text', text: 'fresh activation result' }],
  })
  await waitUntil(() => rootAgent.followups.length === beforeFreshActivation + 1)

  const beforeRealEndCorrection = rootAgent.followups.length
  emit('subagent/end', {
    runId: 'run-active-reload', provider: 'spawn', parentSessionId: 'root-recover', id: 'child-recover', local: true,
    stopReason: 'completed', lastAssistantMessage: [{ type: 'text', text: 'authoritative lifecycle result after reconstruction' }],
  })
  await waitUntil(() => rootAgent.followups.length === beforeRealEndCorrection + 1)
  assert.match(rootAgent.followups.at(-1).content[0].text, /authoritative lifecycle result after reconstruction/)
  assert.doesNotMatch(rootAgent.followups.at(-1).content[0].text, /not a replay of the original subagent\/end event/)
  const correctedState = await request({ op: 'state', sessionId: 'root-recover' })
  const correctedNode = correctedState.body.state.tree.nodes.find(node => node.id === 'child-recover' && node.activationKey?.includes('run-active-reload'))
  assert.equal(correctedNode.recoveredFromSessionLog, false, 'a real lifecycle event replaces the reconstructed result')

  // An observed disposal fallback can still be corrected from the durable log after an unload gap.
  const beforeDisposedBatch = rootAgent.followups.length
  const readsBeforeDisposedRecovery = persistenceReads
  const closesBeforeDisposedRecovery = persistenceCloses
  const disposedPlan = await planTool.definition.execute({ name: 'disposed-log-recovery', children: ['agent-recover'] }, { agent: rootAgent })
  emit('subagent/start', { runId: 'run-disposed-gap', provider: 'spawn', parentSessionId: 'root-recover', id: 'child-recover', local: true })
  emit('agent/disposed', { agent: childAgent })
  agents.delete('child-recover')
  await cleanup?.()
  assert.equal(rootAgent.followups.length, beforeDisposedBatch, 'hot unload never wakes the root while retaining a disposed child')
  assert.equal(fs.existsSync(checkpointFile), true, 'disposed state is checkpointed across hot unload')
  const beforeDisposedRecovery = rootAgent.followups.length
  durableChildEvents = [
    { type: 'assistant/message', seq: 2, time: Date.now(), data: { message: { content: [{ type: 'text', text: 'result recovered from disposed child log' }] } } },
    { type: 'turn/end', seq: 3, time: Date.now(), data: { turn: 2, reason: { kind: 'completed' } } },
  ]
  const { apply: applyDisposedReload } = await import('../index.js?recover-disposed-log')
  applyDisposedReload(ctx)
  await waitUntil(() => rootAgent.followups.length === beforeDisposedRecovery + 1)
  assert.match(rootAgent.followups.at(-1).content[0].text, /result recovered from disposed child log/)
  assert.match(rootAgent.followups.at(-1).content[0].text, /not a replay of the original subagent\/end event/)
  assert.doesNotMatch(rootAgent.followups.at(-1).content[0].text, /disposed without a subagent\/end result/)
  const disposedRecoveryState = await request({ op: 'state', sessionId: 'root-recover' })
  const disposedRecoveredNode = disposedRecoveryState.body.state.tree.nodes.find(node => node.id === 'child-recover' && node.activationKey?.includes('run-disposed-gap'))
  assert.equal(disposedRecoveredNode.recoveredFromSessionLog, true)
  assert.equal(persistenceOpenId, 'child-recover')
  assert.equal(persistenceOpenMode, 'read')
  assert.equal(persistenceReads, readsBeforeDisposedRecovery + 1)
  assert.equal(persistenceCloses, closesBeforeDisposedRecovery + 1, 'raw persisted log handle closes after recovery')
  assert.ok(disposedPlan.batch_id)
  agents.set('child-recover', childAgent)

  // A disposal request must move an already scheduled startup recovery earlier than the grace fallback.
  childEvents.length = 0
  const earlyRecoveryPlan = await planTool.definition.execute({ name: 'early-disposal-recovery', children: ['agent-recover'] }, { agent: rootAgent })
  emit('subagent/start', { runId: 'run-early-disposal', provider: 'spawn', parentSessionId: 'root-recover', id: 'child-recover', local: true })
  await cleanup?.()
  const beforeEarlyRecovery = rootAgent.followups.length
  durableChildEvents = [
    { type: 'assistant/message', seq: 0, time: Date.now(), data: { message: { content: [{ type: 'text', text: 'recovered before disposal fallback' }] } } },
    { type: 'turn/end', seq: 1, time: Date.now(), data: { turn: 3, reason: { kind: 'completed' } } },
  ]
  agents.set('child-recover', childAgent)
  persistenceReadOutcomes = ['error', 'empty'] // the log read fails once, then lacks the just-committed end event
  const readsBeforeEarlyRecovery = persistenceReads
  const scanGate = { started: deferred(), release: deferred(), finished: deferred() }
  const retryTimerGate = holdTimersWithDelay(RECOVERY_RETRY_DELAY_MS)
  const secondRecoveryRead = deferred()
  persistenceReadGate = scanGate
  persistenceReadStartedObserver = count => { if (count === readsBeforeEarlyRecovery + 2) secondRecoveryRead.resolve() }
  try {
    const { apply: applyEarlyRecovery } = await import('../index.js?recover-earlier-deadline')
    applyEarlyRecovery(ctx)
    await request({ op: 'state', sessionId: 'root-recover' }) // keep the child resident until the long startup scan is scheduled
    emit('agent/disposed', { agent: childAgent })
    agents.delete('child-recover')
    await scanGate.started.promise
    persistenceReadGate = null
    await request({ op: 'state', sessionId: 'root-recover' }) // request an immediate rerun while the persistence read is still in flight
    scanGate.release.resolve()
    const reranBeforeNormalRetry = await Promise.race([
      secondRecoveryRead.promise.then(() => true),
      sleep(1000).then(() => false),
    ])
    assert.equal(reranBeforeNormalRetry, true, 'in-flight request schedules the next scan before the normal 50ms retry timer')
    await waitUntil(() => retryTimerGate.count > 0) // second snapshot is empty; hold its ordinary retry explicitly
    assert.equal(retryTimerGate.count, 1, 'the later retry is held so it cannot mask an ignored earlier-deadline request')
    retryTimerGate.releaseAll()
    retryTimerGate.restore()
    persistenceReadStartedObserver = null
    await waitUntil(() => rootAgent.followups.length === beforeEarlyRecovery + 1)
    assert.match(rootAgent.followups.at(-1).content[0].text, /recovered before disposal fallback/)
    assert.doesNotMatch(rootAgent.followups.at(-1).content[0].text, /disposed without a subagent\/end result/)
    assert.ok(persistenceReads >= readsBeforeEarlyRecovery + 3, 'bounded retries recover after a read error and an empty committed-log snapshot')
  } finally {
    persistenceReadGate = null
    scanGate.release.resolve()
    retryTimerGate.releaseAll()
    retryTimerGate.restore()
    persistenceReadStartedObserver = null
  }
  await sleep(1100)
  assert.equal(rootAgent.followups.length, beforeEarlyRecovery + 1, 'later startup timer cannot emit a duplicate fallback wake')
  assert.ok(earlyRecoveryPlan.batch_id)
  agents.set('child-recover', childAgent)

  // Promise rejection retains a stable delivery id and retries without losing the pending journal.
  const successfulBeforeRetry = rootAgent.followups.length
  const attemptsBeforeRetry = rootAgent.attemptedDeliveryIds.length
  rootAgent.failNextFollowup = true
  const retryPlan = await planTool.definition.execute({ name: 'retry-delivery', children: ['agent-recover'] }, { agent: rootAgent })
  emit('subagent/start', { runId: 'run-retry-delivery', provider: 'spawn', parentSessionId: 'root-recover', id: 'child-recover', local: true })
  emit('subagent/end', {
    runId: 'run-retry-delivery', provider: 'spawn', parentSessionId: 'root-recover', id: 'child-recover', local: true,
    stopReason: 'completed', lastAssistantMessage: [{ type: 'text', text: 'result after transient rejection' }],
  })
  await waitUntil(() => rootAgent.attemptedDeliveryIds.length === attemptsBeforeRetry + 1)
  assert.equal(rootAgent.followups.length, successfulBeforeRetry, 'rejected wake is not marked delivered')
  const pendingFile = path.join(data, 'pending', 'root-recover.json')
  assert.equal(fs.existsSync(pendingFile), true, 'rejected delivery remains in the durable pending journal')
  assert.match(fs.readFileSync(pendingFile, 'utf8'), /result after transient rejection/)
  await waitUntil(() => rootAgent.followups.length === successfulBeforeRetry + 1)
  assert.equal(rootAgent.attemptedDeliveryIds.length, attemptsBeforeRetry + 2, 'retry attempts the wake exactly once more')
  assert.equal(rootAgent.attemptedDeliveryIds.at(-1), rootAgent.attemptedDeliveryIds.at(-2), 'retry preserves the deterministic delivery id')
  assert.match(rootAgent.followups.at(-1).content[0].text, /result after transient rejection/)
  const retryState = await request({ op: 'state', sessionId: 'root-recover' })
  const retryBatch = retryState.body.state.batches.find(batch => batch.id === retryPlan.batch_id)
  assert.equal(retryBatch.closed, true)

  // Each continuation activation keeps its own result file and survives a second reload.
  const beforeActivationResults = rootAgent.followups.length
  const firstStoredPlan = await planTool.definition.execute({ name: 'stored-activation-1', children: ['agent-recover'] }, { agent: rootAgent })
  emit('subagent/start', { runId: 'run-stored-1', provider: 'spawn', parentSessionId: 'root-recover', id: 'child-recover', local: true })
  emit('subagent/end', {
    runId: 'run-stored-1', provider: 'spawn', parentSessionId: 'root-recover', id: 'child-recover', local: true,
    stopReason: 'completed', lastAssistantMessage: [{ type: 'text', text: 'first activation persisted independently' }],
  })
  await waitUntil(() => rootAgent.followups.length === beforeActivationResults + 1)
  const secondStoredPlan = await planTool.definition.execute({ name: 'stored-activation-2', children: ['agent-recover'] }, { agent: rootAgent })
  emit('subagent/start', { runId: 'run-stored-2', provider: 'spawn', parentSessionId: 'root-recover', id: 'child-recover', local: true })
  emit('subagent/end', {
    runId: 'run-stored-2', provider: 'spawn', parentSessionId: 'root-recover', id: 'child-recover', local: true,
    stopReason: 'completed', lastAssistantMessage: [{ type: 'text', text: 'second activation persisted independently' }],
  })
  await waitUntil(() => rootAgent.followups.length === beforeActivationResults + 2)
  const beforeResultReload = await request({ op: 'state', sessionId: 'root-recover' })
  const firstStoredNode = beforeResultReload.body.state.tree.nodes.find(node => node.id === 'child-recover' && node.activationKey?.includes('run-stored-1'))
  const secondStoredNode = beforeResultReload.body.state.tree.nodes.find(node => node.id === 'child-recover' && node.activationKey?.includes('run-stored-2'))
  assert.ok(firstStoredNode?.resultPath && secondStoredNode?.resultPath)
  assert.notEqual(firstStoredNode.resultPath, secondStoredNode.resultPath, 'continuable activations write to separate durable files')
  assert.match(fs.readFileSync(firstStoredNode.resultPath, 'utf8'), /first activation persisted independently/)
  assert.match(fs.readFileSync(secondStoredNode.resultPath, 'utf8'), /second activation persisted independently/)
  await cleanup?.()

  const { apply: applyAfterResultReload } = await import('../index.js?recover-results')
  applyAfterResultReload(ctx)
  const afterResultReload = await request({ op: 'state', sessionId: 'root-recover' })
  const firstReloadedNode = afterResultReload.body.state.tree.nodes.find(node => node.id === 'child-recover' && node.activationKey?.includes('run-stored-1'))
  const secondReloadedNode = afterResultReload.body.state.tree.nodes.find(node => node.id === 'child-recover' && node.activationKey?.includes('run-stored-2'))
  const firstReloadedResult = await request({ op: 'result', sessionId: 'root-recover', childId: 'child-recover', activationKey: firstReloadedNode.activationKey })
  const secondReloadedResult = await request({ op: 'result', sessionId: 'root-recover', childId: 'child-recover', activationKey: secondReloadedNode.activationKey })
  assert.match(firstReloadedResult.body.result.text, /first activation persisted independently/)
  assert.match(secondReloadedResult.body.result.text, /second activation persisted independently/)
  assert.notEqual(firstStoredPlan.batch_id, secondStoredPlan.batch_id)

  // A deferred recovery read completing after cleanup cannot overwrite the next generation's checkpoint.
  agents.set('child-recover', childAgent)
  const beforeUnloadScanWake = rootAgent.followups.length
  const unloadScanPlan = await planTool.definition.execute({ name: 'recovery-scan-unload', children: ['agent-recover'] }, { agent: rootAgent })
  emit('subagent/start', { runId: 'run-unload-scan', provider: 'spawn', parentSessionId: 'root-recover', id: 'child-recover', local: true })
  const readGate = { started: deferred(), release: deferred(), finished: deferred(), signal: undefined }
  persistenceReadGate = readGate
  emit('agent/disposed', { agent: childAgent })
  agents.delete('child-recover')
  await readGate.started.promise
  await cleanup?.()
  persistenceReadGate = null

  const { apply: applyAfterDeferredScan } = await import('../index.js?recover-after-deferred-scan')
  applyAfterDeferredScan(ctx)
  emit('subagent/end', {
    runId: 'run-unload-scan', provider: 'spawn', parentSessionId: 'root-recover', id: 'child-recover', local: true,
    stopReason: 'completed', lastAssistantMessage: [{ type: 'text', text: 'new generation checkpoint state' }],
  })
  await waitUntil(() => rootAgent.followups.length === beforeUnloadScanWake + 1)
  const checkpointAfterReloadEvent = fs.readFileSync(checkpointFile, 'utf8')
  assert.match(checkpointAfterReloadEvent, /run-unload-scan/)
  assert.ok(unloadScanPlan.batch_id)

  durableChildEvents = [
    { type: 'assistant/message', seq: 0, time: Date.now(), data: { message: { content: [{ type: 'text', text: 'late stale scan result' }] } } },
    { type: 'turn/end', seq: 1, time: Date.now(), data: { turn: 5, reason: { kind: 'completed' } } },
  ]
  const closesBeforeLateRead = persistenceCloses
  const wakesBeforeLateRead = rootAgent.followups.length
  readGate.release.resolve()
  await waitUntil(() => persistenceCloses > closesBeforeLateRead)
  await sleep(30)
  assert.equal(fs.readFileSync(checkpointFile, 'utf8'), checkpointAfterReloadEvent, 'a completed old scan cannot overwrite the new generation checkpoint')
  assert.equal(readGate.signal?.aborted, true, 'unload aborts the in-flight durable read')
  assert.equal(rootAgent.followups.length, wakesBeforeLateRead, 'the disposed scan cannot issue a late wake')

  await cleanup?.()
  fs.rmSync(temp, { recursive: true, force: true })
  console.log('RECOVERY TESTS PASSED')
}

main().catch(async error => {
  console.error(error)
  try { await cleanup?.() } catch {}
  try { fs.rmSync(temp, { recursive: true, force: true }) } catch {}
  process.exitCode = 1
})
