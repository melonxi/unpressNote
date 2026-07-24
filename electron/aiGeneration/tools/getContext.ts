const { buildReadNoteTool } = require('./readNote')

export const TOOL_DESCRIPTION = [
  'Read authorized note context at outline, section, or paginated full-document granularity.',
  'Use a noteId returned by prior evidence or the current note scope. This tool cannot discover arbitrary notes.',
].join(' ')

export function buildGetContextTool(options: Record<string, unknown> = {}): unknown {
  return buildReadNoteTool({
    ...options,
    toolName: 'getContext',
    toolDescription: TOOL_DESCRIPTION,
  })
}
