// Etapa 4.0 — tabelas de precisão estatística da amostra (matemática pura; sem motor, sem dados de medição).
// Uso: node --experimental-strip-types bench/etapa4/tools/power.ts [--write]
// Premissas (declaradas, NÃO medidas): lances da mesma partida são correlacionados; o efeito de agrupamento é
// deff = 1 + (m − 1)·ρ, com m = meios-lances por partida (média do conjunto) e ρ desconhecido (cenários 0; 0,02; 0,05; 0,10).
import { readFileSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const z = 1.959964
/** Metade da largura do intervalo de Wilson (95%) para proporção p com n observações efetivas. */
export function wilsonHalf(p: number, n: number): number {
  const d = 1 + (z * z) / n
  return (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d
}
const r1 = (x: number) => Math.round(x * 10) / 10
const r2 = (x: number) => Math.round(x * 100) / 100

const audit = JSON.parse(readFileSync(join(ROOT, 'audit/audit.json'), 'utf8'))
const m: number = audit.plies.mean
const sizes = [10, 15, 25, 40, 60, 80]
const rhos = [0, 0.02, 0.05, 0.1]
const ps = [0.5, 0.75, 0.9]
const rareRates = [0.005, 0.01, 0.024, 0.05]

const agreement = sizes.map((g) => {
  const N = Math.round(g * m)
  return {
    games: g, plies: N,
    halfWidthPp: Object.fromEntries(ps.map((p) => [String(p), Object.fromEntries(rhos.map((rho) => {
      const deff = 1 + (m - 1) * rho
      return [String(rho), r1(100 * wilsonHalf(p, N / deff))]
    }))])),
  }
})
// Rótulos raros (revisado na correção da auditoria): os eventos de um mesmo jogo NÃO são independentes (mesmo jogador, mesma
// posição estratégica, mesma sequência tática). Três cenários para a unidade efetiva de precisão:
//  - "independente" (otimista, irreal): n_eff = eventos esperados E = N·r;
//  - "agrupado ρ=0,3": n_eff = E / (1 + (λ−1)·0,3), com λ = m·r eventos esperados por partida (se λ<1, deff=1);
//  - "pior caso (1 por partida)": n_eff = nº de partidas com ao menos 1 evento = g·(1 − e^(−λ)) (eventos da mesma partida contam como um só).
// Regra dos três (zero eventos → limite superior 95% ≈ 3/n): calculada em lances (independente) e em partidas (g), que é o limite honesto
// quando os eventos se agrupam por partida. Nada disto é medido: as taxas r são ilustrativas.
const rare = sizes.map((g) => {
  const N = Math.round(g * m)
  const per = (f: (r: number) => number) => Object.fromEntries(rareRates.map((r) => [String(r), f(r)]))
  const lam = (r: number) => m * r
  const nEff = {
    independent: (r: number) => Math.max(2, N * r),
    clustered: (r: number) => Math.max(2, (N * r) / Math.max(1, 1 + (lam(r) - 1) * 0.3)),
    worstCase: (r: number) => Math.max(2, g * (1 - Math.exp(-lam(r)))),
  }
  return {
    games: g, plies: N,
    expectedCount: per((r) => Math.round(N * r)),
    expectedGamesWithEvent: per((r) => r1(g * (1 - Math.exp(-lam(r))))),
    upper95IfZeroEventsPlyLevelPct: per((r) => r2((3 / Math.max(1, N * r)) * 100)),
    upper95IfZeroEventsGameLevelPct: per(() => r2((3 / g) * 100)),
    precisionHalfWidthPpAtP80: {
      independent: per((r) => r1(100 * wilsonHalf(0.8, nEff.independent(r)))),
      clustered: per((r) => r1(100 * wilsonHalf(0.8, nEff.clustered(r)))),
      worstCase: per((r) => r1(100 * wilsonHalf(0.8, nEff.worstCase(r)))),
    },
  }
})
// Referência: os 5 jogos já usados (294 lances; 74 mudaram de classe entre d16 e d24 → 74,8% de concordância).
const legacyN = 294
const legacy = Object.fromEntries(rhos.map((rho) => [String(rho), r1(100 * wilsonHalf(1 - 74 / legacyN, legacyN / (1 + (59 - 1) * rho)))]))
const out = { version: 'etapa4-power-v2', meanPliesPerGame: m, formula: 'deff = 1 + (m−1)·ρ; n_eff = N/deff; intervalo de Wilson 95%', agreement, rare, legacy5AgreementHalfWidthPp: legacy }

if (process.argv.includes('--write')) writeFileSync(join(ROOT, 'audit/power.json'), `${JSON.stringify(out, null, 1)}\n`)
console.log(JSON.stringify(out, null, 1))
