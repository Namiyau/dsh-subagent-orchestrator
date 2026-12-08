<p align="center">
  <img src="icon.svg" alt="Subagent Orchestrator icon" width="112">
</p>

<h1 align="center">dsh-subagent-orchestrator</h1>

<p align="center"><b>让并行委派有章法，让结果回来有顺序。</b><br>
面向 DeepSeek Harness 的子智能体策略、批次唤醒与生命周期监控插件。</p>

<p align="center">
  <b>简体中文</b> ·
  <a href="README.ja.md">日本語</a> ·
  <a href="README.en.md">English</a>
</p>

<p align="center">
  <img alt="version" src="https://img.shields.io/badge/version-1.0.1-5b7cfa?style=flat-square">
  <img alt="DSH" src="https://img.shields.io/badge/DSH-0.2.3--alpha.2-6b7280?style=flat-square">
  <img alt="tests" src="https://img.shields.io/badge/isolated%20tests-4%20suites%20passed-2fbf8f?style=flat-square">
</p>

<p align="center">
  <a href="docs/DETAIL.md">功能与技术说明</a> ·
  <a href="tests/">隔离测试</a> ·
  <a href="https://github.com/Namiyau/dsh-subagent-orchestrator/issues">问题反馈</a>
</p>

---

## 先说人话

子智能体越多，越容易碰上几件麻烦事：结果零散地回来、真正有依赖的任务却没等齐、取消后还有迟到的启动、会话恢复时状态对不上。

`dsh-subagent-orchestrator` 给 DSH 加一层可配置、可观察的委派管理：按会话或项目控制策略、模型与资源限制；把一轮里启动的子智能体组织成批次；跟踪结果投递、等待和取消恢复。

## 它能做什么

### 🧭 会话与项目策略

设置按 **会话 > 项目 > 原版全局** 解析。会话和项目层只有在启用“独立配置”后才覆盖上层；关闭后就完整继承。原版全局配置只读，插件不会改写它。

| 策略 | 作用 |
| --- | --- |
| 原版 | 不额外限制委派策略 |
| 禁止委派 | 阻止该根会话树启动子智能体 |
| 智能委派 | 提示 Agent 评估难度、并行价值、专业分工与成本 |
| 积极委派 | 鼓励有效拆分、并行、分工与交叉验证 |

策略控制与配置继承相互独立。

### 🔐 模型授权与全树资源限制

- 从 DSH 模型目录读取可用的提供方、模型与思考深度组合；自定义授权池采用严格匹配。
- 限制根会话整棵子智能体树的递归深度、同时活动数量、累计启动数，以及可选 Token 预算。
- 派发前和子智能体创建时都会检查，避免子智能体通过递归委派绕过树级限制。

**原版上限仍然优先。** 插件可以把限制调得更低或收窄模型池，但不能突破原版管理器的深度、容量或模型路由上限；界面会展示实际生效值及被截断的配置。

### 🧩 批次、唤醒与依赖

Agent 可在同一步调用 `subagent_batch_plan`，然后启动相应子智能体，声明：

- 依赖哪些批次（`depends_on`）；
- 唤醒条件：全部结果、首个结果、首个错误，或指定成员完成；
- 预期子任务名称，方便在每个成员启动后封口计划。

正常结果路径下，依赖批次交付前，下游批次不会因普通结果唤醒根 Agent。为及时报告失败、停滞或超时，以及处理插件卸载、关闭独立配置等清理场景，Host 会在这些例外路径绕过依赖栅栏，提前投递终态结果或状态通知；这不会伪造前置批次已完成，前置结果仍会独立追踪和投递。每个子任务的终态结果分别追踪；批次只有在成员全部终态且结果完成投递后才关闭。没有显式计划时仍可按轮次/步骤聚合，但插件无法推断任务的语义依赖。

### ⏱️ 自适应等待与可恢复性

不使用固定的长超时：检查间隔会根据进展调整，并对长时间无进度的批次发出一次状态通知后继续监控。根会话离线时，待投递结果会持久化并在根会话恢复时继续处理；完整结果保存在本机文本文件中，可按需查看。

取消恢复以具体 activation 的 `(sessionId, runId)` 区分。若同一个 Session ID 被新一轮复用，旧 run 的取消状态不会传给新 run；旧 run 的迟到结束事件也只会清理自己的记录。未收到匹配的 `subagent/end` 前，取消 tombstone 会保留，以免把 `agent/disposed` 错当成确定的终态。

### 🌳 实时子智能体视图

在 DSH 会话中查看子智能体树、批次与依赖、等待/唤醒状态、模型与思考深度、Token/耗时、结果和调度日志；也能查看会话、项目与原版全局配置的生效来源。

## 安装

**版本声明：插件 1.0.1，兼容 DeepSeek Harness `^0.2.3-alpha.2`。** `engines.dsh` 声明此兼容范围。四套隔离测试使用 DSH 随附的 Node、模拟 Host 和 Client UI 测试桩；它们不是在真实 DSH 会话中的 Host/UI 集成测试。其他 DSH 版本未在本仓库单独验证。详见[变更日志](CHANGELOG.md)。

1. 克隆本仓库：

   ```bash
   git clone https://github.com/Namiyau/dsh-subagent-orchestrator.git
   ```

2. 在 DSH 打开 **设置 → 插件 → 添加插件**，选择克隆后的 `dsh-subagent-orchestrator` 目录。
3. 在新会话的 **Subagents / 子智能体** 视图中检查状态并设置独立策略。

本仓库提供的是 DSH 本地插件包源码，不是 npm 发布包；无需 `npm install`。

## 运行隔离测试

需要 Node.js（或 DSH 随附的 Node）。测试只使用 Node 内置模块，不连接真实会话或模型服务：

```bash
npm test
```

也可以单独运行：

```bash
node tests/host.test.mjs
node tests/recovery.test.mjs
node tests/watchdog.test.mjs
node tests/client.test.mjs
```

测试使用模拟 Host、Client UI hook 测试桩和临时 profile 数据目录。它们覆盖策略/批次行为、待投递结果恢复、取消失败与晚到启动、HMR 生命周期恢复、Session ID 复用时的 runId 隔离，以及界面异步请求与会话草稿隔离；**不等同于在真实 DSH 会话中启用插件或验证实际渲染 UI**。

## 边界与注意事项

- 原版子智能体管理器的容量、深度和路由检查不可被插件绕过；高于原版上限的值会被截断。
- 原版 `subagent` 工具不携带语义依赖信息；要让依赖关系生效，Agent 必须调用 `subagent_batch_plan`。
- Token 预算基于提供方提交的 usage 记录；不报告 usage 的提供方无法准确计量。
- Workflow 脚本可在脚本内部指定路由；插件会在各子智能体创建时检查，但不会静态改写脚本。
- 插件使用 profile 本地文件保存设置、检查点与待处理结果；不会修改 DSH 原版全局设置。
- 这是委派协调与策略插件，不是操作系统沙箱，也不保证第三方工具自身的行为。

## 更多

- [变更日志](CHANGELOG.md)
- [完整功能与技术说明](docs/DETAIL.md)
- [隔离测试源码](tests/)
- [反馈问题](https://github.com/Namiyau/dsh-subagent-orchestrator/issues)
