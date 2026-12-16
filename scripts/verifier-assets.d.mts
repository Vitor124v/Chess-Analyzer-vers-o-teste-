export const VERIFIER_SRC: string
export const VERIFIER_FILES: string[]
export interface VerifierManifestFile { name: string; size: number; sha256: string }
export function buildManifest(): {
  format: number; description: string; engineId: string; stockfishPackage: string; files: VerifierManifestFile[]
}
