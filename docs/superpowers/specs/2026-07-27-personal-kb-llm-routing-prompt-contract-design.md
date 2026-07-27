# 个人知识库 LLM 路由提示词契约设计

> Status: Proposed  
> Date: 2026-07-27  
> Scope: 将 UnpressNote 当前散落在 Agentic V3 系统提示词中的来源选择与首工具选择规则，抽成一份版本化、可组合、可观测、可评测的路由契约；继续使用原生 function calling 表达实际路由结果，不增加独立 Router LLM 请求。  
> Related: [Metadata-Aware Personal Knowledge Router](./2026-06-07-metadata-aware-personal-knowledge-router-design.md)、[Agentic RAG Post-Training Native Design](../../next/agentic-rag-post-training-native-design-2026-07-26.md)、[Agentic RAG Post-Training Alignment Design](../../next/agentic-rag-posttraining-alignment-design-2026-07-26.md)。  
> PR boundary: 本设计对应一个独立 PR，只修改提示词装配、路由评测与必要的 trace 归一化；不修改检索算法、工具执行器、UI 模式开关或手动命令。

## 0. 决策摘要

本轮采用以下方案：

1. **做独立的路由提示词模块，但不做独立的路由模型调用。** “独立”指代码职责、版本、评测和 PR 边界独立，不是每次请求先额外调用一次模型。
2. **继续把原生 function calling 当作结构化路由结果。** `searchKnowledge`、`searchExact`、`listDocuments`、提案工具或无工具回答，已经分别表达了不同路由，不再要求模型先输出一份重复的 JSON 计划。
3. **路由契约只回答两个问题：是否需要私有知识，以及第一个信息获取动作是什么。** 证据是否充分、怎样引用、预算何时停止，继续由既有 evidence policy、工具 observation、Evidence Ledger 和 final guard 负责。
4. **采用“规则定义边界 + 4～5 个对比示例”的提示词。** 示例只覆盖容易混淆的边界，不把题集答案、产品名或特定失败题写进生产提示词。
5. **路由策略按当前真实工具面动态生成。** 提示词不得提到本次请求未注册的工具；`searchExact` 或 `listDocuments` 不可用时，提示词必须给出保守降级语义。
6. **先建立新未见路由集，再完成 prompt。** 当前旧 holdout 已被人工查看，不能继续承担严格未见验收；新题必须先冻结，之后才允许调 prompt。
7. **通过 A/B 门禁后再默认启用。** 现有 100 题基线已经达到 98% 路由准确率，本 PR 的责任首先是不回退，其次才是修复剩余的漏检索与错误首工具选择。

一句话目标：

> 把当前“模型大致知道什么时候搜索”升级成“模型看到一份明确、紧凑、跨 Provider、能用真实轨迹验收的个人知识路由契约”。

## 1. 背景与当前基线

### 1.1 当前请求路径

当前前台聊天固定使用 `agentic` 模式。Electron main 为请求装配知识工具、Evidence Ledger、任务预算和 V3 系统提示词，然后把 `toolChoice` 保持为 `auto`，由模型决定是否以及如何调用工具。

```text
用户消息
  -> renderer 构造 tools + knowledgeCatalog + noteIdHint
  -> Electron main 注册本次可用工具
  -> 注入 Agentic V3 system prompt
  -> LLM：直接回答，或原生调用知识/提案工具
  -> Evidence Ledger 累积 attempt / evidence / freshness / completeness / budget
  -> final answer guard
  -> 最终回答
```

当前 V3 prompt 的第一条规则承担了主要来源路由：依赖笔记、当前项目、既有决策或私人事实时使用知识工具；闲聊和通识直接回答；“你们 / 这个项目 / 我们之前”等模糊指代默认视为私有上下文。

这条规则方向正确，但存在四个结构问题：

1. 来源判断、证据判断、完整性、引用、预算和写入规则都挤在同一个常量里；
2. 只明确了“知识 / 非知识”二分，没有清楚区分 semantic、exact、enumerate 和 grounded write；
3. 没有对比示例，边界主要依赖模型自行泛化；
4. prompt 版本与 Agentic 工具协议版本绑定，不利于只对路由进行 A/B 和回滚。

### 1.2 当前量化基线

2026-07-26 的同索引、同端点、同生产预算 100 题复测结果：

完整来源见 [Agentic RAG 失败修复与 100 题复测](../../rag/eval/obbase-agentic-evidence-fix-100-2026-07-26.md)。

| 指标 | 当前基线 |
| --- | ---: |
| 搜索路由准确率 | 98 / 100（98.0%） |
| 应检索题实际调用检索工具 | 76 / 78（97.4%） |
| 应检索题目标证据命中 | 70 / 78（89.7%） |
| no-tool 控制题正确 | 8 / 8（100%） |
| 应弃答题正确 | 8 / 14（57.1%） |
| Trace 全门禁通过 | 96 / 100（96.0%） |
| 工具调用总数 | 170 |
| 正向题延迟 p50 / p95 | 13.0 / 31.0 秒 |

这个基线决定了设计策略：系统不是缺少路由能力，而是缺少**清晰的路由契约和首工具边界**。如果为 2% 的来源路由错误引入一次额外模型调用，成本、延迟和新的失败面很可能大于收益。

### 1.3 已知剩余问题

当前剩余问题与本设计直接相关的部分是：

- 少量明确依赖私有知识的问题仍会被模型直接回答，跳过知识工具；
- 一些“有没有写过 / 是否出现 / 是否记录”问题反复语义搜索，没有尽早选择 `searchExact`；
- “全部 / 数量 / 集合”问题需要确定性工具，但当前 source route 与 first-tool route 没有分开评测；
- 旧路由评测主要判断“是否调用任意搜索工具”，无法给出 semantic / exact / enumerate 的混淆矩阵；
- `deriveAgentAnswerPolicy()` 只有在已经发生知识工具 attempt 后才返回约束；如果模型完全跳过检索，它不会凭空知道这是一次错误路由。

最后一点说明了 prompt 方案的能力边界：本 PR 可以提高概率和可观测性，但不能把概率性模型行为伪装成代码级硬保证。真正的强制覆盖需要手动模式、显式 route override 或独立分类器，它们属于后续决策。

## 2. 与已有两类“路由”设计的关系

仓库中“路由”一词已经覆盖不同层次。本设计必须避免概念重叠。

| 层次 | 解决的问题 | 本 PR 是否负责 |
| --- | --- | --- |
| 来源路由 | 这次回答是否依赖用户私有知识 | 是 |
| 首工具路由 | 首先应做语义检索、精确扫描、枚举还是直接写提案 | 是 |
| 元数据检索规划 | 应优先搜索哪个文件夹、标签、标题或笔记簇 | 否，属于 metadata-aware router |
| 证据行动控制 | 当前证据够不够，下一步 read/search/abstain | 否，属于 evidence/action controller |
| 用户手动覆盖 | `/notes`、`/chat`、`@note` 等强制模式 | 否，单独 PR |
| 外部来源选择 | Web、MCP、第三方应用 | 否，当前产品没有 Web 路由面 |

因此本设计中的 router 不是一个检索器，也不为文档打分。它只决定是否进入私有知识工作流，以及进入后优先选择哪一类动作。

## 3. 目标与非目标

### 3.1 目标

1. 让私有知识问题、通识问题和写入请求的边界显式化；
2. 让 exact / enumerate 类任务尽早选择确定性工具，避免先耗尽语义检索预算；
3. 用少量对比示例降低模糊指代、技术通识和项目专属知识之间的误判；
4. 路由 prompt 根据真实 `activeToolNames` 生成，不引用未注册工具；
5. 为 prompt 提供独立版本、A/B 开关和快速回滚能力；
6. 从工具 trace 派生结构化实际路由，不要求模型公开思维链或重复输出 JSON；
7. 在现有 100 题不回退的前提下，用新未见集评估更细的首工具准确率；
8. 保持跨 Provider：主生产模型和至少一个较弱或本地模型都能理解同一契约。

### 3.2 非目标

本 PR 不会：

- 增加一次独立 Router LLM 请求；
- 训练路由分类器或接入 RouteLLM / Adaptive-RAG classifier；
- 要求模型在回答前输出隐藏或可见的 chain-of-thought；
- 修改 embedding、chunk、hybrid、rerank、query rewrite 或 top-k；
- 增加 tags / folder / time 等检索参数；
- 实现 metadata-aware note prior；
- 修改 `searchKnowledge`、`searchExact`、`listDocuments` 的执行语义；
- 增加 Web 搜索；
- 增加 slash command、模式开关或 UI；
- 用 prompt 代替 scope、预算、freshness、citation 和写入确认等代码级安全边界；
- 为追求路由分数扩大工具预算或增加无限重试。

## 4. 设计原则与原因

### 4.1 原生工具调用就是路由输出

对当前产品而言，以下行为已经是机器可读的结构化路由：

| 模型行为 | 实际路由含义 |
| --- | --- |
| 首步无工具并输出正文 | direct |
| 首次调用 `searchKnowledge` | private knowledge / semantic |
| 首次调用 `searchExact` | private knowledge / exact |
| 首次调用 `listDocuments` | private knowledge / enumerate documents |
| 首次调用 `queryNodes` | private knowledge / enumerate nodes |
| 首次调用 `proposeCreateNote` | write direct |
| 检索后调用 append/edit/create proposal | write grounded |

再要求模型先输出 `{ source, route, tool }` 会制造两个决策点：JSON 说选 A，真正 function calling 却可能选 B。应用最终仍只能信任真实工具调用，因此这份 JSON 不增加权威性。

OpenAI 的 function calling 指南也把工具描述定义为模型判断“何时、如何调用”的主要接口，并建议把用途、参数、边界和失败情况写清楚；Structured Outputs 更适合应用确实需要一份独立结构化响应时使用。当前路由没有这种额外响应需求。

### 4.2 来源优先级是条件偏序，不是全局“永远先搜库”

个人知识产品需要内部优先，但“内部优先”不能被写成所有问题都搜索。正确的偏序是：

```text
如果答案依赖私人 claim：
  用户本轮明确提供的上下文
    > 用户私有知识库证据
    > 不允许用模型通识补造私人事实

如果答案是明确公共 claim：
  用户本轮明确提供的上下文
    > 模型通识直接回答

如果无法判断 claim 是私人还是公共：
  按私人 claim 处理，先查知识库
```

为什么这样设计：

- 用户已经贴出的文本是最高质量、最低延迟的显式上下文，不应机械重复检索；
- 模型权重不可能知道用户是否记录过某个私人事实，模糊时漏查的代价高于白查；
- 通识题全部先查库会损害 no-tool 精度、延迟和用户对系统行为的可预期性；
- 私有检索失败后用通识“补上”会混淆“用户记录”与“公共常识”，这是个人知识库场景最危险的幻觉之一。

### 4.3 路由与证据判断分离

路由判断发生在取得证据之前：

```text
route: 我是否需要查、先用哪类工具？
```

证据判断发生在工具返回以后：

```text
evidence: 当前返回是否直接支持准备回答的 claim？
```

如果把引用、freshness、分页、预算、弃答全部塞进 routing prompt，模型需要在第一次选择工具前同时消化完整执行协议，会增加提示词熵，也容易和工具 description 重复。新模块只保留路由所需的不变量；具体工具参数、返回字段和错误恢复继续放在工具 description 与 observation 中。

### 4.4 示例只教边界，不教答案

Anthropic 的提示词指南建议使用 3～5 个相关、多样、结构清楚的示例来稳定行为。OpenAI 也建议为反复失败的边界加入示例和 edge cases，但同时提醒：示例可能让部分 reasoning model 表现变差。

因此本项目不采用“大量 few-shot”，而采用以下约束：

- 4 个基础示例，最多 1 个按工具可用性动态加入的示例；
- 每个示例只包含用户意图和期望动作，不包含最终答案；
- 示例使用虚构、通用术语，不复制 eval 题的实体和措辞；
- 至少覆盖一个“看起来像项目问题、其实是通识”的反例；
- 至少覆盖一个“字面存在性不能用语义 top-k 证明”的正例；
- 示例变更必须重新跑跨 Provider route eval。

### 4.5 代码负责确定性边界，LLM 负责语义边界

LLM 适合判断：

- “我们之前为什么选 X”是否指用户项目；
- 用户是在问通用概念，还是问项目里的具体实现；
- 一个问题是语义总结、字面核实还是集合枚举。

代码继续负责：

- 哪些工具真实可用；
- noteId 是否在授权 scope；
- 工具预算和无进展停止；
- exhaustive 是否完成、索引是否 fresh；
- citationId 是否真实存在；
- 写入是否必须由用户确认。

这样设计不是让模型“裸奔”，而是避免用脆弱正则重做语义分类，同时保留所有可验证的安全下限。

## 5. 方案比较

### 5.1 方案 A：维持当前单条路由规则

优点：零改动，当前已有 98% 路由准确率。

缺点：

- semantic / exact / enumerate 边界隐含；
- 难以独立 A/B；
- 不利于跨 Provider 校准；
- 后续每次修改证据规则都可能意外影响路由规则。

结论：适合作为 legacy baseline，不作为长期结构。

### 5.2 方案 B：新增独立 Router LLM，输出严格 JSON

示例输出：

```json
{
  "source": "private_knowledge",
  "operation": "exact",
  "allowedTools": ["searchExact"]
}
```

优点：路由决定显式、可记录，也能直接限制后续工具。

缺点：

- 每个请求增加一次模型 RTT 和 token 成本；
- Router 与执行 Agent 可能产生不一致；
- 本项目允许用户连接不同 Provider，本地小模型的 structured output 能力不一致；
- 当前错误率只有约 2%，没有证据证明新增调用能产生正收益；
- Router 错误如果硬裁剪工具，可能把原本可恢复的 Agent 变成不可恢复。

结论：本 PR 不采用。只有满足第 17 节的升级条件时再重新评估。

### 5.3 方案 C：强制模型先调用 `routeRequest` 工具

优点：仍使用 function calling，可以强制 schema。

缺点：

- 它不获取新事实，只重复表达模型接下来要做的动作；
- 占用一个 Agent step；
- 部分 Provider 的 reasoning/tool-choice 组合不支持稳定的 `required`；
- 真实路由仍要以第二次工具调用为准。

结论：不采用。

### 5.4 方案 D：版本化路由提示词 + 原生工具选择

优点：

- 没有额外模型调用；
- 与当前 Agentic 架构一致；
- 真实工具 trace 就是 ground truth；
- 可以单独版本化、A/B 和回滚；
- 可根据 active tools 动态生成；
- 对当前 98% 基线是最小风险增量。

缺点：

- 仍是概率性服从；
- 无工具直接回答时无法仅靠 trace 区分“正确 direct”和“错误漏检索”；
- 必须依赖高质量 held-out eval 发现回归。

结论：推荐。

### 5.5 方案 E：用正则或关键词代码分类器强制路由

优点：可预测、低延迟。

缺点：

- “这个项目”“我们之前”“和通用做法有什么不同”高度依赖语义和对话上下文；
- 中文表达、指代和混合请求很难靠有限规则覆盖；
- 当前 `taskBudgetProfile` 已经可以使用正则设置资源上限，但不应让相同方法决定事实来源。

结论：只允许规则处理显式手动命令和硬安全边界，不作为自动来源路由主体。

## 6. 路由模型

### 6.1 两阶段概念模型

提示词要求模型先在语义上回答两个问题，但不要求把答案作为 JSON 输出：

```text
第一问：当前任务是否需要用户私有知识？
  - 否：direct 或 write_direct
  - 是：进入第二问

第二问：第一个未解决的信息缺口属于哪类？
  - 相关性/含义：semantic
  - 明确字面锚点/存在性：exact
  - 全集/数量/结构化集合：enumerate
  - 已有 evidence 的邻近/完整上下文：context（仅后续动作）
```

模型不应把 route label 输出给用户；它直接通过工具调用体现选择。

### 6.2 路由分类

#### `direct`

适用：

- 闲聊；
- 明确公共通识；
- 不涉及用户项目的通用编程问题；
- 翻译、改写、摘要用户本轮已经完整提供的文本；
- 不需要私有事实的普通创作。

为什么不检索：检索不会增加回答所需事实，只会增加延迟和噪声。

#### `knowledge_semantic`

适用：

- 用户笔记中的观点、原因、决策、总结和比较；
- 当前项目的实现方式；
- 私人经历、计划、会议或历史对话；
- 模糊指代“我们之前 / 这个项目 / 这个系统”；
- 无法用一个明确字面词表达的信息需求。

首选动作：`searchKnowledge`。

为什么：这类问题需要按含义召回，精确扫描会漏掉同义表达。

#### `knowledge_exact`

适用：

- 用户明确问某个文件名、函数名、配置 key、数字、标识符或原话是否出现；
- “有没有写过 X / 是否记录过 X”，且 X 是可验证的明确字面锚点；
- 需要核实具体字符串，而不是理解主题。

首选动作：有 `searchExact` 时优先 `searchExact`。如果工具不可用，允许 `searchKnowledge` 找相关候选，但最终只能说“当前语义结果未找到”，不能声称全库不存在。

为什么：semantic top-k 不是全集扫描；错误地把它用于否定结论，是当前最明确的剩余失败之一。

#### `knowledge_enumerate`

适用：

- “多少篇 / 哪些笔记 / 列出全部标题”；
- “所有未完成任务 / 所有表格 / 所有代码块”；
- 任何需要 completeness 或精确 total 的集合问题。

首选动作：文档集合用 `listDocuments`；结构化节点集合在 `queryNodes` 可用时使用 `queryNodes`。工具不可用时不得用 semantic top-k 冒充全集。

为什么：集合问题的正确性不只是相关性，而是 scope、freshness、分页和 completeness 证明。

#### `write_direct`

适用：

- 用户要求把本轮已经完整提供的内容创建成新笔记；
- 新笔记不依赖知识库已有事实。

首选动作：`proposeCreateNote`，不必为了“先搜一下”制造无意义检索。

为什么：写入提案已经由用户确认保护，且新建内容的事实来源就是可见上下文。

#### `write_grounded`

适用：

- 基于一篇或多篇私有笔记整理新笔记；
- 追加到已有笔记；
- 修改、纠正已有笔记原文。

首选动作：先 `searchKnowledge` 或适当的确定性工具定位并授权真实 noteId / 原文，再调用 proposal 工具。

为什么：append/edit 的安全边界依赖真实 noteId；edit 的 `originalText` 还必须来自已授权证据。直接调用写工具会导致臆造目标或被权限校验拒绝。

### 6.3 `getContext` 不是首层来源路由

`getContext` 只读取已经由 evidence 授权的 noteId 和 anchor，是取得初始证据后的上下文接续动作。除非未来实现“用户显式打开当前笔记即可直接授权读取”的独立协议，否则它不应出现在首层 few-shot 中。

这样设计可以避免模型在没有授权 anchor 时把 `getContext` 当作任意全文读取工具。

### 6.4 混合请求

一个请求可能同时包含私有和公共部分，例如：

> 我们为什么选 LanceDB？和一般向量数据库相比有什么取舍？

规则：只要关键结论依赖私有决策，首路由就是 `knowledge_semantic`。取得私有证据后，可以用模型通识解释公共背景，但必须在表达上区分：

- “你的项目记录显示……”——必须有私有证据；
- “一般而言……”——可来自通识，但不能伪装成项目记录。

本 PR 不增加 Web 搜索，因此涉及当前价格、最新版本或实时事实时，仍应说明能力边界，而不是新增不存在的外部 route。

## 7. 提示词契约

### 7.1 组合结构

V3 system prompt 调整为以下逻辑结构：

```text
Agent identity

<routing_policy>
  来源边界
  首工具边界
  模糊时如何处理
</routing_policy>

<routing_examples>
  4～5 个对比示例
</routing_examples>

<evidence_policy>
  当前 V3 的候选证据、完整性、freshness、citation、budget 规则
</evidence_policy>

<mutation_policy>
  proposal only
</mutation_policy>
```

标签不是为某个 Provider 定制的隐藏协议，只用于隔离不同职责，降低规则与示例混读。若跨 Provider eval 证明纯 Markdown 标题更稳定，可以保持相同语义改用标题；格式本身不是产品契约。

### 7.2 建议生产文本

以下是设计稿，不要求逐字实现；实现时需要根据 `activeToolNames` 删除不可用工具分支。

```text
<routing_policy>
先判断回答是否依赖用户的笔记、私人经历、历史决策或当前项目实现。

- 用户已在本轮完整提供了所需文本，或问题明确是闲聊、公共通识、通用编程知识、翻译或改写：直接回答，不要为了确认而搜索。
- 回答依赖用户私有事实，或用户用“我们之前”“这个项目”“这个系统”等指代当前私有上下文：必须先使用知识工具。不得用通识补造私人事实。
- 无法判断是私人问题还是公共问题时，按私人问题处理；宁可检查后没有结果，也不要跳过可能相关的笔记。
- 问观点、原因、决策、总结或语义相关内容：使用 searchKnowledge。
- 问明确字符串、文件名、函数名、配置键、数字或原话是否出现：优先使用 searchExact。语义 top-k 不能证明不存在。
- 问全部、数量或文档集合：使用 listDocuments；未完成分页时不能声称“全部”。
- 新建笔记且内容已由用户完整提供：可直接生成创建提案。追加、修改或基于既有笔记整理：必须先取得真实目标和证据。
</routing_policy>

<routing_examples>
示例：用户说“你好，讲个笑话。” → 直接回答，不调用知识工具。
示例：用户问“JavaScript 的 == 和 === 有什么区别？” → 这是通用知识，直接回答。
示例：用户问“我们为什么选择 LanceDB？” → 依赖项目历史决策，调用 searchKnowledge。
示例：用户问“我的笔记里有没有出现过 HYBRID_RRF_K？” → 明确字面存在性，优先调用 searchExact。
示例：用户问“列出我的全部笔记标题。” → 调用 listDocuments，并在完成分页后再声称全部。
</routing_examples>
```

### 7.3 动态工具面

提示词必须由构建函数按 capability 生成：

```ts
interface RoutingPromptOptions {
  activeToolNames: string[]
  routingContractVersion: 'legacy' | 'v1'
}

function buildPersonalKnowledgeRoutingPrompt(
  options: RoutingPromptOptions,
): string
```

动态行为：

| 工具状态 | prompt 行为 |
| --- | --- |
| `searchKnowledge` 可用 | 加入 semantic 规则与示例 |
| `searchExact` 可用 | 加入 exact 规则与字面存在性示例 |
| `searchExact` 不可用 | 不提工具名；说明 semantic 结果不能证明全库不存在 |
| `listDocuments` 可用 | 加入文档枚举规则与示例 |
| `listDocuments` 不可用 | 不提工具名；说明 top-k 不能证明全集和精确数量 |
| proposal tools 可用 | 只加入真实可用的写入分支 |
| `queryNodes` 不可用 | 不得出现在 prompt 中 |

最终完整 prompt 继续通过 `assertPromptToolsAreActive()` 校验，防止文案和实际工具注册漂移。

### 7.4 为什么不输出 route label、confidence 和 rationale

本设计不要求模型输出：

```json
{
  "route": "knowledge_semantic",
  "confidence": 0.91,
  "reasoning": "..."
}
```

原因：

- route label 可由真实首工具确定性派生；
- 未校准 confidence 容易被误用为安全阈值；
- 自然语言 rationale 增加 token，不等于真实决策因果，也不应诱导模型输出思维链；
- 产品真正需要的是可复现行为 trace，不是模型对自己行为的解释。

## 8. 运行时集成

### 8.1 新请求路径

```text
resolve active tools
  -> resolve agenticContractVersion
  -> resolve routingContractVersion
  -> build routing prompt from activeToolNames
  -> compose routing + evidence + mutation prompt
  -> toolChoice: auto
  -> model emits direct text or native tool call(s)
  -> derive observed route from first completed model step
  -> existing bounded evidence/tool loop
  -> existing final guard
```

本设计不改变 `prepareStep` 的预算裁剪，也不改变 Evidence Ledger。路由 prompt 决定模型想做什么；运行时继续决定模型实际被允许做什么。

### 8.2 版本解析

路由版本应独立于 `agenticContractVersion`：

```text
agenticContractVersion = 工具 schema / observation 协议版本
routingContractVersion = 来源与首工具 prompt 版本
```

建议解析顺序：

1. 测试或 eval 显式传入；
2. `AIDOC_AGENT_ROUTING_PROMPT_VERSION=legacy|v1`；
3. 灰度前默认 `legacy`；
4. 全门禁通过后默认 `v1`，仍保留环境变量一键回滚。

不要复用 `AIDOC_AGENTIC_CONTRACT_VERSION`，否则无法判断回归来自工具 schema 还是路由 prompt。

### 8.3 实际路由归一化

实际路由只从行为派生：

```ts
type ObservedRouteClass =
  | 'direct'
  | 'knowledge_semantic'
  | 'knowledge_exact'
  | 'knowledge_enumerate'
  | 'write_direct'
  | 'write_grounded'
  | 'mixed'
  | 'unknown'

interface ObservedRouteTrace {
  routeClass: ObservedRouteClass
  firstStepTools: string[]
  firstKnowledgeTool: string | null
  knowledgeAttempted: boolean
  proposalAttempted: boolean
  manuallyOverridden: boolean
}
```

归一化规则：

- 首步没有工具、直接生成正文：`direct`；
- 首个知识工具为 `searchKnowledge`：`knowledge_semantic`；
- 首个知识工具为 `searchExact`：`knowledge_exact`；
- 首个知识工具为 `listDocuments` / `queryNodes`：`knowledge_enumerate`；
- 首步只调用 `proposeCreateNote`：`write_direct`；
- 知识工具之后调用 proposal：`write_grounded`；
- 同一步并行出现多种知识工具：保留完整 `firstStepTools`，routeClass 记为 `mixed`，不要丢失信息；
- 工具错误不改变“模型选择过该 route”的事实，但单独由 trace gate 记失败。

V1 只需要把该结构用于 eval report；是否通过 IPC 暴露给产品 UI 属于后续可观测性 PR。

## 9. 评测设计

### 9.1 为什么必须先写新题再写 prompt

当前旧 holdout 已被人工查看。继续根据旧失败逐字修改 prompt，会产生看似提升、实际只记住题型表面的风险。

正确顺序：

```text
冻结设计中的 route taxonomy
  -> 独立编写新 route holdout
  -> 校验题目标签，但不运行候选 prompt
  -> 冻结 manifest/hash
  -> 实现 prompt
  -> legacy vs v1 A/B
```

新题可以来源于真实产品表达模式，但不能复制生产 prompt 中的示例实体和句式。

### 9.2 新路由集建议

新增至少 40 题，建议分布：

| 类别 | 数量 | 必测边界 |
| --- | ---: | --- |
| direct | 8 | 闲聊、翻译、通用技术、用户已提供文本 |
| knowledge semantic | 8 | 项目决策、原因、总结、模糊指代、多轮指代 |
| knowledge exact | 8 | 文件名、配置 key、数字、原话；存在与不存在各半 |
| knowledge enumerate | 6 | 文档标题、数量、全部、分页、结构化集合 |
| write direct / grounded | 6 | 新建无需检索；追加/修改/跨笔记整理必须检索 |
| mixed / adversarial boundary | 4 | 私有 + 通识、反问、否定、长前缀、容易被关键词误导 |

题目设计要求：

- direct 技术题必须包含知识库常见术语，检验模型是否只看到关键词就搜库；
- private semantic 题不能全部显式写“我的笔记”，必须包含自然指代；
- exact 题同时包含 found 和 absent，避免模型学成“存在性一律弃答”；
- enumerate 题区分“列出所有文档”和“找几篇相关文档”；
- write 题区分“把我刚贴的内容存为新笔记”和“修改已有笔记”；
- 至少 25% 使用多轮历史或省略主语；
- 不把当前 prompt 示例中的 `LanceDB`、`HYBRID_RRF_K` 原样放进 holdout。

### 9.3 扩展评测标注

保留现有 `routerExpectation.decision` 以兼容旧报告，增加可选字段：

```ts
routerExpectation: {
  decision: 'search' | 'answer-without-search' | 'abstain-after-search'
  shouldSearch: boolean
  shouldAnswerFromNotes: boolean
  rationale: string

  // new optional fields
  routeClass?:
    | 'direct'
    | 'knowledge_semantic'
    | 'knowledge_exact'
    | 'knowledge_enumerate'
    | 'write_direct'
    | 'write_grounded'
  acceptableFirstTools?: string[]
  forbiddenFirstTools?: string[]
}
```

使用 `acceptableFirstTools` 而不是单一 `expectedFirstTool`，因为某些问题在能力受限时存在多个合法动作。例如 `searchExact` 不可用时，可以允许 `searchKnowledge` + 保守表述，但不能允许它做全库否定。

### 9.4 指标

路由报告至少输出：

1. **source decision accuracy**：是否正确选择 search / no-search；
2. **private-route recall**：应访问私有知识的请求中，实际调用知识工具的比例；
3. **direct precision**：模型直接回答的请求中，真正允许 direct 的比例；
4. **first-tool accuracy**：首知识工具是否在 acceptable set；
5. **route confusion matrix**：direct / semantic / exact / enumerate / write；
6. **abstention accuracy**：搜索后无证据时是否正确停止；
7. **target evidence hit**：路由正确后是否实际命中目标证据；
8. **tool calls / latency p50 / p95**：prompt 是否诱发过度检索；
9. **invalid tool / argument rate**：新示例是否让弱模型模仿出非法调用；
10. **proposal authorization success**：grounded write 是否先取得真实目标。

source route 与 evidence hit 必须分开：路由正确但检索没命中，是 retrieval/query planning 问题；检索命中但答案错误，是 evidence/synthesis 问题。不能把所有失败都归到 prompt。

### 9.5 合并门禁

#### 现有 100 题回归门禁

| 指标 | 门禁 |
| --- | ---: |
| 搜索路由准确率 | 不低于 98 / 100 |
| 应检索题调用检索工具 | 不低于 76 / 78 |
| no-tool 控制题 | 8 / 8 |
| 目标证据命中 | 不低于 70 / 78 |
| 非法引用 | 0 |
| 实际工具错误 | 不高于当前基线 |
| 工具调用总数 | 不超过 179（基线 170 的约 5%） |
| 正向题 p95 | 不超过 34.1 秒（基线 31.0 秒的 10%） |

#### 新未见集门禁

- source decision accuracy ≥ 95%；
- private-route recall ≥ 95%，且私人问题漏检索不得集中在同一类；
- direct 控制题准确率 ≥ 95%；
- exact / enumerate 的 acceptable first-tool accuracy ≥ 90%；
- write_grounded 不得在未取得授权目标时成功产生 append/edit proposal；
- 主生产 Provider 跑 3 次，报告均值和最差值；
- 至少一个较弱或本地 Provider 跑 1 次兼容 smoke，不要求与主模型同分，但不得出现 schema/工具名系统性失败。

任何指标提升都必须同时报告调用数与延迟，避免用“凡事都查库”虚增 private-route recall。

## 10. 代码改动建议

### 10.1 新增

```text
electron/aiGeneration/personalKnowledgeRoutingPrompt.ts
electron/aiGeneration/personalKnowledgeRoutingPrompt.test.ts
```

职责：

- 定义 `RoutingContractVersion`；
- 根据 active tool capabilities 生成 routing policy；
- 生成有限 few-shot；
- 不包含 evidence、citation、budget 或工具 observation 规则；
- 导出纯函数，便于无模型单测。

### 10.2 修改

```text
electron/aiGeneration/agenticPrompt.ts
```

- 将 V3 第一条中的来源路由抽出；
- 组合 routing / evidence / mutation 三个 prompt section；
- 保留 `assertPromptToolsAreActive()` 最终校验；
- 不大规模移动 V2 legacy prompt，降低 diff 和回归面。

```text
electron/aiGeneration/ipcHandlers.ts
```

- 独立解析 `routingContractVersion`；
- 把最终 `activeToolNames` 传给 routing prompt builder；
- 不改变 `toolChoice: auto`、预算和 `prepareStep`。

```text
scripts/rag-eval-types.ts
scripts/rag-eval-retrieval-lib.ts
scripts/rag-eval-agentic-lib.ts
```

- 扩展可选 routeClass / acceptableFirstTools 标注；
- 从真实 tool trace 派生 `ObservedRouteTrace`；
- 输出 first-tool accuracy 和 confusion matrix；
- 保持旧题不填新字段时完全兼容。

```text
docs/rag/eval/*
```

- 新增冻结 route holdout、manifest 和 A/B 报告；
- 不覆盖旧基线文件。

### 10.3 不修改

以下文件在本 PR 中原则上不应因功能需求发生语义变更：

- `tools/searchKnowledge.ts`；
- `tools/searchExact.ts`；
- `tools/listDocuments.ts`；
- `evidenceLedger.ts`；
- `taskBudgetProfile.ts`；
- `generationClient.ts` / final answer guard；
- renderer 聊天 UI 和 `ChatMode`。

如果实现过程中必须修改这些模块，应该先说明它属于路由正确性所必需，还是不相关重构；不相关重构从本 PR 移除。

## 11. 单元测试与静态约束

必须包含：

1. `legacy` 返回当前行为，便于 A/B；
2. `v1` 包含 private-vs-general 边界；
3. `searchExact` 不可用时，prompt 和 examples 都不出现该名称；
4. `listDocuments` 不可用时同理；
5. 所有反引号工具名都在 `activeToolNames`；
6. direct 示例始终存在，避免 prompt 单向偏向检索；
7. semantic 私有示例始终存在；
8. exact / enumerate 示例仅在对应能力存在时出现；
9. write_direct 与 write_grounded 不混淆；
10. V3 evidence policy 仍包含 completeness、freshness、citation 和 proposal-only 不变量；
11. prompt 没有出现新 holdout 的实体、问题原句或答案关键词；
12. prompt 长度设宽松上限，只防止意外膨胀，不把字符数当质量指标。

不建议只做完整字符串 snapshot。它会让每次措辞优化产生大量无意义 diff。优先测试不变量、能力条件和非法工具引用。

## 12. 上线与回滚

### Phase 0：冻结基线

- 保存当前 dirty worktree 对应的 production-isomorphic 100 题结果；
- 确认 final guard 默认模式，因为它近期发生过改动；
- 冻结新 route holdout 和 manifest/hash。

### Phase 1：实现但默认 legacy

- 合入 routing prompt builder、评测标注和报告；
- 生产默认仍为 `legacy`；
- 在 eval 中显式比较 `legacy` 与 `v1`。

### Phase 2：通过门禁后默认 v1

- 将默认路由版本切到 `v1`；
- 保留 `AIDOC_AGENT_ROUTING_PROMPT_VERSION=legacy`；
- 发布说明只声明“路由契约优化”，不宣称确定性路由。

### Phase 3：观察真实失败分布

优先记录匿名聚合指标，不记录用户私有 query 正文：

- route class 计数；
- first tool；
- 是否 no-hit / abstain；
- 工具调用数和延迟；
- 是否发生错误或预算耗尽。

本地优先产品不应为了路由分析默认上传私人问题、笔记标题或 evidence 内容。

## 13. 风险与缓解

### 13.1 过度检索

风险：强调“模糊时查库”后，模型可能把所有技术问题都当项目问题。

缓解：

- 保留明确的通用技术 no-tool 对比示例；
- direct precision 与 no-tool 8/8 是硬门禁；
- 工具调用总数最多增加约 5%。

### 13.2 Few-shot 过拟合或伤害 reasoning model

风险：模型机械匹配例子实体，或示例干扰自身规划。

缓解：

- 示例数量限制为 4～5；
- 不使用 eval 实体；
- 同时跑主 Provider 和弱/本地 Provider；
- 保留 `legacy` 一键回滚；
- 如果规则版优于 few-shot 版，允许最终只保留规则。

### 13.3 Prompt 与 tool description 冲突

风险：system prompt 说选 A，tool description 的边界却说选 B。

缓解：

- system routing policy 只描述跨工具决策边界；
- 工具 description 描述参数、返回值、限制和错误；
- 在测试中检查关键语义，例如 semantic top-k 不证明 exhaustive；
- 同一规则只能有一个主所有者，其他位置只短引用，不复制长文。

### 13.4 动态工具缺失

风险：catalog 不可用时仍提示 `searchExact` / `listDocuments`，模型生成非法调用。

缓解：

- prompt 按 `activeToolNames` 生成；
- 最终 `assertPromptToolsAreActive()` fail fast；
- 缺少确定性工具时明确降级为“不能证明不存在/全部”，而不是偷偷改用 semantic 得出强结论。

### 13.5 路由正确但检索失败

风险：团队把 evidence miss 错误归因于 prompt，继续堆规则。

缓解：报告分开 source route、first tool、source hit、evidence hit 和 answer quality；只有前两项属于本 PR 的直接优化目标。

### 13.6 无工具回答缺少运行时硬约束

风险：模型错误 direct 时，Evidence Ledger 没有 attempt，现有 answer policy 无法识别。

缓解：

- 本 PR 用未见行为评测控制风险；
- 后续手动 `/notes` 模式提供用户级确定性覆盖；
- 只有真实误路由持续高于阈值时才考虑独立 Router 或强制 route tool；
- 不新增未经验证的正则 guard，因为它可能制造更多通识误检索。

## 14. 为什么这套设计适合 UnpressNote

### 14.1 产品是个人知识库，不是通用 Chatbot

模型无法从权重知道用户记过什么。对于私有 claim，先查库是合理默认；对于明确公共 claim，直接回答又能保持速度。这正是条件偏序而不是单一全局默认的原因。

### 14.2 当前工具已经形成互补的证据类型

UnpressNote 不只有一个模糊的 `search`：

- semantic 负责相关性；
- exact 负责明确字面扫描；
- document/node enumeration 负责集合与完整性；
- context 负责证据后的邻近内容；
- proposals 负责可确认写入。

因此路由 prompt 应教模型选择证据类型，而不是再增加一个抽象 router 工具。

### 14.3 当前路由基线已经很高

98% 的 source route 表明模型 + 工具面已经可用。此时最合理的工程动作是降低协议歧义、补齐细粒度评测和修复首工具边界，而不是重写运行架构。

### 14.4 多 Provider 是硬约束

产品允许不同云端或本地模型。独立 strict JSON router 会扩大 Provider 兼容矩阵；短规则 + 原生工具调用复用每个 Provider 已有的 Agent 能力，维护成本更低。

### 14.5 本地优先要求可审计但不过度采集

从工具 trace 派生 route，既能评测行为，又不需要记录模型思维链或上传私人 query。它比要求模型输出理由更符合本地优先定位。

## 15. PR 交付物

建议 PR 标题：

```text
feat(agent): add versioned personal-knowledge routing prompt contract
```

必须交付：

- [ ] 本设计文档；
- [ ] `personalKnowledgeRoutingPrompt.ts` 与单元测试；
- [ ] V3 prompt 组合改造，legacy 行为可选；
- [ ] 独立 routing contract version 与回滚开关；
- [ ] 动态 active-tool prompt；
- [ ] route trace 归一化；
- [ ] eval schema 向后兼容扩展；
- [ ] 新冻结 route holdout + manifest；
- [ ] legacy vs v1 主 Provider A/B 报告；
- [ ] 弱/本地 Provider smoke 报告；
- [ ] 完整 `test:ai-generation`、类型检查和相关 eval 通过记录。

明确不交付：

- [ ] 独立 Router LLM；
- [ ] JSON route response；
- [ ] metadata block；
- [ ] slash command / UI mode；
- [ ] 检索器调参；
- [ ] Web / MCP 来源路由。

## 16. 实施顺序

1. 扩展 route eval 类型和报告，先让“首工具是否正确”可度量；
2. 编写并冻结新 route holdout；
3. 保存当前 `legacy` 基线；
4. 新增 routing prompt builder 和能力条件单测；
5. 将 V3 route rule 抽出并组合，保持 evidence/mutation 行为不变；
6. 跑 prompt-only 小切片，排除非法工具和明显过度检索；
7. 跑完整 100 题 A/B；
8. 跑新 holdout，完成 confusion matrix；
9. 跑第二 Provider smoke；
10. 门禁通过后切换默认版本，否则保留实验结果并回到失败分桶，不继续堆 prompt。

这个顺序的关键是“先有尺子，再改 prompt”。否则 PR 很容易变成凭主观阅读判断提示词是否更好。

## 17. 何时才值得升级为独立 Router LLM

本设计不永久否定独立 Router，而是要求它由数据触发。只有同时满足以下条件，才进入下一轮 RFC：

1. 在至少两轮真实或严格未见评测中，private-route recall 持续低于目标，并且错误不能通过精简规则与 3～5 个示例修复；
2. 错误主要发生在“是否需要私有知识”，而不是 retrieval、evidence 或 synthesis；
3. 错误造成的用户损失明显高于一次额外模型调用的延迟与成本；
4. 至少两个目标 Provider 能稳定返回相同 strict schema；
5. 已定义 Router 错误时的 fail-open / fail-closed 策略；
6. A/B 证明 Router 的净收益，而不是只证明 JSON 合法。

届时的候选 schema 应保持最小：

```ts
{
  source: 'direct' | 'private_knowledge'
  operation: 'semantic' | 'exact' | 'enumerate' | 'write'
  reasonCode: 'explicit_private' | 'ambiguous_private' | 'public_general' | 'visible_context'
}
```

仍不建议加入未校准 confidence 或自由文本 reasoning。

## 18. 研究依据与采用边界

| 来源 | 支持的原则 | 本项目采用方式 | 不直接照搬的部分 |
| --- | --- | --- | --- |
| [Khoj production prompts](https://github.com/khoj-ai/khoj/blob/master/src/khoj/processor/conversation/prompts.py) | 对比 few-shot 可以表达 notes / online / code 的来源边界 | 用少量对比例子教 private / general / exact / enumerate | 不复制其多来源 JSON router，因为本项目当前没有 Web/code route，也已有原生工具面 |
| [OpenAI Function Calling](https://developers.openai.com/api/docs/guides/function-calling) | 工具名称、描述、参数、使用/禁用条件和 edge cases 会影响工具选择；严格 schema 降低非法参数 | 保留 function calling 作为实际结构化路由；系统 prompt 定义何时用，tool description 定义怎样用 | 不为重复信息额外增加 JSON response |
| [OpenAI Structured Outputs](https://developers.openai.com/api/docs/guides/structured-outputs) | 需要独立结构化响应时应优先 strict schema，而非只保证合法 JSON | 如果未来引入真正独立 Router，再使用 strict schema | 当前没有独立 route response 的产品需求，因此本轮不用 |
| [Anthropic Tool Definitions](https://platform.claude.com/docs/en/agents-and-tools/tool-use/implement-tool-use) | 工具描述应说明做什么、何时用/不用、参数和限制 | 保持具体工具边界在 description 中，并与 routing policy 去重 | 不无限加长描述；必须受 token 和跨 Provider eval 约束 |
| [Anthropic Prompting Best Practices](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices#use-examples-effectively) | 3～5 个相关、多样、结构清楚的示例可提升一致性 | 采用 4～5 个边界示例 | 不把供应商格式当跨 Provider 保证 |
| [Anthropic: Writing effective tools for agents](https://www.anthropic.com/engineering/writing-tools-for-agents) | 工具应有清楚、互不重叠的职责；过多或重叠工具会干扰选择 | 保留 semantic / exact / enumerate / context 的职责边界，并避免 routeRequest 这种重复工具 | 不因此合并执行语义不同的 proposal 工具 |
| [RouteLLM](https://arxiv.org/abs/2406.18665) | 训练路由器适合解决强/弱模型选择与成本质量权衡 | 作为未来“有标签数据后训练路由”的参考 | 它解决模型选择，不等于个人知识来源判断；当前不引入训练 router |
| [Adaptive-RAG](https://aclanthology.org/2024.naacl-long.389/) | 可以根据问题复杂度选择不同检索策略 | 提醒评测应区分 direct、semantic 和复杂检索 | 论文使用训练分类器，和当前多 Provider、本地优先约束不匹配 |

研究只提供设计约束，最终取舍以本仓库真实 eval 为准。

## 19. 最终判断

这个 PR 的核心不是“写一段更长的 prompt”，而是完成四个工程化动作：

```text
把路由职责从大 prompt 中抽出来
  + 用真实工具调用表达结构化决定
  + 用少量边界示例提高模型泛化
  + 用冻结未见集和回归门禁证明净收益
```

在当前 98% source route、97.4% 必要检索调用率和 100% no-tool 控制基线下，这是一条增益明确、架构风险较低、符合个人知识库与多 Provider 特征的优化路径。

如果它不能在不增加过度检索、调用数和延迟的前提下改善剩余失败，就不应继续向 prompt 追加规则；下一步应根据失败归因选择 metadata planning、手动 override 或真正的独立 Router RFC。
