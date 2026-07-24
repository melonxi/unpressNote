# ReadNote 触发闭环 Step 3：新冻结 holdout 硬兜底 off/on 配对实验

> 对应 `docs/rag/eval/2026-07-23-readnote-trigger-closure-handoff.md` §5 Step 3。模型：`deepseek-v4-flash`（openaiCompatible 协议，`https://ark.cn-beijing.volces.com/api/coding/v3`）。索引：`/tmp/unpressnote-obbase-bgem3`（96 篇子集，local bge-m3，q8）。

## 冻结物料

- 题目源：`docs/rag/eval/2026-07-23-readnote-closure-holdout-source.json`（16 题，SHA-256 `eaceed2a...dda4698`，见 manifest）
- 冻结清单：`docs/rag/eval/2026-07-23-readnote-closure-holdout-manifest.json`
- 选题：从 690 篇真实语料中排除已用于 59 题 dev set + 16 题 repair-holdout 的 43 篇后，挑 8 篇从未参与过任何轮次的笔记，每篇出 2 道枚举/步骤/字段列举题，刻意贴合 bucket-A（chunk 覆盖不到答案点）特征。

## 准入门槛（跑工具评测前）

用与 72.9% 基线相同方法论（hybrid+rerank pipeline, top-5 coverage）跑只读检索基线：

| | full | partial | miss | non-full |
|---|---:|---:|---:|---:|
| top-5 | 4 | 5 | 7 | **12/16 = 75.0%** |

要求"≥ 一半 baseline 非 full"——**PASS**。且这 12 题在 top-5/10/20 下 `sourceHit` 全部为 true：正确笔记始终被检索到，缺的是 chunk 没覆盖到枚举点，是典型 bucket-A，不是排序/近邻混淆问题。（详见 `2026-07-23-readnote-closure-holdout-retrieval-baseline.json/.md`）

## 硬兜底 off vs on 配对结果

两组均 `AIDOC_READNOTE_ENABLE=1`；on 组额外 `AIDOC_READNOTE_HARD_FALLBACK_ENABLE=1`。

| 指标 | off | on |
|---|---:|---:|
| deterministicPass（严格：覆盖率=1 且引用有效） | 7/16 = 43.8% | 7/16 = 43.8% |
| evidenceHit（searchNotes 命中正确笔记） | 15/16 = 93.8% | 15/16 = 93.8% |
| citations valid | 93.8% | 93.8% |
| 平均延迟 | 18.48s | 18.73s |
| 平均 token | 696 | 599 |

**逐题结果完全一致**（仅 obbase-001/009 的答案覆盖率有噪声级别的浮动，均未改变 pass/fail 结论）：`2026-07-23-readnote-closure-holdout-agentic-off.json` vs `...-on.json`。

## 关键发现：这次配对没有测出硬兜底的增量收益——但原因很清楚，不是机制失效

逐题检查 `readHint` 触发与 `readNote` 调用记录：

- 16 题里只有 **3 题**（每组各 3 题，具体题目因检索侧非确定性而不完全相同：off 组是 009/015/016，on 组是 003/014/016）触发了 `readHint.requiresRead=true`。
- **这 3 题里，模型每次都自己主动调用了 `readNote`**（服从率 3/3 = 100%）。
- 因此硬兜底的触发条件——"`requiresRead=true` 且模型未调用"——**在这次真实跑批里一次都没有出现**，`generationClient.js` 里新增的 harness 强制执行分支自然也没有被触发过一次。off/on 数字一致，是因为两组实际执行的代码路径完全相同，不是因为硬兜底不起作用。

这和 Step 1 的历史发现（16 题 repair-holdout，2 题触发、0/2 服从）方向相反。样本都很小（2 vs 3），不能互相推翻，只能如实记录：**模型在 readHint 触发后是否服从，看起来对具体题目/检索结果有较高方差，不是一个稳定的常数**。硬兜底机制本身的正确性已经由 `electron/aiGeneration/generationClient.test.js` 的单元测试直接构造"模型不调用"场景验证过（模型跳过时 harness 强制执行 readNote 并生成正确的续接答案）；这次真实跑批是在更大范围补充观测"野外服从率"，而不是唯一的正确性证据来源。

## 附带发现：即使 readNote 被调用，答案也不一定能满分

`obbase-009`（"Phase5Orchestrator.run() 的主流程分哪十步？"）在两组里 `readHint` 都触发过、模型也确实调用了 `readNote`（off 组甚至调用了两次），但最终答案覆盖率仍只有 0.60-0.70（10 个步骤里model的回答遗漏了 3-4 个）。这说明修好"证据可得性"（本项目这一整条链条的目标）之后，还有一层**答案合成完整性**的问题没有被这套机制覆盖：模型读到了全文，但在长枚举（10 项）场景下自己组织答案时仍然会遗漏条目。这不在 ReadNote 触发闭环的原定范围内，值得记一笔留给后续。

## 代价指标

延迟、token 用量在 off/on 两组之间没有系统性差异（符合"硬兜底零触发"的解释）：平均延迟 18.5s vs 18.7s，平均 token 696 vs 599（后者差异在正常波动范围内，off 组恰好token略高但两组硬兜底都没触发，纯粹是每题回答长度的随机差异）。

## 护栏指标

citations valid 率两组一致（93.8%），无回归。本次 holdout 全部是可回答的正问题（都有明确 sourceRel），未设计弃答题，因此弃答正确性本轮不适用（沿用旧 repair-holdout 的判断：弃答场景在别的 holdout 已验证过）。

## 结论与后续

1. **硬兜底机制本身已实现且单测验证通过**（见 Step 2 记录），但这次真实 holdout 跑批恰好没有遇到"模型该读却不读"的场景，因此没有测出它在真实环境下的增量提升数字。
2. 不建议为了"凑出一个差异"而重跑到出现不同结果为止——按 §6 纪律，题目和跑批结果一旦产出就不再因为不满意而重跑。
3. 如果要拿到更有统计力的"服从率"估计，需要更大样本（更多题目 × 更多次真实调用），而不是重复同一组 16 题。
4. 建议：`AIDOC_READNOTE_ENABLE`/`AIDOC_READNOTE_HARD_FALLBACK_ENABLE` 可以考虑默认开启——硬兜底在模型已经很配合的场景下零开销（未触发就不执行），在模型偶尔不配合的场景下有单测验证过的兜底保障，下行风险很低。

## 产物清单

- `docs/rag/eval/2026-07-23-readnote-closure-holdout-source.json`（冻结题目）
- `docs/rag/eval/2026-07-23-readnote-closure-holdout-manifest.json`（冻结清单 + 准入门槛记录）
- `docs/rag/eval/2026-07-23-readnote-closure-holdout-retrieval-baseline.json/.md`（准入门槛检索基线）
- `docs/rag/eval/2026-07-23-readnote-closure-holdout-agentic-off.json/.md`（硬兜底关）
- `docs/rag/eval/2026-07-23-readnote-closure-holdout-agentic-on.json/.md`（硬兜底开）
- 本文件
