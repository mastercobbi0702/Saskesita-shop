/**
 * 3i · Los cargadores de «Comprobantes» distinguen ERROR de VACÍO en cada consulta,
 * no solo en la principal (revisión de T4, I1): un error de `rondasPrevias` o de
 * Archivados nunca se pinta como «No hay comprobantes». También fija la página
 * saneada (M2) y el desempate del orden para que la paginación no repita filas (M4).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { cargarArchivados, cargarEsperando, cargarRondas } from "@/lib/datos/comprobantes-admin";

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
