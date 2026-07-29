export type PersonalKnowledgeRoutingContractVersion = 'legacy' | 'v1'

export interface RoutingCatalogDocument {
  title?: unknown
  path?: unknown
}

export interface PersonalKnowledgeRoutingPromptOptions {
  activeToolNames?: string[]
  currentQuestion?: unknown
  knowledgeCatalog?: RoutingCatalogDocument[]
}

const LATIN_STOP_WORDS = new Set([
  'about', 'and', 'are', 'does', 'for', 'from', 'how', 'into', 'the', 'this', 'what', 'why',
  '一个', '什么', '哪些', '如何', '怎么', '怎样', '具体', '构成', '工作', '原理', '解释',
])

function normalizeText(value: unknown): string {
  return String(value || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

function latinTerms(value: unknown): string[] {
  return [...new Set(normalizeText(value).match(/[a-z][a-z0-9_.+-]{1,}/g) || [])]
    .filter((term) => !LATIN_STOP_WORDS.has(term))
}

function chineseBigrams(value: unknown): string[] {
  const terms: string[] = []
  for (const sequence of normalizeText(value).match(/[\u3400-\u9fff]{2,}/g) || []) {
    for (let index = 0; index < sequence.length - 1; index += 1) {
      const term = sequence.slice(index, index + 2)
      if (!LATIN_STOP_WORDS.has(term)) terms.push(term)
    }
  }
  return [...new Set(terms)]
}

function scoreCatalogTitle(question: string, title: string): number {
  const normalizedTitle = normalizeText(title)
  if (!question || !normalizedTitle) return 0
  let score = 0
  for (const term of latinTerms(question)) {
    if (normalizedTitle.includes(term)) score += Math.min(6, Math.max(3, term.length / 2))
  }
  for (const term of chineseBigrams(question)) {
    if (normalizedTitle.includes(term)) score += 1
  }
  const compactQuestion = question.replace(/[^\p{L}\p{N}]+/gu, '')
  const compactTitle = normalizedTitle.replace(/[^\p{L}\p{N}]+/gu, '')
  if (compactQuestion.length >= 4 && compactTitle.includes(compactQuestion)) score += 8
  return score
}

function safeTitle(value: unknown): string {
  return String(value || '')
    .replace(/[<>\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120)
}

export function selectRelevantCatalogTitles({
  question,
  knowledgeCatalog = [],
  limit = 8,
}: {
  question?: unknown
  knowledgeCatalog?: RoutingCatalogDocument[]
  limit?: number
} = {}): string[] {
  const normalizedQuestion = normalizeText(question)
  if (!normalizedQuestion) return []
  return knowledgeCatalog
    .map((document, index) => {
      const title = safeTitle(document?.title || document?.path)
      return { title, score: scoreCatalogTitle(normalizedQuestion, title), index }
    })
    .filter((entry) => entry.title && entry.score >= 2)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, Math.max(0, limit))
    .map((entry) => entry.title)
}

export function resolvePersonalKnowledgeRoutingContractVersion(
  value: unknown,
): PersonalKnowledgeRoutingContractVersion {
  if (value === 'legacy' || value === 'v1') return value
  return process.env.AIDOC_AGENT_ROUTING_PROMPT_VERSION === 'legacy' ? 'legacy' : 'v1'
}

export function buildPersonalKnowledgeRoutingPrompt({
  activeToolNames = [],
  currentQuestion = '',
  knowledgeCatalog = [],
}: PersonalKnowledgeRoutingPromptOptions = {}): string {
  const active = new Set(activeToolNames)
  const semanticTool = active.has('searchKnowledge') ? '`searchKnowledge`' : '可用的语义知识工具'
  const exactTool = active.has('searchExact') ? '`searchExact`' : null
  const listTool = active.has('listDocuments') ? '`listDocuments`' : null
  const matchedTitles = selectRelevantCatalogTitles({
    question: currentQuestion,
    knowledgeCatalog,
  })

  const rules = [
    '<routing_policy>',
    '这是个人知识库会话。不要把“模型自己知道答案”等同于“不需要检索”。先判断用户是在执行简单任务，还是在询问值得从个人知识中召回的知识。',
    `- 私有知识必需：问题涉及用户笔记、经历、历史决策、当前项目，或使用“我们之前”“这个项目”“这套方案”等私有指代时，必须先检索再作答，不得跳过检索直接凭通识回答；先用哪个知识工具由下面的分类决定，默认入口是 ${semanticTool}。没有证据时不得用通识补造私人事实。`,
    `- 知识库优先通识：问题虽然可以用通识回答，但在解释某个概念的结构、原理、机制、方法、比较或实践，并且下方知识概览出现相关标题时，先调用 ${semanticTool}，优先回答用户保存的版本。`,
    '- 直接回答：闲聊、简单计算、纯创作、翻译/改写用户已经完整提供的文本，或用户明确要求不要使用笔记时，不调用知识工具。知识概览没有相关标题且问题没有任何私有指代时，明确的普通通识问题也可以直接回答。',
  ]
  if (exactTool) {
    rules.push(`- 精确核实：明确字符串、文件名、函数名、配置键、数字或原话是否出现时，优先调用 ${exactTool}；它一次扫完全部范围并给出精确 total，语义 top-k 不能证明不存在。`)
    rules.push(`- 先定位再深挖：问题里带有判别力强的死词（标识符、配置键、错误码、函数名、专有名词、原句引用）时，可以先用 ${exactTool} 摸清它出现在哪几篇，再把命中的 noteId 作为 ${semanticTool} 的范围过滤器做定向检索。只在存在这类死词时才走这条路；概念性问题没有可靠的字面锚点，直接用 ${semanticTool}，不要先猜一个词去扫。`)
  } else {
    rules.push('- 精确核实：当前没有精确扫描工具时，可以查找相关候选，但语义 top-k 不能证明全库不存在。')
  }
  if (listTool) {
    rules.push(`- 集合问题：询问全部文档、文档数量或标题列表时使用 ${listTool}；完成分页前不能声称“全部”。`)
  } else {
    rules.push('- 集合问题：当前没有文档枚举工具时，不得用语义 top-k 冒充全部文档或精确数量。')
  }
  rules.push('- 写入问题：用户已完整提供新笔记材料时无需先检索；追加、修改或基于既有笔记整理时，必须先取得真实目标和证据。')
  rules.push('</routing_policy>')

  const profile = [
    '<knowledge_profile>',
    `当前知识库文档数：${knowledgeCatalog.length}。`,
    ...(matchedTitles.length
      ? [
        '与当前问题存在字面主题信号的标题（仅用于决定是否值得检索，不是回答证据）：',
        ...matchedTitles.map((title) => `- ${title}`),
      ]
      : ['当前目录标题没有检出可靠的字面主题信号；这不是知识库不存在相关内容的证明。']),
    '</knowledge_profile>',
  ]

  const examples = [
    '<routing_examples>',
    '用户：“把‘请尽快回复’改得更礼貌。” → 直接改写，不调用知识工具。',
    '用户：“用一句话解释 JavaScript 闭包。”且知识概览没有相关标题 → 作为明确普通通识直接回答。',
    `用户：“Transformer 具体由什么构成？”且知识概览出现 Transformer 相关标题 → 调用 ${semanticTool}，不要只凭模型记忆回答。`,
    `用户：“我们为什么选择现在的检索架构？” → 调用 ${semanticTool}，因为答案依赖项目历史。`,
  ]
  if (exactTool) {
    examples.push(`用户：“笔记里有没有出现 CACHE_PREFIX_V2？” → 优先调用 ${exactTool}。`)
  } else if (listTool) {
    examples.push(`用户：“列出我的全部笔记标题。” → 调用 ${listTool} 并完成分页。`)
  }
  examples.push('</routing_examples>')

  return [...rules, '', ...profile, '', ...examples].join('\n')
}
