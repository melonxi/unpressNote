# SearchKnowledge 相关性拒绝与回答策略收敛方案

> Status: Accepted for implementation  
> Date: 2026-07-27  
> Scope: `searchKnowledge` 默认 cross-encoder、rerank 后相关性门控、有效证据语义、开放域通用知识回退与最终回答守卫边界。

## 1. 背景与问题

一次“什么是元气森林”的 Agent 问答暴露了两个连续失效：语义检索从只包含 AI/Transformer 内容的知识库中强制返回了五个最近邻，随后系统又因为本轮调用过知识工具且存在五条 `evidence`，把模型已经生成的通用知识答案当成缺少笔记引用的回答整体替换为拒答文案。

这不是单一 prompt bad case，而是两个契约错误：检索链路把相对 Top-K 候选升级成了可引用证据，回答链路又把“调用过知识工具”错误等同于“用户要求只能依据私人知识回答”。

## 2. 为什么要修改

### 2.1 当前 heuristic rerank 不能承担语义相关性判断

当前 heuristic rerank 由 RRF、向量相似度、字面 token overlap、标题 overlap 和 exact phrase 加权组成，其能力是对已有候选进行确定性重排，但没有经过充分的语义相关性评测，也不能可靠区分“主题接近”与“直接回答同一问题”。

历史 cross-encoder 评测主要比较已有正例上的 Hit@K、Recall@K 和 MRR，而这些指标在受控题集上已经接近饱和，无法回答本次更关键的问题：当整个候选池都不相关时，系统是否能拒绝所有候选。

因此本次将 cross-encoder 设为生产默认 rerank；heuristic 保留为显式回滚和降级策略，但不再代表默认质量路径。

### 2.2 rerank 与相关性拒绝必须分离

rerank 只回答“候选之间谁更相关”，即使使用 cross-encoder，单纯执行 `sort + slice(k)` 仍会从全错候选中选出前 K 条，因此必须在 rerank 后增加独立 relevance gate，并允许最终结果为空。

### 2.3 evidence 必须是通过门控的证据

未经相关性门控的内容只能称为 candidate；只有通过 gate 的候选才能进入 evidence ledger、获得 citationId，并出现在最终回答依据中。

### 2.4 回答来源策略必须由用户意图决定

私人笔记、项目历史和用户经历属于 closed-world 问题，无有效证据时必须拒答；普通开放域问题属于 open-world 问题，即使误触发知识工具，也应在无有效证据时回到模型通用知识回答，而不是被锁死为 evidence-only。

## 3. 设计原则

1. 不为“元气森林”或实体问句增加专用硬编码规则。
2. cross-encoder 是默认排序器，relevance gate 是独立拒绝层，两者不能合并成一个隐式 Top-K 操作。
3. 关键词、标题和实体命中只作为诊断或软特征，不作为通用硬门槛。
4. relevance gate 判断 query-candidate 相关性，不冒充答案充分性或全库不存在证明。
5. top-k 门控为空只表示本次没有合格候选，不证明整个知识库不存在相关内容。
6. 回答安全策略由问题的知识来源要求决定，不由工具是否被调用这一运行事件决定。
7. 阈值按 reranker 模型和版本管理，并通过正例、难负例和域外负例校准。

## 4. 目标架构

```text
query
  -> vector + BM25 overfetch
  -> RRF candidate fusion
  -> cross-encoder rerank (default)
  -> calibrated relevance gate
       -> accepted candidates -> context expansion -> evidence ledger
       -> rejected candidates -> retrieval trace only
  -> answer policy from user intent + accepted evidence
  -> final answer guard scoped to the selected policy
```

职责边界：

- Retrieval 负责尽量召回候选。
- Rerank 负责候选相对排序并输出可观测的语义分数。
- Relevance gate 负责决定候选能否成为证据。
- Answer policy 负责选择私人知识回答、通用知识回答或拒答。
- Final guard 负责验证最终答案是否遵守已选择的来源与引用规则。

## 5. 详细设计

### 5.1 默认 cross-encoder

`RagVector.performRAG` 的默认 `rerankStrategyName` 从 `heuristic` 改为 `cross-encoder`，显式传入 `heuristic` 仍可用于回滚、测试和 A/B 评测。

cross-encoder 初始化或推理失败时不得悄悄把 heuristic 结果冒充同质量证据；运行时可以降级排序，但启用了 relevance gate 的知识检索必须 fail closed，不把无法完成语义判定的候选升级为证据。

### 5.2 Relevance gate

新增纯函数 relevance gate，输入为 rerank 后候选、策略名称和阈值配置，输出 accepted、rejected 和 trace。

cross-encoder 当前输出原始分类 logit，因此 V1 使用 `rawLogit >= 0` 作为保守 bootstrap 门槛，并允许通过 `AIDOC_CROSS_ENCODER_RELEVANCE_MIN_SCORE` 覆盖；该数值必须在加入域外负例后重新校准，不能被描述成永久阈值。

实现前使用本机已锁定的 `onnx-community/bge-reranker-base-ONNX` q8 模型做了最小分数尺度探针：`元气森林 → Transformer` 为 `-7.68`、`元气森林 → 元气森林饮料定义` 为 `10.11`、`Transformer → Transformer 定义` 为 `8.61`、`Transformer → 元气森林` 为 `-10.18`，说明 `0` 在当前模型上至少能分开该类明显正负样本，但仍不能替代完整校准集。

如果候选缺少 finite cross-encoder score、实际策略不是 cross-encoder、或模型降级导致语义分数不可用，gate 以 `score_unavailable` 拒绝候选。

### 5.3 检索返回语义

`performRAG(..., { relevanceGate: true })` 只在启用门控的调用上过滤结果，以避免未迁移调用方被隐式改变；`searchKnowledge` 必须显式启用该门控。

检索 trace 新增：

```json
{
  "relevanceGate": {
    "enabled": true,
    "strategy": "cross-encoder",
    "threshold": 0,
    "inputCount": 5,
    "acceptedCount": 0,
    "rejectedCount": 5,
    "reasonCounts": { "below_threshold": 5 }
  }
}
```

`searchKnowledge` 返回零条有效证据时，V3 observation 使用 `matchStatus: "no_relevant_candidates"`，它只描述本次 top-k 结果，不能作为 exhaustive zero-match 证明。

### 5.4 回答策略

新增确定性的 `requiresPrivateKnowledge(question, scope)` 边界判断，只识别明确的私人来源约束，例如显式 note scope、“我的笔记里”“我们之前”“这个项目的决策”等；该判断不尝试理解所有主题，也不根据实体名称做规则。

最终策略：

| 用户意图 | 有有效证据 | 无有效证据 |
|---|---|---|
| 私人知识必需 | `answer_supported_parts_only` | `abstain_no_evidence` |
| 普通开放域 | `answer_supported_parts_only` | `general_knowledge` |
| exhaustive 已证明 | `answer_from_evidence` | `answer_from_evidence` |

`general_knowledge` 表示允许模型继续回答，但不得声称答案来自用户笔记，也不得引用被 gate 拒绝的候选。

### 5.5 Final guard

Final guard 对 `answer_from_evidence` 和 `answer_supported_parts_only` 保持引用约束，对 `general_knowledge` 或未进入 grounded 模式的回答直接放行结构性引用检查。

本阶段不实现 claim 级来源 JSON 协议，也不实现自动二次生成 repair loop；这两项只有在新的 guard 指标证明仍有必要时再单独立项。

### 5.6 流式 UI

现有“先显示草稿、守卫后覆盖”的行为不是本阶段核心修改范围；本次通过减少错误 policy 和错误 safe replacement 消除该 bad case，UI 草稿态另行评估。

## 6. 非目标

- 不添加品牌、公司名或实体专用规则。
- 不用标题匹配作为检索或回答的硬门槛。
- 不让 semantic top-k 声称全库不存在内容。
- 不在本阶段引入 Web Search。
- 不重写现有 chunking、LanceDB schema 或 embedding 模型。
- 不删除 heuristic reranker。
- 不把 relevance score 当成答案充分性分数。

## 7. 失败与降级语义

| 情况 | 行为 |
|---|---|
| cross-encoder 正常且候选过门槛 | 返回有效 evidence |
| cross-encoder 正常但全部低于门槛 | 返回 `no_relevant_candidates` 和空 evidence |
| cross-encoder 模型不可用 | `searchKnowledge` 不返回未经语义验证的 evidence，并在 trace 暴露原因 |
| 私人知识问题无 evidence | 明确说明当前笔记检索无支持证据 |
| 开放域问题无 evidence | 使用模型通用知识回答并说明未使用笔记证据 |
| exhaustive 工具证明零命中 | 仍按原有完整性证明规则回答 |

## 8. 评测与可观测性

新增最小负例集，至少覆盖：全库域外问题、错误语义近邻、关键词重叠但不同主题、有合格证据、部分候选合格、cross-encoder 分数缺失和显式私人知识无证据。

主要指标为 relevant evidence precision、zero-accepted accuracy、有效证据召回率、开放域错误拒答率、私人知识错误通用补答率和 guard replacement rate。

所有 trace 必须记录实际 rerank 策略、模型分数、门槛、accepted/rejected 数量、拒绝原因、answerPolicy 和最终 `guardOutcome.reason`。

## 9. 验收标准

1. `searchKnowledge` 默认请求 cross-encoder 并启用 relevance gate。
2. 全部 cross-encoder 分数低于门槛时返回空 evidence，且 rejected candidates 仍可在 trace 中诊断。
3. 合格候选保持原有 citationId、context target 和 evidence ledger 契约。
4. 普通开放域问题误触发检索且无有效证据时，final guard 不再覆盖通用知识答案。
5. 显式私人知识问题无有效证据时仍然拒答。
6. 原有 exhaustive、freshness、budget 和引用安全测试不退化。
7. targeted tests、RAG retrieval tests、AI generation tests 和 Electron typecheck 通过。
