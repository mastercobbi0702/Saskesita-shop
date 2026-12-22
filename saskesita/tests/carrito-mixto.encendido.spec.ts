/**
 * B7 T8 · Preventas 11: la compra de un carrito mixto por el checkout, con la tienda encendida.
 * 3 piezas en existencia de $300 y 1 preventa de $1,000 (anticipo mínimo 50 %), Estafeta:
 *  - 4 piezas → tarifa «desde 4» de Estafeta ($260; encenderTienda), sin envío gratis (umbral $5,000);
 *  - hoy se paga lo de existencia completo + el anticipo + el envío: $900 + $500 + $260 = $1,660;
 *    al subir el anticipo a $700, $1,860, y el saldo que queda para cuando llegue baja a $300;
 *  - lo que dice la pantalla es lo que calcula el espejo de TS (`calcularResumen`, el mismo cálculo
 *    que crear_pedido; tests/integracion/checkout-espejo.test.ts) y lo que cobra la base: el pago
 *    inicial, el total, el renglón de la preventa y la reserva de lo de existencia.
 * Las cifras esperadas se calculan aquí a mano, aparte del código que se prueba.
 *   PRUEBA_ENCENDIDO=1 CRON_SECRET=<desechable> RESEND_API_KEY= \
 *     npx playwright test -c playwright.fase7a.config.ts --project=encendido --workers 1 \
 *     tests/carrito-mixto.encendido.spec.ts
 */
import "./helpers/setup-ws";
import { test, expect } from "./fixtures";
import { ipDePrueba } from "./helpers/acceso";
import { marcarCasillasLegales } from "./helpers/checkout";
import { apagarTienda, encenderTienda } from "./helpers/encendido";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { crearPreventaProducto } from "./helpers/fila";
import { consultaPg } from "./helpers/pedido-confiable";
import { asegurarConfig, crearVariante, inventarioDe, limpiarTodo } from "./helpers/siembra";
import { calcularResumen } from "../src/lib/checkout/resumen";
import type { ArticuloCarrito } from "../src/lib/carrito/tipos";

const CLAVE_CARRITO = "saskesita_carrito_v1";
/** Las tarifas que dejan asegurarConfig() (1 a 3 piezas) y encenderTienda() (desde 4 piezas). */
const TARIFAS = { estafeta: 200, fedex: 250, correos: 100 };
const DESDE_4 = { estafeta: 260, fedex: 320, correos: 150 };
const UMBRAL = 5000;

/** Pesos como los pinta la tienda web (`pesos` de src/lib/formato), armado aquí. */
const mxn = (n: number) =>
  `$${new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)}`;

test.describe("E2E · carrito mixto por el checkout con la tienda encendida (B7 T8)", () => {
  test.skip(
    process.env.PRUEBA_ENCENDIDO !== "1" || !credencialesPresentes() || !process.env.CRON_SECRET,
    "Solo con PRUEBA_ENCENDIDO=1, Supabase local y CRON_SECRET.",
  );

  test.beforeAll(async () => {
    await asegurarConfig();
    await encenderTienda();
  });
  test.afterAll(async () => {
    await apagarTienda();
    await limpiarTodo();
  });

  test("hoy cobra lo de existencia, el anticipo y el envío, como el espejo TS↔SQL", async ({ page }) => {
    test.setTimeout(120_000);
    await page.setExtraHTTPHeaders({ "x-real-ip": ipDePrueba() });
    const ex = await crearVariante({ precio: 300, stock: 5 });
    const pv = await crearPreventaProducto({ precio: 1000 });
    const [fichas] = await consultaPg<{ slug_ex: string; slug_pv: string; fecha: string }>(
      `select (select slug from public.productos where id = $1) as slug_ex,
              (select slug from public.productos where id = $2) as slug_pv,
              (select fecha_estimada_llegada::text from public.productos where id = $2) as fecha`,
      [ex.productoId, pv.productoId],
    );
    const articulos: ArticuloCarrito[] = [
      {
        varianteId: ex.varianteId, slug: fichas.slug_ex, nombre: "Figura de existencia", categoria: "Figura",
        varianteDesc: null, precio: 300, esPreventa: false, anticipoPct: null, cantidad: 3, stockMax: 5,
      },
      {
        varianteId: pv.varianteId, slug: fichas.slug_pv, nombre: "Figura en preventa", categoria: "Figura",
        varianteDesc: null, precio: 1000, esPreventa: true, anticipoPct: 50, cantidad: 1, stockMax: 99,
        fechaEstimada: fichas.fecha,
      },
    ];
    // Las cifras a mano: 4 piezas → tarifa «desde 4»; 900 + 1000 = 1900 < 5000 → sí se cobra envío.
    const ENVIO = 260;
    const HOY_MINIMO = 900 + 500 + ENVIO;
    const ANTICIPO = 700;
    const HOY = 900 + ANTICIPO + ENVIO;
    const SALDO = 1000 - ANTICIPO;
    const TOTAL = 900 + 1000 + ENVIO;
    // El espejo de TS dice lo mismo.
    const espejo = (anticipos: Record<string, number>) =>
      calcularResumen({
        articulos, anticipos, tarifas: TARIFAS, tarifasDesde4: DESDE_4, umbral: UMBRAL, paqueteria: "estafeta",
        metodo: "transferencia_manual", descuentoCupon: 0, saldoDisponible: 0, usarSaldo: false,
      });
    expect(espejo({})).toMatchObject({ envio: ENVIO, aPagar: HOY_MINIMO, saldoPosterior: 500, total: TOTAL, mixto: true });
    expect(espejo({ [pv.varianteId]: ANTICIPO })).toMatchObject({ aPagar: HOY, saldoPosterior: SALDO, total: TOTAL });

    await page.addInitScript(
      ([clave, a]) => window.localStorage.setItem(clave as string, JSON.stringify(a)),
      [CLAVE_CARRITO, articulos] as const,
    );
    await page.goto("/checkout");
    const email = `${MARCA}-mixto@saskesita.test`;
    await page.getByPlaceholder("Tu nombre completo").fill("QA Mixto");
    await page.getByPlaceholder("correo@ejemplo.com").fill(email);
    await page.getByPlaceholder("Calle, número, colonia").fill("Calle de Prueba 1");
    await page.getByPlaceholder("Acapulco").fill("Acapulco");
    await page.getByPlaceholder("Guerrero").fill("Guerrero");
    await page.getByPlaceholder("39300").fill("39300");
    await page.getByRole("radio", { name: /Estafeta/ }).check({ force: true });
    await page.getByRole("radio", { name: /Transferencia manual/ }).check({ force: true });

    const aPagarHoy = page.getByText("A pagar hoy", { exact: true }).locator("..");
    await expect(page.getByText("Envío (4 piezas, Estafeta)", { exact: true }).locator("..")).toContainText(mxn(ENVIO));
    await expect(aPagarHoy).toContainText(mxn(HOY_MINIMO));
    await expect(page.getByText(`mínimo ${mxn(500)} · hasta ${mxn(1000)}`)).toBeVisible();

    // Sube el anticipo de la preventa: cambian lo de hoy y el saldo que queda.
    const anticipo = page.getByLabel("Anticipo de hoy · Figura en preventa");
    await anticipo.fill(String(ANTICIPO));
    await anticipo.blur();
    await expect(aPagarHoy).toContainText(mxn(HOY));
    await expect(page.getByText("Saldo posterior:").locator("..")).toContainText(mxn(SALDO));
    // La casilla de la preventa dice el anticipo que se paga hoy (docs/legal §4.4).
    await expect(page.getByText(new RegExp(`hoy pago ${mxn(ANTICIPO).replace(/[$.]/g, "\\$&")};`))).toBeVisible();

    await marcarCasillasLegales(page);
    await page.getByRole("button", { name: /Confirmar pedido/ }).click();
    await page.waitForURL(/\/pedido\/SK-\d+/, { timeout: 30_000 });

    // La base cobra lo que dijo la pantalla.
    const [pedido] = await consultaPg<{
      id: string; estado: string; subtotal: number; envio: number; total: number; pago: number; concepto: string;
    }>(
      `select p.id, p.estado::text as estado, p.subtotal::float8 as subtotal, p.envio_costo::float8 as envio,
              p.total::float8 as total, g.monto::float8 as pago, g.concepto
         from public.pedidos p join public.pagos g on g.pedido_id = p.id where p.email = $1`,
      [email],
    );
    expect(pedido).toMatchObject({
      estado: "pendiente_pago", subtotal: 1900, envio: ENVIO, total: TOTAL, pago: HOY, concepto: "anticipo",
    });
    const renglones = await consultaPg<{ es_preventa: boolean; cantidad: number; precio: number; anticipo: number; saldo: number }>(
      `select es_preventa, cantidad, precio_unitario::float8 as precio, anticipo_monto::float8 as anticipo,
              saldo_monto::float8 as saldo
         from public.pedido_items where pedido_id = $1 order by es_preventa`,
      [pedido.id],
    );
    // De contado, lo «adelantado» del renglón es el renglón completo (crear_pedido): se paga todo hoy.
    expect(renglones).toEqual([
      { es_preventa: false, cantidad: 3, precio: 300, anticipo: 900, saldo: 0 },
      { es_preventa: true, cantidad: 1, precio: 1000, anticipo: ANTICIPO, saldo: SALDO },
    ]);
    // Lo de existencia queda apartado mientras corre el plazo; la preventa no aparta nada hasta llegar.
    expect(await inventarioDe(ex.varianteId)).toEqual({ stock_actual: 5, stock_reservado: 3 });
    expect(await inventarioDe(pv.varianteId)).toEqual({ stock_actual: 0, stock_reservado: 0 });
    // «Mi pedido» pide ese mismo monto para transferir.
    await expect(page.getByRole("main")).toContainText(mxn(HOY));
  });
});
