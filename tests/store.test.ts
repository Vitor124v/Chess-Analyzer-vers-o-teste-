import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { describe, expect, it } from 'vitest'
import { GameStore, type SavedGame } from '../src/core/storage/index.ts'

const mk = (id: string, createdAt: number): SavedGame => ({
  id, createdAt, headers: { White: id }, pgn: '1. e4 *',
  analysis: { version: 1, engine: 'x', depth: 1, positions: [], moves: [],
    summary: { accuracy: { w: 0, b: 0 }, counts: {} as never } },
})

describe('GameStore', () => {
  it('salva, lista (recentes primeiro), lê e apaga', async () => {
    const store = new GameStore(new IDBFactory())
    await store.save(mk('a', 1))
    await store.save(mk('b', 3))
    await store.save(mk('c', 2))
    expect((await store.list()).map((g) => g.id)).toEqual(['b', 'c', 'a'])
    expect((await store.get('c'))?.headers.White).toBe('c')
    await store.delete('c')
    expect(await store.get('c')).toBeUndefined()
    await store.clear()
    expect(await store.list()).toEqual([])
  })
})
