/**
 * 3i · Los cargadores de «Comprobantes» distinguen ERROR de VACÍO en cada consulta,
 * no solo en la principal (revisión de T4, I1): un error de `rondasPrevias` o de
 * Archivados nunca se pinta como «No hay comprobantes». También fija la página
 * saneada (M2) y el desempate del orden para que la paginación no repita filas (M4).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import {
  cargarArchivados,
  cargarEsperando,
  cargarRondas,
  pedidosConPreventaCaida,
  preventaCaida,
  reembolsosPorAnular,
} from "@/lib/datos/comprobantes-admin";

type Respuesta = { data: unknown; error: { message: string } | null; count?: number | null };

const FALLA: Respuesta = { data: null, error: { message: "boom" } };
const VACIO: Respuesta = { data: [], error: null, count: 0 };
const UNA_FILA: Respuesta = { data: [{ pago_id: "p1" }], error: null, count: 1 };

/** Cliente encadenable: cada `.from()` toma la siguiente respuesta y anota sus llamadas. */
function clienteEnCola(respuestas: Respuesta[]) {
  const llamadas: { tabla: string; metodo: string; args: unknown[] }[] = [];
  let i = 0;
  const sb = {
    from(tabla: string) {
      const r = respuestas[i++] ?? FALLA;
      const q: Record<string, unknown> = {
        then: (ok: (v: Respuesta) => unknown, ko: (e: unknown) => unknown) => Promise.resolve(r).then(ok, ko),
      };
      for (const metodo of ["select", "order", "range", "eq", "in", "neq"]) {
        q[metodo] = (...args: unknown[]) => {
          llamadas.push({ tabla, metodo, args });
          return q;
        };
      }
      return q;
    },
  };
  return { sb: sb as unknown as SupabaseClient, llamadas, usadas: () => i };
}

describe("cargadores de Comprobantes: error contra vacío", () => {
  it("cargarRondas: falla la consulta principal ⇒ ok:false", async () => {
    expect(await cargarRondas(clienteEnCola([FALLA]).sb, "por-revisar")).toEqual({ ok: false });
  });

  it("cargarRondas: falla rondasPrevias ⇒ ok:false, no la fila sin historial", async () => {
    const c = clienteEnCola([UNA_FILA, FALLA]);
    expect(await cargarRondas(c.sb, "tardios")).toEqual({ ok: false });
    expect(c.usadas()).toBe(2);
  });

  it("cargarEsperando: falla la consulta principal o rondasPrevias ⇒ ok:false", async () => {
    expect(await cargarEsperando(clienteEnCola([FALLA]).sb)).toEqual({ ok: false });
    expect(await cargarEsperando(clienteEnCola([UNA_FILA, FALLA]).sb)).toEqual({ ok: false });
  });

  it("cargarArchivados: falla la consulta ⇒ ok:false", async () => {
    expect(await cargarArchivados(clienteEnCola([FALLA]).sb)).toEqual({ ok: false });
  });

  it("vacío real ⇒ ok:true sin filas y sin consultar rondasPrevias", async () => {
    const c = clienteEnCola([VACIO]);
    expect(await cargarRondas(c.sb, "por-revisar")).toEqual({ ok: true, filas: [], total: 0 });
    expect(c.usadas()).toBe(1);
    expect(await cargarEsperando(clienteEnCola([VACIO]).sb)).toEqual({ ok: true, filas: [], total: 0 });
    expect(await cargarArchivados(clienteEnCola([VACIO]).sb)).toEqual({ ok: true, filas: [], total: 0 });
  });
});

describe("paginación y orden", () => {
  it("una página basura (NaN, Infinity, negativa, decimal) se trata como entera y válida", async () => {
    for (const [pagina, desde] of [
      [Number.NaN, 0],
      [Number.POSITIVE_INFINITY, 0],
      [-3, 0],
      [1.7, 20],
    ] as const) {
      const c = clienteEnCola([VACIO]);
      await cargarArchivados(c.sb, pagina);
      expect(c.llamadas.find((l) => l.metodo === "range")?.args, String(pagina)).toEqual([desde, desde + 19]);
    }
  });

  it("cada cargador desempata el orden por una clave única", async () => {
    const ordenes = (c: ReturnType<typeof clienteEnCola>) =>
      c.llamadas.filter((l) => l.metodo === "order").map((l) => l.args[0]);
    const rondas = clienteEnCola([VACIO]);
    await cargarRondas(rondas.sb, "por-revisar");
    expect(ordenes(rondas)).toEqual(["ronda_desde", "pago_id"]);
    const esperando = clienteEnCola([VACIO]);
    await cargarEsperando(esperando.sb);
    expect(ordenes(esperando)).toEqual(["vence_en", "pago_id"]);
    const archivados = clienteEnCola([VACIO]);
    await cargarArchivados(archivados.sb);
    expect(ordenes(archivados)).toEqual(["revisado_en", "id"]);
  });
});

// B4-bis T15 (0048 §10.3): aprobar un pago anula el reembolso «por transferir» de lo que ya llegó
// de él. La auxiliar no ve `compensaciones` (RLS de la administradora): la página lo lee con el
// cliente de servicio después de requiereRol, y la tarjeta lo advierte antes de aprobar.
describe("reembolsosPorAnular", () => {
  it("suma por pago lo «por transferir» de lo recibido (pago_incompleto)", async () => {
    const c = clienteEnCola([
      {
        data: [
          { pago_id: "p1", monto_transferir: 300, monto_de_pago: 300 },
          { pago_id: "p1", monto_transferir: null, monto_de_pago: "50.5" },
          { pago_id: "p2", monto_transferir: "120", monto_de_pago: 120 },
        ],
        error: null,
      },
    ]);
    const m = await reembolsosPorAnular(c.sb, ["p1", "p2", "p3"]);
    expect([...m]).toEqual([
      ["p1", 350.5],
      ["p2", 120],
    ]);
    expect(c.llamadas.filter((l) => l.metodo !== "select").map((l) => [l.metodo, ...l.args])).toEqual([
      ["in", "pago_id", ["p1", "p2", "p3"]],
      ["eq", "causa", "pago_incompleto"],
      ["eq", "estado", "por_transferir"],
    ]);
  });

  it("sin pagos, sin cliente de servicio o con error: vacío, sin consultar de más", async () => {
    const c = clienteEnCola([]);
    expect((await reembolsosPorAnular(c.sb, [])).size).toBe(0);
    expect(c.usadas()).toBe(0);
    expect((await reembolsosPorAnular(null, ["p1"])).size).toBe(0);
    expect((await reembolsosPorAnular(clienteEnCola([FALLA]).sb, ["p1"])).size).toBe(0);
  });
});

// B7-ter T1 (revisión; D-d): «la preventa cayó» se define por el saldo, como _preventa_caida (0047 §9):
// algún renglón de preventa cancelado por no liquidarse y ninguna preventa viva con saldo pendiente. Una
// preventa pagada al 100 % sigue viva tras el vencimiento (sin saldo) y no impide registrar el saldo que
// sí cayó; antes se pedía «ninguna preventa viva» y la tarjeta se quedaba con «✓ Aprobar».
describe("preventaCaida", () => {
  const existencia = { es_preventa: false, cancelado_en: null, cancelacion_causa: null, saldo_monto: 0 };
  const caida = { es_preventa: true, cancelado_en: "2026-12-14T06:00:00Z", cancelacion_causa: "no_liquidado", saldo_monto: 0 };
  const pagada = { es_preventa: true, cancelado_en: null, cancelacion_causa: null, saldo_monto: 0 };
  const conSaldo = { es_preventa: true, cancelado_en: null, cancelacion_causa: null, saldo_monto: "500.00" };

  it("con otra preventa pagada al 100 % en el mismo mixto, sí cayó", () => {
    expect(preventaCaida({ estado: "enviado", pedido_items: [existencia, pagada, caida] })).toBe(true);
    expect(preventaCaida({ estado: "pagado", pedido_items: [existencia, caida] })).toBe(true);
  });

  it("con una preventa viva con saldo pendiente, sin renglón no liquidado o con el pedido cancelado: no", () => {
    expect(preventaCaida({ estado: "pagado", pedido_items: [existencia, caida, conSaldo] })).toBe(false);
    expect(preventaCaida({ estado: "pagado", pedido_items: [existencia, pagada] })).toBe(false);
    expect(preventaCaida({ estado: "cancelado", pedido_items: [caida] })).toBe(false);
    expect(preventaCaida({ estado: "pagado", pedido_items: null })).toBe(false);
  });

  it("pedidosConPreventaCaida lee el saldo de cada renglón", async () => {
    const { sb, llamadas } = clienteEnCola([
      { data: [{ id: "a", estado: "enviado", pedido_items: [existencia, pagada, caida], compensaciones: [] }], error: null },
    ]);
    expect([...(await pedidosConPreventaCaida(sb, ["a"])).keys()]).toEqual(["a"]);
    expect(llamadas.find((l) => l.metodo === "select")?.args[0]).toContain("saldo_monto");
  });

  // B7-quater T1 ([3]): con la regla «saldo a favor» el sistema ya abonó lo adelantado (compensación
  // no_liquidado viva que emitió el sistema, el respaldo de _regla_vencida_aplicada): la tarjeta lo dice.
  it("pedidosConPreventaCaida dice si lo adelantado ya está en su saldo a favor (lo abonó el sistema)", async () => {
    const sistema = { causa: "no_liquidado", elegido_por: "sistema", estado: "credito_emitido" };
    const { sb, llamadas } = clienteEnCola([
      {
        data: [
          { id: "a", estado: "enviado", pedido_items: [existencia, caida], compensaciones: [sistema] },
          { id: "b", estado: "enviado", pedido_items: [existencia, caida], compensaciones: [{ ...sistema, estado: "cancelada" }] },
          { id: "c", estado: "enviado", pedido_items: [existencia, caida], compensaciones: [{ ...sistema, elegido_por: "clienta" }] },
          { id: "d", estado: "enviado", pedido_items: [existencia, caida], compensaciones: null },
        ],
        error: null,
      },
    ]);
    expect(Object.fromEntries(await pedidosConPreventaCaida(sb, ["a", "b", "c", "d"]))).toEqual({
      a: true,
      b: false,
      c: false,
      d: false,
    });
    expect(llamadas.find((l) => l.metodo === "select")?.args[0]).toContain("compensaciones(causa, elegido_por, estado)");
  });
});
