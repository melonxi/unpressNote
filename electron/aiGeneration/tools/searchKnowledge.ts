const { buildSearchNotesTool } = require('./searchNotes')

export const TOOL_DESCRIPTION = [
  'Search the user’s personal notes with semantic retrieval.',
  'This tool performs one bounded retrieval and returns evidenceState.',
  'Use evidenceState and the available tools to decide the next action; it does not perform hidden cross-tool fallback.',
].join(' ')

/**
 * Agentic RAG's primary retrieval adapter. The legacy builder remains an
 * internal compatibility implementation; only this named tool is exposed to
 * the ReAct loop, which retains control over repair choices.
 */
export function buildSearchKnowledgeTool(options: Record<string, unknown> = {}): unknown {
  return buildSearchNotesTool({
    ...options,
    toolName: 'searchKnowledge',
    toolDescription: TOOL_DESCRIPTION,
    allowAutoFallback: false,
  })
}
