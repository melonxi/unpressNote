const TOOL_DESCRIPTION = [
  'Search the user’s personal notes (TipTap-stored).',
  'Call this tool whenever the question requires recalling, summarizing, comparing, or quoting',
  'something the user has actually written down. Examples: questions referencing "我之前的笔记",',
  '"我对 X 的总结", "上次记录的", or any concrete topic the user is likely to have notes on.',
  'Do NOT call this tool for chit-chat, generic programming questions, or general world knowledge',
  'unrelated to the user’s notes.',
  'You may call this tool multiple times with different queries when the first call returns',
  'insufficient or off-topic evidence.',
].join(' ')

function buildSearchNotesTool({
  tool,
  z,
  ragVector,
  getHistory = () => [],
  generate,
  standaloneQuery,
  expandQuery,
  toEvidenceList,
  noteIdHint = null,
  getNoteTitle = () => 'Unknown Note',
  getLastTrace = null,
}) {
  if (typeof tool !== 'function') {
    throw new Error('buildSearchNotesTool requires a `tool` factory from the ai package')
  }
  if (!z) {
    throw new Error('buildSearchNotesTool requires zod (`z`)')
  }
  if (!ragVector || typeof ragVector.performRAG !== 'function') {
    throw new Error('buildSearchNotesTool requires a ragVector with performRAG()')
  }
  if (typeof generate !== 'function') {
    throw new Error('buildSearchNotesTool requires a generate({ messages }) => { text } function')
  }
  if (typeof standaloneQuery !== 'function' || typeof expandQuery !== 'function') {
    throw new Error('buildSearchNotesTool requires standaloneQuery and expandQuery functions')
  }
  if (typeof toEvidenceList !== 'function') {
    throw new Error('buildSearchNotesTool requires toEvidenceList function')
  }

  const inputSchema = z.object({
    query: z.string().min(1).describe('A standalone search query in the user’s language.'),
    k: z.number().int().min(1).max(10).optional().describe('How many evidence chunks to return. Default 5.'),
    noteId: z.string().optional().describe('Restrict search to a specific note by id. Usually omit.'),
  })

  let globalCitationCounter = 0

  return tool({
    description: TOOL_DESCRIPTION,
    inputSchema,
    async execute(args) {
      const query = args?.query
      const k = Number.isInteger(args?.k) && args.k > 0 ? args.k : 5
      const explicitNoteId = typeof args?.noteId === 'string' && args.noteId ? args.noteId : null

      let rewrittenQuery = query
      try {
        const standalone = await standaloneQuery({
          question: query,
          history: getHistory(),
          generate,
        })
        if (standalone && typeof standalone.rewritten === 'string' && standalone.rewritten.trim()) {
          rewrittenQuery = standalone.rewritten.trim()
        }
      } catch (error) {
        console.warn('[searchNotes] standaloneQuery failed, falling back to original query:', error?.message)
      }

      let expandedQueries = [rewrittenQuery]
      try {
        const expansion = await expandQuery({ question: rewrittenQuery, generate })
        if (
          expansion
          && Array.isArray(expansion.queries)
          && expansion.queries.length > 0
        ) {
          expandedQueries = expansion.queries
        }
      } catch (error) {
        console.warn('[searchNotes] expandQuery failed, falling back to single-query:', error?.message)
      }

      const targetNoteId = explicitNoteId ?? noteIdHint ?? null
      const results = await ragVector.performRAG(expandedQueries, k, targetNoteId)
      const localEvidence = toEvidenceList(results, { getNoteTitle })
      const evidence = localEvidence.map((item) => {
        const localId = item.citationId
        const globalId = ++globalCitationCounter
        return { ...item, localId, citationId: globalId }
      })

      let trace = null
      if (typeof getLastTrace === 'function') {
        try {
          trace = getLastTrace() ?? null
        } catch (error) {
          console.warn('[searchNotes] getLastTrace failed:', error?.message)
        }
      }

      return {
        evidence,
        rewrittenQuery,
        expandedQueries,
        noteIdHint: targetNoteId,
        count: evidence.length,
        trace,
      }
    },
  })
}

module.exports = {
  buildSearchNotesTool,
  TOOL_DESCRIPTION,
}
