import type { TextStreamPart, ToolSet } from 'ai'

import { mapModelOptions, normalizeUsage, type AiSdkModelOptions, type NormalizedUsage } from './modelOptions'
import { createLanguageModel, type GenerationProfile, type GenerationProfileConfig, type GenerationProviders } from './profileAdapters'
import { validateFinalAnswer, type FinalAnswerGuardMode, type FinalAnswerValidation } from './finalAnswerGuard'

type RecordValue = Record<string, unknown>
type ToolEventHandler = (value: unknown) => void | Promise<void>
type StepEventHandler = (value: StepFinishEvent) => void | Promise<void>
type TokenHandler = (token: string) => void | Promise<void>

interface ToolDefinition extends RecordValue {
  execute?: (args: RecordValue, options?: unknown) => unknown | Promise<unknown>
}

type ToolMap = Record<string, ToolDefinition>

interface ToolCall extends RecordValue {
  toolCallId?: unknown
  toolName?: unknown
  args?: unknown
  input?: unknown
}

interface ToolResult extends RecordValue {
  toolCallId?: unknown
  toolName?: unknown
  output?: unknown
}

interface StepFinishEvent {
  toolCalls?: unknown
  toolResults?: unknown
}

interface FinalGuard {
  enforce?: unknown
  evidenceState?: unknown
  citationIds?: unknown
  evidence?: unknown
  mode?: FinalAnswerGuardMode
}

type FinalGuardProvider = () => FinalGuard | Promise<FinalGuard>

/*
 * fullStream 而不是 textStream：textStream 只有正文一路，模型的思考过程和
 * 工具调用都看不见。工具调用尤其要紧 —— 从 onStepFinish 拿到的 tool-call 是
 * 整步跑完之后才到的，界面在检索的那几秒里没有任何动静。
 *
 * 分片类型直接借 AI SDK 的，不自己抄一份：字段名抄错（比如把 text 写成
 * delta）时正文会静默变成空串，测试里的假分片又会照着错误假设写，跑绿了也
 * 发现不了。借用真类型能让这种错在编译期就断。
 */
type StreamPart = TextStreamPart<ToolSet>

interface StreamTextResult {
  fullStream: AsyncIterable<StreamPart> | Iterable<StreamPart>
  usage?: PromiseLike<unknown> | unknown
  finishReason?: PromiseLike<unknown> | unknown
  response?: PromiseLike<unknown> | unknown
}

interface StreamTextOptions extends RecordValue {
  model: unknown
  messages: unknown[]
  tools?: ToolMap
  stopWhen?: unknown
  abortSignal?: AbortSignal | null
  allowSystemInMessages: boolean
  onStepFinish?: (event: StepFinishEvent) => void | Promise<void>
  prepareStep?: unknown
  activeTools?: string[]
  toolChoice?: unknown
}

interface GenerateTextResult {
  text?: unknown
  usage?: unknown
  finishReason?: unknown
}

interface AiModule {
  generateText?: (options: StreamTextOptions) => Promise<GenerateTextResult>
  streamText?: (options: StreamTextOptions) => StreamTextResult
  stepCountIs?: (steps: number) => unknown
}

export interface GenerationResult extends RecordValue {
  text: string
  usage: NormalizedUsage
  /** Number of provider/model requests issued to produce this result. */
  modelRequestCount: number
  /** Finish reason from the initial request, before any no-tools finalization. */
  initialFinishReason: unknown | null
  finishReason: unknown | null
  /** Which stage supplied the returned answer after all guard processing. */
  finalAnswerSource: FinalAnswerSource
  provider: GenerationProfileConfig['interfaceType']
  model: unknown
  guardOutcome?: FinalAnswerValidation
  forcedFinalText?: boolean
}

export type FinalAnswerSource =
  | 'initial_stream'
  | 'forced_final_stream'
  | 'guard_amend'
  | 'guard_safe_replace'
  | 'none'

export interface GenerateChatCompletionOptions {
  profile: GenerationProfile
  messages: unknown[]
  options?: AiSdkModelOptions
  signal?: AbortSignal | null
  ai?: AiModule | null
  providers?: GenerationProviders
}

export interface StreamChatCompletionOptions extends GenerateChatCompletionOptions {
  onToken?: TokenHandler
  onReasoningToken?: TokenHandler
  onToolCall?: ToolEventHandler
  onToolResult?: ToolEventHandler
  tools?: ToolMap | null
  stopWhen?: unknown
  prepareStep?: unknown
  activeTools?: string[]
  toolChoice?: unknown
  /**
   * Treat stopWhen as a cap on tool-investigation rounds. If the last round
   * ends in tool calls, make one separate no-tools completion from the SDK's
   * accumulated response messages so a final textual answer is guaranteed.
   */
  forceFinalTextAfterToolCalls?: boolean
  onStepFinish?: StepEventHandler
}

function asRecord(value: unknown): RecordValue {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as RecordValue : {}
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function asToolCalls(value: unknown): ToolCall[] {
  return (Array.isArray(value) ? value : []).map((item) => asRecord(item) as ToolCall)
}

function asToolResults(value: unknown): ToolResult[] {
  return (Array.isArray(value) ? value : []).map((item) => asRecord(item) as ToolResult)
}

function asFinalGuard(value: unknown): FinalGuard | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as FinalGuard : null
}

function toolNotActiveResult(toolName: string): RecordValue {
  return {
    schemaVersion: 3,
    status: 'error',
    data: { coverage: 'none', items: [], complete: true },
    warnings: [],
    limits: { stopReason: 'tool_not_active' },
    error: {
      code: 'TOOL_NOT_ACTIVE',
      message: `工具 ${toolName} 当前未开放；请根据本轮可用工具继续，或直接完成回答。`,
      retryable: false,
      correction: '不要重试当前工具；只使用本轮 activeTools 中的工具。',
    },
  }
}

function enforceActiveToolExecutions({
  tools,
  activeTools,
  prepareStep,
}: {
  tools: ToolMap
  activeTools?: string[]
  prepareStep?: unknown
}): { tools: ToolMap; prepareStep: unknown } {
  if (typeof prepareStep !== 'function') return { tools, prepareStep }

  let currentActiveTools = new Set(Array.isArray(activeTools) ? activeTools : Object.keys(tools))
  const guardedTools = Object.fromEntries(Object.entries(tools).map(([toolName, definition]) => {
    if (typeof definition.execute !== 'function') return [toolName, definition]
    const execute = definition.execute
    return [toolName, {
      ...definition,
      execute: async (args: RecordValue, options?: unknown) => {
        if (!currentActiveTools.has(toolName)) return toolNotActiveResult(toolName)
        return await execute(args, options)
      },
    }]
  }))

  const guardedPrepareStep = async (input: unknown) => {
    const decision = await prepareStep(input)
    const record = asRecord(decision)
    currentActiveTools = new Set(
      Array.isArray(record.activeTools)
        ? record.activeTools.map((name) => String(name))
        : (Array.isArray(activeTools) ? activeTools : Object.keys(tools)),
    )
    return decision
  }

  return { tools: guardedTools, prepareStep: guardedPrepareStep }
}

async function loadAi(ai: AiModule | null | undefined): Promise<AiModule> {
  if (ai) return ai
  return await import('ai') as AiModule
}

function buildResult({
  text,
  usage,
  finishReason,
  initialFinishReason = finishReason,
  modelRequestCount = 1,
  finalAnswerSource = text.trim() ? 'initial_stream' : 'none',
  config,
}: {
  text: string
  usage: unknown
  finishReason: unknown
  initialFinishReason?: unknown
  modelRequestCount?: unknown
  finalAnswerSource?: FinalAnswerSource
  config: GenerationProfileConfig
}): GenerationResult {
  const parsedRequestCount = Number(modelRequestCount)
  return {
    text,
    usage: normalizeUsage(asRecord(usage)),
    modelRequestCount: Number.isInteger(parsedRequestCount) && parsedRequestCount >= 1
      ? parsedRequestCount
      : 1,
    initialFinishReason: initialFinishReason ?? null,
    finishReason: finishReason ?? null,
    finalAnswerSource,
    provider: config.interfaceType,
    model: config.model,
  }
}

function numericUsage(value: unknown): number | null {
  const numeric = Number(value)
  return Number.isFinite(numeric) && numeric >= 0 ? numeric : null
}

function mergeUsage(first: unknown, second: unknown): RecordValue {
  const initial = normalizeUsage(first as never)
  const final = normalizeUsage(second as never)
  const sum = (left: unknown, right: unknown): number | null => {
    const values = [numericUsage(left), numericUsage(right)].filter((value): value is number => value != null)
    return values.length ? values.reduce((total, value) => total + value, 0) : null
  }
  return {
    inputTokens: sum(initial.promptTokens, final.promptTokens),
    outputTokens: sum(initial.completionTokens, final.completionTokens),
    totalTokens: sum(initial.totalTokens, final.totalTokens),
    raw: { toolLoop: initial.raw, finalText: final.raw },
  }
}

export async function generateChatCompletion({
  profile,
  messages,
  options = {},
  signal = null,
  ai = null,
  providers = {},
}: GenerateChatCompletionOptions): Promise<GenerationResult> {
  const aiModule = await loadAi(ai)
  if (typeof aiModule.generateText !== 'function') {
    throw new Error('AI module does not provide generateText')
  }
  const { model, config } = await createLanguageModel(profile, providers)

  const result = await aiModule.generateText({
    model,
    messages,
    abortSignal: signal,
    allowSystemInMessages: true,
    ...mapModelOptions(profile.modelOptions, options),
  })

  return buildResult({
    text: typeof result.text === 'string' ? result.text : '',
    usage: result.usage,
    finishReason: result.finishReason,
    config,
  })
}

export async function streamChatCompletion({
  profile,
  messages,
  options = {},
  signal = null,
  onToken = undefined,
  onReasoningToken = undefined,
  onToolCall = undefined,
  onToolResult = undefined,
  tools = null,
  stopWhen = undefined,
  prepareStep = undefined,
  activeTools = undefined,
  toolChoice = undefined,
  forceFinalTextAfterToolCalls = false,
  onStepFinish = undefined,
  ai = null,
  providers = {},
}: StreamChatCompletionOptions): Promise<GenerationResult> {
  const aiModule = await loadAi(ai)
  if (typeof aiModule.streamText !== 'function') {
    throw new Error('AI module does not provide streamText')
  }
  const { model, config } = await createLanguageModel(profile, providers)

  const hasTools = Boolean(tools && Object.keys(tools).length > 0)
  const resolvedTools = tools ?? {}
  const resolvedStopWhen = hasTools
    ? stopWhen ?? (typeof aiModule.stepCountIs === 'function' ? aiModule.stepCountIs(4) : undefined)
    : undefined

  // 渲染进程传来的 options 混有 app 层字段（tools 名称数组 / maxSteps / noteId），
  // 它们不是模型参数。尤其 options.tools（如 ['searchNotes']）若被 spread 进
  // streamText，会覆盖上面真正的 tools 对象——数组的索引会被当成工具名（"0"/"1"），
  // 模型收到无 schema、无 execute 的假工具，调用后永远等不到结果。必须剥离。
  const {
    tools: _appToolNames,
    maxSteps: _appMaxSteps,
    noteId: _appNoteId,
    finalGuard: appFinalGuard,
    knowledgeCatalog: _appKnowledgeCatalog,
    agenticContractVersion: _appAgenticContractVersion,
    routingContractVersion: _appRoutingContractVersion,
    ...modelOptionOverrides
  } = options

  const finalGuardDisabled = process.env.AIDOC_FINAL_ANSWER_GUARD_MODE === 'off'
  const finalGuardProvider = !finalGuardDisabled && typeof appFinalGuard === 'function'
    ? appFinalGuard as FinalGuardProvider
    : null
  const finalGuard = !finalGuardDisabled ? asFinalGuard(appFinalGuard) : null
  const guardedToolLoop = enforceActiveToolExecutions({
    tools: resolvedTools,
    activeTools,
    prepareStep,
  })

  const stream = aiModule.streamText({
    model,
    messages,
    ...(hasTools ? { tools: guardedToolLoop.tools } : {}),
    ...(resolvedStopWhen !== undefined ? { stopWhen: resolvedStopWhen } : {}),
    ...(hasTools && prepareStep !== undefined ? { prepareStep: guardedToolLoop.prepareStep } : {}),
    ...(hasTools && activeTools !== undefined ? { activeTools } : {}),
    ...(hasTools && toolChoice !== undefined ? { toolChoice } : {}),
    abortSignal: signal,
    allowSystemInMessages: true,
    ...(hasTools
      ? {
        onStepFinish: async ({ toolCalls = [], toolResults = [] }: StepFinishEvent) => {
          try {
            await onStepFinish?.({
              toolCalls: asToolCalls(toolCalls),
              toolResults: asToolResults(toolResults),
            })
          } catch (error) {
            console.warn('[streamChatCompletion] onStepFinish handler threw:', errorMessage(error))
          }
        },
      }
      : {}),
    ...mapModelOptions(profile.modelOptions, modelOptionOverrides),
  })

  let text = ''
  let aborted = false

  /*
   * onToken 一律边生成边发。配了 finalGuard 时曾经全程压着不发、等守卫判完再
   * 一次性吐出来，代价是 Agent 回答完全没有流式，用户要对着空白等一整段生成。
   *
   * 守卫仍然可能整段改写回答，所以流出去的 token 只是过程稿：改写发生时以
   * 返回值 result.text 为准，调用方必须用它覆盖已经拼出来的内容，不能只靠
   * onToken 累加。docChatStore 结束时会做这次覆盖。
   */
  const dispatch = async (name: string, handler: ToolEventHandler | undefined, part: StreamPart): Promise<void> => {
    try {
      await handler?.(part)
    } catch (error) {
      console.warn(`[streamChatCompletion] ${name} handler threw:`, errorMessage(error))
    }
  }

  for await (const part of stream.fullStream) {
    if (signal?.aborted) {
      aborted = true
      break
    }

    if (part.type === 'text-delta') {
      text += part.text
      await onToken?.(part.text)
    } else if (part.type === 'reasoning-delta') {
      await onReasoningToken?.(part.text)
    } else if (part.type === 'tool-call') {
      await dispatch('onToolCall', onToolCall, part)
    } else if (part.type === 'tool-result') {
      await dispatch('onToolResult', onToolResult, part)
    }

    if (signal?.aborted) {
      aborted = true
      break
    }
  }

  let usage = await Promise.resolve(stream.usage).catch(() => null)
  let finishReason = aborted
    ? 'abort'
    : await Promise.resolve(stream.finishReason).catch(() => null)
  const initialFinishReason = finishReason
  let forcedFinalText = false
  let modelRequestCount = 1
  let finalAnswerSource: FinalAnswerSource = text.trim() ? 'initial_stream' : 'none'

  /*
   * `stepCountIs` limits model/tool rounds, not raw function calls. A model
   * can use the final permitted round for tools and otherwise has no turn left
   * to write the answer. Do not close tools inside that round: instead, use a
   * separate no-tools completion with the SDK's accumulated assistant/tool
   * messages. This keeps tool selection open during investigation while
   * guaranteeing one final textual response afterwards.
   */
  if (
    forceFinalTextAfterToolCalls
    && hasTools
    && !aborted
    && (finishReason === 'tool-calls' || !text.trim())
  ) {
    const response = await Promise.resolve(stream.response).catch(() => null)
    const responseMessages = Array.isArray(asRecord(response).messages)
      ? asRecord(response).messages as unknown[]
      : []
    // SDK 正常会提供累计的 response.messages；若某个兼容 provider 没有提供，
    // 仍然要用原始对话发出无工具收尾，而不能回退成空答。
    modelRequestCount += 1
    const finalStream = aiModule.streamText({
      model,
      messages: [
        ...messages,
        ...responseMessages,
        {
          role: 'user',
          content: '现在基于以上已完成的工具结果直接给出最终回答。不得调用工具；证据不足时请保守说明无法确认。',
        },
      ],
      abortSignal: signal,
      allowSystemInMessages: true,
      ...mapModelOptions(profile.modelOptions, modelOptionOverrides),
    })
    let finalText = ''
    for await (const part of finalStream.fullStream) {
      if (signal?.aborted) {
        aborted = true
        break
      }
      if (part.type === 'text-delta') {
        finalText += part.text
        await onToken?.(part.text)
      } else if (part.type === 'reasoning-delta') {
        await onReasoningToken?.(part.text)
      }
    }
    const finalUsage = await Promise.resolve(finalStream.usage).catch(() => null)
    const finalFinishReason = aborted
      ? 'abort'
      : await Promise.resolve(finalStream.finishReason).catch(() => null)
    if (!aborted) {
      text = finalText
      usage = mergeUsage(usage, finalUsage)
      finishReason = finalFinishReason
      forcedFinalText = true
      finalAnswerSource = finalText.trim() ? 'forced_final_stream' : 'none'
    }
  }

  let guardOutcome: FinalAnswerValidation | null = null
  let resolvedFinalGuard = finalGuard
  if (!aborted && finalGuardProvider) {
    try {
      resolvedFinalGuard = await finalGuardProvider()
    } catch (error) {
      console.warn('[streamChatCompletion] final guard provider failed:', errorMessage(error))
      resolvedFinalGuard = {
        enforce: true,
        evidenceState: { answerPolicy: 'abstain_no_evidence' },
        citationIds: [],
      }
    }
  }
  if (!aborted && resolvedFinalGuard?.enforce === true) {
    const evidenceState = asRecord(resolvedFinalGuard.evidenceState)
    guardOutcome = validateFinalAnswer({
      answer: text,
      evidenceState: {
        answerPolicy: evidenceState.answerPolicy,
        citationPolicy: evidenceState.citationPolicy,
        completeness: evidenceState.completeness && typeof evidenceState.completeness === 'object'
          ? asRecord(evidenceState.completeness)
          : null,
        freshness: evidenceState.freshness && typeof evidenceState.freshness === 'object'
          ? asRecord(evidenceState.freshness)
          : null,
        budget: evidenceState.budget && typeof evidenceState.budget === 'object'
          ? asRecord(evidenceState.budget)
          : null,
      },
      citationIds: resolvedFinalGuard.citationIds,
      evidence: resolvedFinalGuard.evidence,
      mode: resolvedFinalGuard.mode === 'amend_only' ? 'amend_only' : 'full',
    })
    // 守卫判不合格不再多调一次模型去补引用：补引用是弱模型的兜底，代价是每次
    // 都多花一轮完整生成。amend 就地修补，safe_replace 换成保守答案。
    if (guardOutcome.action !== 'pass') {
      text = guardOutcome.safeAnswer || text
      finalAnswerSource = guardOutcome.action === 'safe_replace'
        ? 'guard_safe_replace'
        : 'guard_amend'
    }
  }

  const result = buildResult({
    text,
    usage,
    finishReason,
    initialFinishReason,
    modelRequestCount,
    finalAnswerSource,
    config,
  })
  return {
    ...result,
    ...(guardOutcome ? { guardOutcome } : {}),
    ...(forcedFinalText ? { forcedFinalText: true } : {}),
  }
}
