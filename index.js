/**
 * Subagent Orchestrator — Host half.
 *
 * This plugin deliberately builds on the native subagent service, tool registry,
 * agent lifecycle, model catalog and system-prompt registry. It never rewrites
 * the native global configuration and never injects DOM. Policy is read live on
 * every decision, so UI changes apply to the next delegation without a reload.
 */
import { createHash, randomUUID } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const name = 'subagent-orchestrator'
export const inject = ['tools', 'subagents', 'llm', 'systemPrompt', 'webServer', 'agents']

const API_PATH = '/subagent-orchestrator/api'
const STORE_VERSION = 1
const LOG_LIMIT = 80
function envMs(name, fallback) {
  const value = Number(process.env[name])
  return Number.isFinite(value) && value >= 50 ? value : fallback
}
const WATCH_MIN_MS = envMs('DSH_SUBAGENT_ORCHESTRATOR_WATCH_MIN_MS', 5_000)
const WATCH_INITIAL_MS = envMs('DSH_SUBAGENT_ORCHESTRATOR_WATCH_INITIAL_MS', 10_000)
const WATCH_MAX_MS = envMs('DSH_SUBAGENT_ORCHESTRATOR_WATCH_MAX_MS', 120_000)
const STALL_MIN_MS = envMs('DSH_SUBAGENT_ORCHESTRATOR_STALL_MIN_MS', 3 * 60_000)
const STALL_MAX_MS = envMs('DSH_SUBAGENT_ORCHESTRATOR_STALL_MAX_MS', 10 * 60_000)
const DELIVERY_DEBOUNCE_MS = 40
const DELIVERY_MAX_ATTEMPTS = 6
const CATALOG_TTL_MS = 60_000
const MAX_RESULT_CHARS = 4000

const DELEGATION_TOOLS = new Set(['subagent', 'subagent_fork', 'spawn_teammate', 'workflow'])

function now() { return Date.now() }
function uid() { return randomUUID() }
function isObject(value) { return typeof value === 'object' && value !== null && !Array.isArray(value) }
function safeString(value) { return typeof value === 'string' ? value : '' }
function clampText(text, limit = MAX_RESULT_CHARS) {
  const value = String(text ?? '')
  return value.length <= limit ? value : `${value.slice(0, limit)}\n… (${value.length - limit} more characters)`
}
function safeInt(value, minimum, maximum = Number.MAX_SAFE_INTEGER) {
  if (value === null || value === undefined || value === '') return null
  const number = typeof value === 'number' ? value : Number(value)
  if (!Number.isSafeInteger(number) || number < minimum || number > maximum) return null
  return number
}
function normalizeText(value) {
  return safeString(value).replace(/\r\n/g, '\n').trim()
}
function tokenTotal(usage) {
  if (!isObject(usage)) return 0
  if (typeof usage.totalTokens === 'number' && Number.isFinite(usage.totalTokens)) return Math.max(0, usage.totalTokens)
  const fields = ['inputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens']
  let total = 0
  for (const field of fields) {
    if (typeof usage[field] === 'number' && Number.isFinite(usage[field])) total += Math.max(0, usage[field])
  }
  return total
}
function normalizeProjectPath(value) {
  const text = safeString(value)
  if (!text) return ''
  const resolved = path.resolve(text)
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved
}
function profileRoot() {
  if (process.env.DSH_PROFILE_DIR) return process.env.DSH_PROFILE_DIR
  const home = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
  return path.join(home, 'profiles', process.env.DSH_PROFILE || 'desktop')
}
function dataDir() {
  return path.join(profileRoot(), 'plugin-data', 'subagent-orchestrator')
}
function statePath() {
  return path.join(dataDir(), 'state.json')
}
function resultDir() {
  return path.join(dataDir(), 'results')
}
function checkpointDir() {
  return path.join(dataDir(), 'checkpoints')
}
function pendingDir() {
  return path.join(dataDir(), 'pending')
}
function pendingPath(rootId) {
  return path.join(pendingDir(), `${rootId}.json`)
}
function checkpointPath(rootId) {
  return path.join(checkpointDir(), `${rootId}.json`)
}
function writeJsonFile(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const temp = `${file}.tmp`
  fs.writeFileSync(temp, JSON.stringify(value, null, 2), 'utf8')
  try { fs.renameSync(temp, file) } catch {
    fs.copyFileSync(temp, file)
    try { fs.unlinkSync(temp) } catch { /* best effort */ }
  }
}
function readStore() {
  try {
    const raw = fs.readFileSync(statePath(), 'utf8')
    const parsed = JSON.parse(raw)
    if (!isObject(parsed)) throw new Error('state is not an object')
    return {
      version: STORE_VERSION,
      projects: isObject(parsed.projects) ? parsed.projects : {},
      sessions: isObject(parsed.sessions) ? parsed.sessions : {},
      presets: isObject(parsed.presets) ? parsed.presets : {},
    }
  } catch (error) {
    if (error && error.code !== 'ENOENT') {
      try { fs.renameSync(statePath(), `${statePath()}.corrupt-${Date.now()}`) } catch { /* best effort */ }
    }
    return { version: STORE_VERSION, projects: {}, sessions: {}, presets: {} }
  }
}
function writeStore(store) {
  fs.mkdirSync(dataDir(), { recursive: true })
  const temp = `${statePath()}.tmp`
  fs.writeFileSync(temp, JSON.stringify(store, null, 2), 'utf8')
  try { fs.renameSync(temp, statePath()) } catch {
    fs.copyFileSync(temp, statePath())
    try { fs.unlinkSync(temp) } catch { /* best effort */ }
  }
}

function normalizeModels(value) {
  if (value === null || value === undefined) return null
  if (!Array.isArray(value)) throw new Error('models must be null or an array')
  if (value.length > 120) throw new Error('at most 120 authorized model combinations are allowed')
  const seen = new Set()
  const models = []
  for (const item of value) {
    if (!isObject(item)) throw new Error('each model entry must be an object')
    const provider = normalizeText(item.provider)
    const model = normalizeText(item.model)
    if (!provider || !model) throw new Error('model entries require non-empty provider and model')
    const key = `${provider}\0${model}`
    if (seen.has(key)) throw new Error(`duplicate model route: ${provider}/${model}`)
    seen.add(key)
    const rawEfforts = Array.isArray(item.efforts) ? item.efforts : []
    const efforts = []
    const effortSeen = new Set()
    for (const effort of rawEfforts) {
      if (typeof effort !== 'string') continue
      const text = effort.trim()
      if (text !== '' && text !== effort) continue
      if (effortSeen.has(text)) continue
      effortSeen.add(text)
      efforts.push(text)
    }
    models.push({ provider, model, efforts })
  }
  return models
}

function normalizeLayer(value) {
  const raw = isObject(value) ? value : {}
  const limits = isObject(raw.limits) ? raw.limits : {}
  const strategyNumber = Number(raw.strategy)
  return {
    enabled: raw.enabled === true,
    strategy: Number.isSafeInteger(strategyNumber) && strategyNumber >= 0 && strategyNumber <= 3 ? strategyNumber : 0,
    limits: {
      maxDepth: safeInt(limits.maxDepth, 0),
      maxActive: safeInt(limits.maxActive, 1),
      maxLaunches: safeInt(limits.maxLaunches, 1),
      tokenBudget: safeInt(limits.tokenBudget, 1),
    },
    models: normalizeModels(raw.models),
    updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : now(),
  }
}

function emptyLayer() {
  return normalizeLayer({ enabled: false, strategy: 0, limits: {}, models: null })
}

function layerValue(layer) {
  if (!isObject(layer)) return null
  try { return normalizeLayer(layer) } catch { return null }
}

function applyLayer(base, layer, scope) {
  if (!layer || !layer.enabled) return base
  const next = {
    enabled: true,
    strategy: layer.strategy,
    limits: { ...base.limits },
    models: base.models,
    sources: {
      strategy: scope,
      maxDepth: base.sources.maxDepth,
      maxActive: base.sources.maxActive,
      maxLaunches: base.sources.maxLaunches,
      tokenBudget: base.sources.tokenBudget,
      models: base.sources.models,
    },
  }
  for (const key of ['maxDepth', 'maxActive', 'maxLaunches', 'tokenBudget']) {
    if (layer.limits[key] !== null) {
      next.limits[key] = layer.limits[key]
      next.sources[key] = scope
    }
  }
  if (layer.models !== null) {
    next.models = layer.models
    next.sources.models = scope
  }
  return next
}

function routeOf(agent) {
  const options = isObject(agent?.options) ? agent.options : {}
  let selected
  try { selected = agent?.model?.current?.() } catch { selected = undefined }
  return {
    provider: options.provider ?? selected?.provider,
    model: options.model ?? selected?.model,
    effort: options.reasoningEffort ?? selected?.reasoningEffort,
  }
}

function effortAllowed(entry, effort) {
  const value = effort === undefined || effort === null ? '' : String(effort)
  if (!entry || !Array.isArray(entry.efforts)) return false
  if (entry.efforts.length === 0) return value === ''
  return entry.efforts.includes(value)
}

function describeModel(entry) {
  const efforts = entry.efforts.length === 0
    ? ['default']
    : entry.efforts.map(effort => effort === '' ? 'default' : effort)
  return `${entry.provider}/${entry.model} [${efforts.join(', ')}]`
}

function formatDuration(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '—'
  if (ms < 1000) return `${Math.round(ms)}ms`
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`
  const minutes = Math.floor(ms / 60_000)
  const seconds = Math.round((ms % 60_000) / 1000)
  return `${minutes}m ${seconds}s`
}

export function apply(ctx) {
  const store = readStore()
  const rootBySession = new Map()
  const agentMeta = new Map()
  const allMeta = new Map()
  const runMeta = new Map()
  const rootMeta = new Map()
  const creationReservations = new Map()
  const cancellationTombstones = new Map()
  const timers = new Set()
  let catalogCache
  let catalogPromise
  let disposed = false
  let unloading = false
  let disposeAgentCreated
  const pendingAgentCreatedHooks = new Set()

  function later(callback, delay) {
    if (disposed || unloading) return () => {}
    const handle = setTimeout(() => {
      timers.delete(handle)
      try { callback() } catch (error) { ctx.logger.warn('subagent-orchestrator timer failed', error) }
    }, delay)
    timers.add(handle)
    return () => {
      clearTimeout(handle)
      timers.delete(handle)
    }
  }

  function persist() {
    try { writeStore(store) } catch (error) { ctx.logger.warn('subagent-orchestrator: could not persist state', error) }
  }

  function logFor(rm, kind, text) {
    if (!rm) return
    rm.log.push({ time: now(), kind, text: clampText(text, 300) })
    if (rm.log.length > LOG_LIMIT) rm.log.splice(0, rm.log.length - LOG_LIMIT)
    rm.lastActivityAt = now()
  }

  function rootIdOfSession(sessionId) {
    if (!sessionId) return undefined
    if (rootBySession.has(sessionId)) return rootBySession.get(sessionId)
    const agent = ctx.agents.get(sessionId)
    let session = agent?.session
    if (session === undefined) {
      try { session = ctx.get('sessions')?.get?.(sessionId) } catch { session = undefined }
    }
    if (session === undefined) return sessionId
    let current = session
    const seen = new Set()
    for (let index = 0; index < 100; index += 1) {
      const header = current.header
      if (!header || header.origin !== 'subagent' || !header.parentSession) break
      if (seen.has(header.parentSession)) break
      seen.add(header.parentSession)
      const parentAgent = ctx.agents.get(header.parentSession)
      if (parentAgent?.session) { current = parentAgent.session; continue }
      let parentSession
      try { parentSession = ctx.get('sessions')?.get?.(header.parentSession) } catch { parentSession = undefined }
      if (parentSession === undefined) return header.parentSession
      current = parentSession
    }
    rootBySession.set(sessionId, current.id)
    return current.id
  }

  function projectInfo(rootAgent) {
    let cwd = rootAgent?.session?.header?.cwd
    try {
      const live = ctx.workingDirectory?.get?.(rootAgent.session)
      if (typeof live === 'string' && live) cwd = live
    } catch { /* service may be unavailable */ }
    const display = typeof cwd === 'string' && cwd ? cwd : ''
    return { key: normalizeProjectPath(display) || '(no-project)', path: display || '(no-project)' }
  }

  function nativeModelInfo() {
    try {
      const service = ctx.get('subagentModelSelection')
      const routes = service?.allowedRoutes?.()
      if (routes === undefined) return { enabled: false, routes: [] }
      return {
        enabled: true,
        routes: Array.isArray(routes) ? routes.map(route => ({ provider: route.provider, model: route.model })) : [],
      }
    } catch (error) {
      return { enabled: false, routes: [], error: error instanceof Error ? error.message : String(error) }
    }
  }

  function officialSettings() {
    let maxDepth = null
    try {
      const value = ctx.subagents.resolveMaxDepth()
      if (typeof value === 'number') maxDepth = value
    } catch { maxDepth = null }
    let maxActive = null
    try {
      const value = ctx.subagents.maxActiveSubagents
      if (Number.isSafeInteger(value)) maxActive = value
    } catch { maxActive = null }
    return {
      enabled: true,
      strategy: 0,
      limits: { maxDepth, maxActive, maxLaunches: null, tokenBudget: null },
      models: null,
      sources: {
        strategy: 'official',
        maxDepth: 'official',
        maxActive: 'official',
        maxLaunches: 'default',
        tokenBudget: 'default',
        models: 'official',
      },
    }
  }

  function nativeCeiling() {
    let maxDepth = null
    let maxActive = null
    try {
      const value = ctx.subagents.resolveMaxDepth()
      if (typeof value === 'number') maxDepth = value
    } catch { maxDepth = null }
    try {
      const value = ctx.subagents.maxActiveSubagents
      if (Number.isSafeInteger(value)) maxActive = value
    } catch { maxActive = null }
    let modelSelectionEnabled = false
    let routes = []
    try {
      const value = ctx.get('subagentModelSelection')?.allowedRoutes?.()
      if (value !== undefined) {
        modelSelectionEnabled = true
        routes = Array.isArray(value) ? value.map(route => ({ provider: route.provider, model: route.model })) : []
      }
    } catch { /* malformed native setting is surfaced by native delegation itself */ }
    return { maxDepth, maxActive, modelSelectionEnabled, routes }
  }

  function capLimit(desired, native) {
    if (desired === null || desired === undefined) return native ?? null
    if (native === null || native === undefined) return desired
    return Math.min(desired, native)
  }

  function actualLimitsFor(effective, ceiling) {
    return {
      maxDepth: capLimit(effective.limits.maxDepth, ceiling.maxDepth),
      maxActive: capLimit(effective.limits.maxActive, ceiling.maxActive),
      maxLaunches: effective.limits.maxLaunches,
      tokenBudget: effective.limits.tokenBudget,
    }
  }

  function actualModelsFor(effective, ceiling) {
    if (!Array.isArray(effective.models)) return null
    if (!ceiling.modelSelectionEnabled) return effective.models
    const nativeKeys = new Set(ceiling.routes.map(route => `${route.provider}\0${route.model}`))
    return effective.models.filter(entry => nativeKeys.has(`${entry.provider}\0${entry.model}`))
  }

  function ensureRoot(rootAgent) {
    if (!rootAgent) return undefined
    const rootId = rootAgent.id
    rootBySession.set(rootId, rootId)
    let rm = rootMeta.get(rootId)
    if (rm === undefined) {
      const project = projectInfo(rootAgent)
      rm = {
        rootId,
        agent: rootAgent,
        projectKey: project.key,
        projectPath: project.path,
        currentTurn: 0,
        currentStep: 0,
        launches: 0,
        tokens: scanTokens(rootAgent.session),
        status: rootAgent.status ?? 'idle',
        startedAt: now(),
        lastActivityAt: now(),
        batches: new Map(),
        cancelledTurns: new Set(),
        pendingDeliveries: [],
        pendingHydrated: false,
        recoveryScheduled: false,
        missedEndRecoveryScheduled: false,
        delivering: false,
        deliveryRequested: false,
        deliveryTimer: undefined,
        activePlan: undefined,
        log: [],
        lastWakeReason: undefined,
        lastWakeAt: undefined,
        checkpointAt: undefined,
        checkpointRestored: false,
      }
      rootMeta.set(rootId, rm)
      restoreRootState(rm)
      const cancelledReservationTurns = new Set([...creationReservations.values()]
        .filter(reservation => reservation?.rootId === rootId && rm.cancelledTurns.has(reservation.turn))
        .map(reservation => reservation.turn))
      for (const turn of cancelledReservationTurns) cancelChildrenForTurn(rm, turn)
      logFor(rm, 'root', `Tracking root session ${rootId}`)
    } else {
      rm.agent = rootAgent
      rm.projectKey = projectInfo(rootAgent).key
      rm.projectPath = projectInfo(rootAgent).path
    }
    scheduleMissedEndRecovery(rootId)
    return rm
  }

  function scanTokens(session) {
    if (!session) return 0
    try {
      const events = session.snapshotEvents?.() ?? []
      let total = 0
      for (const event of events) {
        if (event?.type === 'assistant/message') total += tokenTotal(event.data?.usage)
      }
      return total
    } catch { return 0 }
  }

  function activationKeyFor(childId, runId) {
    return `${childId}::${runId ?? 'pending'}`
  }

  function cancellationKeyFor(sessionId, runId) {
    return `${sessionId}\u0000${runId}`
  }

  function archiveCancellationTombstone(sessionId, reservation) {
    if (!sessionId || !reservation?.runId || !(reservation.cancelledByTurn || reservation.cancelRequested || reservation.reinterruptRequired)) return
    const key = cancellationKeyFor(sessionId, reservation.runId)
    cancellationTombstones.set(key, {
      rootId: reservation.rootId,
      sessionId,
      runId: reservation.runId,
      turn: reservation.turn,
      cancelledByTurn: true,
      cancelRequested: reservation.cancelRequested === true,
      countedLaunch: reservation.countedLaunch === true,
      reinterruptRequired: reservation.reinterruptRequired === true,
      disposed: reservation.disposed === true,
    })
  }

  function sessionEventCursor(session) {
    if (!session) return undefined
    try { if (Number.isSafeInteger(session.seq)) return session.seq } catch { /* optional */ }
    try {
      const events = session.snapshotEvents?.()
      if (Array.isArray(events)) return events.length
    } catch { /* session may be closing */ }
    return undefined
  }

  function ensureChildMeta(agent, rootId, extra = {}) {
    if (!agent) return undefined
    let meta = agentMeta.get(agent.id)
    if (meta !== undefined && extra.runId !== undefined && meta.runId !== undefined && meta.runId !== extra.runId) {
      meta = undefined
    }
    if (meta !== undefined) {
      if (rootId) meta.rootId = rootId
      if (extra.runId !== undefined && meta.runId === undefined) {
        meta.runId = extra.runId
        meta.activationKey = activationKeyFor(meta.id, extra.runId)
        allMeta.set(meta.activationKey, meta)
        runMeta.set(extra.runId, meta)
      }
      return meta
    }
    const header = agent.session?.header ?? {}
    let name = extra.name
    if (!name) {
      try { name = ctx.subagents.namesOf(agent)?.self } catch { name = undefined }
    }
    if (!name) name = `agent-${String(agent.id).slice(0, 8)}`
    const activationKey = activationKeyFor(agent.id, extra.runId)
    meta = {
      id: agent.id,
      activationKey,
      runId: extra.runId,
      rootId: rootId ?? rootIdOfSession(agent.id) ?? agent.id,
      parentId: header.parentSession,
      depth: Number.isSafeInteger(header.delegationDepth) ? header.delegationDepth : (Number.isSafeInteger(agent.options?.subagentDepth) ? agent.options.subagentDepth : 0),
      agent,
      name,
      label: extra.label ?? name,
      status: agent.status ?? 'running',
      model: routeOf(agent),
      tokens: scanTokens(agent.session),
      startedAt: extra.startedAt ?? now(),
      endedAt: undefined,
      deliveredAt: undefined,
      batchId: extra.batchId,
      settlementSeen: false,
      cachedSettlement: undefined,
      endOutput: undefined,
      stopReason: undefined,
      fullResult: '',
      resultPreview: '',
      resultPath: undefined,
      critical: false,
      resultRevision: 0,
      assumedTerminal: false,
      workflowChild: extra.workflowChild === true,
      external: extra.external === true,
    }
    agentMeta.set(agent.id, meta)
    allMeta.set(meta.activationKey, meta)
    if (extra.runId !== undefined) runMeta.set(extra.runId, meta)
    rootBySession.set(agent.id, meta.rootId)
    return meta
  }

  function newActivationMeta(agent, rootId, runId, extra = {}) {
    if (!agent) return undefined
    const previous = agentMeta.get(agent.id)
    if (previous !== undefined && previous.runId === runId && previous.endedAt === undefined) return previous
    const meta = ensureChildMeta(agent, rootId, { ...extra, runId })
    if (!meta) return undefined
    if (meta.endedAt !== undefined || meta.runId !== runId) {
      // A continuable child received a new activation. Keep the previous record
      // for the old batch and create a fresh activation record.
      const fresh = {
        ...meta,
        activationKey: activationKeyFor(agent.id, runId),
        runId,
        startedAt: now(),
        startedTurn: undefined,
        endedAt: undefined,
        deliveredAt: undefined,
        batchId: undefined,
        tokens: 0,
        settlementSeen: false,
        cachedSettlement: undefined,
        endOutput: undefined,
        stopReason: undefined,
        fullResult: '',
        resultPreview: '',
        resultPath: undefined,
        critical: false,
        resultRevision: 0,
        assumedTerminal: false,
        recoveredFromSessionLog: false,
        countedLaunch: false,
        cancelRequested: false,
        cancelledByTurn: false,
        reinterruptRequired: false,
      }
      allMeta.set(fresh.activationKey, fresh)
      runMeta.set(runId, fresh)
      agentMeta.set(agent.id, fresh)
      rootBySession.set(agent.id, fresh.rootId)
      return fresh
    }
    return meta
  }

  function syncLiveChildren(rootId) {
    for (const agent of ctx.agents.list()) {
      if (agent.id === rootId) continue
      if (agent.session?.header?.origin !== 'subagent') continue
      if (rootIdOfSession(agent.id) !== rootId) continue
      ensureChildMeta(agent, rootId)
    }
  }

  function countActiveChildren(rootId) {
    const active = new Set()
    for (const meta of allMeta.values()) {
      if (meta.rootId !== rootId || isTerminal(meta)) continue
      const agent = ctx.agents.get(meta.id) ?? meta.agent
      if (agent?.status === 'running') active.add(meta.id)
      else if (!agent && meta.external && meta.status === 'running') active.add(meta.id)
    }
    for (const [sessionId, reservation] of creationReservations) {
      if (reservation?.rootId === rootId && sessionId !== rootId && reservation.countsActive !== false) active.add(sessionId)
    }
    for (const agent of ctx.agents.list()) {
      if (agent.id === rootId || agent.session?.header?.origin !== 'subagent') continue
      if (agent.status !== 'running' || rootIdOfSession(agent.id) !== rootId) continue
      const currentMeta = agentMeta.get(agent.id)
      if (currentMeta && isTerminal(currentMeta)) continue
      active.add(agent.id)
    }
    return active.size
  }

  function layerFor(scope, rm) {
    const raw = scope === 'session'
      ? store.sessions[rm.rootId]
      : store.projects[rm.projectKey]
    return layerValue(raw) ?? emptyLayer()
  }

  function resolveEffective(rootId) {
    const rootAgent = ctx.agents.get(rootId)
    const rm = ensureRoot(rootAgent)
    const projectLayer = rm ? layerFor('project', rm) : emptyLayer()
    const sessionLayer = rm ? layerFor('session', rm) : emptyLayer()
    let effective = officialSettings()
    effective = applyLayer(effective, projectLayer, 'project')
    effective = applyLayer(effective, sessionLayer, 'session')
    effective.independent = sessionLayer.enabled || projectLayer.enabled
    effective.enabled = effective.independent
    effective.source = sessionLayer.enabled ? 'session' : projectLayer.enabled ? 'project' : 'official'
    effective.limits.maxDepth = effective.limits.maxDepth ?? null
    effective.limits.maxActive = effective.limits.maxActive ?? null
    effective.limits.maxLaunches = effective.limits.maxLaunches ?? null
    effective.limits.tokenBudget = effective.limits.tokenBudget ?? null
    const ceiling = nativeCeiling()
    const actualLimits = actualLimitsFor(effective, ceiling)
    const actualModels = actualModelsFor(effective, ceiling)
    const capped = {
      maxDepth: effective.limits.maxDepth !== null && ceiling.maxDepth !== null && effective.limits.maxDepth > ceiling.maxDepth,
      maxActive: effective.limits.maxActive !== null && ceiling.maxActive !== null && effective.limits.maxActive > ceiling.maxActive,
      models: Array.isArray(effective.models) && ceiling.modelSelectionEnabled
        && actualModels.length < effective.models.length,
    }
    return {
      effective,
      actualLimits,
      actualModels,
      ceiling,
      capped,
      projectLayer,
      sessionLayer,
      projectPath: rm?.projectPath ?? '(no-project)',
      projectKey: rm?.projectKey ?? '(no-project)',
      rootSessionId: rootId,
      rm,
    }
  }

  async function isRouteAvailable(provider, model, effort, signal) {
    if (!provider || !model) return false
    try {
      const info = await ctx.llm.resolveModelInfo(provider, model, signal)
      if (effort === undefined || effort === null || effort === '') return true
      const efforts = info?.reasoning?.efforts?.map(item => item.id) ?? []
      return efforts.includes(effort)
    } catch { return false }
  }

  async function findFallback(models, signal) {
    for (const entry of models) {
      const efforts = entry.efforts.length === 0 ? [''] : entry.efforts
      for (const effort of efforts) {
        if (await isRouteAvailable(entry.provider, entry.model, effort, signal)) {
          return {
            provider: entry.provider,
            model: entry.model,
            ...(effort === '' ? {} : { reasoningEffort: effort }),
          }
        }
      }
    }
    return undefined
  }

  async function enforceChildModel(agent, effective, signal) {
    const models = effective.models
    if (!Array.isArray(models)) return
    const header = agent.session?.header ?? {}
    let route = routeOf(agent)
    if ((!route.provider || !route.model) && header.parentSession) {
      const parent = ctx.agents.get(header.parentSession)
      if (parent) route = routeOf(parent)
    }
    const entry = models.find(item => item.provider === route.provider && item.model === route.model)
    const allowed = entry !== undefined && effortAllowed(entry, route.effort)
    if (allowed) return
    const available = await isRouteAvailable(route.provider, route.model, route.effort, signal)
    if (disposed || unloading) return
    if (!available) {
      const fallback = await findFallback(models, signal)
      if (disposed || unloading) return
      if (fallback !== undefined) {
        try {
          agent.model.select(fallback)
          const rm = ensureRoot(ctx.agents.get(rootIdOfSession(agent.id)))
          logFor(rm, 'fallback', `Route ${route.provider ?? '?'}/${route.model ?? '?'} unavailable; fell back to ${fallback.provider}/${fallback.model}${fallback.reasoningEffort ? ` (${fallback.reasoningEffort})` : ''}`)
          return
        } catch (error) {
          ctx.logger.warn('subagent-orchestrator: fallback selection failed', error)
        }
      }
    }
    const pool = models.length === 0 ? '(empty pool)' : models.slice(0, 8).map(describeModel).join('; ')
    throw new Error(
      `Subagent Orchestrator: child model route "${route.provider ?? '?'}/${route.model ?? '?'}"`
      + `${route.effort ? ` with effort "${route.effort}"` : ''} is not in the authorized combination pool. `
      + `Authorized: ${pool}. Choose an authorized provider, model and reasoning_effort.`,
    )
  }

  function delegationDenial(rootId, name, agent, args) {
    const rootAgent = ctx.agents.get(rootId)
    const resolved = resolveEffective(rootId)
    const effective = resolved.effective
    const limits = resolved.actualLimits
    const models = resolved.actualModels
    if (!effective.enabled) return undefined
    if (!DELEGATION_TOOLS.has(name)) return undefined
    if (effective.strategy === 1) {
      return `Subagent Orchestrator: delegation is disabled for root session ${rootId}. Do not call ${name}; complete the work directly.`
    }
    const header = agent.session?.header ?? {}
    const depth = Number.isSafeInteger(header.delegationDepth)
      ? header.delegationDepth
      : (Number.isSafeInteger(agent.options?.subagentDepth) ? agent.options.subagentDepth : 0)
    if (limits.maxDepth !== null && depth >= limits.maxDepth) {
      const capNote = resolved.capped.maxDepth ? ' (native ceiling)' : ''
      return `Subagent Orchestrator: delegation depth ${depth} has reached the effective maximum ${limits.maxDepth}${capNote}. Complete the remaining work directly.`
    }
    const live = countActiveChildren(rootId)
    if (limits.maxActive !== null && live >= limits.maxActive) {
      const capNote = resolved.capped.maxActive ? ' (native ceiling)' : ''
      return `Subagent Orchestrator: ${live} subagent(s) are already active; the effective maximum is ${limits.maxActive}${capNote}. Wait for a batch to settle before delegating again.`
    }
    const rm = ensureRoot(rootAgent)
    if (limits.maxLaunches !== null && rm && rm.launches >= limits.maxLaunches) {
      return `Subagent Orchestrator: this root session has launched ${rm.launches} subagent(s); the configured cumulative maximum is ${limits.maxLaunches}.`
    }
    if (limits.tokenBudget !== null && rm && rm.tokens >= limits.tokenBudget) {
      return `Subagent Orchestrator: this root tree has consumed ${rm.tokens} tokens; the configured budget is ${limits.tokenBudget}.`
    }
    if (Array.isArray(models) && (name === 'subagent' || name === 'subagent_fork')) {
      const request = isObject(args) ? args : {}
      const provider = normalizeText(request.provider)
      const model = normalizeText(request.model)
      const effort = request.reasoning_effort === undefined || request.reasoning_effort === ''
        ? ''
        : normalizeText(request.reasoning_effort)
      if (provider || model || effort) {
        if (!provider || !model) {
          return 'Subagent Orchestrator: child model selection requires both provider and model from the authorized pool.'
        }
        const entry = models.find(item => item.provider === provider && item.model === model)
        if (!entry) {
          const capNote = resolved.capped.models ? ' The native model setting further limits this pool.' : ''
          return `Subagent Orchestrator: route "${provider}/${model}" is not in the effective authorized pool. Authorized: ${models.slice(0, 8).map(describeModel).join('; ')}.${capNote}`
        }
        if (!effortAllowed(entry, effort)) {
          const allowedEfforts = entry.efforts.length === 0
            ? 'default only'
            : entry.efforts.map(value => value === '' ? 'default' : value).join(', ')
          return `Subagent Orchestrator: reasoning effort "${effort || 'default'}" is not authorized for ${provider}/${model}. Allowed: ${allowedEfforts}.`
        }
      }
    }
    if (rm && (name === 'subagent' || name === 'subagent_fork' || name === 'spawn_teammate')) {
      rm.delegationIntentAt = now()
    }
    return undefined
  }

  function batchingEnabled(rootId) {
    try {
      const effective = resolveEffective(rootId).effective
      return effective.enabled === true && effective.strategy !== 1
    } catch { return false }
  }

  function currentBatchFor(rm, turn, step) {
    for (const batch of rm.batches.values()) {
      if (batch.turn === turn && batch.step === step && !batch.closed && batch.status !== 'stale') return batch
    }
    return undefined
  }

  function planMemberNames(plan) {
    return [...new Set([
      ...(Array.isArray(plan?.children) ? plan.children : []),
      ...(Array.isArray(plan?.required) ? plan.required : []),
    ].map(normalizeText).filter(Boolean))]
  }

  function mergeExpectedMembers(batch, plan) {
    const names = new Set(planMemberNames(plan))
    for (const child of batch.children ?? []) {
      if (child?.name) names.add(child.name)
      if (child?.label) names.add(child.label)
    }
    batch.expectedMembers = [...names]
  }

  function createBatch(rm, turn, step, plan) {
    const requestedId = normalizeText(plan?.batchId) || undefined
    const existing = requestedId
      ? rm.batches.get(requestedId)
      : currentBatchFor(rm, turn, step)
    if (existing && !existing.closed && existing.status !== 'stale') {
      if (plan) {
        existing.plan = { ...(existing.plan ?? {}), ...plan }
        existing.dependsOn = [...new Set([...(existing.dependsOn ?? []), ...(plan.dependsOn ?? [])])]
        mergeExpectedMembers(existing, plan)
      }
      return existing
    }
    const id = requestedId ?? `batch-${uid().slice(0, 8)}`
    if (rm.batches.has(id)) throw new Error(`batch id "${id}" has already been used`)
    const batch = {
      id,
      rootId: rm.rootId,
      turn,
      step,
      createdAt: now(),
      completedAt: undefined,
      status: 'pending',
      dependsOn: [...new Set(plan?.dependsOn ?? [])],
      plan: plan ?? undefined,
      expectedMembers: planMemberNames(plan),
      membersSealed: false,
      sealedAt: undefined,
      children: [],
      deliveredKeys: [],
      wakeReason: undefined,
      closed: false,
      stale: false,
      lastProgressAt: now(),
      checkDelayMs: WATCH_INITIAL_MS,
      checkTimer: undefined,
      stalledNotified: false,
      dependencyWarningIds: [],
    }
    rm.batches.set(batch.id, batch)
    rm.activePlan = { batchId: batch.id, turn, step, createdAt: now() }
    scheduleBatchCheck(batch)
    logFor(rm, 'batch', `Opened ${batch.id} for turn ${turn}, step ${step}${batch.plan?.name ? ` (${batch.plan.name})` : ''}${batch.dependsOn.length ? ` depends on ${batch.dependsOn.join(', ')}` : ''}`)
    return batch
  }

  function isTerminal(meta) {
    return Boolean(meta && (meta.endedAt !== undefined || meta.assumedTerminal === true || meta.status === 'completed' || meta.status === 'failed' || meta.status === 'aborted'))
  }

  function batchTerminals(batch) {
    return batch.children.filter(isTerminal)
  }

  function batchAllTerminal(batch) {
    if (!batch?.membersSealed) return false
    const expected = batch.expectedMembers ?? []
    const represented = new Set(batch.children.flatMap(meta => [meta.name, meta.label]).filter(Boolean))
    return batch.children.every(isTerminal) && expected.every(name => represented.has(name))
  }

  function batchAllDelivered(batch) {
    return batchAllTerminal(batch) && batch.children.every(meta => batch.deliveredKeys.includes(meta.activationKey))
  }

  function dependenciesReady(batch, rm) {
    if (!Array.isArray(batch.dependsOn) || batch.dependsOn.length === 0) return true
    for (const dependencyId of batch.dependsOn) {
      const dependency = rm.batches.get(dependencyId)
      if (!dependency) {
        if (!batch.dependencyWarningIds?.includes(dependencyId)) {
          batch.dependencyWarningIds ??= []
          batch.dependencyWarningIds.push(dependencyId)
          logFor(rm, 'dependency', `Batch ${batch.id} has an unresolved dependency ${dependencyId}; it will remain blocked until recovery or timeout fallback.`)
        }
        return false
      }
      if (dependency.stale) {
        const warningId = `stale:${dependencyId}`
        if (!batch.dependencyWarningIds?.includes(warningId)) {
          batch.dependencyWarningIds ??= []
          batch.dependencyWarningIds.push(warningId)
          logFor(rm, 'dependency', `Batch ${batch.id} remains blocked because dependency ${dependencyId} was cancelled.`)
        }
        return false
      }
      if (dependency.status !== 'delivered') return false
    }
    return true
  }

  function requiredChildrenMet(batch) {
    const required = Array.isArray(batch.plan?.required) ? batch.plan.required.filter(Boolean) : []
    if (required.length === 0) return batchAllTerminal(batch)
    return required.every(name => {
      const member = batch.children.find(meta => meta.name === name || meta.label === name)
      return isTerminal(member)
    })
  }

  function missingMemberMeta(batch, name) {
    const encoded = encodeURIComponent(name)
    const activationKey = `${batch.id}::not-started::${encoded}`
    return {
      id: `not-started:${batch.id}:${encoded}`,
      activationKey,
      runId: undefined,
      rootId: batch.rootId,
      parentId: batch.rootId,
      depth: 1,
      agent: undefined,
      name,
      label: name,
      status: 'failed',
      model: undefined,
      tokens: 0,
      startedAt: batch.createdAt,
      endedAt: now(),
      deliveredAt: undefined,
      batchId: batch.id,
      settlementSeen: true,
      cachedSettlement: undefined,
      endOutput: [{ type: 'text', text: `Expected member "${name}" did not start before dispatch closed.` }],
      stopReason: 'not-started',
      fullResult: '',
      resultPreview: '',
      resultPath: undefined,
      critical: true,
      assumedTerminal: false,
      synthetic: true,
      external: false,
      workflowChild: false,
    }
  }

  function sealBatchMembership(batch, reason = 'dispatch-closed') {
    if (!batch || batch.membersSealed || batch.closed || batch.stale) return false
    batch.membersSealed = true
    batch.sealedAt = now()
    const represented = new Set(batch.children.flatMap(meta => [meta.name, meta.label]).filter(Boolean))
    for (const name of batch.expectedMembers ?? []) {
      if (represented.has(name)) continue
      batch.children.push(missingMemberMeta(batch, name))
      represented.add(name)
    }
    noteBatchProgress(batch)
    const rm = rootMeta.get(batch.rootId)
    if (rm) {
      logFor(rm, 'batch', `Sealed membership for ${batch.id} (${reason}); ${batch.children.length} member(s) accounted for.`)
      saveCheckpoint(rm)
    }
    return true
  }

  function shouldWakeBatch(batch, reason) {
    if (batch.closed || batch.stale) return false
    const terminals = batchTerminals(batch)
    if (terminals.length === 0) return false
    if (reason === 'critical') return terminals.some(meta => meta.critical || (meta.stopReason && meta.stopReason !== 'completed'))
    if (reason === 'stalled' || reason === 'timeout' || reason === 'plugin-unload' || reason === 'config-disabled') return true
    const wakeOn = batch.plan?.wakeOn ?? 'all'
    if (wakeOn === 'first_result' || wakeOn === 'any') return true
    if (wakeOn === 'first_error') {
      return terminals.some(meta => meta.stopReason !== undefined && meta.stopReason !== 'completed')
    }
    if (wakeOn === 'required') return requiredChildrenMet(batch)
    return batchAllTerminal(batch)
  }

  function bypassesDependencyBarrier(reason) {
    return ['critical', 'stalled', 'timeout', 'plugin-unload', 'config-disabled'].includes(reason)
  }

  function settlementText(meta) {
    if (meta.cachedSettlement) {
      const content = meta.cachedSettlement.content ?? []
      const text = content.filter(block => block?.type === 'text').map(block => block.text).join('\n')
      if (text) return text
    }
    if (meta.endOutput) {
      const text = meta.endOutput.filter(block => block?.type === 'text').map(block => block.text).join('\n')
      if (text) return text
    }
    if (meta.resultPath && fs.existsSync(meta.resultPath)) {
      try { return fs.readFileSync(meta.resultPath, 'utf8') } catch { /* result file may be unavailable */ }
    }
    return ''
  }

  function monitoringEnabled(rootId) {
    try { return resolveEffective(rootId).effective.enabled === true } catch { return false }
  }

  function retainFullResult(meta, text) {
    if (!meta || !text) return
    if (!monitoringEnabled(meta.rootId)) return
    try {
      fs.mkdirSync(resultDir(), { recursive: true })
      const identity = meta.activationKey ?? activationKeyFor(meta.id, meta.runId)
      const filename = `${createHash('sha256').update(identity).digest('hex')}.txt`
      const file = path.join(resultDir(), filename)
      fs.writeFileSync(file, text, 'utf8')
      meta.resultPath = file
    } catch (error) {
      ctx.logger.warn('subagent-orchestrator: could not retain full subagent result', error)
    }
  }

  function batchSummaryText(batch, metas) {
    const list = metas.filter(meta => meta && isTerminal(meta))
    if (list.length === 0) return ''
    const lines = []
    lines.push(`[batch] ${list.length} subagent result${list.length === 1 ? '' : 's'} from ${batch.id} (turn ${batch.turn}, step ${batch.step}).`)
    if (batch.plan?.name) lines.push(`Plan: ${batch.plan.name}`)
    if (batch.dependsOn?.length) lines.push(`Dependencies: ${batch.dependsOn.join(', ')}`)
    if (!batch.membersSealed) lines.push('Dispatch is still open; this is a partial result, not batch completion.')
    for (const meta of list) {
      const duration = formatDuration((meta.endedAt ?? now()) - meta.startedAt)
      const model = meta.model?.provider && meta.model?.model
        ? `${meta.model.provider}/${meta.model.model}${meta.model.effort ? ` (${meta.model.effort})` : ''}`
        : 'inherited route'
      lines.push(`\n### ${meta.name} — ${meta.stopReason ?? meta.status} · ${model} · ${meta.tokens} tokens · ${duration}`)
      if (meta.recoveredFromSessionLog) lines.push('[Reconstructed from committed local session events; this is not a replay of the original subagent/end event.]')
      const text = clampText(settlementText(meta), 1800)
      if (text) lines.push(text)
      else if (meta.stopReason === 'not-started') lines.push(`Expected member "${meta.name}" was not started before dispatch closed.`)
      else if (meta.stopReason === 'error') lines.push('The child failed before producing a closing message.')
      else lines.push('No closing text was reported.')
      lines.push(meta.resultPath
        ? `Full result: ${meta.resultPath}`
        : `Full result: ${meta.resultPreview ? 'available in the Subagent tab' : 'not retained'}.`)
    }
    return lines.join('\n')
  }

  function sealBatchIfExpectedStarted(batch) {
    if (!batch || batch.membersSealed || batch.expectedMembers?.length === 0) return false
    const represented = new Set(batch.children.flatMap(meta => [meta.name, meta.label]).filter(Boolean))
    if (!(batch.expectedMembers ?? []).every(name => represented.has(name))) return false
    return sealBatchMembership(batch, 'all-declared-members-started')
  }

  function scheduleDeliveryTimer(rm, delay = DELIVERY_DEBOUNCE_MS) {
    if (rm.deliveryTimer !== undefined) return
    rm.deliveryTimer = later(() => {
      rm.deliveryTimer = undefined
      void deliverPending(rm)
    }, delay)
  }

  function deliveryIdFor(item) {
    const identity = [item.batchId, item.kind, ...(item.activationKeys ?? []), item.resultRevision ?? '', item.reason ?? '', item.kind === 'status' ? item.createdAt ?? '' : ''].join('\0')
    return `sao-${createHash('sha256').update(identity).digest('hex').slice(0, 32)}`
  }

  function queueBatchDelivery(batch, reason) {
    const rm = rootMeta.get(batch.rootId)
    if (!rm || batch.closed || batch.stale) return
    if (!bypassesDependencyBarrier(reason) && !dependenciesReady(batch, rm)) {
      logFor(rm, 'dependency', `Batch ${batch.id} is waiting for ${batch.dependsOn.join(', ')} before delivery.`)
      return
    }
    const undelivered = batchTerminals(batch).filter(meta => !batch.deliveredKeys.includes(meta.activationKey))
    if (undelivered.length === 0) {
      if (batchAllDelivered(batch)) closeBatch(batch, 'delivered')
      return
    }
    const queued = new Set(rm.pendingDeliveries.flatMap(item => item.activationKeys ?? []))
    const fresh = undelivered.filter(meta => !queued.has(meta.activationKey))
    const bypass = bypassesDependencyBarrier(reason)
    if (bypass) {
      for (const item of rm.pendingDeliveries) {
        if (item.batchId !== batch.id || item.kind !== 'results') continue
        item.bypassDependencies = true
        item.reason = reason
        item.text = batchSummaryText(batch, batchTerminals(batch).filter(meta => !(batch.deliveredKeys ?? []).includes(meta.activationKey) && (item.activationKeys ?? []).includes(meta.activationKey))) || item.text
      }
    }
    if (fresh.length === 0) {
      if (bypass) {
        batch.wakeReason = reason
        persistPending(rm)
        scheduleDeliveryTimer(rm)
      }
      return
    }
    const activationKeys = fresh.map(meta => meta.activationKey)
    const item = {
      batchId: batch.id,
      turn: batch.turn,
      activationKeys,
      resultRevision: fresh.map(meta => `${meta.activationKey}:${meta.resultRevision ?? 0}`).join('|'),
      text: batchSummaryText(batch, fresh),
      createdAt: now(),
      attempts: 0,
      kind: 'results',
      reason,
      bypassDependencies: bypass,
    }
    if (!item.text) return
    item.deliveryId = deliveryIdFor(item)
    batch.wakeReason = reason
    batch.status = 'partial'
    rm.pendingDeliveries.push(item)
    persistPending(rm)
    scheduleDeliveryTimer(rm)
  }

  function queueStatusNotice(batch, text, reason) {
    const rm = rootMeta.get(batch.rootId)
    if (!rm || batch.closed || batch.stale || !text) return
    const duplicate = rm.pendingDeliveries.some(item => item.batchId === batch.id && item.kind === 'status' && item.reason === reason)
    if (duplicate) return
    const item = {
      batchId: batch.id,
      turn: batch.turn,
      activationKeys: [],
      text,
      createdAt: now(),
      attempts: 0,
      kind: 'status',
      reason,
      bypassDependencies: true,
    }
    item.deliveryId = deliveryIdFor(item)
    rm.pendingDeliveries.push(item)
    batch.wakeReason = reason
    persistPending(rm)
    scheduleDeliveryTimer(rm)
  }

  function closeBatch(batch, status) {
    if (batch.closed) return false
    if (status === 'delivered' && !batchAllDelivered(batch)) return false
    batch.closed = true
    batch.status = status
    batch.completedAt = now()
    if (batch.checkTimer) { batch.checkTimer(); batch.checkTimer = undefined }
    const rm = rootMeta.get(batch.rootId)
    if (rm?.activePlan?.batchId === batch.id) rm.activePlan = undefined
    if (rm) {
      saveCheckpoint(rm)
      logFor(rm, 'batch', `Closed ${batch.id} as ${status}.`)
      releaseDependents(rm, batch.id)
    }
    return true
  }

  function finalizeBatchAfterDelivery(batch) {
    if (batch.closed || batch.stale) return
    const rm = rootMeta.get(batch.rootId)
    if (!rm) return
    if (batchAllDelivered(batch)) {
      closeBatch(batch, 'delivered')
      return
    }
    if (batchAllTerminal(batch)) {
      batch.status = 'partial'
      queueBatchDelivery(batch, 'undelivered-remain')
    } else {
      batch.status = 'partial'
    }
    releaseDependents(rm, batch.id)
  }

  function releaseDependents(rm, dependencyId) {
    for (const batch of rm.batches.values()) {
      if (batch.closed || batch.stale) continue
      if (!Array.isArray(batch.dependsOn) || !batch.dependsOn.includes(dependencyId)) continue
      if (!dependenciesReady(batch, rm)) continue
      maybeFlushBatch(batch, 'dependency-ready')
      if (rm.pendingDeliveries.some(item => item.batchId === batch.id)) {
        if (rm.deliveryTimer) { rm.deliveryTimer(); rm.deliveryTimer = undefined }
        scheduleDeliveryTimer(rm, 0)
      }
    }
  }

  function maybeFlushBatch(batch, reason) {
    const rm = rootMeta.get(batch.rootId)
    if (!rm || batch.closed || batch.stale) return
    if (!bypassesDependencyBarrier(reason) && !dependenciesReady(batch, rm)) return
    if (!shouldWakeBatch(batch, reason)) return
    queueBatchDelivery(batch, reason)
    if (batchAllDelivered(batch)) closeBatch(batch, 'delivered')
  }

  function markStaleBatchesForTurn(rm, turn, reason) {
    if (!Number.isSafeInteger(turn)) return
    rm.cancelledTurns.add(turn)
    for (const batch of rm.batches.values()) {
      if (batch.turn !== turn || batch.closed || batch.stale) continue
      batch.stale = true
      batch.status = 'stale'
      batch.wakeReason = reason
      if (batch.checkTimer) { batch.checkTimer(); batch.checkTimer = undefined }
      logFor(rm, 'cancel', `Batch ${batch.id} marked stale after turn ${turn} ended with ${reason}.`)
    }
    rm.pendingDeliveries = rm.pendingDeliveries.filter(item => {
      const batch = rm.batches.get(item.batchId)
      return batch?.turn !== turn
    })
    persistPending(rm)
    saveCheckpoint(rm)
  }

  function cancelChildrenForTurn(rm, turn) {
    if (!Number.isSafeInteger(turn)) return
    const root = ctx.agents.get(rm.rootId)
    if (!root) return
    const interrupted = new Set()
    const requestInterrupt = (sessionId, name) => {
      if (!sessionId) return false
      if (interrupted.has(sessionId)) return true
      try {
        ctx.subagents.interrupt(sessionId, { kind: 'ancestor', agent: root })
        interrupted.add(sessionId)
        logFor(rm, 'cancel', `Requested native interruption of ${name} after root turn ${turn} was cancelled.`)
        return true
      } catch (error) {
        logFor(rm, 'cancel-error', `Could not interrupt ${name}: ${error instanceof Error ? error.message : String(error)}`)
        return false
      }
    }
    for (const meta of allMeta.values()) {
      if (meta.rootId !== rm.rootId || !meta.id || isTerminal(meta)) continue
      const batch = meta.batchId ? rm.batches.get(meta.batchId) : undefined
      if (batch && batch.turn !== turn) continue
      if (!batch && (meta.creationTurn ?? meta.startedTurn) !== turn) continue
      meta.cancelledByTurn = true
      let reservation = creationReservations.get(meta.id)
      if (!reservation) {
        reservation = {
          rootId: rm.rootId,
          turn,
          sessionStartSeq: meta.sessionStartSeq,
          runId: meta.runId,
          tokens: new Set(),
          accepted: true,
          cancelRequested: meta.cancelRequested === true,
          cancelledByTurn: true,
          countedLaunch: meta.countedLaunch === true,
          countsActive: false,
          disposed: false,
          reinterruptRequired: meta.reinterruptRequired === true,
        }
        creationReservations.set(meta.id, reservation)
      }
      if (reservation.rootId === rm.rootId && reservation.turn === turn) reservation.cancelledByTurn = true
      if (requestInterrupt(meta.id, meta.name)) {
        meta.cancelRequested = true
        meta.reinterruptRequired = false
        if (reservation.rootId === rm.rootId && reservation.turn === turn) {
          reservation.cancelRequested = true
          reservation.reinterruptRequired = false
        }
      } else {
        meta.reinterruptRequired = true
        if (reservation.rootId === rm.rootId && reservation.turn === turn) reservation.reinterruptRequired = true
      }
    }
    for (const [sessionId, reservation] of creationReservations) {
      if (reservation?.rootId !== rm.rootId || reservation.turn !== turn) continue
      reservation.cancelledByTurn = true
      if (requestInterrupt(sessionId, `session ${sessionId}`)) {
        reservation.cancelRequested = true
        reservation.reinterruptRequired = false
      } else reservation.reinterruptRequired = true
    }
  }

  function serializableMeta(meta) {
    return {
      activationKey: meta.activationKey,
      id: meta.id,
      runId: meta.runId,
      rootId: meta.rootId,
      parentId: meta.parentId,
      depth: meta.depth,
      name: meta.name,
      label: meta.label,
      status: meta.status,
      model: meta.model,
      tokens: meta.tokens,
      startedAt: meta.startedAt,
      startedTurn: meta.startedTurn,
      creationTurn: meta.creationTurn,
      sessionStartSeq: meta.sessionStartSeq,
      cancelRequested: meta.cancelRequested === true,
      cancelledByTurn: meta.cancelledByTurn === true,
      reinterruptRequired: meta.reinterruptRequired === true,
      disposedPending: meta.disposedPending === true,
      endedAt: meta.endedAt,
      deliveredAt: meta.deliveredAt,
      batchId: meta.batchId,
      settlementSeen: meta.settlementSeen,
      stopReason: meta.stopReason,
      resultPath: meta.resultPath,
      resultPreview: meta.resultPreview,
      critical: meta.critical,
      resultRevision: meta.resultRevision ?? 0,
      assumedTerminal: meta.assumedTerminal,
      recoveredFromSessionLog: meta.recoveredFromSessionLog === true,
      synthetic: meta.synthetic === true,
      workflowChild: meta.workflowChild === true,
      external: meta.external === true,
      countedLaunch: meta.countedLaunch === true,
    }
  }

  function checkpointDocument(rm) {
    return {
      format: 'subagent-orchestrator-checkpoint',
      version: 5,
      rootId: rm.rootId,
      updatedAt: now(),
      currentTurn: rm.currentTurn,
      currentStep: rm.currentStep,
      status: rm.status,
      tokens: rm.tokens,
      launches: rm.launches,
      resetLaunchesOnNextUser: rm.resetLaunchesOnNextUser === true,
      cancelledTurns: [...rm.cancelledTurns],
      // Keep unclosed cancellation mappings: agent/disposed is not terminal for a later start; only a matching run end safely releases one.
      creationReservations: [...creationReservations.entries()]
        .filter(([, reservation]) => reservation?.rootId === rm.rootId)
        .map(([sessionId, reservation]) => ({
          sessionId,
          turn: reservation.turn,
          sessionStartSeq: reservation.sessionStartSeq,
          runId: reservation.runId,
          cancelRequested: reservation.cancelRequested === true,
          cancelledByTurn: reservation.cancelledByTurn === true,
          countedLaunch: reservation.countedLaunch === true,
          countsActive: reservation.countsActive !== false,
          disposed: reservation.disposed === true,
          reinterruptRequired: reservation.reinterruptRequired === true,
        })),
      cancellationTombstones: [...cancellationTombstones.values()]
        .filter(tombstone => tombstone?.rootId === rm.rootId)
        .map(tombstone => ({ ...tombstone })),
      pendingDeliveries: rm.pendingDeliveries.map(item => ({ ...item, activationKeys: [...(item.activationKeys ?? [])] })),
      batches: [...rm.batches.values()].map(batch => ({
        id: batch.id,
        turn: batch.turn,
        step: batch.step,
        createdAt: batch.createdAt,
        completedAt: batch.completedAt,
        status: batch.status,
        closed: batch.closed,
        stale: batch.stale,
        dependsOn: batch.dependsOn,
        plan: batch.plan,
        expectedMembers: batch.expectedMembers ?? [],
        membersSealed: batch.membersSealed === true,
        sealedAt: batch.sealedAt,
        deliveredKeys: [...batch.deliveredKeys],
        wakeReason: batch.wakeReason,
        lastProgressAt: batch.lastProgressAt,
        checkDelayMs: batch.checkDelayMs,
        stalledNotified: batch.stalledNotified === true,
        dependencyWarningIds: [...(batch.dependencyWarningIds ?? [])],
        children: batch.children.map(serializableMeta),
      })),
      log: rm.log.slice(-LOG_LIMIT),
    }
  }

  function restoreRootState(rm) {
    if (rm.checkpointRestored) return
    rm.checkpointRestored = true
    try {
      const file = checkpointPath(rm.rootId)
      if (fs.existsSync(file)) {
        const document = JSON.parse(fs.readFileSync(file, 'utf8'))
        if (document?.format === 'subagent-orchestrator-checkpoint' && Array.isArray(document.batches)) {
          rm.currentTurn = Number.isSafeInteger(document.currentTurn) ? document.currentTurn : rm.currentTurn
          rm.currentStep = Number.isSafeInteger(document.currentStep) ? document.currentStep : rm.currentStep
          rm.status = document.status ?? rm.status
          rm.tokens = Math.max(rm.tokens ?? 0, Number(document.tokens) || 0)
          rm.launches = Math.max(rm.launches ?? 0, Number(document.launches) || 0)
          rm.resetLaunchesOnNextUser = document.resetLaunchesOnNextUser === true
          rm.cancelledTurns = new Set(Array.isArray(document.cancelledTurns) ? document.cancelledTurns : [])
          rm.log = Array.isArray(document.log) ? document.log.slice(-LOG_LIMIT) : rm.log
          for (const savedReservation of Array.isArray(document.creationReservations) ? document.creationReservations : []) {
            const sessionId = safeString(savedReservation?.sessionId)
            const child = ctx.agents.get(sessionId)
            if (!sessionId || !Number.isSafeInteger(savedReservation.turn)) continue
            if (child && rootIdOfSession(sessionId) !== rm.rootId) continue
            const cancelledByTurn = savedReservation.cancelledByTurn === true || rm.cancelledTurns.has(savedReservation.turn)
            const cancelRequested = savedReservation.cancelRequested === true
            creationReservations.set(sessionId, {
              rootId: rm.rootId,
              turn: savedReservation.turn,
              sessionStartSeq: Number.isSafeInteger(savedReservation.sessionStartSeq) ? savedReservation.sessionStartSeq : (child ? sessionEventCursor(child.session) : undefined),
              runId: safeString(savedReservation.runId) || undefined,
              tokens: new Set(),
              accepted: true,
              cancelRequested,
              cancelledByTurn,
              // Legacy v3 reservations may already be counted, so prefer a conservative no-duplicate default.
              countedLaunch: typeof savedReservation.countedLaunch === 'boolean' ? savedReservation.countedLaunch : document.version < 4,
              countsActive: Boolean(child) && savedReservation.countsActive !== false,
              disposed: savedReservation.disposed === true || !child,
              reinterruptRequired: savedReservation.reinterruptRequired === true || (cancelledByTurn && !cancelRequested) || (cancelRequested && !child),
            })
          }
          for (const savedTombstone of Array.isArray(document.cancellationTombstones) ? document.cancellationTombstones : []) {
            const sessionId = safeString(savedTombstone?.sessionId)
            const runId = safeString(savedTombstone?.runId)
            if (!sessionId || !runId || !Number.isSafeInteger(savedTombstone.turn)) continue
            if (savedTombstone.rootId && savedTombstone.rootId !== rm.rootId) continue
            cancellationTombstones.set(cancellationKeyFor(sessionId, runId), {
              rootId: rm.rootId,
              sessionId,
              runId,
              turn: savedTombstone.turn,
              cancelledByTurn: savedTombstone.cancelledByTurn === true || rm.cancelledTurns.has(savedTombstone.turn),
              cancelRequested: savedTombstone.cancelRequested === true,
              countedLaunch: savedTombstone.countedLaunch === true,
              reinterruptRequired: savedTombstone.reinterruptRequired === true || (rm.cancelledTurns.has(savedTombstone.turn) && savedTombstone.cancelRequested !== true),
              disposed: savedTombstone.disposed === true,
            })
          }
          // Prefer the pending journal over checkpoint copies if they differ after a crash.
          hydratePending(rm)
          if (Array.isArray(document.pendingDeliveries)) mergePendingItems(rm, document.pendingDeliveries)
          for (const saved of document.batches) {
            if (!saved?.id || rm.batches.has(saved.id)) continue
            const batch = {
              id: saved.id,
              rootId: rm.rootId,
              turn: saved.turn ?? 0,
              step: saved.step ?? 0,
              createdAt: saved.createdAt ?? now(),
              completedAt: saved.completedAt,
              status: saved.status ?? 'pending',
              dependsOn: Array.isArray(saved.dependsOn) ? [...saved.dependsOn] : [],
              plan: saved.plan,
              expectedMembers: Array.isArray(saved.expectedMembers) ? [...saved.expectedMembers] : planMemberNames(saved.plan),
              membersSealed: saved.membersSealed === true || saved.closed === true,
              sealedAt: saved.sealedAt,
              children: [],
              deliveredKeys: Array.isArray(saved.deliveredKeys) ? [...saved.deliveredKeys] : [],
              wakeReason: saved.wakeReason,
              closed: saved.closed === true,
              stale: saved.stale === true,
              lastProgressAt: saved.lastProgressAt ?? saved.createdAt ?? now(),
              checkDelayMs: saved.checkDelayMs ?? WATCH_INITIAL_MS,
              checkTimer: undefined,
              stalledNotified: saved.stalledNotified === true,
              dependencyWarningIds: Array.isArray(saved.dependencyWarningIds) ? [...saved.dependencyWarningIds] : [],
            }
            for (const savedMeta of Array.isArray(saved.children) ? saved.children : []) {
              if (!savedMeta?.activationKey || !savedMeta.id) continue
              const agent = savedMeta.synthetic ? undefined : ctx.agents.get(savedMeta.id)
              const meta = {
                ...savedMeta,
                rootId: rm.rootId,
                agent,
                endOutput: undefined,
                cachedSettlement: undefined,
                fullResult: '',
              }
              if (meta.resultPath && fs.existsSync(meta.resultPath)) {
                try {
                  const text = fs.readFileSync(meta.resultPath, 'utf8')
                  meta.fullResult = text
                  meta.endOutput = [{ type: 'text', text }]
                  meta.resultPreview = meta.resultPreview || clampText(text, 600)
                } catch { /* keep the recorded result path */ }
              }
              batch.children.push(meta)
              allMeta.set(meta.activationKey, meta)
              if (!meta.synthetic) {
                if (meta.runId !== undefined) runMeta.set(meta.runId, meta)
                if (agent) agentMeta.set(meta.id, meta)
                rootBySession.set(meta.id, rm.rootId)
              }
            }
            rm.batches.set(batch.id, batch)
            if (!batch.closed && !batch.stale) {
              rm.activePlan ??= { batchId: batch.id, turn: batch.turn, step: batch.step, createdAt: batch.createdAt }
            }
          }
          for (const batch of rm.batches.values()) {
            if (batch.closed || batch.stale) continue
            if (rm.status !== 'running' && Number.isSafeInteger(rm.currentTurn) && batch.turn <= rm.currentTurn) {
              sealBatchMembership(batch, 'recovered-idle-root')
              maybeFlushBatch(batch, 'members-sealed')
              if (batchAllDelivered(batch)) closeBatch(batch, 'delivered')
            }
            if (!batch.closed && !batch.stale) scheduleBatchCheck(batch)
          }
        }
      }
    } catch (error) {
      ctx.logger.warn('subagent-orchestrator: could not restore checkpoint', error)
    }
    hydratePending(rm)
  }

  function saveCheckpoint(rm) {
    if (!rm) return
    if (!monitoringEnabled(rm.rootId)) return
    try {
      writeJsonFile(checkpointPath(rm.rootId), checkpointDocument(rm))
      rm.checkpointAt = now()
    } catch (error) {
      ctx.logger.warn('subagent-orchestrator: could not write checkpoint', error)
    }
  }

  function mergePendingItems(rm, items) {
    if (!Array.isArray(items)) return
    const ids = new Set(rm.pendingDeliveries.map(item => item.deliveryId).filter(Boolean))
    const keys = new Set(rm.pendingDeliveries.flatMap(item => item.activationKeys ?? []))
    for (const source of items) {
      if (!source?.text) continue
      const item = { ...source, activationKeys: Array.isArray(source.activationKeys) ? [...source.activationKeys] : [] }
      item.deliveryId ||= deliveryIdFor(item)
      if (ids.has(item.deliveryId)) continue
      if (item.activationKeys.length && item.activationKeys.every(key => keys.has(key))) continue
      rm.pendingDeliveries.push(item)
      ids.add(item.deliveryId)
      for (const key of item.activationKeys) keys.add(key)
    }
  }

  function hydratePending(rm) {
    if (rm.pendingHydrated) return
    rm.pendingHydrated = true
    try {
      const file = pendingPath(rm.rootId)
      if (!fs.existsSync(file)) return
      const document = JSON.parse(fs.readFileSync(file, 'utf8'))
      if (document?.rootId && document.rootId !== rm.rootId) throw new Error('pending file root id does not match')
      mergePendingItems(rm, document.items)
    } catch (error) {
      ctx.logger.warn('subagent-orchestrator: could not hydrate pending results', error)
    }
  }

  function pendingItemsForRoot(rm) {
    hydratePending(rm)
    return rm.pendingDeliveries.map(item => ({ ...item, activationKeys: [...(item.activationKeys ?? [])] }))
  }

  function persistPending(rm, items = pendingItemsForRoot(rm)) {
    if (!rm) return
    if (!rm.pendingHydrated) hydratePending(rm)
    try {
      const current = Array.isArray(items) ? items : []
      if (current.length === 0) {
        try { fs.unlinkSync(pendingPath(rm.rootId)) } catch { /* absent */ }
        return
      }
      writeJsonFile(pendingPath(rm.rootId), {
        format: 'subagent-orchestrator-pending',
        version: 2,
        rootId: rm.rootId,
        updatedAt: now(),
        items: current,
      })
    } catch (error) {
      ctx.logger.warn('subagent-orchestrator: could not persist pending results', error)
    }
  }

  function markItemsDelivered(rm, items) {
    for (const item of items) {
      if (!item?.activationKeys?.length) continue
      const batch = rm.batches.get(item.batchId)
      if (!batch) continue
      for (const key of item.activationKeys) {
        const meta = allMeta.get(key)
        if (meta) meta.deliveredAt = now()
        if (!batch.deliveredKeys.includes(key)) batch.deliveredKeys.push(key)
      }
    }
    for (const item of items) {
      const batch = rm.batches.get(item.batchId)
      if (batch) finalizeBatchAfterDelivery(batch)
    }
  }

  async function deliverItems(rm, items, reason) {
    const fresh = items.filter(item => item?.text)
    if (fresh.length === 0) return true
    for (let index = 0; index < fresh.length; index += 1) {
      const item = fresh[index]
      const root = ctx.agents.get(rm.rootId)
      if (!root) {
        mergePendingItems(rm, fresh.slice(index))
        persistPending(rm)
        logFor(rm, 'wake', `Root session is not live; ${fresh.length - index} result item(s) retained on disk for recovery.`)
        return false
      }
      const batch = rm.batches.get(item.batchId)
      if (batch && (batch.stale || rm.cancelledTurns.has(batch.turn))) {
        logFor(rm, 'wake', `Dropped stale batch item ${item.batchId} after turn cancellation.`)
        continue
      }
      if (batch && !item.bypassDependencies && !dependenciesReady(batch, rm)) {
        mergePendingItems(rm, [item, ...fresh.slice(index + 1)])
        persistPending(rm)
        logFor(rm, 'dependency', `Held delivery ${item.deliveryId} until dependencies for ${batch.id} are satisfied.`)
        return false
      }
      item.deliveryId ||= deliveryIdFor(item)
      const message = {
        id: item.deliveryId,
        role: 'user',
        content: [{ type: 'text', text: item.text }],
        source: {
          kind: 'subagent-settled',
          form: 'notice',
          summary: `[batch] ${item.kind === 'status' ? 'subagent scheduling status' : 'subagent result'} ready`,
          stopReason: 'completed',
          senderSessionId: rm.rootId,
        },
      }
      try {
        if (root.status === 'running') await Promise.resolve(root.steer(message))
        else await Promise.resolve(root.followup(message))
        markItemsDelivered(rm, [item])
        rm.pendingDeliveries = rm.pendingDeliveries.filter(queued => queued.deliveryId !== item.deliveryId)
        rm.lastWakeReason = reason
        rm.lastWakeAt = now()
        logFor(rm, 'wake', `Accepted delivery ${item.deliveryId} (${item.reason ?? reason}) via ${root.status === 'running' ? 'steer' : 'follow-up'}.`)
        persistPending(rm)
        saveCheckpoint(rm)
      } catch (error) {
        const retry = { ...item, attempts: (item.attempts ?? 0) + 1 }
        mergePendingItems(rm, [retry, ...fresh.slice(index + 1)])
        persistPending(rm)
        logFor(rm, 'wake-error', `Delivery ${item.deliveryId} failed: ${error instanceof Error ? error.message : String(error)}; retained for retry.`)
        if (rm.deliveryTimer === undefined) {
          const delay = Math.min(30_000, 1200 * (2 ** Math.min(4, Math.max(0, retry.attempts ?? 1))))
          scheduleDeliveryTimer(rm, delay)
        }
        return false
      }
    }
    return true
  }

  async function deliverPending(rm) {
    if (!rm || (disposed && !rm.flushing)) return false
    if (rm.delivering) {
      rm.deliveryRequested = true
      return false
    }
    rm.delivering = true
    let didWork = false
    try {
      do {
        rm.deliveryRequested = false
        const items = rm.pendingDeliveries.splice(0)
        if (items.length === 0) break
        const fresh = []
        const blocked = []
        for (const item of items) {
          const batch = rm.batches.get(item.batchId)
          if (batch?.stale || rm.cancelledTurns.has(item.turn ?? batch?.turn)) {
            if (batch && !batch.closed) {
              batch.stale = true
              batch.status = 'stale'
              if (batch.checkTimer) { batch.checkTimer(); batch.checkTimer = undefined }
            }
            logFor(rm, 'wake', `Dropped stale batch item ${item.batchId} after turn cancellation.`)
            continue
          }
          if (batch && !item.bypassDependencies && !dependenciesReady(batch, rm)) blocked.push(item)
          else fresh.push(item)
        }
        if (blocked.length) mergePendingItems(rm, blocked)
        if (fresh.length === 0) {
          persistPending(rm)
          break
        }
        didWork = true
        const reason = fresh.map(item => item.reason ?? rm.batches.get(item.batchId)?.wakeReason).find(Boolean) ?? 'batch-complete'
        const success = await deliverItems(rm, fresh, reason)
        if (!success) break
      } while (rm.deliveryRequested || rm.pendingDeliveries.length > 0)
    } finally {
      rm.delivering = false
      persistPending(rm)
      if (rm.pendingDeliveries.length > 0 && rm.deliveryTimer === undefined && !disposed) {
        scheduleDeliveryTimer(rm, WATCH_MAX_MS)
      }
    }
    return didWork
  }

  function queueTerminalResultsForFlush(rm, reason) {
    hydratePending(rm)
    for (const batch of rm.batches.values()) {
      if (batch.closed || batch.stale || rm.cancelledTurns.has(batch.turn)) continue
      queueBatchDelivery(batch, reason)
    }
    persistPending(rm)
  }

  async function flushRootPending(rm, reason) {
    if (!rm) return
    rm.flushing = true
    try {
      queueTerminalResultsForFlush(rm, reason)
      if (rm.deliveryTimer) { rm.deliveryTimer(); rm.deliveryTimer = undefined }
      const root = ctx.agents.get(rm.rootId)
      if (!root) {
        persistPending(rm)
        logFor(rm, 'flush', `Retained ${rm.pendingDeliveries.length} undelivered item(s) before ${reason}; root is offline.`)
        return
      }
      for (let pass = 0; pass < 6 && rm.pendingDeliveries.length > 0; pass += 1) {
        const before = rm.pendingDeliveries.length
        await deliverPending(rm)
        if (rm.pendingDeliveries.length >= before) break
      }
    } finally {
      rm.flushing = false
      persistPending(rm)
    }
  }

  async function flushAllPending(reason) {
    for (const rm of rootMeta.values()) {
      if (rm.status !== 'running') sealBatchesForTurn(rm.rootId, rm.currentTurn ?? 0, 'plugin-unload-idle-root')
      await flushRootPending(rm, reason)
    }
  }

  function liveSessionEvents(sessionId) {
    let agent
    try { agent = ctx.agents.get(sessionId) } catch {
      return { events: [], source: 'agent-registry-unreadable', resident: true }
    }
    if (!agent) return undefined
    try {
      const events = agent.session?.snapshotEvents?.()
      return { events: Array.isArray(events) ? events : [], source: 'live-session', resident: true }
    } catch {
      // Residency is authoritative even when snapshotting fails; never fall through to raw recovery.
      return { events: [], source: 'live-session-unreadable', resident: true }
    }
  }

  async function childSessionEvents(meta) {
    const live = liveSessionEvents(meta.id)
    if (live) return live
    let persistence
    try { persistence = ctx.get('sessionPersistence') } catch { persistence = undefined }
    if (!persistence?.open) return undefined
    const controller = new AbortController()
    const handle = await persistence.open(meta.id, 'read', { signal: controller.signal })
    try {
      const snapshot = await handle.read(0, undefined, { signal: controller.signal })
      return { events: snapshot?.events ?? [], source: 'durable-session-log' }
    } finally {
      await handle.close()
    }
  }

  function seqFilteredEvents(events, startSeq, endExclusive) {
    const hasSeq = events.some(event => Number.isSafeInteger(event?.seq))
    const selected = hasSeq
      ? events.filter(event => Number.isSafeInteger(event?.seq) && event.seq >= startSeq && (endExclusive === undefined || event.seq < endExclusive))
      : events.slice(startSeq, endExclusive)
    return selected
  }

  async function recoverMissedEndEvents(rm) {
    if (!rm || disposed) return
    const candidates = [...allMeta.values()].filter(meta =>
      meta.rootId === rm.rootId && (!isTerminal(meta) || meta.assumedTerminal === true) && !meta.recoveredFromSessionLog && !meta.external && !meta.synthetic &&
      meta.runId !== undefined && Number.isSafeInteger(meta.sessionStartSeq))
    for (const meta of candidates) {
      if (disposed || (isTerminal(meta) && meta.assumedTerminal !== true) || meta.recoveredFromSessionLog) continue
      let snapshot
      try { snapshot = await childSessionEvents(meta) } catch (error) {
        logFor(rm, 'recovery-warning', `Could not read local session events for ${meta.name}: ${error instanceof Error ? error.message : String(error)}`)
        continue
      }
      if (disposed || (isTerminal(meta) && meta.assumedTerminal !== true) || meta.recoveredFromSessionLog || !snapshot || !Array.isArray(snapshot.events)) continue
      if (snapshot.resident) {
        logFor(rm, 'recovery-skip', `Skipped ${meta.name} session-log recovery while its Agent is resident or registry state is unreadable; turn/end alone does not prove subagent activation completion.`)
        continue
      }
      const laterStarts = [...allMeta.values()]
        .filter(candidate => candidate.rootId === meta.rootId && candidate.id === meta.id && candidate.activationKey !== meta.activationKey && Number.isSafeInteger(candidate.sessionStartSeq) && candidate.sessionStartSeq > meta.sessionStartSeq)
        .map(candidate => candidate.sessionStartSeq)
      const endExclusive = laterStarts.length ? Math.min(...laterStarts) : undefined
      const suffix = seqFilteredEvents(snapshot.events, meta.sessionStartSeq, endExclusive)
      const turnEnds = suffix.filter(event => event?.type === 'turn/end')
      if (turnEnds.length !== 1) {
        if (turnEnds.length > 1) logFor(rm, 'recovery-warning', `Skipped ${meta.name} session-log recovery because its activation suffix contains ${turnEnds.length} turn/end events and cannot be uniquely paired.`)
        continue
      }
      const turnEnd = turnEnds[0]
      const turnEndSeq = Number.isSafeInteger(turnEnd.seq) ? turnEnd.seq : undefined
      const assistantEvents = suffix.filter(event => event?.type === 'assistant/message' && (turnEndSeq === undefined || !Number.isSafeInteger(event.seq) || event.seq <= turnEndSeq))
      const assistant = assistantEvents.slice().reverse().find(event => Array.isArray(event?.data?.message?.content) && event.data.message.content.length > 0)
      const content = assistant?.data?.message?.content?.filter(block => block?.type === 'text' && typeof block.text === 'string') ?? []
      const hasText = content.some(block => block.text.trim().length > 0)
      const lastAssistantMessage = hasText
        ? content
        : [{ type: 'text', text: 'The local child turn ended, but no non-empty assistant/message content was present in the committed session log.' }]
      const reason = turnEnd.data?.reason?.kind
      const stopReason = reason === 'completed' ? 'completed'
        : reason === 'aborted' || reason === 'interrupted' || reason === 'forked' ? 'aborted'
          : reason === 'max-tokens' ? 'max-tokens'
            : reason === 'blocked' ? 'refusal' : 'error'
      logFor(rm, 'recovery', `Reconstructing ${meta.name} completion from one committed ${snapshot.source} turn/end; this is best-effort, not lifecycle-event replay.`)
      meta.recoveredFromSessionLog = true
      onSubagentEnd({
        runId: meta.runId,
        provider: meta.model?.provider ?? 'recovered-local-session',
        parentSessionId: meta.parentId,
        id: meta.id,
        local: true,
        stopReason,
        lastAssistantMessage,
        recoveredFromSessionLog: true,
      })
      const recovered = runMeta.get(meta.runId)
      if (recovered?.endedAt !== undefined) {
        recovered.assumedTerminal = true
        recovered.recoveredFromSessionLog = true
        saveCheckpoint(rm)
      } else {
        meta.recoveredFromSessionLog = false
      }
    }
  }

  function scheduleMissedEndRecovery(rootId) {
    const rm = rootMeta.get(rootId)
    if (!rm || rm.missedEndRecoveryScheduled || disposed) return
    if (![...allMeta.values()].some(meta => meta.rootId === rootId && (!isTerminal(meta) || meta.assumedTerminal === true) && !meta.recoveredFromSessionLog && !meta.external && Number.isSafeInteger(meta.sessionStartSeq))) return
    rm.missedEndRecoveryScheduled = true
    later(() => {
      rm.missedEndRecoveryScheduled = false
      void recoverMissedEndEvents(rm).catch(error => ctx.logger.warn('subagent-orchestrator missed-end recovery failed', error))
    }, 1000)
  }

  function recoverPendingForRoot(rootId) {
    if (disposed) return
    const root = ctx.agents.get(rootId)
    const rm = rootMeta.get(rootId) ?? (root ? ensureRoot(root) : undefined)
    if (!rm) return
    hydratePending(rm)
    if (rm.pendingDeliveries.length === 0 || rm.recoveryScheduled) return
    rm.recoveryScheduled = true
    later(() => {
      rm.recoveryScheduled = false
      if (disposed) return
      if (!ctx.agents.get(rootId)) {
        persistPending(rm)
        return
      }
      logFor(rm, 'recover', `Recovering ${rm.pendingDeliveries.length} persisted undelivered item(s).`)
      scheduleDeliveryTimer(rm, 0)
    }, 1000)
  }

  function recoverPendingFiles() {
    let files = []
    try { files = fs.readdirSync(pendingDir()) } catch { return }
    for (const file of files) {
      if (!file.endsWith('.json')) continue
      const rootId = file.slice(0, -5)
      if (ctx.agents.get(rootId)) recoverPendingForRoot(rootId)
    }
  }

  function batchStallMs(batch) {
    const running = batch.children.filter(meta => !isTerminal(meta)).length
    return Math.min(STALL_MAX_MS, Math.max(STALL_MIN_MS, running * 45_000))
  }

  function scheduleBatchCheck(batch) {
    if (batch.closed || batch.stale) return
    if (batch.checkTimer) { batch.checkTimer(); batch.checkTimer = undefined }
    const delay = Math.max(WATCH_MIN_MS, Math.min(WATCH_MAX_MS, batch.checkDelayMs ?? WATCH_INITIAL_MS))
    batch.checkTimer = later(() => {
      batch.checkTimer = undefined
      checkBatch(batch)
    }, delay)
  }

  function noteBatchProgress(batch) {
    if (!batch || batch.closed || batch.stale) return
    batch.lastProgressAt = now()
    batch.checkDelayMs = WATCH_INITIAL_MS
    batch.stalledNotified = false
    scheduleBatchCheck(batch)
  }

  function checkBatch(batch) {
    if (disposed || batch.closed || batch.stale) return
    const rm = rootMeta.get(batch.rootId)
    if (!rm) return
    const dependencyReady = dependenciesReady(batch, rm)
    if (batchAllTerminal(batch)) {
      maybeFlushBatch(batch, 'batch-complete')
      if (batchAllDelivered(batch)) {
        closeBatch(batch, 'delivered')
        return
      }
    }
    const terminals = batchTerminals(batch)
    if (terminals.length > 0) maybeFlushBatch(batch, 'adaptive-check')
    const idleFor = now() - (batch.lastProgressAt ?? batch.createdAt)
    const stallAfter = batchStallMs(batch)
    if (!batch.stalledNotified && idleFor >= stallAfter && (!batchAllDelivered(batch) || !dependencyReady)) {
      batch.stalledNotified = true
      const running = batch.children.filter(meta => !isTerminal(meta)).length
      const statusText = `[batch] ${batch.id} has made no progress for ${formatDuration(idleFor)}. ${running} member(s) remain nonterminal${dependencyReady ? '' : `; dependencies ${batch.dependsOn.join(', ')} are not yet delivered`}. The Host will keep monitoring; this notice does not infer completion from idle status.`
      queueStatusNotice(batch, statusText, 'stalled')
      queueBatchDelivery(batch, 'stalled')
      logFor(rm, 'watch', `Batch ${batch.id} stalled for ${formatDuration(idleFor)}; sent a timeout fallback without closing the batch or waiting on dependencies.`)
    }
    batch.checkDelayMs = Math.min(WATCH_MAX_MS, Math.round((batch.checkDelayMs ?? WATCH_INITIAL_MS) * (dependencyReady ? 2 : 1.5)))
    scheduleBatchCheck(batch)
  }

  function validateDependencies(rm, batchId, dependencies) {
    for (const dependencyId of dependencies) {
      if (dependencyId === batchId) throw new Error('a batch cannot depend on itself')
      const dependency = rm.batches.get(dependencyId)
      if (!dependency) throw new Error(`unknown dependency batch "${dependencyId}"; create it first in this root session`)
      if (dependency.rootId !== rm.rootId) throw new Error(`dependency batch "${dependencyId}" belongs to a different root session`)
      if (dependency.stale) throw new Error(`dependency batch "${dependencyId}" was cancelled and cannot be used`)
    }
    const visit = (nodeId, seen) => {
      if (nodeId === batchId) return true
      if (seen.has(nodeId)) return false
      seen.add(nodeId)
      const node = rm.batches.get(nodeId)
      const outgoing = nodeId === batchId ? dependencies : (node?.dependsOn ?? [])
      return outgoing.some(nextId => visit(nextId, seen))
    }
    for (const dependencyId of dependencies) {
      if (visit(dependencyId, new Set())) throw new Error(`dependency cycle detected: ${batchId} -> ${dependencyId}`)
    }
  }

  function createPlanForRoot(rootId, args, agent) {
    const rootAgent = ctx.agents.get(rootId)
    if (!rootAgent) throw new Error('root session is not live')
    if (agent.id !== rootId) throw new Error('subagent_batch_plan must be called by the root agent')
    const rm = ensureRoot(rootAgent)
    if (!batchingEnabled(rootId)) throw new Error('subagent_batch_plan is available only while the independent orchestrator configuration is active')
    const turn = rm.currentTurn ?? 0
    const step = rm.currentStep ?? 0
    const suppliedId = normalizeText(args.batch_id)
    const existing = suppliedId ? rm.batches.get(suppliedId) : undefined
    if (suppliedId && !existing && [...rm.batches.values()].some(batch => batch.id === suppliedId)) {
      throw new Error(`batch "${suppliedId}" cannot be reused`)
    }
    if (existing && (existing.closed || existing.stale || existing.membersSealed)) {
      throw new Error(`batch "${existing.id}" is already closed to membership`)
    }
    const batchId = existing?.id ?? (suppliedId || `batch-${uid().slice(0, 8)}`)
    const nextPlan = {
      ...(existing?.plan ?? {}),
      batchId,
      name: normalizeText(args.name) || existing?.plan?.name,
      wakeOn: ['all', 'first_result', 'first_error', 'required'].includes(args.wake_on) ? args.wake_on : existing?.plan?.wakeOn ?? 'all',
      required: Array.isArray(args.required) ? [...new Set(args.required.map(normalizeText).filter(Boolean))] : existing?.plan?.required ?? [],
      children: Array.isArray(args.children) ? [...new Set(args.children.map(normalizeText).filter(Boolean))] : existing?.plan?.children ?? [],
    }
    const dependsOn = Array.isArray(args.depends_on)
      ? [...new Set(args.depends_on.map(normalizeText).filter(Boolean))]
      : (existing?.dependsOn ?? [])
    validateDependencies(rm, batchId, dependsOn)
    nextPlan.dependsOn = dependsOn
    let batch
    if (existing) {
      batch = existing
      batch.plan = nextPlan
      batch.dependsOn = dependsOn
      mergeExpectedMembers(batch, nextPlan)
      rm.activePlan = { batchId: batch.id, turn, step, createdAt: now() }
    } else {
      batch = createBatch(rm, turn, step, nextPlan)
    }
    logFor(rm, 'plan', `Plan ${batch.id}: wake_on=${batch.plan?.wakeOn ?? 'all'}${batch.dependsOn.length ? `, depends_on=${batch.dependsOn.join(', ')}` : ''}${batch.plan?.required?.length ? `, required=${batch.plan.required.join(', ')}` : ''}`)
    saveCheckpoint(rm)
    return {
      batch_id: batch.id,
      wake_on: batch.plan?.wakeOn ?? 'all',
      depends_on: batch.dependsOn,
      required: batch.plan?.required ?? [],
      message: `Batch ${batch.id} planned with wake_on=${batch.plan?.wakeOn ?? 'all'}${batch.dependsOn.length ? ` and dependencies ${batch.dependsOn.join(', ')}` : ''}.`,
    }
  }

  const planToolDefinition = {
    name: 'subagent_batch_plan',
    description: 'Declare the dependency and wake barrier for subagents you are about to start in this step. Call it before the subagent calls when the children have real dependencies or you want an early wake condition. It does not start an agent or make an LLM request.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        name: { type: 'string', description: 'Short human-readable plan name.' },
        batch_id: { type: 'string', description: 'Optional existing batch id to update. Omit to create a new batch for this step.' },
        depends_on: { type: 'array', items: { type: 'string' }, description: 'Batch ids that must be delivered before this batch may wake the root.' },
        wake_on: { type: 'string', enum: ['all', 'first_result', 'first_error', 'required'], description: 'Barrier: all results, first terminal result, first error/abort, or all required child names.' },
        required: { type: 'array', items: { type: 'string' }, description: 'Direct-child names whose terminal result satisfies wake_on=required; every required name is also treated as an expected member.' },
        children: { type: 'array', items: { type: 'string' }, description: 'Exhaustive expected direct-child names; several plans can coexist in one step. Members seal after every expected child starts or root turn stopping; missing names become explicit not-started results.' },
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          batch_id: { type: 'string' },
          wake_on: { type: 'string' },
          depends_on: { type: 'array', items: { type: 'string' } },
          required: { type: 'array', items: { type: 'string' } },
          message: { type: 'string' },
        },
        required: ['batch_id', 'wake_on', 'depends_on', 'required', 'message'],
      },
      render: (_args, value) => [{ type: 'text', text: value.message }],
    },
    execute: async (args, exec) => {
      if (!exec.agent) throw new Error('subagent_batch_plan requires a calling agent')
      const rootId = rootIdOfSession(exec.agent.id)
      if (!rootId) throw new Error('cannot resolve the root session')
      return createPlanForRoot(rootId, args, exec.agent)
    },
  }

  async function onAgentCreated({ agent, signal }) {
    if (!agent || disposed || unloading) return
    const header = agent.session?.header ?? {}
    if (header.origin !== 'subagent') {
      ensureRoot(agent)
      recoverPendingForRoot(agent.id)
      return
    }
    const rootId = rootIdOfSession(agent.id)
    const rootAgent = ctx.agents.get(rootId)
    if (!rootAgent) return
    const rm = ensureRoot(rootAgent)
    const resolved = resolveEffective(rootId)
    const effective = resolved.effective
    const limits = resolved.actualLimits
    if (!effective.enabled) {
      ensureChildMeta(agent, rootId)
      return
    }
    if (effective.strategy === 1) {
      throw new Error(`Subagent Orchestrator: delegation is disabled for root session ${rootId}.`)
    }
    const depth = Number.isSafeInteger(header.delegationDepth)
      ? header.delegationDepth
      : (Number.isSafeInteger(agent.options?.subagentDepth) ? agent.options.subagentDepth : 0)
    if (limits.maxDepth !== null && depth > limits.maxDepth) {
      throw new Error(`Subagent Orchestrator: child depth ${depth} exceeds the effective maximum ${limits.maxDepth}${resolved.capped.maxDepth ? ' (native ceiling)' : ''}.`)
    }
    let reservation = creationReservations.get(agent.id)
    if (reservation && (reservation.rootId !== rootId || reservation.runId !== undefined)) {
      archiveCancellationTombstone(agent.id, reservation)
      creationReservations.delete(agent.id)
      reservation = undefined
    }
    if (!reservation || reservation.rootId !== rootId) {
      reservation = {
        rootId,
        turn: Number.isSafeInteger(rm.currentTurn) ? rm.currentTurn : 0,
        sessionStartSeq: sessionEventCursor(agent.session),
        tokens: new Set(),
        accepted: false,
        cancelRequested: false,
        cancelledByTurn: false,
        countedLaunch: false,
        countsActive: true,
        disposed: false,
        reinterruptRequired: false,
      }
      creationReservations.set(agent.id, reservation)
    }
    reservation.countsActive = true
    reservation.disposed = false
    const reservationToken = Symbol(agent.id)
    reservation.tokens.add(reservationToken)
    let accepted = false
    try {
      const live = countActiveChildren(rootId)
      if (limits.maxActive !== null && live > limits.maxActive) {
        throw new Error(`Subagent Orchestrator: ${live} live subagent(s) would exceed the effective maximum ${limits.maxActive}${resolved.capped.maxActive ? ' (native ceiling)' : ''}.`)
      }
      if (limits.maxLaunches !== null && rm.launches >= limits.maxLaunches) {
        throw new Error(`Subagent Orchestrator: cumulative launch limit ${limits.maxLaunches} has been reached.`)
      }
      if (limits.tokenBudget !== null && rm.tokens >= limits.tokenBudget) {
        throw new Error(`Subagent Orchestrator: token budget ${limits.tokenBudget} has been exhausted (${rm.tokens} used).`)
      }
      await enforceChildModel(agent, { ...effective, models: resolved.actualModels }, signal)
      if (disposed || unloading) return
      const meta = ensureChildMeta(agent, rootId)
      if (meta) {
        meta.creationTurn = reservation.turn
        meta.startedTurn ??= reservation.turn
        meta.sessionStartSeq = reservation.sessionStartSeq
        meta.cancelRequested = reservation.cancelRequested === true
        meta.cancelledByTurn = reservation.cancelledByTurn === true || rm.cancelledTurns.has(reservation.turn)
        meta.reinterruptRequired = reservation.reinterruptRequired === true
        meta.countedLaunch = meta.countedLaunch === true || reservation.countedLaunch === true
      }
      if (rm.cancelledTurns.has(reservation.turn)) {
        reservation.cancelledByTurn = true
        if (meta) meta.cancelledByTurn = true
        if (!reservation.cancelRequested || reservation.reinterruptRequired) {
          try {
            ctx.subagents.interrupt(agent.id, { kind: 'ancestor', agent: rootAgent })
            reservation.cancelRequested = true
            reservation.reinterruptRequired = false
            if (meta) { meta.cancelRequested = true; meta.reinterruptRequired = false }
            logFor(rm, 'cancel', `Requested native interruption of ${meta?.name ?? agent.id} after its creating root turn ${reservation.turn} was cancelled.`)
          } catch (error) {
            reservation.reinterruptRequired = true
            if (meta) meta.reinterruptRequired = true
            logFor(rm, 'cancel-error', `Could not interrupt newly-created child ${agent.id}: ${error instanceof Error ? error.message : String(error)}`)
          }
        }
      }
      if (meta && !meta.countedLaunch) {
        meta.countedLaunch = true
        rm.launches += 1
        logFor(rm, 'launch', `Launched ${meta.name} at depth ${depth}${meta.model?.provider ? ` on ${meta.model.provider}/${meta.model.model}` : ''}.`)
      }
      reservation.countedLaunch = meta?.countedLaunch === true
      accepted = true
      saveCheckpoint(rm)
    } finally {
      if (creationReservations.get(agent.id) === reservation) {
        reservation.tokens.delete(reservationToken)
        if (accepted) reservation.accepted = true
        if (!reservation.accepted && reservation.tokens.size === 0) {
          const cancelled = reservation.cancelRequested === true || reservation.cancelledByTurn === true || rm.cancelledTurns.has(reservation.turn)
          if (cancelled) {
            reservation.cancelledByTurn = true
            reservation.countsActive = false
            reservation.reinterruptRequired = true
          } else {
            creationReservations.delete(agent.id)
          }
        }
      }
    }
  }

  function sealBatchesForTurn(rootId, turn, reason) {
    const rm = rootMeta.get(rootId)
    if (!rm || !Number.isSafeInteger(turn)) return
    for (const batch of rm.batches.values()) {
      if (batch.turn !== turn || batch.closed || batch.stale) continue
      sealBatchMembership(batch, reason)
      maybeFlushBatch(batch, 'members-sealed')
      if (batchAllDelivered(batch)) closeBatch(batch, 'delivered')
    }
  }

  function onTurnStopping({ agent, turn, signal }) {
    if (!agent || disposed) return
    const rootId = rootIdOfSession(agent.id)
    if (agent.id !== rootId) return
    const rm = rootMeta.get(rootId) ?? ensureRoot(agent)
    if (!rm) return
    rm.currentTurn = Number.isSafeInteger(turn) ? turn : rm.currentTurn
    if (signal?.aborted) {
      markStaleBatchesForTurn(rm, rm.currentTurn, 'aborted:turn-signal')
      cancelChildrenForTurn(rm, rm.currentTurn)
      return
    }
    sealBatchesForTurn(rootId, rm.currentTurn, 'turn-stopping')
  }

  function onPreStep(payload, next) {
    return (async () => {
      if (disposed || unloading) return next()
      const agent = payload.agent
      if (!agent) return next()
      const rootId = rootIdOfSession(agent.id)
      const rm = rootMeta.get(rootId)
      if (rm && agent.id === rootId) {
        rm.currentTurn = payload.turn
        rm.currentStep = payload.step
        rm.status = 'running'
        const messages = Array.isArray(payload.messages) ? payload.messages : []
        const filtered = []
        let removed = 0
        const batching = batchingEnabled(rootId)
        for (const message of messages) {
          const source = message?.source
          const isSettlement = source?.kind === 'subagent-settled'
            && !String(source.summary ?? '').startsWith('[batch]')
          if (batching && isSettlement) {
            const childId = source.senderSessionId
            const meta = agentMeta.get(childId)
            if (meta && meta.batchId && !meta.settlementSeen) {
              const batch = rm.batches.get(meta.batchId)
              meta.settlementSeen = true
              meta.cachedSettlement = { content: message.content ?? [], summary: source.summary, stopReason: source.stopReason }
              const text = (message.content ?? []).filter(block => block?.type === 'text').map(block => block.text).join('\n')
              if (text) {
                meta.fullResult = text
                meta.resultPreview = clampText(text, 600)
                retainFullResult(meta, text)
              }
              removed += 1
              if (batch) {
                noteBatchProgress(batch)
                logFor(rm, 'aggregate', `Cached settlement notice for ${meta.name}; waiting for the batch barrier.`)
                maybeFlushBatch(batch, 'settlement')
              } else {
                logFor(rm, 'aggregate', `Cached settlement notice for ${meta.name}; its batch record is no longer present.`)
              }
              continue
            }
          }
          filtered.push(message)
        }
        const decision = await next()
        if (disposed || unloading) return decision
        if (decision?.kind !== 'enter') return decision
        if (removed > 0) {
          if (filtered.length === 0) {
            logFor(rm, 'wait', `Batch barrier rejected an otherwise empty model step at turn ${payload.turn}, step ${payload.step}.`)
            return { kind: 'reject' }
          }
          return { ...decision, messages: filtered }
        }
        return decision
      }
      return next()
    })()
  }

  function onSessionEvent(session, event) {
    if (disposed) return
    const sessionId = session?.id
    if (!sessionId) return
    const rootId = rootBySession.get(sessionId)
    if (!rootId) return
    const rm = rootMeta.get(rootId)
    if (!rm) return
    if (event?.type === 'assistant/message') {
      const tokens = tokenTotal(event.data?.usage)
      if (tokens > 0) {
        rm.tokens += tokens
        const meta = agentMeta.get(sessionId)
        if (meta) {
          meta.tokens += tokens
          if (meta.batchId) {
            const batch = rm.batches.get(meta.batchId)
            if (batch) noteBatchProgress(batch)
          }
        }
      }
    }
    if (sessionId === rootId && event?.type === 'turn/end') {
      const reason = event.data?.reason
      const turn = event.data?.turn
      if (reason?.kind === 'aborted') {
        markStaleBatchesForTurn(rm, turn, reason.reason?.kind ? `aborted:${reason.reason.kind}` : 'aborted')
        cancelChildrenForTurn(rm, turn)
      } else {
        sealBatchesForTurn(rootId, turn, 'turn-end')
      }
      rm.status = 'idle'
      if (reason?.kind === 'completed') rm.resetLaunchesOnNextUser = true
      saveCheckpoint(rm)
    }
  }

  function onInboxClaimed({ agent, message }) {
    if (!agent || disposed) return
    const rm = rootMeta.get(agent.id)
    if (!rm) return
    if (message?.source?.kind !== 'user') return
    if (rm.resetLaunchesOnNextUser !== true) return
    rm.resetLaunchesOnNextUser = false
    rm.activePlan = undefined
    if (rm.launches !== 0) {
      logFor(rm, 'task', `New user task began; cumulative launch counter reset from ${rm.launches} to 0.`)
      rm.launches = 0
    }
  }

  function onSubagentStart(info) {
    if (!info || disposed || !info.id) return
    const childAgent = ctx.agents.get(info.id)
    const rootId = rootIdOfSession(info.parentSessionId)
    const rootAgent = ctx.agents.get(rootId)
    if (!rootAgent) return
    const rm = ensureRoot(rootAgent)
    let reservation = creationReservations.get(info.id)
    if (reservation?.rootId === rootId && reservation.runId !== undefined && info.runId !== undefined && reservation.runId !== info.runId) {
      archiveCancellationTombstone(info.id, reservation)
      creationReservations.delete(info.id)
      reservation = undefined
    }
    const archivedTombstone = info.runId !== undefined ? cancellationTombstones.get(cancellationKeyFor(info.id, info.runId)) : undefined
    const cancelledPredecessor = reservation || archivedTombstone ? undefined : [...allMeta.values()]
      .filter(meta => {
        if (meta.id !== info.id || meta.rootId !== rootId || (meta.cancelRequested !== true && meta.cancelledByTurn !== true && meta.reinterruptRequired !== true)) return false
        if (info.runId !== undefined && meta.runId !== undefined && meta.runId !== info.runId) return false
        const turn = Number.isSafeInteger(meta.creationTurn) ? meta.creationTurn : meta.startedTurn
        return Number.isSafeInteger(turn) && rm.cancelledTurns.has(turn)
      })
      .sort((left, right) => (right.startedAt ?? 0) - (left.startedAt ?? 0))[0]
    const activationTurn = reservation?.turn ?? archivedTombstone?.turn
      ?? (cancelledPredecessor && (Number.isSafeInteger(cancelledPredecessor.creationTurn) ? cancelledPredecessor.creationTurn : cancelledPredecessor.startedTurn))
      ?? rm.currentTurn ?? 0
    const activationWasCancelled = rm.cancelledTurns.has(activationTurn) || reservation?.cancelRequested === true || reservation?.cancelledByTurn === true || archivedTombstone?.cancelledByTurn === true || archivedTombstone?.cancelRequested === true || Boolean(cancelledPredecessor)
    const forceInterruptAfterDispose = reservation?.disposed === true || reservation?.reinterruptRequired === true || archivedTombstone?.disposed === true || archivedTombstone?.reinterruptRequired === true || (!reservation && !archivedTombstone && Boolean(cancelledPredecessor))
    const countedBeforeStart = reservation?.countedLaunch === true || archivedTombstone?.countedLaunch === true || (cancelledPredecessor?.countedLaunch === true)
    const runId = info.runId ?? uid()
    if (reservation) {
      reservation.runId = runId
      if (!activationWasCancelled && creationReservations.get(info.id) === reservation) creationReservations.delete(info.id)
    }
    const duplicate = runMeta.get(runId)
    if (duplicate?.id === info.id && duplicate.rootId === rootId) {
      if (!duplicate.agent && childAgent) duplicate.agent = childAgent
      if (duplicate.batchId) noteBatchProgress(rm.batches.get(duplicate.batchId))
      return
    }
    let meta
    if (childAgent) {
      meta = newActivationMeta(childAgent, rootId, runId, { external: info.local !== true, startedAt: now() })
    } else {
      const activationKey = activationKeyFor(info.id, runId)
      meta = {
        id: info.id,
        activationKey,
        runId,
        rootId,
        parentId: info.parentSessionId,
        depth: 1,
        agent: undefined,
        name: `external-${String(info.id).slice(0, 8)}`,
        label: `external-${String(info.id).slice(0, 8)}`,
        status: 'running',
        model: undefined,
        tokens: 0,
        startedAt: now(),
        startedTurn: rm.currentTurn ?? 0,
        endedAt: undefined,
        deliveredAt: undefined,
        batchId: undefined,
        settlementSeen: false,
        cachedSettlement: undefined,
        endOutput: undefined,
        stopReason: undefined,
        fullResult: '',
        resultPreview: '',
        resultPath: undefined,
        critical: false,
        assumedTerminal: false,
        workflowChild: false,
        external: true,
        countedLaunch: false,
      }
      allMeta.set(activationKey, meta)
      runMeta.set(runId, meta)
      agentMeta.set(info.id, meta)
      rootBySession.set(info.id, rootId)
    }
    if (!meta) return
    meta.external = info.local !== true
    meta.agent = childAgent
    meta.parentId = info.parentSessionId ?? meta.parentId
    meta.startedTurn = activationTurn
    meta.creationTurn = activationTurn
    meta.sessionStartSeq = reservation?.sessionStartSeq ?? sessionEventCursor(childAgent?.session)
    meta.cancelRequested = meta.cancelRequested === true || ((reservation?.cancelRequested === true || archivedTombstone?.cancelRequested === true) && !forceInterruptAfterDispose)
    meta.cancelledByTurn = activationWasCancelled
    meta.reinterruptRequired = forceInterruptAfterDispose || reservation?.reinterruptRequired === true || archivedTombstone?.reinterruptRequired === true || cancelledPredecessor?.reinterruptRequired === true
    if (countedBeforeStart) meta.countedLaunch = true
    meta.status = childAgent?.status ?? 'running'
    if (meta.startedAt === undefined) meta.startedAt = now()
    meta.runId = runId
    meta.activationKey = activationKeyFor(info.id, runId)
    allMeta.set(meta.activationKey, meta)
    runMeta.set(runId, meta)
    agentMeta.set(info.id, meta)
    rootBySession.set(info.id, rootId)
    if (!meta.countedLaunch) {
      meta.countedLaunch = true
      rm.launches += 1
    }
    if (activationWasCancelled) {
      if (forceInterruptAfterDispose || !meta.cancelRequested) {
        try {
          ctx.subagents.interrupt(info.id, { kind: 'ancestor', agent: rootAgent })
          meta.cancelRequested = true
          meta.reinterruptRequired = false
          logFor(rm, 'cancel', `Requested native interruption of late-starting ${meta.name} after root turn ${activationTurn} had already been cancelled.`)
        } catch (error) {
          meta.cancelRequested = false
          meta.reinterruptRequired = true
          logFor(rm, 'cancel-error', `Could not interrupt late-starting ${meta.name}: ${error instanceof Error ? error.message : String(error)}`)
        }
      }
      meta.cancelledByTurn = true
      const cancellationReservation = reservation ?? archivedTombstone ?? {
        rootId,
        sessionId: info.id,
        turn: activationTurn,
        sessionStartSeq: meta.sessionStartSeq,
        runId,
        tokens: new Set(),
        accepted: true,
        cancelRequested: false,
        cancelledByTurn: true,
        countedLaunch: meta.countedLaunch === true,
        countsActive: false,
        disposed: false,
        reinterruptRequired: true,
      }
      cancellationReservation.cancelledByTurn = true
      cancellationReservation.cancelRequested = meta.cancelRequested
      cancellationReservation.countedLaunch = meta.countedLaunch === true
      cancellationReservation.countsActive = false
      cancellationReservation.disposed = false
      cancellationReservation.reinterruptRequired = meta.reinterruptRequired
      cancellationReservation.runId = runId
      if (!reservation && !archivedTombstone) creationReservations.set(info.id, cancellationReservation)
      saveCheckpoint(rm)
      return
    }
    if (meta.batchId) {
      const existingBatch = rm.batches.get(meta.batchId)
      if (existingBatch && !existingBatch.closed && existingBatch.status !== 'stale') {
        noteBatchProgress(existingBatch)
        return
      }
      meta.batchId = undefined
    }
    if (meta.workflowChild) return
    if (!batchingEnabled(rootId)) return
    if (info.local !== true) return
    if (info.parentSessionId !== rootId) {
      logFor(rm, 'nested', `${meta.name} is a nested descendant; native immediate-parent settlement is preserved and it will not be duplicated into the root batch.`)
      return
    }
    const turn = rm.currentTurn ?? 0
    const step = rm.currentStep ?? 0
    const open = [...rm.batches.values()].filter(candidate => !candidate.closed && !candidate.stale && !candidate.membersSealed && candidate.turn === turn && candidate.step === step)
    const nameMatches = open.filter(candidate => (candidate.expectedMembers ?? []).includes(meta.name) || (candidate.expectedMembers ?? []).includes(meta.label))
    let batch = nameMatches.length === 1 ? nameMatches[0] : undefined
    if (nameMatches.length > 1) logFor(rm, 'plan-warning', `Ambiguous expected member name ${meta.name}; creating a separate batch instead of guessing.`)
    if (!batch && nameMatches.length === 0) {
      const unplanned = open.filter(candidate => (candidate.expectedMembers ?? []).length === 0)
      if (unplanned.length === 1) batch = unplanned[0]
      else if (unplanned.length === 0 && open.length === 0) batch = currentBatchFor(rm, turn, step)
      else if (unplanned.length > 1) {
        const active = rm.activePlan ? rm.batches.get(rm.activePlan.batchId) : undefined
        if (active && open.includes(active) && (active.expectedMembers ?? []).length === 0) batch = active
      }
    }
    if (!batch || batch.closed || batch.stale || batch.membersSealed) {
      batch = createBatch(rm, turn, step, {
        batchId: `batch-${uid().slice(0, 8)}`,
        name: undefined,
        wakeOn: 'all',
        required: [],
        children: [],
        dependsOn: [],
      })
    }
    meta.batchId = batch.id
    if (!batch.children.includes(meta)) batch.children.push(meta)
    noteBatchProgress(batch)
    sealBatchIfExpectedStarted(batch)
    saveCheckpoint(rm)
    logFor(rm, 'start', `${meta.name} started in ${batch.id} via ${info.provider}${batch.plan?.name ? ` (${batch.plan.name})` : ''}.`)
  }

  function onSubagentEnd(info) {
    if (!info || disposed) return
    const rootId = rootIdOfSession(info.parentSessionId)
    const rm = rootMeta.get(rootId)
    if (!rm) return
    let meta = info.runId !== undefined ? runMeta.get(info.runId) : undefined
    if (!meta) {
      const current = agentMeta.get(info.id)
      if (info.runId === undefined || current?.runId === info.runId) meta = current
    }
    if (meta && info.runId !== undefined && meta.runId !== undefined && meta.runId !== info.runId) {
      logFor(rm, 'end', `Ignored stale subagent/end for ${info.id} (${info.runId}); current activation is ${meta.runId}.`)
      return
    }
    const reservation = creationReservations.get(info.id)
    let reservationRemoved = false
    if (reservation && (reservation.runId === undefined || info.runId === undefined || reservation.runId === info.runId)) {
      creationReservations.delete(info.id)
      reservationRemoved = true
    }
    const archivedRemoved = info.runId !== undefined && cancellationTombstones.delete(cancellationKeyFor(info.id, info.runId))
    if (!meta) {
      if (reservationRemoved || archivedRemoved) {
        logFor(rm, 'end', `Cleared the pending cancellation tombstone for ${info.id} after a terminal subagent/end event.`)
        saveCheckpoint(rm)
      }
      return
    }
    if (meta.endedAt !== undefined && !meta.assumedTerminal) {
      if (meta.batchId) {
        const batch = rm.batches.get(meta.batchId)
        if (batch) maybeFlushBatch(batch, 'duplicate-end')
      }
      if (reservationRemoved || archivedRemoved) saveCheckpoint(rm)
      return
    }
    if (meta.assumedTerminal) {
      const priorBatch = meta.batchId ? rm.batches.get(meta.batchId) : undefined
      if (priorBatch) {
        priorBatch.deliveredKeys = priorBatch.deliveredKeys.filter(key => key !== meta.activationKey)
        if (priorBatch.closed) {
          priorBatch.closed = false
          priorBatch.status = 'partial'
          priorBatch.completedAt = undefined
          priorBatch.stalledNotified = false
          rm.activePlan = { batchId: priorBatch.id, turn: priorBatch.turn, step: priorBatch.step, createdAt: priorBatch.createdAt }
        }
        rm.pendingDeliveries = rm.pendingDeliveries.filter(item => !(item.batchId === priorBatch.id && (item.activationKeys ?? []).includes(meta.activationKey)))
      }
      meta.deliveredAt = undefined
      meta.resultRevision = (meta.resultRevision ?? 0) + 1
      meta.assumedTerminal = false
      meta.recoveredFromSessionLog = info.recoveredFromSessionLog === true
      logFor(rm, 'end-correction', `${meta.name} received an end event after a terminal fallback; correcting its retained result.`)
    }
    meta.endedAt = now()
    meta.stopReason = info.stopReason
    meta.status = info.stopReason === 'completed' ? 'completed' : info.stopReason === 'aborted' ? 'aborted' : 'failed'
    meta.endOutput = Array.isArray(info.lastAssistantMessage) ? info.lastAssistantMessage : undefined
    meta.disposedPending = false
    meta.cancelRequested = false
    meta.cancelledByTurn = false
    meta.reinterruptRequired = false
    const output = settlementText(meta)
    if (output) {
      meta.fullResult = output
      meta.resultPreview = clampText(output, 600)
      retainFullResult(meta, output)
    }
    const critical = info.stopReason !== 'completed'
    meta.critical = critical
    if (critical) logFor(rm, 'critical', `${meta.name} ended with ${info.stopReason}.`)
    else logFor(rm, 'end', `${meta.name} completed in ${formatDuration(meta.endedAt - meta.startedAt)}.`)
    if (meta.batchId) {
      const batch = rm.batches.get(meta.batchId)
      if (batch) {
        noteBatchProgress(batch)
        maybeFlushBatch(batch, critical ? 'critical' : 'batch-complete')
      }
    }
    finalizeDisposedParents(rm)
    saveCheckpoint(rm)
  }

  function onAgentStatus({ agent, status }) {
    if (!agent) return
    const meta = agentMeta.get(agent.id)
    if (meta) meta.status = status
    const rm = rootMeta.get(agent.id)
    if (rm) rm.status = status
  }

  function activeDirectDescendants(meta) {
    return [...allMeta.values()].filter(child => child.rootId === meta.rootId && child.parentId === meta.id && child.activationKey !== meta.activationKey && !isTerminal(child))
  }

  function finalizeDisposedMeta(meta, rm) {
    if (!meta || isTerminal(meta)) return
    meta.disposedPending = false
    meta.endedAt = now()
    meta.assumedTerminal = true
    meta.stopReason = 'missing-end'
    meta.status = 'failed'
    meta.critical = true
    const diagnostic = 'The child session was disposed without a subagent/end result; this is a terminal diagnostic, not an idle-status inference.'
    meta.endOutput = [{ type: 'text', text: diagnostic }]
    meta.fullResult = diagnostic
    meta.resultPreview = clampText(diagnostic, 600)
    logFor(rm, 'dispose', `${meta.name} disposed without a subagent/end event; recorded a diagnostic fallback.`)
    if (meta.batchId) {
      const batch = rm.batches.get(meta.batchId)
      if (batch) {
        noteBatchProgress(batch)
        maybeFlushBatch(batch, 'critical')
      }
    }
  }

  function finalizeDisposedParents(rm) {
    let changed
    do {
      changed = false
      for (const meta of allMeta.values()) {
        if (meta.rootId !== rm.rootId || meta.disposedPending !== true || isTerminal(meta)) continue
        if (activeDirectDescendants(meta).length > 0) continue
        finalizeDisposedMeta(meta, rm)
        changed = true
      }
    } while (changed)
  }

  function onAgentDisposed({ agent }) {
    if (!agent) return
    const meta = agentMeta.get(agent.id)
    const reservation = creationReservations.get(agent.id)
    const reservationRoot = reservation ? rootMeta.get(reservation.rootId) : undefined
    const cancelledReservation = reservation && (
      reservation.cancelRequested === true || reservation.cancelledByTurn === true || meta?.cancelRequested === true || meta?.cancelledByTurn === true || meta?.reinterruptRequired === true ||
      reservationRoot?.cancelledTurns.has(reservation.turn)
    )
    for (const tombstone of cancellationTombstones.values()) {
      if (tombstone.sessionId !== agent.id || (meta?.runId !== undefined && tombstone.runId !== meta.runId)) continue
      tombstone.cancelledByTurn = true
      tombstone.disposed = true
      tombstone.reinterruptRequired = true
      const tombstoneRoot = rootMeta.get(tombstone.rootId)
      if (tombstoneRoot) saveCheckpoint(tombstoneRoot)
    }
    if (reservation && cancelledReservation) {
      reservation.cancelledByTurn = true
      reservation.countsActive = false
      reservation.disposed = true
      reservation.reinterruptRequired = true
    } else {
      creationReservations.delete(agent.id)
    }
    if (meta) {
      const wasTerminal = isTerminal(meta)
      meta.agent = undefined
      agentMeta.delete(agent.id)
      const rm = rootMeta.get(meta.rootId)
      if (rm) {
        if (!wasTerminal && activeDirectDescendants(meta).length > 0) {
          meta.disposedPending = true
          meta.status = 'waiting'
          logFor(rm, 'dispose', `${meta.name} disposed while direct descendants remain active; waiting for those descendants before fallback.`)
        } else if (!wasTerminal) {
          finalizeDisposedMeta(meta, rm)
        } else {
          logFor(rm, 'dispose', `${meta.name} disposed after its terminal event.`)
        }
        finalizeDisposedParents(rm)
        saveCheckpoint(rm)
      }
    }
    const rm = rootMeta.get(agent.id)
    if (rm) {
      rm.status = 'idle'
      rm.agent = undefined
      persistPending(rm)
      saveCheckpoint(rm)
      rootBySession.delete(agent.id)
    } else if (meta) {
      // Keep the ancestry mapping so late nested end events still resolve to the correct root.
      rootBySession.set(agent.id, meta.rootId)
    }
  }

  function onWorkflowAgentStart(info, agent) {
    if (!agent?.childId) return
    const meta = agentMeta.get(agent.childId)
    if (meta) meta.workflowChild = true
  }

  function catalogConfiguredExtras(effective) {
    if (!Array.isArray(effective.models)) return []
    return effective.models.map(entry => ({
      provider: entry.provider,
      model: entry.model,
      efforts: entry.efforts,
    }))
  }

  async function loadCatalog(force = false) {
    if (!force && catalogCache && now() - catalogCache.updatedAt < CATALOG_TTL_MS) return catalogCache
    if (catalogPromise) return catalogPromise
    catalogPromise = (async () => {
      const groups = []
      const failures = []
      let providers = []
      try { providers = ctx.llm.listProviders() } catch (error) {
        failures.push({ provider: '*', message: error instanceof Error ? error.message : String(error) })
      }
      for (const provider of providers) {
        let models = []
        try { models = await ctx.llm.listModels(provider.id) } catch (error) {
          failures.push({ provider: provider.id, message: error instanceof Error ? error.message : String(error) })
          continue
        }
        const rows = []
        for (const model of models.slice(0, 80)) {
          let efforts = []
          let defaultEffort
          let available = true
          let unavailableReason
          try {
            const info = await ctx.llm.resolveModelInfo(provider.id, model.id)
            efforts = info?.reasoning?.efforts?.map(item => ({ id: item.id, name: item.name, description: item.description })) ?? []
            defaultEffort = info?.reasoning?.defaultEffort
          } catch (error) {
            available = false
            unavailableReason = error instanceof Error ? error.message : String(error)
          }
          rows.push({
            provider: provider.id,
            providerName: provider.name ?? provider.id,
            id: model.id,
            name: model.name ?? model.id,
            description: model.description,
            available,
            unavailableReason,
            efforts,
            defaultEffort,
          })
        }
        if (rows.length > 0) groups.push({ provider: provider.id, providerName: provider.name ?? provider.id, models: rows })
      }
      catalogCache = { updatedAt: now(), groups, failures }
      return catalogCache
    })().finally(() => { catalogPromise = undefined })
    return catalogPromise
  }

  function stateFor(sessionId) {
    const rootId = rootIdOfSession(sessionId)
    const rootAgent = ctx.agents.get(rootId)
    if (!rootAgent) throw new Error(`root session "${rootId}" is not live`)
    const rm = ensureRoot(rootAgent)
    syncLiveChildren(rootId)
    const resolved = resolveEffective(rootId)
    const effective = resolved.effective
    const children = [...allMeta.values()]
      .filter(meta => meta.rootId === rootId)
      .sort((left, right) => left.startedAt - right.startedAt)
      .slice(-200)
    const nodes = [
      {
        id: rootId,
        root: true,
        name: 'lead',
        label: 'Root session',
        status: rootAgent.status ?? 'idle',
        depth: 0,
        model: routeOf(rootAgent),
        tokens: rm.tokens,
        startedAt: rm.startedAt,
        active: true,
      },
      ...children.map(meta => ({
        id: meta.id,
        root: false,
        name: meta.name,
        label: meta.label,
        status: meta.agent?.status ?? meta.status,
        depth: meta.depth,
        parentId: meta.parentId,
        model: meta.model,
        tokens: meta.tokens,
        startedAt: meta.startedAt,
        endedAt: meta.endedAt,
        batchId: meta.batchId,
        stopReason: meta.stopReason,
        resultPreview: meta.resultPreview,
        resultPath: meta.resultPath,
        activationKey: meta.activationKey,
        deliveredAt: meta.deliveredAt,
        recoveredFromSessionLog: meta.recoveredFromSessionLog === true,
        active: meta.agent !== undefined && meta.endedAt === undefined,
      })),
    ]
    const batches = [...rm.batches.values()]
      .sort((left, right) => left.createdAt - right.createdAt)
      .map(batch => {
        const members = batch.children.filter(Boolean)
        return {
          id: batch.id,
          turn: batch.turn,
          step: batch.step,
          status: batch.status,
          plan: batch.plan,
          dependsOn: batch.dependsOn,
          createdAt: batch.createdAt,
          completedAt: batch.completedAt,
          wakeReason: batch.wakeReason,
          stale: batch.stale,
          closed: batch.closed,
          checkDelayMs: batch.checkDelayMs,
          lastProgressAt: batch.lastProgressAt,
          stalledNotified: batch.stalledNotified,
          expectedMembers: batch.expectedMembers ?? [],
          membersSealed: batch.membersSealed === true,
          dependencyReady: dependenciesReady(batch, rm),
          deliveredCount: members.filter(meta => batch.deliveredKeys.includes(meta.activationKey)).length,
          terminalCount: members.filter(isTerminal).length,
          children: members.map(meta => ({
            id: meta.id,
            activationKey: meta.activationKey,
            name: meta.name,
            status: meta.agent?.status ?? meta.status,
            stopReason: meta.stopReason,
            endedAt: meta.endedAt,
            deliveredAt: meta.deliveredAt,
          })),
        }
      })
    const active = children.filter(meta => !isTerminal(meta)).length
    const pendingBatches = batches.filter(batch => !batch.closed && !batch.stale).length
    const pendingResults = batches.reduce((total, batch) => total + Math.max(0, batch.terminalCount - batch.deliveredCount), 0)
    return {
      rootSessionId: rootId,
      requestedSessionId: sessionId,
      currentTurn: rm.currentTurn,
      currentStep: rm.currentStep,
      projectKey: resolved.projectKey,
      projectPath: resolved.projectPath,
      official: officialSettings(),
      nativeModelSelection: nativeModelInfo(),
      effective,
      actualLimits: resolved.actualLimits,
      actualModels: resolved.actualModels,
      nativeCaps: resolved.ceiling,
      capped: resolved.capped,
      sessionLayer: resolved.sessionLayer,
      projectLayer: resolved.projectLayer,
      source: effective.source,
      catalog: catalogCache ?? null,
      catalogStatus: catalogCache ? 'ready' : catalogPromise ? 'loading' : 'idle',
      catalogFailures: catalogCache?.failures ?? [],
      tree: { nodes, rootId },
      batches,
      metrics: {
        active,
        activeLimit: resolved.actualLimits.maxActive,
        desiredActiveLimit: effective.limits.maxActive,
        launches: rm.launches,
        launchLimit: resolved.actualLimits.maxLaunches,
        tokens: rm.tokens,
        tokenBudget: resolved.actualLimits.tokenBudget,
        depthLimit: resolved.actualLimits.maxDepth,
        desiredDepthLimit: effective.limits.maxDepth,
        pendingBatches,
        pendingResults,
        waiting: active > 0 && rootAgent.status === 'idle',
        rootStatus: rootAgent.status ?? 'idle',
        lastWakeReason: rm.lastWakeReason,
        lastWakeAt: rm.lastWakeAt,
        checkpointAt: rm.checkpointAt,
      },
      log: [...rm.log].slice(-40).reverse(),
      presets: Object.keys(store.presets).sort(),
      now: now(),
    }
  }

  function parseBody(req) {
    return new Promise((resolve, reject) => {
      let size = 0
      const chunks = []
      req.on('data', chunk => {
        size += chunk.length
        if (size > 1_000_000) {
          reject(new Error('request body too large'))
          req.destroy()
          return
        }
        chunks.push(chunk)
      })
      req.on('end', () => {
        try {
          const text = Buffer.concat(chunks).toString('utf8')
          resolve(text ? JSON.parse(text) : {})
        } catch (error) { reject(new Error(`invalid JSON: ${error instanceof Error ? error.message : String(error)}`)) }
      })
      req.on('error', reject)
    })
  }

  function sendJson(res, status, value) {
    const body = JSON.stringify(value)
    res.writeHead(status, {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'content-length': Buffer.byteLength(body),
    })
    res.end(body)
  }

  function scopeRoot(payload) {
    const sessionId = safeString(payload.sessionId)
    if (!sessionId) throw new Error('sessionId is required')
    const rootId = rootIdOfSession(sessionId)
    const rootAgent = ctx.agents.get(rootId)
    if (!rootAgent) throw new Error(`root session "${rootId}" is not live`)
    const rm = ensureRoot(rootAgent)
    return { rootId, rootAgent, rm }
  }

  function layerTarget(payload, scope) {
    const { rootId, rm } = scopeRoot(payload)
    if (scope === 'session') return { rootId, key: rootId, rm }
    if (scope === 'project') return { rootId, key: rm.projectKey, rm }
    throw new Error(`unknown scope "${scope}"`)
  }

  function affectedRootsForLayer(scope, target) {
    const candidates = [...rootMeta.values()]
    if (scope === 'session') return candidates.filter(rm => rm.rootId === target.rootId)
    return candidates.filter(rm => rm.projectKey === target.key)
  }

  function batchingStateForRoot(rootId) {
    try {
      const effective = resolveEffective(rootId).effective
      return effective.enabled === true && effective.strategy !== 1
    } catch { return false }
  }

  async function flushRootsLeavingBatching(roots, before, reason) {
    for (const rm of roots) {
      if (before.get(rm.rootId) === true && !batchingStateForRoot(rm.rootId)) {
        await flushRootPending(rm, reason)
      }
    }
  }

  async function setLayer(payload) {
    const scope = payload.scope === 'project' ? 'project' : 'session'
    const target = layerTarget(payload, scope)
    const roots = affectedRootsForLayer(scope, target)
    const before = new Map(roots.map(rm => [rm.rootId, batchingStateForRoot(rm.rootId)]))
    const layer = normalizeLayer({ ...payload.config, enabled: payload.config?.enabled === true })
    layer.updatedAt = now()
    if (scope === 'session') store.sessions[target.key] = layer
    else store.projects[target.key] = layer
    persist()
    const rm = target.rm
    logFor(rm, 'config', `${scope === 'session' ? 'Session' : 'Project'} configuration ${layer.enabled ? 'enabled' : 'disabled'} (strategy ${layer.strategy}).`)
    await flushRootsLeavingBatching(roots, before, 'config-disabled')
    saveCheckpoint(rm)
    return stateFor(payload.sessionId)
  }

  async function resetLayer(payload) {
    const scope = payload.scope === 'project' ? 'project' : 'session'
    const target = layerTarget(payload, scope)
    const roots = affectedRootsForLayer(scope, target)
    const before = new Map(roots.map(rm => [rm.rootId, batchingStateForRoot(rm.rootId)]))
    if (scope === 'session') delete store.sessions[target.key]
    else delete store.projects[target.key]
    persist()
    logFor(target.rm, 'config', `${scope === 'session' ? 'Session' : 'Project'} override removed; native behavior restored.`)
    await flushRootsLeavingBatching(roots, before, 'restore-native')
    saveCheckpoint(target.rm)
    return stateFor(payload.sessionId)
  }

  function copyLayer(payload) {
    const from = payload.from === 'project' ? 'project' : 'session'
    const to = payload.to === 'project' ? 'project' : 'session'
    const source = from === 'session'
      ? store.sessions[rootIdOfSession(payload.sessionId)]
      : store.projects[layerTarget(payload, 'project').key]
    const target = layerTarget(payload, to)
    const resolved = resolveEffective(target.rootId)
    const fallback = {
      enabled: true,
      strategy: resolved.effective.strategy,
      limits: resolved.effective.limits,
      models: resolved.effective.models,
    }
    const layer = normalizeLayer({ ...(source ?? fallback), enabled: true, updatedAt: now() })
    if (to === 'session') store.sessions[target.key] = layer
    else store.projects[target.key] = layer
    persist()
    logFor(target.rm, 'config', `Copied ${from} configuration to ${to}.`)
    return stateFor(payload.sessionId)
  }

  function applyProject(payload) {
    const { rootId, rm } = scopeRoot(payload)
    const resolved = resolveEffective(rootId)
    const layer = normalizeLayer({
      enabled: true,
      strategy: resolved.effective.strategy,
      limits: resolved.effective.limits,
      models: resolved.effective.models,
      updatedAt: now(),
    })
    store.projects[rm.projectKey] = layer
    persist()
    logFor(rm, 'config', `Applied the effective session configuration to project ${rm.projectPath}.`)
    return stateFor(payload.sessionId)
  }

  function savePreset(payload) {
    const name = normalizeText(payload.name)
    if (!name) throw new Error('preset name is required')
    if (name.length > 80) throw new Error('preset name is too long')
    const scope = payload.scope === 'project' ? 'project' : 'session'
    const target = layerTarget(payload, scope)
    const layer = scope === 'session' ? layerValue(store.sessions[target.key]) : layerValue(store.projects[target.key])
    const resolved = resolveEffective(target.rootId)
    const fallback = {
      enabled: true,
      strategy: resolved.effective.strategy,
      limits: resolved.effective.limits,
      models: resolved.effective.models,
    }
    store.presets[name] = normalizeLayer({
      ...(layer ?? fallback),
      enabled: layer === undefined || layer === null || layer.enabled === true,
      updatedAt: now(),
    })
    persist()
    logFor(target.rm, 'preset', `Saved preset "${name}" from ${scope} configuration.`)
    return stateFor(payload.sessionId)
  }

  function applyPreset(payload) {
    const name = normalizeText(payload.name)
    const preset = layerValue(store.presets[name])
    if (!preset) throw new Error(`unknown preset "${name}"`)
    const scope = payload.scope === 'project' ? 'project' : 'session'
    const target = layerTarget(payload, scope)
    const layer = normalizeLayer({ ...preset, enabled: true, updatedAt: now() })
    if (scope === 'session') store.sessions[target.key] = layer
    else store.projects[target.key] = layer
    persist()
    logFor(target.rm, 'preset', `Applied preset "${name}" to ${scope}.`)
    return stateFor(payload.sessionId)
  }

  function deletePreset(payload) {
    const name = normalizeText(payload.name)
    delete store.presets[name]
    persist()
    const { rm } = scopeRoot(payload)
    logFor(rm, 'preset', `Deleted preset "${name}".`)
    return stateFor(payload.sessionId)
  }

  function exportDocument(payload) {
    const { rootId, rm } = scopeRoot(payload)
    return {
      format: 'subagent-orchestrator',
      version: STORE_VERSION,
      exportedAt: new Date().toISOString(),
      sessionId: rootId,
      projectPath: rm.projectPath,
      projectKey: rm.projectKey,
      session: layerValue(store.sessions[rootId]),
      project: layerValue(store.projects[rm.projectKey]),
      presets: store.presets,
    }
  }

  function importDocument(payload) {
    const document = payload.document
    if (!isObject(document)) throw new Error('import document must be an object')
    if (document.format !== undefined && document.format !== 'subagent-orchestrator') throw new Error('unrecognized import document')
    const { rootId, rm } = scopeRoot(payload)
    let changed = 0
    if (document.session !== undefined && document.session !== null) {
      store.sessions[rootId] = normalizeLayer(document.session)
      changed += 1
    }
    if (document.project !== undefined && document.project !== null) {
      store.projects[rm.projectKey] = normalizeLayer(document.project)
      changed += 1
    }
    if (isObject(document.presets)) {
      for (const [name, preset] of Object.entries(document.presets)) {
        if (!normalizeText(name)) continue
        store.presets[normalizeText(name)] = normalizeLayer(preset)
        changed += 1
      }
    }
    if (changed === 0) throw new Error('import document contained no configuration')
    persist()
    logFor(rm, 'import', `Imported ${changed} configuration record(s).`)
    return stateFor(payload.sessionId)
  }

  async function handleApi(req, res, peer) {
    if (peer?.principal?.kind !== 'owner') {
      sendJson(res, 403, { ok: false, error: 'owner access required' })
      return
    }
    if (req.method !== 'POST') {
      res.writeHead(405, { allow: 'POST' })
      res.end()
      return
    }
    let payload
    try { payload = await parseBody(req) } catch (error) {
      sendJson(res, 400, { ok: false, error: error instanceof Error ? error.message : String(error) })
      return
    }
    const op = safeString(payload.op)
    try {
      if (op === 'state') { sendJson(res, 200, { ok: true, state: stateFor(payload.sessionId) }); return }
      if (op === 'catalog') {
        const catalog = await loadCatalog(payload.force === true)
        sendJson(res, 200, { ok: true, catalog, state: stateFor(payload.sessionId) })
        return
      }
      if (op === 'set') { sendJson(res, 200, { ok: true, state: await setLayer(payload) }); return }
      if (op === 'reset') { sendJson(res, 200, { ok: true, state: await resetLayer(payload) }); return }
      if (op === 'copy') { sendJson(res, 200, { ok: true, state: copyLayer(payload) }); return }
      if (op === 'apply-project') { sendJson(res, 200, { ok: true, state: applyProject(payload) }); return }
      if (op === 'preset-save') { sendJson(res, 200, { ok: true, state: savePreset(payload) }); return }
      if (op === 'preset-apply') { sendJson(res, 200, { ok: true, state: applyPreset(payload) }); return }
      if (op === 'preset-delete') { sendJson(res, 200, { ok: true, state: deletePreset(payload) }); return }
      if (op === 'export') { sendJson(res, 200, { ok: true, document: exportDocument(payload) }); return }
      if (op === 'import') { sendJson(res, 200, { ok: true, state: importDocument(payload) }); return }
      if (op === 'result') {
        const sessionId = safeString(payload.sessionId)
        if (!sessionId) throw new Error('sessionId is required for result lookup')
        const rootId = rootIdOfSession(sessionId)
        const rootAgent = ctx.agents.get(rootId)
        if (!rootAgent) throw new Error(`root session "${rootId}" is not live`)
        const childId = safeString(payload.childId)
        const activationKey = safeString(payload.activationKey)
        const meta = activationKey
          ? allMeta.get(activationKey)
          : [...allMeta.values()].filter(candidate => candidate.id === childId && candidate.rootId === rootId).sort((left, right) => right.startedAt - left.startedAt)[0]
        if (!meta || meta.id !== childId || meta.rootId !== rootId) throw new Error('subagent result not found')
        sendJson(res, 200, { ok: true, result: { id: meta.id, activationKey: meta.activationKey, name: meta.name, text: meta.fullResult || settlementText(meta) || '(no retained result)' } })
        return
      }
      throw new Error(`unknown operation "${op}"`)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      ctx.logger.warn('subagent-orchestrator API error', error)
      sendJson(res, 400, { ok: false, error: message })
    }
  }

  ctx.effect(() => {
    const disposers = []
    disposers.push(ctx.tools.guard((execution) => {
      if (!execution.agent) return undefined
      const rootId = rootIdOfSession(execution.agent.id)
      if (!rootId) return undefined
      return delegationDenial(rootId, execution.name, execution.agent, execution.arguments)
    }))
    disposers.push(ctx.tools.register(planToolDefinition, {
      when: (context) => {
        try {
          if (!context.agent) return false
          const rootId = rootIdOfSession(context.agent.id)
          return context.agent.id === rootId && batchingEnabled(rootId)
        } catch { return false }
      },
    }))
    let sectionOrder = 100
    try {
      const baseOrder = ctx.systemPrompt.getSectionOrder('TOOL_SUBAGENT')
      sectionOrder = Number.isFinite(baseOrder) ? baseOrder + 1 : 100
    } catch { sectionOrder = 100 }
    disposers.push(ctx.systemPrompt.section({
      name: 'subagent-orchestrator:policy',
      order: sectionOrder,
      text: (context) => {
        if (!context.agent) return ''
        const rootId = rootIdOfSession(context.agent.id)
        if (!rootId) return ''
        const resolved = resolveEffective(rootId)
        const effective = resolved.effective
        if (!effective.enabled) return ''
        const depth = context.agent.session?.header?.delegationDepth ?? context.agent.options?.subagentDepth ?? 0
        if (effective.strategy === 1) {
          return 'Subagent delegation is disabled by the active session/project policy. Do not call subagent, subagent_fork, spawn_teammate or workflow. Complete the work directly.'
        }
        if (effective.strategy === 0) {
          return 'Subagent result delivery is batched by the active orchestrator configuration. Call subagent_batch_plan before starting direct children when they have real dependencies or need an early wake condition. If you provide children/required names, list every expected direct child; membership seals when all declared children start or when the root turn stops, and a missing child is reported as not started. Nested descendants stay under their native immediate-parent settlement. Dependencies must reference earlier batches in this root and cycles/unknown ids are rejected. When only waiting for running children remains, end the current reasoning turn instead of polling or sleeping; the next batch event wakes you. A turn end is a checkpoint, not task completion.'
        }
        const lines = []
        lines.push('Subagent Orchestrator policy is active for this root session.')
        if (effective.strategy === 2) {
          lines.push('Delegate only when the task is complex, parallelizable, or benefits from a specialist. Evaluate difficulty, dependencies, parallel value, execution cost and expected latency before delegating. Do not create an evaluation agent or make an extra LLM request just to decide.')
        } else {
          lines.push('Actively look for safe task splitting, parallel execution, specialist division and cross-validation. Do not delegate trivial or tightly coupled work merely to use subagents.')
        }
        const limits = resolved.actualLimits
        lines.push(`Current depth ${depth}; effective maximum depth ${limits.maxDepth ?? 'inherited/unlimited'}; effective maximum active ${limits.maxActive ?? 'inherited'}; cumulative launches ${limits.maxLaunches ?? 'inherited/unlimited'}; token budget ${limits.tokenBudget ?? 'none'}.`)
        if (resolved.capped.maxDepth || resolved.capped.maxActive || resolved.capped.models) {
          lines.push('Some requested limits exceed the native subagent ceiling and are capped by the official runtime; the UI shows both desired and effective values.')
        }
        if (Array.isArray(resolved.actualModels)) {
          const pool = resolved.actualModels.slice(0, 12).map(describeModel).join('; ')
          lines.push(`Effective child model/effort combinations: ${pool || '(none)'}. Host enforcement rejects anything outside this pool. If a route is unavailable, only an authorized fallback is allowed.`)
          if (resolved.capped.models) lines.push('The native global model-selection setting further limits the independent pool; expanding beyond it is not possible without changing the global setting.')
          if (!resolved.ceiling.modelSelectionEnabled) lines.push('Native model selection is currently disabled. The official delegation tool therefore limits explicit child routes to the parent route; the independent pool can restrict but cannot expand that native authorization.')
        } else {
          lines.push('Child model authorization inherits the native global subagent model-selection setting.')
        }
        lines.push('For real dependencies or early wake conditions, call subagent_batch_plan before starting direct children. If you provide children/required names, list every expected direct child; membership seals when all declared children start or when the root turn stops, and a missing child is reported as not started. Nested descendants remain with their native immediate parent and are not duplicated into the root batch. Dependencies must reference earlier batches in this root; unknown ids and cycles are rejected. wake_on can be all, first_result, first_error, or required.')
        lines.push('Host batches ordinary child completions. When other useful work exists, continue it. When only waiting remains, end the current reasoning turn instead of polling or sleeping; the next batch event wakes you. A turn end is a checkpoint, not task completion. Do not announce the overall task complete while required children are still running.')
        return lines.join('\n')
      },
    }))
    disposers.push(ctx.webServer.register({
      kind: 'exact',
      path: API_PATH,
      auth: 'required',
      handler: (req, res, peer) => { void handleApi(req, res, peer) },
    }))
    disposeAgentCreated = ctx.on('agent/created', payload => {
      const task = Promise.resolve().then(() => onAgentCreated(payload))
      pendingAgentCreatedHooks.add(task)
      task.then(() => pendingAgentCreatedHooks.delete(task), () => pendingAgentCreatedHooks.delete(task))
      return task
    })
    disposers.push(() => { disposeAgentCreated?.(); disposeAgentCreated = undefined })
    disposers.push(ctx.on('agent/turn-stopping', onTurnStopping))
    disposers.push(ctx.on('agent/pre-step', onPreStep))
    disposers.push(ctx.on('agent/status', onAgentStatus))
    disposers.push(ctx.on('agent/inbox/claimed', onInboxClaimed))
    disposers.push(ctx.on('agent/disposed', onAgentDisposed))
    disposers.push(ctx.on('session/event', onSessionEvent))
    disposers.push(ctx.on('subagent/start', onSubagentStart))
    disposers.push(ctx.on('subagent/end', onSubagentEnd))
    disposers.push(ctx.on('workflow/agent-start', onWorkflowAgentStart))
    for (const agent of ctx.agents.list()) {
      if (agent.session?.header?.origin !== 'subagent') ensureRoot(agent)
    }
    recoverPendingFiles()
    return async () => {
      if (disposed || unloading) return
      unloading = true
      disposeAgentCreated?.()
      disposeAgentCreated = undefined
      for (const timer of timers) clearTimeout(timer)
      timers.clear()
      await Promise.allSettled([...pendingAgentCreatedHooks])
      await flushAllPending('plugin-unload')
      for (const rm of rootMeta.values()) saveCheckpoint(rm)
      disposed = true
      creationReservations.clear()
      cancellationTombstones.clear()
      for (const timer of timers) clearTimeout(timer)
      timers.clear()
      for (const dispose of disposers.reverse()) {
        try { dispose() } catch { /* best effort */ }
      }
    }
  }, 'subagent-orchestrator: host')
}
