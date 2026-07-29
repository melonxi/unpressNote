# Task 4 回答策略机制说明

> Date: 2026-07-27  
> Related plan: `docs/superpowers/plans/2026-07-27-search-knowledge-relevance-and-answer-policy.md`

## 一句话理解

Task 4 是回答阶段的“交通警察”：当知识库没有提供有效证据时，它判断系统应该拒答，还是可以使用模型自身的通用知识回答。

它不负责检索和判断片段相关性；相关性由前面的 cross-encoder 与 relevance gate 处理。

## 旧机制为什么会误拒答

旧机制近似于：

```text
调用过 searchKnowledge
        ↓
没有可引用证据
        ↓
拒答
```

它没有区分两类问题：

- “什么是元气森林？”是开放域问题，即使知识库没有证据，模型也可以用通用知识回答。
- “我的笔记里如何定义元气森林？”依赖用户的私人资料，没有证据就不能回答。

因此，开放域问题一旦误触发检索且检索跑偏，也会被错误地当成“私人知识缺少证据”而拒答。

## 新机制如何决策

Task 4 综合判断四项信息：

1. 本轮是否调用过知识工具；
2. 是否存在通过 relevance gate 的有效 evidence；
3. 是否存在能够支撑完整性或零命中结论的 exhaustive proof；
4. 用户的问题是否明确要求答案来自私人知识。

决策树如下：

```text
是否调用过知识工具？
├─ 否 → 不施加 RAG 回答限制
└─ 是
   ├─ 已有完整性证明 → answer_from_evidence
   ├─ 有有效证据 → answer_supported_parts_only
   └─ 没有有效证据
      ├─ 私人知识问题 → abstain_no_evidence
      └─ 开放域问题 → general_knowledge
```

四种策略分别表示：

| 策略 | 系统行为 |
|---|---|
| `answer_from_evidence` | 检索结果已经足够或形成了完整性证明，可以据此回答。 |
| `answer_supported_parts_only` | 有有效证据但不完整，只回答证据直接支持的部分。 |
| `abstain_no_evidence` | 问题依赖私人知识但没有证据，必须拒答。 |
| `general_knowledge` | 问题属于开放域，允许脱离笔记证据使用模型知识回答。 |

## 如何识别私人知识问题

`requiresPrivateKnowledge` 判断的是“答案是否必须来自私人来源”，而不是“这个主题是否可能存在于知识库”。

它只识别明确的来源约束，例如：

| 用户问题 | 判断 |
|---|---|
| 什么是元气森林？ | 开放域知识 |
| 解释一下 Transformer | 开放域知识 |
| 我的笔记里如何定义 RAG？ | 私人知识 |
| 我们之前为什么选择 LanceDB？ | 私人知识 |
| 当前项目使用了什么架构？ | 私人知识 |
| 在指定笔记中解释 JavaScript 闭包 | 私人知识 |

实现刻意不根据公司名、技术名或陌生实体推断私人知识，避免针对某个具体问题增加主题特判。

## 什么才算“有证据”

Task 4 看到的 evidence 不是向量检索返回的原始 top-k，而是经过前置流水线过滤后的结果：

```text
向量召回
  → cross-encoder 排序
  → relevance gate 过滤
  → accepted candidates 进入 evidence ledger
  → Task 4 根据 evidence 决定回答策略
```

因此，被召回但与问题无关的 Transformer 片段不会因为“出现在 top-k 中”就获得引用和回答授权。

## 为什么还要修改 Prompt

确定性策略负责告诉最终校验器“这类答案是否需要笔记引用”，Prompt 则指导模型从一开始生成正确类型的答案：

- 私人知识没有证据时，不得用常识补写；
- 开放域问题没有证据时，可以使用模型知识；
- 使用模型知识时，应说明答案不来自用户笔记；
- 通用知识不能伪装成检索证据或附加虚假引用。

两层机制的分工是：

```text
Prompt：指导模型如何生成
Answer policy：确定最终答案受到哪种校验约束
```

## “元气森林”案例的新链路

```text
用户询问“什么是元气森林？”
        ↓
searchKnowledge 被误触发
        ↓
召回了 Transformer 文档
        ↓
cross-encoder + relevance gate 将无关候选过滤
        ↓
有效 evidence = 0
        ↓
requiresPrivateKnowledge = false
        ↓
answerPolicy = general_knowledge
        ↓
允许模型使用通用知识回答，不要求笔记引用
```

## 设计边界

- `general_knowledge` 不是允许模型把猜测冒充笔记事实，而是明确解除“必须引用私人证据”的限制。
- `abstain_no_evidence` 只用于答案确实依赖私人来源的场景。
- relevance gate 负责证据准入，Task 4 负责无证据时的回答策略，两者不能互相替代。
- exhaustive zero match 与普通语义检索空结果不同：前者在范围和新鲜度满足条件时可以形成“未找到记录”的证明，后者不能。

一句话概括：Task 4 把“没有检索证据”从统一的拒答信号，改造成需要结合用户来源意图解释的信号。
