function createReadNoteHandler({ retrievalService }) {
  if (!retrievalService || typeof retrievalService.read !== 'function') {
    throw new Error('createReadNoteHandler requires retrievalService.read')
  }
  return async (args) => retrievalService.read(args)
}

module.exports = { createReadNoteHandler }
