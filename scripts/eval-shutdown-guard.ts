type Shutdown = () => void | Promise<void>

export interface ShutdownGuard {
  setShutdown: (shutdown: Shutdown) => void
  shutdownOnce: () => Promise<void>
}

export function createShutdownGuard(): ShutdownGuard {
  let shutdown: Shutdown = async () => {}
  let shutdownPromise: Promise<void> | null = null

  function setShutdown(fn: Shutdown): void {
    if (typeof fn !== 'function') {
      throw new TypeError('shutdown must be a function')
    }
    shutdown = fn
  }

  async function shutdownOnce(): Promise<void> {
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
