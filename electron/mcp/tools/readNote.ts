type ReadResult = Record<string, unknown>

interface RetrievalService {
  read(args: unknown): Promise<ReadResult>
}

export function createReadNoteHandler({ retrievalService }: { retrievalService?: RetrievalService } = {}) {
  if (!retrievalService || typeof retrievalService.read !== 'function') {
    throw new Error('createReadNoteHandler requires retrievalService.read')
  }
  return async (args: unknown): Promise<ReadResult> => retrievalService.read(args)
}
