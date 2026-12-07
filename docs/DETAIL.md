# Subagent Orchestrator

Adds a **Subagents** view beside Conversation and Trajectory, plus a Host-side
policy engine for native subagent delegation.

## Configuration layers

- **Native global** — read from the installed `subagents` and
  `subagentModelSelection` settings. It is never modified.
- **Project** — keyed by the root Session's working directory.
- **Session** — keyed by the root Session id.

Resolution is `Session > Project > Native global`. A layer is ignored until its
**Independent configuration** switch is enabled. Every policy decision reads the
live value, so changes apply to the next delegation without reloading DSH.

## Strategies

0. Native — no extra delegation prompt or guard restriction; automatic wait and
   batch delivery still run when an independent configuration is active.
1. Disabled — the Host denies `subagent`, `subagent_fork`, `spawn_teammate` and
   `workflow`, and rejects child creation through `agent/created`.
2. Smart — prompt guidance for difficulty, dependency, parallel-value and cost
   assessment; no separate evaluator agent or extra LLM request.
3. Aggressive — prompt guidance for active splitting, parallel execution,
   specialist division and cross-validation, with the same Host limits.

Strategy and configuration inheritance are independent.

## Models and limits

The model catalog is read from `ctx.llm.listProviders()` / `listModels()` and
each exact route's reasoning efforts from `resolveModelInfo()`. The selected
provider/model/effort combinations form a strict authorization pool. The Host
checks explicit delegation arguments before dispatch and the resolved child route
in `agent/created`. An unavailable route may fall back only to another authorized
combination.

Limits are shared by the root Session and its full subagent tree:

- maximum recursion depth,
- maximum simultaneously active children,
- cumulative launches for the root Session,
- optional root-tree token budget.

Capacity is enforced before dispatch and again during child creation; a child
cannot bypass a tree limit by delegating recursively.

### Native ceiling

The native subagent manager still owns its own capacity, depth and model-route
checks. An independent configuration can lower those limits and can narrow the
model pool, but it cannot expand them without changing the native global setting.
The view shows both the desired and effective values and marks a capped field.
For example, if the native `maxDepth` is 1 and the independent value is 3, the
effective maximum is 1. If native model selection is disabled, the official tool
limits explicit child routes to the parent route; the independent pool can only
restrict that set.

## Batched wakeups and dependencies

When an independent configuration is active and the strategy is not `1`, the
Host aggregates ordinary `subagent-settled` notices. Settlement notices are
cached at the root's `agent/pre-step`; an otherwise empty step is rejected, so no
extra model request is made.

The main agent can call `subagent_batch_plan` in the same step before the
delegation calls. It declares:

- batch-level `depends_on` batch ids;
- `wake_on`: `all`, `first_result`, `first_error`, or `required`;
- `required` child names;
- optional expected `children` names, so several plans can coexist in one step.

On the normal result path, a dependent batch waits until its dependencies are
delivered. Critical results, stalled/timeout notifications, plugin unload, and
disabling independent configuration explicitly bypass this barrier so error
reporting and cleanup are not blocked; an early delivery does not mark a
prerequisite as delivered. Individual child results are tracked and delivered
one by one. A batch closes only when every child is terminal and every terminal
result has been delivered. An exceptional early delivery does not prevent later
results from being delivered.

If the root is running, delivery uses `steer`; if idle, one `followup` wakes it.
Results for a cancelled turn are dropped. The aggregate contains a structured
summary, a bounded result preview and the absolute path of a retained full-result
text file. The model can read that file on demand with the native `read` tool; the
Subagents view also opens it.

## Adaptive waiting

There is no fixed 20-minute batch deadline. Each batch has a progress timestamp,
a check interval that starts small and backs off to a bounded maximum, and a
per-batch stall threshold derived from the number of still-running children.
Checks inspect only Host state and live agent status; they do not call the model
or the LLM catalog.

- Progress (start, token usage, settlement, end) resets the interval and the
  stall notice.
- If a child is idle with no pending inbox input and no end event after a grace
  period, the Host treats that activation as terminal with an explicit note.
- If a batch stalls, the Host delivers one status notice and keeps monitoring.
  Later terminal results are still delivered.
- If the root is offline, pending results are persisted and recovered when the
  root becomes live again.

The timing constants have internal `DSH_SUBAGENT_ORCHESTRATOR_*` environment
overrides used by isolated tests; they are not exposed as user settings.

## Lifecycle safety

The plugin writes lightweight checkpoints and pending-result documents under its
profile data directory. Before disabling, restoring native behavior, hot
unloading or unloading, it attempts to deliver all terminal undelivered results;
if the root is offline it persists them for recovery. A successful recovery
removes the pending document. Full child results are also retained as text files
for on-demand reads.

Started cancellation records are scoped by `(sessionId, runId)`, so reuse of a
Session ID by a later activation does not transfer an earlier run's cancellation.
Unclosed tombstones remain checkpointed until the matching `subagent/end`; the
runtime does not define `agent/disposed` or a missing session as a terminal event.

## Limitations

- The native `subagent` tool schema does not carry dependency metadata. Real
  dependencies require the main agent to call `subagent_batch_plan`; without it,
  the Host still batches by turn/step but cannot know semantic dependencies.
- The native subagent manager and native delegation tool impose their own ceiling.
  Independent values above that ceiling are reported and capped, not bypassed.
- A workflow script can name arbitrary routes inside its script; those routes are
  checked when each child agent is created, but the script cannot be statically
  rewritten by this plugin.
- Token accounting uses the usage records committed by the provider. A provider
  that reports no usage cannot be metered.
- The model catalog is adapter-owned and may be incomplete or temporarily
  unavailable; the view labels such routes as unavailable.
- The plugin uses profile-local JSON files for its own settings, checkpoints and
  pending results. It never edits the profile's `cordis.patch.yml` and never
  changes native global values.
