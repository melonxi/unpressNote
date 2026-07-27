import { mapModelOptions, normalizeUsage, type AiSdkModelOptions, type NormalizedUsage } from './modelOptions'
import { createLanguageModel, type GenerationProfile, type GenerationProfileConfig, type GenerationProviders } from './profileAdapters'
import { validateFinalAnswer, validateFinalAnswerCore, type FinalAnswerValidation } from './finalAnswerGuard'

type RecordValue = Record<string, unknown>
type ToolEventHandler = (value: unknown) => void | Promise<void>
type StepEventHandler = (value: StepFinishEvent) => void | Promise<void>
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
  evidence?: unknown
}

type FinalGuardProvider = () => FinalGuard | Promise<FinalGuard>

interface StreamTextResult {
  textStream: AsyncIterable<string> | Iterable<string>
  usage?: PromiseLike<unknown> | unknown
  finishReason?: PromiseLike<unknown> | unknown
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
  /** Defaults to the non-destructive structural guard. `true` enables strict claim rewriting. */
  finalGuardEnabled?: boolean
  onToken?: TokenHandler
  onToolCall?: ToolEventHandler
  onToolResult?: ToolEventHandler
  tools?: ToolMap | null
  stopWhen?: unknown
  prepareStep?: unknown
  activeTools?: string[]
  toolChoice?: unknown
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

async function loadAi(ai: AiModule | null | undefined): Promise<AiModule> {
  if (ai) return ai
  return await import('ai') as AiModule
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
  prepareStep = undefined,
  activeTools = undefined,
  toolChoice = undefined,
  onStepFinish = undefined,
  finalGuardEnabled = process.env.AIDOC_FINAL_ANSWER_GUARD_ENABLED === '1',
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
  const guardBuffering = Boolean(finalGuardProvider || finalGuard?.enforce)

  const stream = aiModule.streamText({
    model,
    messages,
    ...(hasTools ? { tools: resolvedTools } : {}),
    ...(resolvedStopWhen !== undefined ? { stopWhen: resolvedStopWhen } : {}),
    ...(hasTools && prepareStep !== undefined ? { prepareStep } : {}),
    ...(hasTools && activeTools !== undefined ? { activeTools } : {}),
    ...(hasTools && toolChoice !== undefined ? { toolChoice } : {}),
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
          }
          try {
            await onStepFinish?.({ toolCalls: calls, toolResults: results })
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

  for await (const token of stream.textStream) {
    if (signal?.aborted) {
      aborted = true
      break
    }

    text += token
    if (!guardBuffering) {
      await onToken?.(token)
    }

    if (signal?.aborted) {
      aborted = true
      break
    }
  }

  const usage = await Promise.resolve(stream.usage).catch(() => null)
  const finishReason = aborted
    ? 'abort'
    : await Promise.resolve(stream.finishReason).catch(() => null)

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
    const validate = finalGuardEnabled || process.env.AIDOC_FINAL_ANSWER_GUARD_MODE === 'strict'
      ? validateFinalAnswer
      : validateFinalAnswerCore
    guardOutcome = validate({
      answer: text,
      evidenceState: {
        answerPolicy: evidenceState.answerPolicy,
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
    })
    if (guardOutcome.action === 'safe_replace') {
      text = guardOutcome.safeAnswer || text
    }
  }
  if (!aborted && guardBuffering) {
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
