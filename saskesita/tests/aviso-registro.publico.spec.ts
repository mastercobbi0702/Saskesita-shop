import { test, expect } from "./fixtures";
import { TIENDA_ENCENDIDA } from "./helpers/entorno";

/**
 * Aviso corto del registro (B6 T3, ajuste del maestro; E/P-10) con la tienda
 * APAGADA: como los demás avisos cortos, se publica el mismo día que el Aviso de
 * privacidad nuevo, así que /registro y /login no lo pintan todavía; el botón
 * «Continuar con Google» sigue igual. Encendida, ver aviso-registro.encendido.spec.ts.
 */
test.describe("Aviso corto del registro con la tienda apagada", () => {
  test.skip(
    TIENDA_ENCENDIDA,
    "Solo con la tienda apagada. Encendida, el aviso va arriba de «Continuar con Google»: aviso-registro.encendido.spec.ts, en la misma pasada.",
  );
  for (const ruta of ["/registro", "/login"]) {
    test(`${ruta}: «Continuar con Google» sin el aviso corto`, async ({ page }) => {
      await page.goto(ruta);
      await expect(page.getByRole("button", { name: "Continuar con Google" })).toBeVisible();
      await expect(page.getByText(/usa tu nombre y correo/)).toHaveCount(0);
    });
  }
});
