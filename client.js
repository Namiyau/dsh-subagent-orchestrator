window.__ModuleLoader__.load({
  id: '@local/dsh-subagent-orchestrator',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const NS = 'subagent-orchestrator'
    const mutationLockKey = Symbol.for('@local/dsh-subagent-orchestrator/mutation-locks')
    let mutationLockRegistry
    function getMutationLockRegistry() {
      let registry = window[mutationLockKey]
      if (!registry || !(registry.locks instanceof Map) || !(registry.listeners instanceof Set)) {
        registry = {
          locks: new Map(),
          listeners: new Set(),
          publish(...event) {
            for (const listener of [...this.listeners]) {
              try { listener(...event) } catch { /* one view must not block other lock subscribers */ }
            }
          },
          subscribe(listener) {
            this.listeners.add(listener)
            listener()
            return () => this.listeners.delete(listener)
          },
        }
        window[mutationLockKey] = registry
      }
      return registry
    }

    const EN = {
      tab: 'Subagents',
      title: 'Subagent Orchestrator',
      subtitle: 'Policy, models, limits and live tree for this root session',
      refresh: 'Refresh',
      loading: 'Loading orchestrator state…',
      error: 'Could not load orchestrator state',
      retry: 'Retry',
      source: 'Effective source',
      sourceSession: 'Session override',
      sourceProject: 'Project override',
      sourceOfficial: 'Native global',
      sourceDefault: 'Built-in default',
      enabled: 'Independent configuration',
      enabledHint: 'When off, this level fully inherits the native subagent settings.',
      strategy: 'Delegation strategy',
      strategy0: '0 · Native',
      strategy1: '1 · Disabled',
      strategy2: '2 · Smart',
      strategy3: '3 · Aggressive',
      strategy0Hint: 'Follow the official native delegation logic.',
      strategy1Hint: 'Forbid starting subagents from this root tree.',
      strategy2Hint: 'Delegate when difficulty, parallelism or specialization clearly pays off.',
      strategy3Hint: 'Actively split, parallelize, specialize and cross-check, without meaningless delegation.',
      limits: 'Resource limits',
      maxDepth: 'Maximum recursion depth',
      maxActive: 'Maximum active subagents',
      maxLaunches: 'Cumulative launches',
      tokenBudget: 'Optional token budget',
      inherit: 'Inherit',
      unlimited: 'Unlimited',
      models: 'Model authorization',
      modelsInherit: 'Inherit native model selection',
      modelsCustom: 'Use a strict authorized pool',
      modelsHint: 'Only checked provider/model/effort combinations may be used by child agents.',
      efforts: 'Reasoning efforts',
      defaultEffort: 'Default / omitted',
      noReasoning: 'No reasoning efforts advertised',
      unavailable: 'Unavailable',
      unavailableConfigured: 'Unavailable / configured',
      all: 'all',
      emptyResult: '(empty)',
      recovered: 'Reconstructed',
      recoveredHint: 'Best-effort result reconstructed from committed local session events; the original subagent/end event was not replayed.',
      save: 'Save',
      saving: 'Saving…',
      saved: 'Saved',
      resetNative: 'Restore native',
      savePreset: 'Save preset',
      presetName: 'Preset name',
      presets: 'Presets',
      applyPreset: 'Apply preset',
      copyConfig: 'Copy config',
      applyProject: 'Apply to current project',
      export: 'Export JSON',
      import: 'Import JSON',
      importHint: 'Paste an exported orchestrator JSON document.',
      copyJson: 'Copy JSON',
      copied: 'Copied',
      apply: 'Apply',
      cancel: 'Cancel',
      monitor: 'Live monitor',
      tree: 'Subagent tree',
      noChildren: 'No child agents in this tree yet.',
      status: 'Status',
      idle: 'Idle',
      running: 'Running',
      completed: 'Completed',
      failed: 'Failed',
      aborted: 'Aborted',
      maxTokens: 'Max tokens',
      refusal: 'Refused',
      model: 'Model',
      effort: 'Effort',
      tokens: 'Tokens',
      duration: 'Duration',
      batch: 'Batch',
      batches: 'Task batches',
      noBatches: 'No batches recorded.',
      waiting: 'Waiting',
      notWaiting: 'Not waiting',
      wakeReason: 'Wake reason',
      dependsOn: 'Depends on',
      resources: 'Resources',
      active: 'Active',
      launches: 'Launches',
      budget: 'Budget',
      log: 'Scheduling log',
      noLog: 'No scheduling events yet.',
      root: 'Root session',
      project: 'Project',
      childCount: 'children',
      viewResult: 'View full result',
      close: 'Close',
      configTitle: 'Configuration',
      resultTitle: 'Subagent result',
      presetSaved: 'Preset saved',
      presetApplied: 'Preset applied',
      projectApplied: 'Applied to project',
      resetDone: 'Native behavior restored',
      importDone: 'Configuration imported',
      invalidJson: 'Invalid JSON',
      nativeNote: 'Native global settings are read-only and are never modified by this plugin.',
      warning: 'Warning',
      catalogLoading: 'Loading model catalog…',
      catalogError: 'Model catalog unavailable',
      selectAll: 'Select all available',
      clear: 'Clear',
      sessionScope: 'Session',
      projectScope: 'Project',
      effectiveConfig: 'Effective configuration',
      officialGlobal: 'Native global',
      turn: 'Turn',
      step: 'Step',
      started: 'Started',
      finished: 'Finished',
      pending: 'Pending',
      partial: 'Partial batch',
      stale: 'Stale after cancellation',
      plan: 'Plan',
      wakeOn: 'Wake barrier',
      delivered: 'Delivered',
      pendingResults: 'Pending results',
      nativeCapNote: 'Some requested limits exceed the official native ceiling and are capped at runtime. Lower or equal limits are enforced by this plugin; higher values cannot bypass the native manager.',
      checkpoint: 'Checkpoint',
      unsavedDraft: 'Unsaved draft',
      savedLayer: 'Saved layer',
      effectiveStatus: 'Effective policy',
      enabledState: 'Enabled',
      disabledState: 'Disabled',
      draftOnlyHint: 'Draft changes are local to this scope until saved. Effective values below come from saved policy; Apply to Project, Copy and Save Preset use the current draft snapshot.',
      actualRoutes: 'Actual authorized routes',
      actualLimits: 'Actual limits',
      noRoutes: 'No authorized routes',
    }

    const ZH = {
      ...EN,
      tab: '子智能体',
      title: '子智能体调度管理器',
      subtitle: '当前根会话的策略、模型、限制与实时子智能体树',
      refresh: '刷新',
      loading: '正在加载调度状态…',
      error: '无法加载调度状态',
      retry: '重试',
      source: '生效来源',
      sourceSession: '会话覆盖',
      sourceProject: '项目覆盖',
      sourceOfficial: '原版全局',
      sourceDefault: '内置默认',
      enabled: '启用独立配置',
      enabledHint: '关闭时完整继承原版子智能体设置。',
      strategy: '委派策略',
      strategy0: '0 · 原版',
      strategy1: '1 · 禁止委派',
      strategy2: '2 · 智能委派',
      strategy3: '3 · 积极委派',
      strategy0Hint: '遵循官方原生委派逻辑。',
      strategy1Hint: '禁止从该根会话树启动任何子智能体。',
      strategy2Hint: '当任务难度、并行价值或专业分工明显值得时才委派。',
      strategy3Hint: '充分利用任务拆分、并行执行、专业分工与交叉验证，但避免无意义委派。',
      limits: '资源限制',
      maxDepth: '最大递归深度',
      maxActive: '最大同时活动数量',
      maxLaunches: '累计启动数量',
      tokenBudget: '可选 Token 预算',
      inherit: '继承',
      unlimited: '不限制',
      models: '模型授权',
      modelsInherit: '继承原版模型选择',
      modelsCustom: '使用严格授权组合池',
      modelsHint: '子智能体只能使用已勾选的提供方、模型与思考深度组合。',
      efforts: '思考深度',
      defaultEffort: '默认 / 不指定',
      noReasoning: '该模型未公布思考深度',
      unavailable: '不可用',
      unavailableConfigured: '不可用 / 已配置',
      all: '全部',
      emptyResult: '（空）',
      recovered: '日志重建',
      recoveredHint: '根据已提交的本地会话事件尽力重建；原始 subagent/end 事件未重放。',
      save: '保存',
      saving: '保存中…',
      saved: '已保存',
      resetNative: '恢复原版',
      savePreset: '保存预设',
      presetName: '预设名称',
      presets: '预设',
      applyPreset: '应用预设',
      copyConfig: '复制配置',
      applyProject: '应用到当前项目',
      export: '导出 JSON',
      import: '导入 JSON',
      importHint: '粘贴导出的调度管理器 JSON 文档。',
      copyJson: '复制 JSON',
      copied: '已复制',
      apply: '应用',
      cancel: '取消',
      monitor: '实时监控',
      tree: '子智能体树',
      noChildren: '该树尚无子智能体。',
      status: '状态',
      idle: '空闲',
      running: '运行中',
      completed: '已完成',
      failed: '失败',
      aborted: '已中止',
      maxTokens: '达到 Token 上限',
      refusal: '拒绝执行',
      model: '模型',
      effort: '思考深度',
      tokens: 'Token',
      duration: '耗时',
      batch: '批次',
      batches: '任务批次',
      noBatches: '暂无批次记录。',
      waiting: '等待中',
      notWaiting: '未等待',
      wakeReason: '唤醒原因',
      dependsOn: '依赖',
      resources: '资源使用',
      active: '活动',
      launches: '累计启动',
      budget: '预算',
      log: '调度记录',
      noLog: '暂无调度事件。',
      root: '根会话',
      project: '项目',
      childCount: '个子智能体',
      viewResult: '查看完整结果',
      close: '关闭',
      configTitle: '配置',
      resultTitle: '子智能体结果',
      presetSaved: '预设已保存',
      presetApplied: '预设已应用',
      projectApplied: '已应用到项目',
      resetDone: '已恢复原版行为',
      importDone: '配置已导入',
      invalidJson: 'JSON 无效',
      nativeNote: '原版全局设置只读，本插件不会修改它。',
      warning: '警告',
      catalogLoading: '正在加载模型目录…',
      catalogError: '模型目录不可用',
      selectAll: '全选可用组合',
      clear: '清空',
      sessionScope: '会话',
      projectScope: '项目',
      effectiveConfig: '当前生效配置',
      officialGlobal: '原版全局',
      turn: '轮次',
      step: '步骤',
      started: '开始',
      finished: '结束',
      pending: '等待',
      partial: '部分批次',
      stale: '取消后已过期',
      plan: '计划',
      wakeOn: '唤醒条件',
      delivered: '已投递',
      pendingResults: '未投递结果',
      nativeCapNote: '部分请求值超过原版运行层上限，会在运行时被原版上限截断。低于或等于原版上限的独立配置由本插件强制执行；更高的值无法绕过原版管理器。',
      checkpoint: '检查点',
      unsavedDraft: '草稿未保存',
      savedLayer: '已保存层',
      effectiveStatus: '实际生效策略',
      enabledState: '已启用',
      disabledState: '已停用',
      draftOnlyHint: '此作用域的修改仅为本地草稿，保存后才会影响生效策略。下方生效值来自已保存策略；应用到项目、复制与保存预设使用请求时的草稿快照。',
      actualRoutes: '实际授权路由',
      actualLimits: '实际限制',
      noRoutes: '没有可用授权路由',
    }

    const LOCALES = { en: EN, zh: ZH, ja: EN, es: EN, fr: EN, de: EN, ru: EN, pt: EN }

    const CSS = `
      .sao-root{box-sizing:border-box;width:100%;min-width:0;max-width:1120px;margin:0 auto;padding:clamp(14px,2vw,22px) clamp(12px,2vw,24px) 96px;color:var(--dsw-alias-label-primary);font-size:13px;line-height:1.5}
      .sao-root *{box-sizing:border-box}
      .sao-root .sao-layout{width:100%;min-width:0;container-type:inline-size;container-name:sao}
      .sao-root .sao-head{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;margin-bottom:18px;flex-wrap:wrap;min-width:0}
      .sao-root .sao-head-copy{flex:1 1 320px;min-width:0}
      .sao-root .sao-title{font-size:20px;font-weight:650;line-height:1.25;margin:0 0 4px;overflow-wrap:anywhere}
      .sao-root .sao-sub{margin:0;color:var(--dsw-alias-label-secondary);font-size:12.5px;overflow-wrap:anywhere}
      .sao-root .sao-head-actions{display:flex;gap:8px;align-items:center;flex:0 1 auto;min-width:0;max-width:100%;flex-wrap:wrap;justify-content:flex-end}
      .sao-root .sao-badge{display:inline-flex;align-items:center;gap:6px;min-width:0;max-width:100%;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-2);border-radius:999px;padding:3px 9px;font-size:11.5px;color:var(--dsw-alias-label-secondary);white-space:normal;overflow-wrap:anywhere}
      .sao-root .sao-dot{width:7px;height:7px;border-radius:50%;background:var(--dsw-alias-state-idle-primary);flex:none}
      .sao-root .sao-dot.running{background:var(--dsw-alias-state-success-primary)}
      .sao-root .sao-dot.waiting{background:var(--dsw-alias-state-business-primary)}
      .sao-root .sao-dot.error{background:var(--dsw-alias-state-error-primary)}
      .sao-root .sao-card{min-width:0;background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1);border-radius:12px;padding:16px 18px;margin-bottom:14px}
      .sao-root .sao-card-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:12px;flex-wrap:wrap;min-width:0}
      .sao-root .sao-card-head>*{min-width:0;max-width:100%}
      .sao-root .sao-card-title{font-size:14px;font-weight:620;margin:0;overflow-wrap:anywhere}
      .sao-root .sao-muted{color:var(--dsw-alias-label-secondary)}
      .sao-root .sao-small{font-size:11.5px}
      .sao-root .sao-tiny{font-size:11px}
      .sao-root .sao-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;min-width:0}
      .sao-root .sao-field{display:flex;flex-direction:column;gap:5px;min-width:0}
      .sao-root .sao-field label,.sao-root .sao-label{font-size:11.5px;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}
      .sao-root .sao-input,.sao-root .sao-select{height:32px;min-width:0;max-width:100%;border:1px solid var(--dsw-alias-border-l1);border-radius:7px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);padding:0 9px;font:inherit}
      .sao-root .sao-input:focus,.sao-root .sao-select:focus{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-1px}
      .sao-root .sao-input::placeholder{color:var(--dsw-alias-label-tertiary)}
      .sao-root .sao-btn{min-width:0;max-width:100%;min-height:30px;height:auto;border:1px solid var(--dsw-alias-border-l1);border-radius:7px;background:transparent;color:var(--dsw-alias-label-primary);padding:5px 11px;font:inherit;font-size:12px;line-height:1.3;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:6px;white-space:normal;overflow-wrap:anywhere;text-align:center}
      .sao-root .sao-btn:hover{background:var(--dsw-alias-interactive-bg-hover)}
      .sao-root .sao-btn:disabled{opacity:.45;cursor:not-allowed}
      .sao-root .sao-btn.primary{background:var(--dsw-alias-button-primary-fill);color:var(--dsw-alias-label-primary-foreground);border-color:transparent}
      .sao-root .sao-btn.primary:hover{background:var(--dsw-alias-button-primary-hover)}
      .sao-root .sao-btn.danger{color:var(--dsw-alias-state-error-primary);border-color:var(--dsw-alias-state-error-primary)}
      .sao-root .sao-btn.sm{min-height:26px;padding:4px 8px;font-size:11.5px}
      .sao-root .sao-row{display:flex;align-items:center;gap:10px;flex-wrap:wrap;min-width:0}
      .sao-root .sao-switch{position:relative;width:36px;height:20px;border-radius:999px;background:var(--dsw-alias-bg-layer-3);border:1px solid var(--dsw-alias-border-l1);cursor:pointer;flex:none;padding:0}
      .sao-root .sao-switch[aria-checked="true"]{background:var(--dsw-alias-brand-primary);border-color:transparent}
      .sao-root .sao-switch span{position:absolute;top:2px;left:2px;width:14px;height:14px;border-radius:50%;background:var(--dsw-alias-label-primary-foreground);transition:transform .15s ease}
      .sao-root .sao-switch[aria-checked="true"] span{transform:translateX(16px)}
      .sao-root .sao-seg{display:flex;min-width:0;max-width:100%;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;overflow:visible;flex-wrap:wrap}
      .sao-root .sao-seg button{appearance:none;flex:1 1 auto;min-width:0;max-width:100%;border:0;border-right:1px solid var(--dsw-alias-border-l1);background:transparent;color:var(--dsw-alias-label-secondary);padding:7px 12px;font:inherit;font-size:12px;white-space:normal;overflow-wrap:anywhere;cursor:pointer}
      .sao-root .sao-seg button:last-child{border-right:0}
      .sao-root .sao-seg button[aria-pressed="true"]{background:var(--dsw-alias-interactive-bg-active);color:var(--dsw-alias-label-primary);font-weight:600}
      .sao-root .sao-hint{color:var(--dsw-alias-label-tertiary);font-size:11.5px;margin:6px 0 0;overflow-wrap:anywhere}
      .sao-root .sao-note{color:var(--dsw-alias-label-secondary);font-size:11.5px;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1);border-radius:7px;padding:8px 10px;margin:10px 0 0;overflow-wrap:anywhere}
      .sao-root .sao-metrics{display:flex;gap:8px;flex-wrap:wrap;min-width:0;margin-bottom:12px}
      .sao-root .sao-metric{flex:1 1 110px;min-width:0;max-width:100%;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-2);border-radius:8px;padding:7px 10px;overflow-wrap:anywhere}
      .sao-root .sao-metric b{display:block;font-size:15px;font-weight:650;line-height:1.2;overflow-wrap:anywhere}
      .sao-root .sao-metric span{font-size:10.5px;color:var(--dsw-alias-label-tertiary);overflow-wrap:anywhere}
      .sao-root .sao-tree{display:flex;flex-direction:column;gap:6px;min-width:0}
      .sao-root .sao-node{min-width:0;border:1px solid var(--dsw-alias-border-l1);border-radius:9px;padding:9px 11px;background:var(--dsw-alias-bg-base)}
      .sao-root .sao-node.root{border-color:var(--dsw-alias-brand-primary)}
      .sao-root .sao-node-main{display:flex;align-items:center;gap:8px;min-width:0;flex-wrap:wrap}
      .sao-root .sao-node-name{font-weight:600;font-size:12.5px;min-width:0;overflow-wrap:anywhere;word-break:break-word}
      .sao-root .sao-node-meta{display:flex;gap:10px;flex-wrap:wrap;min-width:0;color:var(--dsw-alias-label-tertiary);font-size:11px;margin-top:3px}
      .sao-root .sao-chip{display:inline-flex;align-items:center;min-width:0;max-width:100%;border:1px solid var(--dsw-alias-border-l1);border-radius:5px;padding:1px 6px;font-size:10.5px;color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-layer-2);white-space:normal;overflow-wrap:anywhere}
      .sao-root .sao-table-scroll{width:100%;max-width:100%;min-width:0;overflow-x:auto;overscroll-behavior-x:contain}
      .sao-root .sao-table{width:100%;min-width:620px;border-collapse:collapse;font-size:11.5px}
      .sao-root .sao-table th{text-align:left;color:var(--dsw-alias-label-tertiary);font-weight:500;padding:5px 7px;border-bottom:1px solid var(--dsw-alias-border-l1);white-space:normal;overflow-wrap:anywhere}
      .sao-root .sao-table td{padding:6px 7px;border-bottom:1px solid var(--dsw-alias-border-l1);vertical-align:top;overflow-wrap:anywhere;word-break:break-word}
      .sao-root .sao-table tr:last-child td{border-bottom:0}
      .sao-root .sao-log{display:flex;flex-direction:column;gap:5px;min-width:0}
      .sao-root .sao-log-row{display:flex;gap:8px;min-width:0;font-size:11.5px;line-height:1.4}
      .sao-root .sao-log-time{color:var(--dsw-alias-label-tertiary);flex:0 0 58px;width:58px;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
      .sao-root .sao-log-kind{flex:0 0 66px;width:66px;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}
      .sao-root .sao-log-text{flex:1 1 200px;min-width:0;overflow-wrap:anywhere;word-break:break-word}
      .sao-root .sao-empty{color:var(--dsw-alias-label-tertiary);font-size:12px;padding:10px 0;overflow-wrap:anywhere}
      .sao-root .sao-error{min-width:0;max-width:100%;border:1px solid var(--dsw-alias-state-error-primary);color:var(--dsw-alias-state-error-primary);background:var(--dsw-alias-bg-layer-2);border-radius:8px;padding:9px 11px;font-size:12px;margin-bottom:12px;display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap;overflow-wrap:anywhere}
      .sao-root .sao-model-group{min-width:0;max-width:100%;border:1px solid var(--dsw-alias-border-l1);border-radius:9px;margin-top:8px;overflow:visible}
      .sao-root .sao-model-head{display:flex;align-items:center;gap:8px;min-width:0;max-width:100%;flex-wrap:wrap;padding:7px 10px;background:var(--dsw-alias-bg-layer-2);border-radius:8px 8px 0 0;font-size:11.5px;font-weight:600;overflow-wrap:anywhere}
      .sao-root .sao-model-row{display:flex;gap:8px;align-items:flex-start;min-width:0;max-width:100%;padding:7px 10px;border-top:1px solid var(--dsw-alias-border-l1)}
      .sao-root .sao-model-row input[type=checkbox],.sao-root .sao-effort input[type=checkbox]{accent-color:var(--dsw-alias-brand-primary);margin:2px 0 0;flex:none}
      .sao-root .sao-model-body{min-width:0;flex:1 1 180px;overflow-wrap:anywhere}
      .sao-root .sao-model-name{min-width:0;font-size:12px;font-weight:550;overflow-wrap:anywhere;word-break:break-word}
      .sao-root .sao-model-route{min-width:0;font-size:10.5px;color:var(--dsw-alias-label-tertiary);overflow-wrap:anywhere;word-break:break-word}
      .sao-root .sao-model-body .sao-muted{overflow-wrap:anywhere;word-break:break-word}
      .sao-root .sao-efforts{display:flex;gap:6px;min-width:0;flex-wrap:wrap;margin-top:5px}
      .sao-root .sao-effort{display:inline-flex;align-items:center;gap:4px;min-width:0;max-width:100%;border:1px solid var(--dsw-alias-border-l1);border-radius:5px;padding:2px 6px;font-size:10.5px;color:var(--dsw-alias-label-secondary);white-space:normal;overflow-wrap:anywhere}
      .sao-root .sao-divider{height:1px;background:var(--dsw-alias-border-l1);margin:14px 0}
      .sao-root .sao-modal-back{position:fixed;inset:0;background:var(--dsw-alias-bg-mask-2);display:flex;align-items:center;justify-content:center;padding:clamp(12px,4vw,24px);z-index:120}
      .sao-root .sao-modal{width:min(760px,100%);min-width:0;max-width:100%;max-height:min(80vh,760px);overflow:auto;background:var(--dsw-alias-bg-overlay);border:1px solid var(--dsw-alias-border-l2);border-radius:12px;padding:16px 18px;box-shadow:0 18px 60px var(--dsw-alias-bg-mask-drop);overflow-wrap:anywhere}
      .sao-root .sao-modal h3{margin:0 0 8px;font-size:15px;overflow-wrap:anywhere}
      .sao-root .sao-pre{max-width:100%;white-space:pre-wrap;overflow-wrap:anywhere;word-break:break-word;font:11.5px/1.5 ui-monospace,SFMono-Regular,Consolas,monospace;background:var(--dsw-alias-bg-base);border:1px solid var(--dsw-alias-border-l1);border-radius:8px;padding:10px}
      .sao-root .sao-textarea{width:100%;min-width:0;max-width:100%;min-height:150px;resize:vertical;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);padding:9px;font:11.5px/1.5 ui-monospace,SFMono-Regular,Consolas,monospace;overflow-wrap:anywhere}
      .sao-root .sao-actions{display:flex;gap:8px;min-width:0;max-width:100%;flex-wrap:wrap;align-items:center;margin-top:14px}
      .sao-root .sao-actions>*{min-width:0;max-width:100%}
      .sao-root .sao-toast{position:sticky;bottom:12px;margin:0 auto 8px;width:max-content;max-width:100%;background:var(--dsw-alias-bg-overlay);border:1px solid var(--dsw-alias-border-l2);border-radius:999px;padding:6px 12px;font-size:12px;color:var(--dsw-alias-label-primary);box-shadow:0 6px 24px var(--dsw-alias-bg-mask-drop);z-index:5;white-space:normal;overflow-wrap:anywhere}
      @container sao (max-width:900px){
        .sao-root .sao-layout .sao-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
      }
      @container sao (max-width:560px){
        .sao-root .sao-layout .sao-grid{grid-template-columns:minmax(0,1fr)}
        .sao-root .sao-layout .sao-head{flex-direction:column;align-items:stretch}
        .sao-root .sao-layout .sao-head-actions{width:100%;justify-content:flex-start}
        .sao-root .sao-layout .sao-card{padding:14px}
        .sao-root .sao-layout .sao-card-head{align-items:flex-start}
        .sao-root .sao-layout .sao-log-row{flex-wrap:wrap}
        .sao-root .sao-layout .sao-log-time,.sao-root .sao-layout .sao-log-kind{flex:0 1 auto;width:auto}
        .sao-root .sao-layout .sao-log-text{flex:1 1 100%}
      }
    `

    function api(op, payload) {
      return fetch('/subagent-orchestrator/api', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ op, ...payload }),
      }).then(async response => {
        let body
        try { body = await response.json() } catch { body = { ok: false, error: `HTTP ${response.status}` } }
        if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
        return body
      })
    }

    function numText(value) {
      return value === null || value === undefined ? '' : String(value)
    }

    function parseLimit(text) {
      const trimmed = String(text ?? '').trim()
      if (trimmed === '') return null
      const value = Number(trimmed)
      return Number.isSafeInteger(value) && value >= 0 ? value : null
    }

    function normalizeDraft(layer) {
      const source = layer && typeof layer === 'object' ? layer : {}
      const limits = source.limits && typeof source.limits === 'object' ? source.limits : {}
      return {
        enabled: source.enabled === true,
        strategy: Number.isInteger(source.strategy) ? source.strategy : 0,
        limits: {
          maxDepth: numText(limits.maxDepth),
          maxActive: numText(limits.maxActive),
          maxLaunches: numText(limits.maxLaunches),
          tokenBudget: numText(limits.tokenBudget),
        },
        models: Array.isArray(source.models)
          ? source.models.map(entry => ({ provider: entry.provider, model: entry.model, efforts: Array.isArray(entry.efforts) ? [...entry.efforts] : [] }))
          : null,
      }
    }

    function draftToLayer(draft) {
      return {
        enabled: draft.enabled === true,
        strategy: draft.strategy,
        limits: {
          maxDepth: parseLimit(draft.limits.maxDepth),
          maxActive: parseLimit(draft.limits.maxActive),
          maxLaunches: parseLimit(draft.limits.maxLaunches),
          tokenBudget: parseLimit(draft.limits.tokenBudget),
        },
        models: draft.models === null ? null : draft.models.map(entry => ({ provider: entry.provider, model: entry.model, efforts: [...entry.efforts] })),
      }
    }

    function draftToConfig(draft) {
      return draftToLayer(draft)
    }

    function sourceLabel(t, source) {
      if (source === 'session') return t('sourceSession')
      if (source === 'project') return t('sourceProject')
      if (source === 'official') return t('sourceOfficial')
      return t('sourceDefault')
    }

    function statusClass(status) {
      if (status === 'running') return 'running'
      if (status === 'idle') return ''
      if (status === 'completed') return 'running'
      return 'error'
    }

    function statusLabel(t, status) {
      if (status === 'running') return t('running')
      if (status === 'idle') return t('idle')
      if (status === 'completed') return t('completed')
      if (status === 'aborted') return t('aborted')
      if (status === 'max-tokens') return t('maxTokens')
      if (status === 'refusal') return t('refusal')
      return t('failed')
    }

    function formatTime(value) {
      if (!value) return '—'
      try { return new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) } catch { return '—' }
    }

    function formatDuration(ms) {
      if (!Number.isFinite(ms) || ms < 0) return '—'
      if (ms < 1000) return `${Math.round(ms)}ms`
      if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`
      return `${Math.floor(ms / 60_000)}m ${Math.round((ms % 60_000) / 1000)}s`
    }

    function modelText(model) {
      if (!model || !model.provider || !model.model) return '—'
      return `${model.provider}/${model.model}${model.effort ? ` · ${model.effort}` : ''}`
    }

    function Switch(props) {
      return h('button', {
        type: 'button',
        className: 'sao-switch',
        role: 'switch',
        'aria-checked': props.checked ? 'true' : 'false',
        'aria-label': props.label,
        disabled: props.disabled,
        onClick: props.onChange,
      }, h('span'))
    }

    function Toast(props) {
      if (!props.text) return null
      return h('div', { className: 'sao-toast', role: 'status' }, props.text)
    }

    function Modal(props) {
      const dialogRef = React.useRef(null)
      const closeRef = React.useRef(props.onClose)
      closeRef.current = props.onClose
      React.useEffect(() => {
        if (!props.open || typeof document === 'undefined') return undefined
        const previouslyFocused = document.activeElement
        const dialog = dialogRef.current
        const selector = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        const focusable = () => [...(dialog?.querySelectorAll(selector) ?? [])].filter(element => element.getClientRects().length > 0)
        const initial = focusable()[0]
        ;(initial ?? dialog)?.focus?.()
        const onKeyDown = event => {
          if (event.key === 'Escape') {
            event.preventDefault()
            closeRef.current?.()
            return
          }
          if (event.key !== 'Tab') return
          const elements = focusable()
          if (elements.length === 0) {
            event.preventDefault()
            dialog?.focus?.()
            return
          }
          const first = elements[0]
          const last = elements[elements.length - 1]
          if (event.shiftKey && (document.activeElement === first || !dialog?.contains(document.activeElement))) {
            event.preventDefault()
            last.focus()
          } else if (!event.shiftKey && (document.activeElement === last || !dialog?.contains(document.activeElement))) {
            event.preventDefault()
            first.focus()
          }
        }
        document.addEventListener('keydown', onKeyDown)
        return () => {
          document.removeEventListener('keydown', onKeyDown)
          if (previouslyFocused?.isConnected && typeof previouslyFocused.focus === 'function') previouslyFocused.focus()
        }
      }, [props.open])
      if (!props.open) return null
      return h('div', { className: 'sao-modal-back', onMouseDown: event => { if (event.target === event.currentTarget) props.onClose() } },
        h('div', { ref: dialogRef, className: 'sao-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': props.title, tabIndex: -1 },
          h('div', { className: 'sao-card-head' }, h('h3', null, props.title), h('button', { type: 'button', className: 'sao-btn sm', onClick: props.onClose }, props.t('close'))),
          props.children,
        ),
      )
    }

    function OrchestratorView(props) {
      const t = props.t || (key => EN[key] || key)
      const sessionId = props.sessionId
      const [scope, setScope] = React.useState('session')
      const [stateRecord, setStateRecord] = React.useState(null)
      const [errorRecord, setErrorRecord] = React.useState(null)
      const [, setMutationLockRevision] = React.useState(0)
      const [draftStore, setDraftStore] = React.useState({})
      const [toastRecord, setToastRecord] = React.useState(null)
      const [presetNameRecord, setPresetNameRecord] = React.useState(null)
      const [selectedPresetRecord, setSelectedPresetRecord] = React.useState(null)
      const [importModalRecord, setImportModalRecord] = React.useState(null)
      const [importTextRecord, setImportTextRecord] = React.useState(null)
      const [resultRecord, setResultRecord] = React.useState(null)
      const [resultBusyRecord, setResultBusyRecord] = React.useState(null)
      const identitySequence = React.useRef(0)
      const identityRef = React.useRef({ sessionId, generation: identitySequence.current })
      if (identityRef.current.sessionId !== sessionId) {
        identitySequence.current += 1
        identityRef.current = { sessionId, generation: identitySequence.current }
      }
      const identity = identityRef.current
      const presetName = presetNameRecord?.identity === identity ? presetNameRecord.value : ''
      const selectedPreset = selectedPresetRecord?.identity === identity ? selectedPresetRecord.value : ''
      const mountedRef = React.useRef(true)
      const scopeRef = React.useRef(scope)
      scopeRef.current = scope
      const draftStoreRef = React.useRef({})
      const requestStateRef = React.useRef(new WeakMap())
      const refreshRef = React.useRef(null)
      const toastTimer = React.useRef(null)
      const toastSequence = React.useRef(0)
      React.useEffect(() => mutationLockRegistry.subscribe((sessionKey, locked, owner) => {
        setMutationLockRevision(value => value + 1)
        const current = identityRef.current
        if (!locked && mountedRef.current && sessionKey === String(current.sessionId ?? '') && current !== owner) {
          void refreshRef.current?.(current)
        }
      }), [])

      const isCurrent = React.useCallback(target => mountedRef.current && target != null && identityRef.current === target, [])
      const requestStateFor = React.useCallback(target => {
        let current = requestStateRef.current.get(target)
        if (!current) {
          current = { stateToken: 0, catalogToken: 0, resultToken: 0, stateInFlight: null }
          requestStateRef.current.set(target, current)
        }
        return current
      }, [])
      const draftRecordFor = React.useCallback(target => {
        const key = String(target?.sessionId ?? '')
        return draftStoreRef.current[key] || {
          drafts: { session: null, project: null },
          dirty: { session: false, project: false },
          revisions: { session: 0, project: 0 },
        }
      }, [])
      const storeDraftRecord = React.useCallback((target, record) => {
        if (!isCurrent(target)) return
        const key = String(target.sessionId ?? '')
        const next = { ...draftStoreRef.current, [key]: record }
        draftStoreRef.current = next
        setDraftStore(next)
      }, [isCurrent])
      const setScopeDraft = React.useCallback((target, targetScope, updater) => {
        if (!isCurrent(target)) return
        const previous = draftRecordFor(target)
        const current = previous.drafts[targetScope] || normalizeDraft(null)
        const nextDraft = updater(current)
        storeDraftRecord(target, {
          ...previous,
          drafts: { ...previous.drafts, [targetScope]: nextDraft },
          dirty: { ...previous.dirty, [targetScope]: true },
          revisions: { ...previous.revisions, [targetScope]: previous.revisions[targetScope] + 1 },
        })
      }, [draftRecordFor, isCurrent, storeDraftRecord])
      const beginBusy = React.useCallback(target => {
        if (!isCurrent(target)) return false
        const sessionKey = String(target.sessionId ?? '')
        if (!sessionKey || mutationLockRegistry.locks.has(sessionKey)) return false
        const requests = requestStateFor(target)
        requests.stateToken += 1
        requests.catalogToken += 1
        requests.stateInFlight = null
        mutationLockRegistry.locks.set(sessionKey, target)
        mutationLockRegistry.publish(sessionKey, true, target)
        return true
      }, [isCurrent, requestStateFor])
      const endBusy = React.useCallback(target => {
        const sessionKey = String(target?.sessionId ?? '')
        if (mutationLockRegistry.locks.get(sessionKey) !== target) return
        mutationLockRegistry.locks.delete(sessionKey)
        mutationLockRegistry.publish(sessionKey, false, target)
      }, [])
      const notify = React.useCallback((text, target = identity) => {
        if (!isCurrent(target)) return
        const sequence = ++toastSequence.current
        setToastRecord({ identity: target, text, sequence })
        if (toastTimer.current) clearTimeout(toastTimer.current)
        toastTimer.current = setTimeout(() => {
          if (isCurrent(target) && toastSequence.current === sequence) setToastRecord(null)
        }, 2600)
      }, [identity, isCurrent])

      React.useEffect(() => {
        mountedRef.current = true
        return () => {
          mountedRef.current = false
          if (toastTimer.current) clearTimeout(toastTimer.current)
        }
      }, [])

      const applyState = React.useCallback((next, target, options = {}) => {
        if (!next || !isCurrent(target)) return false
        const requests = requestStateFor(target)
        if (options.kind === 'state' && options.token !== requests.stateToken) return false
        if (options.kind === 'catalog' && options.token !== requests.catalogToken) return false
        requests.stateToken += 1
        requests.catalogToken += 1
        setStateRecord({ identity: target, value: next })
        setErrorRecord(null)

        const previous = draftRecordFor(target)
        const drafts = { ...previous.drafts }
        const dirtyFlags = { ...previous.dirty }
        const revisions = { ...previous.revisions }
        for (const targetScope of ['session', 'project']) {
          const forceRevision = options.forceRevisions?.[targetScope]
          if (forceRevision !== undefined) {
            if (revisions[targetScope] === forceRevision) {
              const layer = targetScope === 'session' ? next.sessionLayer : next.projectLayer
              drafts[targetScope] = normalizeDraft(layer)
              dirtyFlags[targetScope] = false
              revisions[targetScope] += 1
            }
          } else if (!dirtyFlags[targetScope]) {
            const layer = targetScope === 'session' ? next.sessionLayer : next.projectLayer
            drafts[targetScope] = normalizeDraft(layer)
          }
        }
        storeDraftRecord(target, { ...previous, drafts, dirty: dirtyFlags, revisions })
        return true
      }, [draftRecordFor, isCurrent, requestStateFor, storeDraftRecord])
      const applyMutationState = React.useCallback((body, target, options = {}) => {
        let currentTarget = target
        if (!isCurrent(target)) {
          const active = identityRef.current
          // Only rebase within this mounted view: real remounts have a separate draft store, so unlock refresh must reconcile them.
          if (!mountedRef.current || active.sessionId !== target?.sessionId) return false
          currentTarget = active
        }
        return applyState(body?.state, currentTarget, options)
      }, [applyState, isCurrent])

      const loadCatalog = React.useCallback(async (target, force = false) => {
        if (!target?.sessionId || !isCurrent(target) || mutationLockRegistry.locks.get(String(target.sessionId)) === target) return
        const requests = requestStateFor(target)
        const stateTokenAtStart = requests.stateToken
        const token = ++requests.catalogToken
        try {
          const body = await api('catalog', { sessionId: target.sessionId, force })
          if (!isCurrent(target) || requests.catalogToken !== token) return
          if (body.state) {
            if (requests.stateToken === stateTokenAtStart && requests.stateInFlight === null) {
              applyState(body.state, target, { kind: 'catalog', token })
            } else {
              setStateRecord(current => current?.identity === target
                ? { identity: target, value: { ...current.value, catalog: body.state.catalog, catalogStatus: body.state.catalogStatus, catalogFailures: body.state.catalogFailures, catalogError: undefined } }
                : current)
            }
          }
        } catch (catalogError) {
          if (!isCurrent(target) || requests.catalogToken !== token) return
          setStateRecord(current => current?.identity === target
            ? { identity: target, value: { ...current.value, catalogStatus: 'error', catalogError: catalogError.message || String(catalogError) } }
            : current)
        }
      }, [applyState, isCurrent, requestStateFor, sessionId])

      const refresh = React.useCallback(async (target = identity) => {
        if (!target?.sessionId || !isCurrent(target) || mutationLockRegistry.locks.get(String(target.sessionId)) === target) return
        const requests = requestStateFor(target)
        if (requests.stateInFlight !== null) return
        const token = ++requests.stateToken
        requests.stateInFlight = token
        try {
          const body = await api('state', { sessionId: target.sessionId })
          if (!isCurrent(target) || requests.stateToken !== token) return
          applyState(body.state, target, { kind: 'state', token })
          if (body.state?.catalogStatus !== 'ready') void loadCatalog(target)
        } catch (loadError) {
          if (isCurrent(target) && requests.stateToken === token) {
            setErrorRecord({ identity: target, text: loadError.message || String(loadError) })
          }
        } finally {
          if (requests.stateInFlight === token) requests.stateInFlight = null
        }
      }, [applyState, identity, isCurrent, loadCatalog, requestStateFor])
      refreshRef.current = refresh

      React.useEffect(() => {
        const target = identity
        void refresh(target)
        const timer = setInterval(() => { void refresh(target) }, 2200)
        return () => {
          clearInterval(timer)
          const requests = requestStateFor(target)
          requests.stateToken += 1
          requests.catalogToken += 1
          requests.resultToken += 1
          requests.stateInFlight = null
        }
      }, [identity, refresh, requestStateFor])

      const state = stateRecord?.identity === identity ? stateRecord.value : null
      const error = errorRecord?.identity === identity ? errorRecord.text : ''
      const busy = mutationLockRegistry.locks.has(String(sessionId ?? ''))
      const toast = toastRecord?.identity === identity ? toastRecord.text : ''
      const result = resultRecord?.identity === identity ? resultRecord.value : null
      const resultBusy = resultBusyRecord?.identity === identity && resultBusyRecord.busy
      const showImport = importModalRecord?.identity === identity && importModalRecord.open === true
      const importText = importTextRecord?.identity === identity ? importTextRecord.text : ''
      const key = String(sessionId ?? '')
      const currentDraftRecord = draftStoreRef.current[key] || draftStore[key]
      const draft = currentDraftRecord?.drafts?.[scope] || normalizeDraft(state ? (scope === 'session' ? state.sessionLayer : state.projectLayer) : null)
      const dirty = currentDraftRecord?.dirty?.[scope] === true
      const scopeRevision = currentDraftRecord?.revisions?.[scope] ?? 0

      const updateDraft = React.useCallback(patch => {
        setScopeDraft(identity, scope, current => ({ ...current, ...patch }))
      }, [identity, scope, setScopeDraft])

      const updateLimit = React.useCallback((limitKey, value) => {
        setScopeDraft(identity, scope, current => ({ ...current, limits: { ...current.limits, [limitKey]: value } }))
      }, [identity, scope, setScopeDraft])

      const save = React.useCallback(async () => {
        const target = identity
        const targetScope = scope
        const savedDraftRecord = draftRecordFor(target)
        const revision = savedDraftRecord.revisions[targetScope] ?? scopeRevision
        const draftSnapshot = normalizeDraft(savedDraftRecord.drafts[targetScope] || draft)
        if (!target.sessionId || !beginBusy(target)) return
        try {
          const body = await api('set', { sessionId: target.sessionId, scope: targetScope, config: draftToConfig(draftSnapshot) })
          if (!applyMutationState(body, target, { forceRevisions: { [targetScope]: revision } })) return
          if (isCurrent(target) && scopeRef.current === targetScope) notify(t('saved'), target)
        } catch (saveError) {
          if (isCurrent(target) && scopeRef.current === targetScope) notify(`${t('error')}: ${saveError.message}`, target)
        } finally { endBusy(target) }
      }, [identity, scope, scopeRevision, draft, draftRecordFor, beginBusy, isCurrent, applyMutationState, notify, endBusy, t])

      const resetNative = React.useCallback(async () => {
        const target = identity
        const targetScope = scope
        const revision = draftRecordFor(target).revisions[targetScope] ?? scopeRevision
        if (!target.sessionId || !beginBusy(target)) return
        try {
          const body = await api('reset', { sessionId: target.sessionId, scope: targetScope })
          if (!applyMutationState(body, target, { forceRevisions: { [targetScope]: revision } })) return
          if (isCurrent(target) && scopeRef.current === targetScope) notify(t('resetDone'), target)
        } catch (resetError) {
          if (isCurrent(target) && scopeRef.current === targetScope) notify(`${t('error')}: ${resetError.message}`, target)
        } finally { endBusy(target) }
      }, [identity, scope, scopeRevision, draftRecordFor, beginBusy, isCurrent, applyMutationState, notify, endBusy, t])

      const applyProject = React.useCallback(async () => {
        const target = identity
        const targetScope = scope
        const draftSnapshot = normalizeDraft(draftRecordFor(target).drafts[targetScope] || draft)
        if (!target.sessionId || !beginBusy(target)) return
        try {
          const body = await api('apply-project', { sessionId: target.sessionId, config: draftToLayer(draftSnapshot) })
          if (!applyMutationState(body, target)) return
          if (isCurrent(target) && scopeRef.current === targetScope) notify(t('projectApplied'), target)
        } catch (applyError) {
          if (isCurrent(target) && scopeRef.current === targetScope) notify(`${t('error')}: ${applyError.message}`, target)
        } finally { endBusy(target) }
      }, [identity, scope, draft, draftRecordFor, beginBusy, isCurrent, applyMutationState, notify, endBusy, t])

      const copyConfig = React.useCallback(async () => {
        const target = identity
        const from = scope
        const to = from === 'session' ? 'project' : 'session'
        const draftSnapshot = normalizeDraft(draftRecordFor(target).drafts[from] || draft)
        if (!target.sessionId || !beginBusy(target)) return
        try {
          const body = await api('copy', { sessionId: target.sessionId, from, to, config: draftToLayer(draftSnapshot) })
          if (!applyMutationState(body, target)) return
          if (isCurrent(target) && scopeRef.current === from) notify(`${t('copyConfig')}: ${from} → ${to}`, target)
        } catch (copyError) {
          if (isCurrent(target) && scopeRef.current === from) notify(`${t('error')}: ${copyError.message}`, target)
        } finally { endBusy(target) }
      }, [identity, scope, draft, draftRecordFor, beginBusy, isCurrent, applyMutationState, notify, endBusy, t])

      const savePreset = React.useCallback(async () => {
        const target = identity
        const targetScope = scope
        const name = presetName.trim()
        const draftSnapshot = normalizeDraft(draftRecordFor(target).drafts[targetScope] || draft)
        if (!target.sessionId || !name || !beginBusy(target)) return
        try {
          const body = await api('preset-save', { sessionId: target.sessionId, scope: targetScope, name, config: draftToLayer(draftSnapshot) })
          if (!applyMutationState(body, target)) return
          if (isCurrent(target) && scopeRef.current === targetScope) {
            setPresetNameRecord(current => current?.identity === target && current.value.trim() === name ? { identity: target, value: '' } : current)
            notify(t('presetSaved'), target)
          }
        } catch (presetError) {
          if (isCurrent(target) && scopeRef.current === targetScope) notify(`${t('error')}: ${presetError.message}`, target)
        } finally { endBusy(target) }
      }, [identity, scope, presetName, beginBusy, isCurrent, applyMutationState, notify, endBusy, t])

      const applyPreset = React.useCallback(async () => {
        const target = identity
        const targetScope = scope
        const selected = selectedPreset
        const revision = draftRecordFor(target).revisions[targetScope] ?? scopeRevision
        if (!target.sessionId || !selected || !beginBusy(target)) return
        try {
          const body = await api('preset-apply', { sessionId: target.sessionId, scope: targetScope, name: selected })
          if (!applyMutationState(body, target, { forceRevisions: { [targetScope]: revision } })) return
          if (isCurrent(target) && scopeRef.current === targetScope) notify(t('presetApplied'), target)
        } catch (presetError) {
          if (isCurrent(target) && scopeRef.current === targetScope) notify(`${t('error')}: ${presetError.message}`, target)
        } finally { endBusy(target) }
      }, [identity, scope, selectedPreset, scopeRevision, draftRecordFor, beginBusy, isCurrent, applyMutationState, notify, endBusy, t])

      const exportJson = React.useCallback(async () => {
        const target = identity
        if (!target.sessionId) return
        try {
          const body = await api('export', { sessionId: target.sessionId })
          if (!isCurrent(target)) return
          const text = JSON.stringify(body.document, null, 2)
          setImportTextRecord({ identity: target, text })
          try {
            const blob = new Blob([text], { type: 'application/json' })
            const url = URL.createObjectURL(blob)
            const anchor = document.createElement('a')
            anchor.href = url
            anchor.download = `subagent-orchestrator-${String(target.sessionId).slice(0, 8)}.json`
            document.body.append(anchor)
            anchor.click()
            anchor.remove()
            setTimeout(() => URL.revokeObjectURL(url), 1000)
          } catch { /* download can be blocked; the text remains available */ }
          notify(t('export'), target)
        } catch (exportError) {
          if (isCurrent(target)) notify(`${t('error')}: ${exportError.message}`, target)
        }
      }, [identity, isCurrent, notify, t])

      const copyJson = React.useCallback(async () => {
        const target = identity
        if (!target.sessionId) return
        try {
          const body = await api('export', { sessionId: target.sessionId })
          if (!isCurrent(target)) return
          const text = JSON.stringify(body.document, null, 2)
          if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text)
          else if (isCurrent(target)) setImportTextRecord({ identity: target, text })
          if (isCurrent(target)) notify(t('copied'), target)
        } catch (copyError) {
          if (isCurrent(target)) notify(`${t('error')}: ${copyError.message}`, target)
        }
      }, [identity, isCurrent, notify, t])

      const doImport = React.useCallback(async () => {
        const target = identity
        const targetScope = scope
        const textSnapshot = importText
        if (!target.sessionId) return
        let documentValue
        try { documentValue = JSON.parse(textSnapshot) } catch { notify(t('invalidJson'), target); return }
        if (!beginBusy(target)) return
        try {
          const body = await api('import', { sessionId: target.sessionId, document: documentValue })
          if (!applyMutationState(body, target)) return
          if (isCurrent(target) && scopeRef.current === targetScope) {
            setImportModalRecord({ identity: target, open: false })
            notify(t('importDone'), target)
          }
        } catch (importError) {
          if (isCurrent(target) && scopeRef.current === targetScope) notify(`${t('error')}: ${importError.message}`, target)
        } finally { endBusy(target) }
      }, [identity, scope, importText, beginBusy, isCurrent, applyMutationState, notify, endBusy, t])

      const viewResult = React.useCallback(async (childId, activationKey) => {
        const target = identity
        if (!target.sessionId) return
        const requests = requestStateFor(target)
        const token = ++requests.resultToken
        setResultBusyRecord({ identity: target, busy: true })
        try {
          const body = await api('result', { sessionId: target.sessionId, childId, activationKey })
          if (isCurrent(target) && requests.resultToken === token) setResultRecord({ identity: target, value: body.result })
        } catch (resultError) {
          if (isCurrent(target) && requests.resultToken === token) notify(`${t('error')}: ${resultError.message}`, target)
        } finally {
          if (isCurrent(target) && requests.resultToken === token) setResultBusyRecord({ identity: target, busy: false })
        }
      }, [identity, requestStateFor, isCurrent, notify, t])

      const toggleModel = React.useCallback((provider, model, efforts, available, selected) => {
        if (available === false && !selected) return
        setScopeDraft(identity, scope, current => {
          const models = Array.isArray(current.models) ? current.models : []
          const existing = models.find(entry => entry.provider === provider && entry.model === model)
          const next = existing
            ? models.filter(entry => entry !== existing)
            : [...models, { provider, model, efforts: [''] }]
          return { ...current, models: next }
        })
      }, [identity, scope, setScopeDraft])

      const toggleEffort = React.useCallback((provider, model, effortId) => {
        setScopeDraft(identity, scope, current => {
          const models = Array.isArray(current.models) ? current.models : []
          const next = models.map(entry => {
            if (entry.provider !== provider || entry.model !== model) return entry
            const efforts = new Set(entry.efforts)
            if (efforts.has(effortId)) efforts.delete(effortId)
            else efforts.add(effortId)
            return { ...entry, efforts: [...efforts] }
          })
          return { ...current, models: next }
        })
      }, [identity, scope, setScopeDraft])

      const setModelsMode = React.useCallback(custom => {
        setScopeDraft(identity, scope, current => {
          if (!custom) return { ...current, models: null }
          const groups = state?.catalog?.groups || []
          const models = []
          for (const group of groups) {
            for (const model of group.models) {
              if (model.available === false) continue
              models.push({ provider: group.provider, model: model.id, efforts: [''] })
            }
          }
          return { ...current, models: current.models === null ? models : current.models }
        })
      }, [identity, scope, state, setScopeDraft])

      const selectAllModels = React.useCallback(() => {
        const groups = state?.catalog?.groups || []
        const models = []
        for (const group of groups) {
          for (const model of group.models) {
            if (model.available === false) continue
            models.push({ provider: group.provider, model: model.id, efforts: [''] })
          }
        }
        setScopeDraft(identity, scope, current => ({ ...current, models }))
      }, [identity, scope, state, setScopeDraft])

      const clearModels = React.useCallback(() => {
        setScopeDraft(identity, scope, current => ({ ...current, models: [] }))
      }, [identity, scope, setScopeDraft])

      if (!state && !error) {
        return h('div', { className: 'sao-root' }, h('style', null, CSS), h('div', { className: 'sao-empty' }, t('loading')))
      }

      const effective = state?.effective
      const metrics = state?.metrics
      const nodes = state?.tree?.nodes || []
      const children = nodes.filter(node => !node.root)
      const batches = state?.batches || []
      const catalogGroups = state?.catalog?.groups || []
      const catalogStatus = state?.catalogStatus || 'idle'
      const source = state?.source || 'official'
      const selectedLayer = scope === 'session' ? state?.sessionLayer : state?.projectLayer
      const effectiveSource = effective?.source || source
      const actualRoutes = Array.isArray(state?.actualModels)
        ? state.actualModels.map(route => `${route.provider}/${route.model}`)
        : state?.nativeModelSelection?.enabled
          ? (state.nativeModelSelection.routes || []).map(route => `${route.provider}/${route.model}`)
          : null
      const actualRoutesText = actualRoutes === null
        ? t('modelsInherit')
        : actualRoutes.length > 0 ? actualRoutes.join(', ') : t('noRoutes')
      const waiting = metrics?.waiting === true
      const rootStatus = metrics?.rootStatus || 'idle'
      const modelEntries = Array.isArray(draft.models) ? draft.models : []
      const modelByKey = new Map(modelEntries.map(entry => [`${entry.provider}\0${entry.model}`, entry]))
      const catalogKeys = new Set()
      for (const group of catalogGroups) for (const model of group.models) catalogKeys.add(`${group.provider}\0${model.id}`)
      const configuredExtras = modelEntries.filter(entry => !catalogKeys.has(`${entry.provider}\0${entry.model}`))

      return h('div', { className: 'sao-root' },
        h('style', null, CSS),
        h('div', { className: 'sao-layout' },
          h('div', { className: 'sao-head' },
          h('div', { className: 'sao-head-copy' },
            h('h2', { className: 'sao-title' }, t('title')),
            h('p', { className: 'sao-sub' }, t('subtitle')),
            h('div', { className: 'sao-row', style: { marginTop: '8px' } },
              h('span', { className: 'sao-badge' }, h('span', { className: `sao-dot ${statusClass(rootStatus)}` }), statusLabel(t, rootStatus)),
              state ? h('span', { className: 'sao-badge' }, `${t('source')}: ${sourceLabel(t, source)}`) : null,
              h('span', { className: 'sao-badge' }, `${t('project')}: ${state?.projectPath || '—'}`),
              waiting ? h('span', { className: 'sao-badge' }, h('span', { className: 'sao-dot waiting' }), t('waiting')) : null,
            ),
          ),
          h('div', { className: 'sao-head-actions' },
            h('button', { type: 'button', className: 'sao-btn', disabled: busy, onClick: () => { void refresh(identity) } }, t('refresh')),
            h('button', { type: 'button', className: 'sao-btn', onClick: exportJson }, t('export')),
            h('button', { type: 'button', className: 'sao-btn', onClick: () => { if (isCurrent(identity)) setImportModalRecord({ identity, open: true }) } }, t('import')),
          ),
        ),
        error ? h('div', { className: 'sao-error' }, h('span', null, `${t('error')}: ${error}`), h('button', { type: 'button', className: 'sao-btn sm', disabled: busy, onClick: () => { void refresh(identity) } }, t('retry'))) : null,
        h('div', { className: 'sao-card' },
          h('div', { className: 'sao-card-head' },
            h('h3', { className: 'sao-card-title' }, t('configTitle')),
            h('div', { className: 'sao-row' },
              h('div', { className: 'sao-seg' },
                h('button', { type: 'button', 'aria-pressed': scope === 'session' ? 'true' : 'false', onClick: () => setScope('session') }, t('sessionScope')),
                h('button', { type: 'button', 'aria-pressed': scope === 'project' ? 'true' : 'false', onClick: () => setScope('project') }, t('projectScope')),
              ),
              state ? h('span', { className: 'sao-badge' }, `${t('savedLayer')}: ${selectedLayer?.enabled ? t('enabledState') : t('disabledState')}`) : null,
              state ? h('span', { className: 'sao-badge' }, `${t('source')}: ${sourceLabel(t, effectiveSource)}`) : null,
              dirty ? h('span', { className: 'sao-badge', role: 'status', 'aria-live': 'polite' }, t('unsavedDraft')) : null,
            ),
          ),
          dirty ? h('p', { className: 'sao-note', role: 'status' }, t('draftOnlyHint')) : null,
          state ? h('div', { className: 'sao-note', 'aria-label': t('effectiveStatus') },
            `${t('effectiveStatus')}: ${sourceLabel(t, effectiveSource)} · ${t('enabled')}: ${effective?.enabled ? t('enabledState') : t('disabledState')} · ${t('strategy')}: ${t(`strategy${Number.isInteger(effective?.strategy) ? effective.strategy : 0}`)}`,
          ) : null,
          h('div', { className: 'sao-row', style: { justifyContent: 'space-between' } },
            h('div', null,
              h('div', { style: { fontWeight: 600, fontSize: '12.5px' } }, t('enabled')),
              h('div', { className: 'sao-hint', style: { marginTop: '2px' } }, t('enabledHint')),
            ),
            h(Switch, {
              checked: draft.enabled,
              label: t('enabled'),
              onChange: () => updateDraft({ enabled: !draft.enabled }),
            }),
          ),
          h('div', { className: 'sao-divider' }),
          h('div', { className: 'sao-field' },
            h('div', { className: 'sao-label' }, t('strategy')),
            h('div', { className: 'sao-seg', style: { marginTop: '5px' } },
              [0, 1, 2, 3].map(value => h('button', {
                key: value,
                type: 'button',
                'aria-pressed': draft.strategy === value ? 'true' : 'false',
                onClick: () => updateDraft({ strategy: value }),
              }, t(`strategy${value}`))),
            ),
            h('p', { className: 'sao-hint' }, t(`strategy${draft.strategy}Hint`)),
          ),
          h('div', { className: 'sao-divider' }),
          h('div', { className: 'sao-card-title', style: { marginBottom: '8px' } }, t('limits')),
          h('div', { className: 'sao-grid' },
            [['maxDepth', 'maxDepth', 0], ['maxActive', 'maxActive', 1], ['maxLaunches', 'maxLaunches', 1], ['tokenBudget', 'tokenBudget', 1]].map(([key, label, min]) =>
              h('div', { className: 'sao-field', key },
                h('label', { htmlFor: `sao-${key}` }, t(label)),
                h('input', {
                  id: `sao-${key}`,
                  className: 'sao-input',
                  type: 'number',
                  min,
                  placeholder: t('inherit'),
                  value: draft.limits[key],
                  onChange: event => updateLimit(key, event.target.value),
                }),
              ),
            ),
          ),
          h('p', { className: 'sao-hint' }, `${t('actualLimits')}: ${state?.actualLimits?.maxDepth ?? '—'} / ${state?.actualLimits?.maxActive ?? '—'} / ${state?.actualLimits?.maxLaunches ?? '—'} / ${state?.actualLimits?.tokenBudget ?? '—'}`),
          h('p', { className: 'sao-hint' }, `${t('actualRoutes')}: ${actualRoutesText}`),
          state?.capped && (state.capped.maxDepth || state.capped.maxActive || state.capped.models)
            ? h('p', { className: 'sao-hint' }, t('nativeCapNote'))
            : null,
          effective?.sources ? h('div', { className: 'sao-row sao-tiny sao-muted', style: { marginTop: '6px', gap: '8px' } },
            [['strategy', t('strategy')], ['maxDepth', t('maxDepth')], ['maxActive', t('maxActive')], ['maxLaunches', t('maxLaunches')], ['tokenBudget', t('tokenBudget')], ['models', t('models')]].map(([key, label]) =>
              h('span', { key, className: 'sao-chip' }, `${label}: ${sourceLabel(t, effective.sources[key])}`),
            ),
          ) : null,
          h('div', { className: 'sao-divider' }),
          h('div', { className: 'sao-card-head', style: { marginBottom: '8px' } },
            h('div', null,
              h('div', { className: 'sao-card-title' }, t('models')),
              h('p', { className: 'sao-hint' }, t('modelsHint')),
            ),
            h('div', { className: 'sao-row' },
              h('button', { type: 'button', className: 'sao-btn sm', onClick: () => setModelsMode(draft.models === null) }, draft.models === null ? t('modelsCustom') : t('modelsInherit')),
              draft.models !== null ? h('button', { type: 'button', className: 'sao-btn sm', onClick: selectAllModels }, t('selectAll')) : null,
              draft.models !== null ? h('button', { type: 'button', className: 'sao-btn sm', onClick: clearModels }, t('clear')) : null,
            ),
          ),
          draft.models === null
            ? h('div', { className: 'sao-note' }, t('modelsInherit'), state?.nativeModelSelection?.enabled
              ? ` · ${state.nativeModelSelection.routes.map(route => `${route.provider}/${route.model}`).join(', ')}`
              : '')
            : null,
          catalogStatus === 'loading' || catalogStatus === 'idle'
            ? h('div', { className: 'sao-empty' }, t('catalogLoading'))
            : null,
          catalogStatus === 'error'
            ? h('div', { className: 'sao-error' }, h('span', null, t('catalogError')), h('button', { type: 'button', className: 'sao-btn sm', disabled: busy, onClick: () => { void loadCatalog(identity, true) } }, t('retry')))
            : null,
          draft.models !== null && catalogGroups.length === 0 && configuredExtras.length === 0
            ? h('div', { className: 'sao-empty' }, t('catalogLoading'))
            : null,
          draft.models !== null ? catalogGroups.map(group => h('div', { className: 'sao-model-group', key: group.provider },
            h('div', { className: 'sao-model-head' }, group.providerName || group.provider),
            group.models.map(model => {
              const key = `${group.provider}\0${model.id}`
              const entry = modelByKey.get(key)
              const selected = entry !== undefined
              return h('div', { className: 'sao-model-row', key },
                h('input', { type: 'checkbox', 'aria-label': `${group.provider}/${model.id}`, checked: selected, disabled: model.available === false && !selected, onChange: () => toggleModel(group.provider, model.id, model.efforts, model.available, selected) }),
                h('div', { className: 'sao-model-body' },
                  h('div', { className: 'sao-model-name' }, model.name || model.id, model.available === false ? h('span', { className: 'sao-chip', style: { marginLeft: '6px' } }, t('unavailable')) : null),
                  h('div', { className: 'sao-model-route' }, `${group.provider}/${model.id}`),
                  model.available === false && model.unavailableReason ? h('div', { className: 'sao-tiny sao-muted', style: { marginTop: '2px' } }, model.unavailableReason) : null,
                  selected ? h('div', { className: 'sao-efforts' },
                    h('label', { className: 'sao-effort' },
                      h('input', { type: 'checkbox', checked: entry.efforts.includes(''), onChange: () => toggleEffort(group.provider, model.id, '') }),
                      t('defaultEffort'),
                    ),
                    (model.efforts || []).map(effort => h('label', { className: 'sao-effort', key: effort.id },
                      h('input', { type: 'checkbox', checked: entry.efforts.includes(effort.id), onChange: () => toggleEffort(group.provider, model.id, effort.id) }),
                      effort.name || effort.id,
                    )),
                    (model.efforts || []).length === 0 ? h('span', { className: 'sao-tiny sao-muted' }, t('noReasoning')) : null,
                  ) : null,
                ),
              )
            }),
          )) : null,
          configuredExtras.length > 0 ? h('div', { className: 'sao-model-group' },
            h('div', { className: 'sao-model-head' }, t('unavailableConfigured')),
            configuredExtras.map(entry => h('div', { className: 'sao-model-row', key: `${entry.provider}\0${entry.model}` },
              h('input', { type: 'checkbox', 'aria-label': `${entry.provider}/${entry.model}`, checked: true, onChange: () => toggleModel(entry.provider, entry.model, []) }),
              h('div', { className: 'sao-model-body' },
                h('div', { className: 'sao-model-name' }, `${entry.provider}/${entry.model}`),
                h('div', { className: 'sao-model-route' }, entry.efforts.length === 0 ? t('defaultEffort') : entry.efforts.join(', ')),
              ),
            )),
          ) : null,
          h('div', { className: 'sao-actions' },
            h('button', { type: 'button', className: 'sao-btn primary', disabled: busy || !dirty, onClick: save }, busy ? t('saving') : t('save')),
            h('button', { type: 'button', className: 'sao-btn', disabled: busy, onClick: resetNative }, t('resetNative')),
            h('button', { type: 'button', className: 'sao-btn', disabled: busy, onClick: applyProject }, t('applyProject')),
            h('button', { type: 'button', className: 'sao-btn', disabled: busy, onClick: copyConfig }, t('copyConfig')),
            h('button', { type: 'button', className: 'sao-btn', disabled: busy, onClick: copyJson }, t('copyJson')),
          ),
          h('div', { className: 'sao-actions' },
            h('input', { className: 'sao-input', style: { width: '180px' }, placeholder: t('presetName'), value: presetName, onChange: event => { if (isCurrent(identity)) setPresetNameRecord({ identity, value: event.target.value }) } }),
            h('button', { type: 'button', className: 'sao-btn', disabled: busy || !presetName.trim(), onClick: savePreset }, t('savePreset')),
            h('select', { className: 'sao-select', value: selectedPreset, onChange: event => { if (isCurrent(identity)) setSelectedPresetRecord({ identity, value: event.target.value }) } },
              h('option', { value: '' }, t('presets')),
              (state?.presets || []).map(name => h('option', { key: name, value: name }, name)),
            ),
            h('button', { type: 'button', className: 'sao-btn', disabled: busy || !selectedPreset, onClick: applyPreset }, t('applyPreset')),
          ),
          h('p', { className: 'sao-note' }, t('nativeNote')),
        ),
        h('div', { className: 'sao-card' },
          h('div', { className: 'sao-card-head' }, h('h3', { className: 'sao-card-title' }, t('monitor')), h('span', { className: 'sao-badge' }, `${children.length} ${t('childCount')}`)),
          h('div', { className: 'sao-metrics' },
            h('div', { className: 'sao-metric' }, h('b', null, `${metrics?.active ?? 0}${metrics?.activeLimit != null ? ` / ${metrics.activeLimit}` : ''}`), h('span', null, t('active'))),
            h('div', { className: 'sao-metric' }, h('b', null, `${metrics?.launches ?? 0}${metrics?.launchLimit != null ? ` / ${metrics.launchLimit}` : ''}`), h('span', null, t('launches'))),
            h('div', { className: 'sao-metric' }, h('b', null, `${metrics?.tokens ?? 0}${metrics?.tokenBudget != null ? ` / ${metrics.tokenBudget}` : ''}`), h('span', null, t('tokens'))),
            h('div', { className: 'sao-metric' }, h('b', null, `${metrics?.pendingResults ?? 0}`), h('span', null, t('pendingResults'))),
            h('div', { className: 'sao-metric' }, h('b', null, waiting ? t('waiting') : t('notWaiting')), h('span', null, t('status'))),
          ),
          h('div', { className: 'sao-card-title', style: { margin: '4px 0 8px' } }, t('tree')),
          nodes.length === 0 ? h('div', { className: 'sao-empty' }, t('noChildren')) : h('div', { className: 'sao-tree' },
            nodes.map(node => h('div', { className: `sao-node${node.root ? ' root' : ''}`, key: node.root ? node.id : node.activationKey || node.id, style: { marginLeft: `${Math.min(node.depth || 0, 6) * 14}px` } },
              h('div', { className: 'sao-node-main' },
                h('span', { className: `sao-dot ${statusClass(node.status)}` }),
                h('span', { className: 'sao-node-name' }, node.root ? `${t('root')} · ${node.name}` : node.name),
                h('span', { className: 'sao-chip' }, statusLabel(t, node.status)),
                node.batchId ? h('span', { className: 'sao-chip' }, node.batchId) : null,
                node.recoveredFromSessionLog ? h('span', { className: 'sao-chip', title: t('recoveredHint') }, t('recovered')) : null,
              ),
              h('div', { className: 'sao-node-meta' },
                h('span', null, `${t('model')}: ${modelText(node.model)}`),
                h('span', null, `${t('tokens')}: ${node.tokens ?? 0}`),
                h('span', null, `${t('duration')}: ${formatDuration((node.endedAt || state.now) - node.startedAt)}`),
                node.stopReason ? h('span', null, `${t('status')}: ${statusLabel(t, node.stopReason)}`) : null,
                !node.root && node.resultPreview ? h('button', { type: 'button', className: 'sao-btn sm', onClick: () => viewResult(node.id, node.activationKey), disabled: resultBusy }, t('viewResult')) : null,
              ),
              !node.root && node.resultPreview ? h('div', { className: 'sao-small sao-muted', style: { marginTop: '4px', whiteSpace: 'pre-wrap' } }, node.resultPreview.slice(0, 220)) : null,
            )),
          ),
          h('div', { className: 'sao-divider' }),
          h('div', { className: 'sao-card-title', style: { marginBottom: '8px' } }, t('batches')),
          batches.length === 0 ? h('div', { className: 'sao-empty' }, t('noBatches')) : h('div', { className: 'sao-table-scroll' },
            h('table', { className: 'sao-table' },
              h('thead', null, h('tr', null, [t('batch'), t('status'), t('plan'), t('wakeOn'), t('dependsOn'), t('delivered'), t('wakeReason')].map(label => h('th', { key: label }, label)))),
              h('tbody', null, batches.slice().reverse().map(batch => h('tr', { key: batch.id },
                h('td', null, batch.id),
                h('td', null, batch.stale ? t('stale') : batch.status === 'delivered' ? t('completed') : batch.status === 'partial' ? t('partial') : t('pending')),
                h('td', null, batch.plan?.name || '—'),
                h('td', null, batch.plan?.wakeOn || t('all')),
                h('td', null, Array.isArray(batch.dependsOn) && batch.dependsOn.length ? batch.dependsOn.join(', ') : '—'),
                h('td', null, `${batch.deliveredCount ?? 0} / ${batch.terminalCount ?? 0}`),
                h('td', null, batch.wakeReason || '—'),
              ))),
            ),
          ),
          h('div', { className: 'sao-divider' }),
          h('div', { className: 'sao-card-title', style: { marginBottom: '8px' } }, t('log')),
          (state?.log || []).length === 0 ? h('div', { className: 'sao-empty' }, t('noLog')) : h('div', { className: 'sao-log' },
            (state.log || []).map((entry, index) => h('div', { className: 'sao-log-row', key: `${entry.time}-${index}` },
              h('span', { className: 'sao-log-time' }, formatTime(entry.time)),
              h('span', { className: 'sao-log-kind' }, entry.kind),
              h('span', { className: 'sao-log-text' }, entry.text),
            )),
          ),
        ),
        ),
        h(Modal, { open: showImport, onClose: () => { if (isCurrent(identity)) setImportModalRecord({ identity, open: false }) }, title: t('import'), t },
          h('p', { className: 'sao-hint' }, t('importHint')),
          h('textarea', { className: 'sao-textarea', value: importText, onChange: event => { if (isCurrent(identity)) setImportTextRecord({ identity, text: event.target.value }) } }),
          h('div', { className: 'sao-actions' },
            h('button', { type: 'button', className: 'sao-btn primary', disabled: busy || !importText.trim(), onClick: doImport }, t('apply')),
            h('button', { type: 'button', className: 'sao-btn', onClick: () => { if (isCurrent(identity)) setImportModalRecord({ identity, open: false }) } }, t('cancel')),
          ),
        ),
        h(Modal, { open: result !== null, onClose: () => { if (isCurrent(identity)) setResultRecord(null) }, title: t('resultTitle'), t },
          result ? h('div', null,
            h('div', { className: 'sao-row', style: { marginBottom: '8px' } }, h('span', { className: 'sao-badge' }, result.name), h('span', { className: 'sao-tiny sao-muted' }, result.id)),
            h('pre', { className: 'sao-pre' }, result.text || t('emptyResult')),
          ) : null,
        ),
        h(Toast, { text: toast }),
      )
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        mutationLockRegistry = getMutationLockRegistry()
        const t = ctx.locale.bind(NS)
        ctx.effect(() => ctx.locale.register(NS, LOCALES), 'subagent-orchestrator: dictionaries')
        ctx.effect(() => ctx.slots.inject('conversation.view', () => ctx.slots.register({
          name: 'conversation.view',
          id: 'subagent-orchestrator',
          order: 15,
          locale: NS,
          label: () => t('tab'),
        }, OrchestratorView)), 'subagent-orchestrator: conversation view')
      },
    }
  },
})
