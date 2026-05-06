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
  ai,
  providers,
}) {
  const { streamText } = await loadAi(ai)
  const { model, config } = await createLanguageModel(profile, providers)

  const stream = streamText({
    model,
    messages,
    abortSignal: signal,
    ...mapModelOptions(profile.modelOptions, options),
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
