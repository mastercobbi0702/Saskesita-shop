import { test, expect } from "./fixtures";

/**
 * CSP endurecida por nonce (`src/proxy.ts`), sin sesión.
 *
 * Qué verifica:
 *  1. Las respuestas HTML llegan con una Content-Security-Policy enforcing
 *     cuyo `script-src` lleva 'nonce-…' y 'strict-dynamic' y ya NO lleva
 *     'unsafe-inline'; `style-src` SÍ conserva 'unsafe-inline' (Tailwind v4 y
 *     Next inyectan estilos inline).
 *  2. El nonce es distinto en cada request (si fuera fijo no protegería nada).
 *  3. La página HIDRATA de verdad bajo la política: una interacción que
 *     requiere JavaScript (agregar al carrito) funciona y la consola no
 *     registra violaciones de CSP ("Refused to execute/load…").
 *  4. La cabecera Content-Security-Policy-Report-Only de ensayo ya se retiró.
 *
 * No crea datos: usa el producto simple del seed.
 */

/** Producto de contado del seed, estable para la ficha. */
const SLUG = "figura-nendoroid-sakura";

/** Rutas representativas: home y una ficha (antes ISR, hoy dinámica). */
const RUTAS = ["/", `/producto/${SLUG}`];

/** Devuelve el valor de una directiva dentro de una CSP ("" si no existe). */
function directiva(csp: string, nombre: string): string {
  return (
    csp
      .split(";")
      .map((parte) => parte.trim())
      .find((parte) => parte === nombre || parte.startsWith(`${nombre} `)) ?? ""
  );
}

/** Extrae el valor del nonce de una CSP (undefined si no hay). */
function extraerNonce(csp: string | undefined): string | undefined {
  return csp?.match(/'nonce-([^']+)'/)?.[1];
}

test.describe("CSP endurecida por nonce", () => {
  for (const ruta of RUTAS) {
    test(`${ruta}: script-src con nonce y sin 'unsafe-inline'; sin Report-Only`, async ({
      page,
    }) => {
      const respuesta = await page.goto(ruta);
      expect(respuesta).not.toBeNull();
      const cabeceras = respuesta!.headers();

      // Llega la CSP enforcing emitida por el proxy.
      const csp = cabeceras["content-security-policy"];
      expect(csp, "debe llegar la cabecera Content-Security-Policy").toBeTruthy();

      // script-src endurecido: nonce + strict-dynamic, sin 'unsafe-inline'.
      const scriptSrc = directiva(csp!, "script-src");
      expect(scriptSrc).toContain("'nonce-");
      expect(scriptSrc).toContain("'strict-dynamic'");
      expect(scriptSrc).not.toContain("'unsafe-inline'");

      // style-src SÍ conserva 'unsafe-inline' (estilos inline de Tailwind/Next).
      expect(directiva(csp!, "style-src")).toContain("'unsafe-inline'");

      // La Report-Only era el ensayo del endurecimiento; ya no debe emitirse.
      expect(cabeceras["content-security-policy-report-only"]).toBeUndefined();
    });
  }

  test("el nonce cambia en cada request", async ({ request }) => {
    const primera = await request.get("/");
    const segunda = await request.get("/");

    const nonce1 = extraerNonce(primera.headers()["content-security-policy"]);
    const nonce2 = extraerNonce(segunda.headers()["content-security-policy"]);

    expect(nonce1).toBeTruthy();
    expect(nonce2).toBeTruthy();
    expect(nonce1).not.toBe(nonce2);
  });

  test("la ficha hidrata bajo la política: agregar al carrito sin violaciones de CSP", async ({
    page,
  }) => {
    // Captura cualquier violación de CSP que el navegador reporte en consola
    // ("Refused to execute inline script…", "Refused to load the script…").
    const violaciones: string[] = [];
    page.on("console", (mensaje) => {
      const texto = mensaje.text();
      // Solo violaciones REALES de CSP: el mensaje del navegador siempre cita la
      // directiva ("…violates the following Content Security Policy directive…").
      // Se excluye el 404 local de /_vercel/insights (bloqueo por MIME/nosniff
      // al correr fuera de Vercel, no por CSP).
      if (/Content Security Policy/i.test(texto)) {
        violaciones.push(texto);
      }
    });

    await page.goto(`/producto/${SLUG}`);

    // Interacción que exige React hidratado: agregar al carrito debe mostrar
    // la confirmación en la ficha y actualizar el globo del header.
    await page.getByRole("button", { name: "Agregar al carrito" }).click();
    await expect(page.getByText("¡Agregado al carrito!")).toBeVisible();
    await expect(page.getByRole("link", { name: "Carrito (1)" })).toBeVisible();

    expect(
      violaciones,
      `la consola registró violaciones de CSP:\n${violaciones.join("\n")}`,
    ).toHaveLength(0);
  });

  test("la home hidrata bajo la política sin violaciones de CSP", async ({
    page,
  }) => {
    const violaciones: string[] = [];
    page.on("console", (mensaje) => {
      const texto = mensaje.text();
      // Solo violaciones REALES de CSP: el mensaje del navegador siempre cita la
      // directiva ("…violates the following Content Security Policy directive…").
      // Se excluye el 404 local de /_vercel/insights (bloqueo por MIME/nosniff
      // al correr fuera de Vercel, no por CSP).
      if (/Content Security Policy/i.test(texto)) {
        violaciones.push(texto);
      }
    });

    await page.goto("/");

    // El banner de cookies es un componente cliente: aceptar y que desaparezca
    // exige JavaScript hidratado (no funciona con HTML muerto).
    const banner = page.getByRole("region", { name: "Aviso de cookies" });
    await expect(banner).toBeVisible();
    await banner.getByRole("button", { name: "Aceptar" }).click();
    await expect(banner).toHaveCount(0);

    expect(
      violaciones,
      `la consola registró violaciones de CSP:\n${violaciones.join("\n")}`,
    ).toHaveLength(0);
  });
});
