/**
 * H4 · «Pedidos» del panel con la sesión de la auxiliar (matriz R15, PANT-PANEL/15).
 *
 * La auxiliar también trabaja en /panel/pedidos (permisos.ts: pedidos → administradora y auxiliar).
 * Con su sesión guardada (la cuenta QA de scripts/sembrar-qa.mjs; tests/auth.setup.ts la deja en
 * tests/.auth/auxiliar.json):
 *  - ve la lista con los pedidos de esta corrida; el chip «Pagado» y la dirección ?estado=por_validar
 *    dejan solo los de ese estado, con la cuenta de la base, y «Ver» abre el detalle;
 *  - en el detalle no le aparece lo que es solo de la administradora («Corregir correo»,
 *    «Bonificación» y «✕ Cancelar pedido» con un pago aprobado), que la administradora sí ve en el
 *    mismo pedido; lo suyo («Reenviar enlace») sí;
 *  - si manda a mano «Corregir correo» (la misma petición que manda el botón de la administradora),
 *    el servidor la rechaza (ROL_INSUFICIENTE) y el correo del pedido no cambia.
 * Proyecto `dinero`; también corre con la tienda encendida (`TIENDA_ENCENDIDA=1`). Todo lleva la MARCA.
 */
import "./helpers/setup-ws";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { crearAdmin, type UsuarioPrueba } from "./helpers/clientes";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { aprobarPorRpc, ESTADO_SESION, HAY_SESION_ADMIN } from "./helpers/panel-cobro";
import { conComprobante, consultaPg } from "./helpers/pedido-confiable";
import { pedidoDe, pedir, type PedidoCreado } from "./helpers/pedido-y-pago";
import { esPeticionDeLaAccion } from "./helpers/peticion-accion";
import { exigirOSaltar } from "./helpers/sesion";
import { asegurarConfig, crearVariante, limpiarTodo } from "./helpers/siembra";
import { ir } from "./helpers/simulacion";

const SESION_AUXILIAR = "tests/.auth/auxiliar.json";
const HAY_SESION_AUXILIAR = existsSync(resolve(process.cwd(), SESION_AUXILIAR));
test.use({ storageState: HAY_SESION_AUXILIAR ? SESION_AUXILIAR : { cookies: [], origins: [] } });

const POR_PAGINA = 25; // /panel/pedidos
const ETIQUETA = { por_validar: "Por validar", pagado: "Pagado" } as const;
type Estado = keyof typeof ETIQUETA;

const numeroDe = (p: PedidoCreado) => p.numero.replace(/^#+/, "");
const estadoDe = async (id: string) =>
  (await consultaPg<{ estado: string }>("select estado::text as estado from public.pedidos where id = $1", [id]))[0].estado;

/** El contenido de la pantalla (mientras llega por partes, Next guarda una copia oculta fuera de él). */
const contenido = (page: Page) => page.locator("#contenido");
/** La fila de un pedido en /panel/pedidos, por su número. */
const fila = (page: Page, p: PedidoCreado) => contenido(page).getByRole("row").filter({ hasText: `#${numeroDe(p)}` });

/**
 * Deja en pantalla la página de la lista (con el filtro, si hay) donde sale `p` y la revisa contra la
 * base: su fila y la cuenta de arriba. Otras pruebas siembran pedidos a la vez: se reintenta.
 */
async function verEnLaLista(page: Page, p: PedidoCreado, estado: Estado | null): Promise<void> {
  const donde = estado ? `estado = '${estado}'` : "true";
  await expect(async () => {
    const [{ antes, total }] = await consultaPg<{ antes: number; total: number }>(
      `select count(*) filter (where creado_en > (select creado_en from public.pedidos where id = $1))::int as antes,
              count(*)::int as total
         from public.pedidos where ${donde}`,
      [p.id],
    );
    const pagina = Math.floor(antes / POR_PAGINA);
    const ruta = `/panel/pedidos${estado ? `?estado=${estado}` : ""}`;
    if (pagina > 0) await page.goto(`${ruta}${estado ? "&" : "?"}pagina=${pagina}`);
    else if (new URL(page.url()).pathname + new URL(page.url()).search !== ruta) await page.goto(ruta);
    else await page.reload();
    await expect(fila(page, p)).toHaveCount(1, { timeout: 3_000 });
    await expect(contenido(page).getByText(estado ? `${total} pedido(s) con este estado` : `${total} pedidos en total`)).toBeVisible({
      timeout: 1_000,
    });
  }).toPass({ timeout: 30_000 });
}

/** Las insignias de estado de la página de la lista que está en pantalla. */
async function insignias(page: Page): Promise<string[]> {
  return (await contenido(page).locator("tbody tr td:nth-child(6)").allTextContents()).map((t) => t.trim());
}

test.describe("E2E · Pedidos del panel con la sesión de la auxiliar (PANT-PANEL/15)", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  test.skip(!HAY_SESION_ADMIN, "Sin sesión de admin (auth.setup): se omite.");
  exigirOSaltar(test, HAY_SESION_AUXILIAR, `la sesión de la auxiliar (${SESION_AUXILIAR})`);

  let jefa: UsuarioPrueba;
  test.beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin("administradora");
  });
  test.afterAll(async () => {
    await limpiarTodo();
  });

  /** Un pedido de una pieza con su comprobante por revisar («Por validar») o ya aprobado («Pagado»). */
  async function sembrar(estado: Estado, precio: number): Promise<PedidoCreado> {
    const v = await crearVariante({ precio, stock: 3, nombre: `${MARCA} Pedido de la auxiliar ${precio}` });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    if (estado === "pagado") await aprobarPorRpc(jefa, p);
    else await conComprobante(p.pagoId);
    expect(await estadoDe(p.id)).toBe(estado);
    return p;
  }

  test("la auxiliar ve la lista, filtra por estado y abre el detalle", async ({ page }) => {
    test.setTimeout(120_000);
    const porValidar = await sembrar("por_validar", 410);
    const pagado = await sembrar("pagado", 420);

    // «Todos»: los dos pedidos, cada uno con su insignia.
    await ir(page, "/panel/pedidos");
    await expect(contenido(page).getByRole("heading", { level: 1, name: "Pedidos" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Todos", exact: true })).toBeVisible();
    await verEnLaLista(page, porValidar, null);
    await expect(fila(page, porValidar).getByText("Por validar", { exact: true })).toBeVisible();
    await verEnLaLista(page, pagado, null);
    await expect(fila(page, pagado).getByText("Pagado", { exact: true })).toBeVisible();

    // El chip «Pagado»: solo pagados; el suyo sí y el que está por validar no.
    await ir(page, "/panel/pedidos");
    await page.getByRole("link", { name: "Pagado", exact: true }).click();
    await expect(page).toHaveURL(/\/panel\/pedidos\?estado=pagado$/);
    await verEnLaLista(page, pagado, "pagado");
    expect(new Set(await insignias(page))).toEqual(new Set([ETIQUETA.pagado]));
    await expect(fila(page, porValidar)).toHaveCount(0);

    // Con la dirección: solo los que están por validar.
    await ir(page, "/panel/pedidos?estado=por_validar");
    await verEnLaLista(page, porValidar, "por_validar");
    expect(new Set(await insignias(page))).toEqual(new Set([ETIQUETA.por_validar]));
    await expect(fila(page, pagado)).toHaveCount(0);

    // «Ver» abre su detalle con lo de la base.
    const { email } = await pedidoDe(porValidar.id);
    await fila(page, porValidar).getByRole("link", { name: "Ver" }).click();
    await expect(page).toHaveURL(new RegExp(`/panel/pedidos/${porValidar.id}$`));
    await expect(page.getByRole("heading", { level: 1, name: `Pedido #${numeroDe(porValidar)}` })).toBeVisible();
    await expect(contenido(page).locator("header").getByText("Por validar", { exact: true })).toBeVisible();
    await expect(contenido(page).getByText(`${MARCA} Pedido de la auxiliar 410`)).toBeVisible();
    await expect(page.getByRole("region", { name: "Cliente" }).getByText(String(email), { exact: true })).toBeVisible();
    await expect(page.getByRole("region", { name: "Pagos" })).toBeVisible();
    // Con el comprobante por revisar, lo manda a Comprobantes (su sección) antes de cancelar.
    await expect(page.getByRole("region", { name: "Cancelar pedido" }).getByRole("link", { name: "Comprobantes" })).toHaveAttribute(
      "href",
      `/panel/validacion-pagos?pedido=${porValidar.id}`,
    );
  });

  test("en el detalle no le aparece lo que es solo de la administradora y el servidor se lo rechaza", async ({
    page,
    browser,
    baseURL,
  }) => {
    test.setTimeout(120_000);
    const origen = new URL(baseURL!).origin;
    const pagado = await sembrar("pagado", 430);
    const correo = String((await pedidoDe(pagado.id)).email);
    const motivo = "Se equivocó al escribirlo";

    // Control: en el mismo pedido la administradora sí lo ve, y su «Corregir correo» pasa la revisión
    // del rol (con un correo que la base no acepta: no cambia nada). Se guarda la petición del botón.
    const ctx = await browser.newContext({ storageState: ESTADO_SESION });
    let peticion: { url: string; cabeceras: Record<string, string>; cuerpo: string };
    try {
      const pj = await ctx.newPage();
      await ir(pj, `/panel/pedidos/${pagado.id}`);
      await expect(pj.getByRole("heading", { level: 1, name: `Pedido #${numeroDe(pagado)}` })).toBeVisible();
      await expect(pj.getByRole("region", { name: "Bonificación" })).toBeVisible();
      await expect(
        pj.getByRole("region", { name: "Cancelar pedido" }).getByRole("button", { name: "✕ Cancelar pedido" }),
      ).toBeVisible();
      const cliente = pj.getByRole("region", { name: "Cliente" });
      // Un clic antes de hidratar no abre nada: se vuelve a pulsar.
      await expect(async () => {
        await cliente.getByRole("button", { name: "Corregir correo" }).click({ timeout: 2_000 });
        await expect(cliente.getByLabel("Correo correcto")).toBeVisible({ timeout: 1_000 });
      }).toPass({ timeout: 20_000 });
      await cliente.getByLabel("Correo correcto").fill("sin-arroba");
      await cliente.getByLabel("Motivo de la corrección").fill(motivo);
      const [req] = await Promise.all([
        pj.waitForRequest((r) => esPeticionDeLaAccion(r, origen)),
        cliente.getByRole("button", { name: "Guardar correo" }).click(),
      ]);
      await expect(cliente.getByRole("alert")).toHaveText("El correo no es válido.");
      expect(JSON.parse(req.postData() ?? "null")).toEqual([pagado.id, "sin-arroba", motivo]);
      peticion = { url: req.url(), cabeceras: await req.allHeaders(), cuerpo: req.postData()! };
    } finally {
      await ctx.close();
    }

    // La auxiliar, en el mismo pedido: lo suyo sí; lo de la administradora, no.
    await ir(page, `/panel/pedidos/${pagado.id}`);
    await expect(page.getByRole("heading", { level: 1, name: `Pedido #${numeroDe(pagado)}` })).toBeVisible();
    const cliente = page.getByRole("region", { name: "Cliente" });
    await expect(cliente.getByText(correo, { exact: true })).toBeVisible();
    await expect(cliente.getByRole("button", { name: "Reenviar enlace" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Corregir correo" })).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Bonificación" })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Compensaciones" })).toHaveCount(0);
    await expect(
      page
        .getByRole("region", { name: "Cancelar pedido" })
        .getByText("Este pedido tiene pagos aprobados: solo la administradora puede cancelarlo."),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "✕ Cancelar pedido" })).toHaveCount(0);

    // A mano, con su sesión, la misma petición con un correo válido: el servidor la rechaza.
    const cabeceras = Object.fromEntries(
      Object.entries(peticion.cabeceras).filter(([k]) => !["cookie", "content-length", "host"].includes(k) && !k.startsWith(":")),
    );
    const otro = `${MARCA}-corregido@saskesita.test`;
    const r = await page.request.post(peticion.url, { headers: cabeceras, data: JSON.stringify([pagado.id, otro, motivo]) });
    expect(r.status()).toBe(200);
    expect(await r.text()).toContain('"codigo":"ROL_INSUFICIENTE"');
    expect((await pedidoDe(pagado.id)).email).toBe(correo);
    const auditoria = await consultaPg(
      "select 1 from public.auditoria_pedidos where registro_id = $1 and accion = 'CORREGIR_CORREO'",
      [pagado.id],
    );
    expect(auditoria).toHaveLength(0);
  });
});
