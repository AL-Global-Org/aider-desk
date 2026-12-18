/**
 * Shared contract for the fail-closed preload trust gate.
 *
 * The main process passes the trusted renderer target (dev server URL or canonical
 * packaged renderer file:// URL) to the preload script via a
 * webPreferences.additionalArguments entry encoded with this prefix. The preload
 * only exposes privileged APIs (window.api / window.electron) when the loaded
 * document matches that target. Any tampering with, absence of, or malformed
 * encoding of the argument results in no exposure.
 */
export const RENDERER_TRUST_ARG_PREFIX = '--aiderdesk-renderer-config=';

export interface RendererTrustConfig {
  rendererUrl?: string;
  rendererFileUrl?: string;
}
