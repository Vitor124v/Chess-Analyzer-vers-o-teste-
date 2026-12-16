import type { GameAnalysis } from '../analysis/index.ts'

export interface SavedGame {
  id: string
  createdAt: number
  headers: Record<string, string>
  pgn: string
  analysis: GameAnalysis
}

const DB_NAME = 'chess-analyzer'
const DB_VERSION = 1
const STORE = 'games'

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('Falha no IndexedDB.'))
  })
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('Falha no IndexedDB.'))
    tx.onabort = () => reject(tx.error ?? new Error('Transação abortada.'))
  })
}

export function newId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `g-${Date.now()}-${Math.random().toString(36).slice(2)}`
}

/** Histórico local de partidas analisadas (IndexedDB). Nada sai do dispositivo. */
export class GameStore {
  private dbPromise: Promise<IDBDatabase> | null = null
  private readonly factory: IDBFactory

  constructor(factory: IDBFactory = indexedDB) {
    this.factory = factory
  }

  private db(): Promise<IDBDatabase> {
    this.dbPromise ??= new Promise((resolve, reject) => {
      const open = this.factory.open(DB_NAME, DB_VERSION)
      open.onupgradeneeded = () => {
        const store = open.result.createObjectStore(STORE, { keyPath: 'id' })
        store.createIndex('createdAt', 'createdAt')
      }
      open.onsuccess = () => resolve(open.result)
      open.onerror = () => reject(open.error ?? new Error('Não foi possível abrir o banco.'))
    })
    return this.dbPromise
  }

  async save(game: SavedGame): Promise<void> {
    const db = await this.db()
    const tx = db.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).put(game)
    await txDone(tx)
  }

  async get(id: string): Promise<SavedGame | undefined> {
    const db = await this.db()
    return request(db.transaction(STORE).objectStore(STORE).get(id))
  }

  /** Mais recentes primeiro. */
  async list(): Promise<SavedGame[]> {
    const db = await this.db()
    const all = await request(db.transaction(STORE).objectStore(STORE).getAll())
    return (all as SavedGame[]).sort((a, b) => b.createdAt - a.createdAt)
  }

  async delete(id: string): Promise<void> {
    const db = await this.db()
    const tx = db.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).delete(id)
    await txDone(tx)
  }

  async clear(): Promise<void> {
    const db = await this.db()
    const tx = db.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).clear()
    await txDone(tx)
  }
}
