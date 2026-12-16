import { sha256Hex } from '../verification/hash.ts'

/**
 * Codificação canônica, com tipos inequívocos. Gramática (cada valor tem uma forma que nenhum valor de outro tipo pode ter):
 *  - string  → sempre entre aspas JSON ("..."), com escapes; começa SEMPRE por `"`;
 *  - número finito → literal numérico JSON; NaN, Infinity e -Infinity → as palavras `NaN`, `Infinity`, `-Infinity` SEM aspas
 *    (não são literais JSON válidos nem começam por `"`, logo jamais coincidem com uma string, qualquer que seja o seu texto);
 *  - boolean → `true`/`false`; null → `null`; array → `[...]`; objeto → `{"chave":valor,...}` com chaves ordenadas;
 *  - `undefined` em objeto = chave ausente; em array, `undefined` e posição vazia (array esparso) viram `null` (igual ao JSON.stringify); todos os índices são percorridos.
 * O zero negativo (que o motor produz de verdade, ex.: `score.value = -0`) é codificado como `0`: o JSON perde o sinal na
 * exportação, e uma análise exportada/importada não pode mudar de identidade. Função, símbolo e bigint são recusados.
 */
export function canonicalEncode(v: unknown): string {
  if (v === null) return 'null'
  switch (typeof v) {
    case 'string': return JSON.stringify(v)
    case 'boolean': return v ? 'true' : 'false'
    case 'number':
      if (Number.isNaN(v)) return 'NaN'
      if (v === Infinity) return 'Infinity'
      if (v === -Infinity) return '-Infinity'
      return JSON.stringify(v) // JSON.stringify(-0) === '0'
    case 'object': {
      if (Array.isArray(v)) {
        // Percorre TODOS os índices 0..length-1: map()/forEach() pulam posições vazias de arrays esparsos (Array(1) → "[]").
        // Posição vazia e `undefined` valem `null`, como no JSON.stringify.
        const parts: string[] = []
        for (let i = 0; i < v.length; i++) parts.push(v[i] === undefined ? 'null' : canonicalEncode(v[i]))
        return `[${parts.join(',')}]`
      }
      const o = v as Record<string, unknown>
      const keys = Object.keys(o).filter((k) => o[k] !== undefined).sort()
      return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalEncode(o[k])}`).join(',')}}`
    }
    default: throw new TypeError(`valor não codificável na identidade: ${typeof v}`)
  }
}

/**
 * Identidade COMPLETA da análise: SHA-256 da codificação canônica do objeto inteiro (posições, lances, resumo,
 * proveniência, verificação — tudo o que um detector pode consultar). Qualquer alteração em qualquer campo muda o valor.
 * É deliberadamente mais estrita que `standardIdentity` (que cobre só o que a verificação usa); esta não a substitui nem a altera.
 */
export function fullAnalysisIdentity(analysis: unknown): string {
  return sha256Hex(`labels-identity-v2\n${canonicalEncode(analysis)}`)
}
