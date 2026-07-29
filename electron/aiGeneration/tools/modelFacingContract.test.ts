const test = require('node:test')
const assert = require('node:assert/strict')

const {
  TOOL_DESCRIPTION: searchKnowledgeDescription,
  V3_TOOL_DESCRIPTION: searchKnowledgeV3Description,
} = require('./searchKnowledge')
const {
  TOOL_DESCRIPTION: getContextDescription,
  V3_TOOL_DESCRIPTION: getContextV3Description,
} = require('./getContext')
const {
  TOOL_DESCRIPTION: searchExactDescription,
  V3_TOOL_DESCRIPTION: searchExactV3Description,
} = require('./searchExact')
const {
  TOOL_DESCRIPTION: listDocumentsDescription,
  V3_TOOL_DESCRIPTION: listDocumentsV3Description,
} = require('./listDocuments')
const { TOOL_DESCRIPTION: queryNodesDescription } = require('./queryNodes')
const { TOOL_DESCRIPTION: keywordSearchDescription } = require('./keywordSearchNotes')
const { TOOL_DESCRIPTION: createDescription } = require('./proposeCreateNote')
const { TOOL_DESCRIPTION: appendDescription } = require('./proposeAppendToNote')
const { TOOL_DESCRIPTION: editDescription } = require('./proposeEditNote')

const modelFacingDescriptions = {
  searchKnowledge: searchKnowledgeDescription,
  getContext: getContextDescription,
  searchExact: searchExactDescription,
  listDocuments: listDocumentsDescription,
  queryNodes: queryNodesDescription,
  keywordSearchNotes: keywordSearchDescription,
  proposeCreateNote: createDescription,
  proposeAppendToNote: appendDescription,
  proposeEditNote: editDescription,
}

test('production model-facing tool descriptions do not instruct calls to retired tools', () => {
  for (const [toolName, description] of Object.entries(modelFacingDescriptions)) {
    assert.doesNotMatch(
      String(description),
      /\b(?:searchNotes|readNote)\b/,
      `${toolName} description references a retired production tool`,
    )
  }
})

test('existing-note proposal tools name the registered discovery and context tools', () => {
  assert.match(appendDescription, /\bsearchKnowledge\b/)
  assert.match(editDescription, /\bsearchKnowledge\b/)
  assert.match(editDescription, /\bgetContext\b/)
})

test('V3 knowledge tools separate discovery, context reading, and exhaustive proof', () => {
  assert.match(searchKnowledgeV3Description, /candidate notes/)
  assert.match(searchKnowledgeV3Description, /Use this again.*uncovered sub-question/)
  assert.match(searchKnowledgeV3Description, /use getContext/)
  assert.match(searchKnowledgeV3Description, /non-adjacent or a distinct sub-question/)
  assert.match(searchKnowledgeV3Description, /semantic-search scope filter/)
  assert.match(searchKnowledgeV3Description, /never pass a note title, path, filename, or constructed value/)
  assert.doesNotMatch(searchKnowledgeV3Description, /do not use searchKnowledge\.noteId to read more/)
  assert.match(searchKnowledgeV3Description, /cite its citationId in \[N\] form/)
  assert.match(searchKnowledgeV3Description, /do not search again merely to accumulate related candidates/)
  assert.match(searchKnowledgeV3Description, /concrete, distinct untested alias, sub-concept, scope, or separate user point/)
  assert.match(searchKnowledgeV3Description, /Do not cite related or irrelevant returned items to support a negative or no-evidence conclusion/)
  assert.match(getContextV3Description, /immediately before or after/)
  assert.match(getContextV3Description, /local adjacent-context gap/)
  assert.match(getContextV3Description, /not a general completeness tool/)
  assert.match(getContextV3Description, /switch to the appropriate semantic or exact search/)
  assert.match(getContextV3Description, /same returned data\.items entry/)
  assert.match(getContextV3Description, /values mixed from different evidence items/)
  assert.match(getContextV3Description, /citationId in \[N\] form/)
  assert.match(searchExactV3Description, /at any investigation stage/)
  assert.match(searchExactV3Description, /proves only that this literal string is absent/)
  assert.match(searchExactV3Description, /broader conceptual question.*focused semantic search/)
  assert.match(searchExactV3Description, /concrete, distinct untested alternative expression or sub-concept/)
  assert.match(searchExactV3Description, /do not repeat semantic or exact searches merely to reinforce the same no-result conclusion/)
  assert.match(searchExactV3Description, /there is no pagination/)
  assert.match(searchExactV3Description, /reports data\.total, the exact number of occurrences/)
  assert.match(searchExactV3Description, /counts occurrences, not notes/)
  assert.match(searchExactV3Description, /count the distinct noteId values in data\.items/)
  assert.match(searchExactV3Description, /default locations mode/)
  assert.match(searchExactV3Description, /narrow text instead of calling again with the same string/)
  assert.match(getContextV3Description, /returned in full in a single call/)
  assert.match(getContextV3Description, /unreadOutline/)
  assert.match(listDocumentsV3Description, /cannot prove.*absent from note bodies/)
  assert.match(listDocumentsV3Description, /Do not use it to fill a missing content detail/)
  assert.match(queryNodesDescription, /structured blocks/)
  assert.match(queryNodesDescription, /narrative fact/)
  assert.match(queryNodesDescription, /continue pagination before claiming a complete list/)
})
