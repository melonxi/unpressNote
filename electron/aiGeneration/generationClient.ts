import { randomUUID } from 'node:crypto'
import { mapModelOptions, normalizeUsage, type AiSdkModelOptions, type NormalizedUsage } from './modelOptions'
import { createLanguageModel, type GenerationProfile, type GenerationProfileConfig, type GenerationProviders } from './profileAdapters'
import { validateFinalAnswer, type FinalAnswerValidation } from './finalAnswerGuard'

type RecordValue = Record<string, unknown>
type ToolEventHandler = (value: unknown) => void | Promise<void>
type TokenHandler = (token: string) => void | Promise<void>

interface ToolDefinition extends RecordValue {
  execute?: (args: RecordValue) => unknown | Promise<unknown>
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
}

type FinalGuardProvider = () => FinalGuard | Promise<FinalGuard>

interface AiResponse extends RecordValue {
  messages?: unknown
}

interface StreamTextResult {
  textStream: AsyncIterable<string> | Iterable<string>
  usage?: PromiseLike<unknown> | unknown
  finishReason?: PromiseLike<unknown> | unknown
  response?: PromiseLike<AiResponse | null> | AiResponse | null
}

interface StreamTextOptions extends RecordValue {
  model: unknown
  messages: unknown[]
  tools?: ToolMap
  stopWhen?: unknown
  abortSignal?: AbortSignal | null
  allowSystemInMessages: boolean
  onStepFinish?: (event: StepFinishEvent) => void | Promise<void>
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
  finishReason: unknown | null
  provider: GenerationProfileConfig['interfaceType']
  model: unknown
  guardOutcome?: FinalAnswerValidation
}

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
  onToolCall?: ToolEventHandler
  onToolResult?: ToolEventHandler
  tools?: ToolMap | null
  stopWhen?: unknown
  hardFallbackEnabled?: boolean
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

async function loadAi(ai: AiModule | null | undefined): Promise<AiModule> {
  if (ai) return ai
  return await import('ai') as unknown as AiModule
}

function buildResult({
  text,
  usage,
  finishReason,
  config,
}: {
  text: string
  usage: unknown
  finishReason: unknown
  config: GenerationProfileConfig
}): GenerationResult {
  return {
    text,
    usage: normalizeUsage(asRecord(usage)),
    finishReason: finishReason ?? null,
    provider: config.interfaceType,
    model: config.model,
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
  onToolCall = undefined,
  onToolResult = undefined,
  tools = null,
  stopWhen = undefined,
  hardFallbackEnabled = false,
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
    ...modelOptionOverrides
  } = options

  const finalGuardProvider = typeof appFinalGuard === 'function' ? appFinalGuard as FinalGuardProvider : null
  const finalGuard = asFinalGuard(appFinalGuard)
  const guardBuffering = Boolean(finalGuardProvider || finalGuard?.enforce)

  const readNote = resolvedTools.readNote
  const canHardFallback = hardFallbackEnabled && hasTools && typeof readNote?.execute === 'function'

  // 硬兜底状态：一旦某个 searchNotes 结果带回 readHint.requiresRead，就把随后
  // 生成的正文暂存而不直接推给调用方，直到确认模型自己调用了 readNote（此时立即
  // 补发暂存文本）——或者整个多步循环在没有调用 readNote 的情况下结束，此时由
  // harness 直接执行 readNote 并另起一次续接调用，暂存的草稿整段丢弃。
  // 未开启硬兜底时 pendingReadHint 永远不会被置位，行为与旧版完全一致。
  let pendingReadHint: { noteId: string } | null = null
  let buffering = false
  let bufferedText = ''

  async function flushBuffered(): Promise<void> {
    if (!bufferedText) return
    const flushed = bufferedText
    bufferedText = ''
    await onToken?.(flushed)
  }

  // `pendingReadHint` is updated from the AI SDK step callback. Read it through
  // a function so TypeScript does not incorrectly assume callback-only writes
  // cannot happen before the stream finishes.
  function getPendingReadHint(): { noteId: string } | null {
    return pendingReadHint
  }

  const stream = aiModule.streamText({
    model,
    messages,
    ...(hasTools ? { tools: resolvedTools } : {}),
    ...(resolvedStopWhen !== undefined ? { stopWhen: resolvedStopWhen } : {}),
    abortSignal: signal,
    allowSystemInMessages: true,
    ...(hasTools
      ? {
        onStepFinish: async ({ toolCalls = [], toolResults = [] }: StepFinishEvent) => {
          const calls = asToolCalls(toolCalls)
          const results = asToolResults(toolResults)
          for (const call of calls) {
            try {
              await onToolCall?.(call)
            } catch (error) {
              console.warn('[streamChatCompletion] onToolCall handler threw:', errorMessage(error))
            }
          }
          for (const result of results) {
            try {
              await onToolResult?.(result)
            } catch (error) {
              console.warn('[streamChatCompletion] onToolResult handler threw:', errorMessage(error))
            }
            const output = asRecord(result.output)
            const readHint = asRecord(output.readHint)
            if (
              canHardFallback
              && ['searchNotes', 'searchKnowledge'].includes(String(result.toolName || ''))
              && readHint.requiresRead === true
              && typeof readHint.noteId === 'string'
            ) {
              pendingReadHint = { noteId: readHint.noteId }
              buffering = true
            }
          }
          if (pendingReadHint && calls.some((call) => call.toolName === 'readNote')) {
            pendingReadHint = null
            buffering = false
            await flushBuffered()
          }
        },
      }
      : {}),
    ...mapModelOptions(profile.modelOptions, modelOptionOverrides),
  })

  let text = ''
  let aborted = false

  for await (const token of stream.textStream) {
    if (signal?.aborted) {
      aborted = true
      break
    }

    text += token
    if (buffering || guardBuffering) {
      bufferedText += token
    } else {
      await onToken?.(token)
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

  const fallbackHint = getPendingReadHint()
  if (!aborted && fallbackHint && readNote?.execute) {
    try {
      const forcedArgs = { noteId: fallbackHint.noteId }
      const forcedResult = await readNote.execute(forcedArgs)
      const toolCallId = `hard-fallback-${randomUUID()}`
      await onToolCall?.({ toolCallId, toolName: 'readNote', args: forcedArgs })
      await onToolResult?.({ toolCallId, toolName: 'readNote', output: forcedResult })

      const priorResponse = await Promise.resolve(stream.response).catch(() => null)
      const priorMessages = Array.isArray(priorResponse?.messages) ? priorResponse.messages : []
      const followUpMessages = [
        ...messages,
        ...priorMessages,
        { role: 'assistant', content: [{ type: 'tool-call', toolCallId, toolName: 'readNote', input: forcedArgs }] },
        { role: 'tool', content: [{ type: 'tool-result', toolCallId, toolName: 'readNote', output: { type: 'json', value: forcedResult } }] },
      ]

      const followUpStream = aiModule.streamText({
        model,
        messages: followUpMessages,
        ...(hasTools ? { tools: resolvedTools } : {}),
        ...(resolvedStopWhen !== undefined ? { stopWhen: resolvedStopWhen } : {}),
        abortSignal: signal,
        allowSystemInMessages: true,
        ...mapModelOptions(profile.modelOptions, modelOptionOverrides),
      })

      text = ''
      bufferedText = ''
      pendingReadHint = null
      buffering = false
      for await (const token of followUpStream.textStream) {
        if (signal?.aborted) {
          aborted = true
          break
        }
        text += token
        if (guardBuffering) bufferedText += token
        else await onToken?.(token)
      }

      usage = await Promise.resolve(followUpStream.usage).catch(() => null)
      finishReason = aborted
        ? 'abort'
        : await Promise.resolve(followUpStream.finishReason).catch(() => null)
    } catch (error) {
      console.warn('[streamChatCompletion] readNote hard fallback failed:', errorMessage(error))
      // text 已在主循环里完整累积（buffering 只影响是否实时推给调用方，不影响
      // text 变量本身），这里只需要把没推送过的部分补发给调用方。
      if (!guardBuffering) await flushBuffered()
    }
  } else if (!guardBuffering) {
    await flushBuffered()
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
  if (!aborted && resolvedFinalGuard) {
    const evidenceState = asRecord(resolvedFinalGuard.evidenceState)
    guardOutcome = validateFinalAnswer({
      answer: text,
      evidenceState: {
        answerPolicy: evidenceState.answerPolicy,
        completeness: evidenceState.completeness && typeof evidenceState.completeness === 'object'
          ? asRecord(evidenceState.completeness)
          : null,
      },
      citationIds: resolvedFinalGuard.citationIds,
    })
    if (guardOutcome.action === 'safe_replace') {
      text = guardOutcome.safeAnswer || text
    }
  }
  if (!aborted && guardBuffering) {
    bufferedText = ''
    await onToken?.(text)
  }

  const result = buildResult({
    text,
    usage,
    finishReason,
    config,
  })
  return guardOutcome ? { ...result, guardOutcome } : result
}
