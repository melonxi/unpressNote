import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import FlexSearch from 'flexsearch'
import { useNoteStore } from './noteStore'

interface TipTapNode {
  type?: string
  text?: string
  attrs?: Record<string, unknown>
  content?: TipTapNode[]
}

interface SearchableNote {
  id: string
  title: string
  is_trash: boolean
  updated_at: string
}

interface NoteStoreForSearch {
  noteTreeMap: Record<string, SearchableNote>
  getNoteContent(noteId: string): Promise<TipTapNode | null | undefined>
}

export type SearchMatchType = 'title' | 'content' | 'both'

interface SearchMatch {
  id: string
  score: number
  matchType: SearchMatchType
}

export interface NoteIndexSearchResult extends SearchMatch {
  note: SearchableNote | undefined
  preview: string
  position: number | null
  occurrences: number
  heading: string
}

interface SearchOptions {
  limit?: number
}

interface TextSegment {
  text: string
  position: number
  heading: string
}

interface MatchPreview {
  preview: string
  position: number | null
  occurrences: number
  heading: string
}

function nodeSize(node: TipTapNode): number {
  if (node.type === 'text') return node.text?.length ?? 0
  const contentSize = (node.content ?? []).reduce((sum, child) => sum + nodeSize(child), 0)
  return node.type === 'doc' ? contentSize : contentSize + 2
}

function textOf(node: TipTapNode): string {
  if (node.type === 'text') return node.text ?? ''
  return (node.content ?? []).map(textOf).join('')
}

function collectTextSegments(document: TipTapNode | null | undefined): TextSegment[] {
  if (!document?.content) return []

  const segments: TextSegment[] = []
  let currentHeading = ''
  let topLevelPosition = 0

  const walk = (node: TipTapNode, position: number, heading: string): void => {
    if (node.type === 'text') {
      const value = node.text ?? ''
      if (value) segments.push({ text: value, position, heading })
      return
    }

    let childPosition = node.type === 'doc' ? position : position + 1
    for (const child of node.content ?? []) {
      walk(child, childPosition, heading)
      childPosition += nodeSize(child)
    }
  }

  for (const block of document.content) {
    if (block.type === 'heading') currentHeading = textOf(block).trim()
    walk(block, topLevelPosition, currentHeading)
    topLevelPosition += nodeSize(block)
  }

  return segments
}

export function extractSearchableText(document: TipTapNode | null | undefined): string {
  return collectTextSegments(document)
    .map((segment) => segment.text)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function buildMatchPreview(
  document: TipTapNode | null | undefined,
  query: string,
  contextLength = 56,
): MatchPreview {
  const segments = collectTextSegments(document)
  const normalizedQuery = query.trim().toLocaleLowerCase()
  const fallback = segments.map((segment) => segment.text).join(' ').replace(/\s+/g, ' ').trim()

  if (!normalizedQuery) {
    return {
      preview: fallback.slice(0, contextLength * 2),
      position: null,
      occurrences: 0,
      heading: '',
    }
  }

  let occurrences = 0
  let firstMatch: { segment: TextSegment; index: number } | null = null

  for (const segment of segments) {
    const normalizedText = segment.text.toLocaleLowerCase()
    let index = normalizedText.indexOf(normalizedQuery)
    while (index !== -1) {
      occurrences += 1
      if (!firstMatch) firstMatch = { segment, index }
      index = normalizedText.indexOf(normalizedQuery, index + normalizedQuery.length)
    }
  }

  if (!firstMatch) {
    return {
      preview: fallback.length > contextLength * 2 ? `${fallback.slice(0, contextLength * 2)}…` : fallback,
      position: null,
      occurrences: 0,
      heading: '',
    }
  }

  const { segment, index } = firstMatch
  const start = Math.max(0, index - contextLength)
  const end = Math.min(segment.text.length, index + query.length + contextLength)
  const prefix = start > 0 ? '…' : ''
  const suffix = end < segment.text.length ? '…' : ''

  return {
    preview: `${prefix}${segment.text.slice(start, end)}${suffix}`,
    position: segment.position + index,
    occurrences,
    heading: segment.heading,
  }
}

export const useSearchStore = defineStore('search', () => {
  const noteStore = useNoteStore() as NoteStoreForSearch

  const titleIndex = new FlexSearch.Index({
    preset: 'performance',
    tokenize: 'forward',
  })

  const contentIndex = new FlexSearch.Index({
    preset: 'match',
    tokenize: 'full',
  })

  const indexedNotes = ref(new Set<string>())
  const indexingQueue = ref<string[]>([])
  const isIndexing = ref(false)
  const lastContentIndexedTime = ref(new Map<string, string>())

  async function initializeIndex(): Promise<void> {
    Object.values(noteStore.noteTreeMap).forEach((note) => {
      if (!note.is_trash) titleIndex.update(note.id, note.title)
    })
    await scheduleContentIndexing()
  }

  async function scheduleContentIndexing(): Promise<void> {
    const queued = new Set(indexingQueue.value)
    const notesToIndex = Object.values(noteStore.noteTreeMap)
      .filter((note) => {
        if (note.is_trash || queued.has(note.id)) return false
        const lastIndexed = lastContentIndexedTime.value.get(note.id)
        return !lastIndexed || lastIndexed < note.updated_at
      })
      .map((note) => note.id)

    if (notesToIndex.length) indexingQueue.value.push(...notesToIndex)
    await processIndexQueue()
  }

  async function processIndexQueue(): Promise<void> {
    if (isIndexing.value || indexingQueue.value.length === 0) return

    isIndexing.value = true
    const batchSize = 8
    try {
      while (indexingQueue.value.length > 0) {
        const batch = indexingQueue.value.splice(0, batchSize)
        await Promise.all(batch.map(async (noteId) => {
          const note = noteStore.noteTreeMap[noteId]
          if (!note || note.is_trash) {
            titleIndex.remove(noteId)
            contentIndex.remove(noteId)
            indexedNotes.value.delete(noteId)
            lastContentIndexedTime.value.delete(noteId)
            return
          }

          const content = await noteStore.getNoteContent(noteId)
          contentIndex.update(noteId, extractSearchableText(content))
          indexedNotes.value.add(noteId)
          lastContentIndexedTime.value.set(noteId, note.updated_at)
        }))
        await new Promise<void>((resolve) => setTimeout(resolve, 0))
      }
    } finally {
      isIndexing.value = false
    }
  }

  async function search(
    query: string,
    options: SearchOptions = { limit: 20 },
  ): Promise<NoteIndexSearchResult[]> {
    const limit = options.limit ?? 20
    const normalizedQuery = query.trim()
    if (!normalizedQuery) return []

    const results = new Map<string, SearchMatch>()
    const titleResults = titleIndex.search(normalizedQuery, { limit }) as string[]
    titleResults.forEach((id) => {
      results.set(id, { id, score: 1, matchType: 'title' })
    })

    const contentResults = contentIndex.search(normalizedQuery, { limit }) as string[]
    contentResults.forEach((id) => {
      const existing = results.get(id)
      if (existing) {
        existing.score = 1.5
        existing.matchType = 'both'
      } else {
        results.set(id, { id, score: 0.72, matchType: 'content' })
      }
    })

    void scheduleContentIndexing()

    const formatted = await Promise.all(
      Array.from(results.values()).map(async (result): Promise<NoteIndexSearchResult> => {
        const content = await noteStore.getNoteContent(result.id)
        return {
          ...result,
          note: noteStore.noteTreeMap[result.id],
          ...buildMatchPreview(content, normalizedQuery),
        }
      }),
    )

    return formatted
      .filter((result) => result.note && !result.note.is_trash)
      .sort((a, b) => b.score - a.score || (b.note?.updated_at ?? '').localeCompare(a.note?.updated_at ?? ''))
      .slice(0, limit)
  }

  async function handleNoteUpdate(noteId: string, field: string, content: unknown): Promise<void> {
    if (field === 'title') {
      const title = typeof content === 'string' ? content : ''
      if (title) titleIndex.update(noteId, title)
      else titleIndex.remove(noteId)
      return
    }

    if (field === 'content') {
      const document = content as TipTapNode | null | undefined
      const note = noteStore.noteTreeMap[noteId]
      if (!note || note.is_trash || !document) {
        contentIndex.remove(noteId)
        indexedNotes.value.delete(noteId)
        lastContentIndexedTime.value.delete(noteId)
        return
      }
      contentIndex.update(noteId, extractSearchableText(document))
      lastContentIndexedTime.value.set(noteId, note.updated_at)
      indexedNotes.value.add(noteId)
    }
  }

  async function reindexUpdatedNotes(): Promise<void> {
    Object.values(noteStore.noteTreeMap).forEach((note) => {
      if (note.is_trash) {
        titleIndex.remove(note.id)
        contentIndex.remove(note.id)
      } else {
        titleIndex.update(note.id, note.title)
      }
    })
    await scheduleContentIndexing()
  }

  return {
    search,
    initializeIndex,
    handleNoteUpdate,
    reindexUpdatedNotes,
    isIndexing: computed(() => isIndexing.value),
    indexedNoteCount: computed(() => indexedNotes.value.size),
  }
})
