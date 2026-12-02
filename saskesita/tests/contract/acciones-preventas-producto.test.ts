/**
 * Fase 5 · contrato de las acciones de la pantalla «Preventas» (acciones-preventa.ts):
 * qué RPC llaman, con qué argumentos, cómo traducen el error y cuándo revalidan el
 * catálogo y mandan los avisos. «Cerrar ahora» y «Pasar a existencia» escriben en
 * productos con la sesión y revisan el rol aquí. Sin BD.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const m = vi.hoisted(() => ({
  createClient: vi.fn(),
  exigirMismoOrigen: vi.fn(),
  revalidateTag: vi.fn(),
  after: vi.fn(),
  contarPreventasAbiertas: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: m.createClient }));
vi.mock("@/lib/seguridad/origen", () => ({ exigirMismoOrigen: m.exigirMismoOrigen }));
vi.mock("next/cache", () => ({ revalidateTag: m.revalidateTag }));
vi.mock("next/server", () => ({ after: m.after }));
vi.mock("@/lib/avisos/procesar", () => ({ procesarAvisos: vi.fn() }));
vi.mock("@/lib/observabilidad", () => ({ capturarError: vi.fn() }));
vi.mock("@/lib/datos/productos-admin", () => ({ contarPreventasAbiertas: m.contarPreventasAbiertas }));

import {
  cambiarFechaEstimadaAction,
  cancelarPreventaProductoAction,
  cerrarPreventaAhoraAction,
  pasarAExistenciaAction,
  registrarLlegadaProductoAction,
  saltarEnFilaAction,
  vistaPreviaLlegadaAction,
} from "@/lib/datos/acciones-preventa";
import { clienteFalso, type RespuestaRpc } from "../helpers/panel-falso";

const PRODUCTO = "33333333-3333-4333-8333-333333333333";
const VARIANTE = "44444444-4444-4444-8444-444444444444";
const RENGLON = "55555555-5555-4555-8555-555555555555";

/** clienteFalso más `from(t).update(v).eq(…).eq(…)`, que resuelve `{ error }`. */
function conUpdate(rpcs: Record<string, RespuestaRpc> = {}, error: { message: string } | null = null) {
  const sb = clienteFalso(rpcs);
  const cadena = {
    eq: vi.fn(() => cadena),
    then: (resolver: (v: { error: { message: string } | null }) => unknown) => resolver({ error }),
  };
  const update = vi.fn((_valores: Record<string, unknown>) => cadena);
  const from = vi.fn((_tabla: string) => ({ update }));
  return { ...sb, from, update, cadena };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("llegada por producto", () => {
  it("la vista previa no revalida ni avisa", async () => {
    const sb = clienteFalso({
      vista_previa_llegada_producto: { data: { ok: true, reparto: [], disponible: 2, vista_previa: true }, error: null },
    });
    m.createClient.mockResolvedValue(sb);
    const r = await vistaPreviaLlegadaAction({ varianteId: VARIANTE, piezas: 2 });
    expect(r).toMatchObject({ ok: true, datos: { disponible: 2, vista_previa: true } });
    expect(sb.rpc).toHaveBeenCalledWith("vista_previa_llegada_producto", { p_variante_id: VARIANTE, p_piezas_llegaron: 2 });
    expect(m.revalidateTag).not.toHaveBeenCalled();
    expect(m.after).not.toHaveBeenCalled();
  });

  it("registrar la llegada revalida el catálogo y manda los «¡Llegó!»", async () => {
    const sb = clienteFalso();
    m.createClient.mockResolvedValue(sb);
    await registrarLlegadaProductoAction({ varianteId: VARIANTE, piezas: 3, nota: "  Caja 1 de 2  " });
    expect(sb.rpc).toHaveBeenCalledWith("registrar_llegada_producto", {
      p_variante_id: VARIANTE,
      p_piezas_llegaron: 3,
      p_nota: "Caja 1 de 2",
    });
    expect(m.revalidateTag).toHaveBeenCalledWith("productos", "max");
    expect(m.after).toHaveBeenCalledTimes(1);
  });

  it("piezas fuera de rango: el código de la BD con su texto, sin avisos", async () => {
    m.createClient.mockResolvedValue(
      clienteFalso({ registrar_llegada_producto: { data: null, error: { message: "PIEZAS_INVALIDAS" } } }),
    );
    expect(await registrarLlegadaProductoAction({ varianteId: VARIANTE, piezas: 1000, nota: "" })).toEqual({
      ok: false,
      codigo: "PIEZAS_INVALIDAS",
      error: "Escribe cuántas piezas llegaron, de 0 a 999.",
    });
    expect(m.after).not.toHaveBeenCalled();
  });
});

describe("fila y producto", () => {
  it("saltar manda el motivo recortado y traduce NO_ESTA_EN_FILA", async () => {
    const sb = clienteFalso();
    m.createClient.mockResolvedValue(sb);
    await saltarEnFilaAction({ itemId: RENGLON, motivo: "  No contesta desde hace un mes " });
    expect(sb.rpc).toHaveBeenCalledWith("saltar_en_fila", { p_item_id: RENGLON, p_motivo: "No contesta desde hace un mes" });
    expect(m.after).toHaveBeenCalledTimes(1);

    m.createClient.mockResolvedValue(clienteFalso({ saltar_en_fila: { data: null, error: { message: "NO_ESTA_EN_FILA" } } }));
    expect(await saltarEnFilaAction({ itemId: RENGLON, motivo: "Otra vez" })).toMatchObject({
      ok: false,
      codigo: "NO_ESTA_EN_FILA",
    });
  });

  it("cambiar la fecha: revalida y avisa; una fecha mal escrita no llega a la BD", async () => {
    const sb = clienteFalso();
    m.createClient.mockResolvedValue(sb);
    await cambiarFechaEstimadaAction({ productoId: PRODUCTO, fecha: "2027-05-15", nota: "" });
    expect(sb.rpc).toHaveBeenCalledWith("cambiar_fecha_estimada", {
      p_producto_id: PRODUCTO,
      p_fecha: "2027-05-15",
      p_nota: undefined,
    });
    expect(m.revalidateTag).toHaveBeenCalledWith("productos", "max");
    expect(m.after).toHaveBeenCalledTimes(1);

    const otro = clienteFalso();
    m.createClient.mockResolvedValue(otro);
    expect(await cambiarFechaEstimadaAction({ productoId: PRODUCTO, fecha: "15/05/2027", nota: "" })).toMatchObject({
      ok: false,
      codigo: "FECHA_INVALIDA",
    });
    expect(otro.rpc).not.toHaveBeenCalledWith("cambiar_fecha_estimada", expect.anything());
  });

  it("cancelar por el proveedor revalida y avisa", async () => {
    const sb = clienteFalso({
      cancelar_preventa_producto: { data: { ok: true, cancelados: 2, revisar_primero: ["SK-00001"], errores: [] }, error: null },
    });
    m.createClient.mockResolvedValue(sb);
    const r = await cancelarPreventaProductoAction({ productoId: PRODUCTO, nota: " El fabricante canceló " });
    expect(r).toMatchObject({ ok: true, datos: { cancelados: 2, revisar_primero: ["SK-00001"] } });
    expect(sb.rpc).toHaveBeenCalledWith("cancelar_preventa_producto", { p_producto_id: PRODUCTO, p_nota: "El fabricante canceló" });
    expect(m.revalidateTag).toHaveBeenCalledWith("productos", "max");
    expect(m.after).toHaveBeenCalledTimes(1);
  });
});

describe("cerrar ahora y pasar a existencia (sesión de la administradora)", () => {
  it("cerrar ahora pone el cierre 2 s antes de este instante, solo si es preventa", async () => {
    const sb = conUpdate();
    m.createClient.mockResolvedValue(sb);
    expect(await cerrarPreventaAhoraAction(PRODUCTO)).toMatchObject({ ok: true });
    expect(sb.rpc).toHaveBeenCalledWith("es_personal", { p_roles: ["administradora"] });
    expect(sb.from).toHaveBeenCalledWith("productos");
    const valores = sb.update.mock.calls[0][0] as { preventa_cierre_en: string };
    expect(Object.keys(valores)).toEqual(["preventa_cierre_en"]);
    // 2 s atrás (supuesto 20): un reloj adelantado no deja el cierre en el futuro ni dispara «se abrió» de «Avísame».
    const atras = Date.now() - Date.parse(valores.preventa_cierre_en);
    expect(atras).toBeGreaterThanOrEqual(1_900);
    expect(atras).toBeLessThan(5_000);
    expect(sb.cadena.eq).toHaveBeenCalledWith("id", PRODUCTO);
    expect(sb.cadena.eq).toHaveBeenCalledWith("es_preventa", true);
    expect(m.revalidateTag).toHaveBeenCalledWith("productos", "max");
  });

  it("la auxiliar no cierra ni pasa a existencia: ROL_INSUFICIENTE sin tocar productos", async () => {
    const sb = conUpdate({ es_personal: { data: false, error: null } });
    m.createClient.mockResolvedValue(sb);
    expect(await cerrarPreventaAhoraAction(PRODUCTO)).toMatchObject({ ok: false, codigo: "ROL_INSUFICIENTE" });
    expect(await pasarAExistenciaAction(PRODUCTO)).toMatchObject({ ok: false, codigo: "ROL_INSUFICIENTE" });
    expect(sb.update).not.toHaveBeenCalled();
  });

  it("pasar a existencia: con preventas abiertas no toca el producto; sin ellas, lo deja de contado", async () => {
    const sb = conUpdate();
    m.createClient.mockResolvedValue(sb);

    m.contarPreventasAbiertas.mockResolvedValue(2);
    expect(await pasarAExistenciaAction(PRODUCTO)).toMatchObject({
      ok: false,
      codigo: "PREVENTAS_ABIERTAS",
      error: expect.stringContaining("2"),
    });
    m.contarPreventasAbiertas.mockResolvedValue(null);
    expect(await pasarAExistenciaAction(PRODUCTO)).toMatchObject({ ok: false });
    expect(sb.update).not.toHaveBeenCalled();

    m.contarPreventasAbiertas.mockResolvedValue(0);
    expect(await pasarAExistenciaAction(PRODUCTO)).toMatchObject({ ok: true });
    expect(m.contarPreventasAbiertas).toHaveBeenCalledWith(sb, PRODUCTO);
    expect(sb.update).toHaveBeenCalledWith({
      es_preventa: false,
      anticipo_pct: null,
      anticipo_minimo_monto: null,
      fecha_estimada_llegada: null,
      preventa_cierre_en: null,
      preventa_cupo: null,
      preventa_limite_por_persona: null,
    });
    expect(sb.cadena.eq).toHaveBeenCalledWith("id", PRODUCTO);
    expect(m.revalidateTag).toHaveBeenCalledWith("productos", "max");
  });
});
