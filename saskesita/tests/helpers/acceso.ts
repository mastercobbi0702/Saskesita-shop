/**
 * Ayudantes de acceso para las pruebas de inicio de sesión y de verificación
 * en dos pasos (B1).
 *
 * - `ipDePrueba()`: una IP propia por contexto, para no chocar con el límite
 *   de 10 inicios por minuto y por IP (`src/lib/auth/actions.ts`). Mismo
 *   patrón que la `x-real-ip` de `acciones-servidor.ts`.
 * - `nuevoContexto(browser)`: contexto SIN sesión (aunque el proyecto tenga
 *   `storageState`), con su IP y el banner de cookies ya aceptado.
 * - `entrarPorPantalla(page, …)`: llena /login y espera a salir de /login.
 * - `enrolarTotp(u)`: da de alta y verifica un factor TOTP en una usuaria de
 *   prueba. Nunca en la administradora compartida de `tests/.auth/admin.json`:
 *   cada prueba de 2FA crea la suya con `crearAdmin()`.
 */
import { randomInt, randomUUID } from "node:crypto";
import type {
  Browser,
  BrowserContext,
  BrowserContextOptions,
  Page,
} from "@playwright/test";
import type { UsuarioPrueba } from "./clientes";
import { codigoTotp } from "./totp";

let siguiente = 0;

/** IP privada de prueba `10.45.<n>.<m>`, distinta en cada llamada. */
export function ipDePrueba(): string {
  return `10.45.${randomInt(256)}.${(siguiente++ % 254) + 1}`;
}

export async function nuevoContexto(
  browser: Browser,
  opciones: BrowserContextOptions = {},
): Promise<BrowserContext> {
  const contexto = await browser.newContext({
    storageState: { cookies: [], origins: [] },
    ...opciones,
    extraHTTPHeaders: {
      ...opciones.extraHTTPHeaders,
      "x-real-ip": ipDePrueba(),
    },
  });
  await contexto.addInitScript(() => {
    try {
      localStorage.setItem("saskesita_cookies_v1", "1");
    } catch {
      /* sin storage */
    }
  });
  return contexto;
}

export async function entrarPorPantalla(
  page: Page,
  email: string,
  contrasena: string,
): Promise<void> {
  await page.goto("/login");
  await page.getByRole("textbox", { name: "Correo" }).fill(email);
  await page.getByRole("textbox", { name: "Contraseña" }).fill(contrasena);
  await page.getByRole("button", { name: "Iniciar sesión" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), {
    timeout: 15_000,
  });
}

/** Alta + reto + verificación de un factor TOTP; la sesión de `u.sb` queda en aal2. */
export async function enrolarTotp(
  u: UsuarioPrueba,
): Promise<{ factorId: string; secreto: string }> {
  const { data: alta, error: errAlta } = await u.sb.auth.mfa.enroll({
    factorType: "totp",
    friendlyName: `prueba-${randomUUID().slice(0, 8)}`,
  });
  if (errAlta || !alta)
    throw new Error(`enrolarTotp: alta fallida: ${errAlta?.message}`);
  const factorId = alta.id;
  const secreto = alta.totp.secret;

  const { data: reto, error: errReto } = await u.sb.auth.mfa.challenge({
    factorId,
  });
  if (errReto || !reto)
    throw new Error(`enrolarTotp: reto fallido: ${errReto?.message}`);

  const { error: errVerif } = await u.sb.auth.mfa.verify({
    factorId,
    challengeId: reto.id,
    code: codigoTotp(secreto),
  });
  if (errVerif)
    throw new Error(`enrolarTotp: verificación fallida: ${errVerif.message}`);

  return { factorId, secreto };
}
