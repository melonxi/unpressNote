# SearchKnowledge 相关性拒绝与回答策略实施计划

> Date: 2026-07-27  
> Design: `docs/superpowers/specs/2026-07-27-search-knowledge-relevance-and-answer-policy-design.md`

## 目标

把 cross-encoder 切为默认 rerank，在 `searchKnowledge` 上增加可返回空集的独立 relevance gate，并修正“误调用知识工具后开放域答案被 final guard 覆盖”的回答策略。

## 实施约束

- 保留当前工作区已有未提交改动，不回滚或覆盖流式、reasoning 和 UI 相关修改。
- 先用纯函数和单元测试固化 gate，再接入 `RagVector` 和 `searchKnowledge`。
- relevance gate 只判断 query-candidate 相关性，不复活旧 readiness controller。
- heuristic 保留为显式策略，但 gate 启用且缺少 cross-encoder 分数时必须 fail closed。
- bootstrap 阈值必须可配置、可观测并明确需要后续真实数据校准。

## Task 1：建立 relevance gate 纯函数

**文件：**

- 新增 `electron/rag/retrieval/relevanceGate.ts`
- 新增 `electron/rag/retrieval/relevanceGate.test.ts`
- 修改 `electron/rag/retrieval/types.ts`

**步骤：**

1. 添加低于门槛、等于门槛、高于门槛、缺少分数和错误策略的失败测试。
2. 实现 threshold 解析、candidate 过滤和 reason-count trace。
3. 默认 bootstrap raw-logit threshold 为 `0`，支持环境变量覆盖。
4. 运行 relevance gate 单测和 typecheck。

## Task 2：切换默认 cross-encoder 并接入 gate

**文件：**

- 修改 `electron/RagVector.ts`
- 修改 `electron/RagVector.test.ts`
- 修改 `electron/rag/retrieval/crossEncoderReranker.test.ts`

**步骤：**

1. 将 `performRAG` 默认策略改为 `cross-encoder`，保留显式 `heuristic`。
2. 在 rerank 后、context expansion 前执行 relevance gate。
3. 把 accepted candidates 交给 expansion，把 rejected candidates 仅写入 trace。
4. 增加默认策略、空集和 trace 集成测试。
5. 运行 cross-rerank 与 retrieval 测试。

## Task 3：让 searchKnowledge 只返回有效证据

**文件：**

- 修改 `electron/aiGeneration/tools/searchKnowledge.ts`
- 修改 `electron/aiGeneration/tools/searchKnowledge.test.ts`
- 修改 `electron/aiGeneration/tools/knowledgeObservation.ts`
- 修改相关 observation 测试

**步骤：**

1. `searchKnowledge` 显式传入 cross-encoder 和 relevance gate 选项。
2. 从 trace 提取 gate 状态，区分 candidateCount 与 acceptedCount。
3. top-k 门控为空时输出 `no_relevant_candidates`，但不伪造 exhaustive zero match。
4. 验证 rejected candidates 不进入 ledger、citation 和 context targets。

## Task 4：修正回答策略和 prompt

> 机制说明：[Task 4 回答策略机制说明](../specs/2026-07-27-task-4-answer-policy-explainer.md)

**文件：**

- 修改 `electron/aiGeneration/ipcHandlers.ts`
- 修改 `electron/aiGeneration/ipcHandlers.test.ts`
- 修改 `electron/aiGeneration/agenticPrompt.ts`
- 修改对应 prompt 测试

**步骤：**

1. 增加只识别明确私人来源约束的 `requiresPrivateKnowledge` 纯函数。
2. `deriveAgentAnswerPolicy` 使用问题意图与 accepted evidence，而不是单看是否调用工具。
3. 开放域无有效 evidence 返回 `general_knowledge`，私人知识无 evidence 保持 `abstain_no_evidence`。
4. 更新 V2/V3 prompt，明确开放域检索无结果可以回退通用知识，但不得冒充笔记事实。

## Task 5：调整 Final guard 契约

**文件：**

- 修改 `electron/aiGeneration/finalAnswerGuard.ts`
- 修改 `electron/aiGeneration/finalAnswerGuard.test.ts`
- 修改 `electron/aiGeneration/generationClient.ts` 类型声明（仅在需要时）

**步骤：**

1. 扩展 answer policy 类型以接受 `general_knowledge`。
2. 验证 general knowledge 答案不因 ledger 中没有可用引用而被替换。
3. 验证 grounded answer 的 missing/invalid citation 守卫保持不变。
4. 不改动当前用户已有的流式实现。

## Task 6：回归与记录

**命令：**

```bash
npm run test:rag-cross-rerank
npm run test:rag-retrieval
npm run test:ai-generation
npm run typecheck:electron
```

**检查：**

1. 确认新增负例覆盖全错候选和开放域误触发检索。
2. 确认原有 exhaustive、freshness、budget、citation 测试通过。
3. 检查 `git diff`，确保没有覆盖任务开始前的未提交改动。
4. 在交付说明中记录 bootstrap threshold 尚需真实分数分布校准。
