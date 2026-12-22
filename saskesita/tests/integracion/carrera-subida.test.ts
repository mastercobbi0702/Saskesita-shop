/**
 * Fase 3c · Carrera de 20 repeticiones (spec §12 «Plazo»; §6 «Subida contra cron»).
 *
 * Cada repetición dispara al mismo tiempo una subida y una cancelación sobre un
 * pedido ya vencido:
 *   1. registrar_comprobante contra liberar_reservas_vencidas;
 *   2. registrar_comprobante contra cancelar_pedido_panel;
 *   3. INSERT por la vía vieja (sesión + RLS) contra liberar_reservas_vencidas.
 * Invariante (I6): si gana la subida, el pedido queda en por_validar y avisa
 * comprobante_recibido; si gana la cancelación, el comprobante entra después,
 * como tardío (plazo) o se rechaza con PEDIDO_CERRADO (panel). La carrera
 * contra vencer_anticipos_preventa va en 3d, dueña de esa función.
 * Se SALTA sin Supabase local.
 */
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { DB_URL } from "../helpers/limpieza";
import {
  borrarSubidasDePrueba,
  pedidoConToken,
  subirComprobanteDePrueba,
  tiposDeAviso,
  type PedidoConToken,
} from "../helpers/pedido-confiable";
import { asegurarConfig, limpiarTodo } from "../helpers/siembra";
import { CAUSA_PRUEBA } from "../helpers/compensaciones";

const HAY_DB = credencialesPresentes();
const DB = admin();
const REPETICIONES = 20;

async function vencer(pagoId: string) {
  const { error } = await DB.from("pagos")
    .update({ vence_en: new Date(Date.now() - 60_000).toISOString() })
    .eq("id", pagoId);
  expect(error, error?.message).toBeNull();
}

async function estadoDe(pedidoId: string) {
  const { data } = await DB.from("pedidos").select("estado").eq("id", pedidoId).single();
  return data!.estado as string;
}

async function enRevision(pagoId: string) {
  const { count } = await DB.from("comprobantes")
    .select("id", { count: "exact", head: true })
    .eq("pago_id", pagoId)
    .eq("estado_revision", "en_revision");
  return count ?? 0;
}

/** Contra liberar: la subida siempre entra; el orden se ve en el aviso que encoló. */
async function desenlaceContraCron(p: PedidoConToken): Promise<"subida" | "cron"> {
  const estado = await estadoDe(p.id);
  const tipos = await tiposDeAviso(p.id);
  expect(await enRevision(p.pagoId)).toBe(1);
  if (estado === "cancelado") {
    expect(tipos).toContain("comprobante_tardio_recibido");
    expect(tipos, "I6: no se canceló con un comprobante a tiempo").not.toContain("comprobante_recibido");
    return "cron";
  }
  expect(estado).toBe("por_validar");
  expect(tipos).toContain("comprobante_recibido");
  return "subida";
}

describe.skipIf(!HAY_DB)("Carrera: subida contra cancelación (20 repeticiones)", () => {
  let jefa: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
  }, 120_000);

  afterAll(async () => {
    await borrarSubidasDePrueba();
    await limpiarTodo();
  }, 300_000);

  it("registrar_comprobante contra liberar_reservas_vencidas", async () => {
    const marcador = { subida: 0, cron: 0 };
    for (let i = 0; i < REPETICIONES; i++) {
      const p = await pedidoConToken();
      const s = await subirComprobanteDePrueba({ pedidoId: p.id, pagoId: p.pagoId });
      await vencer(p.pagoId);
      const c = new Client({ connectionString: DB_URL });
      await c.connect();
      try {
        const [reg] = await Promise.all([
          DB.rpc("registrar_comprobante", {
            p_numero: p.numero,
            p_token: p.token,
            p_auth_uid: null,
            p_ruta: s.ruta,
            p_sha256: s.sha256,
            p_modo: "agregar",
            p_reemplaza_id: null,
          }),
          c.query("select public.liberar_reservas_vencidas()"),
        ]);
        expect(reg.error, reg.error?.message).toBeNull();
        expect(reg.data, JSON.stringify(reg.data)).toMatchObject({ ok: true });
      } finally {
        await c.end();
      }
      marcador[await desenlaceContraCron(p)]++;
    }
    console.warn(`[carrera rpc vs liberar] ${JSON.stringify(marcador)}`);
  }, 600_000);

  it("registrar_comprobante contra cancelar_pedido_panel: gana exactamente una", async () => {
    const marcador = { subida: 0, panel: 0 };
    for (let i = 0; i < REPETICIONES; i++) {
      const p = await pedidoConToken();
      const s = await subirComprobanteDePrueba({ pedidoId: p.id, pagoId: p.pagoId });
      const [reg, can] = await Promise.all([
        DB.rpc("registrar_comprobante", {
          p_numero: p.numero,
          p_token: p.token,
          p_auth_uid: null,
          p_ruta: s.ruta,
          p_sha256: s.sha256,
          p_modo: "agregar",
          p_reemplaza_id: null,
        }),
        jefa.sb.rpc("cancelar_pedido_panel", {
          p_pedido_id: p.id,
          p_motivo: CAUSA_PRUEBA,
        }),
      ]);
      expect(reg.error, reg.error?.message).toBeNull();
      const subio = (reg.data as { ok: boolean }).ok;
      const textoCancel = can.error?.message ?? JSON.stringify(can.data);
      const cancelo = !can.error && (can.data as { ok?: boolean } | null)?.ok !== false;
      expect(subio !== cancelo, `registrar=${JSON.stringify(reg.data)} cancelar=${textoCancel}`).toBe(true);

      if (subio) {
        expect(textoCancel).toContain("COMPROBANTE_POR_REVISAR");
        expect(await estadoDe(p.id)).toBe("por_validar");
        marcador.subida++;
      } else {
        expect(reg.data).toEqual({ ok: false, error: "PEDIDO_CERRADO" });
        expect(await estadoDe(p.id)).toBe("cancelado");
        expect(await enRevision(p.pagoId)).toBe(0);
        marcador.panel++;
      }
    }
    console.warn(`[carrera rpc vs panel] ${JSON.stringify(marcador)}`);
  }, 600_000);

  it("INSERT por la vía vieja contra liberar_reservas_vencidas", async () => {
    const marcador = { subida: 0, cron: 0 };
    for (let i = 0; i < REPETICIONES; i++) {
      const u = await crearUsuario();
      const p = await pedidoConToken({ sb: u.sb });
      const s = await subirComprobanteDePrueba({
        pedidoId: p.id,
        pagoId: p.pagoId,
        cliente: u.sb,
        ruta: `${u.userId}/${MARCA}-carrera-${i}.png`,
      });
      await vencer(p.pagoId);
      const c = new Client({ connectionString: DB_URL });
      await c.connect();
      try {
        const [ins] = await Promise.all([
          u.sb.from("comprobantes").insert({ pago_id: p.pagoId, archivo_url: s.ruta }),
          c.query("select public.liberar_reservas_vencidas()"),
        ]);
        expect(ins.error, ins.error?.message).toBeNull();
      } finally {
        await c.end();
      }
      marcador[await desenlaceContraCron(p)]++;
    }
    console.warn(`[carrera vía vieja vs liberar] ${JSON.stringify(marcador)}`);
  }, 900_000);
});
