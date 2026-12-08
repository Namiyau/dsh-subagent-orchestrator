import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { EventEmitter } from 'node:events'

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'sao-test-'))
process.env.DSH_PROFILE_DIR = temp
process.env.DSH_SUBAGENT_ORCHESTRATOR_END_GRACE_MS = '200'
fs.mkdirSync(path.join(temp, 'plugin-data', 'subagent-orchestrator'), { recursive: true })

const rootSession = {
  id: 'root-1',
  header: { id: 'root-1', cwd: path.join(temp, 'project'), createdAt: Date.now() },
  snapshotEvents: () => [],
}
const rootAgent = {
  id: 'root-1',
  session: rootSession,
  options: { provider: 'provider-a', model: 'model-a', reasoningEffort: 'high' },
  model: { current: () => ({ provider: 'provider-a', model: 'model-a', reasoningEffort: 'high' }), select: value => { rootAgent.selected = value } },
  status: 'idle',
  followups: [],
  steers: [],
  followup(message) { this.followups.push(message) },
  steer(message) { this.steers.push(message) },
}
const childSession = {
  id: 'child-1',
  header: { id: 'child-1', parentSession: 'root-1', origin: 'subagent', delegationDepth: 1, cwd: path.join(temp, 'project') },
  snapshotEvents: () => [],
}
const childAgent = {
  id: 'child-1',
  session: childSession,
  options: { provider: 'provider-a', model: 'model-a', reasoningEffort: 'high', subagentDepth: 1 },
  model: { current: () => ({ provider: 'provider-a', model: 'model-a', reasoningEffort: 'high' }), select: () => {} },
  status: 'running',
}
const child2Session = {
  id: 'child-2',
  header: { id: 'child-2', parentSession: 'root-1', origin: 'subagent', delegationDepth: 1, cwd: path.join(temp, 'project') },
  snapshotEvents: () => [],
}
const child2Agent = {
  id: 'child-2',
  session: child2Session,
  options: { provider: 'provider-a', model: 'model-a', reasoningEffort: 'high', subagentDepth: 1 },
  model: { current: () => ({ provider: 'provider-a', model: 'model-a', reasoningEffort: 'high' }), select: () => {} },
  status: 'running',
}
const nestedSession = {
  id: 'child-3',
  header: { id: 'child-3', parentSession: 'child-1', origin: 'subagent', delegationDepth: 2, cwd: path.join(temp, 'project') },
  snapshotEvents: () => [],
}
const nestedAgent = {
  id: 'child-3',
  session: nestedSession,
  options: { provider: 'provider-a', model: 'model-a', reasoningEffort: 'high', subagentDepth: 2 },
  model: { current: () => ({ provider: 'provider-a', model: 'model-a', reasoningEffort: 'high' }), select: () => {} },
  status: 'running',
}
const nested2Session = {
  id: 'child-7',
  header: { id: 'child-7', parentSession: 'child-3', origin: 'subagent', delegationDepth: 3, cwd: path.join(temp, 'project') },
  snapshotEvents: () => [],
}
const nested2Agent = {
  id: 'child-7',
  session: nested2Session,
  options: { provider: 'provider-a', model: 'model-a', reasoningEffort: 'high', subagentDepth: 3 },
  model: { current: () => ({ provider: 'provider-a', model: 'model-a', reasoningEffort: 'high' }), select: () => {} },
  status: 'running',
}
const root2Session = {
  id: 'root-2',
  header: { id: 'root-2', cwd: path.join(temp, 'other-project'), createdAt: Date.now() },
  snapshotEvents: () => [],
}
const root2Agent = {
  id: 'root-2',
  session: root2Session,
  options: { provider: 'provider-a', model: 'model-a' },
  model: { current: () => ({ provider: 'provider-a', model: 'model-a' }), select: () => {} },
  status: 'idle',
  followups: [],
  steers: [],
  followup(message) { this.followups.push(message) },
  steer(message) { this.steers.push(message) },
}

const offlineRootSession = {
  id: 'root-offline',
  header: { id: 'root-offline', cwd: path.join(temp, 'offline-project'), createdAt: Date.now() },
  snapshotEvents: () => [],
}
const offlineRootAgent = {
  id: 'root-offline',
  session: offlineRootSession,
  options: { provider: 'provider-a', model: 'model-a' },
  model: { current: () => ({ provider: 'provider-a', model: 'model-a' }), select: () => {} },
  status: 'idle',
  followups: [],
  steers: [],
  followup(message) { this.followups.push(message) },
  steer(message) { this.steers.push(message) },
}
const offlineChildSession = {
  id: 'child-4',
  header: { id: 'child-4', parentSession: 'root-offline', origin: 'subagent', delegationDepth: 1, cwd: path.join(temp, 'offline-project') },
  snapshotEvents: () => [],
}
const offlineChildAgent = {
  id: 'child-4',
  session: offlineChildSession,
  options: { provider: 'provider-a', model: 'model-a', subagentDepth: 1 },
  model: { current: () => ({ provider: 'provider-a', model: 'model-a' }), select: () => {} },
  status: 'running',
}
const root2ChildSession = {
  id: 'child-5',
  header: { id: 'child-5', parentSession: 'root-2', origin: 'subagent', delegationDepth: 1, cwd: path.join(temp, 'other-project') },
  snapshotEvents: () => [],
}
const root2ChildAgent = {
  id: 'child-5',
  session: root2ChildSession,
  options: { provider: 'provider-a', model: 'model-a', subagentDepth: 1 },
  model: { current: () => ({ provider: 'provider-a', model: 'model-a' }), select: () => {} },
  status: 'running',
}
const root3Session = {
  id: 'root-3',
  header: { id: 'root-3', cwd: path.join(temp, 'project'), createdAt: Date.now() },
  snapshotEvents: () => [],
}
const root3Agent = {
  id: 'root-3', session: root3Session,
  options: { provider: 'provider-a', model: 'model-a' },
  model: { current: () => ({ provider: 'provider-a', model: 'model-a' }), select: () => {} },
  status: 'idle', followups: [], steers: [],
  followup(message) { this.followups.push(message) },
  steer(message) { this.steers.push(message) },
}
const child6Session = {
  id: 'child-6',
  header: { id: 'child-6', parentSession: 'root-3', origin: 'subagent', delegationDepth: 1, cwd: path.join(temp, 'project') },
  snapshotEvents: () => [],
}
const child6Agent = {
  id: 'child-6', session: child6Session,
  options: { provider: 'provider-a', model: 'model-a', subagentDepth: 1 },
  model: { current: () => ({ provider: 'provider-a', model: 'model-a' }), select: () => {} },
  status: 'running',
}

let nativeMaxDepth = 2
let nativeMaxActive = 4
let nativeRoutes
let modelInfoGate
const agents = new Map([
  ['root-1', rootAgent],
  ['child-1', childAgent],
  ['child-2', child2Agent],
  ['child-3', nestedAgent],
  ['root-2', root2Agent],
  ['root-3', root3Agent],
  ['child-6', child6Agent],
  ['root-offline', offlineRootAgent],
  ['child-4', offlineChildAgent],
  ['child-5', root2ChildAgent],
])
const listeners = new Map()
const disposers = []
const interrupted = []
let guard
let section
let route
let planTool
let cleanup

const ctx = {
  logger: { warn() {}, info() {} },
  agents: {
    get: id => agents.get(id),
    list: () => [...agents.values()],
  },
  subagents: {
    resolveMaxDepth: () => nativeMaxDepth,
    get maxActiveSubagents() { return nativeMaxActive },
    namesOf: agent => ({ self: agent.id === 'child-1' ? 'agent-1' : agent.id === 'child-2' ? 'agent-2' : agent.id === 'child-3' ? 'agent-3' : agent.id === 'child-4' ? 'agent-4' : agent.id === 'child-5' ? 'agent-5' : agent.id === 'child-6' ? 'agent-6' : agent.id === 'child-7' ? 'agent-7' : 'lead' }),
    interrupt: (targetId, authority) => { interrupted.push({ targetId, authority }) },
  },
  llm: {
    listProviders: () => [{ id: 'provider-a', name: 'Provider A' }, { id: 'provider-b', name: 'Provider B' }],
    listModels: async provider => provider === 'provider-a'
      ? [{ id: 'model-a', name: 'Model A' }, { id: 'model-b', name: 'Model B' }]
      : [{ id: 'model-c', name: 'Model C' }],
    resolveModelInfo: async (provider, model) => {
      if (provider === 'provider-b') throw new Error('route unavailable')
      if (modelInfoGate) await modelInfoGate()
      return {
        provider,
        id: model,
        name: model,
        reasoning: { efforts: [{ id: 'high', name: 'High' }, { id: 'max', name: 'Max' }], defaultEffort: 'high' },
      }
    },
  },
  tools: {
    guard: fn => { guard = fn; return () => { guard = undefined } },
    register: (definition, options) => {
      planTool = { definition, options }
      return () => { planTool = undefined }
    },
  },
  systemPrompt: {
    getSectionOrder: () => 50,
    section: value => { section = value; return () => { section = undefined } },
  },
  webServer: {
    register: value => { route = value; return () => { route = undefined } },
  },
  workingDirectory: {
    get: session => session?.header?.cwd ?? path.join(temp, 'project'),
  },
  get: name => {
    if (name === 'sessions') return { get: id => agents.get(id)?.session }
    if (name === 'subagentModelSelection') return { allowedRoutes: () => nativeRoutes }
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
      headers: {},
      writeHead(status, headers) { this.status = status; this.headers = headers },
      end(body) { resolve({ status: this.status, body: JSON.parse(body) }) },
    }
    route.handler(req, res, { principal: { kind: 'owner' } })
    req.emit('data', Buffer.from(JSON.stringify(payload)))
    req.emit('end')
    setTimeout(() => reject(new Error('API timeout')), 3000)
  })
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

function deferred() {
  let resolve
  const promise = new Promise(resolvePromise => { resolve = resolvePromise })
  return { promise, resolve }
}

async function waitUntil(predicate, timeoutMs = 3000) {
  const deadline = Date.now() + timeoutMs
  while (!predicate()) {
    if (Date.now() >= deadline) throw new Error('timed out waiting for host regression condition')
    await sleep(10)
  }
}

function startChild(runId, id, local = true, parentSessionId = 'root-1') {
  for (const listener of listeners.get('subagent/start') ?? []) {
    listener({ runId, provider: 'spawn', parentSessionId, id, local })
  }
}

function endChild(runId, id, stopReason, text, local = true, parentSessionId = 'root-1') {
  for (const listener of listeners.get('subagent/end') ?? []) {
    listener({
      runId,
      provider: 'spawn',
      parentSessionId,
      id,
      local,
      stopReason,
      lastAssistantMessage: [{ type: 'text', text }],
    })
  }
}

function emitSessionEvent(session, event) {
  for (const listener of listeners.get('session/event') ?? []) listener(session, event)
}

async function sealCurrentTurn(root = rootAgent) {
  const state = await request({ op: 'state', sessionId: root.id })
  const turn = state.body.state.currentTurn ?? 0
  for (const listener of listeners.get('agent/turn-stopping') ?? []) {
    await listener({ agent: root, turn, signal: new AbortController().signal })
  }
}

async function preStep(root, messages, turn, step) {
  const payload = {
    agent: root,
    messages: Array.isArray(messages) ? messages : messages == null ? [] : [messages],
    turn,
    step,
    signal: new AbortController().signal,
    modelSelection: {},
  }
  const chain = listeners.get('agent/pre-step') ?? []
  let index = 0
  async function dispatch() {
    const listener = chain[index++]
    if (!listener) return { kind: 'enter', messages: [...payload.messages] }
    return listener(payload, dispatch)
  }
  return dispatch()
}

async function agentCreated(agent) {
  for (const listener of listeners.get('agent/created') ?? []) {
    await listener({ agent, source: 'startup', signal: new AbortController().signal })
  }
}

async function main() {
  const { apply } = await import('../index.js')
  apply(ctx)
  assert.ok(guard, 'guard registered')
  assert.ok(section, 'prompt section registered')
  assert.ok(route, 'API route registered')

  let stateResponse = await request({ op: 'state', sessionId: 'root-1' })
  assert.equal(stateResponse.status, 200)
  assert.equal(stateResponse.body.ok, true)
  assert.equal(stateResponse.body.state.rootSessionId, 'root-1')
  assert.equal(stateResponse.body.state.effective.enabled, false)

  // Default / disabled policy must not block delegation.
  assert.equal(guard({ name: 'subagent', agent: rootAgent, arguments: {} }), undefined)

  // Session policy: disabled strategy denies the tool.
  let setResponse = await request({
    op: 'set',
    sessionId: 'root-1',
    scope: 'session',
    config: { enabled: true, strategy: 1, limits: {}, models: null },
  })
  assert.equal(setResponse.status, 200)
  const denied = guard({ name: 'subagent', agent: rootAgent, arguments: {} })
  assert.match(denied, /delegation is disabled/)

  // Depth limit denies before dispatch.
  setResponse = await request({
    op: 'set',
    sessionId: 'root-1',
    scope: 'session',
    config: { enabled: true, strategy: 2, limits: { maxDepth: 0 }, models: null },
  })
  assert.equal(setResponse.status, 200)
  assert.match(guard({ name: 'subagent', agent: rootAgent, arguments: {} }), /maximum 0/)

  // Model pool denies an explicit unauthorized route.
  setResponse = await request({
    op: 'set',
    sessionId: 'root-1',
    scope: 'session',
    config: {
      enabled: true,
      strategy: 2,
      limits: { maxDepth: 2, maxActive: 10, maxLaunches: 3 },
      models: [{ provider: 'provider-a', model: 'model-a', efforts: ['', 'high'] }],
    },
  })
  assert.equal(setResponse.status, 200)
  assert.match(guard({
    name: 'subagent',
    agent: rootAgent,
    arguments: { provider: 'provider-b', model: 'model-c', reasoning_effort: 'high' },
  }), /not in the effective authorized pool/)
  assert.equal(guard({
    name: 'subagent',
    agent: rootAgent,
    arguments: { provider: 'provider-a', model: 'model-a' },
  }), undefined, 'default effort is authorized')
  assert.equal(guard({
    name: 'subagent',
    agent: rootAgent,
    arguments: { provider: 'provider-a', model: 'model-a', reasoning_effort: 'high' },
  }), undefined, 'high effort is authorized')
  assert.match(guard({
    name: 'subagent',
    agent: rootAgent,
    arguments: { provider: 'provider-a', model: 'model-a', reasoning_effort: 'low' },
  }), /not authorized/)

  // An unavailable route may fall back only to an authorized combination.
  await request({
    op: 'set',
    sessionId: 'root-1',
    scope: 'session',
    config: {
      enabled: true,
      strategy: 2,
      limits: { maxDepth: 2, maxActive: 10, maxLaunches: 3 },
      models: [{ provider: 'provider-a', model: 'model-a', efforts: ['high'] }],
    },
  })
  const originalOptions = childAgent.options
  const originalCurrent = childAgent.model.current
  childAgent.options = { provider: 'provider-b', model: 'model-x', reasoningEffort: 'high', subagentDepth: 1 }
  childAgent.model.current = () => ({ provider: 'provider-b', model: 'model-x', reasoningEffort: 'high' })
  childAgent.model.select = value => { childAgent.selected = value }
  for (const listener of listeners.get('agent/created') ?? []) {
    await listener({ agent: childAgent, source: 'startup', signal: new AbortController().signal })
  }
  assert.deepEqual(childAgent.selected, { provider: 'provider-a', model: 'model-a', reasoningEffort: 'high' })
  childAgent.options = originalOptions
  childAgent.model.current = originalCurrent

  // Active and cumulative limits are shared by the root tree.
  await request({
    op: 'set',
    sessionId: 'root-1',
    scope: 'session',
    config: { enabled: true, strategy: 2, limits: { maxDepth: 2, maxActive: 1, maxLaunches: 3 }, models: null },
  })
  assert.match(guard({ name: 'subagent', agent: rootAgent, arguments: {} }), /already active/)
  await request({
    op: 'set',
    sessionId: 'root-1',
    scope: 'session',
    config: { enabled: true, strategy: 2, limits: { maxDepth: 2, maxActive: 10, maxLaunches: 1 }, models: null },
  })
  assert.match(guard({ name: 'subagent', agent: rootAgent, arguments: {} }), /cumulative maximum/)

  // A child creation under strategy 1 must be rejected.
  await request({
    op: 'set',
    sessionId: 'root-1',
    scope: 'session',
    config: { enabled: true, strategy: 1, limits: {}, models: null },
  })
  const created = listeners.get('agent/created') ?? []
  await assert.rejects(async () => {
    for (const listener of created) await listener({ agent: childAgent, source: 'startup', signal: new AbortController().signal })
  }, /delegation is disabled/)

  // Pre-step is one waterfall: filter settlement notices from the downstream decision, not a stale payload snapshot.
  await request({
    op: 'set',
    sessionId: 'root-1',
    scope: 'session',
    config: { enabled: true, strategy: 2, limits: { maxDepth: 2, maxActive: 2, maxLaunches: 3 }, models: null },
  })
  await preStep(rootAgent, [], 1, 1)
  await planTool.definition.execute({ name: 'pre-step-waterfall', wake_on: 'all', children: ['agent-1', 'agent-2'] }, { agent: rootAgent })
  startChild('run-pre-step-1', 'child-1')
  startChild('run-pre-step-2', 'child-2')
  const settlement = {
    id: 'message-1',
    role: 'user',
    content: [{ type: 'text', text: 'OK from child' }],
    source: { kind: 'subagent-settled', form: 'notice', summary: 'child finished', stopReason: 'completed', senderSessionId: 'child-1' },
  }
  const secondSettlement = {
    ...settlement,
    id: 'message-2',
    source: { ...settlement.source, senderSessionId: 'child-2' },
  }
  const downstreamMessage = { id: 'downstream-message', role: 'user', content: [{ type: 'text', text: 'downstream addition' }] }
  const payloadOnlyMessage = { id: 'stale-payload-message', role: 'user', content: [{ type: 'text', text: 'must not be resurrected' }] }
  let downstreamMessages = [settlement, downstreamMessage]
  const removeDownstream = ctx.on('agent/pre-step', async (_payload, next) => {
    const decision = await next()
    return { ...decision, messages: downstreamMessages, startsRequestSeries: true }
  })
  const preservedDecision = await preStep(rootAgent, [settlement], 1, 1)
  assert.equal(preservedDecision.kind, 'enter')
  assert.deepEqual(preservedDecision.messages, [downstreamMessage], 'filtering the settlement preserves valid downstream messages')
  assert.equal(preservedDecision.startsRequestSeries, true, 'downstream decision fields survive settlement filtering')

  downstreamMessages = [secondSettlement]
  const rejectedDecision = await preStep(rootAgent, [secondSettlement, payloadOnlyMessage], 1, 1)
  assert.equal(rejectedDecision.kind, 'reject', 'a downstream decision containing only the settlement stays rejected')
  assert.notEqual(rejectedDecision.messages?.[0]?.id, payloadOnlyMessage.id, 'filtered payload snapshot messages are not restored')
  removeDownstream()

  endChild('run-pre-step-1', 'child-1', 'completed', 'OK from child')
  endChild('run-pre-step-2', 'child-2', 'completed', 'OK from child 2')
  await sealCurrentTurn(rootAgent)
  await sleep(180)
  assert.equal(rootAgent.followups.length, 1, 'one aggregate follow-up wake')
  assert.match(rootAgent.followups[0].content[0].text, /\[batch\]/)
  assert.match(rootAgent.followups[0].content[0].text, /OK from child/)

  // Project > native, session > project.
  await request({
    op: 'set',
    sessionId: 'root-1',
    scope: 'project',
    config: { enabled: true, strategy: 1, limits: {}, models: null },
  })
  await request({ op: 'reset', sessionId: 'root-1', scope: 'session' })
  stateResponse = await request({ op: 'state', sessionId: 'root-1' })
  assert.equal(stateResponse.body.state.source, 'project')
  assert.equal(stateResponse.body.state.effective.strategy, 1)
  await request({
    op: 'set',
    sessionId: 'root-1',
    scope: 'session',
    config: { enabled: true, strategy: 2, limits: {}, models: null },
  })
  stateResponse = await request({ op: 'state', sessionId: 'root-1' })
  assert.equal(stateResponse.body.state.source, 'session')
  assert.equal(stateResponse.body.state.effective.strategy, 2)

  // Catalog returns exact efforts.
  const catalogResponse = await request({ op: 'catalog', sessionId: 'root-1' })
  assert.equal(catalogResponse.status, 200)
  assert.ok(catalogResponse.body.catalog.groups.length >= 1)
  assert.ok(catalogResponse.body.catalog.groups[0].models[0].efforts.length >= 1)

  // Export/import round-trip.
  const exported = await request({ op: 'export', sessionId: 'root-1' })
  assert.equal(exported.body.document.format, 'subagent-orchestrator')
  const imported = await request({ op: 'import', sessionId: 'root-1', document: exported.body.document })
  assert.equal(imported.status, 200)

  // Plan tool is available only while batching is active and only to the root.
  assert.ok(planTool, 'batch plan tool registered')
  assert.equal(planTool.options.when({ agent: rootAgent }), true)
  assert.equal(planTool.options.when({ agent: childAgent }), false)

  await request({
    op: 'set',
    sessionId: 'root-1',
    scope: 'session',
    config: { enabled: true, strategy: 2, limits: { maxDepth: 3, maxActive: 10, maxLaunches: 20 }, models: null },
  })

  // Expected members are a launch barrier: an early terminal child cannot close the batch.
  const planDelayed = await planTool.definition.execute({ name: 'delayed', wake_on: 'all', children: ['agent-1', 'agent-2'] }, { agent: rootAgent })
  startChild('run-delayed-1', 'child-1')
  const beforeDelayedResult = rootAgent.followups.length
  endChild('run-delayed-1', 'child-1', 'completed', 'delayed A')
  await sleep(100)
  assert.equal(rootAgent.followups.length, beforeDelayedResult, 'batch waits while an expected member has not started')
  startChild('run-delayed-2', 'child-2')
  endChild('run-delayed-2', 'child-2', 'completed', 'delayed B')
  await sleep(140)
  assert.equal(rootAgent.followups.length, beforeDelayedResult + 1, 'late expected start joins the same batch after sealing')
  assert.match(rootAgent.followups.at(-1).content[0].text, /delayed A/)
  assert.match(rootAgent.followups.at(-1).content[0].text, /delayed B/)
  const delayedState = await request({ op: 'state', sessionId: 'root-1' })
  const delayedBatch = delayedState.body.state.batches.find(batch => batch.id === planDelayed.batch_id)
  assert.equal(delayedBatch.membersSealed, true)
  assert.equal(delayedBatch.terminalCount, 2)

  // Required wake never treats an unstarted required child as satisfied.
  const planRequired = await planTool.definition.execute({ name: 'required', wake_on: 'required', required: ['agent-2'], children: ['agent-1', 'agent-2'] }, { agent: rootAgent })
  startChild('run-required-1', 'child-1')
  const beforeRequired = rootAgent.followups.length
  endChild('run-required-1', 'child-1', 'completed', 'required A')
  await sleep(100)
  assert.equal(rootAgent.followups.length, beforeRequired, 'required member not yet started blocks wake')
  await sealCurrentTurn(rootAgent)
  await sleep(120)
  assert.equal(rootAgent.followups.length, beforeRequired + 1, 'dispatch close reports the missing required member')
  assert.match(rootAgent.followups.at(-1).content[0].text, /did not start before dispatch closed/)
  const requiredState = await request({ op: 'state', sessionId: 'root-1' })
  const requiredBatch = requiredState.body.state.batches.find(batch => batch.id === planRequired.batch_id)
  assert.equal(requiredBatch.closed, true)
  assert.equal(requiredBatch.children.some(child => child.stopReason === 'not-started'), true)

  // Dependency-aware batches: B depends on A; B's result waits for A delivery.
  const planA = await planTool.definition.execute({
    name: 'A', wake_on: 'all', children: ['agent-1'],
  }, { agent: rootAgent })
  const planB = await planTool.definition.execute({
    name: 'B', batch_id: 'batch-B', depends_on: [planA.batch_id], wake_on: 'all', children: ['agent-2'],
  }, { agent: rootAgent })
  startChild('run-a', 'child-1')
  startChild('run-b', 'child-2')
  const followupsBeforeDeps = rootAgent.followups.length
  endChild('run-b', 'child-2', 'completed', 'B result')
  await sleep(120)
  assert.equal(rootAgent.followups.length, followupsBeforeDeps, 'dependent batch must not wake before dependency delivery')
  endChild('run-a', 'child-1', 'completed', 'A result')
  await sleep(180)
  assert.equal(rootAgent.followups.length, followupsBeforeDeps + 2, 'dependency release should deliver A, then B only after A is confirmed delivered')
  assert.match(rootAgent.followups.at(-2).content[0].text, /A result/)
  assert.match(rootAgent.followups.at(-1).content[0].text, /B result/)

  // A critical dependent failure can wake immediately, without falsely satisfying its prerequisite.
  const planPrerequisite = await planTool.definition.execute({ name: 'critical-prerequisite', children: ['agent-1'] }, { agent: rootAgent })
  const planCriticalDependent = await planTool.definition.execute({ name: 'critical-dependent', depends_on: [planPrerequisite.batch_id], children: ['agent-2'] }, { agent: rootAgent })
  startChild('run-critical-prereq', 'child-1')
  startChild('run-critical-dependent', 'child-2')
  const beforeCriticalDependent = rootAgent.followups.length
  endChild('run-critical-dependent', 'child-2', 'error', 'dependent critical error')
  await sleep(140)
  assert.equal(rootAgent.followups.length, beforeCriticalDependent + 1, 'critical result bypasses its dependency barrier')
  assert.match(rootAgent.followups.at(-1).content[0].text, /dependent critical error/)
  const criticalState = await request({ op: 'state', sessionId: 'root-1' })
  assert.equal(criticalState.body.state.batches.find(batch => batch.id === planCriticalDependent.batch_id).dependsOn.includes(planPrerequisite.batch_id), true)
  endChild('run-critical-prereq', 'child-1', 'completed', 'prerequisite result')
  await sleep(140)
  assert.equal(rootAgent.followups.length, beforeCriticalDependent + 2, 'prerequisite still delivers independently after it completes')
  assert.match(rootAgent.followups.at(-1).content[0].text, /prerequisite result/)

  // Dependency graph validation is transactional and rejects cycles and unknown ids.
  const cycleA = await planTool.definition.execute({ name: 'cycle-A', children: [] }, { agent: rootAgent })
  const cycleB = await planTool.definition.execute({ name: 'cycle-B', depends_on: [cycleA.batch_id], children: [] }, { agent: rootAgent })
  await assert.rejects(
    () => planTool.definition.execute({ batch_id: cycleA.batch_id, depends_on: [cycleB.batch_id] }, { agent: rootAgent }),
    /cycle detected/,
  )
  const cycleState = await request({ op: 'state', sessionId: 'root-1' })
  assert.deepEqual(cycleState.body.state.batches.find(batch => batch.id === cycleA.batch_id).dependsOn, [], 'rejected cycle must not mutate the existing plan')
  const beforeUnknown = cycleState.body.state.batches.length
  await assert.rejects(
    () => planTool.definition.execute({ name: 'unknown-dependency', depends_on: ['missing-batch'], children: [] }, { agent: rootAgent }),
    /unknown dependency batch/,
  )
  const afterUnknown = await request({ op: 'state', sessionId: 'root-1' })
  assert.equal(afterUnknown.body.state.batches.length, beforeUnknown, 'unknown dependency must not leave a half-created batch')

  // Early delivery: first_result delivers A, later result B must still be delivered,
  // and the batch closes only after both terminal results are delivered.
  const planC = await planTool.definition.execute({
    name: 'C', wake_on: 'first_result', children: ['agent-1', 'agent-2'],
  }, { agent: rootAgent })
  startChild('run-c1', 'child-1')
  startChild('run-c2', 'child-2')
  const followupsBeforeEarly = rootAgent.followups.length
  endChild('run-c1', 'child-1', 'completed', 'C first')
  await sleep(140)
  assert.equal(rootAgent.followups.length, followupsBeforeEarly + 1, 'first result wakes early')
  assert.match(rootAgent.followups.at(-1).content[0].text, /C first/)
  const earlyState = await request({ op: 'state', sessionId: 'root-1' })
  const earlyBatch = earlyState.body.state.batches.find(batch => batch.id === planC.batch_id)
  assert.equal(earlyBatch.status, 'partial')
  assert.equal(earlyBatch.deliveredCount, 1)
  assert.equal(earlyBatch.terminalCount, 1)
  assert.equal(earlyBatch.closed, false)
  endChild('run-c2', 'child-2', 'completed', 'C later')
  await sleep(160)
  assert.equal(rootAgent.followups.length, followupsBeforeEarly + 2, 'later result must be delivered after early delivery')
  assert.match(rootAgent.followups.at(-1).content[0].text, /C later/)
  stateResponse = await request({ op: 'state', sessionId: 'root-1' })
  const closedC = stateResponse.body.state.batches.find(batch => batch.id === planC.batch_id)
  assert.ok(closedC, 'C batch present')
  assert.equal(closedC.status, 'delivered')
  assert.equal(closedC.deliveredCount, 2)
  assert.equal(closedC.terminalCount, 2)

  // Abnormal early wake: error in one child wakes early; the later child still delivers.
  await planTool.definition.execute({ name: 'D', wake_on: 'all', children: ['agent-1', 'agent-2'] }, { agent: rootAgent })
  startChild('run-d1', 'child-1')
  startChild('run-d2', 'child-2')
  const followupsBeforeError = rootAgent.followups.length
  endChild('run-d1', 'child-1', 'error', 'D failed')
  await sleep(140)
  assert.equal(rootAgent.followups.length, followupsBeforeError + 1, 'critical error wakes early')
  endChild('run-d2', 'child-2', 'completed', 'D later')
  await sleep(160)
  assert.equal(rootAgent.followups.length, followupsBeforeError + 2, 'later result after critical wake')
  assert.match(rootAgent.followups.at(-1).content[0].text, /D later/)

  // first_error must fall back to a full successful delivery when every expected child completed.
  await preStep(rootAgent, [], 2, 1)
  const planFirstErrorSuccess = await planTool.definition.execute({
    name: 'first-error-all-success', wake_on: 'first_error', children: ['agent-1', 'agent-2'],
  }, { agent: rootAgent })
  startChild('run-first-error-success-1', 'child-1')
  startChild('run-first-error-success-2', 'child-2')
  const followupsBeforeFirstErrorSuccess = rootAgent.followups.length
  endChild('run-first-error-success-1', 'child-1', 'completed', 'first_error success A')
  await sleep(120)
  assert.equal(rootAgent.followups.length, followupsBeforeFirstErrorSuccess, 'first_error does not wake on only a successful partial result')
  endChild('run-first-error-success-2', 'child-2', 'completed', 'first_error success B')
  await sleep(220)
  assert.equal(rootAgent.followups.length, followupsBeforeFirstErrorSuccess + 1, 'all successful expected results are delivered together')
  assert.match(rootAgent.followups.at(-1).content[0].text, /first_error success A/)
  assert.match(rootAgent.followups.at(-1).content[0].text, /first_error success B/)
  const firstErrorSuccessState = await request({ op: 'state', sessionId: 'root-1' })
  const firstErrorSuccessBatch = firstErrorSuccessState.body.state.batches.find(batch => batch.id === planFirstErrorSuccess.batch_id)
  assert.equal(firstErrorSuccessBatch.membersSealed, true)
  assert.equal(firstErrorSuccessBatch.terminalCount, 2)
  assert.equal(firstErrorSuccessBatch.deliveredCount, 2)
  assert.equal(firstErrorSuccessBatch.closed, true)

  // A disposed event may precede its real subagent/end; grace suppresses fallback and critical wake.
  await preStep(rootAgent, [], 3, 1)
  const planDisposedGrace = await planTool.definition.execute({ name: 'disposed-end-grace', children: ['agent-1'] }, { agent: rootAgent })
  startChild('run-disposed-grace', 'child-1')
  const followupsBeforeDisposedGrace = rootAgent.followups.length
  agents.delete('child-1')
  for (const listener of listeners.get('agent/disposed') ?? []) listener({ agent: childAgent })
  await sleep(150)
  assert.equal(rootAgent.followups.length, followupsBeforeDisposedGrace, 'no missing-end result or critical wake before grace expires')
  endChild('run-disposed-grace', 'child-1', 'completed', 'real result after disposal')
  await sleep(260)
  assert.equal(rootAgent.followups.length, followupsBeforeDisposedGrace + 1, 'the delayed real end produces exactly one root wake')
  assert.match(rootAgent.followups.at(-1).content[0].text, /real result after disposal/)
  assert.doesNotMatch(rootAgent.followups.at(-1).content[0].text, /without a subagent\/end result/)
  const disposedGraceState = await request({ op: 'state', sessionId: 'root-1' })
  const disposedGraceBatch = disposedGraceState.body.state.batches.find(batch => batch.id === planDisposedGrace.batch_id)
  assert.equal(disposedGraceBatch.terminalCount, 1)
  assert.equal(disposedGraceBatch.deliveredCount, 1)
  assert.equal(disposedGraceBatch.closed, true)
  agents.set('child-1', childAgent)

  // Workflow classification can arrive after subagent/start but before its terminal event.
  await preStep(rootAgent, [], 4, 1)
  const workflowRunId = 'run-workflow-late-marker'
  const followupsBeforeWorkflowChild = rootAgent.followups.length
  startChild(workflowRunId, 'child-1')
  const workflowPreMarkerState = await request({ op: 'state', sessionId: 'root-1' })
  const workflowOrdinaryBatch = workflowPreMarkerState.body.state.batches.find(batch => batch.children.some(child => child.activationKey?.includes(workflowRunId)))
  assert.ok(workflowOrdinaryBatch, 'workflow child initially belongs to the ordinary batch before the Workflow marker arrives')
  const workflowBatchId = workflowOrdinaryBatch.id
  for (const listener of listeners.get('workflow/agent-start') ?? []) {
    listener({ id: 'workflow-run', meta: { name: 'test', description: 'test' } }, { seq: 1, label: 'workflow child', childId: 'child-1' })
  }
  endChild(workflowRunId, 'child-1', 'completed', 'workflow-owned result')
  await sleep(220)
  assert.equal(rootAgent.followups.length, followupsBeforeWorkflowChild, 'workflow-owned children do not trigger a duplicate ordinary root wake')
  const workflowState = await request({ op: 'state', sessionId: 'root-1' })
  const workflowNode = workflowState.body.state.tree.nodes.find(node => node.id === 'child-1' && node.activationKey?.includes(workflowRunId))
  assert.ok(workflowNode, 'workflow child remains present in the tree')
  assert.equal(workflowNode.stopReason, 'completed', 'workflow child retains its terminal result')
  assert.equal(workflowNode.batchId, undefined, 'workflow child is excluded from ordinary root batches')
  assert.equal(workflowState.body.state.batches.some(batch => batch.children.some(child => child.activationKey?.includes(workflowRunId))), false)
  const workflowDetachedBatch = workflowState.body.state.batches.find(batch => batch.id === workflowBatchId)
  assert.equal(workflowDetachedBatch.closed, true, 'an empty batch created only for a Workflow child is closed immediately')
  assert.equal(workflowDetachedBatch.status, 'delivered')

  // Concurrent agent/created hooks reserve a single cumulative launch slot atomically.
  emitSessionEvent(rootSession, { type: 'turn/end', data: { turn: 4, reason: { kind: 'completed' } } })
  for (const listener of listeners.get('agent/inbox/claimed') ?? []) {
    listener({ agent: rootAgent, message: { source: { kind: 'user' } } })
  }
  await request({
    op: 'set',
    sessionId: 'root-1',
    scope: 'session',
    config: {
      enabled: true,
      strategy: 2,
      limits: { maxDepth: 2, maxActive: 4, maxLaunches: 1 },
      models: [{ provider: 'provider-a', model: 'model-a', efforts: ['max'] }],
    },
  })
  await preStep(rootAgent, [], 5, 1)
  let releaseModelInfo
  let arrivalResolve
  const firstModelInfoArrival = new Promise(resolve => { arrivalResolve = resolve })
  const modelInfoRelease = new Promise(resolve => { releaseModelInfo = resolve })
  modelInfoGate = async () => { arrivalResolve(); await modelInfoRelease }
  let launchResults
  try {
    const attempts = Promise.allSettled([agentCreated(childAgent), agentCreated(child2Agent)])
    await Promise.race([firstModelInfoArrival, sleep(3000).then(() => { throw new Error('concurrent launch did not reach the model-info gate') })])
    await sleep(30)
    releaseModelInfo()
    launchResults = await attempts
  } finally {
    releaseModelInfo?.()
    modelInfoGate = undefined
  }
  assert.equal(launchResults.filter(result => result.status === 'fulfilled').length, 1, 'only one concurrent launch is accepted')
  assert.equal(launchResults.filter(result => result.status === 'rejected').length, 1, 'the other concurrent launch is rejected')
  const acceptedIndex = launchResults.findIndex(result => result.status === 'fulfilled')
  const acceptedId = [childAgent.id, child2Agent.id][acceptedIndex]
  startChild(`run-launch-race-${acceptedId}`, acceptedId)
  endChild(`run-launch-race-${acceptedId}`, acceptedId, 'completed', 'concurrent launch accepted')
  await sleep(180)
  emitSessionEvent(rootSession, { type: 'turn/end', data: { turn: 5, reason: { kind: 'completed' } } })
  await sleep(100)

  // Multi-session isolation: root-2 has its own policy and wake target.
  await request({
    op: 'set',
    sessionId: 'root-2',
    scope: 'session',
    config: { enabled: true, strategy: 1, limits: { maxDepth: 0 }, models: null },
  })
  assert.match(guard({ name: 'subagent', agent: root2Agent, arguments: {} }), /delegation is disabled/)
  assert.equal(guard({ name: 'subagent', agent: rootAgent, arguments: {} }), undefined, 'root-1 unaffected by root-2 policy')
  const state2 = await request({ op: 'state', sessionId: 'root-2' })
  assert.equal(state2.body.state.rootSessionId, 'root-2')
  assert.equal(state2.body.state.effective.strategy, 1)

  // Parallel sessions: a batch under root-2 must wake root-2 only.
  await request({
    op: 'set',
    sessionId: 'root-2',
    scope: 'session',
    config: { enabled: true, strategy: 2, limits: { maxDepth: 2, maxActive: 4, maxLaunches: 10 }, models: null },
  })
  const root1FollowupsBeforeParallel = rootAgent.followups.length
  const root2FollowupsBeforeParallel = root2Agent.followups.length
  const root2Plan = await planTool.definition.execute({ name: 'parallel-root-2', wake_on: 'all', children: ['agent-5'] }, { agent: root2Agent })
  startChild('run-root-2', 'child-5', true, 'root-2')
  endChild('run-root-2', 'child-5', 'completed', 'root-2 result', true, 'root-2')
  await sleep(180)
  assert.equal(root2Agent.followups.length, root2FollowupsBeforeParallel + 1, 'root-2 batch wakes root-2')
  assert.equal(rootAgent.followups.length, root1FollowupsBeforeParallel, 'root-2 batch must not wake root-1')
  const ownedResult = await request({ op: 'result', sessionId: 'root-2', childId: 'child-5' })
  assert.equal(ownedResult.status, 200)
  assert.match(ownedResult.body.result.text, /root-2 result/)
  const crossRootResult = await request({ op: 'result', sessionId: 'root-1', childId: 'child-5' })
  assert.equal(crossRootResult.status, 400)
  assert.match(crossRootResult.body.error, /subagent result not found/)
  await assert.rejects(
    () => planTool.definition.execute({ name: 'cross-root-dependency', depends_on: [root2Plan.batch_id], children: [] }, { agent: rootAgent }),
    /unknown dependency batch/,
    'a dependency id from another root is rejected rather than treated as satisfied',
  )

  // Session changes flush only the affected root; project changes flush only roots in that project.
  const root1BeforeSessionFlush = rootAgent.followups.length
  const root2BeforeSessionFlush = root2Agent.followups.length
  await planTool.definition.execute({ name: 'session-flush-root-1', children: ['agent-1'] }, { agent: rootAgent })
  await planTool.definition.execute({ name: 'session-flush-root-2', children: ['agent-5'] }, { agent: root2Agent })
  startChild('run-session-flush-1', 'child-1')
  startChild('run-session-flush-2', 'child-5', true, 'root-2')
  endChild('run-session-flush-1', 'child-1', 'completed', 'root-1 scoped result')
  endChild('run-session-flush-2', 'child-5', 'completed', 'root-2 unaffected result', true, 'root-2')
  await request({ op: 'set', sessionId: 'root-1', scope: 'session', config: { enabled: false, strategy: 2, limits: {}, models: null } })
  assert.equal(rootAgent.followups.length, root1BeforeSessionFlush + 1, 'session disable flushes the targeted root')
  assert.equal(root2Agent.followups.length, root2BeforeSessionFlush, 'other root is not force-flushed by a session change')
  await sleep(100)
  assert.equal(root2Agent.followups.length, root2BeforeSessionFlush + 1, 'other root receives its ordinary queued result after the session-scoped flush')

  await request({ op: 'set', sessionId: 'root-1', scope: 'project', config: { enabled: true, strategy: 2, limits: {}, models: null } })
  await request({ op: 'reset', sessionId: 'root-1', scope: 'session' })
  const beforeRoot1ProjectFlush = rootAgent.followups.length
  const beforeRoot2ProjectFlush = root2Agent.followups.length
  const beforeRoot3ProjectFlush = root3Agent.followups.length
  await planTool.definition.execute({ name: 'project-flush-root-1', children: ['agent-1'] }, { agent: rootAgent })
  await planTool.definition.execute({ name: 'project-flush-root-3', children: ['agent-6'] }, { agent: root3Agent })
  await planTool.definition.execute({ name: 'project-flush-root-2', children: ['agent-5'] }, { agent: root2Agent })
  startChild('run-project-flush-1', 'child-1')
  startChild('run-project-flush-3', 'child-6', true, 'root-3')
  startChild('run-project-flush-2', 'child-5', true, 'root-2')
  endChild('run-project-flush-1', 'child-1', 'completed', 'project root-1 result')
  endChild('run-project-flush-3', 'child-6', 'completed', 'project root-3 result', true, 'root-3')
  endChild('run-project-flush-2', 'child-5', 'completed', 'project root-2 outside result', true, 'root-2')
  await request({ op: 'set', sessionId: 'root-1', scope: 'project', config: { enabled: false, strategy: 2, limits: {}, models: null } })
  assert.equal(rootAgent.followups.length, beforeRoot1ProjectFlush + 1, 'project flush includes the requesting root')
  assert.equal(root3Agent.followups.length, beforeRoot3ProjectFlush + 1, 'project flush includes another root in the same project')
  assert.equal(root2Agent.followups.length, beforeRoot2ProjectFlush, 'project flush excludes a root in another project')
  await sleep(100)
  assert.equal(root2Agent.followups.length, beforeRoot2ProjectFlush + 1, 'unaffected root still receives its ordinary queued result')

  // Recursion: nested child at depth 2 is rejected by maxDepth=1 and accepted at maxDepth=2.
  await request({
    op: 'set',
    sessionId: 'root-1',
    scope: 'session',
    config: { enabled: true, strategy: 2, limits: { maxDepth: 1, maxActive: 10, maxLaunches: 30 }, models: null },
  })
  await assert.rejects(async () => {
    for (const listener of listeners.get('agent/created') ?? []) {
      await listener({ agent: nestedAgent, source: 'startup', signal: new AbortController().signal })
    }
  }, /effective maximum 1/)
  await request({
    op: 'set',
    sessionId: 'root-1',
    scope: 'session',
    config: { enabled: true, strategy: 2, limits: { maxDepth: 2, maxActive: 10, maxLaunches: 30 }, models: null },
  })
  for (const listener of listeners.get('agent/created') ?? []) {
    await listener({ agent: nestedAgent, source: 'startup', signal: new AbortController().signal })
  }

  // Recursive delegation stays with the immediate parent; root aggregation must not duplicate it.
  await planTool.definition.execute({ name: 'nested-root', children: ['agent-1'] }, { agent: rootAgent })
  startChild('run-nested-root', 'child-1')
  startChild('run-grandchild', 'child-3', true, 'child-1')
  const nestedSettlement = {
    id: 'grandchild-settled', role: 'user', content: [{ type: 'text', text: 'grandchild result' }],
    source: { kind: 'subagent-settled', form: 'notice', summary: 'grandchild finished', stopReason: 'completed', senderSessionId: 'child-3' },
  }
  const childDecision = await preStep(childAgent, nestedSettlement, 2, 1)
  assert.equal(childDecision.kind, 'enter', 'native child receives its descendant settlement without root filtering')
  assert.equal(childDecision.messages[0].id, 'grandchild-settled')
  const beforeNestedRootWake = rootAgent.followups.length
  endChild('run-grandchild', 'child-3', 'completed', 'grandchild result', true, 'child-1')
  await sleep(100)
  assert.equal(rootAgent.followups.length, beforeNestedRootWake, 'grandchild result is not independently duplicated to the root')
  endChild('run-nested-root', 'child-1', 'completed', 'child result includes grandchild output')
  await sleep(140)
  assert.equal(rootAgent.followups.length, beforeNestedRootWake + 1, 'root receives the immediate child aggregate once')
  assert.match(rootAgent.followups.at(-1).content[0].text, /child result includes grandchild output/)

  // A disposed parent with a live descendant remains nonterminal until that descendant settles.
  await preStep(rootAgent, [], 70, 1)
  const disposedPlan = await planTool.definition.execute({ name: 'disposed-parent', children: ['agent-1'] }, { agent: rootAgent })
  startChild('run-disposed-parent', 'child-1')
  startChild('run-disposed-grandchild', 'child-3', true, 'child-1')
  const beforeDisposeWake = rootAgent.followups.length
  agents.delete('child-1')
  for (const listener of listeners.get('agent/disposed') ?? []) listener({ agent: childAgent })
  await sleep(80)
  assert.equal(rootAgent.followups.length, beforeDisposeWake, 'parent disposal waits for active descendants')
  const disposedWaitingState = await request({ op: 'state', sessionId: 'root-1' })
  const disposedWaitingBatch = disposedWaitingState.body.state.batches.find(batch => batch.id === disposedPlan.batch_id)
  assert.equal(disposedWaitingBatch.terminalCount, 0, 'disposed parent is not marked terminal while grandchild is active')
  endChild('run-disposed-grandchild', 'child-3', 'completed', 'grandchild settled', true, 'child-1')
  await sleep(240)
  assert.equal(rootAgent.followups.length, beforeDisposeWake + 1, 'fallback is sent only after descendants settle')
  assert.match(rootAgent.followups.at(-1).content[0].text, /without a subagent\/end result/)
  for (const listener of listeners.get('subagent/end') ?? []) listener({
    runId: 'run-disposed-parent', provider: 'spawn', parentSessionId: 'root-1', id: 'child-1', local: true,
    stopReason: 'completed', lastAssistantMessage: [{ type: 'text', text: 'late real parent result' }],
  })
  await sleep(120)
  assert.equal(rootAgent.followups.length, beforeDisposeWake + 2, 'late real end corrects the disposed fallback')
  assert.match(rootAgent.followups.at(-1).content[0].text, /late real parent result/)
  assert.notEqual(rootAgent.followups.at(-1).id, rootAgent.followups.at(-2).id, 'corrected result receives a new delivery id while retries remain stable')
  const disposedCorrectedState = await request({ op: 'state', sessionId: 'root-1' })
  const disposedCorrectedBatch = disposedCorrectedState.body.state.batches.find(batch => batch.id === disposedPlan.batch_id)
  assert.equal(disposedCorrectedBatch.closed, true)
  assert.equal(disposedCorrectedBatch.deliveredCount, 1)
  const disposedNode = disposedCorrectedState.body.state.tree.nodes.find(node => node.id === 'child-1' && node.activationKey?.includes('run-disposed-parent'))
  const disposedResult = await request({ op: 'result', sessionId: 'root-1', childId: 'child-1', activationKey: disposedNode.activationKey })
  assert.match(disposedResult.body.result.text, /late real parent result/)
  agents.set('child-1', childAgent)

  // A late real end must survive a fallback follow-up that is accepted asynchronously.
  await preStep(rootAgent, [], 70, 2)
  const inFlightCorrectionPlan = await planTool.definition.execute({ name: 'late-end-during-fallback-delivery', children: ['agent-1'] }, { agent: rootAgent })
  const pendingFallback = deferred()
  const originalFollowup = rootAgent.followup
  const originalStatus = rootAgent.status
  const followupStartIndex = rootAgent.followups.length
  let deferFirstFollowup = true
  let pendingFallbackMessage
  rootAgent.status = 'idle'
  rootAgent.followup = function (message) {
    if (deferFirstFollowup) {
      deferFirstFollowup = false
      pendingFallbackMessage = message
      pendingFallback.started?.resolve()
      return pendingFallback.promise.then(() => { this.followups.push(message) })
    }
    this.followups.push(message)
    return Promise.resolve()
  }
  pendingFallback.started = deferred()
  try {
    startChild('run-in-flight-correction', 'child-1')
    agents.delete('child-1')
    for (const listener of listeners.get('agent/disposed') ?? []) listener({ agent: childAgent })
    await pendingFallback.started.promise
    assert.match(pendingFallbackMessage.content[0].text, /without a subagent\/end result/)
    for (const listener of listeners.get('subagent/end') ?? []) listener({
      runId: 'run-in-flight-correction', provider: 'spawn', parentSessionId: 'root-1', id: 'child-1', local: true,
      stopReason: 'completed', lastAssistantMessage: [{ type: 'text', text: 'corrected result accepted after fallback send' }],
    })
    pendingFallback.resolve()
    await waitUntil(() => rootAgent.followups.length >= followupStartIndex + 2)
    assert.match(rootAgent.followups[followupStartIndex].content[0].text, /without a subagent\/end result/)
    assert.match(rootAgent.followups[followupStartIndex + 1].content[0].text, /corrected result accepted after fallback send/)
    const correctedDuringSendState = await request({ op: 'state', sessionId: 'root-1' })
    const correctedDuringSendBatch = correctedDuringSendState.body.state.batches.find(batch => batch.id === inFlightCorrectionPlan.batch_id)
    assert.equal(correctedDuringSendBatch.closed, true)
    assert.equal(correctedDuringSendBatch.deliveredCount, 1)
  } finally {
    rootAgent.followup = originalFollowup
    rootAgent.status = originalStatus
    agents.set('child-1', childAgent)
  }

  // A three-level disposal chain must finalize every waiting ancestor after the leaf ends.
  await preStep(rootAgent, [], 71, 1)
  agents.set('child-7', nested2Agent)
  const chainPlan = await planTool.definition.execute({ name: 'disposed-chain', children: ['agent-1'] }, { agent: rootAgent })
  startChild('run-chain-parent', 'child-1')
  startChild('run-chain-middle', 'child-3', true, 'child-1')
  startChild('run-chain-leaf', 'child-7', true, 'child-3')
  const beforeChainWake = rootAgent.followups.length
  agents.delete('child-1')
  for (const listener of listeners.get('agent/disposed') ?? []) listener({ agent: childAgent })
  agents.delete('child-3')
  for (const listener of listeners.get('agent/disposed') ?? []) listener({ agent: nestedAgent })
  endChild('run-chain-leaf', 'child-7', 'completed', 'leaf settled', true, 'child-3')
  await sleep(360)
  assert.equal(rootAgent.followups.length, beforeChainWake + 1, 'leaf completion finalizes both disposed ancestors to a fixed point')
  assert.match(rootAgent.followups.at(-1).content[0].text, /disposed without a subagent\/end result/)
  const chainState = await request({ op: 'state', sessionId: 'root-1' })
  const chainBatch = chainState.body.state.batches.find(batch => batch.id === chainPlan.batch_id)
  assert.equal(chainBatch.terminalCount, 1)
  assert.equal(chainBatch.closed, true)
  agents.set('child-1', childAgent)
  agents.set('child-3', nestedAgent)
  agents.delete('child-7')

  // Native ceilings: independent values above the native manager are capped, not claimed.
  nativeMaxDepth = 2
  nativeMaxActive = 4
  nativeRoutes = [{ provider: 'provider-a', model: 'model-a' }]
  await request({
    op: 'set',
    sessionId: 'root-1',
    scope: 'session',
    config: {
      enabled: true,
      strategy: 2,
      limits: { maxDepth: 5, maxActive: 9, maxLaunches: 30 },
      models: [{ provider: 'provider-a', model: 'model-a', efforts: [''] }, { provider: 'provider-b', model: 'model-c', efforts: [''] }],
    },
  })
  stateResponse = await request({ op: 'state', sessionId: 'root-1' })
  assert.equal(stateResponse.body.state.actualLimits.maxDepth, 2)
  assert.equal(stateResponse.body.state.actualLimits.maxActive, 4)
  assert.equal(stateResponse.body.state.capped.maxDepth, true)
  assert.equal(stateResponse.body.state.capped.maxActive, true)
  assert.equal(stateResponse.body.state.actualModels.length, 1)
  assert.equal(stateResponse.body.state.capped.models, true)
  assert.match(guard({ name: 'subagent', agent: rootAgent, arguments: { provider: 'provider-b', model: 'model-c' } }), /effective authorized pool/)
  nativeRoutes = undefined
  nativeMaxDepth = 2
  nativeMaxActive = 4

  // Token budget is shared by the root tree and checked before delegation.
  await request({
    op: 'set',
    sessionId: 'root-1',
    scope: 'session',
    config: { enabled: true, strategy: 2, limits: { maxDepth: 3, maxActive: 10, maxLaunches: 30, tokenBudget: 100 }, models: null },
  })
  emitSessionEvent(rootSession, { type: 'assistant/message', data: { usage: { inputTokens: 200, outputTokens: 0 } } })
  assert.match(guard({ name: 'subagent', agent: rootAgent, arguments: {} }), /budget/)
  await request({
    op: 'set',
    sessionId: 'root-1',
    scope: 'session',
    config: { enabled: true, strategy: 2, limits: { maxDepth: 3, maxActive: 10, maxLaunches: 30 }, models: null },
  })

  // Cancellation: stale batch results must not wake the root later.
  await preStep(rootAgent, [], 90, 1)
  await planTool.definition.execute({ name: 'H', wake_on: 'all', children: ['agent-1', 'agent-2'] }, { agent: rootAgent })
  startChild('run-h1', 'child-1')
  startChild('run-h2', 'child-2')
  startChild('run-h-grandchild', 'child-3', true, 'child-1')
  endChild('run-h1', 'child-1', 'completed', 'H first')
  const followupsBeforeCancel = rootAgent.followups.length
  emitSessionEvent(rootSession, { type: 'turn/end', data: { turn: 90, reason: { kind: 'aborted', reason: { kind: 'user' } } } })
  endChild('run-h2', 'child-2', 'completed', 'H cancelled later')
  endChild('run-h-grandchild', 'child-3', 'completed', 'grandchild cancelled later', true, 'child-1')
  await sleep(180)
  assert.equal(rootAgent.followups.length, followupsBeforeCancel, 'cancelled batch must not wake the root')
  assert.ok(interrupted.some(item => item.targetId === 'child-2' && item.authority.kind === 'ancestor'), 'cancelling root turn requests native interruption of its still-running child')
  assert.ok(interrupted.some(item => item.targetId === 'child-3' && item.authority.kind === 'ancestor'), 'cancellation explicitly descends through active grandchildren because native interrupt is not recursive')

  // Continuable child: a second activation must produce its own delivery and not corrupt the first.
  await preStep(rootAgent, [], 91, 1)
  await planTool.definition.execute({ name: 'I', wake_on: 'all', children: ['agent-1'] }, { agent: rootAgent })
  startChild('run-i1', 'child-1')
  endChild('run-i1', 'child-1', 'completed', 'I first activation')
  await sleep(160)
  startChild('run-i2', 'child-1')
  endChild('run-i2', 'child-1', 'completed', 'I second activation')
  await sealCurrentTurn(rootAgent)
  await sleep(180)
  const continuationMessages = rootAgent.followups.slice(-2).map(message => message.content[0].text).join('\n')
  assert.match(continuationMessages, /I first activation/)
  assert.match(continuationMessages, /I second activation/)
  const continuationState = await request({ op: 'state', sessionId: 'root-1' })
  const continuationNodes = continuationState.body.state.tree.nodes.filter(node => node.id === 'child-1' && ['run-i1', 'run-i2'].some(runId => node.activationKey?.includes(runId)))
  assert.equal(continuationNodes.length, 2, 'each continuable activation remains addressable in the tree')
  const firstActivationNode = continuationNodes.find(node => node.activationKey.includes('run-i1'))
  const secondActivationNode = continuationNodes.find(node => node.activationKey.includes('run-i2'))
  const firstActivationResult = await request({ op: 'result', sessionId: 'root-1', childId: 'child-1', activationKey: firstActivationNode.activationKey })
  const secondActivationResult = await request({ op: 'result', sessionId: 'root-1', childId: 'child-1', activationKey: secondActivationNode.activationKey })
  assert.match(firstActivationResult.body.result.text, /I first activation/)
  assert.match(secondActivationResult.body.result.text, /I second activation/)

  // Restoring native behavior must flush terminal undelivered results first.
  await request({
    op: 'set',
    sessionId: 'root-1',
    scope: 'session',
    config: { enabled: true, strategy: 2, limits: { maxDepth: 3, maxActive: 10, maxLaunches: 30 }, models: null },
  })
  await preStep(rootAgent, [], 92, 1)
  await planTool.definition.execute({ name: 'J', wake_on: 'all', children: ['agent-1', 'agent-2'] }, { agent: rootAgent })
  startChild('run-j1', 'child-1')
  startChild('run-j2', 'child-2')
  endChild('run-j1', 'child-1', 'completed', 'J first')
  endChild('run-j2', 'child-2', 'completed', 'J later')
  const followupsBeforeReset = rootAgent.followups.length
  await request({ op: 'reset', sessionId: 'root-1', scope: 'session' })
  await sleep(80)
  assert.ok(rootAgent.followups.length > followupsBeforeReset, 'restore-native flush delivers terminal results before disabling orchestration')

  // Disabling the independent configuration must also flush terminal results.
  await request({
    op: 'set',
    sessionId: 'root-1',
    scope: 'session',
    config: { enabled: true, strategy: 2, limits: { maxDepth: 3, maxActive: 10, maxLaunches: 30 }, models: null },
  })
  await preStep(rootAgent, [], 93, 1)
  await planTool.definition.execute({ name: 'K', wake_on: 'all', children: ['agent-1', 'agent-2'] }, { agent: rootAgent })
  startChild('run-k1', 'child-1')
  startChild('run-k2', 'child-2')
  endChild('run-k1', 'child-1', 'completed', 'K first')
  endChild('run-k2', 'child-2', 'completed', 'K later')
  const followupsBeforeDisable = rootAgent.followups.length
  await request({
    op: 'set',
    sessionId: 'root-1',
    scope: 'session',
    config: { enabled: false, strategy: 2, limits: {}, models: null },
  })
  await sleep(80)
  assert.ok(rootAgent.followups.length > followupsBeforeDisable, 'disabling independent configuration flushes terminal results')

  // Import is atomic across scope records: an invalid project layer must not persist its valid session prefix.
  const stateFile = path.join(temp, 'plugin-data', 'subagent-orchestrator', 'state.json')
  const persistedStateBeforeInvalidImport = fs.readFileSync(stateFile, 'utf8')
  const invalidImport = await request({
    op: 'import',
    sessionId: 'root-1',
    document: {
      format: 'subagent-orchestrator',
      session: { enabled: true, strategy: 1, limits: {}, models: null },
      project: { enabled: true, strategy: 2, limits: {}, models: 'not-an-array' },
    },
  })
  assert.equal(invalidImport.status, 400)
  assert.match(invalidImport.body.error, /models must be null or an array/)
  assert.equal(fs.readFileSync(stateFile, 'utf8'), persistedStateBeforeInvalidImport, 'failed import leaves state.json byte-for-byte unchanged')

  const stateBeforeFailedWrite = await request({ op: 'state', sessionId: 'root-1' })
  const originalRenameSync = fs.renameSync
  fs.renameSync = function (from, to, ...args) {
    if (to === stateFile) throw new Error('simulated atomic state replace failure')
    return originalRenameSync.call(fs, from, to, ...args)
  }
  let failedPersistImport
  try {
    failedPersistImport = await request({
      op: 'import',
      sessionId: 'root-1',
      document: {
        format: 'subagent-orchestrator',
        session: { enabled: true, strategy: 1, limits: {}, models: null },
        project: { enabled: true, strategy: 2, limits: {}, models: null },
        presets: { 'must-not-commit': { enabled: true, strategy: 3, limits: {}, models: null } },
      },
    })
  } finally {
    fs.renameSync = originalRenameSync
  }
  assert.equal(failedPersistImport.status, 400, 'a failed atomic replacement is reported to the caller using the existing API error contract')
  assert.match(failedPersistImport.body.error, /simulated atomic state replace failure/)
  const stateAfterFailedWrite = await request({ op: 'state', sessionId: 'root-1' })
  assert.deepEqual(stateAfterFailedWrite.body.state.sessionLayer, stateBeforeFailedWrite.body.state.sessionLayer, 'failed persistence leaves the live session layer unchanged')
  assert.deepEqual(stateAfterFailedWrite.body.state.projectLayer, stateBeforeFailedWrite.body.state.projectLayer, 'failed persistence leaves the live project layer unchanged')
  assert.equal(stateAfterFailedWrite.body.state.presets.includes('must-not-commit'), false, 'failed persistence does not publish imported presets in memory')
  assert.equal(fs.readFileSync(stateFile, 'utf8'), persistedStateBeforeInvalidImport, 'failed persistence leaves state.json unchanged')

  // Offline root: undelivered terminal results must be persisted before unload.
  await request({
    op: 'set',
    sessionId: 'root-offline',
    scope: 'session',
    config: { enabled: true, strategy: 2, limits: { maxDepth: 3, maxActive: 10, maxLaunches: 30 }, models: null },
  })
  await planTool.definition.execute({ name: 'offline', wake_on: 'all', children: ['agent-4'] }, { agent: offlineRootAgent })
  startChild('run-off', 'child-4', true, 'root-offline')
  endChild('run-off', 'child-4', 'completed', 'offline result', true, 'root-offline')
  agents.delete('root-offline')

  // Unload persists pending terminal results and never wakes the root.
  await request({
    op: 'set',
    sessionId: 'root-1',
    scope: 'session',
    config: { enabled: true, strategy: 2, limits: { maxDepth: 3, maxActive: 10, maxLaunches: 30 }, models: null },
  })
  await planTool.definition.execute({ name: 'E', wake_on: 'all', children: ['agent-1', 'agent-2'] }, { agent: rootAgent })
  startChild('run-e1', 'child-1')
  startChild('run-e2', 'child-2')
  endChild('run-e1', 'child-1', 'completed', 'E first')
  endChild('run-e2', 'child-2', 'completed', 'E later')

  const followupsBeforeUnload = rootAgent.followups.length
  await cleanup?.()
  assert.equal(rootAgent.followups.length, followupsBeforeUnload, 'unload persists pending results without waking the root')
  const pendingFile = path.join(temp, 'plugin-data', 'subagent-orchestrator', 'pending', 'root-1.json')
  const offlinePendingFile = path.join(temp, 'plugin-data', 'subagent-orchestrator', 'pending', 'root-offline.json')
  assert.equal(fs.existsSync(pendingFile), true, 'pending root results are persisted before unload')
  assert.equal(fs.existsSync(offlinePendingFile), true, 'offline root results are persisted before unload')
  const pendingDocument = JSON.parse(fs.readFileSync(pendingFile, 'utf8'))
  assert.match(pendingDocument.items.map(item => item.text).join('\n'), /E first/)
  const offlineDocument = JSON.parse(fs.readFileSync(offlinePendingFile, 'utf8'))
  assert.match(offlineDocument.items.map(item => item.text).join('\n'), /offline result/)
  fs.rmSync(temp, { recursive: true, force: true })
  console.log('HOST TESTS PASSED')
}

main().catch(async error => {
  console.error(error)
  try { await cleanup?.() } catch {}
  try { fs.rmSync(temp, { recursive: true, force: true }) } catch {}
  process.exitCode = 1
})
