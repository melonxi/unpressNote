# evidenceReadiness × deriveReadHint 架构归因报告

> 2026-07-23。承接 `2026-07-23-readhint-precision-recall-audit.md`（信号层召回率 17-25% 的实证）与 `2026-07-23-readnote-trigger-closure-handoff.md`（三层归因框架）。
>
> 本报告不是新实验，是一次**架构层面的根因归因**：把"便利贴/证据充分性机制为什么撬不动失败题"这个现象，从"某个阈值没调好"下沉到"两个模块在层的划分上错了"。诊断部分基于对四个源文件的代码通读 + 已产出 eval 产物的交叉引用；对照部分引用 2026 上半年已成范式的 RAG 充分性研究。**本报告只做归因与目标形态判断，不含实现**；所有需要跑数才能确证的推断，均在 §7 明确标为"待验证假设"，不冒充结论。

## 1. 起因与范围

前序两份产物已经把"现象"钉死：`deriveReadHint` 信号层召回率仅 17-25%、精准率 50-60%（n=16），且这才是当前真正的天花板，不是决策层服从率。但两份产物都停在"这一层判断条件太严 / 有噪声"的描述层，没有回答一个更上游的问题：

> **为什么会有 `deriveReadHint` 这一层？它和 `evidenceReadiness` 到底是不是在做同一件事？**

本报告回答这个问题，范围限定在四个文件：

- `electron/aiGeneration/tools/evidenceReadiness.js` —— 证据充分性裁判
- `electron/aiGeneration/tools/searchNotes.js` —— `deriveReadHint` 便利贴检测器
- `electron/aiGeneration/tools/adaptiveRagController.js` —— 证据门控循环
- `electron/aiGeneration/tools/readNote.js` —— 全文分节读取执行器

## 2. 已确立的事实（勿重复验证）

### 2.1 代码事实（通读四文件确认）

| # | 事实 | 位置 |
|---|---|---|
| C1 | `evidenceReadiness` 判"enough"的核心闸门要求：rerank 分数够高 + 首末候选 margin 够大 + **query 强词在 top-3 证据里的覆盖率够** + termSignal 够 | `evidenceReadiness.js:170-200`（`hasConfidentEnoughEvidence`）|
| C2 | 上述"覆盖率"由 `computeTopEvidenceCoverage` 计算，度量的是**"query 里抽出的强词"是否出现在 top-3 证据文本里** | `evidenceReadiness.js:135-144` |
| C3 | `deriveReadHint` 判"是否要读全文"的条件：`specificsDemand` 正则命中 + 证据**集中在同一篇笔记**（dominant note，出现次数 ≥2-3）+ 无并列第二名 | `searchNotes.js:164-213` |
| C4 | `deriveReadHint` 显式读取 `readiness` 只为"若已判 no_evidence 则不贴便利贴"，除此之外**两模块的判定信号完全独立、互不复用** | `searchNotes.js:168-172` |
| C5 | 两模块产出在 `attachReadHint` 汇合：readiness 决定 answerPolicy（answer/partial/abstain），readHint 另行注入"回答前必须先 readNote"指令 | `searchNotes.js:215-226` |
| C6 | adaptive fallback（second-search / cross-rerank）挂在 `evidenceReadiness` 标签之后，每题最多 1 次，受 12s 预算门控 | `adaptiveRagController.js:304-397` |

### 2.2 实证事实（复用既有产物，勿推翻）

| # | 结论 | 证据 |
|---|---|---|
| E1 | 120 篇语料 / 59 题，top-5 完整取证率 72.9%（k=20 仅到 78%），约 27% 失败 | `obbase-real-pipeline-report.md` |
| E2 | 失败逐题归因三桶：**桶 A（最大，4-5 题）正确笔记已进 top5 但 chunk 盖不住答案点，读全文才有用**；桶 B（~4）近邻混淆/精确词；桶 C（4）指代歧义 | `obbase-phase3-top5-diagnosis.json` |
| E3 | `deriveReadHint` 信号层召回 17-25%、精准 50-60%（n=16）；"同一篇出现次数"这个 dominant-note 计数条件本身太严 | `2026-07-23-readhint-precision-recall-audit.md` |
| E4 | Oracle 实验证：readNote 强制执行可把桶 A 覆盖拉满（A0/A1=100%），工具机制本身没问题 | `corpus-access-oracle-report.md` |
| E5 | 当前语料规模下 fallback 极少被真题触发（query_mismatch/ranking_uncertain 稀有）| memory `adaptive-fallback-corpus-too-small` |

### 2.3 对照的业界范式（2026 上半年已成型）

- **检索成功 ≠ 证据充分**："a passage can be topical and still fail to justify the answer"；存在介于检索与生成之间的独立失败模式 context sufficiency——文档排序正确却缺少回答所需的具体信息。
- **充分性是集合级（set-level）属性**（SURE-RAG）：缺失的一跳、证据间的冲突，靠对每个 passage 独立打分**看不出来**。
- **可行动的弃权**（Structured Ignorance Certificates）：弃权不只是拒答，要说清缺什么、补什么能解锁。
- **epistemic gap**：模型无法区分"证据缺失"与"库里就没有"——从生成侧本质不可解，业界转而**校准弃权**而非追求"确认找全"。

## 3. 归因：根因是"层的混淆"

**核心结论：`deriveReadHint` 不是一个独立能力，它是 `evidenceReadiness` 一个判定缺陷的下游补丁。两个模块在争夺同一个判断——"这堆证据够不够答"——却用两套互相不知情、且都没瞄准真正信号的启发式。**

### 3.1 evidenceReadiness：把"相关性"当成了"充分性"

由 C1+C2：`evidenceReadiness` 判"enough"依赖的覆盖率，度量的是 **query 强词有没有出现在证据里**。但"query 词命中"回答的是"检索有没有打中主题"（相关性 / retrieval success），**不是"这些 chunk 里有没有答案"（sufficiency）**。

这正是 §2.3 第一条范式警告的教科书情形。而 E2 的**桶 A**——"正确笔记已进 top5，但 chunk 盖不住答案点"——就是这个缺陷的实证指纹：这类题里 query 词是命中的（覆盖率高、看着 enough），可**答案跨度不在 chunk 里**；而答案不在 query 里，query 词覆盖率**在原理上就测不出这个缺口**。

> 也就是说，`evidenceReadiness` 的"enough"闸门，本质是一个**相关性闸门戴着充分性的帽子**。

### 3.2 deriveReadHint：为补这个洞而生，却用了更弱的信号

正因为"enough"会把桶 A 放行，才需要一个下游补丁去喊"等等，这题得读全文"——这就是 `deriveReadHint` 存在的理由。但由 C3，它判定"要读全文"用的是 `specificsDemand` 正则 × **笔记出现次数集中度**。

"同一篇出现几次"度量的是**证据分布集中度**，跟"这篇的 chunk 到底盖没盖住答案点"**没有因果关系**——集中不代表够答，够答也不必然集中。信号选错了，17-25% 的召回（E3）是这个错误的直接后果，不是阈值没调好。

### 3.3 两层互不知情、结论打架

由 C4：除了"已判 no_evidence 就闭嘴"，两模块的判定信号零复用。于是同一个"够不够答"的问题被判两遍、用两套逻辑，结论还经常冲突——audit 里 003/015 的假阳性（readiness 侧其实够答，readHint 侧却要求读全文）就是两套启发式打架的产物。

**归因收束：当前设计不是"有两个各自待调优的模块"，而是"一个判断（证据充分性）被劈成两半，两半各自用错信号，且互相不知情"。** 继续在 `deriveReadHint` 的 dominant-note 阈值上调参（前序报告的建议方向），治的是 3.2 的症状，碰不到 3.1 的根因。

## 4. 判断：两模块的必要性

| 模块 | 判断 | 理由 |
|---|---|---|
| `evidenceReadiness`（充分性/弃权层）| **保留，但需重构** | 它对应 §2.3 SOTA 背书的选择性弃权层，方向对；但 3.1 的"相关性冒充充分性"必须修，否则桶 A 永远漏 |
| `deriveReadHint`（独立便利贴检测器）| **作为独立模块废弃** | 它是 3.1 缺陷的补丁；17-25% 召回证明这个独立启发式是错误机制，应被吸收进充分性裁决，而非继续调参 |
| adaptive fallback（second-search / cross-rerank）| **小语料下候选下线** | E5 实证当前语料几乎不触发；12s 预算 + 级联取消 + 二次判官的复杂度投入产出倒挂，建议 gate 在语料规模后或暂时移除，裁决/弃权部分保留 |
| `readNote` 执行器 + `corpusAccessSession` 预算 | **保留** | E4 证明机制无问题；它是 `read_more` 动作的落地执行器 |

## 5. 建议的目标形态（留待决策，本报告不含实现）

把劈成两半的判断收敛成**单一充分性裁决 → 四个互斥动作**，`deriveReadHint` 折叠为其中一个分支：

```
evidenceReadiness 产出唯一 verdict + action：
  answer       集合级充分            → 基于证据直接答
  read_more    笔记已锁定、答案跨度未覆盖 → 升级 readNote（吸收 deriveReadHint）
  reformulate  主题在库、检索没打中（query_mismatch）
  abstain      主题不在库（no_evidence）→ 可行动弃权（带 missingAspects）
```

三个设计原则：

1. **把"够不够答"从 query 词覆盖换成答案侧信号。** 答案词事前未知，但 SOTA 给了可落地的两条：(a) **抽取式恢复**——试着从 top chunks 抠出"答案形状的跨度"（数字/清单/字段定义），抠不出 → `read_more`；(b) **结构显式性**——用已有的 `specificsDemand` 判"问题要什么形状的答案"，再核对 chunk 里**有没有那个形状**，而不是核对"笔记出现了几次"。
2. **`read_more` 是裁决的一个分支，不是下游独立正则。** 废掉 `deriveReadHint` 独立函数与它和 readiness 的双套对齐。
3. **`read_more` 走硬兜底，不走软提示。** 与交接文档 Step 2 及本仓库"结构优于措辞"哲学一致：裁决为 `read_more` 且模型到作答仍未调 readNote → 由 `adaptiveRagController` 强制执行一次 readNote 并入证据。第一版"模型自选"全 0 调用已证明软层不可依赖。

## 6. 待验证假设（改代码前必须先离线证实/证伪）

本报告的归因链中，有一环是**推断而非已测**，按仓库纪律单列，改任何代码前先用离线重放确证：

- **H1（核心假设）**：桶 A 的题在 `evidenceReadiness` 里被判为 `enough`（而非 query_mismatch/ranking_uncertain）。
  - 验证：对 §2.2 的桶 A 题离线重放 `classifyEvidenceDeterministically` + `hasConfidentEnoughEvidence`，看它们的 finalLabel。若确为 enough → 3.1 归因坐实；若已被判非 enough → 说明缺陷形态不同，需修正归因。
  - 纯离线、复用现有索引与产物，不烧 holdout、不调 LLM。
- **H2**：把 `read_more` 信号从"dominant-note 计数"换成"答案形状匹配 / 抽取式恢复"，桶 A 召回能从 25% 显著上抬。
  - 验证：dev 集（含已烧掉的旧 13+16 题）上做新旧信号的离线对照召回，**不许看新 holdout**。

## 7. 局限性（如实说明）

- 本报告的实证底座（E3）样本量 n=16、non-full 仅 12 道，召回/精准的置信区间很宽；归因方向可靠，具体百分比不可当精确指标。
- §3.1 的桶 A 归因含推断成分（H1），在离线重放确证前，不应写进对外叙事的"已证事实"。
- E1 的 72.9% 基线本身可能被低估：交接文档 §3.2 指出 keyword 分支在基线跑批中疑似静默 0%，未结案；若属实，修好后需重跑基线，本报告的失败桶配比可能微调。
- 本报告只做归因与目标形态判断，未产出任何实现或新实验，符合"先有数据再下结论"纪律。

## 8. 复核补记（2026-07-23，逐条核对代码后追加）

对本报告做了一次独立复核：C1-C4 四条代码事实逐一比对源码，**全部准确**；"相关性冒充充分性"的核心归因（§3.1）与"deriveReadHint 是下游补丁"的定性（§3.2）成立。以下为复核新增的事实、风险与对 §6 验证方案的修订。

### 8.1 新增代码事实：中文 query 下覆盖率闸门大概率空转

`extractStrongQueryTerms` 对纯中文只收录"含字母数字的中文串"（`evidenceReadiness.js:119-121`），且 `terms.length === 0` 时 `computeTopEvidenceCoverage` 直接返回 1（`evidenceReadiness.js:136`）。即**对纯中文自然语言提问，覆盖率闸门恒为满分、形同虚设**，"enough"实际只由 rerank 分数 + margin 决定。这比 §3.1 的表述更进一步：在中文语料上，充分性闸门不只是"测错了东西"，而是**根本没在测**。H1 重放时应逐题记录 `terms.length`，把这条一并坐实。

### 8.2 H1 的一个可能翻车点（验证时必须记录）

`hasConfidentEnoughEvidence` 存在多笔记窄 margin 的前置否决（`evidenceReadiness.js:193-194`）：top-3 证据散在 ≥2 篇且 margin 窄时直接判非 enough。若桶 A 的题恰好命中这条路径，会被判为 ranking_uncertain 而非 enough，则 §3.1 的"桶 A 被 enough 放行"不成立，归因形态需改写。**H1 重放必须逐题记录该否决是否触发**，不能只看 finalLabel。

### 8.3 §5 原则 1 有重蹈覆辙的风险

目标形态建议复用 `specificsDemand` 正则判"问题要什么形状的答案"——但这正是 audit 里精准率仅 50-60% 的那个正则。方案换掉的是 dominant-note 计数这半边，保留的仍是弱信号那半边。**H2 的对照实验必须把 specificsDemand 本身的假阳性单独计入**，否则新方案可能只是把噪声换了个位置。

### 8.4 对"dominant-note 无因果关系"（§3.2）的修正

集中度确实测不出"chunk 盖没盖住答案点"，但它与"笔记已锁定"强相关，而笔记锁定恰是 `read_more` 分支的前置条件。应废弃的是"用它判**要不要**读"，信号本身可保留用于"读**哪篇**"。§4 的"作为独立模块废弃"结论不变，但吸收时不应把该信号整个丢掉。

### 8.5 复核后的行动顺序

1. **先跑 H1 离线重放**（唯一下一步动作）：逐题记录 finalLabel、`terms.length`（验证 §8.1）、多笔记否决是否触发（验证 §8.2）。纯离线零成本，跑完才知道本报告结论能不能用。
2. 重跑任何基线前，先结掉 §7 提到的 keyword 分支疑似静默 0% 悬案，否则失败桶配比不可信。
3. H1 成立后再做 H2，且按 §8.3 修订对照设计。
4. fallback 下线建议（§4）无异议，E5 实证足够。

## 9. 产物与引用

**本文件**：`docs/rag/eval/2026-07-23-readiness-readhint-architecture-attribution.md`

**复用（未修改）**：
- `docs/rag/eval/2026-07-23-readhint-precision-recall-audit.md`
- `docs/rag/eval/2026-07-23-readnote-trigger-closure-handoff.md`
- `docs/rag/eval/obbase-real-pipeline-report.md`
- `docs/rag/eval/obbase-phase3-top5-diagnosis.json`
- `docs/rag/eval/corpus-access-oracle-report.md`

**代码位置**：`evidenceReadiness.js:135-200`、`searchNotes.js:164-226`、`adaptiveRagController.js:164-397`、`readNote.js`、`corpusAccessSession.js`

**业界范式来源**：
- SURE-RAG（充分性为集合级属性）：https://arxiv.org/abs/2605.03534
- From Retrieval to Evidence Sufficiency（检索≠充分，需判官）：https://medium.com/@yu-joshua/from-retrieval-to-evidence-sufficiency-why-rag-needs-a-judge-before-it-answers-8719596bea75
- RAG's Dirty Secret（context sufficiency 独立失败模式）：https://tianpan.co/blog/2026-04-10-rag-context-sufficiency-problem
- Structured Ignorance Certificates（可行动弃权）：https://arxiv.org/html/2606.08571v1
- Knowing When Not to Answer（弃权校准）：https://arxiv.org/html/2604.14799
