export interface LockManagerLike {
  request<T>(name: string, callback: () => Promise<T>): Promise<T>
}

/** Serializza due refresh tra schede quando `navigator.locks` è disponibile. */
export async function withCrossTabLock<T>(
  locks: LockManagerLike | null | undefined,
  name: string,
  task: () => Promise<T>,
): Promise<T> {
  if (locks && typeof locks.request === 'function') {
    return locks.request(name, task)
  }
  return task()
}

export function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms))
}

/**
 * Esegue `task` una sola volta per volta: le chiamate concorrenti condividono
 * la stessa promise. La promise viene azzerata al termine (successo o errore).
 */
export function createSingleFlight<T>(task: () => Promise<T>): () => Promise<T> {
  let inFlight: Promise<T> | null = null
  return () => {
    if (!inFlight) {
      inFlight = task().finally(() => {
        inFlight = null
      })
    }
    return inFlight
  }
}
