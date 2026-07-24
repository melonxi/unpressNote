export interface QueryEmbeddingCacheStats {
  hits: number
  misses: number
  evictions: number
  size: number
}

export interface QueryEmbeddingCache {
  get(key: string): number[] | null
  set(key: string, value: number[]): void
  stats(): QueryEmbeddingCacheStats
  clear(): void
}

export function createQueryEmbeddingCache({ maxEntries = 256 }: { maxEntries?: number } = {}): QueryEmbeddingCache {
  const map = new Map<string, number[]>()
  const stats = { hits: 0, misses: 0, evictions: 0 }

  return {
    get(key) {
      if (!map.has(key)) {
        stats.misses += 1
        return null
      }
      const value = map.get(key)
      if (!value) return null
      map.delete(key)
      map.set(key, value)
      stats.hits += 1
      return value
    },
    set(key, value) {
      if (map.has(key)) map.delete(key)
      map.set(key, value)
      if (map.size > maxEntries) {
        const oldest = map.keys().next().value
        if (oldest !== undefined) map.delete(oldest)
        stats.evictions += 1
      }
    },
    stats() {
      return { ...stats, size: map.size }
    },
    clear() {
      map.clear()
    },
  }
}
