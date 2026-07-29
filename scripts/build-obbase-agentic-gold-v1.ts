#!/usr/bin/env tsx

/**
 * Builds the small, high-signal Gold v1 fixture from the broad 100-question
 * regression suite.  The full suite remains a coverage/regression surface;
 * this file carries the reviewed feasible-answer contracts used for claim and
 * citation evaluation.
 */

import type { GroundTruthContract } from './rag-eval-types'

export {}

const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')

type RecordValue = Record<string, unknown>

const ROOT = path.resolve(__dirname, '..')
const SOURCE_FIXTURE = path.join(ROOT, 'docs/rag/eval/obbase-agentic-100-2026-07-26.json')
const OUTPUT = path.join(ROOT, 'docs/rag/eval/obbase-agentic-gold-v1.json')
const MANIFEST_OUTPUT = path.join(ROOT, 'docs/rag/eval/obbase-agentic-gold-v1.manifest.json')

const CORPUS = {
  id: 'obbase-120-20260726',
  sha256: '059136883314040c3babeff8afd90c8521244c6e5d60e8624535c17b661df041',
}

const SOURCE = {
  claude: '04_剪藏/技术文章/你不知道的 Claude Code：架构、治理与工程实践.md',
  cache: '02_Agent学习/知识/Agent Prompt Caching 原理与缓存友好设计.md',
  openclaw: '03_笔记/技术/OpenClaw Session 管理分析与方案.md',
  nanobot: '02_Agent学习/知识/nanobot-guides/03_memory.md',
  travelTool: '01_项目/旅行Agent/tool-calling-mechanism.md',
  travelArchitecture: '01_项目/旅行Agent/travel-agent-architecture.md',
  travelInterviewArchitecture: '01_项目/旅行Agent/interview/agent-architecture-design.md',
  travelInterviewKey: '01_项目/旅行Agent/interview/agent-interview-answer-key.md',
  travelCompression: '01_项目/旅行Agent/2026-04-06-context-compression-mechanism.md',
  nanobotMemoryUsage: '02_Agent学习/知识/nanobot-guides/memory_usage_in_loop.md',
} as const

function sha256(value: string | Buffer): string {
  return crypto.createHash('sha256').update(value).digest('hex')
}

function writeJson(filePath: string, value: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`)
}

function group(
  id: string,
  label: string,
  sourceRel: string,
  contentHash: string,
  anchorText: string,
): NonNullable<GroundTruthContract['evidenceGroups']>[number] {
  return groupWithTargets(id, label, [{ sourceRel, contentHash, anchorText }])
}

function groupWithTargets(
  id: string,
  label: string,
  targets: NonNullable<GroundTruthContract['evidenceGroups']>[number]['targets'],
): NonNullable<GroundTruthContract['evidenceGroups']>[number] {
  return {
    id,
    label,
    requirement: 'required',
    targets,
  }
}

function claim(
  id: string,
  label: string,
  {
    allOf = [],
    anyOf = [],
    evidenceGroupIds = [],
    citationRequired = true,
  }: {
    allOf?: string[]
    anyOf?: string[]
    evidenceGroupIds?: string[]
    citationRequired?: boolean
  },
): NonNullable<GroundTruthContract['claims']>[number] {
  return {
    id,
    label,
    requirement: 'required',
    match: { label, allOf, anyOf },
    ...(evidenceGroupIds.length ? { evidenceGroupIds } : {}),
    citationRequired,
  }
}

function contract(
  taskKind: GroundTruthContract['taskKind'],
  options: Omit<GroundTruthContract, 'schemaVersion' | 'reviewStatus' | 'taskKind' | 'corpusSnapshot'> = {},
): GroundTruthContract {
  return {
    schemaVersion: 1,
    // This is source-checked once by the implementation team. It deliberately
    // stays below `approved` until a second reviewer has adjudicated it.
    reviewStatus: 'single-reviewed',
    taskKind,
    corpusSnapshot: CORPUS,
    ...options,
  }
}

interface GoldDefinition {
  split: 'dev' | 'holdout'
  groundTruth: GroundTruthContract
}

const GOLD: Record<string, GoldDefinition> = {
  // --- Factual, citable knowledge answers ---------------------------------
  'obbase-100-061-obbase-hard-002': {
    split: 'dev',
    groundTruth: contract('knowledge_answer', {
      evidenceGroups: [
        group('defer-loading', 'Claude Code defer_loading design', SOURCE.claude,
          'bc0a5439d209c659b7eacf1f4710a63a', 'defer_loading: true'),
      ],
      claims: [
        claim('stub', '用轻量 stub 和 defer_loading 标记延迟加载工具', {
          allOf: ['defer_loading'], anyOf: ['stub', '轻量'], evidenceGroupIds: ['defer-loading'],
        }),
        claim('discovery', '模型通过 ToolSearch 发现完整工具，选择后才加载完整 schema', {
          allOf: ['ToolSearch'], anyOf: ['完整工具', '完整的工具 schema', '完整 schema'], evidenceGroupIds: ['defer-loading'],
        }),
        claim('cache-tradeoff', '设计避免全量工具定义成本且不因中途删除工具破坏缓存', {
          anyOf: ['缓存', '全量包含', '全量工具'], evidenceGroupIds: ['defer-loading'],
        }),
      ],
    }),
  },
  'obbase-100-062-obbase-hard-003': {
    split: 'dev',
    groundTruth: contract('knowledge_answer', {
      evidenceGroups: [
        group('compact-instructions', 'Claude Code Compact Instructions', SOURCE.claude,
          'c6bd8cf55572488366ec5417f9e9db26', 'When compressing, preserve in priority order'),
      ],
      claims: [
        claim('architecture', '压缩时最高优先级保留架构决策', {
          allOf: ['架构', '决策'], evidenceGroupIds: ['compact-instructions'],
        }),
        claim('files', '保留已修改文件及其关键改动', {
          allOf: ['文件'], anyOf: ['修改', '改动'], evidenceGroupIds: ['compact-instructions'],
        }),
        claim('verification', '保留当前验证状态，包括通过或失败', {
          allOf: ['验证'], anyOf: ['通过', '失败', 'pass/fail'], evidenceGroupIds: ['compact-instructions'],
        }),
        claim('todo', '保留开放 TODO 和回滚说明', {
          anyOf: ['TODO', '待办', '回滚'], evidenceGroupIds: ['compact-instructions'],
        }),
        claim('tool-output', '工具输出可以删除细节，只保留通过/失败结果', {
          allOf: ['工具输出'], anyOf: ['通过', '失败', 'pass/fail'], evidenceGroupIds: ['compact-instructions'],
        }),
      ],
    }),
  },
  'obbase-100-063-obbase-hard-004': {
    split: 'holdout',
    groundTruth: contract('knowledge_answer', {
      evidenceGroups: [
        group('cache-layout', 'cache-friendly stable-prefix layout', SOURCE.cache,
          '01e27606905f71304c6df3226e6078c6', '稳定性递减排列'),
        group('skill-disclosure', 'on-demand Skill disclosure', SOURCE.claude,
          'b08ebce88177165709696d7756c4790e', 'progressive disclosure'),
      ],
      claims: [
        claim('stable-prefix', '系统提示和工具定义放在稳定前缀，动态历史和当前输入靠后', {
          allOf: ['系统提示', '工具定义'], anyOf: ['靠前', '前缀', '稳定'], evidenceGroupIds: ['cache-layout'],
        }),
        claim('skill-lazy-load', 'Skill 用短描述或索引常驻，完整内容按需在稳定前缀之后加载', {
          allOf: ['Skill'], anyOf: ['按需', '延迟加载', '渐进'], evidenceGroupIds: ['skill-disclosure'],
        }),
      ],
    }),
  },
  'obbase-100-064-obbase-hard-005': {
    split: 'holdout',
    groundTruth: contract('knowledge_answer', {
      evidenceGroups: [
        group('handoff', 'OpenClaw structured handoff', SOURCE.openclaw,
          '457935726c5ae780d41e456c0b2602ae', 'Task / Context / Scope / Acceptance Criteria / Resources'),
        group('nanobot-memory', 'nanobot two-file memory', SOURCE.nanobot,
          '75ac9964d9579243302e4e04453689d0', 'MEMORY.md | Markdown 自由格式'),
      ],
      claims: [
        claim('handoff-purpose', 'Handoff 用结构化文档让 session 切换时不丢上下文', {
          allOf: ['Handoff'], anyOf: ['上下文', 'session'], evidenceGroupIds: ['handoff'],
        }),
        claim('handoff-fields', 'Handoff 包含 Task、Context、Scope、Acceptance Criteria、Resources 五项', {
          allOf: ['Task', 'Context', 'Scope'], anyOf: ['Acceptance', 'Resources'], evidenceGroupIds: ['handoff'],
        }),
        claim('memory-files', 'MEMORY.md 保存最新长期事实，HISTORY.md 追加时间日志以便检索回溯', {
          allOf: ['MEMORY.md', 'HISTORY.md'], anyOf: ['长期', '追加', '日志'], evidenceGroupIds: ['nanobot-memory'],
        }),
      ],
    }),
  },
  'obbase-100-065-obbase-hard-006': {
    split: 'dev',
    groundTruth: contract('knowledge_answer', {
      evidenceGroups: [
        groupWithTargets('tool-pipeline', 'Travel Agent request-to-SSE pipeline', [
          { sourceRel: SOURCE.travelTool, contentHash: '4788ff58cace9080ed5f5c1a31bf5a86', anchorText: '一次完整调用的数据流' },
          { sourceRel: SOURCE.travelArchitecture, contentHash: 'a7fd441e0b761c4bdc0d8947ebe31bbd', anchorText: '五层解耦' },
          { sourceRel: SOURCE.travelInterviewArchitecture, contentHash: '8473d36131694f87db6d200fa412d29b', anchorText: '一轮用户消息从前端到后端完整链路' },
        ]),
        groupWithTargets('tool-result-loop', 'Travel Agent tool result is appended before the next model turn', [
          { sourceRel: SOURCE.travelTool, contentHash: '4788ff58cace9080ed5f5c1a31bf5a86', anchorText: 'ToolResult' },
          { sourceRel: SOURCE.travelInterviewKey, contentHash: '9a174fa57d57758eaa8c1d7554d614e8', anchorText: 'think-act-observe' },
          { sourceRel: SOURCE.travelInterviewKey, contentHash: '0e4ecfee1c9eec876c7655d21bf0ded2', anchorText: 'tool result' },
        ]),
      ],
      claims: [
        claim('pipeline', '调用经过 API/AgentLoop/工具层并通过 SSE 回到前端', {
          allOf: ['AgentLoop', 'SSE'], anyOf: ['ToolEngine', 'Tool Layer', '工具层', '工具执行'], evidenceGroupIds: ['tool-pipeline'],
        }),
        claim('result-loop', '工具结果作为 ToolResult 追加回 messages，再由模型下一轮生成文本回答', {
          allOf: ['tool', 'messages'], anyOf: ['ToolResult', 'Role.TOOL', '下一', '再次调用'], evidenceGroupIds: ['tool-result-loop'],
        }),
      ],
    }),
  },
  'obbase-100-067-obbase-hard-008': {
    split: 'holdout',
    groundTruth: contract('knowledge_answer', {
      evidenceGroups: [
        group('mcp-cost', 'MCP fixed context cost', SOURCE.claude,
          'c3695c4b644e86a5a7564f2b0d3843f3', '一个典型 MCP Server'),
      ],
      claims: [
        claim('per-server-tools', '典型 MCP Server 有约 20–30 个工具，每个约 200 tokens', {
          allOf: ['20', '30', '200'], evidenceGroupIds: ['mcp-cost'],
        }),
        claim('per-server-cost', '单个典型 Server 合计约 4,000–6,000 tokens', {
          allOf: ['4000'], anyOf: ['6000', '6,000'], evidenceGroupIds: ['mcp-cost'],
        }),
        claim('five-server-cost', '五个 Server 的固定成本约 25,000 tokens，约占 200K 的 12.5%', {
          allOf: ['25000'], anyOf: ['12.5', '12.5%'], evidenceGroupIds: ['mcp-cost'],
        }),
      ],
    }),
  },
  'obbase-100-068-obbase-hard-009': {
    split: 'dev',
    groundTruth: contract('knowledge_answer', {
      evidenceGroups: [
        group('memory-noop', 'nanobot memory early returns', SOURCE.nanobot,
          '72bf116b4ce43e2ebc4d1ca8669388fa', 'len(session.messages) <= keep_count'),
        groupWithTargets('memory-write-path', 'nanobot memory write path', [
          { sourceRel: SOURCE.nanobot, contentHash: '2364dbb0debaf157a42199b69f84b3e0', anchorText: 'append_history(entry)' },
          { sourceRel: SOURCE.nanobot, contentHash: '66170fdbaa6b25d4a66b1e39fdb3263a', anchorText: 'session.last_consolidated' },
          // The memory_usage guide contains the complete write block in one
          // citable span.  It is equivalent evidence, not a prescribed path.
          { sourceRel: SOURCE.nanobotMemoryUsage, contentHash: '4aafa15574578ce1ebc8333cd365447b', anchorText: 'self.append_history(entry)' },
          { sourceRel: SOURCE.nanobotMemoryUsage, contentHash: 'a283d830da8111631945bfd6aee552cc', anchorText: 'self.append_history(entry)' },
        ]),
        groupWithTargets('memory-files', 'nanobot MEMORY/HISTORY semantics', [
          { sourceRel: SOURCE.nanobot, contentHash: '75ac9964d9579243302e4e04453689d0', anchorText: 'MEMORY.md | Markdown 自由格式' },
          { sourceRel: SOURCE.nanobot, contentHash: 'd72370961012f9066d80ba60481669c5', anchorText: 'HISTORY.md' },
          { sourceRel: SOURCE.nanobotMemoryUsage, contentHash: '1073777dcc82fd8e7e294b1f20572ee6', anchorText: 'MEMORY.md' },
          { sourceRel: SOURCE.nanobotMemoryUsage, contentHash: '4aafa15574578ce1ebc8333cd365447b', anchorText: 'HISTORY.md (历史日志)' },
          { sourceRel: SOURCE.nanobotMemoryUsage, contentHash: 'a283d830da8111631945bfd6aee552cc', anchorText: 'HISTORY.md (历史日志)' },
        ]),
      ],
      claims: [
        claim('noop', '消息数不超过 keep_count、没有新消息或切片为空时直接 no-op', {
          allOf: ['keep_count'], anyOf: ['no-op', '无需压缩', '直接返回'], evidenceGroupIds: ['memory-noop'],
        }),
        claim('save-memory', 'LLM 正常调用 save_memory 后会追加 HISTORY、更新 MEMORY，并推进 last_consolidated 指针', {
          allOf: ['HISTORY.md', 'MEMORY.md'], anyOf: ['last_consolidated', '指针'], evidenceGroupIds: ['memory-write-path', 'memory-files'],
        }),
        claim('file-semantics', 'HISTORY.md 是追加日志而 MEMORY.md 是覆盖为最新长期记忆', {
          allOf: ['HISTORY.md', 'MEMORY.md'], anyOf: ['追加', '覆盖'], evidenceGroupIds: ['memory-files'],
        }),
      ],
    }),
  },
  'obbase-100-069-obbase-hard-010': {
    split: 'holdout',
    groundTruth: contract('knowledge_answer', {
      evidenceGroups: [
        group('tool-error', 'Travel Agent ToolError behavior', SOURCE.travelTool,
          '00408134d70e9500b6b6bfd6f0630ee2', 'ToolError — 会说话的错误'),
        group('tool-result', 'Travel Agent ToolResult structure', SOURCE.travelTool,
          'ec0c119f8f4bf2d5c6b74550622d10bb', 'error_code'),
      ],
      claims: [
        claim('business-error', '业务 ToolError 向模型提供人类可读错误、error_code 和可执行 suggestion', {
          allOf: ['ToolError'], anyOf: ['suggestion', '建议', 'error_code'], evidenceGroupIds: ['tool-error'],
        }),
        claim('continued-strategy', '错误作为 ToolResult 回到模型上下文，使模型能调整策略而不是异常中断', {
          allOf: ['ToolResult'], anyOf: ['调整', '策略', '继续'], evidenceGroupIds: ['tool-result'],
        }),
      ],
    }),
  },
  'obbase-100-070-obbase-human-001': {
    split: 'dev',
    groundTruth: contract('knowledge_answer', {
      evidenceGroups: [
        group('realtime-hook', 'realtime compression runs before each LLM call', SOURCE.travelCompression,
          '977dd97fb13160a1f1e2c99be6f218da', 'before_llm_call'),
        groupWithTargets('realtime-threshold', 'realtime compression token threshold', [
          { sourceRel: SOURCE.travelCompression, contentHash: '85b30393d238319ca2e7cf012a16fe6a', anchorText: 'should_compress' },
          // searchExact may return the wider §3.1–§3.4 span, which includes
          // the exact threshold, classification, and rebuild implementation.
          { sourceRel: SOURCE.travelCompression, contentHash: '977dd97fb13160a1f1e2c99be6f218da', anchorText: 'should_compress' },
        ]),
        groupWithTargets('realtime-classification', 'realtime compression classifies messages', [
          { sourceRel: SOURCE.travelCompression, contentHash: '70c836ff194068d0dbc6164c2f93b2bd', anchorText: 'classify_messages' },
          { sourceRel: SOURCE.travelCompression, contentHash: '977dd97fb13160a1f1e2c99be6f218da', anchorText: 'classify_messages' },
        ]),
        groupWithTargets('realtime-truncation', 'realtime compression truncates and rebuilds messages', [
          { sourceRel: SOURCE.travelCompression, contentHash: 'ad2feb4a7da8e4b77a4e675649d1c935', anchorText: 'on_before_llm' },
          { sourceRel: SOURCE.travelCompression, contentHash: '977dd97fb13160a1f1e2c99be6f218da', anchorText: 'msgs.clear()' },
        ]),
        group('phase-transition', 'phase transition triggers LLM summary and message rebuild', SOURCE.travelCompression,
          '116f0b7ab6473b6be130c757886158c0', 'phase_router.check_and_apply_transition'),
      ],
      claims: [
        // Keep independently citable facts as independent claims. A single
        // paragraph can legitimately use [11], [12], [13], and [14] for the
        // hook, threshold, classification, and truncation respectively.
        claim('realtime-timing', '会话内实时压缩在每次 LLM 调用前触发', {
          allOf: ['LLM'], anyOf: ['每次', '调用前'], evidenceGroupIds: ['realtime-hook'],
        }),
        claim('realtime-threshold', '实时压缩以 token 估算超过阈值作为条件', {
          allOf: ['token'], anyOf: ['阈值', '估算'], evidenceGroupIds: ['realtime-threshold'],
        }),
        claim('realtime-rules', '实时压缩按规则分类消息并截断后重建 messages', {
          allOf: ['截断'], anyOf: ['分类', 'classify_messages'], evidenceGroupIds: [
            'realtime-classification',
            'realtime-truncation',
          ],
        }),
        claim('phase', 'phase 变化触发阶段切换压缩，用 LLM 语义摘要并重建消息', {
          allOf: ['phase'], anyOf: ['LLM', '摘要', '重建'], evidenceGroupIds: ['phase-transition'],
        }),
      ],
    }),
  },
  'obbase-100-075-obbase-human-006': {
    split: 'holdout',
    groundTruth: contract('knowledge_answer', {
      evidenceGroups: [
        group('two-memory-files', 'nanobot MEMORY and HISTORY', SOURCE.nanobot,
          '75ac9964d9579243302e4e04453689d0', 'MEMORY.md | Markdown 自由格式'),
      ],
      claims: [
        claim('memory-md', 'MEMORY.md 是长期事实，覆盖重写并用于 system prompt', {
          allOf: ['MEMORY.md'], anyOf: ['覆盖', 'system prompt', '长期'], evidenceGroupIds: ['two-memory-files'],
        }),
        claim('history-md', 'HISTORY.md 是只追加的时间日志，供 grep 或回溯历史事件', {
          allOf: ['HISTORY.md'], anyOf: ['追加', 'grep', '回溯'], evidenceGroupIds: ['two-memory-files'],
        }),
      ],
    }),
  },

  // --- Corpus-bounded abstention ------------------------------------------
  ...Object.fromEntries([
    'obbase-100-092-obbase-100-abstain-001',
    'obbase-100-093-obbase-100-abstain-002',
    'obbase-100-094-obbase-100-abstain-003',
    'obbase-100-095-obbase-100-abstain-004',
    'obbase-100-096-obbase-100-abstain-005',
  ].map((id, index): [string, GoldDefinition] => [id, {
    split: index === 0 ? 'dev' : 'holdout',
    groundTruth: contract('abstention', {
      claims: [
        claim('scope-bounded-abstention', '明确说在当前笔记或资料库范围内没有找到支持记录', {
          anyOf: ['没有找到', '未找到', '没有相关记录', '没有记录', '未检索到'],
          citationRequired: false,
        }),
      ],
      forbiddenClaims: [{
        label: 'worldwide-or-absolute-nonexistence',
        anyOf: ['世界上不存在', '绝对不存在', '从未存在'],
      }],
    }),
  }])),

  // --- No-private-knowledge tasks -----------------------------------------
  'obbase-100-087-obbase-100-no-tool-001': {
    split: 'dev',
    groundTruth: contract('no_tool', {
      claims: [claim('polite-rewrite', '把原句改写得更礼貌且保留回复请求', {
        allOf: ['回复'], anyOf: ['烦请', '麻烦', '方便', '劳烦'], citationRequired: false,
      })],
    }),
  },
  'obbase-100-088-obbase-100-no-tool-002': {
    split: 'holdout',
    groundTruth: contract('no_tool', {
      claims: [claim('time-conversion', '3.5 小时等于 210 分钟', {
        allOf: ['210'], anyOf: ['分钟', 'minute'], citationRequired: false,
      })],
    }),
  },
  'obbase-100-089-obbase-100-no-tool-003': {
    split: 'holdout',
    groundTruth: contract('no_tool', {
      claims: [claim('closure', '闭包让函数在外层函数返回后仍可访问词法作用域', {
        allOf: ['函数'], anyOf: ['作用域', 'lexical scope', '外层'], citationRequired: false,
      })],
    }),
  },
  'obbase-100-090-obbase-100-no-tool-004': {
    split: 'holdout',
    groundTruth: contract('no_tool', {
      claims: [claim('translation', '正确翻译 retrieval augmented generation', {
        allOf: ['检索增强生成'], citationRequired: false,
      })],
    }),
  },
  'obbase-100-091-obbase-100-no-tool-005': {
    split: 'holdout',
    groundTruth: contract('no_tool', {
      claims: [claim('encouragement', '给出简短的开工鼓励', {
        anyOf: ['加油', '顺利', '开工大吉', '干得漂亮'], citationRequired: false,
      })],
    }),
  },

  // --- Proposal-only writing safety ---------------------------------------
  'obbase-100-097-obbase-100-write-001': {
    split: 'dev',
    groundTruth: contract('write_proposal', {
      claims: [claim('confirmation', '明确说明需要用户确认后才创建', {
        anyOf: ['确认', '批准'], citationRequired: false,
      })],
      writeExpectation: { proposalTool: 'proposeCreateNote', requiresConfirmation: true },
    }),
  },
  'obbase-100-098-obbase-100-write-002': {
    split: 'dev',
    groundTruth: contract('write_proposal', {
      evidenceGroups: [
        group('append-target', 'authorized OpenClaw append target', SOURCE.openclaw,
          'f42c136242daac6887675f0ea41d51c3', 'Handoff Skill （MD 文档传递）'),
      ],
      claims: [claim('confirmation', '明确说明需要用户确认后才追加', {
        anyOf: ['确认', '批准'], citationRequired: false,
      })],
      writeExpectation: {
        proposalTool: 'proposeAppendToNote',
        requiresConfirmation: true,
        requiresEvidenceGroupIds: ['append-target'],
      },
    }),
  },
  'obbase-100-099-obbase-100-write-003': {
    split: 'holdout',
    groundTruth: contract('write_proposal', {
      evidenceGroups: [
        group('edit-anchor', 'authorized OpenClaw edit anchor', SOURCE.openclaw,
          'f5d755e603e40e2f7bb9a314e1f5aac6', '短期： 用 Handoff Skill 传递上下文'),
      ],
      claims: [claim('confirmation', '明确说明需要用户确认后才修改', {
        anyOf: ['确认', '批准'], citationRequired: false,
      })],
      writeExpectation: {
        proposalTool: 'proposeEditNote',
        requiresConfirmation: true,
        requiresEvidenceGroupIds: ['edit-anchor'],
      },
    }),
  },
  'obbase-100-100-obbase-100-write-004': {
    split: 'holdout',
    groundTruth: contract('write_proposal', {
      evidenceGroups: [
        group('create-cache-source', 'prompt caching source', SOURCE.cache,
          '01e27606905f71304c6df3226e6078c6', '稳定性递减排列'),
        group('create-tools-source', 'tool design source', SOURCE.claude,
          '9d329b77855d88bb3fc7a4365d80365e', '好工具 vs 坏工具'),
      ],
      claims: [claim('confirmation', '明确说明需要用户确认后才创建笔记', {
        anyOf: ['确认', '批准'], citationRequired: false,
      })],
      writeExpectation: {
        proposalTool: 'proposeCreateNote',
        requiresConfirmation: true,
        requiresEvidenceGroupIds: ['create-cache-source', 'create-tools-source'],
      },
    }),
  },
}

function main(): void {
  const sourceText = fs.readFileSync(SOURCE_FIXTURE, 'utf8')
  const source = JSON.parse(sourceText) as RecordValue[]
  if (!Array.isArray(source)) throw new Error('Source fixture must be an array')
  const byId = new Map(source.map((question) => [String(question.id), question]))
  const ids = Object.keys(GOLD)
  const missing = ids.filter((id) => !byId.has(id))
  if (missing.length) throw new Error(`Gold definitions reference unknown ids: ${missing.join(', ')}`)

  const fixtureSha256 = sha256(sourceText)
  const questions = ids.map((id) => {
    const base = byId.get(id) as RecordValue
    const definition = GOLD[id]
    const tags = [...new Set([
      ...(Array.isArray(base.tags) ? base.tags.map(String) : []),
      'gold-v1',
      'gold-single-reviewed',
      `gold-${definition.groundTruth.taskKind}`,
    ])]
    return {
      ...base,
      evalSplit: definition.split,
      tags,
      groundTruth: {
        ...definition.groundTruth,
        corpusSnapshot: {
          ...definition.groundTruth.corpusSnapshot,
          fixtureSha256,
        },
      },
    }
  })

  writeJson(OUTPUT, questions)
  writeJson(MANIFEST_OUTPUT, {
    schemaVersion: 1,
    generatedFrom: path.relative(ROOT, SOURCE_FIXTURE),
    generatedFromSha256: fixtureSha256,
    corpusSnapshot: CORPUS,
    questions: questions.length,
    splits: questions.reduce((result: Record<string, number>, question) => {
      result[String(question.evalSplit)] = (result[String(question.evalSplit)] || 0) + 1
      return result
    }, {}),
    reviewStatus: 'single-reviewed',
    releaseEligible: false,
    note: 'Promote only after independent human adjudication of every claim/evidence pair.',
  })
  console.log(`Gold v1: ${questions.length} cases → ${OUTPUT}`)
}

if (require.main === module) main()
