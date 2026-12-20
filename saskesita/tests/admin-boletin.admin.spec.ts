import "./helpers/setup-ws";
import { test, expect } from "./fixtures";
import { admin } from "./helpers/clientes";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { consultaPg } from "./helpers/pedido-confiable";

/**
 * Pruebas E2E del panel admin · Boletín (/panel/boletin), con sesión de
 * administradora (proyecto `admin`, sesión de `auth.setup.ts`).
 *
 * La tabla `suscriptores` no trae semilla: el listado puede estar vacío ("Aún
 * no hay suscriptores…") o con filas si alguna corrida previa suscribió
 * correos. Las aserciones de lectura cubren ambos escenarios y verifican que
 * sean COHERENTES con el contador del subtítulo.
 *
 * B6 T4 (E/P-07): la administradora da de baja a una persona («o
 * escribiéndonos», Aviso §6) y descarga la lista con el enlace de baja de cada
 * correo. Esas pruebas siembran y borran filas propias (`MARCA`); el archivo
 * corre en serie para que el contador no cambie a media prueba.
 */

test.describe.configure({ mode: "serial" });

const SUBTITULO = /^(\d+) suscriptor\(es\) activo\(s\) de (\d+)$/;

test.describe("Panel · Boletín (/panel/boletin)", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/panel/boletin");
  });

  test("muestra el encabezado 'Boletín' con el contador de suscriptores", async ({
    page,
  }) => {
    await expect(
      page.getByRole("heading", { name: "Boletín", exact: true, level: 1 }),
    ).toBeVisible();
    // Subtítulo con el conteo real: "N suscriptor(es) activo(s) de M".
    await expect(
      page.getByText(/^\d+ suscriptor\(es\) activo\(s\) de \d+$/),
    ).toBeVisible();
  });

  test("el enlace 'Boletín' del menú lateral queda marcado como activo", async ({
    page,
  }) => {
    const nav = page.getByRole("navigation", { name: "Secciones del panel" });
    await expect(
      nav.getByRole("link", { name: "Boletín", exact: true }),
    ).toHaveAttribute("aria-current", "page");
  });

  test("muestra la tabla de suscriptores con sus columnas o el estado vacío", async ({
    page,
  }) => {
    const vacio = page.getByText(/Aún no hay suscriptores/);

    if ((await vacio.count()) > 0) {
      // Estado vacío correcto: explica dónde está el formulario de alta.
      await expect(vacio).toBeVisible();
      await expect(
        page.getByText(/El formulario de suscripción está en el pie/),
      ).toBeVisible();
      await expect(page.getByRole("table")).toHaveCount(0);
    } else {
      // Con suscriptores: tabla con sus 4 columnas y filas con correo + estado.
      const tabla = page.getByRole("table");
      for (const col of ["Correo", "Estado", "Fecha", "Acciones"]) {
        await expect(
          tabla.getByRole("columnheader", { name: col, exact: true }),
        ).toBeVisible();
      }

      const filas = tabla.locator("tbody tr");
      const n = await filas.count();
      expect(n).toBeGreaterThanOrEqual(1);
      // Cada fila muestra un correo y su insignia Activo/Baja.
      for (let i = 0; i < n; i++) {
        await expect(filas.nth(i).getByText(/@/)).toBeVisible();
        await expect(
          filas.nth(i).getByText(/^(Activo|Baja)$/),
        ).toBeVisible();
      }
    }
  });

  test("el contador del subtítulo es coherente con el contenido de la página", async ({
    page,
  }) => {
    const subtitulo = page.getByText(
      /^\d+ suscriptor\(es\) activo\(s\) de \d+$/,
    );
    const texto = await subtitulo.innerText();
    const total = Number(/de (\d+)$/.exec(texto)?.[1]);
    expect(Number.isNaN(total)).toBe(false);

    if (total === 0) {
      // 0 suscriptores → estado vacío, sin tabla.
      await expect(page.getByText(/Aún no hay suscriptores/)).toBeVisible();
      await expect(page.getByRole("table")).toHaveCount(0);
    } else {
      // N suscriptores → exactamente N filas en el cuerpo de la tabla.
      await expect(page.getByRole("table").locator("tbody tr")).toHaveCount(
        total,
      );
    }
  });
});

test.describe("Panel · Boletín: dar de baja y descargar la lista (B6 T4)", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  test.afterAll(async () => {
    await consultaPg("delete from public.suscriptores where email like $1", [`${MARCA}-%`]);
  });

  /** Siembra un correo con la RPC del servidor (la misma que usa el pie). */
  async function sembrar(correo: string): Promise<string> {
    const alta = await admin().rpc("suscribir_boletin", { p_email: correo });
    expect(alta.error, alta.error?.message).toBeNull();
    const [{ baja_token }] = await consultaPg<{ baja_token: string }>(
      "select baja_token from public.suscriptores where email = $1",
      [correo],
    );
    return baja_token;
  }

  async function contador(page: import("@playwright/test").Page): Promise<[number, number]> {
    const texto = await page.getByText(SUBTITULO).innerText();
    const r = SUBTITULO.exec(texto)!;
    return [Number(r[1]), Number(r[2])];
  }

  test("una suscriptora nueva sube el contador en 1 y aparece en la tabla", async ({ page }) => {
    const correo = `${MARCA}-panel-alta@saskesita.test`;
    await page.goto("/panel/boletin");
    const [activos, total] = await contador(page);

    await sembrar(correo);
    await page.reload();

    expect(await contador(page)).toEqual([activos + 1, total + 1]);
    await expect(page.getByRole("row").filter({ hasText: correo })).toBeVisible();
  });

  test("«Dar de baja» pide confirmación y borra el correo de la lista", async ({ page }) => {
    const correo = `${MARCA}-panel-baja@saskesita.test`;
    await sembrar(correo);
    await page.goto("/panel/boletin");

    const fila = page.getByRole("row").filter({ hasText: correo });
    await fila.getByRole("button", { name: "Dar de baja" }).click();
    // B7 T0, 9: el diálogo se nombra con su título.
    const dialogo = page.getByRole("dialog", { name: "Dar de baja del boletín" });
    await expect(dialogo.getByRole("heading", { name: "Dar de baja del boletín" })).toBeVisible();
    await expect(dialogo.getByText(`¿Dar de baja a ${correo}? Se borra de la lista.`)).toBeVisible();
    await dialogo.getByRole("button", { name: "Sí, dar de baja" }).click();

    await expect(page.getByRole("row").filter({ hasText: correo })).toHaveCount(0);
    // B7 T0, 9: tras la recarga dura (bug de Next #86055), el aviso de lo que se hizo.
    await expect(page.getByRole("status").filter({ hasText: "Diste de baja" })).toHaveText(
      `Diste de baja a ${correo}.`,
    );
    expect(
      await consultaPg("select 1 from public.suscriptores where email = $1", [correo]),
    ).toHaveLength(0);
  });

  test("«No, volver» no borra a nadie", async ({ page }) => {
    const correo = `${MARCA}-panel-volver@saskesita.test`;
    await sembrar(correo);
    await page.goto("/panel/boletin");

    await page.getByRole("row").filter({ hasText: correo }).getByRole("button", { name: "Dar de baja" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "No, volver" }).click();

    await expect(page.getByRole("dialog")).toBeHidden();
    expect(
      await consultaPg("select 1 from public.suscriptores where email = $1", [correo]),
    ).toHaveLength(1);
  });

  test("«Descargar la lista» baja un CSV con el enlace de baja de cada correo", async ({ page }) => {
    const correo = `${MARCA}-panel-lista@saskesita.test`;
    const token = await sembrar(correo);
    await page.goto("/panel/boletin");

    await expect(page.getByRole("link", { name: "Descargar la lista" })).toHaveAttribute(
      "href",
      "/panel/boletin/lista",
    );
    await expect(page.getByRole("heading", { name: "Cómo enviar un boletín" })).toBeVisible();
    await expect(page.getByText(/Antes de cada envío, descarga la lista y súbela completa/)).toBeVisible();

    const r = await page.request.get("/panel/boletin/lista");
    expect(r.status()).toBe(200);
    expect(r.headers()["content-type"]).toMatch(/^text\/csv/);
    expect(r.headers()["content-disposition"]).toMatch(
      /^attachment; filename="boletin-\d{4}-\d{2}-\d{2}\.csv"$/,
    );
    expect(r.headers()["cache-control"]).toContain("no-store");
    // Bytes, no `text()`: el BOM (B7 T0, 1) es lo que hace que Excel lea los acentos.
    const csv = (await r.body()).toString("utf8");
    expect(csv.startsWith("\uFEFFcorreo,enlace_baja\r\n")).toBe(true);
    expect(csv).toMatch(
      new RegExp(`\\r\\n${correo.replace(/[.]/g, "\\.")},https?://[^,\\r\\n]+/boletin/baja/${token}\\r\\n`),
    );
  });
});
