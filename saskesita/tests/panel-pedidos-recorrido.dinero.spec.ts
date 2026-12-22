/**
 * B7-bis T7 · El panel de pedidos, de la pantalla a la base (área 6 de la matriz y su barrido):
 *  - P2/8 · «Esperando pago que vence hoy» ofrece «Escribir por WhatsApp» con el número y el mensaje.
 *  - PANT-PANEL/1 · «Hoy»: una tarea se resuelve desde su enlace y deja de salir; la auxiliar y el
 *    almacén ven solo sus tarjetas.
 *  - P3/2 y P3/3 · la lista de pedidos: cada filtro de estado y el paso de página, contra la base.
 *  - P3/4 · el detalle cuadra con la base: artículos, subtotal, descuento, envío, total, saldo a
 *    favor, lo que se cobra («Por cobrar»), dirección, pagos y datos de la clienta.
 *  - P4/10 · dos personas mueven el mismo pedido a la vez (con la base real, sin simular).
 *  - P5/2, P5/3 y PANT-PANEL/18 · Envíos: cada filtro lista solo su estado; desde la tarjeta se
 *    prepara, se captura la guía y se cobra una contra entrega.
 *  - PANT-PANEL/23 · «Cambiar fecha y avisar» en una preventa.
 * Proyecto `dinero` con la sesión de la administradora (auth.setup); la segunda persona, la auxiliar
 * y el almacén entran por la pantalla con cuentas de esta corrida (crearAdmin). Todo lleva la MARCA.
 * También corre con la tienda encendida (`TIENDA_ENCENDIDA=1`).
 */
import "./helpers/setup-ws";
import type { Browser, Page } from "@playwright/test";
import { Client } from "pg";
import { test, expect } from "./fixtures";
import { entrarPorPantalla, ipDePrueba, nuevoContexto } from "./helpers/acceso";
import { crearAdmin, crearUsuario, type UsuarioPrueba } from "./helpers/clientes";
import { aceptarConfirmaciones } from "./helpers/confirmacion";
import { borrarFotosDeMarca, subirFotoDePrueba } from "./helpers/editor-producto";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { apartar, crearPreventaProducto, verificar } from "./helpers/fila";
import { DB_URL } from "./helpers/limpieza";
import { aprobarPorRpc, ESTADO_SESION, HAY_SESION_ADMIN } from "./helpers/panel-cobro";
import { conComprobante, consultaPg } from "./helpers/pedido-confiable";
import { pedir, type PedidoCreado } from "./helpers/pedido-y-pago";
import { asegurarConfig, crearVariante, limpiarTodo, telefonoPrueba } from "./helpers/siembra";
import { ir, pulsarHasta } from "./helpers/simulacion";
import { pesos } from "../src/lib/formato";
import { enlaceWhatsAppPago } from "../src/lib/hoy/tareas";

test.use({ storageState: ESTADO_SESION });

const POR_PAGINA = 25; // /panel/pedidos y /panel/envios
const CAMBIO = "El pedido cambió de estado; recarga la página.";

const ETIQUETA: Record<string, string> = {
  pendiente_pago: "Pendiente de pago",
  por_validar: "Por validar",
  pagado: "Pagado",
  preventa_anticipo: "Preventa",
  en_preparacion: "En preparación",
  enviado: "Enviado",
  en_reparto: "En reparto",
  entregado: "Entregado",
  cancelado: "Cancelado",
};

const estadoDe = async (id: string) =>
  (await consultaPg<{ estado: string }>("select estado::text as estado from public.pedidos where id = $1", [id]))[0].estado;

/** Pone el pedido en ese estado (como postgres: sin la matriz del panel, solo para sembrar). */
async function forzarEstado(id: string, estado: string): Promise<void> {
  await consultaPg("update public.pedidos set estado = $2 where id = $1", [id, estado]);
}

/** Página (0-indexada) en la que la lista (más recientes primero) enseña el pedido, con el filtro dado. */
async function paginaDe(id: string, filtro: string): Promise<number> {
  const [r] = await consultaPg<{ antes: number }>(
    `select count(*)::int as antes from public.pedidos
      where (${filtro}) and creado_en > (select creado_en from public.pedidos where id = $1)`,
    [id],
  );
  return Math.floor(r.antes / POR_PAGINA);
}

/** El contenido de la pantalla (mientras llega por partes, Next guarda una copia oculta fuera de él). */
const contenido = (page: Page) => page.locator("#contenido");

/** Un pedido de la lista de /panel/pedidos, por su número. */
const filaPedido = (page: Page, numero: string) => contenido(page).getByRole("row").filter({ hasText: `#${numero}` });

/** La tarjeta de un pedido en /panel/envios. */
const tarjetaEnvio = (page: Page, numero: string) => contenido(page).locator("article").filter({ hasText: `Pedido #${numero}` });

/** Una tarjeta de «Hoy» por su título. */
const tarjetaHoy = (page: Page, titulo: string) =>
  page.getByRole("list", { name: "Tareas de hoy" }).getByRole("listitem").filter({ has: page.getByRole("heading", { name: titulo }) });

/** Los títulos de las tarjetas de «Hoy». */
async function titulosHoy(page: Page): Promise<string[]> {
  const lista = page.getByRole("list", { name: "Tareas de hoy" });
  if ((await lista.count()) === 0) return [];
  return (await lista.getByRole("heading", { level: 2 }).allTextContents()).map((t) =>
    t.replace(/ \((atención|urgente)\)$/, "").trim(),
  );
}

/** Abre una pantalla del panel en un contexto nuevo con la cuenta de esa persona. */
async function entrar(browser: Browser, quien: UsuarioPrueba): Promise<Page> {
  const ctx = await nuevoContexto(browser);
  const p = await ctx.newPage();
  await entrarPorPantalla(p, quien.email, quien.password);
  return p;
}

/**
 * Cuántas conexiones esperan, directa o indirectamente, a la conexión `pid` (la que tiene tomada la
 * fila de ESTA prueba). La segunda escritura espera a la primera (el candado de la tupla), no a
 * `pid`: por eso se sigue la cadena. Solo cuenta lo de esta prueba, aunque otras corran a la vez.
 */
async function esperandoA(pid: number): Promise<number> {
  const [r] = await consultaPg<{ n: number }>(
    `with recursive w as (
       select pid from pg_stat_activity where $1::int = any(pg_blocking_pids(pid))
       union
       select a.pid from pg_stat_activity a join w on w.pid = any(pg_blocking_pids(a.pid))
     )
     select count(*)::int as n from w`,
    [pid],
  );
  return r.n;
}

/** Toma la fila del pedido en una transacción abierta y devuelve el pid de esa conexión. */
async function tomarFila(candado: Client, pedidoId: string): Promise<number> {
  await candado.query("begin");
  await candado.query("select id from public.pedidos where id = $1 for update", [pedidoId]);
  const { rows } = await candado.query<{ pid: number }>("select pg_backend_pid() as pid");
  return rows[0].pid;
}

test.describe("E2E · B7-bis T7: el panel de pedidos de la pantalla a la base", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  test.skip(!HAY_SESION_ADMIN, "Sin sesión de admin (auth.setup): se omite.");

  let jefa: UsuarioPrueba;
  test.beforeAll(async () => {
    test.setTimeout(120_000);
    await asegurarConfig(); // estafeta 200
    jefa = await crearAdmin();
  });
  test.beforeEach(async ({ page }) => {
    await page.setExtraHTTPHeaders({ "x-real-ip": ipDePrueba() });
  });
  test.afterAll(async () => {
    await borrarFotosDeMarca(MARCA);
    await limpiarTodo();
  });

  test("«Esperando pago que vence hoy» ofrece WhatsApp con el número de la clienta y el mensaje listo (P2/8)", async ({
    page,
  }) => {
    const v = await crearVariante({ precio: 330, stock: 3 });
    const telefono = telefonoPrueba();
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }], { extra: { telefono } });
    // B7-ter T3 ([24] y [38]): vence hoy, con una fecha fija muy vieja para ser casi siempre el caso más
    // urgente de la cola, y con la marca «Me escribió a tiempo» (D3) para que ningún
    // liberar_reservas_vencidas de otra prueba (ni el de pg_cron a la hora en punto) lo cancele antes de
    // que cargue /panel. La cola sigue mostrándolo (v_pagos_esperando no mira la marca).
    await consultaPg(
      "update public.pagos set vence_en = '2001-01-01 12:00-06', clienta_escribio_en = now() where id = $1",
      [p.pagoId],
    );

    // El mensaje que se arma para este pedido: el número de la clienta y el texto listo.
    const esperado = enlaceWhatsAppPago(telefono, p.numero);
    expect(esperado).toBe(
      `https://wa.me/52${telefono}?text=${encodeURIComponent(
        `Hola, te escribo de Saskesita por tu pedido ${p.numero}: hoy vence el plazo para subir tu comprobante. Si necesitas más tiempo, dime y te lo amplío.`,
      )}`,
    );

    // La tarjeta enseña el que vence primero en TODA la base: se compara contra el primer caso que dice
    // la base en el mismo intento (el mismo filtro que tareas_hoy, 0049, y v_pagos_esperando, 0047), sin
    // suponer que es el de esta prueba. Si otra prueba atrasa un pago más viejo, se ve ese.
    const tarjeta = tarjetaHoy(page, "Esperando pago que vence hoy");
    await expect(async () => {
      // Los que vencen primero (puede haber empate: la tarjeta enseña cualquiera de ellos).
      // B7-quater T2 ([12]): también el pago de esta prueba (sigue en la cola: pendiente, sin cerrar, vence
      // hoy y nadie lo canceló), aunque la tarjeta enseñe otro que venza antes.
      const cola = await consultaPg<{
        pago_id: string;
        pedido_id: string;
        numero: string;
        telefono: string | null;
        primero: boolean;
      }>(
        `with cola as (
           select pg.id as pago_id, pe.id as pedido_id, pe.numero, pe.telefono, pg.vence_en
             from public.pagos pg join public.pedidos pe on pe.id = pg.pedido_id
            where pg.estado = 'pendiente' and pg.cerrado_en is null and pe.estado = 'pendiente_pago'
              and pg.tipo = 'transferencia_manual' and pg.concepto in ('completo', 'anticipo')
              and pg.vence_en <= public._fin_de_dia(now())
              and not exists (select 1 from public.comprobantes c
                               where c.pago_id = pg.id and c.estado_revision = 'en_revision'))
         select pago_id, pedido_id, numero, telefono, vence_en = (select min(vence_en) from cola) as primero
           from cola where vence_en = (select min(vence_en) from cola) or pago_id = $1`,
        [p.pagoId],
      );
      expect(cola.map((x) => x.pago_id), "el pago de esta prueba sigue esperando").toContain(p.pagoId);
      const primeros = cola.filter((x) => x.primero);
      await ir(page, "/panel");
      await expect(tarjeta).toBeVisible({ timeout: 5_000 });
      const enlace = tarjeta.getByRole("link", { name: / · vence / });
      const numero = ((await enlace.textContent({ timeout: 2_000 })) ?? "").split(" · vence ")[0].trim();
      const primero = primeros.find((x) => x.numero === numero);
      expect(primero, `la tarjeta enseña ${numero}; la base dice ${primeros.map((x) => x.numero).join(", ")}`).toBeTruthy();
      await expect(enlace).toHaveAttribute("href", `/panel/pedidos/${primero!.pedido_id}`, { timeout: 2_000 });
      const whatsapp = tarjeta.getByRole("link", { name: "Escribir por WhatsApp" });
      const suyo = enlaceWhatsAppPago(primero!.telefono, primero!.numero);
      if (suyo) {
        await expect(whatsapp).toHaveAttribute("href", suyo, { timeout: 2_000 });
        await expect(whatsapp).toHaveAttribute("target", "_blank", { timeout: 2_000 });
      } else await expect(whatsapp).toHaveCount(0, { timeout: 2_000 });
    }).toPass({ timeout: 60_000 });
    await expect(tarjeta.getByRole("link", { name: "Extender: Esperando pago que vence hoy" })).toHaveAttribute(
      "href",
      "/panel/validacion-pagos?pestana=esperando",
    );
  });

  test("«Hoy»: la tarea se abre desde su enlace, se resuelve y deja de salir (PANT-PANEL/1)", async ({ page }) => {
    test.setTimeout(120_000);
    // Un producto publicado sin foto, el más viejo de la cola: es el caso que enseña «Catálogo».
    const nombre = `${MARCA} Sin foto de Hoy`;
    const v = await crearVariante({ precio: 280, stock: 6, nombre });
    await consultaPg("update public.productos set creado_en = '2001-01-01' where id = $1", [v.productoId]);

    await ir(page, "/panel");
    const catalogo = tarjetaHoy(page, "Catálogo");
    const caso = catalogo.getByRole("link", { name: new RegExp(`^el más viejo: ${nombre}, hace `) });
    await expect(caso).toHaveAttribute("href", `/panel/productos/${v.productoId}/editar`);
    await caso.click();
    await expect(page).toHaveURL(new RegExp(`/panel/productos/${v.productoId}/editar$`));
    await page.waitForLoadState("networkidle");
    await subirFotoDePrueba(page);
    await page.getByRole("button", { name: "Guardar cambios" }).click();
    await page.waitForURL("**/panel/productos", { timeout: 20_000 });
    const [{ fotos }] = await consultaPg<{ fotos: number }>(
      "select cardinality(imagenes)::int as fotos from public.productos where id = $1",
      [v.productoId],
    );
    expect(fotos).toBe(1);

    await ir(page, "/panel");
    await expect(page.getByRole("heading", { level: 1, name: "Hoy" })).toBeVisible();
    await expect(page.getByRole("main")).not.toContainText(nombre);
  });

  test("«Hoy» de la auxiliar y del almacén: cada una ve solo sus tarjetas (PANT-PANEL/1)", async ({ browser }) => {
    test.setTimeout(150_000);
    // Algo que revisar (comprobante en revisión) y algo con stock bajo, para que existan las dos tarjetas.
    const v = await crearVariante({ precio: 300, stock: 2, nombre: `${MARCA} Stock bajo de Hoy` });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    await conComprobante(p.pagoId);
    const SOLO_ADMINISTRADORA = [
      "Reembolsos por transferir",
      "Devoluciones y reclamaciones",
      "Propuestas de retraso por confirmar",
      "Compensaciones esperando elección",
      "Catálogo",
    ];

    const auxiliar = await entrar(browser, await crearAdmin("auxiliar"));
    try {
      await ir(auxiliar, "/panel");
      const titulos = await titulosHoy(auxiliar);
      expect(titulos).toContain("Comprobantes por revisar");
      for (const t of SOLO_ADMINISTRADORA) expect(titulos, t).not.toContain(t);
      await expect(tarjetaHoy(auxiliar, "Comprobantes por revisar").getByRole("link", { name: "Revisar: Comprobantes por revisar" })).toHaveAttribute(
        "href",
        "/panel/validacion-pagos/rapida",
      );
    } finally {
      await auxiliar.context().close();
    }

    const almacen = await entrar(browser, await crearAdmin("almacen"));
    try {
      await ir(almacen, "/panel");
      // Solo «Catálogo», y de ella solo stock bajo y «Avísame» (no las fotos ni el país).
      expect(await titulosHoy(almacen)).toEqual(["Catálogo"]);
      const catalogo = tarjetaHoy(almacen, "Catálogo");
      await expect(catalogo).toContainText("con stock bajo");
      await expect(catalogo).not.toContainText("sin foto");
      await expect(catalogo).not.toContainText("sin país");
      await expect(catalogo.getByRole("link", { name: "Ver: Catálogo" })).toHaveAttribute("href", "/panel/inventario");
      // El caso no enlaza al editor de productos: el almacén no lo abre.
      await expect(catalogo.locator('a[href^="/panel/productos/"]')).toHaveCount(0);
    } finally {
      await almacen.context().close();
    }
  });

  test("cada filtro de estado lista solo ese estado y trae su pedido (P3/2)", async ({ page }) => {
    test.setTimeout(150_000);
    const v = await crearVariante({ precio: 310, stock: 20 });
    const filtros = [
      ["Por validar", "por_validar"],
      ["Pagado", "pagado"],
      ["Preventa", "preventa_anticipo"],
      ["En preparación", "en_preparacion"],
      ["Enviado", "enviado"],
      ["Entregado", "entregado"],
      ["Cancelado", "cancelado"],
    ] as const;
    const suyos = new Map<string, PedidoCreado>();
    for (const [, estado] of filtros) {
      const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
      await forzarEstado(p.id, estado);
      suyos.set(estado, p);
    }

    await ir(page, "/panel/pedidos");
    for (const [chip, estado] of filtros) {
      await test.step(chip, async () => {
        const p = suyos.get(estado)!;
        await page.getByRole("link", { name: chip, exact: true }).click();
        await expect(page).toHaveURL(new RegExp(`/panel/pedidos\\?estado=${estado}$`));
        await expect(async () => {
          const pagina = await paginaDe(p.id, `estado = '${estado}'`);
          if (pagina > 0) await page.goto(`/panel/pedidos?estado=${estado}&pagina=${pagina}`);
          else await page.reload();
          await page.waitForLoadState("networkidle");
          await expect(filaPedido(page, p.numero)).toHaveCount(1, { timeout: 3_000 });
          // La cuenta de arriba es la de la base (otras pruebas siembran a la vez: se reintenta).
          const [{ total }] = await consultaPg<{ total: number }>(
            "select count(*)::int as total from public.pedidos where estado = $1",
            [estado],
          );
          await expect(contenido(page).getByText(`${total} pedido(s) con este estado`)).toBeVisible({ timeout: 1_000 });
        }).toPass({ timeout: 30_000 });
        // Cada renglón de la página lleva la insignia de ese estado; ninguno de los otros suyos sale.
        const insignias = await contenido(page).locator("tbody tr td:nth-child(6)").allTextContents();
        expect(insignias.length).toBeGreaterThan(0);
        expect(new Set(insignias.map((t) => t.trim()))).toEqual(new Set([ETIQUETA[estado]]));
        await expect(filaPedido(page, p.numero).getByRole("link", { name: "Ver" })).toHaveAttribute(
          "href",
          `/panel/pedidos/${p.id}`,
        );
        for (const [, otro] of filtros) {
          if (otro !== estado) await expect(filaPedido(page, suyos.get(otro)!.numero)).toHaveCount(0);
        }
        await page.goto("/panel/pedidos");
      });
    }
  });

  test("«Siguiente →» y «← Anterior» recorren la lista en el orden de la base (P3/3)", async ({ page }) => {
    test.setTimeout(150_000);
    const v = await crearVariante({ precio: 120, stock: 60 });
    // Más de una página con pedidos propios: los de otras pruebas se borran a la mitad (la limpieza de su
    // spec al terminar) y, en una base recién reiniciada, la lista volvía a una sola página sin «Siguiente →».
    for (let i = 0; i <= POR_PAGINA; i++) await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);

    const numerosEnBase = async (pagina: number) =>
      (
        await consultaPg<{ numero: string }>(
          // El mismo orden que el panel: los de la semilla (#1001 a #1005) nacen en el mismo instante.
          "select numero from public.pedidos order by creado_en desc, id desc offset $1 limit $2",
          [pagina * POR_PAGINA, POR_PAGINA],
        )
      ).map((r) => `#${r.numero.replace(/^#+/, "")}`);
    const numerosEnPantalla = async () =>
      (await contenido(page).locator("tbody tr td:first-child").allTextContents()).map((t) => t.trim());

    await ir(page, "/panel/pedidos");
    const paginacion = page.getByRole("navigation", { name: "Paginación" });
    await expect(paginacion.getByText(/^Página 1 de \d+/)).toBeVisible();
    // Otras pruebas crean pedidos a la vez: se compara con la base al momento y se reintenta.
    await expect(async () => {
      await page.reload();
      await page.waitForLoadState("networkidle");
      expect(await numerosEnPantalla()).toEqual(await numerosEnBase(0));
    }).toPass({ timeout: 30_000 });

    await paginacion.getByRole("link", { name: "Siguiente →" }).click();
    await expect(page).toHaveURL(/\/panel\/pedidos\?pagina=1$/);
    await expect(paginacion.getByText(/^Página 2 de \d+/)).toBeVisible();
    await expect(async () => {
      await page.reload();
      await page.waitForLoadState("networkidle");
      const pantalla = await numerosEnPantalla();
      expect(pantalla.length).toBeGreaterThan(0);
      expect(pantalla).toEqual(await numerosEnBase(1));
    }).toPass({ timeout: 30_000 });

    await paginacion.getByRole("link", { name: "← Anterior" }).click();
    await expect(page).toHaveURL(/\/panel\/pedidos$/);
    await expect(paginacion.getByText(/^Página 1 de \d+/)).toBeVisible();
    await expect(paginacion.getByText("← Anterior")).toHaveAttribute("aria-disabled", "true");
  });

  test("el detalle cuadra con la base: artículos, descuento, envío, total, saldo, dirección, pagos y clienta (P3/4)", async ({
    page,
  }) => {
    const clienta = await crearUsuario();
    await consultaPg(
      "insert into public.saldos_a_favor (cliente_id, monto, origen, estado) values ($1, 100, 'otro', 'disponible')",
      [clienta.clienteId],
    );
    const codigo = `${MARCA}-DETALLE`.toUpperCase();
    await consultaPg(
      `insert into public.cupones (codigo, tipo, valor, activo, minimo_compra, usos_maximos, usos_actuales)
       values ($1, 'monto', 50, true, 0, null, 0)`,
      [codigo],
    );
    const a = await crearVariante({ precio: 400, stock: 4, nombre: `${MARCA} Figura del detalle` });
    const b = await crearVariante({ precio: 150, stock: 4, nombre: `${MARCA} Llavero del detalle` });
    const telefono = telefonoPrueba();
    const p = await pedir(
      [
        { variante_id: a.varianteId, cantidad: 2 },
        { variante_id: b.varianteId, cantidad: 1 },
      ],
      { sb: clienta.sb, email: clienta.email, usarSaldo: true, extra: { cupon: codigo, telefono } },
    );
    const [base] = await consultaPg<{
      subtotal: number; descuento: number; envio: number; total: number; saldo: number; monto: number;
    }>(
      `select p.subtotal::float8 as subtotal, p.descuento::float8 as descuento, p.envio_costo::float8 as envio,
              p.total::float8 as total, p.saldo_aplicado::float8 as saldo, g.monto::float8 as monto
         from public.pedidos p join public.pagos g on g.id = $2 where p.id = $1`,
      [p.id, p.pagoId],
    );
    // 2 × 400 + 150 − 50 de cupón + 200 de Estafeta; el saldo (100) se descuenta de lo que paga.
    expect(base).toEqual({ subtotal: 950, descuento: 50, envio: 200, total: 1100, saldo: 100, monto: 1000 });

    await ir(page, `/panel/pedidos/${p.id}`);
    const articulos = page.locator("section").filter({ has: page.getByRole("heading", { name: "Artículos del pedido" }) });
    await expect(articulos.getByText("2 producto(s)")).toBeVisible();
    const renglon = (nombre: string) => articulos.getByRole("listitem").filter({ hasText: nombre });
    await expect(renglon(`${MARCA} Figura del detalle`)).toContainText("U · Rosa");
    await expect(renglon(`${MARCA} Figura del detalle`)).toContainText("×2");
    await expect(renglon(`${MARCA} Figura del detalle`)).toContainText(pesos(800));
    await expect(renglon(`${MARCA} Llavero del detalle`)).toContainText("×1");
    await expect(renglon(`${MARCA} Llavero del detalle`)).toContainText(pesos(150));

    // Las cifras, renglón por renglón, y que sumen: subtotal − descuento + envío = total.
    const cifra = (etiqueta: string) => articulos.getByText(etiqueta, { exact: true }).locator("xpath=..");
    await expect(cifra("Subtotal")).toContainText(pesos(base.subtotal));
    await expect(cifra("Descuento")).toContainText(`−${pesos(base.descuento)}`);
    await expect(cifra("Envío · estafeta")).toContainText(pesos(base.envio));
    await expect(cifra("Total")).toContainText(pesos(base.total));
    await expect(cifra("Saldo a favor aplicado")).toContainText(`−${pesos(base.saldo)}`);
    // B7-ter T2 ([26]): y lo que de verdad se cobra (total − saldo aplicado), igual al pago: $1,000.
    expect(base.total - base.saldo).toBe(base.monto);
    await expect(cifra("Por cobrar")).toContainText(pesos(base.monto));

    const direccion = page.locator("section").filter({ has: page.getByRole("heading", { name: "Dirección de envío" }) });
    await expect(direccion.locator("address")).toContainText("Calle de Prueba 1");
    await expect(direccion.locator("address")).toContainText("Acapulco, Guerrero");
    await expect(direccion.locator("address")).toContainText("C.P. 39300");

    const pagos = page.getByRole("region", { name: "Pagos" });
    await expect(pagos.getByRole("listitem")).toHaveCount(1);
    await expect(pagos.getByRole("listitem")).toContainText("Transferencia manual");
    await expect(pagos.getByRole("listitem")).toContainText(pesos(base.monto));
    await expect(pagos.getByRole("listitem")).toContainText("Pendiente");

    const cliente = page.getByRole("region", { name: "Cliente" });
    await expect(cliente.locator("dd")).toHaveText([clienta.email, telefono, "Cliente registrado"]);
  });

  test.describe("dos personas mueven el mismo pedido (P4/10)", () => {
    /** Pedido enviado con guía, con las dos pantallas abiertas: la de la sesión compartida y la de `jefa`. */
    async function enviadoEnDosPantallas(page: Page, otra: Page): Promise<PedidoCreado> {
      const v = await crearVariante({ precio: 260, stock: 3 });
      const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
      await aprobarPorRpc(jefa, p);
      await consultaPg(
        "update public.pedidos set estado = 'enviado', paqueteria = 'estafeta', guia_tracking = $2 where id = $1",
        [p.id, `${MARCA}-G1`],
      );
      for (const pg of [page, otra]) await ir(pg, `/panel/pedidos/${p.id}`);
      return p;
    }
    const acciones = (pg: Page) => pg.locator("section").filter({ has: pg.getByRole("heading", { name: "Acciones" }) });

    /**
     * Pulsa el botón y espera «Procesando…»: un clic antes de que la pantalla hidrate no hace nada,
     * así que se repite hasta que la acción sale (y se queda esperando la fila tomada).
     */
    async function pulsarYEsperar(pg: Page, nombre: string): Promise<void> {
      const boton = acciones(pg).getByRole("button", { name: nombre });
      const procesando = acciones(pg).getByRole("status").filter({ hasText: "Procesando…" });
      await expect(async () => {
        if (!(await procesando.isVisible())) await boton.click({ timeout: 2_000 });
        await expect(procesando).toBeVisible({ timeout: 2_000 });
      }).toPass({ timeout: 30_000 });
    }

    test("con la pantalla vieja: el cambio que ya no cabe dice que el pedido cambió y no toca nada", async ({
      page,
      browser,
    }) => {
      test.setTimeout(120_000);
      const otra = await entrar(browser, jefa);
      try {
        const p = await enviadoEnDosPantallas(page, otra);
        // La primera persona lo entrega.
        await pulsarHasta(acciones(page).getByRole("button", { name: "→ Entregado" }), async () => (await estadoDe(p.id)) === "entregado");

        // La segunda, con la pantalla de antes, intenta «→ En reparto» y corregir la guía.
        await acciones(otra).getByRole("button", { name: "→ En reparto" }).click();
        await expect(acciones(otra).getByRole("alert")).toHaveText(CAMBIO);
        await acciones(otra).getByPlaceholder("Número de guía de la paquetería…").fill(`${MARCA}-G2`);
        await acciones(otra).getByRole("button", { name: "Actualizar guía" }).click();
        await expect(acciones(otra).getByRole("alert")).toHaveText(CAMBIO);

        const [fin] = await consultaPg<{ estado: string; guia: string }>(
          "select estado::text as estado, guia_tracking as guia from public.pedidos where id = $1",
          [p.id],
        );
        expect(fin).toEqual({ estado: "entregado", guia: `${MARCA}-G1` });
      } finally {
        await otra.context().close();
      }
    });

    test("a la vez de verdad: la base deja pasar a una y a la otra le dice que el pedido cambió", async ({
      page,
      browser,
    }) => {
      test.setTimeout(120_000);
      const otra = await entrar(browser, jefa);
      const candado = new Client({ connectionString: DB_URL });
      await candado.connect();
      try {
        const p = await enviadoEnDosPantallas(page, otra);
        // La fila queda tomada para que las dos escrituras lleguen juntas: las dos leyeron «enviado».
        const pid = await tomarFila(candado, p.id);
        await pulsarYEsperar(otra, "→ Entregado");
        await expect.poll(() => esperandoA(pid), { timeout: 10_000 }).toBe(1);
        await pulsarYEsperar(page, "→ En reparto");
        await expect.poll(() => esperandoA(pid), { timeout: 10_000 }).toBe(2);
        await candado.query("rollback");

        // La que llegó primero lo entrega; la otra no lo regresa a «en reparto».
        await expect.poll(() => estadoDe(p.id), { timeout: 15_000 }).toBe("entregado");
        await expect(acciones(page).getByRole("alert")).toHaveText(CAMBIO);
        const pasos = await consultaPg<{ despues: string }>(
          `select datos_despues->>'estado' as despues from public.auditoria_pedidos
            where tabla = 'pedidos' and registro_id = $1 and datos_antes->>'estado' is distinct from datos_despues->>'estado'
            order by creado_en, id`,
          [p.id],
        );
        expect(pasos.map((x) => x.despues).slice(-1)).toEqual(["entregado"]);
        expect(pasos.map((x) => x.despues)).not.toContain("en_reparto");
      } finally {
        await candado.query("rollback").catch(() => {});
        await candado.end();
        await otra.context().close();
      }
    });

    /**
     * Elige la paquetería y escribe la guía. La compra ya deja «Estafeta»: elegir otra y ver que se
     * marca confirma que la pantalla ya hidrató (un clic antes no hace nada).
     */
    async function capturarGuia(pg: Page, paqueteria: RegExp, guia: string): Promise<void> {
      const boton = acciones(pg).getByRole("button", { name: paqueteria });
      await expect(async () => {
        await boton.click({ timeout: 2_000 });
        await expect(boton).toHaveClass(/bg-\[#fdf6ea\]/, { timeout: 2_000 });
      }).toPass({ timeout: 30_000 });
      await acciones(pg).getByPlaceholder("Número de guía de la paquetería…").fill(guia);
    }

    test("a la vez de verdad, dos capturas de guía: la primera lo marca enviado y la segunda no pisa su guía", async ({
      page,
      browser,
    }) => {
      test.setTimeout(120_000);
      const otra = await entrar(browser, jefa);
      const candado = new Client({ connectionString: DB_URL });
      await candado.connect();
      try {
        const v = await crearVariante({ precio: 280, stock: 3 });
        const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
        await aprobarPorRpc(jefa, p);
        expect(await estadoDe(p.id)).toBe("pagado");
        for (const pg of [page, otra]) await ir(pg, `/panel/pedidos/${p.id}`);
        await capturarGuia(otra, /FedEx/, `${MARCA}-GA`);
        await capturarGuia(page, /Correos de México/, `${MARCA}-GB`);

        // Las dos leyeron «pagado»; la fila queda tomada para que las dos escrituras lleguen juntas.
        const pid = await tomarFila(candado, p.id);
        await pulsarYEsperar(otra, "✓ Marcar como enviado");
        await expect.poll(() => esperandoA(pid), { timeout: 10_000 }).toBe(1);
        await pulsarYEsperar(page, "✓ Marcar como enviado");
        await expect.poll(() => esperandoA(pid), { timeout: 10_000 }).toBe(2);
        await candado.query("rollback");

        // La que llegó primero lo marca enviado con su guía; la otra no la sobrescribe y se entera.
        await expect.poll(() => estadoDe(p.id), { timeout: 15_000 }).toBe("enviado");
        await expect(acciones(page).getByRole("alert")).toHaveText(CAMBIO);
        const [fin] = await consultaPg<{ paqueteria: string; guia: string }>(
          "select paqueteria::text as paqueteria, guia_tracking as guia from public.pedidos where id = $1",
          [p.id],
        );
        expect(fin).toEqual({ paqueteria: "fedex", guia: `${MARCA}-GA` });
        // A la clienta le toca un solo «enviado», sin un «guia_actualizada» de la segunda captura.
        const avisos = await consultaPg<{ tipo: string }>(
          `select tipo from public.avisos
            where pedido_id = $1 and para = 'clienta' and tipo in ('enviado', 'guia_actualizada')`,
          [p.id],
        );
        expect(avisos.map((a) => a.tipo)).toEqual(["enviado"]);
      } finally {
        await candado.query("rollback").catch(() => {});
        await candado.end();
        await otra.context().close();
      }
    });
  });

  test("Envíos: cada filtro lista solo su estado y trae su pedido (P5/2)", async ({ page }) => {
    test.setTimeout(120_000);
    const v = await crearVariante({ precio: 240, stock: 10 });
    const filtros = [
      ["Pagado", "pagado"],
      ["En preparación", "en_preparacion"],
      ["Enviado", "enviado"],
      ["En reparto", "en_reparto"],
    ] as const;
    const suyos = new Map<string, PedidoCreado>();
    for (const [, estado] of filtros) {
      const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
      await forzarEstado(p.id, estado);
      suyos.set(estado, p);
    }
    await ir(page, "/panel/envios");
    for (const [chip, estado] of filtros) {
      await test.step(chip, async () => {
        const p = suyos.get(estado)!;
        await page.getByRole("navigation").getByRole("link", { name: chip, exact: true }).click();
        await expect(page).toHaveURL(new RegExp(`/panel/envios\\?estado=${estado}$`));
        await expect(async () => {
          const pagina = await paginaDe(p.id, `estado = '${estado}'`);
          if (pagina > 0) await page.goto(`/panel/envios?estado=${estado}&pagina=${pagina}`);
          else await page.reload();
          await expect(tarjetaEnvio(page, p.numero)).toHaveCount(1, { timeout: 3_000 });
        }).toPass({ timeout: 30_000 });
        const insignias = (await contenido(page).locator("article > div:first-child span.rounded-full").allTextContents()).map((t) =>
          t.trim(),
        );
        expect(new Set(insignias)).toEqual(new Set([ETIQUETA[estado]]));
        for (const [, otro] of filtros) {
          if (otro !== estado) await expect(tarjetaEnvio(page, suyos.get(otro)!.numero)).toHaveCount(0);
        }
        await page.goto("/panel/envios");
      });
    }
  });

  test("Envíos: desde la tarjeta se prepara y se captura la guía (P5/3)", async ({ page }) => {
    test.setTimeout(120_000);
    const v = await crearVariante({ precio: 270, stock: 3 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    await aprobarPorRpc(jefa, p);
    expect(await estadoDe(p.id)).toBe("pagado");

    const tarjeta = tarjetaEnvio(page, p.numero);
    await ir(page, `/panel/envios?estado=pagado&pagina=${await paginaDe(p.id, "estado = 'pagado'")}`);
    await pulsarHasta(tarjeta.getByRole("button", { name: "→ En preparación" }), async () => (await estadoDe(p.id)) === "en_preparacion");

    const guia = `${MARCA}-ENVIOS`;
    await ir(page, `/panel/envios?estado=en_preparacion&pagina=${await paginaDe(p.id, "estado = 'en_preparacion'")}`);
    await expect(async () => {
      if ((await estadoDe(p.id)) !== "enviado") {
        await tarjeta.getByRole("button", { name: /FedEx/ }).click({ timeout: 2_000 });
        await tarjeta.getByPlaceholder("Número de guía de la paquetería…").fill(guia, { timeout: 2_000 });
        await tarjeta.getByRole("button", { name: "✓ Marcar como enviado" }).click({ timeout: 2_000 });
      }
      expect(await estadoDe(p.id)).toBe("enviado");
    }).toPass({ timeout: 30_000 });
    const [fin] = await consultaPg<{ paqueteria: string; guia: string }>(
      "select paqueteria::text as paqueteria, guia_tracking as guia from public.pedidos where id = $1",
      [p.id],
    );
    expect(fin).toEqual({ paqueteria: "fedex", guia });
    // Y la tarjeta ya en «Enviado» enseña la paquetería y la guía.
    await ir(page, `/panel/envios?estado=enviado&pagina=${await paginaDe(p.id, "estado = 'enviado'")}`);
    await expect(tarjeta).toContainText("FedEx");
    await expect(tarjeta).toContainText(guia);
  });

  test("Envíos: una contra entrega se cobra desde su tarjeta con «✓ Pagado» o «Entregado y pagado» (PANT-PANEL/18)", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await aceptarConfirmaciones(page);
    const v = await crearVariante({ precio: 350, stock: 4 });
    const pagado = await pedir([{ variante_id: v.varianteId, cantidad: 1 }], { metodo: "contra_entrega", cp: "39300" });
    const entregado = await pedir([{ variante_id: v.varianteId, cantidad: 1 }], { metodo: "contra_entrega", cp: "39300" });
    const pagoDe = async (id: string) =>
      (await consultaPg<{ estado: string }>("select estado::text as estado from public.pagos where id = $1", [id]))[0].estado;
    const filtroCE = "metodo_pago = 'contra_entrega' and estado in ('pendiente_pago', 'pagado', 'en_preparacion', 'enviado', 'en_reparto')";

    await ir(page, `/panel/envios?estado=contra_entrega&pagina=${await paginaDe(pagado.id, filtroCE)}`);
    await pulsarHasta(tarjetaEnvio(page, pagado.numero).getByRole("button", { name: "✓ Pagado" }), async () => (await estadoDe(pagado.id)) === "pagado");
    expect(await pagoDe(pagado.pagoId)).toBe("aprobado");

    await ir(page, `/panel/envios?estado=contra_entrega&pagina=${await paginaDe(entregado.id, filtroCE)}`);
    await pulsarHasta(
      tarjetaEnvio(page, entregado.numero).getByRole("button", { name: "Entregado y pagado" }),
      async () => (await estadoDe(entregado.id)) === "entregado",
    );
    expect(await pagoDe(entregado.pagoId)).toBe("aprobado");
    // Ya cobradas, salen de «Contra entrega por cobrar».
    await ir(page, `/panel/envios?estado=contra_entrega&pagina=${await paginaDe(pagado.id, filtroCE)}`);
    await expect(tarjetaEnvio(page, entregado.numero)).toHaveCount(0);
    await expect(tarjetaEnvio(page, pagado.numero).getByRole("button", { name: "✓ Pagado" })).toHaveCount(0);
  });

  test("«Cambiar fecha y avisar» mueve la fecha estimada y avisa a quien la espera (PANT-PANEL/23)", async ({ page }) => {
    test.setTimeout(90_000);
    const pv = await crearPreventaProducto({ precio: 900 });
    const p = await apartar(pv.varianteId);
    await verificar(jefa, p);
    const [{ antes, prometida }] = await consultaPg<{ antes: string; prometida: string }>(
      `select pr.fecha_estimada_llegada::text as antes, i.llegada_prometida::text as prometida
         from public.productos pr join public.pedido_items i on i.pedido_id = $2 where pr.id = $1`,
      [pv.productoId, p.id],
    );
    const [{ nueva }] = await consultaPg<{ nueva: string }>("select ($1::date + 30)::text as nueva", [antes]);

    await ir(page, `/panel/preventas/${pv.productoId}`);
    const zona = page.getByRole("region", { name: "Acciones del producto" });
    await zona.getByLabel("Nueva fecha estimada de llegada").fill(nueva);
    await zona.getByLabel("Nota del cambio de fecha (opcional)").fill("El proveedor movió el embarque");
    await zona.getByRole("button", { name: "Cambiar fecha y avisar" }).click();
    const dialogo = page.locator("dialog[data-confirmacion][open]");
    await expect(dialogo).toContainText("Se manda el correo «Nueva fecha estimada» a cada clienta con esta preventa abierta.");
    await dialogo.locator("[data-confirmar]").click();

    await expect
      .poll(async () => (await consultaPg<{ f: string }>("select fecha_estimada_llegada::text as f from public.productos where id = $1", [pv.productoId]))[0].f)
      .toBe(nueva);
    // Los 90 días siguen contando desde la fecha que vio al comprar.
    const [{ sigue }] = await consultaPg<{ sigue: string }>(
      "select llegada_prometida::text as sigue from public.pedido_items where pedido_id = $1",
      [p.id],
    );
    expect(sigue).toBe(prometida);
    const avisos = await consultaPg<{ n: number }>(
      "select count(*)::int as n from public.avisos where pedido_id = $1 and tipo = 'preventa_nueva_fecha' and para = 'clienta'",
      [p.id],
    );
    expect(avisos[0].n).toBe(1);
    await ir(page, `/panel/preventas/${pv.productoId}`);
    await expect(page.getByRole("region", { name: "Acciones del producto" }).getByLabel("Nueva fecha estimada de llegada")).toHaveValue(nueva);
  });
});

