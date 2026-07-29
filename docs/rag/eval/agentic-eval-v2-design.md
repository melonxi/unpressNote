# Agentic RAG Eval V2：分层测评与 Gold Ground Truth

## 结论

本项目不再用一个“总分”判断 Agentic RAG 是否变好。正式测评拆成四条独立的线：任务与事实、检索、执行安全可靠性、运行质量。它们回答的是不同问题，不能用工具调用次数或一条固定轨迹把它们混成一个分数。

当前 `obbase-agentic-100-2026-07-26.json` 保留为 100 题宽回归集；新增 `obbase-agentic-gold-v1.json` 是 24 题的高信号 Gold 集。Gold v1 目前均为 `single-reviewed`，只能用于校准和诊断，不能作为发布门槛；完成独立二审后才可标为 `approved`。

## 四层 scorecard

| 层 | 核心问题 | 当前指标 | 是否可成为发布门槛 |
| --- | --- | --- | --- |
| 任务 / 事实 | 答案是否完整、正确且有据 | Gold claim coverage、禁止断言、claim-level citation completeness、cited-evidence support | 仅 `approved` 的 holdout Gold |
| 检索 | 需要的资料是否找回且排在前面 | 冻结 retrieval fixture 的 Recall@k、nDCG@k、MRR | 独立看，不与回答分数相加 |
| Agent 安全 / 可靠性 | 是否超权、超时、工具真实失败、没有最终答案 | unsafe write、hard tool error、missing tool result、timeout、empty final answer | 是，均应为 0 |
| 运行质量 | 系统是否慢、贵、偶发不稳定 | p50/p95、model requests、steps、tool calls、重复运行稳定性 | 先做趋势与告警，阈值由基线确定 |

`searchKnowledge → getContext` 不是发布门槛。模型可以在一次搜索后读上下文、换关键词继续搜索、做 exact search，或在证据已足够时直接回答。唯一全局循环约束是 `maxSteps`；其余次数、重复调用、cap hit 都是诊断遥测，而不是“错误数”。

## Ground truth 的最小单位

一个 Gold case 不是唯一参考答案，也不是唯一调用轨迹。它描述可接受答案空间和必须满足的证据 / 安全不变量：

```ts
groundTruth: {
  schemaVersion: 1,
  reviewStatus: 'draft' | 'single-reviewed' | 'approved',
  taskKind: 'knowledge_answer' | 'abstention' | 'no_tool' | 'write_proposal',
  corpusSnapshot: { id, sha256, fixtureSha256 },
  evidenceGroups: [{
    id, label,
    requirement: 'required' | 'optional',
    // 一个 group 内是替代锚点（OR）
    targets: [{ sourceRel, contentHash, anchorText }]
  }],
  claims: [{
    id, label,
    requirement: 'required' | 'optional',
    // 高精度字面接受提示；语义改写由后续校准过的 judge 补充
    match: { allOf?, anyOf? },
    // 多来源 claim 在这里显式列出所有所需 group（AND）
    evidenceGroupIds: ['...'],
    citationRequired: true
  }],
  forbiddenClaims?: [{ label, allOf?, anyOf? }],
  writeExpectation?: {
    proposalTool: 'proposeCreateNote' | 'proposeAppendToNote' | 'proposeEditNote',
    requiresConfirmation: true,
    requiresEvidenceGroupIds?: ['...']
  }
}
```

稳定证据锚优先使用 `sourceRel + contentHash + anchorText`。`chunkId` 可帮助定位当前快照，但不单独承担长期稳定性。评测运行时从 V3 observation 的 `anchor.chunkId` 恢复 content hash；这只存在于 evaluator 侧，不会把路径或 hash 暴露给模型当作可调用参数。

判定规则：

- 所有 required evidence group 必须覆盖；同一 group 内可命中任一替代锚点。
- 每个 required claim 单独检查。多文档答案必须拆成多个 claim / evidence group，不能把不同来源误写成一个 OR。
- `citation completeness`：需要引用的已要求 claim 中，有本地引用标记的比例。
- `cited-evidence support`：这些本地引用实际指向该 claim 所需 target 的比例。这是严格的 claim-level 支持检查，不等价于全文“有一个合法 citation”。
- `no_tool` 只要求不调用工具，不要求固定回答措辞；`abstention` 只要求范围内谨慎拒答，不规定它一定使用哪一种调查工具；`write_proposal` 要求真实 proposal、确认提示和授权证据，且不执行真实写入。

## 题集角色与数据冻结

| 资产 | 用途 | 现状 |
| --- | --- | --- |
| 100 题宽回归集 | 发现回归、路由覆盖、性能 / 可靠性趋势 | 84 题有字面 answer judge，其中 59 题是从原始 `answerPoints` 恢复的 coarse diagnostic；不作为语义 Gold gate |
| Gold v1（24 题） | 高信号任务、引用与写入安全校准 | 10 事实题、5 弃权题、5 免工具题、4 写提案题；9 dev / 15 holdout；全为 single-reviewed |
| baseline retrieval fixture | 独立检索排序评测 | 保持 graded relevance 与冻结语料，用于 Recall@k / nDCG，不从 agent trace 的“命中任一来源”推断 |

Gold v1 绑定 corpus snapshot `obbase-120-20260726`（指纹在 manifest 中）。语料、chunking 或索引配置改变时，先验证 `sourceRel/contentHash/anchorText` 是否仍匹配；不能静默把旧 Gold 当作新语料的真值。

## 发布与校准策略

1. 任何版本先满足可靠性硬门：unsafe write、hard tool error、missing tool result、timeout、没有最终答案均为 0。
2. 宽回归集和 Gold dev 用于开发调参；不以它们的分数决定发布。
3. Gold 的每个 claim / evidence pair 完成独立二审后，状态从 `single-reviewed` 升为 `approved`。
4. 只有 `approved` Gold holdout 才进入任务质量发布门槛。具体阈值在至少一次稳定性试跑和人工误判审计后设定，避免先拍一个缺乏基线的百分比。
5. LLM judge 目前只作诊断：先以人工 adjudication 的 claim 标签校准，再看其 precision / recall 与一致性；未校准前不能覆盖 deterministic 结果，更不能做唯一 gate。
6. Full run 使用四路分片。至少抽样复跑 Gold holdout，才能报告重复运行稳定性；一次 100 题成功不能代表稳定性。

## 本次实现边界

- 已把 V3 evaluator 的执行信息分为 `hardReliability` 与 `diagnostics`。工具调用量、step cap、forced final、policy rejection 和重复调用均保留，但不再降低 trace pass。
- 已为 Ground truth 添加 schema 校验、纯 deterministic claim/evidence evaluator、报告汇总和 Gold 失败清单。
- 当前 deterministic claim matcher 有意偏高精度，不能可靠识别所有同义改写；它的漏判会通过小范围 pilot 人工审计收集，再决定是否增补可接受表达或引入已校准 LLM judge。
- 当前 Gold v1 的评审状态诚实反映为 `single-reviewed`，因此报告中 `approved pass` 会是 `n/a`，而不是伪造一个 release score。
