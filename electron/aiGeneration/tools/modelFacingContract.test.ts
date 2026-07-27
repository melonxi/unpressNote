const test = require('node:test')
const assert = require('node:assert/strict')

const { TOOL_DESCRIPTION: searchKnowledgeDescription } = require('./searchKnowledge')
const { TOOL_DESCRIPTION: getContextDescription } = require('./getContext')
const { TOOL_DESCRIPTION: searchExactDescription } = require('./searchExact')
const { TOOL_DESCRIPTION: listDocumentsDescription } = require('./listDocuments')
const { TOOL_DESCRIPTION: keywordSearchDescription } = require('./keywordSearchNotes')
const { TOOL_DESCRIPTION: createDescription } = require('./proposeCreateNote')
const { TOOL_DESCRIPTION: appendDescription } = require('./proposeAppendToNote')
const { TOOL_DESCRIPTION: editDescription } = require('./proposeEditNote')

const modelFacingDescriptions = {
  searchKnowledge: searchKnowledgeDescription,
  getContext: getContextDescription,
  searchExact: searchExactDescription,
  listDocuments: listDocumentsDescription,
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
