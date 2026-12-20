/**
 * B7 T2 (decisión M11) · globalSetup de Playwright con `TIENDA_ENCENDIDA=1`: toda la suite corre
 * con la tienda encendida y los permisos reales del activar (`0036_activar.sql`), como producción
 * encendida. Lo registra playwright.config.ts solo con esa variable; al terminar,
 * tests/global-encendida-fin.ts la deja como estaba. Detalle en tests/helpers/suite-encendida.ts.
 *
 * Playwright levanta el servidor de la suite (webServer) antes de este archivo y lo apaga después
 * del globalTeardown: los dos pueden invalidar la etiqueta `config`.
 */
import type { FullConfig } from "@playwright/test";
import { revalidarConfig } from "./helpers/encendido";
import { encenderSuite } from "./helpers/suite-encendida";

/** El servidor de la suite: el `baseURL` de la configuración activa (:3100 con la de la fase 7a). */
export function servidorDe(config: FullConfig): string {
  return config.projects[0]?.use.baseURL ?? config.webServer?.url ?? "http://localhost:3000";
}

export default async function globalSetup(config: FullConfig): Promise<void> {
  if (!process.env.CRON_SECRET) {
    throw new Error("TIENDA_ENCENDIDA=1 necesita CRON_SECRET (cualquier valor desechable) en la orden.");
  }
  // Con la tienda encendida los avisos se encolan de verdad: sin Resend, los que salgan van al
  // Mailpit de la pila (playwright.config.ts). Nunca un correo real a una dirección de prueba.
  if (process.env.RESEND_API_KEY !== "") {
    throw new Error("TIENDA_ENCENDIDA=1 necesita RESEND_API_KEY vacía en la orden (RESEND_API_KEY= npx playwright …).");
  }
  const base = servidorDe(config);
  await encenderSuite({ revalidar: () => revalidarConfig(base) });
}
