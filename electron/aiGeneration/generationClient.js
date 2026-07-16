const { mapModelOptions, normalizeUsage } = require('./modelOptions')
const { createLanguageModel } = require('./profileAdapters')

async function loadAi(ai) {
  if (ai) {
    return ai
  }

  return import('ai')
}

function buildResult({ text, usage, finishReason, config }) {
  return {
    text,
    usage: normalizeUsage(usage),
    finishReason: finishReason ?? null,
    provider: config.interfaceType,
    model: config.model,
  }
}

async function generateChatCompletion({
  profile,
  messages,
  options = {},
  signal,
  ai,
  providers,
}) {
  const { generateText } = await loadAi(ai)
  const { model, config } = await createLanguageModel(profile, providers)

  const result = await generateText({
    model,
    messages,
    abortSignal: signal,
    allowSystemInMessages: true,
    ...mapModelOptions(profile.modelOptions, options),
  })

  return buildResult({
    text: result.text || '',
    usage: result.usage,
    finishReason: result.finishReason,
    config,
  })
}

async function streamChatCompletion({
  profile,
  messages,
  options = {},
  signal,
  onToken,
  onToolCall,
  onToolResult,
  tools,
  stopWhen,
  ai,
  providers,
}) {
  const aiModule = await loadAi(ai)
  const { streamText } = aiModule
  const { model, config } = await createLanguageModel(profile, providers)

  const hasTools = tools && Object.keys(tools).length > 0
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
    ...modelOptionOverrides
  } = options

  const stream = streamText({
    model,
    messages,
    tools: hasTools ? tools : undefined,
    stopWhen: resolvedStopWhen,
    abortSignal: signal,
    allowSystemInMessages: true,
    onStepFinish: hasTools
      ? async ({ toolCalls = [], toolResults = [] }) => {
        for (const call of toolCalls) {
          try {
            await onToolCall?.(call)
          } catch (error) {
            console.warn('[streamChatCompletion] onToolCall handler threw:', error?.message)
          }
        }
        for (const result of toolResults) {
          try {
            await onToolResult?.(result)
          } catch (error) {
            console.warn('[streamChatCompletion] onToolResult handler threw:', error?.message)
          }
        }
      }
      : undefined,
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
    await onToken?.(token)

    if (signal?.aborted) {
      aborted = true
      break
    }
  }

  const usage = await Promise.resolve(stream.usage).catch(() => null)
  const finishReason = aborted
    ? 'abort'
    : await Promise.resolve(stream.finishReason).catch(() => null)

  return buildResult({
    text,
    usage,
    finishReason,
    config,
  })
}

module.exports = {
  generateChatCompletion,
  streamChatCompletion,
}
