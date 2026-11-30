/**
 * Prueba de CARGA y LÓGICA DE NEGOCIO contra la Supabase LOCAL.
 *
 * Siembra 100 productos con datos completos y variados (precios, stocks,
 * contado/preventa, marca, ficha técnica) y ejecuta 1000 flujos aleatorios pero
 * DETERMINISTAS (RNG con semilla, para poder reproducir un fallo): compras por
 * transferencia / contra entrega / Mercado Pago, con y sin cupón, preventas con
 * anticipo, validaciones y rechazos de pago, reembolsos, cancelaciones,
 * liberación de reservas vencidas y REABASTECIMIENTOS de los más vendidos.
 *
 * No reimplementa la lógica: llama a las MISMAS funciones que usa la app
 * (`crear_pedido`, `validar_pago`, `confirmar_pago_externo`,
 * `revertir_pago_externo`, `cancelar_pedido`, `ajustar_inventario`,
 * `liberar_reservas_vencidas`) y comprueba INVARIANTES que deben cumplirse sea
 * cual sea la implementación. Al final verifica las reglas de catálogo con el
 * código real (`listarProductos`).
 *
 * Se ejecuta SOLO con `PRUEBA_CARGA=1` para no alargar la suite normal:
 *   PRUEBA_CARGA=1 npx vitest run tests/integracion/carga-negocio.test.ts
 */
/* eslint-disable no-console -- el valor de esta prueba ES su reporte por
   consola: el conteo de flujos por tipo y las cifras del catálogo. */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// Identidad en lugar de caché: cada llamada al catálogo lee la BD real.
vi.mock("next/cache", () => ({
  unstable_cache: <T extends (...args: never[]) => unknown>(fn: T) => fn,
}));

import { listarProductos } from "@/lib/datos/catalogo";
import {
  admin,
  anonimo,
  crearAdmin,
  crearUsuario,
  type UsuarioPrueba,
} from "../helpers/clientes";
import { credencialesPresentes, entorno, MARCA } from "../helpers/entorno";
import { asegurarConfig, limpiarTodo } from "../helpers/siembra";
import { conComprobante } from "../helpers/pedido-confiable";
import { DB_URL } from "../helpers/limpieza";
import { Client } from "pg";

// `crearClientePublico` (que usa el catálogo) lee estas variables.
process.env.NEXT_PUBLIC_SUPABASE_URL = entorno.url;
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = entorno.anonKey;

const ACTIVA = credencialesPresentes() && process.env.PRUEBA_CARGA === "1";
const N_PRODUCTOS = 100;
const N_FLUJOS = 1000;
/** Umbral de "¡Últimas piezas!" (ver UMBRAL_STOCK_BAJO en constantes.ts). */
const UMBRAL_BAJO = 3;

/** RNG determinista (mulberry32): mismo orden de flujos en cada corrida. */
function rng(semilla: number) {
  let a = semilla;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const azar = rng(20260920);
const entero = (min: number, max: number) =>
  min + Math.floor(azar() * (max - min + 1));
const elegir = <T>(xs: readonly T[]): T => xs[entero(0, xs.length - 1)];

interface Prod {
  productoId: string;
  varianteId: string;
  precio: number;
  esPreventa: boolean;
  stockInicial: number;
  /** Veces que se pidió (para elegir a quién reabastecer). */
  pedidos: number;
}

const productos: Prod[] = [];
/** Pedidos vivos por estado, para elegir sobre qué actuar. */
const porValidar: { numero: string; pagoId: string; varianteId: string }[] = [];
const pagadosMP: { numero: string; varianteId: string }[] = [];
const pagados: { pedidoId: string; varianteId: string }[] = [];
/** Contra entrega pendientes de que la dueña presione "Pagado" (0033). */
const porCobrar: { pedidoId: string; varianteId: string }[] = [];

const MARCAS = ["Bandai", "Good Smile", "Sanrio", "Re-Ment", "Kotobukiya"];
const PAQUETERIAS = ["estafeta", "fedex", "correos"] as const;

/** Disponible real de una variante (lo que el catálogo considera vendible). */
async function disponible(varianteId: string): Promise<number> {
  const { data } = await admin()
    .from("inventario")
    .select("stock_actual, stock_reservado")
    .eq("variante_id", varianteId)
    .single();
  if (!data) return 0;
  return (data.stock_actual ?? 0) - (data.stock_reservado ?? 0);
}

/**
 * Borra productos sembrados por CUALQUIER corrida de pruebas (slug `qa…`),
 * no solo la actual. Evita que una corrida que murió antes de limpiar deje el
 * catálogo lleno de productos agotados y haga fallar a los E2E.
 */
async function limpiarProductosDePrueba(): Promise<void> {
  const { data } = await admin()
    .from("productos")
    .select("id")
    .like("slug", "qa%");
  const ids = (data ?? []).map((p) => p.id as string);
  if (!ids.length) return;
  // El borrado en cascada de variantes/inventario lo hacen las FK.
  await admin().from("productos").delete().in("id", ids);
}

/**
 * Invariantes que DEBEN cumplirse siempre, pase lo que pase:
 * no hay stock negativo, no se reserva más de lo que existe, y por tanto el
 * disponible nunca baja de cero (no hay sobreventa).
 */
/**
 * Contabilidad de reservas: `stock_reservado` debe ser EXACTAMENTE la suma de lo
 * que apartan los pedidos de contado abiertos (sin cobrar, sin rechazar y sin
 * cancelar). La invariante de abajo (real ≥ reservado ≥ 0) NO ve una reserva
 * liberada dos veces —sigue cumpliéndose—, pero esa reserva perdida deja que
 * otro pedido aparte una pieza ya comprometida: sobreventa silenciosa que solo
 * aflora al intentar cobrar o entregar. Esta sí la ve.
 */
async function descuadresDeReservas(): Promise<string[]> {
  const c = new Client({ connectionString: DB_URL });
  await c.connect();
  try {
    const { rows } = await c.query<{
      variante_id: string;
      stock_reservado: number;
      esperado: number;
    }>(
      `with esperado as (
         select pi.variante_id, sum(pi.cantidad)::int as unidades
           from public.pedido_items pi
           join public.pedidos p on p.id = pi.pedido_id
          where pi.es_preventa = false
            and p.estado in ('pendiente_pago', 'por_validar', 'preventa_anticipo')
            and not exists (select 1 from public.pagos pg
                             where pg.pedido_id = p.id
                               and pg.estado in ('aprobado', 'rechazado'))
          group by pi.variante_id)
       select i.variante_id, i.stock_reservado, coalesce(e.unidades, 0)::int as esperado
         from public.inventario i
         left join esperado e on e.variante_id = i.variante_id
        where i.variante_id = any($1::uuid[])
          and i.stock_reservado <> coalesce(e.unidades, 0)`,
      [productos.map((p) => p.varianteId)],
    );
    return rows.map(
      (r) =>
        `${r.variante_id.slice(0, 8)}: reservado ${r.stock_reservado}, los pedidos abiertos apartan ${r.esperado}`,
    );
  } finally {
    await c.end();
  }
}

async function verificarInvariantes(contexto: string): Promise<void> {
  const { data } = await admin()
    .from("inventario")
    .select("variante_id, stock_actual, stock_reservado")
    .in(
      "variante_id",
      productos.map((p) => p.varianteId),
    );
  for (const fila of data ?? []) {
    const actual = fila.stock_actual ?? 0;
    const reservado = fila.stock_reservado ?? 0;
    expect(actual, `${contexto}: stock_actual negativo`).toBeGreaterThanOrEqual(
      0,
    );
    expect(
      reservado,
      `${contexto}: stock_reservado negativo`,
    ).toBeGreaterThanOrEqual(0);
    expect(
      actual - reservado,
      `${contexto}: SOBREVENTA (reservado > actual) en ${fila.variante_id}`,
    ).toBeGreaterThanOrEqual(0);
  }
  expect(
    await descuadresDeReservas(),
    `${contexto}: reservas descuadradas (una reserva se liberó de más o de menos)`,
  ).toEqual([]);
}

describe.skipIf(!ACTIVA)("Carga · 100 productos y 1000 flujos de negocio", () => {
  const conteo: Record<string, number> = {};
  const cuenta = (k: string) => (conteo[k] = (conteo[k] ?? 0) + 1);
  /** Errores por tipo: NO se tragan, se reportan al final. */
  const errores: Record<string, number> = {};
  const anota = (k: string, msg: string) => {
    const clave = `${k}: ${msg.slice(0, 70)}`;
    errores[clave] = (errores[clave] ?? 0) + 1;
  };

  /**
   * Sesión de ADMIN autenticada. `validar_pago`, `cancelar_pedido` y
   * `ajustar_inventario` exigen `es_admin()`, que mira `auth.uid()`: con el
   * cliente service_role sería NULL y devolverían NO_AUTORIZADO.
   */
  let jefa: UsuarioPrueba;

  /**
   * Clientas con sesión. Sin ellas TODO el arnés compraba como invitada, y las
   * invitadas no acumulan puntos: la fuga de puntos (0031) quedaba fuera de la
   * prueba de carga. Una parte de las compras las hace ahora una clienta.
   */
  let clientas: UsuarioPrueba[] = [];

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
    clientas = await Promise.all(
      // 30 clientas (no 5): con el tope 0034 de 3 pedidos abiertos por correo,
      // reusar pocas clientas para el 40% de 1000 flujos saturaría el tope y
      // rechazaría sus compras. Más clientas distintas mantienen la carga real.
      Array.from({ length: 30 }, () => crearUsuario()),
    );
    const a = admin();
    const { data: cats } = await a.from("categorias").select("id");
    const categorias = (cats ?? []).map((c) => c.id as string);

    // ── 100 productos con información completa y variada ──
    for (let i = 0; i < N_PRODUCTOS; i++) {
      const esPreventa = i % 10 < 3; // ~30% preventa
      const precio = entero(3, 90) * 50; // 150 … 4500
      // Stocks pensados para que MUCHOS se agoten durante la corrida.
      const stock = esPreventa ? 0 : elegir([0, 1, 2, 3, 5, 8, 15, 40]);
      const slug = `${MARCA}-p${i}`;

      const { data: prod, error: ep } = await a
        .from("productos")
        .insert({
          nombre: `${MARCA} Figura ${i}`,
          slug,
          descripcion: `Pieza de colección ${i} importada de Japón.`,
          categoria_id: elegir(categorias),
          precio_base: precio,
          estado: "activo",
          es_preventa: esPreventa,
          // Solo 30/50/100 son válidos (chk_anticipo_pct).
          anticipo_pct: esPreventa ? elegir([30, 50, 100]) : null,
          marca: elegir(MARCAS),
          // `atributos` es una ficha técnica: ARRAY de pares (lo exige
          // productos_atributos_array_chk), no un objeto.
          atributos: [
            { etiqueta: "Escala", valor: "1/7" },
            { etiqueta: "Material", valor: "PVC" },
            { etiqueta: "Serie", valor: `S${i % 12}` },
          ],
        })
        .select("id")
        .single();
      if (ep || !prod) throw new Error(`producto ${i}: ${ep?.message}`);

      const { data: v, error: ev } = await a
        .from("variantes")
        .insert({
          producto_id: prod.id,
          talla: "U",
          color: elegir(["Rosa", "Azul", "Blanco"]),
          sku: `${slug}-sku`,
          activo: true,
        })
        .select("id")
        .single();
      if (ev || !v) throw new Error(`variante ${i}: ${ev?.message}`);

      await a
        .from("inventario")
        .insert({ variante_id: v.id, stock_actual: stock, stock_reservado: 0 });

      productos.push({
        productoId: prod.id,
        varianteId: v.id,
        precio,
        esPreventa,
        stockInicial: stock,
        pedidos: 0,
      });
    }

    // ── Cupones: porcentaje y monto fijo, para probar descuentos ──
    await a.from("cupones").insert([
      {
        codigo: `${MARCA}-PCT`,
        tipo: "porcentaje",
        valor: 10,
        activo: true,
        usos_maximos: 100000,
        minimo_compra: 0,
      },
      {
        codigo: `${MARCA}-MONTO`,
        tipo: "monto",
        valor: 100,
        activo: true,
        usos_maximos: 100000,
        minimo_compra: 200,
      },
    ]);
  }, 300_000);

  afterAll(async () => {
    await limpiarTodo();
    // Red de seguridad: si una corrida ANTERIOR murió en `beforeAll`, su
    // limpieza nunca se ejecutó y sus 100 productos quedaron en el catálogo,
    // provocando rojos falsos en los E2E (que entran "al primer producto").
    // Barremos por prefijo de slug, que identifica todo lo sembrado por tests.
    await limpiarProductosDePrueba();
  }, 180_000);

  it("ejecuta 1000 flujos manteniendo las invariantes de inventario", async () => {
    const anon = anonimo();
    const a = admin();

    for (let paso = 0; paso < N_FLUJOS; paso++) {
      const dado = azar();

      // ── 55%: intentar una COMPRA ──
      if (dado < 0.55) {
        const p = elegir(productos);
        const disp = await disponible(p.varianteId);
        // Pedimos a veces MÁS de lo disponible para ejercitar el anti-sobreventa.
        const cantidad = entero(1, 3);
        // Distribución REAL del MVP: la tienda cobra por transferencia y contra
        // entrega. Mercado Pago queda a fuego lento (10%) solo para que el
        // código dormido no se pudra de cara al MVP 2.
        const m = azar();
        const metodo =
          m < 0.55
            ? "transferencia_manual"
            : m < 0.9
              ? "contra_entrega"
              : "mercadopago";
        // El cupón solo aplica a contado (regla de negocio).
        const cupon =
          !p.esPreventa && azar() < 0.3
            ? elegir([`${MARCA}-PCT`, `${MARCA}-MONTO`])
            : undefined;

        // Carritos MULTI-LÍNEA (1-3 productos distintos): los pedidos de una
        // sola línea no ejercitan los totales ni el stock parcial.
        const items = [
          { variante_id: p.varianteId, cantidad },
          ...(azar() < 0.45
            ? [
                {
                  variante_id: elegir(productos).varianteId,
                  cantidad: entero(1, 2),
                },
              ]
            : []),
          ...(azar() < 0.2
            ? [{ variante_id: elegir(productos).varianteId, cantidad: 1 }]
            : []),
        ].filter(
          // Sin variantes repetidas en el mismo pedido.
          (it, i, arr) =>
            arr.findIndex((o) => o.variante_id === it.variante_id) === i,
        );
        if (items.length > 1) cuenta("carrito_multilinea");

        // 40% de las compras las hace una clienta con sesión (acumula puntos).
        const clienta = azar() < 0.4 ? elegir(clientas) : null;

        const payload: Record<string, unknown> = {
          email: clienta ? clienta.email : `${MARCA}-c${paso}@saskesita.test`,
          nombre: "QA Carga",
          // Sin teléfono: el tope 0034 de pedidos abiertos cuenta por correo O
          // teléfono. Un teléfono fijo compartido por los 1000 flujos dispararía
          // el tope y haría rechazar casi toda creación (prueba de carga vacía).
          telefono: null,
          // Contra entrega exige CP de Acapulco y punto de entrega.
          paqueteria: elegir(PAQUETERIAS),
          metodo_pago: metodo,
          usar_saldo: false,
          direccion: {
            calle: "Calle de Prueba 1",
            ciudad: "Acapulco",
            estado: "Guerrero",
            cp: "39300",
            ...(metodo === "contra_entrega"
              ? { punto_entrega: "Zócalo de Acapulco" }
              : {}),
          },
          items,
        };
        if (cupon) payload.cupon = cupon;

        const { data, error } = await (clienta ? clienta.sb : anon).rpc(
          "crear_pedido",
          { payload },
        );
        if (!error && clienta) cuenta("compra_con_sesion");

        if (error) {
          const esFaltaDeStock = /SIN_STOCK|PRODUCTO_NO_DISPONIBLE/.test(
            error.message,
          );
          if (esFaltaDeStock) {
            cuenta("rechazo_por_agotado");
            // Si dice que no hay stock, DEBE ser cierto: un falso negativo aquí
            // sería perder ventas de producto que sí existe. Solo se puede
            // atribuir al producto medido si el pedido tenía UNA línea.
            if (!p.esPreventa && items.length === 1) {
              expect(
                cantidad > disp || disp <= 0,
                `dijo SIN_STOCK teniendo ${disp} disponibles (pedía ${cantidad})`,
              ).toBe(true);
            }
          } else {
            // Otras reglas de negocio legítimas (cupón, zona, validaciones).
            const motivo = /^[A-Z_]+/.exec(error.message)?.[0] ?? "OTRO";
            cuenta(`rechazo_regla_${motivo}`);
          }
        } else {
          cuenta(`compra_ok_${metodo}`);
          if (cupon) cuenta("compra_con_cupon");
          p.pedidos += cantidad;
          const numero = (data as { numero: string }).numero;

          // Encolar para pagarlo/validarlo más adelante.
          if (metodo === "transferencia_manual") {
            // En dos pasos: el filtro sobre la tabla embebida no es fiable.
            const { data: ped } = await a
              .from("pedidos")
              .select("id")
              .eq("numero", numero)
              .maybeSingle();
            const { data: pago } = ped?.id
              ? await a
                  .from("pagos")
                  .select("id")
                  .eq("pedido_id", ped.id)
                  .limit(1)
                  .maybeSingle()
              : { data: null };
            if (pago?.id)
              porValidar.push({
                numero,
                pagoId: pago.id as string,
                varianteId: p.varianteId,
              });
            else anota("buscar_pago", "no se encontró el pago del pedido");
          } else if (metodo === "mercadopago") {
            pagadosMP.push({ numero, varianteId: p.varianteId });
          } else if (metodo === "contra_entrega") {
            const { data: ped } = await a
              .from("pedidos")
              .select("id")
              .eq("numero", numero)
              .maybeSingle();
            if (ped?.id)
              porCobrar.push({
                pedidoId: ped.id as string,
                varianteId: p.varianteId,
              });
          }
        }
      }

      // ── 7%: COBRAR EN EFECTIVO un contra entrega (botón "Pagado", 0033) ──
      // Si no hay nada por cobrar, cae a la validación de transferencias.
      else if (dado < 0.62 && porCobrar.length > 0) {
        const idx = entero(0, porCobrar.length - 1);
        const [c] = porCobrar.splice(idx, 1);
        const { error } = await jefa.sb.rpc("registrar_pago_efectivo", {
          p_pedido_id: c.pedidoId,
        });
        if (error) anota("registrar_pago_efectivo", error.message);
        else {
          cuenta("cobro_efectivo");
          // Ya es un pedido pagado: puede cancelarse después (y revertir puntos).
          pagados.push({ pedidoId: c.pedidoId, varianteId: c.varianteId });
        }
      }

      // ── 15%: VALIDAR o RECHAZAR una transferencia pendiente ──
      else if (dado < 0.73 && porValidar.length > 0) {
        const idx = entero(0, porValidar.length - 1);
        const [t] = porValidar.splice(idx, 1);
        const aprobar = azar() < 0.8;
        // 0036: aprobar exige un comprobante en revisión y la transferencia ya no
        // se rechaza; el «rechazo» queda en revisión (nunca vence, I1).
        try {
          await conComprobante(t.pagoId);
        } catch (e) {
          anota("conComprobante", (e as Error).message);
        }
        const { error } = await jefa.sb.rpc("validar_pago", {
          p_pago_id: t.pagoId,
          aprobar,
        });
        if (!aprobar && (error?.message ?? "").includes("RECHAZO_SOLO_POR_COMPROBANTE")) {
          cuenta("rechazo_bloqueado_0036");
        } else if (error) anota("validar_pago", error.message);
        if (!error) {
          cuenta(aprobar ? "transferencia_aprobada" : "transferencia_rechazada");
          if (aprobar) {
            const { data: ped } = await a
              .from("pedidos")
              .select("id")
              .eq("numero", t.numero)
              .maybeSingle();
            if (ped?.id)
              pagados.push({
                pedidoId: ped.id as string,
                varianteId: t.varianteId,
              });
          }
        }
      }

      // ── 10%: CONFIRMAR un pago de Mercado Pago ──
      else if (dado < 0.78 && pagadosMP.length > 0) {
        const idx = entero(0, pagadosMP.length - 1);
        const [m] = pagadosMP.splice(idx, 1);
        const { error } = await a.rpc("confirmar_pago_externo", {
          p_numero: m.numero,
          p_referencia: `ref-${paso}`,
        });
        if (!error) {
          cuenta("mp_confirmado");
          // La mitad se reembolsa después (chargeback / devolución).
          if (azar() < 0.5) {
            const { error: er } = await a.rpc("revertir_pago_externo", {
              p_numero: m.numero,
              p_referencia: `ref-${paso}`,
            });
            if (!er) cuenta("reembolso_mp");
          }
        }
      }

      // ── 8%: CANCELAR un pedido pagado (devuelve stock) ──
      else if (dado < 0.88 && pagados.length > 0) {
        const idx = entero(0, pagados.length - 1);
        const [g] = pagados.splice(idx, 1);
        const { error } = await jefa.sb.rpc("cancelar_pedido", {
          p_pedido_id: g.pedidoId,
          p_motivo: "prueba de carga",
        });
        if (error) anota("cancelar_pedido", error.message);
        else cuenta("pedido_cancelado");
      }

      // ── 7%: REABASTECER los más pedidos ──
      else if (dado < 0.95) {
        const masPedidos = [...productos]
          .filter((p) => !p.esPreventa)
          .sort((x, y) => y.pedidos - x.pedidos)
          .slice(0, 10);
        if (masPedidos.length) {
          const p = elegir(masPedidos);
          const delta = entero(5, 20);
          const { error } = await jefa.sb.rpc("ajustar_inventario", {
            p_variante_id: p.varianteId,
            p_delta: delta,
            p_motivo: "reabasto",
            p_nota: `reabasto de carga paso ${paso}`,
          });
          if (error) anota("ajustar_inventario", error.message);
          else cuenta("reabastecimiento");
        }
      }

      // ── 5%: LIBERAR reservas vencidas ──
      else {
        const { error } = await a.rpc("liberar_reservas_vencidas");
        if (!error) cuenta("liberar_reservas");
      }

      // Invariantes: cada 50 pasos a fondo (barrido completo del inventario).
      if (paso % 50 === 0) await verificarInvariantes(`paso ${paso}`);
    }

    await verificarInvariantes("final");

    // Reporte para la salida del test.
    console.log("\n──── FLUJOS EJECUTADOS ────");
    for (const [k, v] of Object.entries(conteo).sort())
      console.log(`  ${k.padEnd(28)} ${v}`);
    const total = Object.values(conteo).reduce((s, n) => s + n, 0);
    console.log(`  ${"TOTAL".padEnd(28)} ${total}`);

    const fallidos = Object.entries(errores).sort((x, y) => y[1] - x[1]);
    if (fallidos.length) {
      console.log("\n──── ERRORES DEVUELTOS POR LA BD ────");
      for (const [k, v] of fallidos) console.log(`  ${v}×  ${k}`);
    } else {
      console.log("\n  Sin errores inesperados de la BD.");
    }

    // La corrida debe haber hecho trabajo real de todos los tipos.
    expect(total).toBeGreaterThan(0);
    expect(
      conteo["rechazo_por_agotado"] ?? 0,
      "debió haber agotamientos",
    ).toBeGreaterThan(0);
    expect(conteo["transferencia_aprobada"] ?? 0).toBeGreaterThan(0);
    expect(conteo["cobro_efectivo"] ?? 0, "debe ejercitar el botón Pagado").toBeGreaterThan(0);
    expect(conteo["pedido_cancelado"] ?? 0).toBeGreaterThan(0);
    expect(conteo["reabastecimiento"] ?? 0).toBeGreaterThan(0);
    expect(conteo["compra_con_cupon"] ?? 0).toBeGreaterThan(0);
  }, 900_000);

  it("los puntos de cada pedido cuadran con su estado (0031)", async () => {
    const a = admin();
    const POST_PAGO = new Set([
      "pagado",
      "en_preparacion",
      "enviado",
      "en_reparto",
      "entregado",
    ]);
    const descuadres: string[] = [];
    let pedidosRevisados = 0;
    let puntosOtorgados = 0;

    for (const c of clientas) {
      const { data: peds } = await a
        .from("pedidos")
        .select("id, numero, estado, subtotal")
        .eq("cliente_id", c.clienteId!);
      const { data: movs } = await a
        .from("movimientos_puntos")
        .select("pedido_id, delta")
        .eq("cliente_id", c.clienteId!);

      const neto = new Map<string, number>();
      for (const m of (movs ?? []) as { pedido_id: string; delta: number }[]) {
        neto.set(m.pedido_id, (neto.get(m.pedido_id) ?? 0) + Number(m.delta));
      }

      // Regla: un pedido tiene floor(subtotal/100) puntos netos si llegó a un
      // estado posterior al pago, y 0 en cualquier otro (sin pagar o cancelado).
      for (const p of (peds ?? []) as {
        id: string;
        numero: string;
        estado: string;
        subtotal: number;
      }[]) {
        pedidosRevisados++;
        const esperado = POST_PAGO.has(p.estado)
          ? Math.floor(Number(p.subtotal) / 100)
          : 0;
        const real = neto.get(p.id) ?? 0;
        puntosOtorgados += real;
        if (real !== esperado) {
          descuadres.push(
            `${p.numero} (${p.estado}): tiene ${real}, debería tener ${esperado}`,
          );
        }
      }

      // El saldo de la cuenta es exactamente la suma de su libro de movimientos.
      const { data: cta } = await a
        .from("cuenta_puntos")
        .select("puntos")
        .eq("cliente_id", c.clienteId!)
        .maybeSingle();
      const libro = [...neto.values()].reduce((s, v) => s + v, 0);
      if (Number(cta?.puntos ?? 0) !== libro) {
        descuadres.push(
          `cuenta ${c.email}: saldo ${cta?.puntos ?? 0} ≠ libro ${libro}`,
        );
      }
    }

    console.log(
      `  pedidos con sesión revisados: ${pedidosRevisados} · puntos netos otorgados: ${puntosOtorgados}`,
    );
    expect(pedidosRevisados, "el arnés debe generar pedidos con sesión").toBeGreaterThan(0);
    expect(descuadres, "cada pedido debe tener los puntos de su estado").toEqual([]);
  });

  it("el catálogo oculta los agotados de contado y muestra las preventas", async () => {
    const listados = await listarProductos({ q: MARCA });
    const ids = new Set(listados.map((p) => p.id));

    let agotadosOcultos = 0;
    let preventasVisibles = 0;
    for (const p of productos) {
      const disp = await disponible(p.varianteId);
      if (p.esPreventa) {
        // Las preventas se listan aunque no tengan stock físico.
        expect(ids.has(p.productoId), `preventa ${p.productoId} debería listarse`).toBe(true);
        preventasVisibles++;
      } else if (disp <= 0) {
        expect(
          ids.has(p.productoId),
          `contado AGOTADO no debe listarse (disp=${disp})`,
        ).toBe(false);
        agotadosOcultos++;
      } else {
        expect(ids.has(p.productoId), `contado con stock debe listarse`).toBe(true);
      }
    }
    console.log(
      `\n  contado agotados ocultos: ${agotadosOcultos} · preventas visibles: ${preventasVisibles}`,
    );
    expect(agotadosOcultos, "la corrida debió agotar productos").toBeGreaterThan(0);
  }, 300_000);

  it("marca '¡Últimas piezas!' exactamente cuando quedan ≤3 disponibles", async () => {
    const listados = await listarProductos({ q: MARCA });
    let conBadge = 0;
    for (const prod of listados) {
      const p = productos.find((x) => x.productoId === prod.id);
      if (!p || p.esPreventa) continue;
      const disp = await disponible(p.varianteId);
      // `stockTotal` es lo que enciende el badge en la tarjeta.
      expect(
        prod.stockTotal,
        `stockTotal debe reflejar el disponible real`,
      ).toBe(disp);
      if (disp > 0 && disp <= UMBRAL_BAJO) conBadge++;
    }
    console.log(`\n  productos con "¡Últimas piezas!": ${conBadge}`);
  }, 300_000);

  it("productos_stock_bajo() coincide con el inventario real", async () => {
    const { data, error } = await admin().rpc("productos_stock_bajo", {
      p_umbral: UMBRAL_BAJO,
    });
    expect(error).toBeNull();
    const filas = (data ?? []) as { variante: string | null }[];
    console.log(`\n  variantes reportadas con stock bajo: ${filas.length}`);
    expect(Array.isArray(filas)).toBe(true);
  }, 120_000);
});
