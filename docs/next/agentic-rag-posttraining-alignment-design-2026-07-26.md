# Agentic RAG 后训练分布对齐设计（反向设计）

> 日期：2026-07-26
> 适用范围：Agentic 路径（`ipcHandlers.ts` 的 `useAgentic` 分支）的工具面、工具提示词、结果协议、预算与 guard
> 不适用范围：强制 RAG pipeline（`groundedRetrieval` / adaptive）、纯直答路径
> 与 `search-knowledge-agentic-v2-design-2026-07-26.md` 的关系：不推翻其职责边界（`searchKnowledge` 是确定性检索执行器、Ledger 是事实账本、guard 不可绕过），只重排"这些职责用什么形状暴露给模型"。

## 0. 方法论与证据边界

本设计不依赖对模型训练数据的内部知识。它使用一组**可公开验证的后训练锚点**：厂商已发布、并且模型被明确优化过的工具形态与协议。

| 锚点 | 形状 | 对本项目的含义 |
| --- | --- | --- |
| `web_search` | `{query: string}`，结果=带 url/title 的排序片段块 | 检索工具的最强先验是**单个字符串 query**，不是查询数组 |
| 并行 tool_use | 同一 assistant turn 内发多个 tool_use block | "多子问题"应表达为**多次并行调用**，不是一次调用里的 `queries[]` |
| `web_fetch` | `{url}`，且 url 必须先出现在对话里才允许抓取 | 读工具的授权模型=**读的 id 必须来自上一次检索结果**，无需额外 handoff 状态机 |
| `Read` | `path` + `offset`/`limit` + 截断提示 | 上下文续读的先验是分页读，参数名越接近越好 |
| `Grep` | `pattern` + 过滤 + `head_limit`，零命中即"不存在" | 字面检索工具应是 grep 形状，且**零命中本身是证据** |
| `Glob` / `LS` | 只列元数据、不读正文 | `listDocuments` 形状本身是对的 |
| `str_replace` 系编辑工具 | `path` + `old_str` + `new_str`，`old_str` 必须逐字唯一匹配 | `proposeEditNote` 的参数名应对齐到 `old_str`/`new_str` |
| `<system-reminder>` | 系统侧注入的**单行命令式**提醒 | 结果里的 `instruction` 应是一行命令式，而不是段落式策略 |
| interleaved thinking | 工具结果之后继续思考，再决定下一动作 | "评估证据是否充分"属于思考，不该是一次工具往返 |

一句话结论：**后训练把模型优化成了"文件系统式语料探索者"——search / grep / read / list 四个正交动作 + 并行调用 + 思考里做判断。当前实现把它当成"受控流水线执行体"——一次调用、禁止重试、20 维预算、外置评估器、结果里塞策略。偏移主要在这里。**

## 1. 目标形状（一页速览）

```text
系统提示词：身份 + 何时检索 + 循环与停止条件 + 引用与完整性 + 写入是提案   （≈35 行，非编号策略手册）
              │
              ▼
模型面工具（≤5 个正交动作，snake_case，英文描述）
  search_notes   {query}                语义/hybrid，先验最强，鼓励并行多条不同措辞
  grep_notes     {pattern,...}          字面全扫，零命中=不存在（合并 searchExact + keywordSearchNotes）
  read_note      {note_id, from_chunk}  续读，id 必须来自检索结果（替代 getContext + contextHandoff）
  list_notes     {title_contains,...}   只列元数据，total 精确（替代 listDocuments）
  list_blocks    {types, checked}       结构化枚举，仅 enumerate 任务档位挂载（原 queryNodes）
  propose_*      {..., old_str/new_str} 提案式写入，参数名对齐 str_replace
              │
              ▼
结果渲染（toModelOutput → text）
  <results> + <result id=…> 正文；≤6 个属性；预算只在临界时一行提示；错误用 error-text 单行命令式
              │
              ▼
Evidence Ledger（不变，全量 JSON 仍走 UI/trace）
              │
              ▼
guard：违规不再静默替换 → 作为一次反馈让模型自改（1 次），仍失败才安全兜底
```

## 2. 当前链路与后训练分布的偏移（含证据）

按收益从高到低排列。

### P0-1 系统提示词是策略手册，不是 agent 指令
`electron/aiGeneration/agenticPrompt.ts:80`（`SEARCH_KNOWLEDGE_V2_SYSTEM_PROMPT`）+ `:107` `buildContextPrompt` + 各 feature flag 追加块，最终拼出 **14 条编号规则**，且规则号跨函数硬编码（`10.` `11.` `12.` `13.` `14.` 分散在四处）。密集的"必须/不要/绝对不要"是策略手册体，模型的后训练分布里对应的是简短角色+停止条件；越长的否定式清单越容易出现"遵守前 5 条、忽略后 9 条"。

### P0-2 提示词明令禁止后训练最核心的循环
`agenticPrompt.ts:35`–`:37`：

> 多部分…必须组织成一次 `searchNotes` query 覆盖，不要拆成多次工具调用。
> 只有当用户后续实际提出…新的子问题时，才允许再调用一次。
> 不要为了修复同一个检索结果反复调用。

后训练奖励的正是"广查 → 看结果 → 换词窄查 → 读上下文 → 回答"。这三行把它压成单次直线检索。V2 提示词 `:87` 稍有松动（"只有形成新的、不同的聚焦 query 时才能再次调用"），但仍是禁止性框架。**应改为正向表述 + 明确停止条件**：换措辞重查是鼓励的，重复同一 query 无意义。

### P0-3 `queries[]` 数组对抗并行 tool_use 先验
`tools/searchKnowledge.ts:510`–`:524`：输入是 `queries: [{queryId, subgoalId, text}]`，最多 4 条。这把"并行检索"从**协议层**（多个 tool_use block）搬到了**参数层**。代价：嵌套对象 + 两个模型必须自己发明的 ID 字段，全部偏离 `{query: string}` 先验；而 `queryId`/`subgoalId` 的唯一用途是把 evidence 关联回查询——这件事 `toolCallId` 本来就免费做到了。

同一 schema 还保留 `query` / `k` 两个标注"已弃用"的兼容字段（`:521`–`:523`）。**schema 里的 deprecated 字段等于陷阱**：`query: string` 是更强先验，模型会挑它，然后走 V1 兼容分支。

### P0-4 结果 envelope 稀释注意力
`searchKnowledge.ts:465`–`:478` 每次返回 `schemaVersion` / `execution` / `queryExecution` / `evidence` / `retrievalMeta` / `contextTargets` / `budget`。其中 `budget` 是 **20 个数值字段**（`emptyBudget()` `:416`–`:446`：`maxToolCalls`/`retrievalAttemptsRemaining`/`judgeCallsRemaining`/`contextReadsRemaining`/`enumerationPagesRemaining`/`readTokensRemaining`/`failedAttemptsRemaining`/`consecutiveNoProgress`/…）。

模型后训练里没有"多维资源规划"这一课。20 维预算的实际效果是：占据 context、诱发过度谨慎（提前收手）或直接被忽略。而 `retrievalMeta.documents`、`queryExecution.queries[].durationMs`、`schemaVersion`、`corpusRevision`/`sourceRevision`/`indexRevision` 三件套对**模型的下一步决策**没有任何作用——它们是 trace 字段，属于 Ledger 和 UI。

### P0-5 工具面重叠，7 个工具里 3 个语义相撞
`ipcHandlers.ts:372`–`:384` 同时挂载 `searchKnowledge` / `getContext` / `keywordSearchNotes` / `assessEvidence` / `searchExact` / `listDocuments` + 3 个 propose。`keywordSearchNotes`（BM25 字面）与 `searchExact`（冻结索引全扫字面）功能重叠，提示词只好花两段解释怎么选（`agenticPrompt.ts:164` "仅在…没有 `searchExact` 时使用"、`:191` "`searchExact`：查找明确的字面词…"）。**需要提示词教模型区分的两个工具，应该合并成一个。**

### P0-6 `assessEvidence` 把思考外化成工具往返
`tools/assessEvidence.ts:4` 描述已经诚实地写了"read-only…never searches…Use it only when the current evidenceState is unclear"。这正说明它不该存在于工具面：后训练把"我的证据够不够"放在 thinking 里解决，一次往返换一个 evaluator opinion 是纯成本，还占掉 `maxToolCalls` 与 step。

### P1-1 `contextHandoff` / `contextTargets` 双协议 vs `web_fetch` 先验
`tools/searchNotes.ts:133` 的 `contextHandoff`（`required`/`recommended`/`not_needed`）+ `searchKnowledge.ts:359` 的 `contextTargets` 投影，配合 `agenticPrompt.ts:110`–`:128` 两套分支说明。而 `web_fetch` 先验只有一条极简规则：**url 出现过才能抓**。本项目 `getContext.ts:150` 的 `session.isAuthorized(noteId)` 已经实现了同样的授权模型——那么 `contextTargets` 就是多余的一层投影：evidence 里已经有 `noteId` + `chunkId`，读工具直接吃它们即可。

### P1-2 中英文混杂的工具描述
中文：`searchKnowledge.ts:124`、`getContext.ts:22`、`searchExact.ts:8`、`listDocuments.ts:7`。英文：`searchNotes.ts:121`、`keywordSearchNotes.ts:5`、`assessEvidence.ts:4`、`propose*.ts`。`queryNodes.ts:20` 英文描述 + 中文提示词规则。工具描述/参数描述的后训练分布以英文为主，同一工具面内混语言额外增加选择噪声。**统一英文 schema/描述，用户可见输出语言由系统提示词一行控制。**

### P1-3 步数与预算三套上限互相打架
- `generationClient.ts:192`：无 `stopWhen` 时默认 `stepCountIs(4)`。
- `ipcHandlers.ts:119` `resolveAgenticStepCount` 默认上限 6，profile 给 5–9（`taskBudgetProfile.ts:24`–`:97`）。
- Ledger 另有 `maxToolCalls` 3–7 与 `maxFollowUps` 2–6。

`lookup` 档位 `maxToolCalls: 3` + 5 step，意味着"检索 → 读上下文 → 回答"几乎没有余量，任何一次换词重查都会撞线。更关键的是**步数耗尽时没有"最后一轮只许回答、不许调工具"的保护**：模型可能在最后一步发出工具调用然后被截断，用户看到空答案。

### P1-4 guard 静默整段替换，模型学不到东西
`finalAnswerGuard.ts:92`–`:152` 在 `invalid_citation` / `missing_citation` / `unproven_completeness` / `unacknowledged_stale_index` 时 `safe_replace` 整个回答（`generationClient.ts:298`）。后训练对"失败反馈后自我修正"（编译错误、测试失败、lint 报错）响应极好，而对"输出被无声换掉"完全无法响应。尤其 `missing_citation` 会把一个内容正确、只是漏了 `[N]` 的回答整段丢弃。

### P1-5 `providerOptions` 到不了模型，thinking 无法开启
`modelOptions.ts:41`–`:49` 的 `mapModelOptions` 只映射 6 个采样参数，其余全部丢弃；`streamChatCompletion` 也未透传 `providerOptions`。因此当前架构**无法为 Anthropic profile 开启 extended thinking / interleaved thinking**——而这是 agentic RAG 上收益最直接的一个开关（工具结果之后继续思考再决策）。

### P2-1 命名风格
驼峰 `searchKnowledge` / `getContext` vs 后训练里大量出现的 snake_case（`web_search`、`str_replace_based_edit_tool`）与首字母大写（`Read`/`Grep`/`Glob`）。这一项收益最低、改动成本却贯穿前后端事件（`aiGeneration:tool-call` 的 `toolName` 会进 UI），**建议只在做 V1 清理的同一次窗口里顺带统一，不单独为它开工**。

## 3. 目标工具面（可直接粘贴）

原则：4 个正交检索动作 + 3 个提案写入；描述英文、≤80 词、只写"何时用/何时不用/返回什么/一个陷阱"；参数扁平、无 deprecated 字段；能力边界写进描述而不是系统提示词。

### 3.1 `search_notes`（语义，取代 `searchKnowledge` 的模型面）

```ts
const inputSchema = z.object({
  query: z.string().min(1)
    .describe('One focused search query in the user\'s language.'),
  max_results: z.number().int().min(1).max(10).optional()
    .describe('Max excerpts to return. Default 5.'),
  note_id: z.string().min(1).optional()
    .describe('Restrict to one note. Only ids returned by an earlier search, or the current note.'),
})

export const TOOL_DESCRIPTION = [
  "Search the user's personal notes by meaning (hybrid vector + keyword retrieval with reranking).",
  'Use it for concepts, decisions, opinions, comparisons, or anything written in prose.',
  'Returns ranked excerpts, each with a citation id, note id and heading path.',
  'To cover several sub-questions, issue several search_notes calls in the same turn.',
  'If a query returns nothing useful, retry with different wording or switch to grep_notes — repeating the same query returns the same results.',
  'Ranked top-k results never prove that something is absent, complete, or countable.',
].join(' ')
```

改动要点：
- `queries[]` / `queryId` / `subgoalId` / `kPerQuery` / `k` / 旧 `query` 全部移出 schema。子目标关联改用**每次调用一个 query**，由 `toolCallId` 天然携带。
- 服务端保留对 `queries[]` 的宽容解析（旧会话回放不炸），但不再出现在 schema 里。
- "并行发多条" 与 "换词重查" 写进描述——这是后训练已有行为，描述只需**不阻止**它。
- 最后一行把"top-k 不能证明完整性"从系统提示词第 7 条搬到工具自己身上（能力边界跟着能力走）。

### 3.2 `grep_notes`（字面，合并 `searchExact` + `keywordSearchNotes`）

```ts
const inputSchema = z.object({
  pattern: z.string().min(1).max(200)
    .describe('Exact literal string to find. Not a regex.'),
  case_sensitive: z.boolean().optional().describe('Default false.'),
  path_prefix: z.string().min(1).optional()
    .describe('Restrict to a note path prefix, e.g. 01_项目/旅行Agent/.'),
  limit: z.number().int().min(1).max(50).optional().describe('Max hits per page. Default 20.'),
  cursor: z.string().min(1).optional().describe('Pass a previous next_cursor back unchanged to continue.'),
})

export const TOOL_DESCRIPTION = [
  "Find an exact literal string across every indexed note in scope.",
  'Use it for identifiers, filenames, config keys, numbers, error strings, or a short verbatim phrase.',
  'Because it scans the whole in-scope index, zero hits is real evidence that the string does not appear in the indexed notes — unlike search_notes.',
  'Returns total, hits and next_cursor; total is exact, but only a finished pagination proves a complete list.',
  'It does not match regexes, synonyms or paraphrases — use search_notes for concepts.',
].join(' ')
```

改动要点：删掉 `keywordSearchNotes` 这个模型面工具（BM25 通道可以留在 `grep_notes` 内部作为实现细节，或直接退役）。`agenticPrompt.ts:131`/`:164`/`:191` 三段"怎么选字面工具"的提示词全部删除。"零命中即不存在"是 grep 先验里最有价值的一条，必须显式写出来，否则模型会把它当成 top-k 一样保守处理。

### 3.3 `read_note`（续读，取代 `getContext` + `contextHandoff`）

```ts
const inputSchema = z.object({
  note_id: z.string().min(1)
    .describe('Copy verbatim from a previous search result, or the note currently open.'),
  from_chunk: z.string().min(1).optional()
    .describe('A chunk id from a search result. Centres the window on that excerpt.'),
  section_id: z.string().min(1).optional().describe('Read one section instead.'),
  before: z.number().int().min(0).max(10).optional().describe('Chunks before from_chunk. Default 1.'),
  after: z.number().int().min(0).max(20).optional().describe('Chunks after from_chunk. Default 6.'),
  max_chars: z.number().int().min(1000).max(12000).optional().describe('Page size. Default 6000.'),
  cursor: z.string().min(1).optional().describe('Pass a previous next_cursor back unchanged to continue.'),
})

export const TOOL_DESCRIPTION = [
  'Read the full text around a note excerpt you already found.',
  'note_id must come from an earlier search result in this conversation, or be the note currently open; this tool cannot discover notes.',
  'Pass from_chunk to read around a specific excerpt, section_id to read one section, or neither to get the table of contents plus the beginning.',
  'Use it when the answer needs the sentences around a hit, a full section, or an adjacent step — not when the excerpts already answer the question.',
  'Returns evidence with citation ids and next_cursor when more text remains.',
].join(' ')
```

改动要点：
- `anchorChunkId` → `from_chunk`，`beforeChunks`/`afterChunks` → `before`/`after`（贴近 Read 的 `offset`/`limit` 语感）。
- **删除 `contextHandoff` 与 `contextTargets`**。授权靠 `session.isAuthorized`（已实现），"什么时候该续读"靠上面第 4 句 + interleaved thinking。`agenticPrompt.ts:107`–`:129` 整个 `buildContextPrompt` 随之删除。
- `invalid_cursor` / `forbidden_note_id` / `not_found` 改走 `error-text` 单行（见 §4）。

### 3.4 `list_notes`（目录，取代 `listDocuments`）

```ts
export const TOOL_DESCRIPTION = [
  'List note metadata — title, path, id — without reading any body text.',
  'Use it for "how many notes" / "which notes" questions, optionally filtered by title or parent folder.',
  'total is the exact count for that filter and can be answered directly.',
  'To list every title, keep passing next_cursor until truncated is false; a truncated page cannot support the word "all".',
].join(' ')
```

参数：`title_contains?` / `parent_id?` / `limit?` / `cursor?`（现有形状即可，只改名与描述语言）。这个工具的形状本来就贴 `Glob`/`LS`，是当前实现里对齐度最好的一个。

### 3.5 `list_blocks`（结构化枚举，原 `queryNodes`，按档位挂载）

保留现有 `types` / `checked` / 分页设计（`queryNodes.ts` 已经写好且未上线，`ipcHandlers.ts:379` 有注释说明），描述改为：

```ts
export const TOOL_DESCRIPTION = [
  'Enumerate structured blocks from the note index: tasks, tables, code blocks, headings, images.',
  'Use it for "all tasks" / "unchecked todos" / "every table" questions, where ranked search cannot prove completeness.',
  'Pass types: ["taskItem"] with checked: false for open tasks.',
  'Returns exact total plus truncated; only a finished pagination supports "all" or "none".',
].join(' ')
```

**只在 `enumerate` / `verify` 档位挂载**（见 §6 `activeTools`），避免把 5 个检索工具全时段暴露。

### 3.6 `propose_*`（写入，参数对齐 `str_replace`）

```ts
// propose_edit_note
const inputSchema = z.object({
  note_id: z.string().min(1).describe('Real note id from earlier evidence.'),
  old_str: z.string().min(1)
    .describe('The exact text to replace, copied verbatim as one contiguous span from evidence content. No paraphrase, no ellipsis, no leading "#" heading line. Must be long enough to be unique in the note.'),
  new_str: z.string().min(1).describe('Full replacement text in Markdown, in the user\'s language.'),
  reason: z.string().optional().describe('One sentence: why this edit.'),
})

export const TOOL_DESCRIPTION = [
  'Propose replacing an existing span of text in a note.',
  'This does not modify the note: it returns a proposal with a before/after diff that the user must approve in the UI.',
  'After calling it, tell the user a proposal is ready for review — never say the note was changed.',
  'old_str must match the note text exactly or the edit cannot be applied; locate it with a search tool first.',
  'To add new text without changing existing text, use propose_append_to_note.',
].join(' ')
```

`originalText`/`newText`/`targetNoteId` → `old_str`/`new_str`/`note_id`，是本文件里性价比最高的单点改动：`str_replace` 系工具是模型见过最多的编辑形状，"逐字唯一匹配"这条约束会跟着参数名一起被正确对待。`propose_create_note` / `propose_append_to_note` 同步改 `note_id`，描述保持"第一句就说这是提案"。

### 3.7 从模型面移除

| 移除 | 去向 |
| --- | --- |
| `assessEvidence` | 退役。判断交给 interleaved thinking；`assessmentEngine` 继续在服务端为 Ledger/guard 计算 `evidenceState` |
| `keywordSearchNotes` | 合并进 `grep_notes` |
| `searchNotes`（V1 工具） | 仅保留给强制 RAG 路径；Agentic 路径不再挂载，`knowledgeToolName` 分支与 `AGENTIC_SYSTEM_PROMPT` 一并删除 |

模型面从 7+3 降到 4(+1)+3。

## 4. 结果协议：给模型看的和给系统看的分开

AI SDK v6 的 `tool()` 支持 `toModelOutput`（已在 `node_modules/@ai-sdk/provider-utils/dist/index.d.ts:1199` 确认，返回 `{type:'text'|'json'|'error-text'|'content', …}`）。这是**不动 Ledger、不动 UI、只改模型视图**的切入点：`execute` 继续返回现有完整 envelope（`onToolResult` → `aiGeneration:tool-result` → UI/trace 全部不变），`toModelOutput` 只渲染模型需要的部分。

```ts
tool({
  description: TOOL_DESCRIPTION,
  inputSchema,
  execute,                       // 现有 envelope，一字不改
  toModelOutput({ output }) {
    if (output.execution?.status === 'error') {
      return { type: 'error-text', value: renderToolError(output) }
    }
    return { type: 'text', value: renderResults(output) }
  },
})
```

模型视图目标形状：

```text
<results tool="search_notes" query="LanceDB 表名" returned="3">
<result id="7" note_id="n_8f2a" note="RAG 索引设计" heading="索引 / LanceDB">
LanceDB 表名固定为 `note_chunks`，schema 见 …
</result>
<result id="8" note_id="n_8f2a" note="RAG 索引设计" heading="索引 / 迁移">
…
</result>
<result id="9" note_id="n_31c" note="Embedding 选型" heading="模型" stale="true">
…
</result>
</results>
```

规则：
1. **每个 result ≤6 个属性**：`id`（= 现有 `citationId`，引用协议不变）、`note_id`、`note`、`heading`、可选 `stale`、可选 `chunk_id`（`read_note` 需要时）。`contentHash` / `corpusRevision` / `sourceRevision` / `indexRevision` / `blockType` / `preview` / `retrievalMatches` / `rank` / `score` 全部不进模型视图——它们是 Ledger 与 guard 的输入。
2. **freshness 只在异常时出现**：`fresh` 不写属性，`stale`/`syncing`/`unknown` 才写。默认沉默、异常出声，是 `<system-reminder>` 的用法。
3. **预算只在临界时出现一行**：不再输出 20 字段对象。剩余检索 ≥2 时完全不提；剩 1 次时追加 `Note: 1 search left in this request.`；耗尽时走 `error-text`：
   `Search budget exhausted for this request. Answer from the evidence you already have and state what you could not verify.`
   （一行、命令式、含下一步动作——这是错误消息的后训练形状。当前 `searchKnowledge.ts:565` 的中文长句 + `BUDGET_*` code + 完整 budget 对象是反例。）
4. **`instruction` 字段退役**。`getContext.ts:284`、`keywordSearchNotes.ts:15` 那类段落式策略（"只基于…回答；精确术语…必须逐字保留；引用必须使用…"）属于系统提示词，每次结果重复一遍既费 token 又教不动模型。保留的只有错误路径上的单行动作提示（`getContext.ts:111`、`:156` 压缩成一行即可）。
5. **枚举工具的 `total` / `truncated` / `next_cursor` 必须留在模型视图里**——它们是完整性主张的唯一依据。

预期收益：`search_notes` 单次结果的非正文 token 下降一个量级，`evidence[].content` 的相对权重上升；`retrievalMeta`/`budget` 引起的提前收手减少。

> 备注：Anthropic 原生 `search_result` content block（带 provider 侧原生 citation）是比自渲染 XML 更贴分布的方案，但 AI SDK v6 的 `ToolResultOutput.content` 只接受 `text` / `file-data`（同文件 `:797`–`:830`），走不通。若将来要吃原生引用，需要 anthropic profile 绕过 AI SDK 直连——**本设计不含这一项**，`[N]` + `citationId` 协议保持不变。

## 5. 系统提示词重写（可直接粘贴）

替换 `SEARCH_KNOWLEDGE_V2_SYSTEM_PROMPT` + `buildContextPrompt` + 各 flag 追加块。从 14 条编号规则（≈2400 字）降到 5 段（≈900 字），删掉的内容不是丢弃，而是搬到工具描述（能力边界）和结果字段（当次状态）里。

```ts
export const AGENTIC_SYSTEM_PROMPT = [
  '你是用户个人知识库的检索助手。用户笔记以工程内容为主（RAG / embedding / 检索 / rerank / chunking / 评估 / 索引 / 编辑器架构）。始终用用户的语言回答。',
  '',
  '## 何时检索',
  '问题涉及用户笔记、当前项目、既有决策、观点、事实、对比或原因时，先检索再回答；提到项目里出现过的术语时默认属于此类。',
  '闲聊、通用世界知识、与用户项目无关的通用编程问题，直接回答。',
  '不确定时倾向检索：一次检索一两秒，漏检索导致的编造代价更大。',
  '在笔记聊天里，"这个项目 / 这个工具 / 这个系统"默认指当前笔记主题。',
  '',
  '## 检索循环',
  '先用 search_notes 覆盖问题主干；多个子问题就在同一轮里并行发多条查询，每条聚焦一个子问题。',
  '看完结果再决定下一步：需要命中片段的前后文或完整章节就 read_note；需要精确字面词、文件名、配置 key 或数字就 grep_notes；需要"有哪些/多少篇"就 list_notes。没有固定顺序。',
  '结果跑偏时换措辞重查，不要重复同一条查询。',
  '证据已经能支持回答就立即停止检索，额度剩余不是继续调用的理由。',
  '工具返回预算耗尽或读取失败时，停止调用工具，用已有证据回答并说明哪部分没能核实。',
  '',
  '## 只用证据回答',
  '关于用户笔记的事实只能来自工具返回的证据，不能用通用知识补全；没有证据就明确说没有在笔记里找到，并可提议新建一条笔记。',
  '每条知识性关键事实后用 [N] 引用，N 是结果里的 id；引用必须直接支撑同一句话，不能用笔记标题、chunk id 或列表序号代替。',
  '证据里的技术术语、字段名、文件名、函数名、配置 key、参数、等式、默认值、数字，以及"必须/只能/拒绝"这类强约束短语，必须逐字保留，不要改写成同义泛称。',
  '多部分问题逐项回答；某一部分证据不足就点明该部分缺失，不能用其他部分的证据代替，也不能合并概括掉。',
  '',
  '## 完整性与新鲜度',
  '"全部 / 没有任何 / 一共 N 个"这类主张，只有在 grep_notes、list_notes 或 list_blocks 完成分页（truncated 为 false）后才能给出；只有语义检索结果时，说明无法证明完整性。',
  '结果标记 stale / syncing / unknown 时，说明索引可能落后于笔记，并且不要据此给出确定的完整性、否定或精确计数结论。',
  '',
  '## 写入笔记',
  '创建用 propose_create_note，追加用 propose_append_to_note，改写已有原文用 propose_edit_note。',
  '这些工具只生成待用户在界面确认的提案：调用后告诉用户提案已准备好，绝不能说笔记已经创建或修改。',
  '追加或修改前先检索定位真实 note_id；old_str 必须从证据里逐字复制，找不到要改的原文就询问用户。',
].join('\n')
```

搬迁对照表（保证没有丢规则）：

| 原规则 | 新位置 |
| --- | --- |
| 旧 2「searchKnowledge 是确定性执行器，不会替你改写 query」 | 删除。工具描述已说明行为，"它不会做什么"是实现细节 |
| 旧 3「最多 4 条 query + queryId + subgoalId」 | 删除。改为并行调用，见「检索循环」第 1 句 |
| 旧 5「对照 retrievalMatches 判断 supported/partial/unsupported」 | 删除。这是 evaluator 词汇，判断交给 thinking |
| 旧 6「execution.status 不等于回答充分性」 | 删除。`status` 不再进模型视图 |
| 旧 7「semantic top-k 不能证明全部/不存在」 | `search_notes` 描述最后一句 + 「完整性与新鲜度」 |
| 旧 9「budget / profile / exhaustionReason」 | 「检索循环」最后一句 + 结果里的单行预算提示 |
| 旧 10（`getContext` 五条子规则 + contextTargets 语义） | `read_note` 描述 + 「检索循环」第 2 句 |
| 旧 11/12（`keywordSearchNotes` / `assessEvidence`） | 删除（工具退役） |
| 旧 13（`searchExact` / `listDocuments` 各自能力） | 各自工具描述 |
| 旧 14（`queryNodes` 四条） | `list_blocks` 描述 |
| freshness 三态语义 | 「完整性与新鲜度」+ 结果里的 `stale` 属性 |

配套删除：`AgenticPromptOptions` 的 6 个 flag 与 `buildAgenticSystemPrompt` 的字符串拼装（`agenticPrompt.ts:1`–`:9`、`:139`–`:211`）。工具是否挂载由 `activeTools` 控制，模型从工具面本身就知道有什么可用——**不需要提示词与工具面两处同步声明**（当前 `ipcHandlers.ts:420`–`:430` 重新读一遍 env flag 来拼提示词，是这个双源问题的直接体现，且 `keywordSearchAvailable` 在两处独立计算，已经有漂移风险）。

## 6. 循环控制：预算改成"步数 + 软上限 + 保底回答轮"

1. **默认步数不再是 4。** `generationClient.ts:192` 的 `stepCountIs(4)` 只在 `stopWhen` 未传时兜底，但它比所有 profile 都紧。改为 8，并让 Agentic 路径始终显式传 `stopWhen`。
2. **限步数，不限并行调用数。** 一轮里并行 3 条 `search_notes` 应算 1 step。当前 `maxRetrievalAttempts` 按 query 条数扣（`searchKnowledge.ts:557`），`lookup` 档位只有 2，等于禁止并行——把并行成本记在"检索次数"上会直接抵消 §3.1 的收益。建议：`maxRetrievalAttempts` 按 **step** 计，token/时延由 `maxReadTokens` 与 `deadlineMs` 兜。
3. **保底回答轮。** 用 `prepareStep` 在最后一步把 `activeTools` 置空并注入一行提醒：
   ```ts
   prepareStep({ stepNumber, steps }) {
     if (stepNumber >= maxSteps - 1) {
       return {
         activeTools: [],
         messages: [...steps.at(-1)!.response.messages, {
           role: 'system',
           content: 'No tool calls left. Answer now from the evidence gathered, and say what you could not verify.',
         }],
       }
     }
   }
   ```
   这消除"最后一步发出工具调用后被截断 → 空答案"。
4. **按档位裁剪工具面。** `prepareStep` 里用 `activeTools`：`lookup` 只给 `search_notes` / `read_note`；`enumerate` / `verify` 追加 `grep_notes` / `list_notes` / `list_blocks`；`multi_part` 给全套。`taskBudgetProfile.ts` 的正则分类器已经产出了档位，复用它即可——比"全时段挂 7 个工具 + 提示词教怎么选"更贴分布。
5. **`maxJudgeCalls` 退役**（`assessEvidence` 已移除），Ledger 里的字段可留待 pipeline 路径。

## 7. guard 从"静默替换"改成"一次反馈重试"

`finalAnswerGuard.ts` 的判定逻辑全部保留（它是纯函数、有测试、是安全底线）。改的是**消费方式**（`generationClient.ts:283`–`:304`）：

```text
第一次违规  → 不发给用户，把违规原因作为一条 system 反馈回灌，让模型重写一次（仅 1 次）
             例：'Your answer cited [4], which is not in the evidence. Rewrite using only ids from the tool results.'
             例：'You claimed a complete list, but pagination did not finish (truncated=true). Rewrite without completeness claims.'
再次违规    → 才走现有 safeAnswer 兜底
abstain_no_evidence → 保持现状直接兜底（此时没有可重写的素材）
```

理由：编译错误/测试失败式的反馈是后训练重点覆盖的修正路径，`invalid_citation` 与 `missing_citation` 属于典型可自修错误。特别是 `missing_citation`（`:131`–`:143`）当前会把内容正确、只是漏标 `[N]` 的回答整段替换成"当前回答的引用无法验证"——这是可修复错误里代价最高的处理方式。

代价：一次额外生成（仅在违规时）。用 guard 触发率做闸门：若某类违规重试后修复率 <50%，就退回直接兜底。

## 8. thinking 通道（Anthropic profile）

前置修复：`modelOptions.ts` 的 `mapModelOptions` 需要允许 `providerOptions` 透传，`generationClient.ts` 需要把它传给 `streamText`（当前两处都会把它吃掉）。之后为 anthropic profile 开启 extended thinking，并让思考在工具结果之后继续（interleaved）。注意开启 thinking 时 `temperature` 必须为 1，与现有 `modelOptions.temperature` 有冲突，需要在映射层处理。

这一项是 §3.7（移除 `assessEvidence`）的前提：把"证据够不够"从工具往返移进思考通道，才不会损失判断质量。OpenAI-compatible profile 无对应能力，保持现状即可——`assessEvidence` 的移除对它是净损失还是净收益，需要用 eval 单独验证。

## 9. 落地顺序与验收

按"改动小、收益大、可独立回滚"排序：

| 阶段 | 内容 | 触及文件 | 可回滚 |
| --- | --- | --- | --- |
| A | `toModelOutput` 渲染层（§4），envelope 与 Ledger 不动 | 各 tool 文件 + 一个新 `renderToolResult.ts` | env flag |
| B | 系统提示词重写（§5），工具面暂不变 | `agenticPrompt.ts` | 常量切换 |
| C | schema 清理：去 deprecated 字段、`queries[]` → `query`、参数改名（§3.1–§3.6） | `searchKnowledge.ts` / `getContext.ts` / `propose*.ts` | 服务端宽容解析旧参数 |
| D | 工具面收敛：退役 `assessEvidence` / `keywordSearchNotes`，删 `contextHandoff` / `contextTargets` | `ipcHandlers.ts` + 对应文件 | env flag |
| E | 循环控制：`stopWhen` / `prepareStep` / `activeTools` / 预算按 step 计（§6） | `generationClient.ts` / `ipcHandlers.ts` / `evidenceLedger.ts` | 参数 |
| F | guard 反馈重试（§7） | `generationClient.ts` | flag |
| G | thinking 通道（§8） | `modelOptions.ts` / `generationClient.ts` | flag |

A 与 B 相互独立，都可单独验证，建议先做这两项再决定后续。

验收指标（复用 `docs/rag/eval/` 现有集与 `AUTHORING.md` 流程，与 `obbase-recall-report.md`、`obbase-agentic-repair-holdout-retrieval-baseline.md` 对齐基线）：

1. **工具调用形态**：并行调用占比（应显著上升）、平均 step 数（应下降）、换词重查占比（应上升，当前被提示词压制为 0）。
2. **检索质量**：holdout recall / 证据命中率不下降；`no_evidence` 误报率下降。
3. **回答质量**：无证据编造率、`mustPreserveTerms` 锚点保留率、多部分问题分项覆盖率。
4. **guard 触发率**：`invalid_citation` / `missing_citation` 应下降；`unproven_completeness` 在 D 阶段后应下降。
5. **成本**：单次请求非正文 token（A 阶段应降一个量级）、端到端时延。

任何阶段若指标 2 或 3 下降，单独回滚该阶段——各阶段都设计成可独立开关。

## 10. 明确不做

- 不改 `[N]` + `citationId` 引用协议（换成原生 citation 需绕过 AI SDK，见 §4 备注）。
- 不改 Evidence Ledger 的内部结构与 `attempts`/`revisions`/`freshness` 记账（它是 guard 与审计的事实来源，模型视图变化不应传导到这里）。
- 不改强制 RAG 路径与 `groundedRetrieval`：query rewrite / expansion / bounded repair / readiness 在无 Agent loop 的场景里仍然必要。
- 不为对齐命名风格单独开工（§2 P2-1）。
- 不放宽 guard 的判定条件：只改反馈方式，不改判定标准。
