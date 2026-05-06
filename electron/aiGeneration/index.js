const { generateChatCompletion, streamChatCompletion } = require('./generationClient')
const { registerAiGenerationIpc } = require('./ipcHandlers')

module.exports = {
  generateChatCompletion,
  registerAiGenerationIpc,
  streamChatCompletion,
}
