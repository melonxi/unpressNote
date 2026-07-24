type SearchResult = Record<string, unknown>

interface RetrievalService {
  search(args: unknown): Promise<SearchResult>
}

export function createSearchNotesHandler({ retrievalService }: { retrievalService?: RetrievalService } = {}) {
  if (!retrievalService || typeof retrievalService.search !== 'function') {
    throw new Error('createSearchNotesHandler requires retrievalService.search')
  }
  return async (args: unknown): Promise<SearchResult> => retrievalService.search(args)
}
