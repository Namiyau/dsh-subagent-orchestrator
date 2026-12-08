import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { EventEmitter } from 'node:events'

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'sao-watch-test-'))
process.env.DSH_PROFILE_DIR = temp
process.env.DSH_SUBAGENT_ORCHESTRATOR_WATCH_MIN_MS = '50'
process.env.DSH_SUBAGENT_ORCHESTRATOR_WATCH_INITIAL_MS = '60'
process.env.DSH_SUBAGENT_ORCHESTRATOR_WATCH_MAX_MS = '200'
process.env.DSH_SUBAGENT_ORCHESTRATOR_STALL_MIN_MS = '120'
process.env.DSH_SUBAGENT_ORCHESTRATOR_STALL_MAX_MS = '300'
process.env.DSH_SUBAGENT_ORCHESTRATOR_IDLE_TERMINAL_MS = '100'
fs.mkdirSync(path.join(temp, 'plugin-data', 'subagent-orchestrator'), { recursive: true })

const rootSession = {
  id: 'root-watch',
  header: { id: 'root-watch', cwd: path.join(temp, 'project'), createdAt: Date.now() },
  snapshotEvents: () => [],
}
const rootAgent = {
  id: 'root-watch',
  session: rootSession,
  options: { provider: 'p', model: 'm' },
  model: { current: () => ({ provider: 'p', model: 'm' }), select: () => {} },
  status: 'idle',
  followups: [],
  steers: [],
  followup(message) { this.followups.push(message) },
  steer(message) { this.steers.push(message) },
}
const childSession = {
  id: 'child-watch',
  header: { id: 'child-watch', parentSession: 'root-watch', origin: 'subagent', delegationDepth: 1, cwd: path.join(temp, 'project') },
  snapshotEvents: () => [],
}
const childAgent = {
  id: 'child-watch',
  session: childSession,
  options: { provider: 'p', model: 'm', subagentDepth: 1 },
  model: { current: () => ({ provider: 'p', model: 'm' }), select: () => {} },
  status: 'running',
  inbox: { nextTurn: [], nextStep: [] },
}
const child2Session = {
  id: 'child-watch-2',
  header: { id: 'child-watch-2', parentSession: 'root-watch', origin: 'subagent', delegationDepth: 1, cwd: path.join(temp, 'project') },
  snapshotEvents: () => [],
}
const child2Agent = {
  id: 'child-watch-2', session: child2Session,
  options: { provider: 'p', model: 'm', subagentDepth: 1 },
  model: { current: () => ({ provider: 'p', model: 'm' }), select: () => {} },
  status: 'idle', inbox: { nextTurn: [], nextStep: [] },
}
const child3Session = {
  id: 'child-watch-3',
  header: { id: 'child-watch-3', parentSession: 'root-watch', origin: 'subagent', delegationDepth: 1, cwd: path.join(temp, 'project') },
  snapshotEvents: () => [],
}
const child3Agent = {
  id: 'child-watch-3', session: child3Session,
  options: { provider: 'p', model: 'm', subagentDepth: 1 },
  model: { current: () => ({ provider: 'p', model: 'm' }), select: () => {} },
  status: 'idle', inbox: { nextTurn: [], nextStep: [] },
}
const agents = new Map([['root-watch', rootAgent], ['child-watch', childAgent], ['child-watch-2', child2Agent], ['child-watch-3', child3Agent]])
const listeners = new Map()
const disposers = []
const interrupted = []
let guard
let section
let route
let planTool
let cleanup
let llmCalls = 0

const ctx = {
  logger: { warn() {}, info() {} },
  agents: { get: id => agents.get(id), list: () => [...agents.values()] },
  subagents: {
    resolveMaxDepth: () => 2,
    maxActiveSubagents: 4,
    interrupt: (targetId, authority) => { interrupted.push({ targetId, authority }) },
    namesOf: agent => ({ self: agent.id === 'child-watch' ? 'agent-watch' : agent.id === 'child-watch-2' ? 'agent-watch-2' : agent.id === 'child-watch-3' ? 'agent-watch-3' : agent.id === 'child-watch-4' ? 'agent-watch-4' : 'lead' }),
  },
  llm: {
    listProviders: () => { llmCalls += 1; return [] },
    listModels: async () => { llmCalls += 1; return [] },
    resolveModelInfo: async () => { llmCalls += 1; return { reasoning: { efforts: [] } } },
  },
  tools: {
    guard: fn => { guard = fn; return () => { guard = undefined } },
    register: (definition, options) => { planTool = { definition, options }; return () => { planTool = undefined } },
  },
  systemPrompt: { getSectionOrder: () => 50, section: value => { section = value; return () => { section = undefined } } },
  webServer: { register: value => { route = value; return () => { route = undefined } } },
  workingDirectory: { get: () => path.join(temp, 'project') },
  get: name => {
    if (name === 'sessions') return { get: id => agents.get(id)?.session }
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
    disposers.push(dispose)
    cleanup = dispose
    return () => { dispose?.() }
  },
}

function request(payload) {
  return new Promise((resolve, reject) => {
    const req = new EventEmitter()
    req.method = 'POST'
    const res = {
      status: 200,
      writeHead(status) { this.status = status },
      end(body) { resolve({ status: this.status, body: JSON.parse(body) }) },
    }
    route.handler(req, res, { principal: { kind: 'owner' } })
    req.emit('data', Buffer.from(JSON.stringify(payload)))
    req.emit('end')
    setTimeout(() => reject(new Error('API timeout')), 3000)
  })
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
async function waitUntil(predicate, timeoutMs = 3000) {
  const deadline = Date.now() + timeoutMs
  while (!predicate()) {
    if (Date.now() >= deadline) throw new Error('timed out waiting for regression condition')
    await sleep(20)
  }
}
async function beginTurn(agent, turn, step = 1) {
  for (const listener of listeners.get('agent/pre-step') ?? []) {
    await listener({ agent, messages: [], turn, step, signal: new AbortController().signal, modelSelection: {} }, async () => ({ kind: 'enter', messages: [] }))
  }
}

async function main() {
  const { apply } = await import('../index.js?watch-test')
  apply(ctx)
  assert.ok(guard && section && route && planTool)
  await request({
    op: 'set',
    sessionId: 'root-watch',
    scope: 'session',
    config: { enabled: true, strategy: 2, limits: { maxDepth: 2, maxActive: 1, maxLaunches: 10 }, models: null },
  })

  // agent/created is awaited before activation and may observe idle Agents; reserve slots before awaits.
  childAgent.status = 'idle'
  child2Agent.status = 'idle'
  const creationResults = await Promise.allSettled([childAgent, child2Agent].map(async agent => {
    for (const listener of listeners.get('agent/created') ?? []) await listener({ agent, source: 'startup' })
  }))
  assert.equal(creationResults.filter(result => result.status === 'fulfilled').length, 1, 'concurrent idle child creations reserve maxActive slots atomically')
  const rejectedCreation = creationResults.find(result => result.status === 'rejected')
  assert.match(String(rejectedCreation.reason?.message), /would exceed the effective maximum 1/)
  for (const agent of [childAgent, child2Agent]) {
    agents.delete(agent.id)
    for (const listener of listeners.get('agent/disposed') ?? []) listener({ agent })
  }
  agents.set(childAgent.id, childAgent)
  agents.set(child2Agent.id, child2Agent)
  childAgent.status = 'idle'
  for (const listener of listeners.get('agent/status') ?? []) listener({ agent: childAgent, status: 'idle' })
  child2Agent.status = 'idle'
  await beginTurn(rootAgent, 42, 1)
  const beforeCancelledCreationWake = rootAgent.followups.length
  const createdListener = listeners.get('agent/created')?.[0]
  assert.ok(createdListener)
  const creationPending = createdListener({ agent: child2Agent, source: 'startup' })
  for (const listener of listeners.get('session/event') ?? []) listener(rootSession, { type: 'turn/end', data: { turn: 42, reason: { kind: 'aborted', reason: { kind: 'user' } } } })
  await creationPending
  assert.equal(interrupted.filter(item => item.targetId === 'child-watch-2').length, 1, 'root cancellation during the creation hook await interrupts the reserved child')
  agents.delete(child2Agent.id)
  for (const listener of listeners.get('agent/disposed') ?? []) listener({ agent: child2Agent })
  await beginTurn(rootAgent, 43, 1)
  agents.set(child2Agent.id, child2Agent)
  child2Agent.status = 'running'
  const interruptCountBeforeDisposedLateStart = interrupted.length
  for (const listener of listeners.get('subagent/start') ?? []) listener({ runId: 'run-cancelled-late', provider: 'spawn', parentSessionId: 'root-watch', id: 'child-watch-2', local: true })
  assert.equal(interrupted.length, interruptCountBeforeDisposedLateStart + 1, 'late start after disposal is re-interrupted using its original cancelled turn')
  const lateCancelledState = await request({ op: 'state', sessionId: 'root-watch' })
  const lateCancelledNode = lateCancelledState.body.state.tree.nodes.find(node => node.id === 'child-watch-2' && node.activationKey?.includes('run-cancelled-late'))
  assert.equal(lateCancelledNode.batchId, undefined, 'a cancelled old-turn activation is not attached to the new root turn batch')
  for (const listener of listeners.get('subagent/end') ?? []) listener({
    runId: 'run-cancelled-late', provider: 'spawn', parentSessionId: 'root-watch', id: 'child-watch-2', local: true,
    stopReason: 'aborted', lastAssistantMessage: [{ type: 'text', text: 'cancelled late result' }],
  })
  child2Agent.status = 'idle'
  for (const listener of listeners.get('agent/status') ?? []) listener({ agent: child2Agent, status: 'idle' })
  await sleep(100)
  assert.equal(rootAgent.followups.length, beforeCancelledCreationWake, 'cancelled dispose/start race never wakes the root')
  await beginTurn(rootAgent, 43, 1)
  childAgent.status = 'running'

  for (const listener of listeners.get('subagent/start') ?? []) {
    listener({ runId: 'run-watch', provider: 'spawn', parentSessionId: 'root-watch', id: 'child-watch', local: true })
  }
  childAgent.status = 'idle'
  for (const listener of listeners.get('agent/status') ?? []) listener({ agent: childAgent, status: 'idle' })
  await waitUntil(() => rootAgent.followups.length === 1)
  assert.equal(rootAgent.followups.length, 1, 'adaptive watchdog must deliver a status notice without a fixed 20-minute timeout')
  assert.match(rootAgent.followups[0].content[0].text, /no progress/)
  const idleState = await request({ op: 'state', sessionId: 'root-watch' })
  const idleBatch = idleState.body.state.batches.find(item => item.children.some(child => child.id === 'child-watch'))
  assert.equal(idleBatch.terminalCount, 0, 'idle with no inbox is waiting, never terminal')
  assert.equal(llmCalls, 0, 'watchdog checks must not trigger LLM inference')

  for (const listener of listeners.get('subagent/end') ?? []) {
    listener({
      runId: 'run-watch',
      provider: 'spawn',
      parentSessionId: 'root-watch',
      id: 'child-watch',
      local: true,
      stopReason: 'completed',
      lastAssistantMessage: [{ type: 'text', text: 'late result' }],
    })
  }
  for (const listener of listeners.get('agent/turn-stopping') ?? []) {
    listener({ agent: rootAgent, turn: 43, signal: new AbortController().signal })
  }
  await waitUntil(() => rootAgent.followups.length === 2)
  assert.equal(rootAgent.followups.length, 2, 'later result after a stalled status must be delivered')
  assert.match(rootAgent.followups[1].content[0].text, /late result/)
  const state = await request({ op: 'state', sessionId: 'root-watch' })
  const batch = state.body.state.batches.find(item => item.children.some(child => child.id === 'child-watch'))
  assert.ok(batch)
  assert.equal(batch.status, 'delivered')
  assert.equal(batch.deliveredCount, 1)
  assert.equal(batch.terminalCount, 1)

  // Accepted creates that have not emitted subagent/start keep their counted launch across HMR.
  await beginTurn(rootAgent, 44, 1)
  child3Agent.status = 'idle'
  const beforeLaunchGap = await request({ op: 'state', sessionId: 'root-watch' })
  const launchesBeforeGap = beforeLaunchGap.body.state.metrics.launches
  for (const listener of listeners.get('agent/created') ?? []) await listener({ agent: child3Agent, source: 'startup' })
  const afterAcceptedCreate = await request({ op: 'state', sessionId: 'root-watch' })
  assert.equal(afterAcceptedCreate.body.state.metrics.launches, launchesBeforeGap + 1)
  const checkpointFile = path.join(temp, 'plugin-data', 'subagent-orchestrator', 'checkpoints', 'root-watch.json')
  const checkpoint = JSON.parse(fs.readFileSync(checkpointFile, 'utf8'))
  const savedReservation = checkpoint.creationReservations.find(item => item.sessionId === 'child-watch-3')
  assert.equal(savedReservation.countedLaunch, true, 'checkpoint preserves the accepted launch count before start')
  await cleanup?.()

  const { apply: applyAfterCreateGap } = await import('../index.js?watch-reload-count')
  applyAfterCreateGap(ctx)
  const afterCreateReload = await request({ op: 'state', sessionId: 'root-watch' })
  assert.equal(afterCreateReload.body.state.metrics.launches, launchesBeforeGap + 1)
  child3Agent.status = 'running'
  for (const listener of listeners.get('subagent/start') ?? []) listener({ runId: 'run-start-after-hmr', provider: 'spawn', parentSessionId: 'root-watch', id: 'child-watch-3', local: true })
  const afterLateStart = await request({ op: 'state', sessionId: 'root-watch' })
  assert.equal(afterLateStart.body.state.metrics.launches, launchesBeforeGap + 1, 'late start does not count the same creation twice')
  for (const listener of listeners.get('subagent/end') ?? []) listener({
    runId: 'run-start-after-hmr', provider: 'spawn', parentSessionId: 'root-watch', id: 'child-watch-3', local: true,
    stopReason: 'completed', lastAssistantMessage: [{ type: 'text', text: 'start after HMR' }],
  })
  await waitUntil(() => rootAgent.followups.length >= 3)
  assert.match(rootAgent.followups.at(-1).content[0].text, /start after HMR/)
  child3Agent.status = 'idle'
  for (const listener of listeners.get('agent/status') ?? []) listener({ agent: child3Agent, status: 'idle' })

  // Cleanup waits for a pending creation hook and prevents it from committing after the final checkpoint.
  const child4Session = {
    id: 'child-watch-4',
    header: { id: 'child-watch-4', parentSession: 'root-watch', origin: 'subagent', delegationDepth: 1, cwd: path.join(temp, 'project') },
    snapshotEvents: () => [],
  }
  const child4Agent = {
    id: 'child-watch-4', session: child4Session,
    options: { provider: 'p', model: 'm', subagentDepth: 1 },
    model: { current: () => ({ provider: 'p', model: 'm' }), select: () => {} },
    status: 'idle', inbox: { nextTurn: [], nextStep: [] },
  }
  agents.set(child4Agent.id, child4Agent)
  await beginTurn(rootAgent, 45, 1)
  await request({
    op: 'set', sessionId: 'root-watch', scope: 'session',
    config: { enabled: true, strategy: 2, limits: { maxDepth: 2, maxActive: 1, maxLaunches: 10 }, models: [{ provider: 'p', model: 'm', efforts: [] }, { provider: 'authorized', model: 'fallback', efforts: [] }] },
  })
  const beforePendingHook = await request({ op: 'state', sessionId: 'root-watch' })
  const launchesBeforePendingHook = beforePendingHook.body.state.metrics.launches
  const originalResolveModelInfo = ctx.llm.resolveModelInfo
  let releaseModelLookup
  let modelLookupStarted = false
  const modelLookupGate = new Promise(resolve => { releaseModelLookup = resolve })
  ctx.llm.resolveModelInfo = async (provider, model) => {
    if (provider === 'p' && model === 'm') {
      modelLookupStarted = true
      await modelLookupGate
      throw new Error('route unavailable during test')
    }
    return { reasoning: { efforts: [] } }
  }
  const pendingCreate = listeners.get('agent/created')?.[0]({ agent: child4Agent, source: 'startup' })
  await waitUntil(() => modelLookupStarted)
  let cleanupFinished = false
  const cleanupPendingHook = cleanup().then(() => { cleanupFinished = true })
  await sleep(80)
  assert.equal(cleanupFinished, false, 'cleanup waits for the in-flight agent/created hook')
  releaseModelLookup()
  await cleanupPendingHook
  await pendingCreate
  const hookCheckpoint = JSON.parse(fs.readFileSync(checkpointFile, 'utf8'))
  assert.equal(hookCheckpoint.launches, launchesBeforePendingHook, 'a hook released during unload cannot mutate the final launch checkpoint')
  ctx.llm.resolveModelInfo = originalResolveModelInfo

  const { apply: applyAfterHookUnload } = await import('../index.js?watch-hook-unload')
  applyAfterHookUnload(ctx)
  const afterHookUnload = await request({ op: 'state', sessionId: 'root-watch' })
  assert.equal(afterHookUnload.body.state.metrics.launches, launchesBeforePendingHook)

  // Cancellation metadata survives when the same in-flight hook is cancelled and then unloaded.
  const child5Session = {
    id: 'child-watch-5',
    header: { id: 'child-watch-5', parentSession: 'root-watch', origin: 'subagent', delegationDepth: 1, cwd: path.join(temp, 'project') },
    snapshotEvents: () => [],
  }
  const child5Agent = {
    id: 'child-watch-5', session: child5Session,
    options: { provider: 'p', model: 'm', subagentDepth: 1 },
    model: { current: () => ({ provider: 'p', model: 'm' }), select: () => {} },
    status: 'idle', inbox: { nextTurn: [], nextStep: [] },
  }
  agents.set(child5Agent.id, child5Agent)
  await beginTurn(rootAgent, 46, 1)
  let releaseCancelledLookup
  let cancelledLookupStarted = false
  const cancelledLookupGate = new Promise(resolve => { releaseCancelledLookup = resolve })
  ctx.llm.resolveModelInfo = async (provider, model) => {
    if (provider === 'p' && model === 'm') {
      cancelledLookupStarted = true
      await cancelledLookupGate
      throw new Error('route unavailable during cancellation test')
    }
    return { reasoning: { efforts: [] } }
  }
  const cancelledCreate = listeners.get('agent/created')?.[0]({ agent: child5Agent, source: 'startup' })
  await waitUntil(() => cancelledLookupStarted)
  const beforeCancelledUnloadInterrupt = interrupted.filter(item => item.targetId === 'child-watch-5').length
  for (const listener of listeners.get('session/event') ?? []) listener(rootSession, { type: 'turn/end', data: { turn: 46, reason: { kind: 'aborted', reason: { kind: 'user' } } } })
  assert.equal(interrupted.filter(item => item.targetId === 'child-watch-5').length, beforeCancelledUnloadInterrupt + 1)
  await beginTurn(rootAgent, 47, 1)
  const beforeCancelledUnloadFollowups = rootAgent.followups.length
  let cancelledCleanupFinished = false
  const cancelledCleanup = cleanup().then(() => { cancelledCleanupFinished = true })
  await sleep(80)
  assert.equal(cancelledCleanupFinished, false)
  releaseCancelledLookup()
  await cancelledCleanup
  await cancelledCreate
  const cancelledCheckpoint = JSON.parse(fs.readFileSync(checkpointFile, 'utf8'))
  const savedCancelledReservation = cancelledCheckpoint.creationReservations.find(item => item.sessionId === 'child-watch-5')
  assert.equal(savedCancelledReservation.turn, 46)
  assert.equal(savedCancelledReservation.cancelRequested, true)
  assert.equal(savedCancelledReservation.reinterruptRequired, true)
  assert.equal(savedCancelledReservation.countsActive, false)
  ctx.llm.resolveModelInfo = originalResolveModelInfo

  const { apply: applyCancelledCreateReload } = await import('../index.js?watch-cancelled-create-reload')
  const beforeCancelledReloadInterrupt = interrupted.filter(item => item.targetId === 'child-watch-5').length
  applyCancelledCreateReload(ctx)
  assert.equal(interrupted.filter(item => item.targetId === 'child-watch-5').length, beforeCancelledReloadInterrupt + 1, 'reload retries cancellation for a restored cancelled reservation')
  child5Agent.status = 'running'
  const beforeLateCancelledStartInterrupt = interrupted.filter(item => item.targetId === 'child-watch-5').length
  for (const listener of listeners.get('subagent/start') ?? []) listener({ runId: 'run-cancelled-after-hmr', provider: 'spawn', parentSessionId: 'root-watch', id: 'child-watch-5', local: true })
  assert.equal(interrupted.filter(item => item.targetId === 'child-watch-5').length, beforeLateCancelledStartInterrupt, 'late start does not duplicate a successful reload retry')
  const cancelledAfterReload = await request({ op: 'state', sessionId: 'root-watch' })
  const cancelledAfterReloadNode = cancelledAfterReload.body.state.tree.nodes.find(node => node.id === 'child-watch-5' && node.activationKey?.includes('run-cancelled-after-hmr'))
  assert.equal(cancelledAfterReloadNode.batchId, undefined, 'cancelled pre-HMR creation cannot attach to the new turn')
  for (const listener of listeners.get('subagent/end') ?? []) listener({
    runId: 'run-cancelled-after-hmr', provider: 'spawn', parentSessionId: 'root-watch', id: 'child-watch-5', local: true,
    stopReason: 'aborted', lastAssistantMessage: [{ type: 'text', text: 'cancelled after HMR' }],
  })
  const afterCancelledEndCheckpoint = JSON.parse(fs.readFileSync(checkpointFile, 'utf8'))
  assert.equal(afterCancelledEndCheckpoint.creationReservations.some(item => item.sessionId === 'child-watch-5'), false, 'matching end releases the cancellation tombstone')
  assert.equal(rootAgent.followups.length, beforeCancelledUnloadFollowups, 'cancel+HMR race does not wake the root')
  child5Agent.status = 'idle'
  for (const listener of listeners.get('agent/status') ?? []) listener({ agent: child5Agent, status: 'idle' })

  // Even a failed native interrupt must leave enough cancellation intent to stop a disposed late start.
  await request({
    op: 'set', sessionId: 'root-watch', scope: 'session',
    config: { enabled: true, strategy: 2, limits: { maxDepth: 2, maxActive: 1, maxLaunches: 10 }, models: null },
  })
  const child6Session = {
    id: 'child-watch-6',
    header: { id: 'child-watch-6', parentSession: 'root-watch', origin: 'subagent', delegationDepth: 1, cwd: path.join(temp, 'project') },
    snapshotEvents: () => [],
  }
  const child6Agent = {
    id: 'child-watch-6', session: child6Session,
    options: { provider: 'p', model: 'm', subagentDepth: 1 },
    model: { current: () => ({ provider: 'p', model: 'm' }), select: () => {} },
    status: 'idle', inbox: { nextTurn: [], nextStep: [] },
  }
  agents.set(child6Agent.id, child6Agent)
  await beginTurn(rootAgent, 48, 1)
  for (const listener of listeners.get('agent/created') ?? []) await listener({ agent: child6Agent, source: 'startup' })
  const originalInterrupt = ctx.subagents.interrupt
  const failedInterruptAttempts = []
  ctx.subagents.interrupt = (targetId, authority) => {
    if (targetId === child6Agent.id) {
      failedInterruptAttempts.push(targetId)
      throw new Error('temporary native interrupt failure')
    }
    return originalInterrupt(targetId, authority)
  }
  for (const listener of listeners.get('session/event') ?? []) listener(rootSession, { type: 'turn/end', data: { turn: 48, reason: { kind: 'aborted', reason: { kind: 'user' } } } })
  assert.ok(failedInterruptAttempts.length > 0, 'fixture exercises a failed native interrupt')
  agents.delete(child6Agent.id)
  for (const listener of listeners.get('agent/disposed') ?? []) listener({ agent: child6Agent })
  await beginTurn(rootAgent, 49, 1)
  await cleanup?.()
  const failedInterruptCheckpoint = JSON.parse(fs.readFileSync(checkpointFile, 'utf8'))
  const savedFailedInterrupt = failedInterruptCheckpoint.creationReservations.find(item => item.sessionId === child6Agent.id)
  assert.equal(savedFailedInterrupt.turn, 48)
  assert.equal(savedFailedInterrupt.cancelledByTurn, true)
  assert.equal(savedFailedInterrupt.cancelRequested, false)
  assert.equal(savedFailedInterrupt.reinterruptRequired, true)
  assert.equal(savedFailedInterrupt.disposed, true)
  const missingDuringReloadAttempts = []
  ctx.subagents.interrupt = (targetId, authority) => {
    if (targetId === child6Agent.id && !agents.has(targetId)) {
      missingDuringReloadAttempts.push(targetId)
      throw new Error('child is not resident until late start')
    }
    return originalInterrupt(targetId, authority)
  }

  const { apply: applyFailedInterruptReload } = await import('../index.js?watch-failed-interrupt-reload')
  applyFailedInterruptReload(ctx)
  assert.ok(missingDuringReloadAttempts.length > 0, 'reload retry remains pending while the child is absent')
  agents.set(child6Agent.id, child6Agent)
  child6Agent.status = 'running'
  const successfulInterruptsBeforeLateStart = interrupted.filter(item => item.targetId === child6Agent.id).length
  for (const listener of listeners.get('subagent/start') ?? []) listener({ runId: 'run-failed-interrupt-late', provider: 'spawn', parentSessionId: 'root-watch', id: child6Agent.id, local: true })
  assert.equal(interrupted.filter(item => item.targetId === child6Agent.id).length, successfulInterruptsBeforeLateStart + 1, 'late start retries the failed interrupt')
  const failedInterruptState = await request({ op: 'state', sessionId: 'root-watch' })
  const failedInterruptNode = failedInterruptState.body.state.tree.nodes.find(node => node.id === child6Agent.id && node.activationKey?.includes('run-failed-interrupt-late'))
  assert.equal(failedInterruptNode.batchId, undefined)
  for (const listener of listeners.get('subagent/end') ?? []) listener({
    runId: 'run-failed-interrupt-late', provider: 'spawn', parentSessionId: 'root-watch', id: child6Agent.id, local: true,
    stopReason: 'aborted', lastAssistantMessage: [{ type: 'text', text: 'failed interrupt late result' }],
  })
  ctx.subagents.interrupt = originalInterrupt
  child6Agent.status = 'idle'
  for (const listener of listeners.get('agent/status') ?? []) listener({ agent: child6Agent, status: 'idle' })

  // A new activation after the matching terminal end is not mistaken for the old cancelled run.
  await beginTurn(rootAgent, 50, 1)
  child5Agent.status = 'running'
  const child5InterruptsBeforeNewRun = interrupted.filter(item => item.targetId === 'child-watch-5').length
  for (const listener of listeners.get('subagent/start') ?? []) listener({ runId: 'run-child5-next-turn', provider: 'spawn', parentSessionId: 'root-watch', id: 'child-watch-5', local: true })
  const child5NewRunState = await request({ op: 'state', sessionId: 'root-watch' })
  const child5NewRunNode = child5NewRunState.body.state.tree.nodes.find(node => node.id === 'child-watch-5' && node.activationKey?.includes('run-child5-next-turn'))
  assert.ok(child5NewRunNode.batchId, 'a fresh run after the old end joins its current-turn batch')
  assert.equal(interrupted.filter(item => item.targetId === 'child-watch-5').length, child5InterruptsBeforeNewRun, 'the old cancellation does not interrupt a new-turn activation')
  for (const listener of listeners.get('subagent/end') ?? []) listener({
    runId: 'run-child5-next-turn', provider: 'spawn', parentSessionId: 'root-watch', id: 'child-watch-5', local: true,
    stopReason: 'completed', lastAssistantMessage: [{ type: 'text', text: 'new run after terminal cancellation end' }],
  })
  child5Agent.status = 'idle'
  const child5AfterEndState = await request({ op: 'state', sessionId: 'root-watch' })
  const child5AfterEndNode = child5AfterEndState.body.state.tree.nodes.find(node => node.id === 'child-watch-5' && node.activationKey?.includes('run-child5-next-turn'))
  assert.equal(child5AfterEndNode.stopReason, 'completed')

  // A lost end during unload must not transfer run A's cancelled turn to run B on the same Session ID.
  const child7Session = {
    id: 'child-watch-7',
    header: { id: 'child-watch-7', parentSession: 'root-watch', origin: 'subagent', delegationDepth: 1, cwd: path.join(temp, 'project') },
    snapshotEvents: () => [],
  }
  const child7Agent = {
    id: 'child-watch-7', session: child7Session,
    options: { provider: 'p', model: 'm', subagentDepth: 1 },
    model: { current: () => ({ provider: 'p', model: 'm' }), select: () => {} },
    status: 'running', inbox: { nextTurn: [], nextStep: [] },
  }
  agents.set(child7Agent.id, child7Agent)
  await beginTurn(rootAgent, 51, 1)
  for (const listener of listeners.get('agent/created') ?? []) await listener({ agent: child7Agent, source: 'startup' })
  for (const listener of listeners.get('subagent/start') ?? []) listener({ runId: 'run-child7-A', provider: 'spawn', parentSessionId: 'root-watch', id: child7Agent.id, local: false })
  for (const listener of listeners.get('session/event') ?? []) listener(rootSession, { type: 'turn/end', data: { turn: 51, reason: { kind: 'aborted', reason: { kind: 'user' } } } })
  agents.delete(child7Agent.id)
  for (const listener of listeners.get('agent/disposed') ?? []) listener({ agent: child7Agent })
  await beginTurn(rootAgent, 52, 1)
  await cleanup?.()
  const child7Checkpoint = JSON.parse(fs.readFileSync(checkpointFile, 'utf8'))
  assert.ok(child7Checkpoint.creationReservations.some(item => item.sessionId === child7Agent.id && item.runId === 'run-child7-A'))

  const missingChild7DuringReload = []
  const originalInterruptBeforeChild7Reload = ctx.subagents.interrupt
  ctx.subagents.interrupt = (targetId, authority) => {
    if (targetId === child7Agent.id && !agents.has(targetId)) {
      missingChild7DuringReload.push(targetId)
      throw new Error('old run target absent during reload')
    }
    return originalInterruptBeforeChild7Reload(targetId, authority)
  }
  const { apply: applyRunGenerationReload } = await import('../index.js?watch-run-generation-reload')
  applyRunGenerationReload(ctx)
  assert.ok(missingChild7DuringReload.length > 0, 'reload retry of run A fails harmlessly while its Session is absent')
  agents.set(child7Agent.id, child7Agent)
  child7Agent.status = 'running'
  const child7InterruptsBeforeRunB = interrupted.filter(item => item.targetId === child7Agent.id).length
  for (const listener of listeners.get('subagent/start') ?? []) listener({ runId: 'run-child7-B', provider: 'spawn', parentSessionId: 'root-watch', id: child7Agent.id, local: true })
  const child7RunBState = await request({ op: 'state', sessionId: 'root-watch' })
  const child7RunBNode = child7RunBState.body.state.tree.nodes.find(node => node.id === child7Agent.id && node.activationKey?.includes('run-child7-B'))
  assert.ok(child7RunBNode.batchId, 'new run B joins its current-turn batch instead of inheriting run A cancellation')
  assert.equal(interrupted.filter(item => item.targetId === child7Agent.id).length, child7InterruptsBeforeRunB, 'run B is not interrupted by run A’s stale cancellation')
  for (const listener of listeners.get('subagent/end') ?? []) listener({
    runId: 'run-child7-B', provider: 'spawn', parentSessionId: 'root-watch', id: child7Agent.id, local: true,
    stopReason: 'completed', lastAssistantMessage: [{ type: 'text', text: 'run B survives old cancellation' }],
  })
  const child7BeforeLateAEnd = JSON.parse(fs.readFileSync(checkpointFile, 'utf8'))
  assert.ok(child7BeforeLateAEnd.cancellationTombstones.some(item => item.sessionId === child7Agent.id && item.runId === 'run-child7-A'), 'unclosed run A remains separately tracked after run B starts')
  for (const listener of listeners.get('subagent/end') ?? []) listener({
    runId: 'run-child7-A', provider: 'spawn', parentSessionId: 'root-watch', id: child7Agent.id, local: false,
    stopReason: 'aborted', lastAssistantMessage: [],
  })
  const child7AfterLateAEnd = JSON.parse(fs.readFileSync(checkpointFile, 'utf8'))
  assert.equal(child7AfterLateAEnd.cancellationTombstones.some(item => item.sessionId === child7Agent.id && item.runId === 'run-child7-A'), false, 'late run A end releases only run A tombstone')
  child7Agent.status = 'idle'
  ctx.subagents.interrupt = originalInterruptBeforeChild7Reload

  await cleanup?.()
  fs.rmSync(temp, { recursive: true, force: true })
  console.log('ADAPTIVE WATCHDOG TESTS PASSED')
}

main().catch(async error => {
  console.error(error)
  try { await cleanup?.() } catch {}
  try { fs.rmSync(temp, { recursive: true, force: true }) } catch {}
  process.exitCode = 1
})
