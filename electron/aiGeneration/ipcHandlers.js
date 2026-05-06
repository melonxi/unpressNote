const { generateChatCompletion, streamChatCompletion } = require('./generationClient')

function serializeError(error) {
  return {
    message: error?.message || 'AI generation failed',
    name: error?.name || 'Error',
    stack: error?.stack,
  }
}

function registerAiGenerationIpc(ipcMain) {
  const activeRequests = new Map()

  ipcMain.handle('aiGeneration:generate', async (event, payload) => {
    return generateChatCompletion(payload)
  })

  ipcMain.handle('aiGeneration:stream', async (event, payload) => {
    const requestId = payload.requestId
    const controller = new AbortController()
    activeRequests.set(requestId, controller)

    streamChatCompletion({
      ...payload,
      signal: controller.signal,
      onToken: (token) => {
        event.sender.send('aiGeneration:chunk', { requestId, token })
      },
    })
      .then((result) => {
        event.sender.send('aiGeneration:done', { requestId, result })
      })
      .catch((error) => {
        event.sender.send('aiGeneration:error', {
          requestId,
          error: serializeError(error),
        })
      })
      .finally(() => {
        activeRequests.delete(requestId)
      })

    return { requestId }
  })

  ipcMain.handle('aiGeneration:abort', async (event, requestId) => {
    const controller = activeRequests.get(requestId)
    if (controller) {
      controller.abort()
      activeRequests.delete(requestId)
    }

    return true
  })
}

module.exports = {
  registerAiGenerationIpc,
  serializeError,
}
