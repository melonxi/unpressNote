# ReadNote 触发闭环交接文档（2026-07-23）

> 本文档供接力模型/协作者继续完成"语料访问工具触发闭环"任务。写作背景：2026-07-23 对整条证据链做了一次全面复核，确认闭环缺最后一环，且失败点尚未归因到层。接力者开工前必须通读本文档和 §2 列出的证据文件，不要重新发明已被否定的方案。

## 1. 任务一句话

把"检索取证失败 → readNote/keyword 工具修复"这条链的最后一环补上：先归因"模型不调用工具"断在哪一层，再实现**软提示 + 硬兜底的分层触发**，最后用新冻结 holdout 的 off/on 配对实验拿到取证覆盖率的前后对照数字。

## 2. 已证明的事实链（勿重复验证，勿推翻）

| # | 结论 | 证据文件 |
|---|---|---|
| ① | 120 篇真实语料、59 题基线，top-5 完整取证率仅 72.9%（7 partial + 9 miss ≈ 27% 失败）；k=20 也只到 78% | `docs/rag/eval/obbase-real-pipeline-report.md` |
| ② | 失败题逐题归因成三桶：**桶 A（最大，4-5 题）正确笔记已进 top5 但 chunk 盖不住答案点，读全文才有用**；桶 B（~4 题）近邻笔记混淆/精确词题；桶 C（4 题）指代歧义（孤立 eval artifact 居多）。"多轮向量重搜"只能救约 4 题且与桶 B 重叠，据此原多轮检索循环方案已被否定，勿复活 | `docs/rag/eval/obbase-phase3-top5-diagnosis.json`（逐题现场）；`docs/roadmap/2026-07-17-three-tracks-tools-agenticrag-maintenance.md` §7.1（分桶） |
| ③ | 天花板已证：Oracle 实验显示 readNote 强制执行可把桶 A 覆盖拉满（A0/A1 = 100%），keyword 直查可把多数 miss 题在 rank 1 命中（B2 列）。工具机制没问题 | `docs/rag/eval/corpus-access-oracle-report.md` |
| ④ | 第一版（模型自主决定调用）失败：16 题预冻结 repair holdout，off/readNote/keyword/both 四组，`readNote` 与 `keywordSearchNotes` 实际调用**全为 0**，产品 Gate FAIL，两工具 flag-off 至今。报告结论："当前问题不是执行器或索引缺失，而是模型在现有决策协议下没有选择新工具" | `docs/rag/eval/agentic-corpus-access-repair-holdout-report.md` |
| ⑤ | 旁证：更早的 GLM-5.2 配对实验里 readNote 被调用过 1 次（obbase-057）且该题 on 侧命中预期 source、off 侧未命中——链路本身通 | `docs/rag/eval/agentic-corpus-access-correction-report.md` |

## 3. 本次复核新发现的问题（接力任务的直接起点）

### 3.1 "零调用"未归因到层（核心缺口）

"模型不调用工具"可拆成三层，修法完全不同：

1. **信号层**：`readHint.requiresRead=true` 在 holdout 16 题上到底触发了几次？触发 0 次 = 检测器太保守，纯确定性问题，与模型无关。
2. **决策层**：信号触发了、prompt 也写了"必须调用"（`agenticPrompt.js` 规则 9），模型仍不调 = 真正的服从性问题。
3. **能力层**：调了但没用好（当前无证据，暂不考虑）。

**关键障碍**：repair holdout 的报告 JSON（`latest-agentic-report.deepseek-v4-flash.repair-holdout-*.json`）每题只记录了 `toolCalled`/`toolCallCount`，**没有落盘 readHint 的触发状态，也没有区分调用的是哪个工具**。归因必须靠离线重放：`deriveReadHint`（见 §4）是纯确定性函数，可对同一索引、同一批题的 searchNotes 结果重新计算，得出 16 题的 hint 触发率，与各模式的调用记录交叉即可定位断层。

### 3.2 基线报告中 keyword 分支疑似静默失效（需查证）

`obbase-real-pipeline-report.md` 的 Stage Diagnostics 表里 **keyword 在 k=5/10/20 全为 0.0%，且 hybrid 各行数字与 vector 完全相同**——说明该次运行 BM25 分支实际未贡献任何候选。两种可能：该语料未建关键词索引（评测环境问题），或 hybrid 的降级路径静默生效（`hybridRetriever.js` 的 degradation 会记录在 trace 里，去 `obbase-real-pipeline-report.normalized-baseline.json` 的 trace 中查 `degradation` 字段即可判定）。若是后者，这本身是一个要修的 bug；无论哪种，72.9% 这个基线数字可能被低估，修好后需重跑基线。

### 3.3 评测器缺失的落盘项（顺手补）

后续任何重跑，评测器需按题落盘：readHint 完整对象、每次工具调用的工具名与参数摘要。否则 §3.1 的归因问题会再次发生。

## 4. 关键代码位置

- `electron/aiGeneration/tools/searchNotes.js:202-213` — `deriveReadHint`：dominant note × specifics demand 的确定性检测器，`requiresRead: true` 的产生处；`searchNotes.js:223` 挂到结果的 `readHint` 字段。
- `electron/aiGeneration/tools/readNote.js` — 全文分节读取执行器（含 sectionId/cursor 续读）。
- `electron/aiGeneration/tools/corpusAccessSession.js` — searchNotes/readNote/keywordSearchNotes 共享的"两次跟进"预算，超限返回 `budget_exceeded`。
- `electron/aiGeneration/agenticPrompt.js` — 规则 9（readNote，声明"readHint 优先于 readiness"）、规则 10（keyword）；`buildAgenticSystemPrompt` 按 flag 拼接。
- `electron/aiGeneration/ipcHandlers.js:94-96,167-169` — 工具开关：`AIDOC_READNOTE_ENABLE=1`、`AIDOC_KEYWORD_SEARCH_ENABLE=1`（当前默认关闭）。
- `electron/aiGeneration/tools/adaptiveRagController.js` — 证据门控控制器（12s 预算、级联取消）；**硬兜底注入建议做在这一层或 ipcHandlers 的 agentic loop 层**。
- `electron/rag/retrieval/contextExpander.js` — 检索侧上下文扩展的既有雏形（备选方案）。
- 评测入口：`scripts/rag-eval-agentic.js` 及 `scripts/rag-eval-agentic-lib.js`；诊断脚本 `scripts/rag-diagnose-corpus-access.ts`。

## 5. 接力任务分步

### Step 1：归因诊断（约半天，纯离线，先做）

对 repair holdout 16 题离线重放 `deriveReadHint`（同索引、同 query），产出三个数：

- **hint 触发率**：16 题中 `requiresRead=true` 的题数（按桶分列，重点看桶 A）；
- **hint→调用服从率**：hint 触发的题里模型实际调用 readNote 的比例（从 holdout 报告的 toolCalled 交叉，注意该字段不分工具名，必要时结合 answerPreview/citation 判断）;
- **调用→修复率**：目前仅有 obbase-057 一例（GLM，修复成功）。

判定：触发率≈0 → 断在信号层；触发率高而服从率≈0 → 断在决策层。**两种情况都继续 Step 2，但 Step 2 的侧重不同。**

### Step 2：实现软提示 + 硬兜底分层触发（1-2 天）

设计原则（与本仓库既有哲学一致：结构优于措辞，不依赖模型自觉）：

- **软层（保留）**：readHint 进 prompt，模型可提前自主调用 readNote——聪明模型走这层。
- **硬层（新增）**：`readHint.requiresRead=true` 且模型直到准备作答仍未调用时，由 harness（adaptiveRagController 或 agentic loop 层）**强制执行一次 readNote**，结果并入证据与 citation registry，照常走 readiness/answerPolicy。共享预算照扣。
- 若 Step 1 判定断在信号层：先按 Oracle C 的思路校准 `deriveReadHint` 的触发条件（只许在 dev 集上调，见 §6 纪律），再加硬兜底。
- **禁止**：反复改 prompt 措辞求模型听话（本仓库已定性为反模式）；给 keyword 工具做答案词硬编码（历史教训见 correction report）。
- keyword 工具的确定性触发本轮**不做**（增量假设未被证实，Oracle B1 达标线保留），除非 Step 1 数据显示桶 B 占比超预期。

### Step 3：新建冻结 holdout + off/on 配对（约 1 天）

- **旧 16 题已烧掉**（repair-holdout 报告明文：不再用于改触发规则后的复跑验收），只能用于诊断，不能进新验收集。
- 从未参与过任何轮次的笔记出 16-20 题，保证 ≥ 一半 baseline 非 full；题目与评分 oracle 先 SHA-256 冻结（沿用 split manifest 机制）。
- 同模型同索引跑两遍：硬兜底关 vs 开。核心指标：**取证覆盖率（fullRate，对齐 72.9% 口径）**；护栏指标：引用支持率、弃答正确性不回归；代价指标：延迟、token 如实记录。
- 可选加分：换第二个模型（GLM）重跑，验证"软层上限浮动、硬层下限锁死"。

### Step 4：收口

结果无论好坏原样成文（沿用现有报告格式），更新 roadmap §7 实施状态与 flag 决策。若成功，产出闭环叙事的最终数字："72.9% → X%"。

## 6. 纪律约束（本仓库既定规则，违反即前功尽弃）

1. 新 holdout 题目与 oracle **先冻结后实验**，跑完不改；结果不好也如实写。
2. 检测器/触发条件的任何调参只许用 dev 集（含已烧掉的旧 13+16 题），不许看新 holdout。
3. 不做题目→答案词的任何硬编码；查询提示只能来自用户原话中的字面锚点。
4. 每轮实验产物落盘 readHint 状态与分工具调用记录（补 §3.3 缺口）。

## 7. 成功标准

- 必达：三层归因数字（触发率/服从率/修复率）成文；硬兜底实现并有单测；新 holdout 配对报告落盘。
- 目标：新 holdout 上取证覆盖率相对 off 显著提升（桶 A 题应接近 Oracle 天花板），引用/弃答无回归；据此决定 `AIDOC_READNOTE_ENABLE` 是否默认开启。
- 附带：§3.2 keyword 分支 0% 异常查明并给出处置（修 bug 或重跑基线）。

## 8. 背景动机（为什么现在做）

这条链是对外讲述本项目 RAG 架构的核心叙事："27% 取证失败 → 逐题归因 → 天花板验证 → 第一版模型自选失败（有冻结证据）→ 分层触发 → 数字改善"。当前叙事停在第四环，缺最后的前后对照数字；同时"分层信任"（软提示 + 硬兜底，下限不依赖模型悟性）本身是本项目"结构优于措辞"哲学的收官实证。
