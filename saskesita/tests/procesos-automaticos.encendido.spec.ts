/**
 * B7 T9 (Compra 9, Barrido 14) · Los procesos automáticos por su ruta real, con la tienda encendida.
 * Hasta aquí las rutas de los crons se probaban con simulaciones (tests/contract) y las funciones
 * por SQL; nadie llamaba de verdad la de vencer anticipos ni veía la contra entrega vencida.
 *  1. Cada ruta de `/api/cron/*` responde 401 sin la clave del cron (o con otra) y 200 con ella;
 *     los crons de vercel.json apuntan a rutas que existen.
 *  2. Una contra entrega con el apartado de 72 h vencido se libera por `/api/cron/liberar-reservas`:
 *     cancelada por plazo, la reserva suelta y `cancelado_plazo` encolado. La clienta ve en
 *     «Mi pedido» que venció su apartado y hasta cuándo escribir (T&C 5.5), como en su correo.
 *  3. Una preventa sin liquidar, pasada la gracia, se vence por `/api/cron/vencer-anticipos`:
 *     cancelada, lo adelantado y el envío en saldo a favor (sin pena) y `preventa_vencida`
 *     encolado. La clienta lo ve en «Mi pedido».
 * Los procesos cancelan TODO lo vencido de la base local: corre sola.
 *   PRUEBA_ENCENDIDO=1 CRON_SECRET=<desechable> RESEND_API_KEY= \
 *     npx playwright test -c playwright.fase7a.config.ts --project=encendido --workers 1 \
 *     tests/procesos-automaticos.encendido.spec.ts
 */
import "./helpers/setup-ws";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { APIRequestContext, Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { ipDePrueba } from "./helpers/acceso";
import { crearAdmin, type UsuarioPrueba } from "./helpers/clientes";
import { apagarTienda, encenderTienda } from "./helpers/encendido";
import { credencialesPresentes } from "./helpers/entorno";
import { apartar, crearPreventaProducto, verificar } from "./helpers/fila";
import { consultaPg, rpcComoPersonal } from "./helpers/pedido-confiable";
import { pedir } from "./helpers/pedido-y-pago";
import {
  confirmado,
  entregarAvisosSaldo,
  fijarRegla,
  terminosConL2,
  vencerSaldo,
} from "./helpers/preventas-bd";
import {
  asegurarConfig,
  crearVariante,
  inventarioDe,
  limpiarTodo,
} from "./helpers/siembra";
import { pesos } from "../src/lib/formato";

test.describe.configure({ mode: "serial" });

// __dirname: Playwright compila las specs a CommonJS.
const SASKESITA = join(__dirname, "..");
const CRON = join(SASKESITA, "src", "app", "api", "cron");

/** La fecha como la pinta la tienda web (`fechaHoraCentro`), armada aquí aparte con Intl. */
const enCentro = (instante: Date | string) =>
  `${new Intl.DateTimeFormat("es-MX", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "America/Mexico_City",
  }).format(new Date(instante))} (hora del Centro)`;

/** Una RPC de preparación que debe salir bien. */
function ok(
  r: { data: unknown; error: { message: string } | null },
  que: string,
): unknown {
  if (r.error) throw new Error(`${que}: ${r.error.message}`);
  return r.data;
}

/** El proceso, como lo llama el cron de Vercel. */
async function proceso(request: APIRequestContext, ruta: string) {
  const r = await request.get(ruta, {
    headers: { authorization: `Bearer ${process.env.CRON_SECRET}` },
    timeout: 60_000,
  });
  expect(r.status(), `${ruta}: ${await r.text()}`).toBe(200);
  return r.json();
}

type Pedido = {
  estado: string;
  cancelado_origen: string | null;
  motivo_cancelacion: string | null;
};
const pedidoDe = async (id: string) =>
  (
    await consultaPg<Pedido>(
      "select estado::text as estado, cancelado_origen, motivo_cancelacion from public.pedidos where id = $1",
      [id],
    )
  )[0];

/** Abre «Mi pedido» con el enlace privado, como la clienta desde su correo. */
async function abrirMiPedido(page: Page, token: string, numero: string) {
  await page.goto(`/p/${token}`);
  await expect(page).toHaveURL(new RegExp(`/pedido/${numero}$`));
  return page.getByRole("region", { name: "Lo que sigue" });
}

test.describe("E2E · procesos automáticos por su ruta real (B7 T9)", () => {
  test.skip(
    process.env.PRUEBA_ENCENDIDO !== "1" ||
      !credencialesPresentes() ||
      !process.env.CRON_SECRET,
    "Solo con PRUEBA_ENCENDIDO=1, Supabase local y CRON_SECRET.",
  );

  let staff: UsuarioPrueba;
  test.beforeAll(async () => {
    test.setTimeout(120_000);
    await asegurarConfig();
    await encenderTienda();
    staff = await crearAdmin();
  });
  test.afterAll(async () => {
    await apagarTienda();
    await limpiarTodo();
  });
  test.beforeEach(async ({ page }) => {
    await page.setExtraHTTPHeaders({ "x-real-ip": ipDePrueba() });
  });

  test("cada ruta de /api/cron responde 401 sin la clave del cron y 200 con ella", async ({
    request,
  }) => {
    test.setTimeout(180_000);
    const rutas = readdirSync(CRON, { withFileTypes: true })
      .filter(
        (d) => d.isDirectory() && existsSync(join(CRON, d.name, "route.ts")),
      )
      .map((d) => `/api/cron/${d.name}`);
    expect(rutas).toEqual(
      expect.arrayContaining([
        "/api/cron/liberar-reservas",
        "/api/cron/revalidar-config",
        "/api/cron/stock-bajo",
        "/api/cron/vencer-anticipos",
      ]),
    );
    const vercel = JSON.parse(
      readFileSync(join(SASKESITA, "vercel.json"), "utf8"),
    ) as { crons: { path: string }[] };
    expect(
      vercel.crons.map((c) => c.path).filter((p) => !rutas.includes(p)),
      "crons de vercel.json sin ruta",
    ).toEqual([]);

    for (const ruta of rutas) {
      // B7-bis T2: cada caso con su etiqueta (antes la clave sin «Bearer» también decía «otra clave»).
      for (const [caso, authorization] of [
        ["sin la cabecera authorization", undefined],
        ["con otra clave", "Bearer otra-clave-de-prueba"],
        ["con la clave del cron sin «Bearer »", process.env.CRON_SECRET!],
      ] as const) {
        const r = await request.get(ruta, {
          headers: authorization ? { authorization } : {},
        });
        expect(r.status(), `${ruta} ${caso}`).toBe(401);
      }
      await proceso(request, ruta);
    }
  });

  test("una contra entrega vencida se libera por la ruta y «Mi pedido» dice que venció el apartado", async ({
    page,
    request,
  }) => {
    test.setTimeout(180_000);
    const v = await crearVariante({ precio: 480, stock: 5 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }], {
      metodo: "contra_entrega",
      cp: "39300",
    });
    expect((await inventarioDe(v.varianteId)).stock_reservado).toBe(1);
    // Las 72 h corridas ya pasaron (con el reloj de la base).
    await consultaPg(
      "update public.pagos set vence_en = now() - interval '1 minute' where id = $1",
      [p.pagoId],
    );

    // pg_cron también corre el proceso: si tomó el pedido primero, la siguiente vuelta ya lo ve cancelado.
    await expect(async () => {
      await proceso(request, "/api/cron/liberar-reservas");
      expect((await pedidoDe(p.id)).estado).toBe("cancelado");
    }).toPass({ timeout: 60_000 });
    expect(await pedidoDe(p.id)).toEqual({
      estado: "cancelado",
      cancelado_origen: "plazo",
      motivo_cancelacion: "Venció el apartado de 72 h de contra entrega",
    });
    expect((await inventarioDe(v.varianteId)).stock_reservado).toBe(0);
    const avisos = await consultaPg<{
      clave_idem: string;
      tardio_hasta: string;
      descartado: boolean;
    }>(
      `select clave_idem, datos ->> 'tardio_hasta' as tardio_hasta, descartado_en is not null as descartado
         from public.avisos where pedido_id = $1 and tipo = 'cancelado_plazo'`,
      [p.id],
    );
    expect(avisos).toEqual([
      {
        clave_idem: `cancel_plazo:${p.id}`,
        tardio_hasta: expect.any(String),
        descartado: false,
      },
    ]);

    const loQueSigue = await abrirMiPedido(
      page,
      p.respuesta.token as string,
      p.numero,
    );
    await expect(
      loQueSigue.getByText("Tu pedido está cancelado.", { exact: true }),
    ).toBeVisible();
    await expect(
      loQueSigue.getByRole("heading", { name: "Venció tu apartado" }),
    ).toBeVisible();
    await expect(loQueSigue).toContainText(
      "Cancelamos tu pedido porque venció el apartado de 72 horas del pago contra entrega. Tus piezas vuelven a la venta.",
    );
    // La misma fecha que su correo (cancelado_plazo).
    await expect(loQueSigue).toContainText(
      `Si se te pasó, escríbenos por WhatsApp antes del ${enCentro(avisos[0].tardio_hasta)}: si las piezas siguen disponibles, coordinamos la entrega.`,
    );
  });

  test("una preventa sin liquidar se vence por la ruta y «Mi pedido» muestra su saldo a favor", async ({
    page,
    request,
  }) => {
    test.setTimeout(180_000);
    const pv = await crearPreventaProducto({ stock: 1 });
    const p = await apartar(pv.varianteId);
    await verificar(staff, p);
    ok(
      await rpcComoPersonal(staff, "registrar_llegada", {
        p_pedido_id: p.id,
        p_item_ids: null,
      }),
      "registrar_llegada",
    );
    const [g] = await consultaPg<{ id: string }>(
      "select id from public.pagos where pedido_id = $1 and concepto = 'saldo' order by creado_en desc limit 1",
      [p.id],
    );
    ok(
      await rpcComoPersonal(staff, "iniciar_plazo_liquidacion", {
        p_pago_id: g.id,
      }),
      "iniciar_plazo_liquidacion",
    );
    // Sin pena (Términos sin L2): lo adelantado va a saldo a favor. El plazo venció hace 5 días (ya
    // pasó la gracia de 3) con sus tres avisos entregados (A.3); en una transacción, para que nadie
    // lo vea vencido a medio preparar.
    const sinL2 = await terminosConL2(false);
    await confirmado(async (c) => {
      await fijarRegla(
        p.id,
        { regla: "saldo_a_favor", acepto: false, version: sinL2 },
        c,
      );
      await vencerSaldo(g.id, 5, c);
      await entregarAvisosSaldo(p.id, g.id, undefined, c);
    });

    await expect(async () => {
      await proceso(request, "/api/cron/vencer-anticipos");
      expect((await pedidoDe(p.id)).estado).toBe("cancelado");
    }).toPass({ timeout: 60_000 });
    expect(await pedidoDe(p.id)).toEqual({
      estado: "cancelado",
      cancelado_origen: "preventa_vencida",
      motivo_cancelacion: "No se liquidó la preventa a tiempo",
    });
    const [pagado] = await consultaPg<{ anticipo: number }>(
      "select monto::float8 as anticipo from public.pagos where id = $1",
      [p.pagoId],
    );
    const comps = await consultaPg<{
      causa: string;
      estado: string;
      monto: number;
    }>(
      `select causa::text as causa, estado::text as estado, (monto_de_pago + monto_de_saldo)::float8 as monto
         from public.compensaciones where pedido_id = $1`,
      [p.id],
    );
    // Lo que pagó con el anticipo (que ya trae el envío) vuelve completo; compró sin cuenta: lo pasa con su código.
    expect(comps).toEqual([
      {
        causa: "no_liquidado",
        estado: "credito_pendiente_cuenta",
        monto: pagado.anticipo,
      },
    ]);
    const avisos = await consultaPg<{
      clave_idem: string;
      descartado: boolean;
    }>(
      `select clave_idem, descartado_en is not null as descartado
         from public.avisos where pedido_id = $1 and tipo = 'preventa_vencida'`,
      [p.id],
    );
    expect(avisos).toEqual([
      { clave_idem: `vencida:${p.id}`, descartado: false },
    ]);

    const loQueSigue = await abrirMiPedido(
      page,
      p.respuesta.token as string,
      p.numero,
    );
    await expect(
      loQueSigue.getByText("Tu pedido está cancelado.", { exact: true }),
    ).toBeVisible();
    await expect(
      loQueSigue.getByRole("heading", {
        name: `Tienes ${pesos(pagado.anticipo)} de saldo a favor`,
      }),
    ).toBeVisible();
    await expect(loQueSigue).not.toContainText("Venció tu apartado");
    // B7-bis T1 (4; borrador legal §3.6 aviso 4): el motivo, como en el correo; sin la pena no dice
    // que algo no se devuelve.
    const [{ nombre }] = await consultaPg<{ nombre: string }>(
      "select producto_nombre as nombre from public.pedido_items where pedido_id = $1",
      [p.id],
    );
    await expect(loQueSigue.getByRole("heading", { name: "Cancelamos tu preventa" })).toBeVisible();
    await expect(loQueSigue).toContainText(
      `Cancelamos tu preventa de ${nombre} porque no recibimos tu saldo ni tu cancelación antes del`,
    );
    await expect(loQueSigue).not.toContainText("no se devuelve");
    // Revisión de T1: la variante B del aviso 4, como el correo; sin cuenta, cómo reclamarlo.
    await expect(loQueSigue).toContainText(
      `Lo que pagaste (${pesos(pagado.anticipo)}) ya está en tu saldo a favor. No caduca. Para usarlo, crea una cuenta o inicia sesión con el correo de este pedido y reclámalo en «Mi pedido».`,
    );
  });
});
