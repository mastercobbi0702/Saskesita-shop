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
import { revisarOrdenEncendida } from "./helpers/guardas-encendida";
import { encenderSuite } from "./helpers/suite-encendida";

/** El servidor de la suite: el `baseURL` de la configuración activa (:3100 con la de la fase 7a). */
export function servidorDe(config: FullConfig): string {
  return config.projects[0]?.use.baseURL ?? config.webServer?.url ?? "http://localhost:3000";
}

export default async function globalSetup(config: FullConfig): Promise<void> {
  // B7-bis T2: la orden completa (--workers 1, PRUEBA_ENCENDIDO=1, CRON_SECRET y RESEND_API_KEY
  // vacía) antes de tocar la base; encenderSuite además rechaza una base que no sea la pila local.
  const faltas = revisarOrdenEncendida({ workers: config.workers, env: process.env });
  if (faltas.length) {
    throw new Error(`No se encendió nada. ${faltas.join(" ")}`);
  }
  const base = servidorDe(config);
  await encenderSuite({ revalidar: () => revalidarConfig(base) });
}
