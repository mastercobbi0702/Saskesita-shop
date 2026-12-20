import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";

/**
 * B6 T5 · «Preferencias de cookies» en el pie (E/P-08; Aviso §6 y §7: «Medición
 * de visitas: en «Preferencias de cookies», al pie de la página»; «Si eliges
 * «Solo esenciales», no se carga ninguna medición»).
 *
 * El botón del pie vuelve a mostrar el aviso de cookies con la decisión actual.
 * Retirar un «Aceptar» recarga la página: la medición de Vercel ya cargada no se
 * puede descargar de otra forma. Aceptar después de «Solo esenciales» no recarga.
 *
 * En local el script de Vercel responde 404, pero la petición sí sale: basta
 * para saber si la medición se cargó.
 */

const CLAVE = "saskesita_cookies_v1";
const SCRIPT_MEDICION = /\/_vercel\/insights\/script\.js/;

function avisoCookies(page: Page) {
  return page.getByRole("region", { name: "Aviso de cookies" });
}

function botonPreferencias(page: Page) {
  return page
    .getByRole("contentinfo")
    .getByRole("button", { name: "Preferencias de cookies" });
}

/** Guarda una decisión directamente en el navegador y recarga (sin addInitScript,
 *  que la volvería a escribir en cada recarga). */
async function decidirAntes(page: Page, valor: "1" | "esenciales") {
  await page.goto("/");
  await page.evaluate(
    ([clave, v]) => localStorage.setItem(clave, v),
    [CLAVE, valor] as const,
  );
  await page.reload();
  await page.waitForLoadState("networkidle").catch(() => {});
  await expect(avisoCookies(page)).toHaveCount(0);
}

test.describe("Preferencias de cookies en el pie", () => {
  test("tras «Aceptar», el pie vuelve a mostrar el aviso con la decisión actual", async ({
    page,
  }) => {
    await page.goto("/");
    const aviso = avisoCookies(page);
    await expect(aviso).toBeVisible();
    await expect(aviso).toContainText(
      "Usamos lo necesario para que la tienda funcione. Si aceptas, también medimos visitas con Vercel para mejorar la tienda.",
    );
    // Primera visita: todavía no hay decisión que recordar.
    await expect(aviso).not.toContainText("Ahora: elegiste");

    const script = page.waitForRequest(SCRIPT_MEDICION);
    await aviso.getByRole("button", { name: "Aceptar" }).click();
    await script;
    await expect(aviso).toBeHidden();

    await botonPreferencias(page).click();
    await expect(aviso).toBeVisible();
    await expect(aviso).toContainText("Ahora: elegiste «Aceptar».");
  });

  test("«Solo esenciales» después de «Aceptar» recarga y ya no mide", async ({
    page,
  }) => {
    await page.goto("/");
    const aviso = avisoCookies(page);
    const script = page.waitForRequest(SCRIPT_MEDICION);
    await aviso.getByRole("button", { name: "Aceptar" }).click();
    await script;
    await expect(aviso).toBeHidden();

    let pedidosDelScript = 0;
    page.on("request", (r) => {
      if (SCRIPT_MEDICION.test(r.url())) pedidosDelScript += 1;
    });

    await botonPreferencias(page).click();
    await expect(aviso).toBeVisible();
    const recarga = page.waitForEvent("load");
    await aviso.getByRole("button", { name: "Solo esenciales" }).click();
    await recarga;
    await page.waitForLoadState("networkidle").catch(() => {});

    expect(await page.evaluate((clave) => localStorage.getItem(clave), CLAVE)).toBe(
      "esenciales",
    );
    await expect(avisoCookies(page)).toHaveCount(0);
    expect(
      await page.evaluate(() => typeof (window as { va?: unknown }).va),
    ).toBe("undefined");
    expect(pedidosDelScript).toBe(0);
  });

  test("«Aceptar» después de «Solo esenciales» no recarga y empieza a medir", async ({
    page,
  }) => {
    await decidirAntes(page, "esenciales");
    await page.evaluate(() => {
      (window as { __sinRecarga?: boolean }).__sinRecarga = true;
    });

    await botonPreferencias(page).click();
    const aviso = avisoCookies(page);
    await expect(aviso).toBeVisible();
    await expect(aviso).toContainText("Ahora: elegiste «Solo esenciales».");

    const script = page.waitForRequest(SCRIPT_MEDICION);
    await aviso.getByRole("button", { name: "Aceptar" }).click();
    await script;
    await expect(aviso).toBeHidden();

    expect(
      await page.evaluate(() => (window as { __sinRecarga?: boolean }).__sinRecarga),
    ).toBe(true);
    expect(await page.evaluate((clave) => localStorage.getItem(clave), CLAVE)).toBe("1");
  });

  test("con el teclado: Tab hasta el botón, Enter y el foco pasa a «Solo esenciales»", async ({
    page,
  }) => {
    await decidirAntes(page, "1");

    // El botón va justo después del último enlace de la columna «Legal».
    await page
      .getByRole("contentinfo")
      .getByRole("link", { name: "Devoluciones", exact: true })
      .focus();
    await page.keyboard.press("Tab");
    await expect(botonPreferencias(page)).toBeFocused();

    await page.keyboard.press("Enter");
    const aviso = avisoCookies(page);
    await expect(aviso).toBeVisible();
    await expect(aviso.getByRole("button", { name: "Solo esenciales" })).toBeFocused();
  });
});
