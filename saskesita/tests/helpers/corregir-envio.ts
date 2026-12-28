/**
 * Parte 2 (0052) · «Corregir» en «Dirección de envío» del detalle del pedido, para las E2E.
 */
import { expect, type Locator, type Page } from "@playwright/test";

/** La sección «Dirección de envío» (aria-labelledby="titulo-direccion"). */
export const zonaDireccion = (page: Page): Locator => page.getByRole("region", { name: "Dirección de envío" });

/** Abre el formulario: reintenta el clic si cae antes de hidratar (el campo solo aparece ya hidratado). */
export async function abrirCorreccion(zona: Locator): Promise<void> {
  await expect(async () => {
    if (!(await zona.getByLabel("Nombre de quien recibe", { exact: true }).isVisible())) {
      await zona.getByRole("button", { name: "Corregir", exact: true }).click({ timeout: 2_000 });
    }
    await expect(zona.getByLabel("Nombre de quien recibe", { exact: true })).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
}

/** Llena los campos por su etiqueta exacta («Ciudad», «Código postal», «Motivo de la corrección»…). */
export async function llenarEntrega(zona: Locator, campos: Record<string, string>): Promise<void> {
  for (const [etiqueta, valor] of Object.entries(campos)) await zona.getByLabel(etiqueta, { exact: true }).fill(valor);
}

export const ENTREGA_NUEVA = {
  "Nombre de quien recibe": "Ana Corregida",
  "Calle y número": "Av. Nueva 22",
  Ciudad: "Chilpancingo",
  Estado: "Guerrero",
  "Código postal": "39000",
  "Teléfono (WhatsApp)": "744 555 1234",
  "Motivo de la corrección": "La clienta escribió mal su dirección",
};
