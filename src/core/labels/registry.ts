import { LABEL_ID_PATTERN, LABEL_ORIGINS, type LabelDetector } from './types.ts'

export class LabelRegistryError extends Error {}

/** Valida e congela uma lista de detectores: ids bem formados e únicos, versão e origem válidas. */
export function createRegistry(detectors: readonly LabelDetector[]): readonly LabelDetector[] {
  const seen = new Set<string>()
  for (const d of detectors) {
    if (!LABEL_ID_PATTERN.test(d.id)) throw new LabelRegistryError(`id inválido: "${d.id}"`)
    if (seen.has(d.id)) throw new LabelRegistryError(`id duplicado: "${d.id}"`)
    if (!d.version) throw new LabelRegistryError(`detector "${d.id}" sem versão`)
    if (!(LABEL_ORIGINS as readonly string[]).includes(d.origin)) throw new LabelRegistryError(`origem inválida em "${d.id}": ${d.origin}`)
    seen.add(d.id)
  }
  return Object.freeze([...detectors])
}

/** Registro oficial. VAZIO na Etapa 4.1: cada detector só entra com autorização individual (4.2 em diante). */
export const DEFAULT_DETECTORS: readonly LabelDetector[] = createRegistry([])
