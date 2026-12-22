/**
 * Qué hace una prueba cuando le falta la sesión o las credenciales (B7 T1, decisión B7-D2).
 *
 * - En local, sin `.env.test.local` o sin `tests/.auth/admin.json`, se salta con su motivo.
 * - Con `EXIGIR_SESION=1` falla con un mensaje que dice cómo arreglarlo. Lo pone el CI
 *   nocturno (`.github/workflows/pruebas-bd.yml`), para que una corrida «en verde» no se
 *   haya saltado el panel ni Mi cuenta. En local: `EXIGIR_SESION=1 npx playwright test …`
 *   después de `node scripts/sembrar-qa.mjs` y del proyecto setup.
 *
 * Lo usan `tests/auth.setup.ts`, `tests/helpers/panel-cobro.ts` (la sesión de admin, al
 * importarse y solo en Playwright: en el CI `npm run test:db` corre antes del proyecto setup)
 * y `credencialesPresentes()` de `tests/helpers/entorno.ts`. Las demás variables
 * de la suite están en la cabecera de `playwright.config.ts`: `PW_YA_CONSTRUIDO=1` (usa el build
 * ya hecho), `TIENDA_ENCENDIDA=1` (toda la suite con la tienda encendida y los permisos reales,
 * B7 T2: el globalSetup `tests/global-encendida.ts` la enciende con el activar real y exige
 * `--workers 1`, `PRUEBA_ENCENDIDO=1`, un `CRON_SECRET` desechable, `RESEND_API_KEY=` vacía y la
 * base de la pila local), `PRUEBA_SIMULACION=1`, que activa el mes simulado de Vitest (B7 T4), y
 * `PRUEBA_LENTA=1`, que corre de verdad los jobs de pg_cron (B7 T9); sin cuentas QA se saltan
 * como las demás.
 *
 * Sin `@playwright/test` a propósito: también lo importan las pruebas de Vitest.
 */

export type DecisionSinSesion = "correr" | "saltar" | "fallar";

export function decidirSinSesion({ hay, exigir = false }: { hay: boolean; exigir?: boolean }): DecisionSinSesion {
  if (hay) return "correr";
  return exigir ? "fallar" : "saltar";
}

/** ¿El entorno pide fallar en lugar de saltarse? */
export function exigirSesion(): boolean {
  return process.env.EXIGIR_SESION === "1";
}

/** El error de una prueba a la que le falta `motivo` con `EXIGIR_SESION=1`. */
export function faltaSesion(motivo: string): Error {
  return new Error(`Falta ${motivo}: corre node scripts/sembrar-qa.mjs y el proyecto setup`);
}

/**
 * Dentro de una prueba (o de un `describe`): sin `hay`, la salta con «Falta <motivo>» o,
 * con `EXIGIR_SESION=1`, lanza el error.
 */
export function exigirOSaltar(
  t: { skip(condicion: boolean, motivo: string): void },
  hay: boolean,
  motivo: string,
): void {
  const decision = decidirSinSesion({ hay, exigir: exigirSesion() });
  if (decision === "fallar") throw faltaSesion(motivo);
  if (decision === "saltar") t.skip(true, `Falta ${motivo}`);
}
