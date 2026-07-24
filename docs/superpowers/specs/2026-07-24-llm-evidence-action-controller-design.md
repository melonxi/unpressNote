# LLM Evidence Action Controller 设计与实施计划

> Status: Proposed  
> Date: 2026-07-24  
> Scope: 用一个强制结构化的 LLM `EvidenceAction` 决策点，替代当前 `evidenceReadiness` 启发式裁判、`deriveReadHint` 独立便利贴和基于便利贴的硬兜底；保留现有检索、全文读取、请求预算、noteId 授权、引用注册与评测基础设施。  
> Supersedes: `2026-06-03-evidence-gated-adaptive-rag-design.md` 中的 readiness 四标签决策，以及 `2026-07-17-agentic-corpus-access-design.md` 中的 `readHint` 决策方式。旧文档继续作为历史决策记录，不回写成“当时就知道”。

## 0. 决策摘要

本轮采用以下收敛方案：

1. **保留“证据是否足以回答、下一步做什么”这个能力，废弃当前 `evidenceReadiness` 的实现。** query term coverage、rerank score、margin 和 termSignal 继续作为检索 trace，不再冒充答案充分性。
2. **删除 `deriveReadHint` 作为独立判断器。** dominant-note/标题对齐信息可继续帮助选择和校验 `noteId`，不再决定“要不要读全文”。
3. **每次语料工具返回证据后，LLM 必须提交一次结构化 `EvidenceAction`，不能直接输出答案正文。** 允许的动作只有：`answer`、`read_note`、`search_again`、`clarify`、`abstain`。
4. **LLM 负责语义判断，控制器负责合法性和执行。** LLM 决定证据是否覆盖准备回答的内容；控制器校验引用、noteId 授权、预算、动作字段，并执行 `readNote` 或补搜。
5. **`answer` 动作同时携带候选最终答案。** 充分性判断必须面对“准备说出的具体 claims”，不能再在答案产生前用 query 词或题型正则猜测答案缺口。
6. **允许 LLM 判断，不依赖 LLM 自觉。** 下一步动作由运行时强制为结构化工具调用；模型不能跳过决策协议直接回答。任何非法动作最多修复一次，仍失败则保守终止。
7. **`no_evidence` 不再表示“库里不存在”。** 新语义统一为“在当前查询、可见证据和预算下不足以回答”；只有用户或外部确定性索引能证明全库不存在时，才能做更强断言。

一句话目标：

> 搜索负责给证据，LLM 负责判断“凭这些证据我准备说什么/还缺什么”，控制器负责确保它真的按这个判断行动。

## 1. 第一性原理

### 1.1 系统真正需要解决的问题

首次检索以后，系统只需要回答两个连续问题：

1. **我准备给用户的答案，是否能被当前证据集合直接支持，并覆盖用户要求的各部分？**
2. **如果不能，当前最小的下一步是什么？**

第二问的合理答案只有五类：

- 当前证据已够，输出答案；
- 已锁定某篇笔记，但当前 chunks 不完整，读取该笔记；
- 当前检索表达或检索方式不合适，再搜一次；
- 用户问题本身存在指代/范围歧义，向用户澄清；
- 在预算内无法再合理修复，停止并说明缺口。

当前设计的问题不是“有两个文件”，而是把上述语义判断拆成了两组弱代理信号：

- `evidenceReadiness` 用检索相关性特征近似答案充分性；
- `deriveReadHint` 用题型正则和证据集中度近似全文读取需求。

两者都避开了真正的判断对象：**候选答案中的 claims 是否被证据集合覆盖。**

### 1.2 为什么仍然依赖 LLM

“是否覆盖了用户要求的所有条件、步骤、字段、比较项和例外”是语义任务。纯规则可以可靠完成空证据、非法 citationId、未授权 noteId、预算超限等验证，但无法通用地判断：

- 两段不同措辞是否表达同一个事实；
- 一个七步流程是否漏了第三步；
- 当前证据只回答了多部分问题中的一半；
- 当前数字是问题要的阈值，还是主题相同但用途不同的数字；
- 用户说“这个项目”时究竟指哪个项目。

因此本设计不追求“消灭 LLM 判断”，而是把 LLM 放在它擅长的语义边界内，并把可确定验证的部分全部留给代码。

### 1.3 为什么不能只改 prompt

已有真实跑批同时观察到 `readHint` 触发后的 0/2 服从和 3/3 服从，说明模型会不会主动调用 `readNote` 随题目、检索结果和生成随机性波动。仅在 prompt 中写“必须调用”无法提供稳定下限。

本方案的原则是：

```text
LLM judgment: yes
LLM discretion to skip the protocol: no
```

## 2. 当前调查证据

本节只汇总已经完成的代码核对和评测，不把待验证方案写成事实。

### 2.1 代码事实

| 事实 | 证据 | 含义 |
|---|---|---|
| `extractStrongQueryTerms` 对纯中文自然语言通常不抽词；`terms.length === 0` 时 coverage 直接返回 1 | `electron/aiGeneration/tools/evidenceReadiness.js:92-143` | 中文问题的 coverage 闸门经常空转 |
| `hasConfidentEnoughEvidence` 最终主要依赖 rerank score、margin、coverage、termSignal | `evidenceReadiness.js:170-200` | 这些是检索置信特征，不是答案 claim 覆盖 |
| `deriveReadHint` 是 `specificsDemand` 正则 × dominant-note 次数 × 无并列 | `electron/aiGeneration/tools/searchNotes.js:164-213` | 它能辅助定位笔记，不能证明 chunks 缺答案 |
| `deriveReadHint` 与 readiness 除 `no_evidence` 抑制外没有共享语义判断 | `searchNotes.js:168-172` | 同一请求存在两套互不知情的裁决 |
| `generationClient` 已实现基于 `readHint` 的缓冲、强制 `readNote` 和二次生成 | `electron/aiGeneration/generationClient.js:86-203` | 迁移时必须整体替换，不能只删 `deriveReadHint` |
| `corpusAccessSession` 已提供 citation registry、authorizedNoteIds 和最多两次 follow-up 预算 | `electron/aiGeneration/tools/corpusAccessSession.js` | 新控制器应复用，不重造安全边界 |

### 2.2 已完成评测

| 调查 | 结果 | 能证明什么 | 不能证明什么 |
|---|---|---|---|
| 120 篇/59 题真实管线 | top-5 完整取证率 72.9%，k=20 约 78% | 当前主要损失不只是 top-k 太小 | 不能单独决定下一步动作 |
| 失败题分桶 | 最大桶约 4–5 题：正确笔记进 top5，但 chunk 不覆盖答案点 | `readNote` 是真实需要，不是想象功能 | 桶比例会受基线/keyword 状态影响 |
| Corpus Access Oracle | source 命中题的 A0/A1 可达 100%，Slice 1 为 4/4 | `readNote` 执行协议能把目标信息带入上下文 | 不保证生成模型会完整合成答案 |
| repair-holdout 16 题离线归因 | hint 2/16；hint→readNote 为 0/2；四模式新工具总调用为 0 | 软提示没有稳定执行下限，信号也偏窄 | n=2 的服从样本不能估计稳定概率 |
| closure-holdout 16 题检索基线 | 12/16 non-full，12 题 sourceHit@5/10/20 全为 true | 这是干净的“笔记已定位、chunk 不完整”切片 | 题型偏向枚举/字段，不代表总体流量 |
| 同一 holdout 的 readHint 审计 | 召回 17–25%，精准 50–60% | 当前 hint 是主要信号瓶颈之一 | n=16，百分比不可外推成精确常数 |
| 硬兜底 off/on | 两组 deterministicPass 均 7/16；触发 hint 的题里模型为 3/3 主动读取，硬兜底真实触发 0 次 | 基于 hint 的硬兜底只有在 hint 先命中时才有机会工作 | 不能据此说硬兜底无效或有效 |
| readNote 后长枚举合成 | `obbase-009` 已读全文，最终仍只覆盖 60–70% | “证据可得”之后还有答案完整性问题 | 不能归因到 readNote 执行器 |

主要本地证据：

- `docs/rag/eval/2026-07-23-readiness-readhint-architecture-attribution.md`
- `docs/rag/eval/2026-07-23-readhint-precision-recall-audit.md`
- `docs/rag/eval/2026-07-23-readhint-attribution-repair-holdout.md`
- `docs/rag/eval/2026-07-23-readnote-closure-step3-report.md`
- `docs/rag/eval/corpus-access-oracle-report.md`
- `docs/rag/eval/obbase-real-pipeline-report.md`

### 2.3 2026-07-24 只读交叉核对

对 closure-holdout 的检索基线与 agentic-off 结果按题目连接，得到：

- 12 道 `cov < 1` 的题全部 `sourceHit@5=true`；
- 其中 9/12 的最终 readiness 是 `enough`；
- 其中 7/12 直接走 `fastPathReason="confident evidence"`，没有调用 readiness LLM judge。

这不是新实验，没有修改题目、索引或模型输出；它只复用：

- `2026-07-23-readnote-closure-holdout-retrieval-baseline.json`
- `2026-07-23-readnote-closure-holdout-agentic-off.json`

该结果支持“当前 enough 会放行典型 chunk 不完整题”。不过，若要保留旧模块的精确归因叙事，仍应逐题记录 `terms.length`、distinct notes 和 margin；新方案不再依赖这些阈值，因此它们只用于解释旧系统，不作为新控制条件。

### 2.4 调查结论的边界

当前证据足以支持：

- 停止继续调 `specificsDemand` 和 dominant-note 阈值；
- 停止把 query term coverage 解释为充分性；
- 把 read/search/clarify/stop 统一到一个动作协议；
- 用冻结 holdout 比较新旧最终结果。

当前证据还不足以支持：

- 宣称任意 LLM 都能稳定判断充分性；
- 宣称一次结构化判断一定比独立 verifier 更准；
- 宣称 readNote 一定修复最终答案；
- 宣称“当前没找到”就等于“库里不存在”；
- 在新控制器通过 Gate 前直接删除旧路径。

## 3. 研究对照与采用边界

这里只使用论文/官方论文页面作为设计依据。研究提供的是问题结构和可行范式，不替代本仓库 eval。

| 来源 | 直接支持 | 本项目采用 | 不应过度推导 |
|---|---|---|---|
| [SURE-RAG](https://arxiv.org/abs/2605.03534) | retrieval 不是 verification；充分性是集合级属性；输入包含 question、candidate answer 和 evidence | `answer` 动作必须同时携带候选答案，判断面向整组证据和答案 claims | 论文的 verifier、数据集和阈值不能直接移植到中文个人笔记 |
| [Self-RAG](https://arxiv.org/abs/2310.11511) | 单个模型可把 retrieve、generate、critique 统一成可控的反思动作 | 用一个结构化动作协议统一判断和行动 | Self-RAG 使用训练出的 reflection tokens；prompt-only 模型不自动拥有同等校准能力 |
| [Corrective RAG](https://arxiv.org/abs/2401.15884) | 检索评估应触发明确的 corrective action，而不是只产出分数 | 控制器消费动作并执行 read/search | CRAG 主要评估 retrieval quality，不能证明答案充分性；其 web fallback 不适用于本地笔记 |
| [FLARE](https://arxiv.org/abs/2305.06983) | 生成侧对“接下来要说什么”的预测可以暴露需要补检索的内容 | 用候选最终答案而不是 query 词检测缺口 | FLARE 面向长文本逐句主动检索，本项目只做最多两次补救 |
| [ReAct](https://arxiv.org/abs/2210.03629) | reasoning/action 可以交替，外部动作给后续判断提供新观察 | `decision → execute → observe → decision` 有界循环 | ReAct 不提供充分性校准或安全下限，不能只靠自由文本 reasoning |
| [Structured Ignorance Certificates](https://arxiv.org/abs/2606.08571) | 停止回答时，明确缺少的概念和可用检索方向比空泛拒答更可行动 | `missingAspects` 是一等字段；`abstain` 说明当前缺口 | 这是较新的 workshop 工作，且训练/数据设置与本项目不同 |
| [Knowing When Not to Answer](https://arxiv.org/abs/2604.14799) | 标准 prompting 下模型很少主动弃答；瓶颈可能是校准而非更多推理轮次 | 强制动作协议，不把“请谨慎判断”当控制机制 | 论文主要是多模态 benchmark，不能当作本地文本 RAG 的直接效果证明 |

研究收束出的设计原则只有三条：

1. 充分性必须面对候选答案和证据集合；
2. 判断结果必须对应可执行动作；
3. 动作协议必须由运行时强制，效果由本地数据决定。

本设计不再使用“2026 上半年已成业界范式”这类表述。SURE-RAG、Structured Ignorance Certificates 等仍是很新的工作，只作为方向性证据。

## 4. 目标架构

### 4.1 总体流程

```mermaid
flowchart TD
  U["用户问题"] --> A["Agent 首步路由"]
  A -->|"无需个人笔记"| D["直接回答"]
  A -->|"需要个人笔记"| S["searchNotes：只做查询准备、检索、证据格式化"]
  S --> R["运行时强制 submitEvidenceAction"]
  R -->|"answer"| V["校验 citationId 与终态字段"]
  R -->|"read_note"| N["控制器执行 readNote"]
  R -->|"search_again"| Q["控制器执行 semantic / keyword 补搜"]
  R -->|"clarify"| C["向用户提一个澄清问题"]
  R -->|"abstain"| X["说明当前证据缺口并停止"]
  N --> R
  Q --> R
  V --> O["直接交付 action.finalText"]
```

### 4.2 唯一决策点，不是唯一大模块

“统一”指的是只有一个动作协议和一个状态所有者，不是把所有检索与读取代码塞进一个文件。

职责边界：

| 层 | 负责 | 不负责 |
|---|---|---|
| `searchNotes`/检索服务 | query rewrite/expand、hybrid、rerank、context expansion、证据格式化 | 判断答案是否充分 |
| LLM `submitEvidenceAction` | 对候选答案与证据做语义判断，选择下一动作 | 绕过预算、读取任意 noteId、声明全库不存在 |
| Evidence Action Controller | 校验动作、执行 read/search、维护状态、终止循环 | 用分数猜语义充分性 |
| `readNote`/keyword 服务 | 在授权和预算内返回证据 | 决定是否应该被调用 |
| citation validator | 校验 citationId 是否存在/合法 | 判断引用是否在语义上完整支持 claim |
| eval | 用 oracle 判断 action 和最终答案是否正确 | 参与线上运行时决策 |

### 4.3 写工具流程的兼容

`searchNotes` 还服务于 `proposeAppendToNote`、`proposeEditNote` 等写提案流程。不能在搜索后强制只能“回答或弃答”，否则会破坏现有 agent 写能力。

因此在任意语料工具结果之后，下一步规则是：

- **禁止直接输出普通文本**；
- 允许调用内部 `submitEvidenceAction`；
- 同时允许调用已注册的 `proposeCreateNote`、`proposeAppendToNote`、`proposeEditNote`；
- 不允许模型绕过动作协议直接再次调用 `searchNotes`/`readNote`/`keywordSearchNotes`；补救访问必须走 `submitEvidenceAction`，由控制器执行；
- 一旦进入提案工具，Evidence Action 状态结束，后续沿用现有“提案待用户确认”协议。

这样 QA 路径被强约束，写路径仍可直接消费检索证据，不需要新增脆弱的“这是问答还是写入”意图正则。

## 5. EvidenceAction 合同

### 5.1 统一字段

为提高不同 OpenAI-compatible provider 的工具 schema 兼容性，第一版采用“平坦对象 + 服务端按 action 二次校验”，不依赖复杂 `discriminatedUnion` 生成的 `anyOf`。

```js
{
  action: 'answer' | 'read_note' | 'search_again' | 'clarify' | 'abstain',

  // answer / clarify / abstain 使用；由控制器直接交付给用户。
  finalText: string | null,

  // read_note 使用。
  noteId: string | null,
  sectionId: string | null,

  // search_again 使用。
  query: string | null,
  searchMode: 'semantic' | 'keyword' | null,

  // 所有动作都必须给出。用于 trace/eval，不直接控制分支。
  missingAspects: string[],
  rationale: string
}
```

第一版故意不放 `confidence`：未校准的自报置信度不会改变任何控制动作，只会制造一个看似精确的数字。

### 5.2 动作语义

#### `answer`

仅当以下条件同时成立：

- `finalText` 完整回答用户要求的每个部分；
- 所有来自个人笔记的关键事实都有合法 `[citationId]`；
- 没有使用证据之外的答案型事实补洞；
- `missingAspects` 为空。

控制器检查：`finalText` 非空、至少包含一个当前 session 的 citationId、所有引用 ID 合法。语义支持度由 LLM 和离线 eval 负责，代码不伪装成 NLI。

#### `read_note`

适用条件：

- 当前证据已足以锁定一篇可能包含答案的笔记；
- 当前 chunks 没覆盖准备回答的具体部分；
- 全文/分节读取比重新检索更直接。

控制器检查：`noteId` 必须在 `authorizedNoteIds` 或等于显式 `noteIdHint`；预算可用；`sectionId` 若存在必须属于该笔记。执行后把新证据加入同一 citation registry，并再次强制 `submitEvidenceAction`。

dominant-note、标题对齐和 first-rank 可以作为提供给 LLM 的候选信息或 noteId 推荐排序，但不能自动产生 `read_note`。

#### `search_again`

适用条件：

- 当前证据不足；
- LLM 能给出一个具体、非空、与缺口直接相关的新 query；
- 补搜仍在两次 follow-up 预算内。

`searchMode=semantic` 复用现有 hybrid+rerank 搜索；`searchMode=keyword` 复用 `keywordSearchNotes` 的纯字面通路。动作只表示“值得再尝试一次”，不表示系统已知道主题一定存在于库中。

控制器检查：query 长度、预算、模式是否启用；禁止在同一问题中提交规范化后完全相同的 query；执行后再次强制决策。

#### `clarify`

适用条件：

- 用户指代、项目范围、目标笔记或问题含义存在歧义；
- 补搜无法可靠消除歧义，或补搜会在多个合理解释间任意选择。

控制器检查：`finalText` 必须是一个简短、可回答的澄清问题。它是终态，不再消耗检索预算。

#### `abstain`

适用条件：

- 当前证据不足；
- 没有被授权且明确的笔记可读，或 follow-up 预算已经用完；
- 继续搜索没有具体可辩护的 query；
- 问题也不适合通过澄清立即解决。

`finalText` 必须表达“在当前笔记检索结果/预算下没有足够证据”，不得写成“你的笔记里肯定没有”。允许回答已有证据直接支持的部分，但必须用引用，并明确列出 `missingAspects`。

### 5.3 动作优先级

动作不是用固定规则代替 LLM，但 prompt 中给出稳定的最小成本偏好：

```text
完整支持              -> answer
已锁定笔记、片段不全   -> read_note
有具体的新检索表达     -> search_again
问题本身有歧义         -> clarify
预算内无合理修复        -> abstain
```

不保留 `enough/query_mismatch/ranking_uncertain/no_evidence` 与新动作的一一映射。旧标签本身就是本次要消除的混层。

## 6. 运行时强制协议

### 6.1 状态机

每个用户请求新增一个轻量 `EvidenceActionSession`，复用同一个 `corpusAccessSession`：

```js
{
  phase: 'idle' | 'decision_required' | 'executing' | 'terminal',
  decisionRound: 0,
  repairAttempts: 0,
  terminalAction: null,
  terminalText: null,
  seenQueries: [],
  trace: []
}
```

状态转换：

```text
searchNotes result         -> decision_required
valid answer               -> terminal
valid clarify              -> terminal
valid abstain              -> terminal
valid read_note            -> executing -> decision_required
valid search_again         -> executing -> decision_required
proposal tool call         -> terminal（交给现有提案流程）
invalid action             -> decision_required（最多修复 1 次）
第二次非法/超时/取消       -> terminal safe abstain
```

### 6.2 强制下一步

优先使用 AI SDK v6 的 step preparation/tool choice 能力实现：

当前仓库依赖 `ai@^6.0.175`，本地类型定义已经确认 `streamText` 同时暴露 `prepareStep`、`activeTools` 和 `toolChoice`；这不是对未来 SDK 能力的假设。provider 是否正确执行 `toolChoice='required'` 仍需在 Slice 2 逐 profile 做运行时探针。

- `phase=decision_required` 时，下一步 `toolChoice='required'`；
- `activeTools` 只包含 `submitEvidenceAction` 和已注册的 proposal tools；
- 不允许普通文本成为该步的终态；
- `phase=terminal` 时 stop condition 结束模型循环；
- `generationClient` 直接把 `terminalText` 发给现有 `onToken`/IPC 输出，不再让模型“转述一遍”。

若当前 provider adapter 对动态 `prepareStep/toolChoice` 支持不一致，则退回项目自有的小型 while-loop；不得降级为 prompt-only。

### 6.3 为什么 finalText 由动作直接交付

如果 `answer` 动作只返回“可以回答”，再让模型进行一次自由文本生成，会重新引入两个问题：

- judge 评估的候选答案和最终交付答案不是同一个对象；
- 最后一轮模型仍可能漏项、添加无证据事实或改坏 citationId。

因此 `answer.finalText` 就是被判断的候选答案，也是最终交付答案。`clarify` 和 `abstain` 同理。

代价是：知识问答的最终正文要等结构化 tool call 完成后一次性出现，第一版不承诺逐 token 流式显示。UI 可以继续显示“正在检索/正在阅读/正在核对证据”的工具状态。若真实体验需要，再单独设计 tool-argument 增量流式，不把它混入本次正确性改造。

### 6.4 失败关闭

| 失败 | 行为 |
|---|---|
| schema/字段非法 | 返回结构化错误，允许 LLM 修复一次 |
| `answer` 无引用或引用非法 | 拒绝终止，要求修复一次 |
| 未授权 noteId | 不执行读取，要求在已授权候选中重选或换动作 |
| follow-up 预算用尽 | 不执行 read/search，只允许 answer/clarify/abstain |
| provider 不支持强制 tool choice | 新路径启动失败并回退旧 feature flag，不静默改成 auto |
| LLM 决策调用超时 | 输出保守的当前证据不足提示 |
| 用户取消 | 级联取消检索、读取和 LLM，不补发缓冲答案 |

## 7. 代码实施映射

### 7.1 新增

```text
electron/aiGeneration/tools/evidenceAction.js
  - ACTIONS
  - EvidenceAction input schema
  - validateEvidenceAction(...)
  - buildSubmitEvidenceActionTool(...)

electron/aiGeneration/tools/evidenceActionController.js
  - createEvidenceActionSession(...)
  - markDecisionRequired(...)
  - executeEvidenceAction(...)
  - terminal/fail-closed helpers
  - evidenceActionTrace
```

不新增第二个 LLM judge service。判断由当前 agent 模型在强制结构化步骤中完成。

### 7.2 重构为 service + tool wrapper

为了让控制器能执行 read/search，而不是假装成模型再次发工具调用：

```text
searchNotes.js
  - extract/create searchNotesService.search(args)
  - buildSearchNotesTool 只负责 AI SDK schema + service wrapper

readNote.js
  - extract/create readNoteService.read(args)
  - buildReadNoteTool 只负责 AI SDK schema + service wrapper

keywordSearchNotes.js
  - extract/create keywordSearchService.search(args)
  - buildKeywordSearchNotesTool 只负责 AI SDK schema + service wrapper
```

三个 service 必须显式接收同一 `corpusAccessSession`，保持引用单调递增、noteId 授权和 follow-up 预算语义不变。

### 7.3 修改 `generationClient.js`

删除当前 `pendingReadHint/buffering/forced readNote/followUpStream` 专用逻辑，替换为通用状态机：

- 语料工具成功返回证据后 `markDecisionRequired`；
- 下一步动态限制 active tools；
- 接收 `submitEvidenceAction` 结果；
- 非终态动作执行后继续一轮；
- 终态直接输出 `terminalText`；
- proposal tool 是受控旁路；
- `stepCountIs(6)` 继续作为保险丝，真正访问预算仍由 session 控制。

### 7.4 修改 `searchNotes.js`

删除：

- `deriveReadHint`；
- `attachReadHint`；
- `READ_NOTE_DESCRIPTION` 中的 hint 协议；
- readiness → answerPolicy → instruction 分支；
- 对 `runEvidenceGatedSearch` 的依赖。

保留：

- standalone query / query expansion；
- deterministic query hints（只作为 query 输入，不作为充分性）；
- hybrid+rerank+context expansion；
- evidence 格式、`mustPreserveTerms`、citation registry；
- `noteIdHint`。

搜索结果新增最小元数据：

```js
{
  ...existingEvidenceResult,
  decisionRequired: true,
  candidateNotes: [
    { noteId, noteTitle, hitCount, firstRank, headingPaths }
  ]
}
```

`candidateNotes` 是给 LLM 选 `read_note.noteId` 的事实输入，不是自动触发器。

### 7.5 退役 `evidenceReadiness.js` 与 `adaptiveRagController.js`

迁移分两阶段：

1. 新路径 feature flag 下运行时，旧文件继续存在供 off/on A/B；
2. Gate 通过并完成一次独立 holdout 后，删除旧 runtime 引用、旧 prompt、旧 tests 和旧 calibration 脚本；历史报告与 JSON 不删。

`adaptiveRagController.js` 中仍有价值的 query preparation/retrieval helper 应先下沉到 `searchNotesService` 或独立纯函数，不能因删除控制器而复制一份。

### 7.6 修改 `agenticPrompt.js`

删除旧规则：

- “严格按 readiness 决策”；
- `readHint` 优先于 readiness；
- 模型自行决定是否调用 readNote；
- `no_evidence` 等于“笔记里根本没有”。

替换为短协议：

```text
searchNotes/readNote/keywordSearchNotes 返回后，不得直接输出正文。
若当前任务是知识问答，必须调用 submitEvidenceAction。
若当前任务是创建/追加/编辑提案，可直接调用对应 propose* 工具。
read/search 补救只能通过 submitEvidenceAction 请求，由控制器执行。
```

动作选择的详细语义放在 `submitEvidenceAction` tool description 中，避免 system prompt 和工具 schema 维护两份长规则。

### 7.7 IPC、eval 与 UI

`ipcHandlers.js`：

- 每请求创建 `EvidenceActionSession`；
- 注入 search/read/keyword services；
- 注册内部 `submitEvidenceAction`；
- 新路径 flags：
  - `AIDOC_EVIDENCE_ACTION_ENABLE=1`
  - `AIDOC_EVIDENCE_ACTION_DISABLE=1`
- Gate 前默认关闭；旧 flags 保留用于对照。

`scripts/rag-eval-agentic.js` / `-lib.js`：

- 产品与 eval 共用同一控制器，禁止 evaluator 自己模拟动作；
- 每题落盘完整 `evidenceActionTrace`；
- 区分 model-requested action、controller-accepted action 和实际执行结果；
- 记录终态 finalText，而不是只看外层 stream.text；
- 统计 schema repair、unauthorized、budget rejection 和 forced-step failure。

UI：

- `submitEvidenceAction` 默认不展示成普通工具卡片；
- `read_note/search_again` 继续展示现有读取/检索状态；
- 可在开发模式展示动作 reason 和 missingAspects；
- 最终 `finalText` 仍作为 assistant 消息正文保存。

## 8. Trace 合同

每题至少落盘：

```js
{
  policy: 'llm-evidence-action-v1',
  rounds: [
    {
      round: 1,
      requestedAction: { ...rawModelArgs },
      accepted: true,
      validationErrors: [],
      execution: {
        status: 'terminal | executed | rejected',
        tool: 'readNote | searchNotes | keywordSearchNotes | null',
        evidenceAdded: 0,
        latencyMs: 0
      },
      missingAspects: [],
      rationale: '...'
    }
  ],
  terminalAction: 'answer | clarify | abstain',
  followUpsUsed: 0,
  decisionRepairs: 0,
  totalMs: 0
}
```

不在日志中保存隐藏 chain-of-thought。`rationale` 限制为一句可审计理由，例如“目标笔记已命中，但当前证据缺少十步流程中的后四步”。

## 9. 评测设计

### 9.1 动作 oracle

旧 13 题、repair-holdout 16 题、closure-holdout 16 题都已烧掉，只能作为 dev。实现前为它们补一份离线动作 oracle：

```text
answer
read_note(noteId)
search_again(searchMode)
clarify
abstain
```

oracle 判断基于“该轮实际给模型的初始 evidence”，而不是只按题目静态标注。相同问题在不同检索结果下允许有不同正确动作。

动作 oracle 只用于诊断，最终上线 Gate 仍看答案结果和成本，避免为了刷 action accuracy 牺牲最终效果。

### 9.2 必须覆盖的切片

1. **chunk incomplete/source locked**：正确动作应偏 `read_note`；
2. **chunks already sufficient**：应 `answer`，防止全文滥读；
3. **retrieval mismatch but recoverable**：应 `search_again`；
4. **ambiguous reference/scope**：应 `clarify`；
5. **unanswerable under corpus budget**：应 `abstain`；
6. **write proposal after search**：应调用 propose tool，不被 EvidenceAction 阻断；
7. **long enumeration after readNote**：专门评估最终答案完整性。

### 9.3 指标

主要结果指标：

- deterministicPass / answer-point coverage；
- citation validity 与 citation support；
- `full → partial/miss` 回归数；
- 正确澄清率、正确弃答率；
- bucket-A 净修复数。

动作诊断指标：

- action confusion matrix；
- `read_note` recall / precision；
- `search_again` recoverability；
- schema valid rate；
- action repair rate；
- unauthorized/budget rejection 次数；
- proposal-flow bypass 正确率。

成本指标：

- LLM calls / question；
- follow-ups / question；
- prompt/completion tokens；
- P50/P95 首个可见状态时间和最终完成时间；
- 终态前 decision rounds。

## 10. 实施切片

### Slice 0：冻结旧系统归因与动作 dev oracle

- 产出旧 45 题逐轮 action oracle；
- 补齐 H1 解释表：final/deterministic label、terms length、distinct notes、margin、hint、sourceHit、coverage；
- 把 closure-holdout 的“12 non-full 中 9 enough、7 deterministic enough”写入可重复 JSON；
- 不修改运行时代码。

完成条件：任何人可以只看 JSON 复算旧机制的 false-answer/read/read-miss 分布。

### Slice 1：合同、controller 与 service seam

- 新增 `evidenceAction.js`、`evidenceActionController.js` 及单测；
- 抽取 search/read/keyword service，不改变现有 tool 外部行为；
- 复用 corpus session；
- 完成 action validation、预算、授权、终态输出和 trace；
- 此阶段不接产品 stream。

完成条件：纯单测能跑通 answer、read→answer、search→answer、clarify、abstain、非法动作修复/失败关闭。

### Slice 2：强制 step 集成与 eval-only 开关

- 接入 `generationClient` 的动态 tool choice/stop condition；
- eval 注册 `submitEvidenceAction`；
- proposal tools 作为唯一旁路；
- 新旧路径在烧掉的 dev 集做配对；
- 验证 provider 是否都支持强制工具选择；不支持则实现自有 loop。

完成条件：在测试和 eval 中构造“模型试图直接回答”时，正文不会被交付；必须出现合法 action 或安全终止。

### Slice 3：dev 调整与实现冻结

- 只允许调整 action tool description、schema 兼容性和控制器 bug；
- 禁止按题硬编码答案词、noteId 或动作；
- 达到 dev Gate 后冻结实现、prompt、model profile、eval oracle 和 commit；
- 此前不制作新的最终 holdout。

### Slice 4：新冻结 holdout off/on

- 从未参与旧 59、repair 16、closure 16 的笔记中制作新题；
- 必须包含五类终态，不再全部是正向枚举题；
- 先冻结题目、source、answer points、expected initial action 和 SHA-256；
- 同模型、同索引、同温度跑旧路径 vs EvidenceAction；
- 结果不因不满意而重跑或改题。

### Slice 5：默认开关与删除旧路径

Gate 通过后：

- 默认启用 `AIDOC_EVIDENCE_ACTION_ENABLE` 对应路径；
- 保留一个 release 周期的 disable kill switch；
- 删除 `deriveReadHint`、readHint prompt、readHint hard fallback；
- 删除 readiness runtime judge、threshold calibration runtime 依赖和旧 adaptive fallback；
- 保留历史报告、评测 JSON 和迁移说明；
- 更新 `2026-07-17-agentic-corpus-access-design.md` 实施状态与路线图。

## 11. 单元与集成测试清单

### 11.1 Schema/validator

- 五种 action 的合法最小输入；
- action 与字段不匹配；
- answer 缺 finalText/引用；
- read_note 未授权 noteId；
- search_again 空 query/重复 query/禁用 mode；
- clarify 非问题文本；
- abstain 错误宣称“库里不存在”的 prompt fixture；
- rationale 超长时截断但不影响动作。

### 11.2 Controller

- initial search → decision_required；
- read_note → evidence 增加 → 再次 decision_required；
- search_again semantic/keyword；
- 两次 follow-up 后禁止第三次；
- 一次 schema repair；
- 第二次非法动作安全终止；
- abort 级联；
- citation registry 跨 search/read 保持唯一；
- terminal 后拒绝继续动作。

### 11.3 Generation client

- decision_required 时普通文本不出流；
- 强制 action tool choice；
- answer.finalText 直接成为最终 assistant 文本；
- clarify/abstain 同理；
- proposal tool 可在 search 后执行；
- proposal 工具之外不能绕过 action；
- provider 不支持强制 tool choice 时显式失败/回退；
- 旧 readHint hard fallback 在新 flag 关闭时仍保持可回滚。

### 11.4 Eval

- action trace 完整落盘；
- requested/accepted/executed 三者不混写；
- finalText 进入 citation validation；
- action confusion matrix；
- off/on 报告包含延迟、token、修复与回归逐题列表。

## 12. 验收 Gate

### 12.1 正确性硬门槛

- action schema 最终有效率 100%；允许一次修复，但不得静默跳过；
- 未授权 noteId 读取成功次数为 0；
- 超预算额外 corpus access 成功次数为 0；
- citation validity 不低于旧路径；
- 新 holdout 上 `full → miss` 为 0，`full → partial` ≤1 且逐题解释；
- clarify/abstain 题不得用通用知识强答。

### 12.2 效果目标

以下是目标，不以改题/反复重跑强行达成：

- closure 型 bucket-A dev 上 `read_note` recall ≥70%，precision ≥70%；
- closure 16 题 dev 相对旧路径 deterministicPass 净增至少 3 题；
- 长枚举 answer-point coverage 明显高于“读了但自由合成”的旧路径；
- 新冻结 holdout 的总体 deterministicPass/answer coverage 有正增益，且无 citation/abstention 回归。

若动作选对但最终答案仍漏项，问题归入 EvidenceAction answer 合成；若动作选错，归入 decision；两者必须分开统计。

### 12.3 成本护栏

- corpus follow-up 仍最多 2 次；
- decision rounds 最多 3 次（initial + 2 follow-ups）；
- P95 总延迟默认不超过旧路径 1.5×；
- 平均总 token 默认不超过旧路径 1.5×；
- 非 RAG 闲聊和通用问题不进入 EvidenceAction，延迟不变；
- 已充分题的额外 read/search 率 ≤20%。

任一正确性硬门槛失败：flag-off。效果未提升但护栏通过：保留实验分支，不默认开启，不用“架构更漂亮”替代产品收益。

## 13. 风险与对策

| 风险 | 对策 |
|---|---|
| 同一个模型生成并自评答案，可能自信地接受错误 claim | 强制引用、冻结 eval、必要时后续引入独立 verifier；V1 不声称解决全部校准问题 |
| 结构化 tool call 让最终正文失去 token 流式 | 先保正确性；显示工具状态；真实体验需要后再做参数增量流 |
| 模型过度 `read_note` | 两次硬预算 + read precision/full-set unnecessary-read 指标 |
| 模型过度 `search_again` | 重复 query 拒绝 + 两次预算 + recoverability 指标 |
| 模型把没找到说成库里没有 | action description 统一语义；abstain fixture 与人工审计 |
| 长全文带来噪音或仍漏项 | answer 动作必须提交完整候选答案；长枚举单列 coverage；必要时利用 sectionId，不无限读全文 |
| proposal 写流程被强制 QA 动作阻断 | proposal tools 是 search 后唯一非 EvidenceAction 旁路，并有端到端测试 |
| provider 的 tool schema/forced choice 兼容性不同 | 平坦 schema；启动探针；不支持时用自有 loop，不静默退化 |
| 新控制器和旧 hard fallback 同时执行 | flags 互斥校验；新路径启用时禁止注册旧 pendingReadHint 逻辑 |
| eval 继续只落盘 toolCalled，无法归因 | action trace 为必需字段，缺失即 evaluator fail |

## 14. 非目标

本轮不做：

- 独立第二模型 verifier；
- 训练 Self-RAG/reflection tokens；
- GraphRAG、知识图谱或外部 web search；
- 无限 agent loop；
- 新的 `specificsDemand`、答案形状正则或 dominant-note 阈值；
- 用 LLM 自报 confidence 控制分支；
- 证明主题“全库不存在”；
- 重做 `readNote` 分页、citation registry 或 corpus access 预算；
- 为获得好看的数字复跑已烧掉 holdout；
- 在新路径 Gate 前删除旧代码。

## 15. 最终代码形态

Gate 通过并删除旧路径后，知识问答控制面应收敛为：

```text
searchNotes service       首次定位与证据返回
readNote service          授权全文/分节读取
keywordSearch service     可选字面补搜
corpusAccessSession       引用、授权、访问预算
EvidenceActionController  唯一状态/执行所有者
submitEvidenceAction      唯一 LLM 语义决策协议
generationClient          强制 step 与终态交付
```

不再存在：

```text
evidenceReadiness 四标签裁判
readiness threshold calibration 运行时依赖
deriveReadHint 独立便利贴
readHint 优先级 prompt
基于 readHint 的专用 hard fallback
query_mismatch/ranking_uncertain -> 固定 fallback 映射
```

这就是本轮奥卡姆剃刀的边界：**删掉重复判断，不删掉必要状态；让一个语义决策点选择动作，让代码保证动作真的发生。**

## 16. 参考资料

本地调查与历史设计：

- `docs/rag/eval/2026-07-23-readiness-readhint-architecture-attribution.md`
- `docs/rag/eval/2026-07-23-readhint-precision-recall-audit.md`
- `docs/rag/eval/2026-07-23-readhint-attribution-repair-holdout.md`
- `docs/rag/eval/2026-07-23-readnote-closure-step3-report.md`
- `docs/rag/eval/corpus-access-oracle-report.md`
- `docs/rag/eval/obbase-real-pipeline-report.md`
- `docs/superpowers/specs/2026-06-03-evidence-gated-adaptive-rag-design.md`
- `docs/superpowers/specs/2026-07-17-agentic-corpus-access-design.md`

研究：

- SURE-RAG: https://arxiv.org/abs/2605.03534
- Self-RAG: https://arxiv.org/abs/2310.11511
- Corrective Retrieval Augmented Generation: https://arxiv.org/abs/2401.15884
- Active Retrieval Augmented Generation (FLARE): https://arxiv.org/abs/2305.06983
- ReAct: https://arxiv.org/abs/2210.03629
- Structured Ignorance Certificates: https://arxiv.org/abs/2606.08571
- Knowing When Not to Answer: https://arxiv.org/abs/2604.14799
