const { buildSearchNotesTool } = require('./searchNotes')

const TOOL_DESCRIPTION = [
  'Search the user’s personal notes with semantic retrieval.',
  'This tool performs one bounded retrieval and returns evidenceState.',
  'Use evidenceState and the available tools to decide the next action; it does not perform hidden cross-tool fallback.',
].join(' ')

/**
 * Agentic RAG's primary retrieval adapter. The legacy builder remains an
 * internal compatibility implementation; only this named tool is exposed to
 * the ReAct loop, which retains control over repair choices.
 */
function buildSearchKnowledgeTool(options = {}) {
  return buildSearchNotesTool({
    ...options,
    toolName: 'searchKnowledge',
    toolDescription: TOOL_DESCRIPTION,
    allowAutoFallback: false,
  })
}

module.exports = {
  TOOL_DESCRIPTION,
  buildSearchKnowledgeTool,
}
