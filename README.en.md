<p align="center">
  <img src="icon.svg" alt="Subagent Orchestrator icon" width="112">
</p>

<h1 align="center">dsh-subagent-orchestrator</h1>

<p align="center"><b>Coordinate parallel subagents. Get their results back in order.</b><br>
A DeepSeek Harness plugin for delegation policy, batched wakeups, and lifecycle monitoring.</p>

<p align="center">
  <a href="README.md">简体中文</a> ·
  <a href="README.ja.md">日本語</a> ·
  <b>English</b>
</p>

<p align="center">
  <img alt="version" src="https://img.shields.io/badge/version-1.0.1-5b7cfa?style=flat-square">
  <img alt="DSH" src="https://img.shields.io/badge/DSH-0.2.3--alpha.2-6b7280?style=flat-square">
  <img alt="tests" src="https://img.shields.io/badge/isolated%20tests-4%20suites%20passed-2fbf8f?style=flat-square">
</p>

<p align="center">
  <a href="docs/DETAIL.md">Features &amp; technical notes</a> ·
  <a href="tests/">Isolated tests</a> ·
  <a href="https://github.com/Namiyau/dsh-subagent-orchestrator/issues">Issues</a>
</p>

---

## Let's be honest

The more subagents you use, the easier it is for results to arrive piecemeal, dependent work to wake too early, late starts to outlive a cancellation, or restored sessions to disagree about state.

`dsh-subagent-orchestrator` adds configurable, observable delegation management to DSH: control policy, models, and resource limits per session or project; organize child agents into batches; and track delivery, waiting, and cancellation recovery.

## What it does

### 🧭 Session and project policies

Settings resolve in **Session > Project > Native global** order. A session or project layer overrides its parent only when independent configuration is enabled. Native global settings are read-only and are never changed by this plugin.

| Strategy | What it means |
| --- | --- |
| Native | Add no extra delegation restriction |
| Disabled | Block subagent starts from this root session tree |
| Smart | Guide the Agent to weigh difficulty, parallelism, specialization, and cost |
| Aggressive | Encourage useful splitting, parallel work, specialization, and cross-checking |

Strategy and configuration inheritance are independent.

### 🔐 Model authorization and tree-wide limits

- Read provider/model/reasoning-effort combinations from the DSH model catalog; a custom authorization pool uses strict matching.
- Set recursion depth, concurrently active children, cumulative launches, and an optional token budget for the root session's entire subagent tree.
- Check before dispatch and again when a child is created, so recursive delegation cannot bypass tree limits.

**Native ceilings still win.** The plugin can lower limits or narrow the authorized model pool, but cannot exceed native depth, capacity, or route restrictions. The UI shows effective values and marks capped settings.

### 🧩 Batches, wake conditions, and dependencies

Before starting related children in the same step, the Agent can call `subagent_batch_plan` to declare:

- batch dependencies (`depends_on`);
- a wake condition: all results, first result, first error, or selected required members;
- expected child names, so the plan can seal as each member starts.

On the normal result path, a dependent batch does not wake the root Agent with ordinary results until its dependencies have been delivered. To avoid blocking failure/stall/timeout reporting or cleanup during plugin unload and independent-configuration disablement, those exceptional paths bypass the dependency barrier and may deliver a terminal result or status notice early. This does not mark a prerequisite complete; prerequisite results remain independently tracked and delivered. Terminal results are tracked individually, and a batch closes only when all members are terminal and their results have been delivered. Without an explicit plan, the plugin can still aggregate by turn/step, but cannot infer semantic dependencies.

### ⏱️ Adaptive waiting and recovery

There is no fixed long timeout. Check intervals adapt to progress; a stalled batch gets one status notice and remains monitored. If the root session is offline, undelivered results are persisted and resumed when it returns. Full results are retained in local text files for on-demand viewing.

Cancellation recovery identifies each activation by `(sessionId, runId)`. If a Session ID is reused for a new run, the old run's cancellation state is not inherited; a late end event for the old run only clears that run's record. Cancellation tombstones remain until a matching `subagent/end`, because `agent/disposed` is not a definitive terminal boundary.

### 🌳 Live subagent view

Inspect the subagent tree, batches and dependencies, waiting/wake state, model and reasoning effort, tokens and duration, results, and scheduling log from the DSH session. The view also shows whether session, project, or native global configuration is effective.

## Installation

**Version: 1.0.1; DeepSeek Harness compatibility: `^0.2.3-alpha.2`.** `engines.dsh` declares this range. Four isolated suites use DSH's bundled Node, a mocked Host, and a Client UI hook harness; they are not live Host/UI integration checks. Other DSH versions are not individually verified here. See the [changelog](CHANGELOG.md).

1. Clone this repository:

   ```bash
   git clone https://github.com/Namiyau/dsh-subagent-orchestrator.git
   ```

2. In DSH, open **Settings → Plugins → Add plugin** and select the cloned `dsh-subagent-orchestrator` directory.
3. In a new session, open the **Subagents** view to inspect state and configure an independent policy.

This is a local DSH plugin bundle, not an npm release. No `npm install` is needed.

## Run the isolated tests

Use Node.js (or the Node runtime bundled with DSH). Tests use only Node built-ins and do not connect to live sessions or model services.

```bash
npm test
```

Or run a suite individually:

```bash
node tests/host.test.mjs
node tests/recovery.test.mjs
node tests/watchdog.test.mjs
node tests/client.test.mjs
```

The tests use a mocked Host, a Client UI hook harness, and temporary profile data. They cover policy/batch behavior, recovery of undelivered results, failed cancellation and late starts, HMR lifecycle recovery, runId isolation when a Session ID is reused, and UI request/draft isolation. **They do not activate the plugin in a live DSH session or verify rendered UI.**

## Boundaries and caveats

- Native subagent-manager capacity, depth, and route checks cannot be bypassed; values above native ceilings are capped.
- The native `subagent` tool carries no semantic dependency metadata. The Agent must call `subagent_batch_plan` for dependency barriers.
- Token budgets rely on provider-reported usage; providers that report no usage cannot be accurately metered.
- Routes selected inside workflow scripts are checked when each child is created; the plugin does not statically rewrite scripts.
- Settings, checkpoints, and pending results use profile-local files. Native global DSH settings are not modified.
- This is a delegation coordination and policy plugin, not an OS sandbox; it cannot guarantee third-party tool behavior.

## More

- [Changelog](CHANGELOG.md)
- [Features and technical notes](docs/DETAIL.md)
- [Isolated test sources](tests/)
- [Issues](https://github.com/Namiyau/dsh-subagent-orchestrator/issues)
