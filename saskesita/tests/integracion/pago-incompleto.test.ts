/**
 * B3-bis T23 · El pago incompleto: los correos piden lo mismo que «Mi pedido».
 *
 * Tras un rechazo por «monto incompleto» (faltan $100), la BD congela el `render`
 * del aviso sin ese dato; el trabajador de avisos (`conFaltante`) lo agrega al
 * enviar, leyendo los comprobantes del pago con la regla única (`faltanteVigente`).
 *  - El recordatorio de 24 h que arma `programar_recordatorios` pide los $100 que
 *    faltan, con los datos bancarios por $100.
 *  - Si después el comprobante del resto se rechaza por otro motivo, el correo de
 *    ese rechazo dice el motivo y sigue pidiendo solo los $100.
 *
 * El recordatorio se arma dentro de una transacción que se deshace (enciende la
 * tienda solo ahí). Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { conFaltante } from "@/lib/avisos/faltante";
import { PLANTILLAS } from "@/lib/avisos/plantillas";
import { pesos, type Render } from "@/lib/avisos/plantillas/componer";
import { fijarActivo } from "../helpers/avisos-sql";
import { admin, crearAdmin, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { conComprobante, consultaPg, enTransaccion } from "../helpers/pedido-confiable";
import { pagoDe, pedir, rondaDe } from "../helpers/pedido-y-pago";
import { asegurarConfig, crearVariante, limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();
const SITIO = "https://saskesitashop.com.mx";

describe.skipIf(!HAY_DB)("B3-bis T23 · los correos del pago incompleto piden solo lo que falta", () => {
  let aux: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    aux = await crearAdmin("auxiliar");
  }, 120_000);
  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  /** Sube un comprobante (una ronda) y la rechaza como la auxiliar. */
  async function rechazar(pagoId: string, tipo: "otro" | "monto_incompleto", motivo: string) {
    await conComprobante(pagoId);
    const r = await aux.sb.rpc("rechazar_revision", {
      p_pago_id: pagoId,
      p_comprobante_ids: await rondaDe(pagoId),
      p_motivo: motivo,
      p_tipo: tipo,
      p_faltante: tipo === "monto_incompleto" ? 100 : null,
    });
    expect(r.error, r.error?.message).toBeNull();
  }

  /** Lo que diría el correo: el render de la BD, más el faltante que agrega el trabajador. */
  async function correo(render: Render) {
    const r = await conFaltante(admin(), render);
    const c = PLANTILLAS[r.tipo as keyof typeof PLANTILLAS](r, SITIO);
    return { r, asunto: c.asunto, texto: c.parrafos.join(" ") };
  }

  it("el recordatorio armado tras «faltan $100» pide $100, no el total", async () => {
    const v = await crearVariante({ precio: 400, stock: 3 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    const monto = Number((await pagoDe(p.pagoId)).monto);
    await rechazar(p.pagoId, "monto_incompleto", `Llegaron ${pesos(monto - 100)} de ${pesos(monto)}`);

    // A 23 h del plazo, con la tienda encendida: el proceso de cada hora encola el recordatorio.
    const render = await enTransaccion(async (c) => {
      await fijarActivo(c, true);
      await c.query(
        "update public.pagos set vence_en = now() + interval '23 hours', recordatorio_en = null where id = $1",
        [p.pagoId],
      );
      await c.query("select public.programar_recordatorios()");
      const { rows } = await c.query<{ render: Render }>(
        `select public._render_aviso(a) as render from public.avisos a
          where a.pedido_id = $1 and a.tipo = 'recordatorio_pago'`,
        [p.id],
      );
      expect(rows).toHaveLength(1);
      return rows[0].render;
    });

    const { r, texto } = await correo(render);
    expect(r.faltante_vigente).toBe(100);
    expect(texto).toContain(`Recuerda transferir los ${pesos(100)} que faltan.`);
    expect(texto).toContain("Sube el comprobante del resto en «Mi pedido»");
    if (r.datos_bancarios) expect(texto).toContain(`Paga ${pesos(100)} a:`);
    expect(texto).not.toContain(pesos(monto));
  });

  it("si después el comprobante del resto se rechaza por otro motivo, el correo sigue pidiendo $100", async () => {
    const v = await crearVariante({ precio: 400, stock: 3 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    const monto = Number((await pagoDe(p.pagoId)).monto);
    await rechazar(p.pagoId, "monto_incompleto", `Llegaron ${pesos(monto - 100)} de ${pesos(monto)}`);
    await rechazar(p.pagoId, "otro", "La imagen no se lee.");

    const filas = await consultaPg<{ render: Render; datos: Record<string, unknown> }>(
      `select public._render_aviso(a) as render, a.datos from public.avisos a
        where a.pedido_id = $1 and a.tipo = 'comprobante_rechazado' order by a.id`,
      [p.id],
    );
    expect(filas).toHaveLength(2);
    // El aviso de la ronda 2 no trae faltante (se rechazó por otro motivo): lo pone el trabajador.
    expect(filas[1].datos).not.toHaveProperty("faltante");

    const { asunto, texto } = await correo(filas[1].render);
    expect(asunto).toMatch(/^Necesitamos otro comprobante · /);
    expect(texto).toContain(
      `No pudimos aceptar tu comprobante: La imagen no se lee. Recibimos ${pesos(monto - 100)}; faltan ${pesos(100)}. Sube el comprobante del resto antes del`,
    );
    expect(texto).toContain("Te quedan 2 intentos.");
    expect(texto).not.toContain(`Paga ${pesos(monto)}`);
  });
});
