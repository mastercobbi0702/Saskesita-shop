/**
 * Fase 1 · Arreglo urgente del vencimiento (migración 0035).
 *
 * `liberar_reservas_vencidas` (0034) cancelaba toda transferencia con más de
 * 24 h sin pago aprobado AUNQUE la clienta ya hubiera subido su comprobante
 * (caso #1002, reproducido en local). La regla nueva:
 *   - transferencia: vence a las 48 h, pero NUNCA si su pago pendiente tiene
 *     un comprobante en revisión;
 *   - contra entrega: sigue venciendo a las 72 h;
 *   - al vencer se guardan motivo_cancelacion y cancelado_en;
 *   - un pedido que otra operación tiene bloqueado se salta (SKIP LOCKED).
 *
 * Se SALTA sin Supabase local.
 */
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, anonimo, crearAdmin } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { DB_URL } from "../helpers/limpieza";
import {
  asegurarConfig,
  crearVariante,
  inventarioDe,
  limpiarTodo,
  payloadPedido,
} from "../helpers/siembra";
import { rechazoDeLegado } from "../helpers/pedido-confiable";
import { envejecerPedido, rondaDe } from "../helpers/pedido-y-pago";

const HAY_DB = credencialesPresentes();
const DB = admin();

const MOTIVO_TRANSFERENCIA = "Venció el plazo de 48 h para subir el comprobante";
const MOTIVO_CONTRA_ENTREGA = "Venció el apartado de 72 h de contra entrega";

describe.skipIf(!HAY_DB)(
  "Vencimiento: 48 h y nunca con comprobante en revisión (0035)",
  () => {
    beforeAll(async () => {
      await asegurarConfig();
    }, 120_000);

    afterAll(async () => {
      await limpiarTodo();
    }, 120_000);

    /** Crea un pedido de 2 piezas (stock 5) y devuelve su id, su pago y su variante. */
    async function pedir(
      metodo: "transferencia_manual" | "contra_entrega" = "transferencia_manual",
    ) {
      const v = await crearVariante({ precio: 300, stock: 5 });
      const r = await anonimo().rpc("crear_pedido", {
        payload: payloadPedido([{ variante_id: v.varianteId, cantidad: 2 }], {
          metodo,
          cp: "39300",
        }),
      });
      expect(r.error, r.error?.message).toBeNull();
      const numero = (r.data as { numero: string }).numero;
      const { data: p, error: ep } = await DB.from("pedidos")
        .select("id")
        .eq("numero", numero)
        .single();
      expect(ep, ep?.message).toBeNull();
      const { data: pago, error: epg } = await DB.from("pagos")
        .select("id")
        .eq("pedido_id", p!.id)
        .single();
      expect(epg, epg?.message).toBeNull();
      return {
        id: p!.id as string,
        pagoId: pago!.id as string,
        varianteId: v.varianteId,
      };
    }

    async function envejecerHoras(pedidoId: string, horas: number) {
      // 0036: el plazo vive en el pago; se envejecen el pedido y su pago.
      await envejecerPedido(pedidoId, horas);
    }

    async function subirComprobante(pagoId: string) {
      const { error } = await DB.from("comprobantes").insert({
        pago_id: pagoId,
        // 0036: uq_comprobantes_archivo exige una ruta por comprobante.
        archivo_url: `${MARCA}/comprobante-${pagoId}.png`,
      });
      expect(error, error?.message).toBeNull();
    }

    async function estadoDe(pedidoId: string) {
      const { data, error } = await DB.from("pedidos")
        .select("estado, motivo_cancelacion, cancelado_en")
        .eq("id", pedidoId)
        .single();
      expect(error, error?.message).toBeNull();
      return data as {
        estado: string;
        motivo_cancelacion: string | null;
        cancelado_en: string | null;
      };
    }

    async function vencer() {
      const r = await DB.rpc("liberar_reservas_vencidas");
      expect(r.error, r.error?.message).toBeNull();
      return r.data as number;
    }

    /**
     * Corre la RPC y espera (hasta ~3 s) a que el pedido quede cancelado: otras
     * suites llaman a la RPC en paralelo y, si su transacción tiene bloqueado
     * nuestro pedido sin confirmar, la nuestra lo salta (SKIP LOCKED).
     */
    async function vencerHastaCancelar(pedidoId: string) {
      await vencer();
      for (let i = 0; i < 15; i++) {
        if ((await estadoDe(pedidoId)).estado === "cancelado") break;
        await new Promise((ok) => setTimeout(ok, 200));
        await vencer();
      }
      return estadoDe(pedidoId);
    }

    it("no cancela una transferencia con comprobante en revisión aunque tenga 3 días (caso #1002)", async () => {
      const p = await pedir();
      await subirComprobante(p.pagoId);
      await envejecerHoras(p.id, 72);

      await vencer();

      const ped = await estadoDe(p.id);
      expect(ped.estado).not.toBe("cancelado");
      expect(ped.cancelado_en).toBeNull();
      expect(await inventarioDe(p.varianteId), "conserva su reserva").toEqual({
        stock_actual: 5,
        stock_reservado: 2,
      });
    }, 120_000);

    it("una transferencia sin comprobante sigue abierta a las 47 h", async () => {
      const p = await pedir();
      await envejecerHoras(p.id, 47);

      await vencer();

      expect((await estadoDe(p.id)).estado).not.toBe("cancelado");
    }, 120_000);

    it("una transferencia sin comprobante vence a las 49 h: libera su reserva y guarda motivo y fecha", async () => {
      const p = await pedir();
      await envejecerHoras(p.id, 49);

      const ped = await vencerHastaCancelar(p.id);

      expect(ped.estado).toBe("cancelado");
      expect(ped.motivo_cancelacion).toBe(MOTIVO_TRANSFERENCIA);
      expect(ped.cancelado_en).not.toBeNull();
      expect(await inventarioDe(p.varianteId)).toEqual({
        stock_actual: 5,
        stock_reservado: 0,
      });
    }, 120_000);

    it("contra entrega: sigue apartado a las 71 h y a las 73 h se cancela con su motivo", async () => {
      const abierto = await pedir("contra_entrega");
      const vencido = await pedir("contra_entrega");
      await envejecerHoras(abierto.id, 71);
      await envejecerHoras(vencido.id, 73);

      const ped = await vencerHastaCancelar(vencido.id);

      expect((await estadoDe(abierto.id)).estado).toBe("pendiente_pago");
      expect(ped.estado).toBe("cancelado");
      expect(ped.motivo_cancelacion).toBe(MOTIVO_CONTRA_ENTREGA);
      expect(ped.cancelado_en).not.toBeNull();
    }, 120_000);

    it("contra entrega no acepta comprobante y sigue venciendo a las 73 h", async () => {
      // 0036: un comprobante solo entra en un pago de transferencia pendiente.
      // Antes la clienta podía subir uno a su contra entrega; ya no.
      const p = await pedir("contra_entrega");
      const { error } = await DB.from("comprobantes").insert({
        pago_id: p.pagoId,
        archivo_url: `${MARCA}/comprobante-${p.pagoId}.png`,
      });
      expect(error?.message ?? "").toContain("PAGO_NO_ACEPTA_COMPROBANTE");
      await envejecerHoras(p.id, 73);

      const ped = await vencerHastaCancelar(p.id);

      expect(ped.estado).toBe("cancelado");
      expect(ped.motivo_cancelacion).toBe(MOTIVO_CONTRA_ENTREGA);
      expect(ped.cancelado_en).not.toBeNull();
    }, 120_000);

    it("un comprobante de un pago RECHAZADO no protege al pedido", async () => {
      const p = await pedir();
      await subirComprobante(p.pagoId);
      // Rechazo del sistema anterior (desde 0036 ya no se puede rechazar).
      await rechazoDeLegado(p.pagoId);
      await envejecerHoras(p.id, 49);

      const ped = await vencerHastaCancelar(p.id);

      expect(ped.estado).toBe("cancelado");
      expect(ped.motivo_cancelacion).toBe(MOTIVO_TRANSFERENCIA);
    }, 120_000);

    it("tras rechazar la ronda, el pedido vence en su plazo nuevo (48 h más)", async () => {
      // 3a quitó `jefa` de este archivo: esta prueba usa su propia administradora.
      const jefa = await crearAdmin();
      const p = await pedir();
      await subirComprobante(p.pagoId);
      const rech = await jefa.sb.rpc("rechazar_revision", {
        p_pago_id: p.pagoId,
        p_comprobante_ids: await rondaDe(p.pagoId),
        p_motivo: "El comprobante no es de este pedido",
      });
      expect(rech.error, rech.error?.message).toBeNull();
      await envejecerHoras(p.id, 49);

      const ped = await vencerHastaCancelar(p.id);

      expect(ped.estado).toBe("cancelado");
      expect(ped.motivo_cancelacion).toBe(MOTIVO_TRANSFERENCIA);
    }, 120_000);

    it("salta un pedido vencido que otra operación tiene bloqueado, sin quedarse esperando", async () => {
      const p = await pedir();

      const c = new Client({ connectionString: DB_URL });
      await c.connect();
      try {
        await c.query("begin");
        // KEY SHARE choca con el `for update` de la RPC pero deja pasar el update
        // de creado_en. Se toma ANTES de envejecer: otras suites llaman a la RPC en
        // paralelo y cancelarían el pedido si quedara vencido y libre un instante.
        await c.query(
          "select id from public.pedidos where id = $1 for key share",
          [p.id],
        );
        await envejecerHoras(p.id, 49);

        const resultado = await Promise.race([
          vencer().then(() => "terminó"),
          new Promise<string>((ok) => setTimeout(() => ok("esperando"), 5_000)),
        ]);

        expect(resultado, "no debe quedarse esperando el bloqueo").toBe("terminó");
        expect(
          (await estadoDe(p.id)).estado,
          "lo deja para la siguiente corrida",
        ).not.toBe("cancelado");
      } finally {
        await c.query("rollback");
        await c.end();
      }
    }, 120_000);
  },
);
