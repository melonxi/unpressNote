export type GenerationInterfaceType = 'openaiCompatible' | 'anthropic'

interface GenerationProviderConfig {
  model?: unknown
  baseURL?: unknown
  apiKey?: unknown
}

export interface GenerationProfile {
  interfaceType?: unknown
  provider?: unknown
  openai?: GenerationProviderConfig
  openaiCompatible?: GenerationProviderConfig
  anthropic?: GenerationProviderConfig
  modelOptions?: Record<string, unknown> | null
}

export interface GenerationProfileConfig {
  interfaceType: GenerationInterfaceType
  provider: string
  model: unknown
  baseURL: unknown
  apiKey: unknown
}

interface OpenAICompatibleProvider {
  chatModel(model: unknown): unknown
}

interface CreateOpenAICompatible {
  (options: { name: string; apiKey: unknown; baseURL: unknown }): OpenAICompatibleProvider
}

interface CreateAnthropic {
  (options: { apiKey: unknown; baseURL?: unknown }): (model: unknown) => unknown
}

export interface GenerationProviders {
  createOpenAICompatible?: CreateOpenAICompatible
  createAnthropic?: CreateAnthropic
}

export interface CreatedLanguageModel {
  model: unknown
  config: GenerationProfileConfig
}

function requireField(value: unknown, message: string): void {
  if (value === undefined || value === null || value === '') {
    throw new Error(message)
  }
}

export function getGenerationProfileConfig(profile: GenerationProfile | null | undefined): GenerationProfileConfig {
  if (!profile) {
    throw new Error('Generation profile is required')
  }

  if (profile.interfaceType === 'openai') {
    return {
      interfaceType: 'openaiCompatible',
      provider: typeof profile.provider === 'string' && profile.provider ? profile.provider : 'OpenAI',
      model: profile.openai?.model,
      baseURL: profile.openai?.baseURL,
      apiKey: profile.openai?.apiKey,
    }
  }

  if (profile.interfaceType === 'openaiCompatible') {
    return {
      interfaceType: 'openaiCompatible',
      provider: typeof profile.provider === 'string' && profile.provider ? profile.provider : 'OpenAI Compatible',
      model: profile.openaiCompatible?.model,
      baseURL: profile.openaiCompatible?.baseURL,
      apiKey: profile.openaiCompatible?.apiKey,
    }
  }

  if (profile.interfaceType === 'anthropic') {
    return {
      interfaceType: 'anthropic',
      provider: typeof profile.provider === 'string' && profile.provider ? profile.provider : 'Anthropic',
      model: profile.anthropic?.model,
      baseURL: profile.anthropic?.baseURL,
      apiKey: profile.anthropic?.apiKey,
    }
  }

  throw new Error(`Unsupported generation provider: ${String(profile.interfaceType || 'unknown')}`)
}

export function validateGenerationProfile(profile: GenerationProfile | null | undefined): GenerationProfileConfig {
  const config = getGenerationProfileConfig(profile)

  requireField(config.model, `${config.interfaceType} model is required`)
  requireField(config.apiKey, `${config.interfaceType} API key is required`)

  if (config.interfaceType === 'openaiCompatible') {
    requireField(config.baseURL, 'openaiCompatible baseURL is required')
  }

  return config
}

export async function createLanguageModel(
  profile: GenerationProfile | null | undefined,
  providers: GenerationProviders = {},
): Promise<CreatedLanguageModel> {
  const config = validateGenerationProfile(profile)

  if (config.interfaceType === 'openaiCompatible') {
    const imported = await import('@ai-sdk/openai-compatible')
    const createOpenAICompatible = providers.createOpenAICompatible ?? imported.createOpenAICompatible
    // The profile validator ensures these values are present. The provider SDK
    // is an external typed boundary whose model credentials are always strings.
    const apiKey = config.apiKey as string
    const baseURL = config.baseURL as string
    const provider = createOpenAICompatible({
      name: config.provider || 'openai-compatible',
      apiKey,
      baseURL,
    })

    return {
      model: provider.chatModel(config.model as string),
      config,
    }
  }

  const imported = await import('@ai-sdk/anthropic')
  const createAnthropic = providers.createAnthropic ?? imported.createAnthropic
  const apiKey = config.apiKey as string
  const baseURL = config.baseURL as string | undefined
  const provider = createAnthropic({
    apiKey,
    ...(baseURL ? { baseURL } : {}),
  })

  return {
    model: provider(config.model as string),
    config,
  }
}
