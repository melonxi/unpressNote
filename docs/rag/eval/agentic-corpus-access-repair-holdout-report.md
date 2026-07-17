# Agentic corpus access repair holdout 报告

> 2026-07-17。模型：DeepSeek `deepseek-v4-flash`。本报告对应实现冻结后的独立 repair holdout；题目和 oracle 在首次 baseline 之前冻结，结果出来后未修改。

## Holdout 构造

- 16 道题，来自 13 篇未出现在原 59 题开发集中的笔记。
- 冻结源：`docs/rag/eval/obbase-agentic-repair-holdout-source.json`。
- 冻结清单：`docs/rag/eval/obbase-agentic-repair-holdout-manifest.json`。
- 隔离索引确认 13/13 source 均存在。
- 检索 baseline point coverage：5 full、1 partial、10 miss，满足预注册的“至少 4 道 baseline 非 full”门槛。
- 四种模式使用相同模型、索引、题目、最大步数和 deterministic judge；长运行按 4 题分批执行，随后只做机械合并。

## 结果

| 模式 | source hit | deterministic pass | assertion coverage | citation support | 新工具实际调用 | P95 延迟 | 平均 prompt tokens |
|---|---:|---:|---:|---:|---:|---:|---:|
| off | 87.5% | 31.25% | 42.81% | 87.5% | 0 | 46.1s | 31,161 |
| readNote | 93.75% | 25.0% | 32.19% | 93.75% | `readNote` 0 | 53.0s | 32,501 |
| keyword | 87.5% | 31.25% | 38.13% | 87.5% | `keywordSearchNotes` 0 | 169.1s | 34,145 |
| both | 81.25% | 31.25% | 34.38% | 81.25% | 两个新工具均 0 | 46.1s | 32,783 |

所有模式都只调用了 16 次 `searchNotes`，每题一次；没有重复搜索，也没有预算拒绝。

## Gate 判读

- `readNote`：FAIL。没有实际调用，无法观察可归因修复；deterministic pass 从 5/16 降到 4/16，`obbase-010` 出现 pass→fail。
- `keywordSearchNotes`：FAIL。没有实际调用，无法观察可归因修复；P95 延迟为 off 的约 3.67 倍。
- both：FAIL。两个新工具都没有调用，source/citation hit 还从 14/16 降到 13/16。
- 产品决策：`AIDOC_READNOTE_ENABLE` 和 `AIDOC_KEYWORD_SEARCH_ENABLE` 继续默认关闭。

## 解释边界

四种模式分别调用模型，未共享随机输出；在新工具实际调用为 0 的前提下，source hit、coverage、延迟的变化不能归因于工具能力，只能视为 Prompt 注册和模型采样噪声。该结果证明当前问题不是执行器或索引缺失，而是模型在现有决策协议下没有选择新工具。

这批 holdout 不再用于修改触发规则后重新验收。若未来改 `readHint`、工具 description 或决策 Prompt，必须另建新 holdout，或把本批明确降级为 dev。

## 产物

- `latest-agentic-report.deepseek-v4-flash.repair-holdout-off.json`
- `latest-agentic-report.deepseek-v4-flash.repair-holdout-readNote.json`
- `latest-agentic-report.deepseek-v4-flash.repair-holdout-keyword.json`
- `latest-agentic-report.deepseek-v4-flash.repair-holdout-both.json`
