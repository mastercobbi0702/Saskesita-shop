/**
 * Baja del boletín desde el enlace «Darme de baja» de cada correo (B6 T3; E/P-07).
 * Funciona aun con la tienda apagada: quien se suscribió debe poder irse siempre.
 * Abrir el enlace no da de baja a nadie (un lector de correo que lo abre no borra
 * el correo): hay que confirmar con el botón, que es un POST (bajaBoletinAction).
 * Un código que no existe responde igual que una baja hecha. Los tres estados (confirmar,
 * «Listo» y el error) llevan su título y pasan axe con `wcag2a` y `wcag2aa` (B7 T0, 8; H1).
 */
import "./helpers/setup-ws";
import type { Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { test, expect } from "./fixtures";
import { admin } from "./helpers/clientes";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { consultaPg } from "./helpers/pedido-confiable";
import { axeDePagina } from "./helpers/axe";
import { accionConOrigen } from "./helpers/origen-accion";

/** axe sobre toda la página (B7 T0, 8), con el título de sus tres estados ya puesto (H1, helpers/axe.ts). */
async function sinViolaciones(page: Page): Promise<void> {
  const axe = await axeDePagina(page, "Dejar de recibir el boletín · Saskesita");
  expect(axe.violations).toEqual([]);
}

const filas = (correo: string) => consultaPg("select 1 from public.suscriptores where email = $1", [correo]);

test.describe("Boletín · baja desde el enlace del correo", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  test.afterAll(async () => {
    await consultaPg("delete from public.suscriptores where email like $1", [`${MARCA}-%`]);
  });

  test("abrir el enlace no borra; «Darme de baja» borra el correo de la lista", async ({ page }) => {
    const correo = `${MARCA}-boletin-baja@saskesita.test`;
    const alta = await admin().rpc("suscribir_boletin", { p_email: correo });
    expect(alta.error, alta.error?.message).toBeNull();
    const [{ baja_token }] = await consultaPg<{ baja_token: string }>(
      "select baja_token from public.suscriptores where email = $1",
      [correo],
    );

    await page.goto(`/boletin/baja/${baja_token}`);
    await expect(page.getByRole("heading", { name: "¿Ya no quieres recibir el boletín?" })).toBeVisible();
    await expect(
      page.getByText("Si te das de baja, borramos tu correo de la lista y no te enviaremos más boletines."),
    ).toBeVisible();
    expect(await filas(correo)).toHaveLength(1);
    await sinViolaciones(page);

    await page.getByRole("button", { name: "Darme de baja" }).click();
    await expect(page.getByRole("heading", { name: "Listo" })).toBeVisible();
    await expect(page.getByText("Borramos tu correo de la lista del boletín.")).toBeVisible();
    const catalogo = page.getByRole("link", { name: "Ver el catálogo" });
    await expect(catalogo).toHaveAttribute("href", "/catalogo");
    expect(await filas(correo)).toHaveLength(0);
    // «Ver el catálogo» aparece justo debajo del puntero que dio el clic: si Chromium le aplica
    // el hover (opacity-90) antes de que corra axe, mide el contraste del estado con el puntero
    // encima y no el de reposo (B7 T1, visto en la corrida completa). Se aleja el puntero y se
    // espera a que termine la transición.
    await page.mouse.move(0, 0);
    await expect(catalogo).toHaveCSS("opacity", "1");
    await sinViolaciones(page);
  });

  test("un código que no existe también muestra «Listo» (no revela qué códigos existen)", async ({ page }) => {
    await page.goto(`/boletin/baja/${randomUUID()}`);
    await page.getByRole("button", { name: "Darme de baja" }).click();
    await expect(page.getByRole("heading", { name: "Listo" })).toBeVisible();
    await expect(page.getByText("Borramos tu correo de la lista del boletín.")).toBeVisible();
  });

  test("si la baja falló, lo dice, ofrece intentarlo de nuevo y Contacto", async ({ page }) => {
    await page.goto(`/boletin/baja/${randomUUID()}?error=1`);
    await expect(page.getByRole("heading", { name: "No pudimos darte de baja" })).toBeVisible();
    await expect(
      page.getByText(
        "Intenta de nuevo en unos minutos o escríbenos desde Contacto y te damos de baja nosotros.",
      ),
    ).toBeVisible();
    await expect(page.getByRole("main").getByRole("link", { name: "Contacto" })).toHaveAttribute("href", "/contacto");
    await expect(page.getByRole("button", { name: "Darme de baja" })).toBeVisible();
    await sinViolaciones(page);
  });

  test("la página no se indexa", async ({ page }) => {
    await page.goto(`/boletin/baja/${randomUUID()}`);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex.*nofollow/);
  });

  // H3 · FX-09/4: «Darme de baja» es una acción del servidor que exige el mismo origen
  // (exigirMismoOrigen). Su POST real, con el token bueno, reenviado desde otro sitio o sin Origin
  // no borra el correo; sin Origin, Next deja pasar la petición y solo la acción la detiene. El
  // mismo botón desde la tienda web sí lo borra: el token era bueno.
  test("la baja pedida desde otro sitio o sin Origin no borra el correo; desde la tienda web sí", async ({ page }) => {
    const correo = `${MARCA}-boletin-baja-origen@saskesita.test`;
    const alta = await admin().rpc("suscribir_boletin", { p_email: correo });
    expect(alta.error, alta.error?.message).toBeNull();
    const [{ baja_token }] = await consultaPg<{ baja_token: string }>(
      "select baja_token from public.suscriptores where email = $1",
      [correo],
    );
    const boton = page.getByRole("button", { name: "Darme de baja" });

    for (const origen of ["https://otro.example", null]) {
      await page.goto(`/boletin/baja/${baja_token}`);
      const estado = await accionConOrigen(page, origen, () => boton.click());
      expect(estado, `Origin ${origen ?? "ausente"}`).toBe(500);
      await expect(page.getByRole("heading", { name: "Ups, ocurrió un error" })).toBeVisible();
      await expect(page.getByRole("heading", { name: "Listo" })).toHaveCount(0);
      expect(await filas(correo), `Origin ${origen ?? "ausente"}`).toHaveLength(1);
    }

    await page.goto(`/boletin/baja/${baja_token}`);
    await boton.click();
    await expect(page.getByRole("heading", { name: "Listo" })).toBeVisible();
    expect(await filas(correo)).toHaveLength(0);
  });
});
