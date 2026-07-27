type RecordValue = Record<string, unknown>

export interface ExecutableToolDefinition extends RecordValue {
  execute?: (args: unknown, options?: unknown) => unknown
}

function normalizeFingerprintValue(value: unknown): unknown {
  if (typeof value === 'string') return value.trim().replace(/\s+/g, ' ')
  if (Array.isArray(value)) return value.map(normalizeFingerprintValue)
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(Object.keys(value as RecordValue)
    .sort()
    .filter((key) => (value as RecordValue)[key] !== undefined)
    .map((key) => [key, normalizeFingerprintValue((value as RecordValue)[key])]))
}

export function toolCallFingerprint(toolName: unknown, args: unknown): string {
  return `${String(toolName || '').trim()}:${JSON.stringify(normalizeFingerprintValue(args))}`
}

function markCacheHit(result: unknown): unknown {
  if (!result || typeof result !== 'object' || Array.isArray(result)) return result
  return {
    ...(result as RecordValue),
    requestCache: { hit: true },
  }
}

/**
 * Request-local exact-call cache. Create it once per Agent run; never share it
 * across user turns or conversations.
 */
export function dedupeRequestTools<T extends Record<string, ExecutableToolDefinition>>(
  tools: T,
  toolNames: string[],
): T {
  const cache = new Map<string, Promise<unknown>>()
  const selected = new Set(toolNames)
  const wrapped = Object.fromEntries(Object.entries(tools).map(([toolName, definition]) => {
    if (!selected.has(toolName) || typeof definition?.execute !== 'function') {
      return [toolName, definition]
    }
    const execute = definition.execute.bind(definition)
    return [toolName, {
      ...definition,
      async execute(args: unknown, options?: unknown): Promise<unknown> {
        const fingerprint = toolCallFingerprint(toolName, args)
        const cached = cache.get(fingerprint)
        if (cached) return markCacheHit(await cached)
        const pending = Promise.resolve(execute(args, options))
        cache.set(fingerprint, pending)
        try {
          return await pending
        } catch (error) {
          cache.delete(fingerprint)
          throw error
        }
      },
    }]
  }))
  return wrapped as T
}
