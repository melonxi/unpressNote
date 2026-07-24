function createSearchNotesHandler({ retrievalService }) {
  if (!retrievalService || typeof retrievalService.search !== 'function') {
    throw new Error('createSearchNotesHandler requires retrievalService.search')
  }
  return async (args) => retrievalService.search(args)
}

module.exports = { createSearchNotesHandler }
