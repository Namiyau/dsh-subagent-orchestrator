# Changelog

## [1.0.1] — 2026-12-08

### 中文

**稳定性与调度**
- 并发子智能体创建前原子预留累计启动额度，避免竞态超限。
- 修复 `first_error` 在所有成员成功结束时未交付结果的边界情况；保留 `agent/pre-step` 上游返回消息。
- 为 `agent/disposed` 早于 `subagent/end` 增加有界宽限期；恢复扫描立即启动、合并并提前截止，读取失败或日志暂空时最多重试五次；卸载会取消读取并阻止旧代扫描回写检查点。
- Workflow 子智能体从普通批次中剥离；剥离后空批次立即作为无操作批次关闭，不再产生无关停滞通知。
- 投递队列在异步唤醒期间保持可取消、可恢复；按每个 activation 的结果版本确认发送，旧 fallback 回调不会吞掉迟到的真实结果；版本化待投递日志避免旧检查点重放；卸载时只持久化待处理结果，不唤醒根会话。
- 按已安装 DSH 原生模型选择服务返回的精确提供方/模型路由限制子智能体；服务关闭时限制为父路由，回退只选择已授权且可用的路由。
- 配置写入和导入先验证并构造候选快照，再 fsync 临时文件并原子替换；存储失败会向 API 返回错误，且不会发布部分内存变更。

**Client**
- 隔离会话与配置范围的草稿；丢弃过期响应；按会话 ID 共享配置变更锁，避免切换会话或重挂载时并发写入。
- 复制配置、应用项目配置和保存预设时使用操作开始时的草稿快照；导出仍导出已保存配置；预设和导入编辑状态不会串到其他会话。

**验证**
- 通过四套隔离回归：Host、恢复、看门狗、Client。
- 测试使用 DSH 随附 Node、模拟 Host 与 Client hook 测试桩；没有在运行中的 DSH/Host 中安装或激活，也未做真实会话 UI 集成测试。

### English

**Stability and scheduling**
- Reserve cumulative launch slots synchronously before concurrent child-creation hooks can oversubscribe the limit.
- Fix `first_error` delivery when all members succeed and preserve upstream messages returned by `agent/pre-step`.
- Add a bounded grace period for `agent/disposed` preceding `subagent/end`; start recovery immediately, coalesce/advance deadlines, retry transient failures or empty snapshots up to five times, and abort reads/prevent stale checkpoint writes during unload.
- Detach Workflow-owned children from ordinary batches and close empty batches as no-ops, preventing unrelated stalled notices.
- Keep delivery items cancellable and recoverable while asynchronous wakes are in flight; verify per-activation result revisions so an older fallback acceptance cannot consume a late real-result correction. Versioned pending journals prevent stale-checkpoint replay. Plugin unload persists pending work without waking root sessions.
- Enforce exact provider/model routes authorized by the installed native DSH model-selection service; when disabled, cap children to the parent route and only fall back to available authorized routes.
- Stage configuration mutations/imports, fsync a unique temporary file, and atomically replace the store before publishing in memory. Persistence failures are reported without partial in-memory changes.

**Client**
- Isolate drafts by session and configuration scope; ignore stale responses and share mutation locks by session ID across view generations/remounts.
- Use operation-start draft snapshots for copy/project-apply/preset-save paths, keep export limited to saved configuration, and keep preset/import editor state session-scoped.

**Verification**
- Four isolated regression suites pass: Host, recovery, watchdog, and Client.
- Tests use DSH's bundled Node, a mocked Host, and a Client hook harness. The live DSH/Host was not modified or restarted, and no live-session UI integration test was performed.
