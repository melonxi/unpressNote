const { buildReadNoteTool } = require('./readNote')

const TOOL_DESCRIPTION = [
  'Read authorized note context at outline, section, or paginated full-document granularity.',
  'Use a noteId returned by prior evidence or the current note scope. This tool cannot discover arbitrary notes.',
].join(' ')

function buildGetContextTool(options = {}) {
  return buildReadNoteTool({
    ...options,
    toolName: 'getContext',
    toolDescription: TOOL_DESCRIPTION,
  })
}

module.exports = {
  TOOL_DESCRIPTION,
  buildGetContextTool,
}
