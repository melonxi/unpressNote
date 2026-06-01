function createShutdownGuard() {
  let shutdown = async () => {}
  let shutdownPromise = null

  function setShutdown(fn) {
    if (typeof fn !== 'function') {
      throw new TypeError('shutdown must be a function')
    }
    shutdown = fn
  }

  async function shutdownOnce() {
    if (!shutdownPromise) {
      shutdownPromise = Promise.resolve().then(() => shutdown())
    }
    return shutdownPromise
  }

  return {
    setShutdown,
    shutdownOnce,
  }
}

module.exports = {
  createShutdownGuard,
}
