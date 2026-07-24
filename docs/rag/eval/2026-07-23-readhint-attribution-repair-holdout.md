# ReadHint 触发闭环 Step 1：repair-holdout 16 题离线归因

> 2026-07-23。对应 `docs/rag/eval/2026-07-23-readnote-trigger-closure-handoff.md` §5 Step 1。纯离线，不调用任何 LLM、不需要索引：直接复用已冻结的 `obbase-agentic-repair-holdout-retrieval-baseline.json`（16 题 top-5 检索证据）和四组模式的 `latest-agentic-report.deepseek-v4-flash.repair-holdout-{off,readNote,keyword,both}.json`（readiness + 实际调用记录），对每题重新计算 `deriveReadHint`（`electron/aiGeneration/tools/searchNotes.js`）。

## 方法

1. 用 `hybrid-rerank+expand` 检索基线里每题的 top-5 candidates 还原成 `deriveReadHint` 所需的 evidence 形状（noteId/headingPath 等）。
2. 用 off 模式报告里每题的 `readiness.finalLabel/answerPolicy` 作为 no_evidence 门控输入。
3. 对四组模式报告逐题扫描 `toolCalls[].toolName`，统计 `readNote`/`keywordSearchNotes` 是否被调用过。
4. 对未触发 hint 的题，额外复刻 dominant-note 判定（跳过正则和 no_evidence 门控）区分"证据本来就分散"和"有主导笔记但被正则/门控挡住"两种情况，避免把所有未触发都归为一类。

脚本：`scripts/analyze-readhint-repair-holdout.js`；产物：`docs/rag/eval/2026-07-23-readhint-attribution-repair-holdout.json`（逐题明细）。

## 三个数

| 指标 | 数值 |
|---|---|
| hint 触发率 | **2/16 = 12.5%**（obbase-010、obbase-012） |
| hint→调用服从率 | **0/2 = 0%**——两题 hint 都触发了，`readNote` 一次都没被调用 |
| 调用→修复率 | N/A——本 holdout 里 `readNote`/`keywordSearchNotes` 在全部 16 题 × 4 种模式下调用次数均为 0，没有样本可算修复率（`obbase-057` 那次成功修复是另一批 GLM 评测里的孤例，不在本 holdout 内） |

## 未触发的失败题里，阻断在哪一层

11 道 off 模式失败题（`deterministicPass=false`）里，逐题重新判定 hint 未触发的原因：

| 阻断原因 | 题数 | 含义 |
|---|---:|---|
| `no_dominant_note_evidence_spread` | 6 | top-5 证据本来就分散在多篇笔记，没有主导笔记——不是"chunk 覆盖不到答案"这类问题，readHint 机制设计上就不该管这类失败 |
| `blocked_by_specifics_regex_signal_layer_gap` | 2 | **有主导笔记**（≥3/5 chunk 来自同一篇），但问题措辞没撞上 `deriveReadHint` 的 `specificsDemand` 正则（"多少/几个/哪些/阈值/步骤/字段/具体"等词），检测器根本没跑判定逻辑 |
| `blocked_by_no_evidence_guard` | 2 | readiness 判定 no_evidence，hint 按设计正确抑制，不是 bug |
| `triggered` | 1 | 唯一一道 hint 正确触发的失败题（obbase-012） |

## 判定

不是文档预设的"信号层为 0"或"服从率为 0"两选一的干净二分，是**两层都有问题**：

- **决策层确证有问题**：hint 触发的 2 题里，模型 0/2 服从，和更大范围的观察一致（16 题 × 4 模式，`readNote`/`keywordSearchNotes` 调用总数为 0）。样本虽小（n=2），但方向和既有证据（原 repair-holdout 报告 §Gate 判读）完全一致，不是孤立噪声。
- **信号层也偏窄**：11 道真失败题里有 2 道（18%）明显是"证据集中在一篇笔记、需要读全文"的典型 bucket-A 特征，但触发正则没覆盖到这些问题的措辞，检测器直接没机会判断。这部分不需要等模型服从性修好——**只要放宽 `specificsDemand` 的匹配范围，触发率本身就能从 12.5% 提到至少 25%（4/16）**。

## 对 Step 2 设计的影响

handoff 文档 §5 Step 2 原计划"若信号层触发率≈0，先校准检测器；否则直接上硬兜底"——这次结果显示两件事都要做，顺序调整为：

1. **先放宽信号层**（低成本、dev 集内调参，不碰新 holdout）：把 `blocked_by_specifics_regex_signal_layer_gap` 这 2 题的措辞模式补进 `specificsDemand` 或改用更宽的触发条件（如直接用 dominant-note 判定本身作为触发信号，弱化对措辞正则的依赖）。
2. **再上硬兜底**：`requiresRead=true` 且模型未主动调用时，harness 强制执行一次 `readNote`——这条本来就是计划内的核心修复，2/2 服从率为 0 的样本进一步确认了必要性。

## 逐题明细

| id | off 结果 | readiness | hint 触发 | 阻断原因 |
|---|---|---|:---:|---|
| obbase-001 | FAIL | enough | · | no_dominant_note_evidence_spread |
| obbase-002 | FAIL | enough | · | blocked_by_specifics_regex_signal_layer_gap |
| obbase-003 | FAIL | query_mismatch | · | no_dominant_note_evidence_spread |
| obbase-004 | FAIL | no_evidence | · | blocked_by_no_evidence_guard |
| obbase-005 | PASS | enough | · | no_dominant_note_evidence_spread |
| obbase-006 | FAIL | no_evidence | · | blocked_by_no_evidence_guard |
| obbase-007 | FAIL | enough | · | no_dominant_note_evidence_spread |
| obbase-008 | FAIL | enough | · | no_dominant_note_evidence_spread |
| obbase-009 | FAIL | enough | · | no_dominant_note_evidence_spread |
| obbase-010 | PASS | enough | ✓ | triggered（已 PASS，hint 属于锦上添花） |
| obbase-011 | PASS | enough | · | blocked_by_specifics_regex_signal_layer_gap |
| obbase-012 | FAIL | enough | ✓ | triggered（服从率样本） |
| obbase-013 | PASS | enough | · | no_dominant_note_evidence_spread |
| obbase-014 | FAIL | enough | · | no_dominant_note_evidence_spread |
| obbase-015 | PASS | enough | · | blocked_by_specifics_regex_signal_layer_gap |
| obbase-016 | FAIL | enough | · | blocked_by_specifics_regex_signal_layer_gap |

## 纪律确认

未修改任何检测器代码、未看新 holdout（还未创建）、未做题目→答案词硬编码。仅对已冻结的 dev/repair 数据做只读离线计算，符合 handoff §6 纪律约束。

## 产物

- `scripts/analyze-readhint-repair-holdout.js`（脚本，可重复运行）
- `docs/rag/eval/2026-07-23-readhint-attribution-repair-holdout.json`（16 题逐题明细）
- 本文件
