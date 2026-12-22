import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { Client } from "pg";
import { test, expect } from "./fixtures";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { DB_URL } from "./helpers/limpieza";
import { ESPERADO_FX07, PEDIDOS_FX07, POR_MES_FX07 } from "./helpers/reportes-fx07";
import {
  agregarVentas,
  type CompensacionVentaRow,
  type PedidoVentaRow,
  type RenglonVentaRow,
} from "../src/lib/reportes/ventas-agregadas";

/** Reportes gana «Ventas por mes» (spec panel-hoy §1, «Métricas»). Proyecto `admin`, solo lectura. */
test("Reportes muestra las ventas por mes y por tipo", async ({ page }) => {
  await page.goto("/panel/reportes");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: "Ventas por mes" })).toBeVisible();
  await expect(
    main.getByRole("table", { name: "Ventas por mes y por tipo" }).or(main.getByText("Todavía no hay ventas.")),
  ).toBeVisible();
  const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  expect(axe.violations).toEqual([]);
});

/** «$1,234.56» (o «−$50.00») → centavos. */
const aCentavos = (texto: string) => Math.round(Number(texto.replace(/[$,−]/g, "")) * 100);

/** La tarjeta de Reportes con esa etiqueta: su valor y su pie. */
async function tarjeta(page: import("@playwright/test").Page, etiqueta: string) {
  const t = page
    .getByRole("main")
    .locator("div")
    .filter({ has: page.getByText(etiqueta, { exact: true }) })
    .last();
  return { valor: await t.locator("p").nth(1).innerText(), pie: await t.locator("p").nth(2).innerText() };
}

/**
 * B7 T6 (M7) y B7-bis T1 (5; FX-07/3): las cifras cuadran entre sí. El pie de «Total vendido» separa
 * «Productos» y «Envío» (y las reclamaciones, si hay) y suman el total al centavo. «Devuelto» va
 * aparte y no se suma (revisión de T1: sumarlo subía el total con lo que nunca se vendió).
 */
test("«Total vendido» = productos + envío − reclamaciones, y «Devuelto» va aparte", async ({ page }) => {
  await page.goto("/panel/reportes");
  const total = await tarjeta(page, "Total vendido");
  const m = total.pie.match(/^Productos (\$[\d,]+\.\d{2}) · Envío (\$[\d,]+\.\d{2})(?: · Reclamaciones (−\$[\d,]+\.\d{2}))?$/);
  expect(m, `pie de «Total vendido»: ${total.pie}`).not.toBeNull();
  expect(aCentavos(m![1]) + aCentavos(m![2]) - (m![3] ? aCentavos(m![3]) : 0)).toBe(aCentavos(total.valor));
  // Revisión de T1 (ronda 2): también lo que falta transferir o elegir (ESTADOS_DEVUELTO).
  const devuelto = await tarjeta(page, "Devuelto o por devolver");
  expect(devuelto.valor).toMatch(/^\$[\d,]+\.\d{2}$/);
  expect(devuelto.pie).toBe("Reembolsos y saldo a favor de cualquier pedido, ya dados o pendientes; no se suma al total");
  await expect(page.getByRole("main").getByText("Neto", { exact: true })).toHaveCount(0);
  // Ningún reporte se quedó sin cargar (las «Alertas del panel» del layout son otra cosa).
  await expect(page.getByRole("main").getByRole("alert").filter({ hasText: "No se pudieron cargar" })).toHaveCount(0);
});

/** Las cifras de «Ventas e ingresos», en centavos. */
async function cifras(page: Page) {
  await page.goto("/panel/reportes");
  const total = await tarjeta(page, "Total vendido");
  const m = total.pie.match(/^Productos (\$[\d,]+\.\d{2}) · Envío (\$[\d,]+\.\d{2})(?: · Reclamaciones (−\$[\d,]+\.\d{2}))?$/);
  expect(m, `pie de «Total vendido»: ${total.pie}`).not.toBeNull();
  return {
    total: aCentavos(total.valor),
    productos: aCentavos(m![1]),
    envio: aCentavos(m![2]),
    reclamaciones: m![3] ? aCentavos(m![3]) : 0,
    devuelto: aCentavos((await tarjeta(page, "Devuelto o por devolver")).valor),
    pedidos: Number((await tarjeta(page, "Pedidos pagados")).valor),
    ticket: aCentavos((await tarjeta(page, "Ticket promedio")).valor),
  };
}

/** TODAS las filas de la base, sin los filtros de reporteVentas: agregarVentas decide qué cuenta. */
async function filasDeLaBase() {
  const c = new Client({ connectionString: DB_URL });
  await c.connect();
  try {
    return {
      pedidos: (await c.query<PedidoVentaRow>("select id, estado, subtotal, descuento, envio_costo from public.pedidos")).rows,
      renglones: (
        await c.query<RenglonVentaRow>(
          "select pedido_id, es_preventa, precio_unitario, cantidad, cancelado_en from public.pedido_items",
        )
      ).rows,
      compensaciones: (
        await c.query<CompensacionVentaRow>(
          "select pedido_id, causa, estado, monto_de_pago, monto_de_saldo from public.compensaciones",
        )
      ).rows,
    };
  } finally {
    await c.end();
  }
}

/** Las cifras de Reportes que suman esas filas (sin los pedidos `fuera`), en centavos como `cifras`. */
function cifrasDe(f: Awaited<ReturnType<typeof filasDeLaBase>>, fuera: string[] = []) {
  const v = agregarVentas(
    f.pedidos.filter((p) => !fuera.includes(p.id)),
    f.renglones.filter((r) => !fuera.includes(r.pedido_id)),
    f.compensaciones.filter((k) => !fuera.includes(k.pedido_id)),
  );
  const cent = (n: number) => Math.round(n * 100);
  return {
    total: cent(v.totalVendido),
    productos: cent(v.productos),
    envio: cent(v.envio),
    reclamaciones: cent(v.reclamaciones),
    devuelto: cent(v.devuelto),
    pedidos: v.numPedidos,
    ticket: cent(v.ticketPromedio),
  };
}

/** Corre `fn` en una conexión sin disparadores ni llaves foráneas (como la limpieza) y la confirma. */
async function sinDisparadores(fn: (c: Client) => Promise<void>): Promise<void> {
  const c = new Client({ connectionString: DB_URL });
  await c.connect();
  try {
    await c.query("begin");
    await c.query("set local session_replication_role = replica");
    await fn(c);
    await c.query("commit");
  } catch (e) {
    await c.query("rollback").catch(() => undefined);
    throw e;
  } finally {
    await c.end();
  }
}

/**
 * B7-bis T8 (FX-07/3): Reportes al centavo EN LA PANTALLA, con los pedidos de la prueba de T1
 * (tests/helpers/reportes-fx07.ts: cupón, renglón cancelado, preventa, devolución parcial y
 * reclamación, un cancelado con su reembolso y tres que nunca fueron venta) sembrados de verdad en la
 * base, como en tests/integracion/ventas-por-mes.test.ts pero confirmados. Su paso a pagado va hace
 * 11 meses, un mes sin otras ventas: su fila de «Ventas por mes» es solo de ellos. «Total vendido» y
 * las demás tarjetas cuentan toda la base, y los `beforeAll`/`afterAll` de otras specs (que el candado
 * no cubre) crean y borran pedidos a la par. B7-ter T3 ([27]): ya no se restan cifras globales leídas en
 * momentos distintos. En un mismo intento se leen todas las filas de la base, la pantalla y otra vez
 * las filas (si cambiaron en medio, se repite): la pantalla es `agregarVentas(todas)` y
 * `agregarVentas(todas) − agregarVentas(sin lo sembrado)` es ESPERADO_FX07. El candado exclusivo
 * queda para que dos copias de esta prueba no siembren a la vez en el mismo mes. Se borran al terminar.
 */
test.describe("FX-07/3 · Reportes al centavo con cupón, cancelación parcial, preventa y devolución", () => {
  test.use({ configGlobal: "exclusivo" });
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");

  test("las tarjetas suben exactamente lo de estos pedidos y su mes de «Ventas por mes» dice lo suyo", async ({ page }) => {
    test.setTimeout(120_000);
    const correo = (clave: string) => `${MARCA}-fx07e2e-${clave.toLowerCase()}@saskesita.test`;
    const ids: string[] = [];
    const c = new Client({ connectionString: DB_URL });
    await c.connect();
    const { rows: m } = await c.query<{ venta: Date; mes: string }>(
      `select x.venta, to_char(x.venta at time zone 'America/Mexico_City', 'YYYY-MM') as mes
         from (select (date_trunc('month', now() at time zone 'America/Mexico_City') - interval '11 months'
                       + interval '14 days 12 hours') at time zone 'America/Mexico_City' as venta) x`,
    );
    await c.end();
    const [anio, num] = m[0].mes.split("-").map(Number);
    const nombre = new Intl.DateTimeFormat("es-MX", { month: "long", year: "numeric", timeZone: "UTC" }).format(
      new Date(Date.UTC(anio, num - 1, 15, 12)),
    );
    const filaDelMes = page
      .getByRole("table", { name: "Ventas por mes y por tipo" })
      .getByRole("row")
      .filter({ has: page.getByRole("rowheader", { name: nombre, exact: true }) });

    await page.goto("/panel/reportes");
    await expect(filaDelMes, `${nombre} no tiene otras ventas`).toHaveCount(0);
    try {
      await sinDisparadores(async (c) => {
        for (const p of PEDIDOS_FX07) {
          const total = p.subtotal - p.descuento + p.envio_costo;
          const { rows } = await c.query<{ id: string }>(
            `insert into public.pedidos (numero, email, es_invitado, estado, subtotal, descuento, envio_costo, total,
                                         metodo_pago, paqueteria, direccion_envio, creado_en)
             values ($1, $2, true, $3::public.estado_pedido, $4, $5, $6, $7, 'transferencia_manual', 'estafeta',
                     '{}'::jsonb, $8)
             returning id`,
            [`SK-${MARCA}-fx07e2e-${p.clave}`, correo(p.clave), p.estado, p.subtotal, p.descuento, p.envio_costo,
             total.toFixed(2), m[0].venta],
          );
          ids.push(rows[0].id);
          // Los que nunca se vendieron (F, G y H) no pasaron por pagado: sin ese paso en la bitácora.
          if (!p.nuncaVendido)
            await c.query(
              `insert into public.auditoria_pedidos (tabla, registro_id, accion, datos_antes, datos_despues, creado_en)
               values ('pedidos', $1, 'UPDATE', '{"estado": "pendiente_pago"}', '{"estado": "pagado"}', $2)`,
              [rows[0].id, m[0].venta],
            );
          for (const r of p.renglones)
            await c.query(
              `insert into public.pedido_items (pedido_id, producto_nombre, precio_unitario, cantidad, es_preventa,
                                                anticipo_monto, saldo_monto, cancelado_en, cancelacion_causa)
               values ($1, $2, $3::numeric, $4::int, $5::boolean,
                       case when $5::boolean then $3::numeric * $4::int else 0 end,
                       0, case when $6::text is not null then now() end, $6::text)`,
              [rows[0].id, `${MARCA} FX-07 ${p.clave}`, r.precio, r.cantidad, r.es_preventa ?? false, r.cancelado ?? null],
            );
          for (const k of p.compensaciones)
            await c.query(
              `insert into public.compensaciones (pedido_id, causa, opciones, monto_de_pago, monto_de_saldo, estado,
                                                  bonificacion_supuesto)
               values ($1, $2::text, array['reembolso', 'credito'], $3, $4, $5,
                       case when $2::text = 'bonificacion' then 'defecto' end)`,
              [rows[0].id, k.causa, k.monto_de_pago, k.monto_de_saldo ?? 0, k.estado],
            );
        }
      });

      const cent = (n: number) => Math.round(n * 100);
      await expect(async () => {
        const filas = await filasDeLaBase();
        const pantalla = await cifras(page);
        const todas = cifrasDe(filas);
        expect(cifrasDe(await filasDeLaBase()), "la base cambió mientras se leía la pantalla").toEqual(todas);
        // La pantalla es lo que suman todas las filas de la base…
        expect(pantalla).toEqual(todas);
        // …y lo sembrado sube justo lo de estos pedidos.
        const sin = cifrasDe(filas, ids);
        expect({
          total: todas.total - sin.total,
          productos: todas.productos - sin.productos,
          envio: todas.envio - sin.envio,
          reclamaciones: todas.reclamaciones - sin.reclamaciones,
          devuelto: todas.devuelto - sin.devuelto,
          pedidos: todas.pedidos - sin.pedidos,
        }).toEqual({
          total: cent(ESPERADO_FX07.totalVendido),
          productos: cent(ESPERADO_FX07.productos),
          envio: cent(ESPERADO_FX07.envio),
          reclamaciones: cent(ESPERADO_FX07.reclamaciones),
          devuelto: cent(ESPERADO_FX07.devuelto),
          pedidos: ESPERADO_FX07.numPedidos,
        });
        // Las cifras siguen cuadrando entre sí con estos pedidos.
        expect(pantalla.productos + pantalla.envio - pantalla.reclamaciones).toBe(pantalla.total);
        expect(Math.abs(pantalla.ticket - pantalla.total / pantalla.pedidos)).toBeLessThanOrEqual(0.5);
      }).toPass({ timeout: 60_000 });

      // Su mes: existencia, preventa y total al centavo; el total es lo que subió «Productos».
      await expect(filaDelMes).toHaveCount(1);
      const celdas = filaDelMes.getByRole("cell");
      await expect(celdas.nth(0)).toHaveText(
        `${pesos(POR_MES_FX07.existencia.monto)} · ${POR_MES_FX07.existencia.pedidos} ped.`,
      );
      await expect(celdas.nth(1)).toHaveText(`${pesos(POR_MES_FX07.preventa.monto)} · ${POR_MES_FX07.preventa.pedidos} ped.`);
      await expect(celdas.nth(2)).toHaveText(pesos(ESPERADO_FX07.productos));
    } finally {
      await sinDisparadores(async (c) => {
        await c.query(
          `delete from public.auditoria_pedidos where registro_id = any($1::uuid[])
              or registro_id in (select id from public.pedido_items where pedido_id = any($1::uuid[]))
              or registro_id in (select id from public.compensaciones where pedido_id = any($1::uuid[]))`,
          [ids],
        );
        await c.query("delete from public.compensaciones where pedido_id = any($1::uuid[])", [ids]);
        await c.query("delete from public.pedido_items where pedido_id = any($1::uuid[])", [ids]);
        await c.query("delete from public.pedidos where id = any($1::uuid[])", [ids]);
      });
    }
  });
});

/** Pesos como los pinta la tienda web (`pesos` de src/lib/formato), armado aquí. */
function pesos(n: number): string {
  return `$${new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)}`;
}
