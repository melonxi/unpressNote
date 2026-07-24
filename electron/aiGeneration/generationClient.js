const { randomUUID } = require('node:crypto')
const { mapModelOptions, normalizeUsage } = require('./modelOptions')
const { createLanguageModel } = require('./profileAdapters')
const { validateFinalAnswer } = require('./finalAnswerGuard')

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
  hardFallbackEnabled = false,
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
    finalGuard: appFinalGuard,
    knowledgeCatalog: _appKnowledgeCatalog,
    ...modelOptionOverrides
  } = options

  const finalGuardProvider = typeof appFinalGuard === 'function' ? appFinalGuard : null
  const finalGuard = appFinalGuard && typeof appFinalGuard === 'object' ? appFinalGuard : null
  const guardBuffering = Boolean(finalGuardProvider || finalGuard?.enforce)

  const canHardFallback = hardFallbackEnabled && hasTools && typeof tools.readNote?.execute === 'function'

  // 硬兜底状态：一旦某个 searchNotes 结果带回 readHint.requiresRead，就把随后
  // 生成的正文暂存而不直接推给调用方，直到确认模型自己调用了 readNote（此时立即
  // 补发暂存文本）——或者整个多步循环在没有调用 readNote 的情况下结束，此时由
  // harness 直接执行 readNote 并另起一次续接调用，暂存的草稿整段丢弃。
  // 未开启硬兜底时 pendingReadHint 永远不会被置位，行为与旧版完全一致。
  let pendingReadHint = null
  let buffering = false
  let bufferedText = ''

  async function flushBuffered() {
    if (!bufferedText) return
    const flushed = bufferedText
    bufferedText = ''
    await onToken?.(flushed)
  }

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
          if (
            canHardFallback
            && ['searchNotes', 'searchKnowledge'].includes(result?.toolName)
            && result?.output?.readHint?.requiresRead
          ) {
            pendingReadHint = result.output.readHint
            buffering = true
          }
        }
        if (pendingReadHint && toolCalls.some((call) => call?.toolName === 'readNote')) {
          pendingReadHint = null
          buffering = false
          await flushBuffered()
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

  if (!aborted && pendingReadHint) {
    try {
      const forcedArgs = { noteId: pendingReadHint.noteId }
      const forcedResult = await tools.readNote.execute(forcedArgs)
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

      const followUpStream = streamText({
        model,
        messages: followUpMessages,
        tools: hasTools ? tools : undefined,
        stopWhen: resolvedStopWhen,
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
      console.warn('[streamChatCompletion] readNote hard fallback failed:', error?.message)
      // text 已在主循环里完整累积（buffering 只影响是否实时推给调用方，不影响
      // text 变量本身），这里只需要把没推送过的部分补发给调用方。
      if (!guardBuffering) await flushBuffered()
    }
  } else if (!guardBuffering) {
    await flushBuffered()
  }

  let guardOutcome = null
  let resolvedFinalGuard = finalGuard
  if (!aborted && finalGuardProvider) {
    try {
      resolvedFinalGuard = await finalGuardProvider()
    } catch (error) {
      console.warn('[streamChatCompletion] final guard provider failed:', error?.message)
      resolvedFinalGuard = {
        enforce: true,
        evidenceState: { answerPolicy: 'abstain_no_evidence' },
        citationIds: [],
      }
    }
  }
  if (!aborted && resolvedFinalGuard) {
    guardOutcome = validateFinalAnswer({
      answer: text,
      evidenceState: resolvedFinalGuard.evidenceState,
      citationIds: resolvedFinalGuard.citationIds,
    })
    if (guardOutcome.action === 'safe_replace') {
      text = guardOutcome.safeAnswer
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

module.exports = {
  generateChatCompletion,
  streamChatCompletion,
}
