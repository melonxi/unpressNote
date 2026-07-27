const EMPTY_HEADING_PATH_STORAGE_SENTINEL = ''

function asPath(value: unknown): unknown[] {
  if (Array.isArray(value)) return [...value]
  if (value && typeof value !== 'string' && typeof (value as Iterable<unknown>)[Symbol.iterator] === 'function') {
    return Array.from(value as Iterable<unknown>)
  }
  return []
}

/**
 * LanceDB's record-to-Arrow conversion cannot infer a List<Utf8> child type
 * from an all-empty array batch. Keep an invisible one-item representation at
 * rest, and decode it at all retrieval boundaries.
 */
export function encodeHeadingPathForStorage(value: unknown): unknown[] {
  const path = asPath(value)
  return path.length > 0 ? path : [EMPTY_HEADING_PATH_STORAGE_SENTINEL]
}

export function decodeHeadingPathFromStorage(value: unknown): unknown[] {
  const path = asPath(value)
  return path.length === 1 && path[0] === EMPTY_HEADING_PATH_STORAGE_SENTINEL ? [] : path
}
