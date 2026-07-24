function createQueryEmbeddingCache({ maxEntries = 256 } = {}) {
  const map = new Map()
  const stats = { hits: 0, misses: 0, evictions: 0 }

  return {
    get(key) {
      if (!map.has(key)) {
        stats.misses += 1
        return null
      }
      const v = map.get(key)
      map.delete(key)
      map.set(key, v)
      stats.hits += 1
      return v
    },
    set(key, value) {
      if (map.has(key)) map.delete(key)
      map.set(key, value)
      if (map.size > maxEntries) {
        const oldest = map.keys().next().value
        map.delete(oldest)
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

module.exports = { createQueryEmbeddingCache }
