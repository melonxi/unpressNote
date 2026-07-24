# 里程碑 7 重定义:Agentic 语料访问(检索工具箱)设计与实施计划

> **接续说明**:本 spec 重定义 [`docs/roadmap/2026-07-17-three-tracks-tools-agenticrag-maintenance.md`](../../roadmap/2026-07-17-three-tracks-tools-agenticrag-maintenance.md) 的里程碑 7。原定义"模型自主决定的多轮检索循环"被证据否定,新定义为 **agentic 语料访问工具箱**:检索不再只有 `searchNotes` 一个固定 top-k 接口,而是"语义定位 / 精确词定位 / 全文读取"三个可组合的只读工具,由模型在受限预算内决定组合。
>
> 生成于 2026-07-17。状态:**Slice 0 已完成；Slice 1/2 代码与 BM25 新鲜度闭环已完成，但独立 repair holdout 的产品 Gate 未通过，`readNote` 和 `keywordSearchNotes` 均保持 flag-off**。纠偏审计确认：原 13 题被反复查看、改 oracle、调检索，已经是 dev，不是 holdout；生产 `searchNotes` 一度含题目到答案词的硬编码和隐藏 BM25 探测，现已全部删除。随后新建 16 题独立 repair holdout，DeepSeek v4 flash 的 off/readNote/keyword/both 四组中两个新工具实际调用均为 0，无法观察可归因修复；完整结果见 `docs/rag/eval/agentic-corpus-access-repair-holdout-report.md`。

---

## 0. 一句话结论

obbase 归一化基线(117 篇 / 59 题 / Full@5 78%)只剩 13 道非全中题,逐题分类显示:**最大失败桶是"正确笔记已进 top5 但 chunk 切片盖不住答案点"(4–5 题),多轮重搜救不了它,读全文能;真正需要"agentic 重搜"的只有约 4 题**。因此不做多轮检索循环,改做三件套工具箱 + 受限自主。业界同构先例:OpenAI Deep Research / company knowledge 的 search/fetch 型只读访问、Cursor(`codebase_search`+`grep_search`+`read_file`,语义+grep 组合比纯 grep 高 12.5%)、Claude Code(Grep/Glob/Read)。

## 1. 证据基础

### 1.1 obbase 13 道失败题分类(数据源:`obbase-real-pipeline-report.normalized-baseline.json`)

| 桶 | 题数 | 典型题 | 失败机理 | 对应工具 |
|---|---|---|---|---|
| A. 笔记已定位,切片盖不住 | 4(+1 边界) | "竞争力评分从多少到多少"(正确笔记占 4/5 槽,cov=0) | top-k chunk 接口分辨率不足;expandContext 有 windowN=1 / headingPath 相等 / 1200 token 三重上限 | `readNote` |
| B. 近邻混淆 / 精确词题 | ~4 | "压缩策略的分档阈值"(通用《深度解析》占满 top5,答案在 compaction-plan);"Phase 3 有哪些子阶段" | 语义近邻笔记压过目标笔记;答案点含可直查字面量(`< 0.6 → FULL`、`子阶段 1 — brief`) | `keywordSearchNotes`(须过 Oracle B1,见 1.3) |
| C. 指代 / 歧义 | 4 | "这个App的核心理念"、"项目中异步编程"、"系统崩溃了怎么办" | 孤立 eval 无指代对象;真实对话中 standaloneQuery 带历史重写可解大半 | 暂不做(部分是 eval artifact;剩余走澄清反问,缓议) |

注意:`obbase-phase3-top5-diagnosis.md` 是归一化**之前**旧管线的诊断(full 仅 19/59),失败集不同,**不要混用**;本表基于 normalized-baseline 逐题重新分类。

### 1.2 业界证据(2026-07-17 调研)

- **形态先例**:[OpenAI 当前说明](https://help.openai.com/en/articles/12584461-developer-mode-and-mcp-apps-in-chatgpt)显示 Deep Research / company knowledge 支持 search/fetch 型只读数据访问(当前已不再强制服务器必须同时提供二者),`searchNotes`+`readNote` 取其"先定位、后读取"的接口思想。[Cursor 官方实验](https://cursor.com/blog/semsearch):语义检索+grep+读文件由 agent 自选,组合比没有语义检索平均高 12.5%,代码库越大语义增益越大(支持保留向量线)。Claude Code 弃向量用纯 agentic search(我们不学这半步,理由见 4.1)。
- **反面证据(不做多轮循环的依据)**:[ACL 2026 industry《Is Agentic RAG worth it?》](https://aclanthology.org/2026.acl-industry.5.pdf)——agentic 不普遍优于,实验平均输入 token 约 3.3×、输出 token 约 1.9×、耗时约 1.5×,优化好的单轮管线可打平或反超。evidence-gated v1 已是保守版 adaptive routing。外部数字只作方向证据,本项目是否值得最终以配对 A/B 的真实 token、延迟和正确率为准。
- **RL 训练线(Search-R1 等)不可行**:需要 RL 训练自有模型;我们用现成 flash 级模型。其存在本身反证:小模型 prompt-only 自主判停不可靠,是要靠训练修的短板——所以我们的"自主"必须带 readiness 信号和硬预算。

### 1.3 一个必须诚实标注的校准

**`performRAG` 默认管线已是 hybrid(vector + BM25 keyword 融合)+ rerank**(`electron/RagVector.js` → `retrieveHybridCandidates`,`keywordIndex` 常驻)。桶 B 的失败是在 BM25 已参与的情况下发生的。因此 `keywordSearchNotes` 的增量假设不是"加关键词检索",而是两点:(1) **agent 自选判别词**(与用户原话不同的、更有区分度的字面量,如"分档 阈值"而非整句);(2) **结果不经融合与 rerank 稀释**,k 个槽位全给字面命中。这个假设**必须先过 Slice 0 的 Oracle B1(运行时可达性,非上帝视角标词)再实施**,不预设成立。

## 2. 目标 / 非目标

**目标**
- G1 `readNote`:按 noteId 读取笔记全文(自 RAG 索引重建),吃掉桶 A。
- G2 `keywordSearchNotes`:BM25 直查(不融合、不 rerank),吃掉桶 B——**以 Oracle B 达标为前置**。
- G3 受限自主:prompt 从"禁止二次检索"升级为"按 readiness 查表决策 + 每问题最多 2 次跟进工具调用",并由请求级执行器共享计数强制执行。
- G4 eval 闭环:先 Oracle 证伪天花板,后 agentic eval 验收,带回归护栏。

**非目标**
- 不做模型自主多轮向量检索循环(原切片 A 全量版)、不做 query decomposition(原切片 B,13 题中多部分失败题 ≤2)、不做 rerank 策略自适应(原切片 C;keyword 工具以"显式选工具"实现其精神,cross-rerank 仍由 readiness fallback 触发)。
- 不动向量管线、rerank、evidenceReadiness 内部逻辑。
- 不换运行时(仍 Vercel AI SDK;评估点仍在里程碑 8)。
- 不做渲染进程实况笔记读取(v1 从 RAG 索引重建;理由见 4.2)。

## 3. 现状盘点(复用资产)

| 资产 | 位置 | 在本计划中的角色 |
|---|---|---|
| agent 循环 + 工具注册 | `electron/aiGeneration/ipcHandlers.js`(`stepCountIs(4)`,`toolsParam`) | 注册两个新工具;主进程统一 stepCount 4→6 |
| 产品端 agent 参数 | `src/store/docChatStore.js`(当前显式传 `maxSteps:4`) | 删除渲染侧步数策略,避免覆盖主进程默认值 |
| 工具骨架范式 | `electron/aiGeneration/tools/proposeEditNote.js` 等 | 新工具照抄结构(buildXTool({tool,z,...}) + 纯函数可测) |
| 按 noteId 读全部 chunk 行 | `RagVector.js` 内 `readRowsForNoteFiltered` + `normalizeRows`(现供 expandCandidates 用) | `readNote` 执行器的数据源,已存在 |
| BM25 关键词索引 | `electron/rag/retrieval/keywordRetriever.js`(`retrieveKeywordCandidates`,支持 noteId 过滤,含 trace) | `keywordSearchNotes` 执行器;需补 pathPrefix/按 note 限流在 k 截断前生效 |
| chunk 行字段 | `noteid/source/chunkindex/chunkid/headingpath/blocktype/text/...`(`ragVectorIndex.js`) | 全文重建按 `chunkindex` 排序,`source` 作标题,`headingpath` 作结构 |
| 证据/引用体系 | `src/rag/citation/grounding.js` `toEvidenceList`;`searchNotes.js` 内 `globalCitationCounter` | 新工具输出证据项,需把 citation 计数器提升为跨工具共享 |
| eval 侧 agent 构建 | `scripts/rag-eval-agentic.js:329`(直接 `buildSearchNotesTool`) | 同步注册新工具并扩展 adapter 的 read/keyword 能力,保证 eval 与产品同构 |
| obbase 语料与真题 | `scripts/rag-eval-obbase-real.js` + `obbase-real-pipeline-report.normalized-baseline.json` | Slice 0 诊断与 Slice 1/2 验收的题源 |
| 诊断脚本范式 | `scripts/rag-diagnose-fallback.js` / `-lib.js` | Slice 0 新诊断脚本照此拆 lib+cli、可单测 |

## 4. 总体设计

### 4.1 工具箱形态(为什么保留向量线)

```
searchNotes        语义定位:哪篇笔记/哪些块(现状不动,含 hybrid+rerank+readiness)
keywordSearchNotes 字面定位:判别词/数字/配置名直查,不融合不稀释(Slice 2,Oracle 前置)
readNote           全分辨率读取:笔记身份确定后跳出 chunk 粒度(Slice 1)
```
站 Cursor 一边而非 Claude Code 一边(保留 embedding):中文口语提问 ↔ 笔记措辞的语义鸿沟大,grep 对"这个App的核心理念"无能为力;向量线是已验证到 78% 的资产且承载护城河 3。三工具都是**只读**,无提案面、无确认卡片。

### 4.2 readNote 设计

- **输入**:`{ noteId: string, sectionId?: string, cursor?: string }`。不用自由文本 `heading`:同名标题无法唯一定位。`sectionId` 由 toc 返回,稳定映射到完整 `headingPath`+出现序号;`cursor` 是不透明续读游标,只允许原样回传。
- **noteId 能力约束**:noteId 必须来自本请求 searchNotes/keywordSearchNotes 返回的证据 metadata,或当前显式 `noteIdHint`。不只靠 prompt:请求级 corpus access session 维护 `authorizedNoteIds`,readNote 对未授权 id 返回 `status:'forbidden_note_id'`。
- **数据源**:RAG 索引行重建(`readRowsForNoteFiltered` → 保留 `source/blockType/contentHash` 的 normalize → 按 `chunkindex` 排序 → 去除 split overlap → 按 `headingPath` 分组)。**不走渲染进程实况**:eval harness 可跑、零新 IPC、与 searchNotes 证据同源一致(引用可对齐 chunkId);陈旧性与整条 RAG 线相同,里程碑 2"编辑即增量索引"落地时一并解决。
- **输出**:`{ status:'ok', noteId, noteTitle, totalChunks, truncated, toc?, evidence:[...], nextCursor?, hasMore, instruction }`。evidence 为逐块证据项(带请求级 citationId、headingPath),复用既有引用规则;instruction 重申"引用 readNote 证据同样用 [N]"。
- **长笔记策略(自闭环,不依赖其他工具)**:单次序列化正文预算约 6000 字符。≤上限 → 全文;超限且无 sectionId/cursor → 返回受同一总输出预算约束的 toc + 首批正文;选择 sectionId 后从该节首块开始;任意批次未读完均返回 `nextCursor`/`hasMore:true`,下一次可精确续读,包括单节本身超过 6000 字符的情况。toc 过长时也分页,不承诺"完整 toc + 6000 正文"同时无上限返回。
- **instruction 组合**:按已注册工具组合生成(`buildReadNoteTool` 收 `keywordToolAvailable` 标志,默认 false),严禁指向尚未注册的工具。
- **错误**:noteId 无行 → `status:'not_found'`;sectionId/cursor 非法或不匹配 → `status:'invalid_cursor'`;均不回退到猜测读取。

### 4.2.1 请求级 corpus access session(硬约束)

`createCorpusAccessSession({ maxFollowUps:2, noteIdHint })` 由 `ipcHandlers.js` 和 eval harness 每个用户请求各建一次,三个语料工具共享。它统一持有:

- `citationRegistry`:跨工具单调分配 citationId;
- `authorizedNoteIds`:search/keyword 每次返回证据后登记;初始化时可登记显式 noteIdHint;
- `initialAccessConsumed`:第一次 search/keyword 算初始访问,不计跟进;
- `followUpsUsed`:此后 search/read/keyword 每次执行前原子消费,最多 2 次。

超预算统一返回 `status:'budget_exceeded'`。`stepCountIs(6)` 只是循环保险丝,不是预算实现;写提案工具不占 corpus follow-up 预算。

### 4.3 keywordSearchNotes 设计(Slice 2,Oracle 前置)

- **输入**:`{ terms: string, k?: number(默认 8), pathPrefix?: string, noteId?: string }`。`terms` 是空格分隔的字面词组;description 强调"用于精确术语/数字/文件名/配置 key/短语,应选**与用户原话不同的判别词**;模糊语义问题用 searchNotes"。`pathPrefix` 按 `metadata.source` 前缀过滤(对着桶 C 的"项目歧义"留的口子,如 `01_项目/旅行Agent/`)。
- **执行器**:扩展 `retrieveKeywordCandidates` 支持 `pathPrefix` 与 `maxPerNote=2`,在遍历完整 BM25 排序列表时先做 noteId/pathPrefix/每 note 限流,再在最终 candidates 达 k 时截断。禁止先取 top-k 再去重,否则高频近邻仍会把目标笔记挤出。纯 BM25,不融合、不 rerank、不 expand。
- **输出**:同 searchNotes 的证据形态 + `instruction`(引用规则 + "命中后若需全文用 readNote")。
- **索引新鲜度前置**:`RagVector.keywordIndex` 已补 add/update/remove 后的串行安全重建；重建失败时清空内存索引，禁止继续使用陈旧 BM25。后续若性能数据证明全量重建过慢，再改为增量维护。

### 4.4 受限自主(prompt 决策表,替换 agenticPrompt 规则 4)

**核心矛盾(必须先解)**:桶 A 的题(证据主题对口但缺具体值)在 readiness 判官眼里**很可能就是 `enough`**——判官不知道答案该含哪个字面量,无法验证"缺席"。若把 `enough` 写成硬停,readNote 在它唯一该救的桶上永不触发。解法是给 searchNotes 输出侧加一个**确定性计算的 soft signal `readHint`**(不新增 LLM 判断):

- execute() 内确定性计算两个布尔:`dominantNote`(top-k 中 ≥3 块来自同一 noteId)× `specificsDemand`(问题命中"多少 / 几个 / 哪些 / 从…到 / 阈值 / 评分 / 清单 / 步骤 / 字段"类表层模式)。两者同时成立 → 返回附 `readHint:{noteId,title}` + 一行条件指令。
- soft 不 hard 的理由:误触发代价是一次便宜的 readNote(受 2 次跟进硬预算约束),漏触发代价是回到现状——不对称,支持宽松触发;hard override 会和 answerPolicy 体系打架,且剥夺"片段里其实已有值"时的短路。

决策表:
```
searchNotes 返回后:
- enough / answer_from_evidence，且 readHint 未触发                → 直接回答,不再调工具
- enough，但 readHint 触发且返回片段里确实没有所要的值            → readNote(该 noteId) 再答,不外推
- 证据已含目标笔记，但缺具体数字/列表/细节(readiness 非 enough) → readNote(该 noteId)
- 结果整体跑偏，且问题含精确术语/数字/文件名                     → keywordSearchNotes(判别性字面词)
- no_evidence / abstain，且不存在可提取的精确字面锚点             → 明确说没找到,不补答
- no_evidence / abstain，但问题或已见证据存在精确字面锚点且预算未用 → 允许一次 keywordSearchNotes;仍无证据才最终 abstain
跟进预算:每个用户问题最多 2 次跟进工具调用(readNote / keywordSearchNotes / 换词 searchNotes 合计)。
预算用完仍不足 → 只答证据支持的部分并说明缺口。
```
原"不要为同一问题再次检索"的钳制**不是删除而是替换**:从"禁止"变为"预算内查表",readiness 信号仍是决策输入。`stepCountIs` 4→6(search+2 次跟进+回答留余量),但真正上限由 corpus access session 执行。**验收加一条:46 题 full 集上不必要 readNote 实际调用率 ≤20%**(分母为 baseline top5 已覆盖全部 answer points 的 46 题;只返回 readHint 但模型未调用不算误触发)。

### 4.5 citation registry 共享(小重构)

`globalCitationCounter` 目前是 `buildSearchNotesTool` 闭包私有。提升进 4.2.1 的请求级 corpus access session。三个检索类工具必须显式接收同一 session;单工具单测可用 `createCorpusAccessSession()` 工厂生成,不再允许多工具调用方静默各建计数器造成 citationId 冲突。

## 5. 切片计划

### Slice 0 — 天花板与可达性诊断(约 1 天,无产品代码)⛔ 不可跳
- 新脚本 `scripts/rag-diagnose-corpus-access.ts`（配套 `-lib.ts` 与单测，遵循 fallback 诊断范式），对 normalized-baseline 的 13 道非全中题做六项测量：
  - **Oracle A0(索引内容天花板)**:expectedAnswerPoints 对该题 source 笔记的全部索引行算覆盖率。只回答"索引里有没有",不直接作为 Slice 1 Gate。
  - **Oracle A1(readNote 可执行天花板,Slice 1 Gate)**:使用与计划中 readNote 相同的去 overlap、sectionId、6000 字符批次和最多 2 次跟进规则;允许 Oracle 选择最佳 section/cursor,测实际可返回 evidence 的覆盖率。A0 过而 A1 不过说明问题在读取协议/预算,不是语料缺失。
  - **Oracle A′(语料长度分布)**:统计每篇笔记总字符数、每 section 字符数、toc 序列化大小——13 题 source 与全语料的超限比例,验证 cursor 是真实可续读而非重复首段。
  - **Oracle B0(keyword 决策可达性)**:按 4.4 的真实决策表判断该题在 initial/fallback readiness 后是否有资格调用 keyword;`no_evidence + 精确字面锚点`必须计为可达。不可达题不进入 B1 成功数。
  - **Oracle B1(keyword 端到端可达性,Slice 2 Gate)**:标词**只允许运行时可见信息**。B1a 纯机械;B1b 真实 flash 模型接收与产品模型相同的 searchNotes tool payload(问题、完整 evidence/content、readiness/instruction),生成 1–2 组探测词。使用拟上线的 pathPrefix/每 note 限流/先过滤后 k 截断语义查询;同时满足 B0 可达且 source 进 top3 才算过。**禁止参考 answerPoints / source 内容标词。**固定 model/profile/prompt 版本并缓存原始响应,保证可复跑。
  - **Oracle B2(keyword 天花板,只做归因不做决策)**:答案点标词直查。B2 也不过 → 索引里无判别性字面量,该题 keyword 工具永远救不了;B2 过而 B1 不过 → 瓶颈在"找词"非"查词",工具做了也白做,归档等更强模型。
  - **Oracle C(readiness 冲突量化)**:对 13 题的 initial 证据跑现有 readiness 评估器,数清桶 A 有几题被标 `enough`——决定 4.4 的 readHint 是"保险"还是"承重墙",并作为 Slice 1 验收观察项的基线。
- 产出 `docs/rag/eval/corpus-access-oracle-report.{json,md}`。
- 已实现命令:`npm run eval:rag:corpus-access`。脚本先核对 117 篇语料与 13 题 source 完整性;原始临时索引缺失或不完整时拒绝写 Gate 报告。先以 `AIDOC_OBBASE_DIR=<ObBase 路径> AIDOC_OBBASE_PHASE1_REPORT=docs/rag/eval/obbase-recall-report.json npm run eval:rag:obbase-real` 重建隔离索引,再运行诊断命令。
- **Gate 判读**:Oracle A1 通过 ≥4 题 → Slice 1 立项成立;**B0 可达且 Oracle B1 通过 ≥2 题 → Slice 2 立项成立**,否则 Slice 2 砍掉(记进报告,不是失败;B2 结果附归因)。

### Slice 1 — readNote + 受限自主 v1(约 2 天)
- 新增 `electron/aiGeneration/tools/corpusAccessSession.js` + 单测,实现共享 citation/授权 noteId/2 次 follow-up 硬预算。
- 新增 `electron/aiGeneration/tools/readNote.js` + `readNote.test.js`(按 4.2,含稳定 sectionId/cursor/toc 分页/overlap 去重/instruction 组合);`RagVector` 暴露 `readNoteRows(noteId)` 薄方法;行归一化保留 source/blockType/contentHash。
- `searchNotes.js` 加 `readHint` 确定性计算(按 4.4:dominantNote × specificsDemand,纯代码,可单测)。
- `ipcHandlers.js` 注册 readNote;主进程 stepCount 4→6;`docChatStore.js` 不再显式下发 maxSteps;`agenticPrompt.js` 换决策表(4.4,本切片先不含 keyword 行)。kill-switch 关闭时直接不注册工具且不注入对应 prompt,不让模型浪费一步调用 disabled 工具。
- `scripts/rag-eval-agentic.js` 同步扩展 adapter、共享 session、注册 readNote,默认 maxSteps 同步为 6。
- 渲染侧:确认 `DocChatContent.vue` 对未知工具名的 tool-call 事件优雅显示,加友好文案("正在阅读《标题》全文…")。只读工具,无确认卡片。
- 默认关闭;验收通过后用 `AIDOC_READNOTE_ENABLE=1` 开启,紧急回退用 `AIDOC_READNOTE_DISABLE=1`。
- **验收 Gate(过了才默认开启)**:
  - 同一模型/profile/prompt、同一题集做 flag-off vs flag-on 配对 A/B;至少 3 次重复或缓存全部非确定性中间输出;
  - 13 题集净修复 ≥3;46 道 baseline full 题不允许 `full→miss`,`full→partial` 数量必须显式报告且 ≤1;
  - 59 题全量 mean coverage 不降(容差 1pt),citation validity 与 LLM judge citation support 均不降;
  - 成本:readNote 实际调用率 <40%,P95 步数 ≤6,并报告输入/输出 token 与 P50/P95 端到端延迟相对 flag-off 的倍率;默认 Gate 为 P95 延迟 ≤1.5×、平均输入 token ≤2.0×;
  - readHint:46 题 full 集上不必要 readNote 实际调用率 ≤20%;桶 A 中被 Oracle C 标为 `enough` 的题,readNote 实际触发;
  - 不达 → flag-off,回 Slice 0 重新诊断。

**当前验收记录（2026-07-17，纠偏后）**：实现与单元测试通过，但产品 Gate 未通过。原 13 题已经用于定位失败、修改 oracle 和调试实现，统一降级为 dev。Ark GLM-5.2 单轮配对中 on/off 的 source hit 都是 100%，deterministic answer pass 为 92.3%/84.6%；唯一 on-only 转移是 off 回答产生无效引用 `[0]`，`readNote` 调用过的题在 on/off 都通过，因此没有观察到可归因的净修复。禁止再靠重复同一 13 题补 Gate；默认不开启。

**独立 repair holdout（2026-07-17）**：从未用于旧 59 题的 13 篇笔记制作并预先冻结 16 题；检索 baseline 为 5 full / 1 partial / 10 miss。DeepSeek v4 flash 四组结果中，`readNote` 与 `keywordSearchNotes` 的实际调用均为 0；readNote 模式 deterministic pass 5/16→4/16，keyword 模式 P95 延迟约为 off 的 3.67×，both 模式 source/citation hit 14/16→13/16。因此 Slice 1/2 产品 Gate 均失败，继续 flag-off。

### Slice 2 — keywordSearchNotes(1–1.5 天,仅当 B0+B1 达标)
- 扩展 `keywordRetriever` 的 pathPrefix/maxPerNote/先过滤后 k 截断语义,并补 keywordIndex add/update/remove 新鲜度测试。
- 新增 `electron/aiGeneration/tools/keywordSearchNotes.js` + 单测(按 4.3);注册进 ipcHandlers 与 eval;prompt 决策表补 keyword 与 `no_evidence+lexicalAnchor` 例外;readNote 的 `keywordToolAvailable` 翻真。
- **验收 Gate**:B0+B1 达标题在配对 agentic eval 中净修复 ≥2;全量不允许 full→miss;模糊语义题 keyword 实际调用率 ≤5%;成本与引用沿用 Slice 1 Gate。

**当前实现记录（2026-07-17，纠偏后）**：Oracle B1 的 2/7 只保留为 dev 诊断；已实现公开 `keywordSearchNotes`、BM25 的 `pathPrefix`/`maxPerNote` 过滤、共享预算、IPC/eval 注册，以及 add/update/remove 后的索引安全重建。`searchNotes` 内部的答案型精确探测已删除；普通检索只允许从用户原话复制文件名、标识符和数字字面锚点，不能发明语料文件名、配置 key、答案值或结论。独立 repair holdout 中 keyword 实际调用为 0、没有可归因净修复，继续默认关闭。

### Slice 3 — 收口与报告(0.5–1 天)
- 原 13 题固定为 dev；oracle 文件状态为 `frozen-dev-oracle`，其 SHA-256 和源 fixture SHA-256 写入 `docs/rag/eval/obbase-agentic-split-manifest.json`，任一被修改时 evaluator 直接失败。
- 从未参与本轮修复的 46 道 full 题中按 `SHA-256(id + query + sourceRel)` 排序机械抽取 12 题，作为一次性 regression holdout，只回答“是否引入回归/滥用工具”，不能回答“失败题是否被修好”。看过结果后禁止调参再跑。
- 已完成一批实现冻结后独立制作、oracle 预先冻结的 16 题 repair holdout（5 full / 1 partial / 10 miss）；结果为两个新工具实际调用均为 0，Gate 失败。本批不再用于调整触发规则后重新验收。
- 终跑报告更新逐题转移矩阵、修复/回归清单、工具触发与预算拒绝分布、输入/输出 token、P50/P95 延迟、引用有效率与 citation support。

**本轮 regression holdout 结果（2026-07-17）**：GLM-5.2 单次配对无回归。工具 on/off 的 intended source hit 为 12/12 与 11/12，citation support 为 12/12 与 11/12，deterministic pass 为 1/12 与 0/12；on 没有任何 full→miss、引用退化或 pass 退化。唯一 `readNote` 调用发生在 `obbase-057`，使 intended source hit/citation 从 off 的失败变为 on 的通过；`keywordSearchNotes` 0 次调用。原始 answerPoints 多为章节标题/整句原文，导致语义正确回答仍被 deterministic oracle 判错，因此 pass 率只作诊断。完整记录见 `docs/rag/eval/agentic-corpus-access-correction-report.md`。本次之后 evaluator 已补 token usage 汇总；遵守一次性规则，不为补数据重跑。
- 把"指代/歧义桶(4 题)"的处置决定写进报告:带真实对话历史重测,仍失败者归入"澄清反问"候选(prompt-only,缓议不实施)。
- 更新本 spec 状态与路线图对应小节。

## 6. 风险与对策

| 风险 | 对策 |
|---|---|
| readiness `enough` 与"缺细节"冲突,readNote 在桶 A 不触发 | searchNotes 侧确定性 `readHint`(dominantNote × specificsDemand,4.4);Oracle C 先量化冲突面积;验收盯 readHint 命中桶 A 的 enough 题 |
| 全文噪音带偏回答(readNote 后 faithfulness 下降) | 长度护栏 + headingPath 结构化渲染;eval 的 answer-quality judge 盯 faithfulness;不达标收紧触发条件("仅当 readiness 非 enough 且证据已含目标笔记") |
| 索引陈旧(里程碑 2 未落地) | readNote 与 searchNotes 同源同陈旧,不引入新的不一致;里程碑 2 落地自动改善;spec 记录取舍 |
| 模型滥用新工具(每题都读全文/拿 keyword 查模糊语义) | 请求级 session 共享硬预算 + prompt 查表条件 + eval 监控实际调用;stepCount 只作第二保险丝 |
| citation/session 重构波及既有单测 | 单工具测试统一通过 session 工厂创建依赖;产品/eval 多工具入口强制显式共享,避免静默 citation 冲突 |
| keyword 工具增量为零(BM25 已在管线内) | Oracle B1 前置(运行时可达性,非上帝视角),不达标直接砍 Slice 2,损失半天诊断成本;B2 归因区分"找不到词"与"查不到" |
| 截断指令指向未注册工具(切片顺序 bug) | readNote 长笔记策略以 sectionId+cursor 自闭环;instruction 按 `keywordToolAvailable` 标志生成,Slice 1 绝不提及 keyword |
| 单节超过 6000 字符或同名标题导致续读死循环 | 稳定 sectionId + 不透明 cursor + nextCursor/hasMore;Oracle A1 跑真实批次协议 |
| renderer 显式 maxSteps 覆盖主进程默认值 | 删除 renderer 的步数策略,主进程和 eval 各有唯一默认值与回归测试 |
| stepCount 提高导致延迟尾部变差 | 共享预算上限 2 次跟进;配对 eval 同时卡 token、P50/P95 延迟与步数,不能只用步数代替成本 |
| BM25 进程内索引比向量表更陈旧 | 已补增删改后的串行安全重建；重建失败清空索引，后续用性能数据决定是否改增量维护 |

## 7. 与里程碑 6 / 8 的接口

- **对 6**:`readNote` 给 `proposeEditNote` 提供更完整的 originalText 摘取来源(全文在手,逐字 span 更不容易截错),间接降低编辑提案的定位失败率。
- **对 8**:三件套是维护 agent 的扫描原语——找重复/矛盾要"语义候选(searchNotes)→ 精确比对(readNote 全文)",补链要"字面共现(keywordSearchNotes)+ 语义相似"。8 的"无上限多轮"预算跑在离线扫描里,不受本计划交互式预算约束。citation registry 与工具注册模式直接复用。

## 8. 决策记录(为什么不做)

1. **不做多轮自主检索循环**:可救题 ~4/59 且与桶 B 高度重叠;业界成本证据(3–10×);flash 级模型自主判停不可靠(Search-R1 用 RL 修的正是这个)。其合理内核("需要时多做一步")被"预算 2 次跟进 + 查表"吸收。
2. **不做 query decomposition**:失败题中多部分题 ≤2;现有"一次 query 覆盖多部分"纪律 + evidence instruction 已覆盖;等真实失败积累再议。
3. **不做纯 agentic search(弃向量)**:中文语义鸿沟 + 78% 既有资产 + 护城河 3。
4. **readNote 不走渲染进程实况**:eval 可跑性 > 实时性;陈旧性统一归里程碑 2。
5. **指代/歧义桶不在本计划内**:一半是 eval artifact(孤立提问),真实对话另测;剩余属"澄清反问"交互设计,与检索工具箱正交。
