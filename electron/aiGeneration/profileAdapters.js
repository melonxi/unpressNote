function requireField(value, message) {
  if (value === undefined || value === null || value === '') {
    throw new Error(message)
  }
}

function getGenerationProfileConfig(profile) {
  if (!profile) {
    throw new Error('Generation profile is required')
  }

  if (profile.interfaceType === 'openai') {
    return {
      interfaceType: 'openaiCompatible',
      provider: profile.provider || 'OpenAI',
      model: profile.openai?.model,
      baseURL: profile.openai?.baseURL,
      apiKey: profile.openai?.apiKey,
    }
  }

  if (profile.interfaceType === 'openaiCompatible') {
    return {
      interfaceType: 'openaiCompatible',
      provider: profile.provider || 'OpenAI Compatible',
      model: profile.openaiCompatible?.model,
      baseURL: profile.openaiCompatible?.baseURL,
      apiKey: profile.openaiCompatible?.apiKey,
    }
  }

  if (profile.interfaceType === 'anthropic') {
    return {
      interfaceType: 'anthropic',
      provider: profile.provider || 'Anthropic',
      model: profile.anthropic?.model,
      baseURL: profile.anthropic?.baseURL,
      apiKey: profile.anthropic?.apiKey,
    }
  }

  throw new Error(`Unsupported generation provider: ${profile.interfaceType || 'unknown'}`)
}

function validateGenerationProfile(profile) {
  const config = getGenerationProfileConfig(profile)

  requireField(config.model, `${config.interfaceType} model is required`)
  requireField(config.apiKey, `${config.interfaceType} API key is required`)

  if (config.interfaceType === 'openaiCompatible') {
    requireField(config.baseURL, 'openaiCompatible baseURL is required')
  }

  return config
}

async function createLanguageModel(profile, providers = {}) {
  const config = validateGenerationProfile(profile)

  if (config.interfaceType === 'openaiCompatible') {
    const createOpenAICompatible = providers.createOpenAICompatible
      ?? (await import('@ai-sdk/openai-compatible')).createOpenAICompatible
    const provider = createOpenAICompatible({
      name: config.provider || 'openai-compatible',
      apiKey: config.apiKey,
      baseURL: config.baseURL,
    })

    return {
      model: provider.chatModel(config.model),
      config,
    }
  }

  const createAnthropic = providers.createAnthropic
    ?? (await import('@ai-sdk/anthropic')).createAnthropic
  const provider = createAnthropic({
    apiKey: config.apiKey,
    baseURL: config.baseURL || undefined,
  })

  return {
    model: provider(config.model),
    config,
  }
}

module.exports = {
  createLanguageModel,
  getGenerationProfileConfig,
  validateGenerationProfile,
}
