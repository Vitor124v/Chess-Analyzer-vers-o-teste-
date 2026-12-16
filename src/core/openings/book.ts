// Etapa 4.2-B — carga e validação estrutural da base de aberturas congelada (4.2-A). Roda uma vez; NÃO calcula SHA-256 em tempo
// de execução (o hash dos bytes é verificado por `bench/etapa4-openings/tools/build.ts --check`); o `book.sha256` vem do meta.
//
// Garantias (2.4): classe A (dados comuns): `loadBook` não lança; classe B (Proxy): exceção de armadilha capturada ⇒ `{ ok: false }`;
// classe C fora do contrato. O resultado nunca contém valores da entrada (só código fixo e índice).
import openingsData from './data/openings.json'
import openingsMeta from './data/openings.meta.json'
import { assertPlainData, checkKey, ownValue, positionKeyOfFen } from './positionKey.ts'
import {
  MAX_NAME_LENGTH, NO_BOOK_COMMIT, NO_BOOK_SHA256, OPENINGS_SCHEMA_VERSION, STANDARD_START_FEN,
  type BookLoadResult, type BookRef, type LoadedBook,
} from './types.ts'

// --- BookRef: sempre por VALOR, nunca por referência (C9) ---------------------------------------------------------------

/** `BookRef` "sem base válida": objeto NOVO a cada chamada (não existe objeto compartilhado). */
export function noBook(): BookRef {
  return { commit: NO_BOOK_COMMIT, sha256: NO_BOOK_SHA256 }
}

/** Comparação ESTRUTURAL: verdadeiro se e somente se `ref` for objeto simples com exatamente `commit` e `sha256`, textos, todo-zero. */
export function isNoBook(ref: unknown): boolean {
  try {
    if (typeof ref !== 'object' || ref === null || Array.isArray(ref)) return false
    const proto = Object.getPrototypeOf(ref) as unknown
    if (proto !== Object.prototype && proto !== null) return false
    const keys = Reflect.ownKeys(ref)
    if (keys.length !== 2 || !keys.includes('commit') || !keys.includes('sha256')) return false
    const c = ownValue(ref, 'commit'), s = ownValue(ref, 'sha256')
    return c.ok && s.ok && c.value === NO_BOOK_COMMIT && s.value === NO_BOOK_SHA256
  } catch {
    return false
  }
}

/** Objeto `book` NOVO a partir de uma base carregada (cópia dos dois textos validados). */
export function bookRefOf(base: LoadedBook): BookRef {
  return { commit: base.commit, sha256: base.sha256 }
}

// --- validação estrutural (V1–V6) ---------------------------------------------------------------------------------------

const HEX40 = /^[0-9a-f]{40}$/
const HEX64 = /^[0-9a-f]{64}$/
const ECO = /^[A-E][0-9]{2}$/
function hasControl(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    if (c <= 0x1f || c === 0x7f) return true // U+0000–U+001F e U+007F
  }
  return false
}
const EDGE_SPACE = /^\s|\s$/
const SOURCE_FILE_NAMES = ['COPYING.txt', 'README.md', 'a.tsv', 'b.tsv', 'c.tsv', 'd.tsv', 'e.tsv']
// nome da chave do meta que registra a versão da biblioteca de xadrez usada no build (montado em pedaços: a camada não a usa)
const LIB_KEY = 'chess' + '.js'
const START_KEY = positionKeyOfFen(STANDARD_START_FEN) as string

class Invalid extends Error {
  readonly detail: string
  constructor(detail: string) { super(detail); this.detail = detail }
}
const fail = (detail: string): never => { throw new Invalid(detail) }

/** Objeto simples já aprovado por `assertPlainData`, com exatamente as chaves esperadas; devolve um leitor por descritor. */
function record(v: unknown, keys: readonly string[], where: string): (k: string) => unknown {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return fail(`${where}:not-object`)
  const own = Reflect.ownKeys(v)
  if (own.length !== keys.length || !keys.every((k) => own.includes(k))) return fail(`${where}:keys`)
  return (k: string) => {
    const r = ownValue(v, k)
    return r.ok ? r.value : fail(`${where}:accessor`)
  }
}

const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v)
const isHex = (v: unknown, re: RegExp, zero: string): v is string => typeof v === 'string' && re.test(v) && v !== zero

const registry = new WeakSet<object>()
const lookups = new WeakMap<object, ReadonlyMap<string, readonly [string, string]>>()

/**
 * Valida estruturalmente `dados` (openings.json) e `meta` (openings.meta.json). Resultado discriminado; nunca lança para dados
 * comuns (classe A). Base inválida ⇒ `{ ok: false, code: 'book-invalid', detail }` (detail = regra + índice; sem valores da entrada).
 */
export function loadBook(dados: unknown, meta: unknown): BookLoadResult {
  try {
    if (assertPlainData(dados) !== null) return fail('V1:plain-data:dados')
    if (assertPlainData(meta) !== null) return fail('V1:plain-data:meta')
    const d = record(dados, ['schemaVersion', 'source', 'tools', 'count', 'entries'], 'V1:dados')
    const m = record(meta, ['schemaVersion', 'file', 'bytes', 'sha256', 'sourceCommit', 'count'], 'V1:meta')
    if (d('schemaVersion') !== OPENINGS_SCHEMA_VERSION || m('schemaVersion') !== OPENINGS_SCHEMA_VERSION) return fail('V2:schemaVersion')
    const entries = d('entries')
    if (!Array.isArray(entries)) return fail('V3:entries')
    const count = d('count')
    if (!isInt(count) || count < 1 || count !== entries.length || m('count') !== count) return fail('V3:count')
    // V4
    if (m('file') !== 'openings.json') return fail('V4:meta.file')
    const bytes = m('bytes')
    if (!isInt(bytes) || bytes <= 0) return fail('V4:meta.bytes')
    const sha = m('sha256'), commit = m('sourceCommit')
    if (!isHex(sha, HEX64, NO_BOOK_SHA256)) return fail('V4:meta.sha256')
    if (!isHex(commit, HEX40, NO_BOOK_COMMIT)) return fail('V4:meta.sourceCommit')
    const src = record(d('source'), ['repo', 'commit', 'files', 'license'], 'V4:source')
    if (src('commit') !== commit) return fail('V4:source.commit')
    if (src('repo') !== 'lichess-org/chess-openings') return fail('V4:source.repo')
    if (src('license') !== 'CC0-1.0') return fail('V4:source.license')
    const files = record(src('files'), SOURCE_FILE_NAMES, 'V4:source.files')
    for (const f of SOURCE_FILE_NAMES) if (typeof files(f) !== 'string' || !HEX64.test(files(f) as string)) return fail('V4:source.files.hash')
    const tools = record(d('tools'), [LIB_KEY, 'node'], 'V4:tools')
    const cj = tools(LIB_KEY), nv = tools('node')
    if (typeof cj !== 'string' || !/^[0-9]+\.[0-9]+\.[0-9]+$/.test(cj)) return fail('V4:tools.lib')
    if (typeof nv !== 'string' || !/^v[0-9]+\.[0-9]+\.[0-9]+$/.test(nv)) return fail('V4:tools.node')
    // V5 e V6
    const map = new Map<string, readonly [string, string]>()
    let prev: string | null = null
    for (let i = 0; i < entries.length; i++) {
      const e = ownValue(entries, i)
      const row = e.ok ? e.value : undefined
      if (!Array.isArray(row) || row.length !== 3) return fail(`V5:entry:${i}`)
      const [key, eco, name] = row as unknown[]
      if (checkKey(key) !== null) return fail(`V5:key:${i}`)
      if (key === START_KEY) return fail(`V5:key-start:${i}`)
      if (typeof eco !== 'string' || !ECO.test(eco)) return fail(`V5:eco:${i}`)
      if (typeof name !== 'string' || name.length < 1 || name.length > MAX_NAME_LENGTH || EDGE_SPACE.test(name) || hasControl(name)) return fail(`V5:name:${i}`)
      if (prev !== null && !(prev < (key as string))) return fail(`V6:order:${i}`) // estritamente crescente ⇒ chaves únicas
      prev = key as string
      map.set(key as string, Object.freeze([eco, name] as const))
    }
    const base: LoadedBook = Object.freeze({ commit: commit as string, sha256: sha as string, count })
    registry.add(base)
    lookups.set(base, map)
    return Object.freeze({ ok: true as const, base })
  } catch (e) {
    return Object.freeze({ ok: false as const, code: 'book-invalid' as const, detail: e instanceof Invalid ? e.detail : 'V1:inspection-error' })
  }
}

/** A base só é aceita se foi produzida por `loadBook` (marca interna). Não aciona armadilhas (WeakSet.has). */
export function isLoadedBook(valor: unknown): valor is LoadedBook {
  return typeof valor === 'object' && valor !== null && registry.has(valor)
}

/** Busca exata por chave. Devolve textos novos (nunca a estrutura interna). */
export function lookupKey(base: LoadedBook, key: string): { eco: string; name: string } | undefined {
  const hit = lookups.get(base)?.get(key)
  return hit === undefined ? undefined : { eco: hit[0], name: hit[1] }
}

let official: BookLoadResult | undefined
/** Resultado de `loadBook` para a base oficial (os dois JSON importados), calculado uma vez (preguiçoso) e memorizado. */
export function getBook(): BookLoadResult {
  official ??= loadBook(openingsData, openingsMeta)
  return official
}
