import "server-only";
import { headers } from "next/headers";

/**
 * Segunda barrera CSRF para las Server Actions de la fase 3 (spec §3.8). Next
 * ya compara Origin con Host; esto lo repite para que una configuración de
 * `serverActions.allowedOrigins` mal puesta no abra las acciones de dinero.
 * Lanza `ORIGEN_INVALIDO` si no hay Origin o su host no es el nuestro.
 */
export async function exigirMismoOrigen(): Promise<void> {
  const h = await headers();
  const host = (h.get("x-forwarded-host") ?? h.get("host") ?? "").split(",")[0].trim();
  let origen = "";
  try {
    origen = new URL(h.get("origin") ?? "").host;
  } catch {
    origen = "";
  }
  if (!host || origen !== host) throw new Error("ORIGEN_INVALIDO");
}
