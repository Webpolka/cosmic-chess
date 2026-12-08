/**
 * Main-thread interface to the Betafish worker.
 *
 * Cancellation is implemented by terminating the worker (the engine search is
 * synchronous, so there is no in-worker abort), which also guarantees that no
 * stale result can ever be applied to a new game.
 */

const WORKER_FILE = 'engine/betafish.worker.js'

export class EngineClient {
  constructor({ onError } = {}) {
    this.onError = onError ?? (() => {})
    this.worker = null
    this.currentId = 0
    this.pending = null
    this.disposed = false
    this.#spawn()
  }

  get supported() {
    return typeof Worker !== 'undefined'
  }

  #spawn() {
    if (!this.supported) {
      this.worker = null
      return
    }
    const url = `${import.meta.env.BASE_URL}${WORKER_FILE}`
    try {
      this.worker = new Worker(url)
    } catch (error) {
      this.worker = null
      this.onError(new Error(`Could not start the engine worker: ${error.message}`))
      return
    }
    this.worker.onmessage = (event) => this.#handleMessage(event.data)
    this.worker.onerror = (event) => {
      const message = event?.message || 'Worker crashed'
      this.#rejectPending(new Error(message))
      this.onError(new Error(message))
    }
    this.worker.onmessageerror = () => {
      this.#rejectPending(new Error('Malformed message from the engine'))
    }
  }

  #handleMessage(data) {
    if (!data || (data.type !== 'result' && data.type !== 'error')) return
    const pending = this.pending
    if (!pending) return
    // Stale or foreign responses are dropped.
    if (data.id !== pending.id) return
    this.pending = null
    clearTimeout(pending.timer)
    if (data.type === 'error') {
      pending.reject(new Error(data.message || 'Engine error'))
      return
    }
    pending.resolve({ before: data.before, after: data.after })
  }

  #rejectPending(error) {
    const pending = this.pending
    if (!pending) return
    this.pending = null
    clearTimeout(pending.timer)
    pending.reject(error)
  }

  /**
   * Ask the engine for a move.
   * @returns {Promise<{before: string, after: string}>}
   */
  search({ fen, seconds }) {
    if (!this.worker) return Promise.reject(new Error('Engine worker is not available.'))
    this.cancel(new Error('Superseded by a newer request.'))
    const id = ++this.currentId
    return new Promise((resolve, reject) => {
      const budgetMs = Math.max(50, Number(seconds) * 1000)
      const timer = setTimeout(() => {
        if (this.pending?.id === id) {
          this.#rejectPending(new Error('Engine timed out.'))
          this.cancel()
        }
      }, budgetMs + 15000)
      this.pending = { id, resolve, reject, timer }
      this.worker.postMessage({ type: 'search', id, fen, seconds })
    })
  }

  /** Abort the running search and start a fresh worker. */
  cancel(reason = new Error('Search cancelled.')) {
    const hadPending = Boolean(this.pending)
    this.#rejectPending(reason)
    if (this.worker) {
      this.worker.terminate()
      this.worker = null
    }
    if (!this.disposed) this.#spawn()
    return hadPending
  }

  dispose() {
    this.disposed = true
    this.cancel(new Error('Engine disposed.'))
    this.worker = null
  }
}
