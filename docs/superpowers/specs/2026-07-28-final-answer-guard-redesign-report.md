# finalAnswerGuard 三态改造 + 完整性证明去猜测化 复盘报告

日期：2026-07-28
状态：代码改造、单元测试、两轮真实模型回归评测均已完成

## 1. 实施摘要

本次改造针对 Agent 链路里最后一道质检关卡 `finalAnswerGuard` 展开，起因是一次代码审查发现：这道关卡对"回答不合格"只有一种反应——整段替换成一句保守套话。审查结合当天的评测报告数据，证实这个机制会把内容正确、只是格式违约（漏引用、引了不该引的编号）的回答整段没收，且守卫的替换文案本身还会被评测脚本误判成"模型自己正确弃权"，污染弃权准确率这个指标。

改造分两轮完成：

1. **第一轮**：把守卫的处理动作从"pass / safe_replace"两态，改成"pass / amend / safe_replace"三态。多数格式违约改为就地修补（剥引用、补提示行），只有台账能确证"核心主张是假的"两种情况才整段替换。
2. **第二轮**（真实模型回归评测中发现新问题后追加）：第一轮改完用 obbase 回归题集实测，发现 4/14 题仍被误判为"完整性结论未经证明"而整段替换，但这几题模型其实做了穷尽扫描、结论正确。深挖后定位到更底层的问题——完整性证明机制靠"问题侧关键词推断"和"工具侧扫描记录"做哈希配对，配对失败就永远无法证明，与扫描是否真的穷尽无关。第二轮把这套配对机制整体拆除，证明改为只看台账事实。

两轮改造后用同一批题、同一个模型（glm-latest）重新跑评测，4 道之前被误伤的题全部转为"保留原文 + 附可核对依据"，无一再被整段替换。

## 2. 问题背景

### 2.1 finalAnswerGuard 原本做什么

Agent 生成完整回答后，`finalAnswerGuard` 用确定性代码（无需再调模型）检查：引用编号是否都在本次检索结果里、该弃权时是否弃权了、说"全部/没有任何"这类完整性断言时是否真的证明了覆盖全量。判不合格就把整段回答换成一句保守文案，理由是"宁可少说，不说没证据的话"。

### 2.2 审查发现的问题

对照当天（2026-07-28）的十几份评测报告逐条核对后，确认了以下情况：

- **触发分布**：safe_replace 几乎只由 `missing_citation`（漏引用）和 `unproven_completeness`（完整性未证明）两条原因触发。
- **正面题被清零**：一道"盘点所有标题含 Claude Code 的笔记"的题，模型给出 7 条证据、结论正确，因为没有按格式挂引用编号，被 `unproven_completeness` 整段替换成空话，必答要点覆盖率从而变成 0。
- **弃权准确率被污染**：评测脚本的弃权检测词表（`ABSTENTION_PATTERNS`）里混入了守卫自己的替换文案（"引用无法验证""暂不输出该结论"），导致"模型被守卫强制弃权"和"模型自己正确弃权"在指标上无法区分。
- **审计盲区**：`guardOutcome` 只记录替换后的文案，替换前的模型原文没有留档，误杀率无法回溯核实。
- **绑定特定模型的正则**：`NO_MATCH_DISCLOSURE` 是照着 2026-07-28 当天 DeepSeek-v4-flash 的输出语序写的，用来识别"笔记里没找到"这类系统提示要求的合规弃权。换一个模型的措辞，这条正则随时可能静默失效。

## 3. 第一轮改造：pass / amend / safe_replace 三态

### 3.1 设计原则

- 只有"回答的核心主张本身是假的"才配整段替换；"回答没毛病、只是格式失约"就地修补，内容保留。
- 守卫不做语义判断，判定输入只有引用编号（可精确核对）和台账状态（可精确核对）。凡是需要"理解模型说了什么"的正则，一律删除。
- 模型该做没做的事，守卫能代做的就代做，不惩罚——比如缺的引用标不出来，就补一行提示，而不是把内容也一起扔掉。

### 3.2 判定表（改造后）

| 情况 | 原来 | 改为 |
|---|---|---|
| 引用编号不在台账里 | 整段替换 | 剥掉那几个坏标记，附"N 处引用无效已移除" |
| 该带引用但一个没带 | 靠正则猜是不是合规弃权，猜错就整段替换 | 内容保留，附"未标注笔记引用"提示 |
| 索引未同步、模型没声明 | 整段替换 | 守卫自己把声明附上去 |
| 预算耗尽 | 整段替换 | 附"检索预算已用完，结果可能不全" |
| 无证据硬答 | 整段替换 | 仍替换（唯一保留的整段替换场景之一） |
| 完整性结论没有证明 | 整段替换成空话 | 视第二轮改造情况：证明成立则附依据行，证明不成立仍整段替换 |
| 逐句字词重合度检查（语义支持） | 严格模式在跑 | 移出运行链路，降级为离线评测指标 |

### 3.3 具体改动

- `finalAnswerGuard.ts`：删除 `NO_MATCH_DISCLOSURE` 正则和依赖它的分支；新增 `amend` 动作与 `AMEND_NOTICES` 提示文案表；`guardOutcome` 新增 `originalAnswer` 字段，记录替换/修补前的模型原文；删除 `finalGuardEnabled` 严格模式开关，逐句语义支持检查（`validateClaimCitationSupport`）保留为导出函数供离线评测调用，不再进入运行时判定。
- `generationClient.ts`：调用方式从"pass 才放行，否则 safe_replace"改为"action !== 'pass' 都要用 `guardOutcome.safeAnswer` 覆盖已流出的文本"，兼容 amend 和 safe_replace 两种非放行结果。
- `ipcHandlers.ts`：写入提案回合（`agentMutationProposed`）从"整个跳过守卫"改为"降级为 `amend_only` 模式"——提案说明文本不套弃权/完整性契约，但引用修补照常生效。
- 评测脚本 `rag-eval-agentic-lib.ts`：`ABSTENTION_PATTERNS` 词表清除守卫替换文案；弃权判定与断言覆盖率一律取 `guardOutcome.originalAnswer`（守卫触发时）而非最终展示文本；新增 `guard` 字段单独记录守卫动作，与弃权指标解耦。
- `src/metrics/evidenceMetrics.ts`：本地统计新增 `amend` 计数。

### 3.4 第一轮测试与评测结果

- 单元测试：`finalAnswerGuard.test.ts` 全部重写，覆盖 amend/safe_replace 各分支、写入提案降级模式、多个 amend 原因叠加的场景。
- 用同一份 obbase 回归题集（14 题，含此前触发误替换的两道弃权题）实测：Postgres VACUUM、Stripe webhook 两题从"整段替换成空话"变为"原文保留 + 提示行"。
- 同一批题里另外新发现 4 道题（Kubernetes HPA、S3 presigned URL、Kubernetes NetworkPolicy、WebAuthn passkey）仍被 `unproven_completeness` 整段替换——这 4 题促成了第二轮改造。

## 4. 第二轮改造：完整性证明去猜测化

### 4.1 根因定位

深挖第一轮遗留的 4 道误判题，定位到 `assessmentEngine.ts` 里的完整性证明机制：

- 问题侧：`inferCompletenessIntent` 从提问文本里猜"用户要证明什么"，给出 `kind`（`exact-literal` / `document-enumeration` / `node-enumeration` / `null`）和一个 `subjectHash`（关键词的哈希）。
- 工具侧：`searchExact` / `listDocuments` 执行穷尽扫描后，把扫描对象的哈希记进台账的 `attempt.proof`。
- 判定：`deriveCompleteness` 要求两侧哈希完全配对（`proof.kind === intent.kind && proof.subjectHash === intent.subjectHash`），配对成功且扫描确实穷尽，才算"证明"。

问题出在问题侧推断：`exactAnchorFromQuestion` 只在问题包含"包含/含有/出现/不存在/未发现"等特定触发词时才提取关键词锚点；"我的笔记里**有没有**写过 X"这种最常见的个人知识库问法不含这些词，锚点提取失败，`intent.kind` 落到兜底分支 `null`。而证明匹配要求 `intent.kind` 为真值才会进入匹配循环（`proof && intent.kind && ...`），`kind` 为 `null` 时这个条件恒为假——也就是说，这一大类问法从代码结构上**永远无法被证明**，无论模型实际做了多穷尽的扫描。

模型在这 4 道题上的实际表现是正确的：对目标关键词做了全库穷尽扫描（`exhaustive: true`、`total: 0`、`complete=true`），结论"笔记里没有"是真实成立的。守卫看到的却只是"没法证明"的信号，判定逻辑没有过错，但输入信号本身有结构性缺陷。

### 4.2 方案：证明只认台账事实

删除问题侧到工具侧的猜配对机制，证明只回答一件事——"本轮针对当前 scope 有没有跑完过穷尽扫描"：

- `inferCompletenessIntent` 大幅精简：只判断问题是否要求"存在性/全量"（`required`）以及问的是数量还是清单（`coverage`），删除 `kind`、`intentHash`、`subjectHash` 三个字段。
- 连带删除 `exactAnchorFromQuestion`、`titleContainsFromQuestion` 两个专门猜关键词/标题过滤条件的函数。
- `deriveCompleteness` 的匹配条件从"kind + intentHash + subjectHash 三者都对上"简化为"scopeHash 对上、且确实是穷尽完成的扫描"，扫描按 `(kind, subjectHash, filtersHash, scopeHash, corpusRevision)` 分组处理分页聚合，逻辑基本保留，只是不再要求和问题侧推断对齐。
- 新增 `proofScans` 字段：记录支撑本次证明的每次扫描用了什么工具、扫了什么关键词、命中了多少条，供守卫生成可核对的依据行。
- `evidenceLedger.ts` 的 `EvidenceAttempt` 增加 `query` 原文字段（此前只存 `queryHash`），否则依据行拼不出人能看懂的关键词。

### 4.3 守卫侧配合调整

- `finalAnswerGuard.ts` 新增 `completeness_provenance` 修补原因：完整性结论证明成立时，不再要求答案挂引用，而是附一行"完整性结论依据：已完成全库穷尽扫描「X」（N 命中）……扫描对象是否覆盖你要问的主题，请以此为准核对"——扫描对象是否切题这个语义判断，交还给读者核对，守卫本身不猜。
- `zero_match_citation`（穷尽扫描零命中却挂了引用）从整段替换降级为 amend：结论本身有台账背书，只是不该挂引用，剥掉标记即可。
- 完整性未证明时（`proofScans` 为空）仍然整段替换——这是改造后唯一保留的两种 safe_replace 场景之一（另一种是无证据硬答），因为这时台账确实无法背书任何结论。

### 4.4 消除评测脚本与线上实现的漂移

审查过程中发现 `scripts/rag-eval-agentic.ts` 里有一份独立手抄的 Agent 守卫装配逻辑，写入提案回合直接 `return { enforce: false }`（完全跳过守卫），没有跟着 `ipcHandlers.ts` 里的 `amend_only` 降级同步——这意味着评测跑到写入提案题时，测的其实是过时行为。

新建 `electron/aiGeneration/agentFinalGuard.ts`，把 `deriveAgentAnswerPolicy`、`deriveAgentCitationPolicy`、`requiresPrivateKnowledge` 和守卫装配函数 `buildAgentFinalGuard` 收进一个共用模块，`ipcHandlers.ts` 和 `rag-eval-agentic.ts` 都改为调用它，不再各自维护一份。`ipcHandlers.ts` 原有的三个策略推导函数改为 re-export，保持既有调用方（测试、其他模块）的导入路径不变。

## 5. 回归验证

### 5.1 单元测试

改造完成后运行的测试套件：

| 套件 | 结果 |
|---|---|
| `test:ai-generation`（含 finalAnswerGuard、generationClient、ipcHandlers、assessmentEngine 等） | 260/260 通过 |
| `test:rag-retrieval`（含 rag-eval-agentic-lib 等） | 353/353 通过 |
| `test:metrics` | 7/7 通过 |
| `npm run typecheck`（renderer + electron + scripts 三套） | 全部通过 |

其中 `assessmentEngine.test.ts` 新增用例专门验证"有没有写过 X"类问法在穷尽零命中扫描后能被证明（改造前的失败场景），`finalAnswerGuard.test.ts` 新增用例验证 `completeness_provenance` 依据行的拼装。

### 5.2 真实模型回归评测（两轮）

评测环境：obbase 回归题集固定 14 题子集（含正面题、复合题、路由/弃权题、写入提案题），模型 glm-latest，经由 `ark.cn-beijing.volces.com` 接入。

评测过程中先排除了两个环境问题，均与本次代码改动无关：评测专用向量库的模型版本标签落后于当前代码引入的版本追踪机制（已修正标签本身，向量数据未变）；上一次失败尝试留下的检查点文件需要清理后才能以 `resume=0` 重新跑。

| 轮次 | 结果 |
|---|---|
| 第一轮改造后 | 2 道题从整段替换变为 amend；另有 4 道题（此前用 deepseek 时是 missing_citation，这次用 glm-latest 因措辞不同触发了 unproven_completeness）仍被整段替换 |
| 第二轮改造后（同一批题、同一模型） | 14 题里 0 道 safe_replace，此前 4 道误判题全部转为 amend，回答原文完整保留，並附穷尽扫描依据行 |

第二轮之后的整体表现：agentic 弃权准确率 83.3%（12 道可评分弃权/路由题中 10 道判对，其余判负与守卫无关，是模型本身在个别题上没答对）；写入提案题的守卫动作从"完全跳过"变为"amend"，确认了评测脚本与线上实现已经同步。

## 6. 验证范围与已知局限

- 本次两轮评测都只覆盖同一份 14 题子集和同一个模型（glm-latest），未对 obbase 全量 100 题重跑，也未换用其他模型验证改造后的行为是否稳定。
- 逐句语义支持检查（`validateClaimCitationSupport`）本次改造前后都不在运行链路里，本次评测未覆盖其误杀率，仍需要标注题集才能决定是否重新启用。
- `guardOutcome.originalAnswer` 现在会随消息落地到本地库，纯本地应用不构成隐私问题，但导出脱敏指标时应确认只取 `action` 字段。
- 完整性证明改为"只看台账、不做语义匹配"后，理论上可能出现"扫描的关键词其实和问题不贴切，但因为扫描过就被认定证明成立"的情况；这类误判目前交由守卫附加的依据行让用户自行核对，尚未设计自动化校验。

## 7. 后续建议

1. 用完整的 obbase 100 题库做一次全量回归，确认没有在未覆盖的题型上引入新的副作用。
2. 补充针对逐句语义支持检查的标注题集，评估其误杀率后再决定是否重新纳入运行链路。
3. 观察 `completeness_provenance` 依据行在真实使用中的可读性——目前依据行会把多个扫描关键词拼接展示，题目涉及关键词较多时（如本次 S3 presigned URL 一题拼了 4 个）可能需要精简展示策略。
