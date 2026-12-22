/**
 * B7-bis T6 · Postventa y dinero del lado de la clienta, de la pantalla a la base (área 5 de la
 * matriz y FX-01/7):
 *  - F1/7 y FX-01/7 · la guía que la dueña captura en el panel le llega a la clienta: «Mi pedido»
 *    (por su enlace) y «Mi cuenta» (con su sesión) muestran la paquetería, la guía y «Rastrear en …»
 *    con el enlace de esa paquetería; si la dueña corrige la guía, cambia en las dos.
 *  - F3/2 y F3/3 · con su sesión cancela un pedido pagado sin código, nace la compensación
 *    «revocacion» por el 100 % y ve a qué puede elegir (también por su enlace).
 *  - F3/4 · con el comprobante en revisión cancela con su sesión; la ronda pasa a «Pagos tardíos»
 *    marcada «La clienta canceló» y la dueña registra el pago y compensa: a la clienta le aparece
 *    lo que puede elegir.
 * Proyecto `dinero`: la dueña con la sesión de la administradora (auth.setup); cada clienta en un
 * contexto aparte con su IP (R14), por su enlace o entrando por /login. También corre en la pasada
 * con la tienda encendida (`TIENDA_ENCENDIDA=1`). Todo lo sembrado lleva la MARCA.
 */
import "./helpers/setup-ws";
import type { Browser, BrowserContext, Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { entrarPorPantalla, ipDePrueba, nuevoContexto } from "./helpers/acceso";
import { crearAdmin, crearUsuario, type UsuarioPrueba } from "./helpers/clientes";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { adjuntarArchivo, aprobarPorRpc, ESTADO_SESION, HAY_SESION_ADMIN, PNG_1X1, tarjetaDe } from "./helpers/panel-cobro";
import { borrarSubidasDePrueba, consultaPg } from "./helpers/pedido-confiable";
import { pedir, type PedidoCreado } from "./helpers/pedido-y-pago";
import { asegurarConfig, crearVariante, inventarioDe, limpiarTodo } from "./helpers/siembra";
import { ir, mxn, pulsarHasta } from "./helpers/simulacion";
import { RASTREADORES } from "../src/lib/rastreo";

test.use({ storageState: ESTADO_SESION });

const ENVIO = 200; // Estafeta, asegurarConfig()
/** Hoy en la tienda, `AAAA-MM-DD`. */
const hoyTienda = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" }).format(new Date());

/** La clienta con su sesión: contexto propio (su IP) y entra por /login. */
async function conSesion(browser: Browser, u: UsuarioPrueba): Promise<{ contexto: BrowserContext; page: Page }> {
  const contexto = await nuevoContexto(browser);
  const page = await contexto.newPage();
  await entrarPorPantalla(page, u.email, u.password);
  return { contexto, page };
}

/** «Mi pedido» por el enlace privado, en un contexto sin sesión y con su IP. */
async function porEnlace(browser: Browser, p: PedidoCreado): Promise<{ contexto: BrowserContext; page: Page }> {
  const contexto = await nuevoContexto(browser);
  const page = await contexto.newPage();
  await page.goto(`/p/${p.respuesta.token as string}`);
  await expect(page).toHaveURL(new RegExp(`/pedido/${p.numero}$`));
  return { contexto, page };
}

const pedidoLeido = async (id: string) =>
  (
    await consultaPg<{ estado: string; origen: string | null; paqueteria: string | null; guia: string | null }>(
      `select estado::text as estado, cancelado_origen as origen, paqueteria::text as paqueteria, guia_tracking as guia
         from public.pedidos where id = $1`,
      [id],
    )
  )[0];

const codigosDeCancelacion = async (pedidoId: string) =>
  (
    await consultaPg<{ n: number }>(
      "select count(*)::int as n from public.codigos_acceso where pedido_id = $1 and proposito = 'cancelar_compra'",
      [pedidoId],
    )
  )[0].n;

test.describe("E2E · B7-bis T6: postventa y dinero del lado de la clienta (área 5)", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  test.skip(!HAY_SESION_ADMIN, "Sin sesión de admin (auth.setup): se omite.");

  let jefa: UsuarioPrueba;
  const subidos: string[] = [];

  test.beforeAll(async () => {
    test.setTimeout(120_000);
    await asegurarConfig();
    jefa = await crearAdmin();
  });
  test.beforeEach(async ({ page }) => {
    await page.setExtraHTTPHeaders({ "x-real-ip": ipDePrueba() });
  });
  test.afterAll(async () => {
    await borrarSubidasDePrueba(subidos);
    await limpiarTodo();
  });

  test("la guía que la dueña captura en el panel sale en «Mi pedido» y en «Mi cuenta» con «Rastrear en …» (F1/7, FX-01/7)", async ({
    page,
    browser,
  }) => {
    test.setTimeout(180_000);
    const clienta = await crearUsuario();
    const v = await crearVariante({ precio: 450, stock: 3 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }], { email: clienta.email, sb: clienta.sb });
    await aprobarPorRpc(jefa, p);
    const guia = `${MARCA}FX17`.toUpperCase();

    // 1. La dueña: FedEx y la guía, «Marcar como enviado».
    await ir(page, `/panel/pedidos/${p.id}`);
    const acciones = page.locator("section").filter({ has: page.getByRole("heading", { name: "Acciones", exact: true }) });
    await acciones.getByRole("button", { name: /FedEx/ }).click();
    await acciones.getByPlaceholder("Número de guía de la paquetería…").fill(guia);
    await pulsarHasta(
      acciones.getByRole("button", { name: "✓ Marcar como enviado" }),
      async () => (await pedidoLeido(p.id)).estado === "enviado",
    );
    expect(await pedidoLeido(p.id)).toMatchObject({ estado: "enviado", paqueteria: "fedex", guia });

    /** Lo que ve la clienta: «FedEx · Guía …» y el botón con el enlace de la paquetería. */
    const veLaGuia = async (vista: Page, nombre: string, url: string, guiaVista: string, copiar: boolean) => {
      const principal = vista.getByRole("main");
      await expect(principal.getByText(`${nombre} · Guía ${guiaVista}`)).toBeVisible();
      const rastrear = principal.getByRole("link", { name: `Rastrear en ${nombre}` });
      await expect(rastrear).toHaveAttribute("href", url);
      await expect(rastrear).toHaveAttribute("target", "_blank");
      await expect(principal.getByRole("button", { name: "Copiar guía" })).toHaveCount(copiar ? 1 : 0);
    };

    // 2. La clienta por su enlace («Mi pedido») y con su sesión («Mi cuenta»).
    const enlace = await porEnlace(browser, p);
    const cuenta = await conSesion(browser, clienta);
    try {
      // FedEx acepta la guía en la URL: el enlace lleva directo a su envío.
      await veLaGuia(enlace.page, "FedEx", RASTREADORES.fedex.url(guia), guia, false);
      expect(RASTREADORES.fedex.url(guia)).toContain(`trknbr=${guia}`);
      await ir(cuenta.page, `/cuenta/pedidos/${p.numero}`);
      await veLaGuia(cuenta.page, "FedEx", RASTREADORES.fedex.url(guia), guia, false);

      // 3. La dueña corrige: era Estafeta con otra guía («Actualizar guía», el estado no cambia).
      const nueva = `${guia}B`;
      await ir(page, `/panel/pedidos/${p.id}`);
      await acciones.getByRole("button", { name: /Estafeta/ }).click();
      await acciones.getByPlaceholder("Número de guía de la paquetería…").fill(nueva);
      await pulsarHasta(
        acciones.getByRole("button", { name: "Actualizar guía" }),
        async () => (await pedidoLeido(p.id)).guia === nueva,
      );
      expect(await pedidoLeido(p.id)).toMatchObject({ estado: "enviado", paqueteria: "estafeta", guia: nueva });

      // Estafeta no acepta la guía en la URL: su página de rastreo y «Copiar guía».
      await ir(enlace.page, `/pedido/${p.numero}`);
      await veLaGuia(enlace.page, "Estafeta", RASTREADORES.estafeta.url(nueva), nueva, true);
      await ir(cuenta.page, `/cuenta/pedidos/${p.numero}`);
      await veLaGuia(cuenta.page, "Estafeta", RASTREADORES.estafeta.url(nueva), nueva, true);
    } finally {
      await enlace.contexto.close();
      await cuenta.contexto.close();
    }
  });

  test("con su sesión cancela un pedido pagado sin código: la revocación por el 100 % y lo que puede elegir (F3/2, F3/3)", async ({
    browser,
  }) => {
    test.setTimeout(150_000);
    const clienta = await crearUsuario();
    const v = await crearVariante({ precio: 520, stock: 3 });
    const antes = await inventarioDe(v.varianteId);
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }], { email: clienta.email, sb: clienta.sb });
    await aprobarPorRpc(jefa, p);
    const total = 520 + ENVIO;
    expect((await pedidoLeido(p.id)).estado).toBe("pagado");

    const cuenta = await conSesion(browser, clienta);
    try {
      await ir(cuenta.page, `/cuenta/pedidos/${p.numero}`);
      const principal = cuenta.page.getByRole("main");
      await expect(principal.getByRole("heading", { name: "Cancelar mi compra" })).toBeVisible();
      // Con su sesión basta confirmar: no se pide ni se manda código.
      const confirmar = principal.getByRole("button", { name: "Confirmar la cancelación" });
      await expect(async () => {
        if (!(await confirmar.isVisible())) await principal.getByRole("button", { name: "Cancelar mi compra" }).click({ timeout: 2_000 });
        await expect(confirmar).toBeVisible({ timeout: 2_000 });
      }).toPass({ timeout: 30_000 });
      await expect(principal.getByLabel("Código de 6 dígitos")).toHaveCount(0);
      await confirmar.click();
      // Con dinero pagado, la recarga cambia la tarjeta de cancelar por la de lo que puede elegir.
      await expect.poll(async () => (await pedidoLeido(p.id)).estado, { timeout: 15_000 }).toBe("cancelado");
      expect(await pedidoLeido(p.id)).toMatchObject({ estado: "cancelado", origen: "clienta" });
      expect(await codigosDeCancelacion(p.id), "sin código").toBe(0);
      const comps = await consultaPg<{ causa: string; estado: string; pago: number; saldo: number; opciones: string[] }>(
        `select causa::text as causa, estado::text as estado, monto_de_pago::float8 as pago,
                monto_de_saldo::float8 as saldo, opciones::text[] as opciones
           from public.compensaciones where pedido_id = $1`,
        [p.id],
      );
      expect(comps).toEqual([
        { causa: "revocacion", estado: "esperando_eleccion", pago: total, saldo: 0, opciones: ["reembolso", "credito"] },
      ]);
      expect(await inventarioDe(v.varianteId), "la pieza vuelve al inventario").toEqual(antes);

      // F3/3: tras la recarga, a qué puede elegir (con el 100 %: la pieza y el envío).
      const titulo = `Tienes ${mxn(total)} a tu favor por tu cancelación`;
      await expect(principal.getByRole("heading", { name: titulo })).toBeVisible({ timeout: 15_000 });
      await expect(principal.getByRole("radio", { name: "Reembolso a mi cuenta bancaria" })).toBeVisible();
      await expect(principal.getByRole("radio", { name: "Saldo a favor en la tienda", exact: true })).toBeVisible();

      // Y lo mismo por su enlace («Mi pedido»).
      const enlace = await porEnlace(browser, p);
      try {
        const otro = enlace.page.getByRole("main");
        await expect(otro.getByRole("heading", { name: titulo })).toBeVisible();
        await expect(otro.getByRole("radio", { name: "Reembolso a mi cuenta bancaria" })).toBeVisible();
      } finally {
        await enlace.contexto.close();
      }
    } finally {
      await cuenta.contexto.close();
    }
  });

  test("con el comprobante en revisión cancela; en «Pagos tardíos» la dueña registra el pago y compensa (F3/4)", async ({
    page,
    browser,
  }) => {
    test.setTimeout(180_000);
    const clienta = await crearUsuario();
    const v = await crearVariante({ precio: 350, stock: 3 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }], { email: clienta.email, sb: clienta.sb });
    subidos.push(await adjuntarArchivo(jefa, p, PNG_1X1, "image/png", "png"));
    expect((await pedidoLeido(p.id)).estado).toBe("por_validar");
    const [{ monto }] = await consultaPg<{ monto: number }>("select monto::float8 as monto from public.pagos where id = $1", [
      p.pagoId,
    ]);

    // 1. La clienta, con su sesión, cancela mientras su comprobante está en revisión.
    const cuenta = await conSesion(browser, clienta);
    try {
      await ir(cuenta.page, `/cuenta/pedidos/${p.numero}`);
      const principal = cuenta.page.getByRole("main");
      const confirmar = principal.getByRole("button", { name: "Confirmar la cancelación" });
      await expect(async () => {
        if (!(await confirmar.isVisible())) await principal.getByRole("button", { name: "Cancelar mi compra" }).click({ timeout: 2_000 });
        await expect(confirmar).toBeVisible({ timeout: 2_000 });
      }).toPass({ timeout: 30_000 });
      await confirmar.click();
      // «Cancelaste tu compra. Te escribimos por correo.» dura hasta que la recarga quita la tarjeta de
      // cancelar (ConfirmarConCodigo): lo que queda es lo que dice «Lo que sigue» del pedido cancelado.
      await expect.poll(async () => (await pedidoLeido(p.id)).estado, { timeout: 15_000 }).toBe("cancelado");
      await expect(principal.getByText("Tu pedido está cancelado.", { exact: true })).toBeVisible({ timeout: 15_000 });
      await expect(principal.getByRole("button", { name: "Cancelar mi compra" })).toHaveCount(0);
      expect(await pedidoLeido(p.id)).toMatchObject({ estado: "cancelado", origen: "clienta" });
      expect(await codigosDeCancelacion(p.id)).toBe(0);
      const ronda = await consultaPg<{ estado: string }>(
        "select estado_revision::text as estado from public.comprobantes where pago_id = $1",
        [p.pagoId],
      );
      expect(ronda, "la ronda sigue por revisar").toEqual([{ estado: "en_revision" }]);
      // Sin dinero recibido todavía, no hay nada que elegir.
      expect(await consultaPg("select 1 from public.compensaciones where pedido_id = $1", [p.id])).toHaveLength(0);

      // 2. La dueña: «Pagos tardíos» la marca «La clienta canceló»; registra el pago y compensa.
      await ir(page, `/panel/validacion-pagos?pestana=tardios&pedido=${p.id}`);
      const tarjeta = tarjetaDe(page, p.numero);
      await expect(tarjeta.getByText("La clienta canceló", { exact: true })).toBeVisible();
      await expect(tarjeta.getByRole("button", { name: "✓ Reactivar" })).toBeDisabled();
      const fecha = tarjeta.getByLabel("Fecha de la transferencia (de tu estado de cuenta)");
      await expect(async () => {
        if (!(await fecha.isVisible())) {
          await tarjeta.getByRole("button", { name: "Registrar el pago y compensar" }).click({ timeout: 2_000 });
        }
        await expect(fecha).toBeVisible({ timeout: 2_000 });
      }).toPass({ timeout: 30_000 });
      await expect(tarjeta).toContainText("El pedido no se surte: se registra el pago y nace una compensación para la clienta.");
      await fecha.fill(hoyTienda());
      await tarjeta.getByLabel("Clave de rastreo (opcional)").fill(`${MARCA}-F34`);
      await tarjeta.getByRole("button", { name: "Confirmar aprobación" }).click();
      await expect(tarjeta).toHaveCount(0, { timeout: 15_000 });

      const [pago] = await consultaPg<{ estado: string; recibido: number; fecha: string }>(
        `select estado::text as estado, coalesce(monto_recibido, monto)::float8 as recibido, fecha_transferencia::text as fecha
           from public.pagos where id = $1`,
        [p.pagoId],
      );
      expect(pago).toEqual({ estado: "aprobado", recibido: monto, fecha: hoyTienda() });
      expect(await pedidoLeido(p.id), "el pedido no se reactiva").toMatchObject({ estado: "cancelado", origen: "clienta" });
      const comps = await consultaPg<{ causa: string; estado: string; pago: number }>(
        `select causa::text as causa, estado::text as estado, monto_de_pago::float8 as pago
           from public.compensaciones where pedido_id = $1`,
        [p.id],
      );
      expect(comps).toEqual([{ causa: "revocacion", estado: "esperando_eleccion", pago: monto }]);
      expect(await inventarioDe(v.varianteId), "no se surte").toEqual({ stock_actual: 3, stock_reservado: 0 });

      // 3. La clienta ya ve lo que puede elegir.
      await ir(cuenta.page, `/cuenta/pedidos/${p.numero}`);
      await expect(principal.getByRole("heading", { name: `Tienes ${mxn(monto)} a tu favor por tu cancelación` })).toBeVisible();
    } finally {
      await cuenta.contexto.close();
    }
  });
});
