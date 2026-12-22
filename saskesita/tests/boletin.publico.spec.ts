import { test, expect } from "./fixtures";
import { TIENDA_ENCENDIDA } from "./helpers/entorno";

/**
 * Boletín del pie con la tienda APAGADA (S21; B6 T3, E/P-07): mientras no se
 * publique el Aviso de privacidad nuevo, la tienda web no recoge correos, así
 * que el pie no muestra el bloque «Boletín». La acción tampoco da de alta con
 * la tienda apagada (tests/integracion/acciones-boletin.test.ts).
 *
 * Con la tienda encendida (formulario, aviso corto, alta y validaciones), ver
 * boletin.encendido.spec.ts; la baja desde el enlace, boletin-baja.publico.spec.ts.
 */
test.describe("Boletín del pie con la tienda apagada", () => {
  test.skip(
    TIENDA_ENCENDIDA,
    "Solo con la tienda apagada. Encendida, el pie muestra el formulario con su aviso: boletin.encendido.spec.ts, en la misma pasada.",
  );
  for (const ruta of ["/", "/catalogo"]) {
    test(`${ruta}: el pie no muestra el bloque «Boletín» ni su campo de correo`, async ({ page }) => {
      await page.goto(ruta);
      const pie = page.getByRole("contentinfo");
      // El pie sí está (con sus columnas); solo falta el boletín.
      await expect(pie.getByRole("heading", { name: "Legal", exact: true })).toBeVisible();
      await expect(pie.getByRole("heading", { name: "Boletín", exact: true })).toHaveCount(0);
      await expect(pie.getByRole("textbox", { name: "Tu correo para el boletín" })).toHaveCount(0);
      await expect(pie.getByRole("form", { name: "Suscripción al boletín" })).toHaveCount(0);
      await expect(pie.getByRole("button", { name: "Suscribirme" })).toHaveCount(0);
    });
  }
});
