import { VerifierInstaller } from '../core/verifier/index.ts'
import { VerifierController } from './verifierController.ts'

/** Liga o instalador da Etapa 3.3 ao navegador real (fetch, Cache Storage, estimativa de espaço e Web Locks do próprio site). */
export function createVerifier(): { installer: VerifierInstaller; controller: VerifierController } {
  const baseUrl = new URL(import.meta.env.BASE_URL, location.href).href
  const installer = new VerifierInstaller({
    fetch: (...a) => fetch(...a),
    caches: globalThis.caches as CacheStorage,
    storage: navigator.storage,
    baseUrl,
    locks: navigator.locks as never,
  })
  return { installer, controller: new VerifierController(installer) }
}

export function createVerifierController(): VerifierController {
  return createVerifier().controller
}
