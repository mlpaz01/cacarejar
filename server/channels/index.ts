/** Registry de providers de canal. getProvider() resolve a implementação REAL do canal. */
import type { AdChannelProvider, Channel } from "./types";
import { MockProvider } from "./mock";

const registry: Partial<Record<Channel, AdChannelProvider>> = {
  // meta: MetaProvider,
  // google: GoogleProvider,
  // tiktok: TikTokProvider,
};

/** Prefixo das referências criadas pelo MockProvider. Nada com esse prefixo é resultado real. */
export const SIMULATED_REF_PREFIX = "mock_";

/** A simulação só existe para desenvolvimento e precisa ser pedida. Em produção é sempre falso. */
export function simulationAllowed(): boolean {
  return process.env.NODE_ENV !== "production" && process.env.CACAREJAR_SIMULACAO === "1";
}

/** Devolve null quando o canal ainda não tem integração real. Quem chama não deve inventar substituto. */
export function getProvider(channel: Channel): AdChannelProvider | null {
  return registry[channel] ?? (simulationAllowed() ? MockProvider : null);
}

/** Existe algum canal capaz de publicar e devolver métricas? */
export function hasLiveChannel(): boolean {
  return Object.keys(registry).length > 0 || simulationAllowed();
}

/** A referência veio de um canal que conta como resultado? */
export function isCountableRef(ref?: string | null): boolean {
  if (!ref) return false;
  return !ref.startsWith(SIMULATED_REF_PREFIX) || simulationAllowed();
}

export * from "./types";
