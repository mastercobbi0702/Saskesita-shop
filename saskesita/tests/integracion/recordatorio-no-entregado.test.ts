/**
 * B7-ter T1 (2; D-c) · T&C 4.2: «Tienes 48 horas desde que haces tu pedido para pagar y subir tu
 * comprobante […]. Te enviamos un recordatorio por correo 24 horas antes de que venza tu plazo.»
 *
 * Si el recordatorio del pago de un pedido por transferencia se encoló y no salió (la pausa de los
 * avisos lo detuvo, caducó o falló), liberar_reservas_vencidas (0048) no cancela el pedido al vencer:
 * le recorre el plazo 24 horas y le encola un recordatorio nuevo, como ya pasa con el saldo de las
 * preventas (AVISO_NO_ENTREGADO de _vencer_preventa), hasta dos veces; a la tercera, cancela. Cada
 * recorrido deja la incidencia RECORDATORIO_NO_ENTREGADO. Con el recordatorio entregado, o si nunca
 * hubo uno vivo (la tienda apagada lo encola ya descartado, «inactivo»), vence como siempre.
 * B7-quater T1 ([4]): con la tienda encendida también se recorre si el recordatorio NUNCA se encoló (el
 * proceso que lo programa falló o no corrió); solo se excluye el pedido que nació con la tienda apagada
 * (antes de `pedido_confiable.activado_en`) o cuyo plazo no daba para el recordatorio de 24 h antes.
 *
 * Otras suites corren liberar_reservas_vencidas a la vez: cada paso corre el proceso hasta ver el
 * resultado (el mismo que el ayudante vencerHastaCancelar). Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { credencialesPresentes } from "../helpers/entorno";
import type { Client } from "pg";
import { consultaPg, crearPedidoPrueba, enTransaccion, type PedidoPrueba } from "../helpers/pedido-confiable";
import { asegurarConfig, limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();

type Recordatorio = "pendiente" | "caducado" | "fallido" | "entregado" | "inactivo" | "ninguno";

/**
 * El plazo del pago vencido hace una hora y su recordatorio en el estado pedido (clave del plazo
 * vigente), en UNA sentencia: con el pago ya vencido y el recordatorio aún sin encolar, la
 * liberar_reservas_vencidas de otra suite lo veía «sin recordatorio» y lo cancelaba (corrida de
 * cierre de B7-ter).
 */
async function vencerCon(p: PedidoPrueba, rec: Recordatorio): Promise<void> {
  await consultaPg(
    `with g as (
       update public.pagos set vence_en = now() - interval '1 hour', recordatorio_en = now() - interval '25 hours'
        where id = $2
       returning id, vence_en
     )
     insert into public.avisos (pedido_id, tipo, para, datos, clave_idem, caduca_en, enviar_desde,
                                enviado_en, descartado_en, ultimo_error)
     select $1, 'recordatorio_pago', 'clienta', jsonb_build_object('pago_id', g.id),
            'rec:' || g.id || ':' || extract(epoch from g.vence_en)::bigint, g.vence_en,
            g.vence_en - interval '24 hours',
            case when $3 = 'entregado' then g.vence_en - interval '23 hours' end,
            case when $3 in ('caducado', 'inactivo') then g.vence_en - interval '20 hours' end,
            case $3 when 'caducado' then 'caducado' when 'inactivo' then 'inactivo'
                    when 'fallido' then 'Resend 500' end
       from g where $3 <> 'ninguno'
     on conflict (clave_idem) do nothing`,
    [p.id, p.pagoId, rec],
  );
}

/** Lo que el proceso dejó: estado del pedido, recorridos y el plazo del pago. */
async function leer(p: PedidoPrueba) {
  const [f] = await consultaPg<Leido>(LEER, [p.id, p.pagoId]);
  return f;
}
type Leido = { estado: string; recorridos: number; horas: number; nuevo: boolean };
const LEER = `select pe.estado,
            (select count(*)::int from public.procesos_incidencias i
              where i.pedido_id = pe.id and i.proceso = 'liberar_reservas_vencidas'
                and i.error = 'RECORDATORIO_NO_ENTREGADO:recordatorio_pago:' || g.id) as recorridos,
            round(extract(epoch from g.vence_en - now()) / 3600)::int as horas,
            exists (select 1 from public.avisos a
                     where a.clave_idem = 'rec:' || g.id || ':' || extract(epoch from g.vence_en)::bigint
                       and a.tipo = 'recordatorio_pago' and a.datos->>'pago_id' = g.id::text) as nuevo
       from public.pedidos pe join public.pagos g on g.id = $2
      where pe.id = $1`;

/** Corre el proceso hasta que el pedido se cancele o lleve `recorridos` recorridos (hasta ~3 s). */
async function correrHasta(p: PedidoPrueba, recorridos: number) {
  let f = await leer(p);
  for (let i = 0; i < 15; i++) {
    await consultaPg("select public.liberar_reservas_vencidas()");
    f = await leer(p);
    if (f.estado === "cancelado" || f.recorridos >= recorridos) return f;
    await new Promise((ok) => setTimeout(ok, 200));
  }
  return f;
}

describe.skipIf(!HAY_DB)("Recordatorio de pago no entregado: el plazo se recorre (B7-ter T1, D-c; T&C 4.2)", () => {
  beforeAll(async () => {
    await asegurarConfig();
  }, 120_000);
  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  it("en pausa (el recordatorio sigue en la bandeja): no se cancela; se recorre 24 h dos veces y a la tercera se cancela", async () => {
    const p = await crearPedidoPrueba();
    await vencerCon(p, "pendiente");

    const uno = await correrHasta(p, 1);
    expect(uno, "el primer vencimiento recorre el plazo").toMatchObject({
      estado: "pendiente_pago",
      recorridos: 1,
      horas: 24,
      nuevo: true,
    });

    // Pasan las 24 h y la pausa sigue: el recordatorio del plazo nuevo tampoco salió.
    await vencerCon(p, "ninguno");
    expect(await correrHasta(p, 2), "el segundo también").toMatchObject({ estado: "pendiente_pago", recorridos: 2 });

    await vencerCon(p, "ninguno");
    expect((await correrHasta(p, 3)).estado, "a la tercera se cancela").toBe("cancelado");
    const [motivo] = await consultaPg<{ motivo_cancelacion: string }>(
      "select motivo_cancelacion from public.pedidos where id = $1",
      [p.id],
    );
    // Revisión de B7-ter T1: el plazo ya no fue de 48 h; el motivo dice que se recorrió.
    expect(motivo.motivo_cancelacion).toBe(
      "Venció el plazo para subir el comprobante (se recorrió porque su recordatorio no salió)",
    );
  });

  it("el recordatorio caducó o falló: también se recorre", async () => {
    for (const rec of ["caducado", "fallido"] as const) {
      const p = await crearPedidoPrueba();
      await vencerCon(p, rec);
      expect(await correrHasta(p, 1), rec).toMatchObject({ estado: "pendiente_pago", recorridos: 1, horas: 24 });
    }
  });

  it("con el recordatorio entregado, o sin un recordatorio vivo y la tienda apagada (encolado «inactivo» o nunca), vence como siempre", async () => {
    for (const rec of ["entregado", "inactivo", "ninguno"] as const) {
      const p = await crearPedidoPrueba();
      await vencerCon(p, rec);
      expect(await correrHasta(p, 1), rec).toMatchObject({ estado: "cancelado", recorridos: 0 });
    }
  });

  /**
   * B7-quater T1 ([4]; T&C 4.2): con la tienda encendida el recordatorio que nunca se encoló (cron caído)
   * no deja cancelar a las 48 h sin aviso. Dentro de una transacción que se deshace: la tienda se enciende
   * solo ahí (`activado_en` hace 10 días o hace 1 hora) y el pago vence en la misma transacción, así otra
   * suite no lo ve vencido ni lo cancela antes.
   */
  async function conTiendaEncendida(p: PedidoPrueba, desde: string, creadoHace: string, c: Client) {
    await c.query(
      `update public.configuracion
          set valor = valor || jsonb_build_object('activo', true, 'activado_en', now() - $1::interval)
        where clave = 'pedido_confiable'`,
      [desde],
    );
    await c.query("update public.pedidos set creado_en = now() - $2::interval where id = $1", [p.id, creadoHace]);
    await c.query(
      "update public.pagos set vence_en = now() - interval '1 hour', recordatorio_en = null where id = $1",
      [p.pagoId],
    );
    await c.query("select public.liberar_reservas_vencidas()");
    return (await c.query<Leido>(LEER, [p.id, p.pagoId])).rows[0];
  }

  it("con la tienda encendida y el recordatorio nunca encolado (el proceso falló): también se recorre", async () => {
    const p = await crearPedidoPrueba();
    const f = await enTransaccion((c) => conTiendaEncendida(p, "10 days", "49 hours", c));
    expect(f).toMatchObject({ estado: "pendiente_pago", recorridos: 1, horas: 24, nuevo: true });
  });

  it("con la tienda encendida pero el pedido nació con ella apagada, o su plazo no daba para el recordatorio: vence como siempre", async () => {
    const p = await crearPedidoPrueba();
    const nacioApagada = await enTransaccion((c) => conTiendaEncendida(p, "1 hour", "49 hours", c));
    expect(nacioApagada, "nació antes del encendido").toMatchObject({ estado: "cancelado", recorridos: 0 });
    // Creado hace 2 h y vencido hace 1 h: el recordatorio de 24 h antes tocaba antes de que existiera.
    const plazoCorto = await enTransaccion((c) => conTiendaEncendida(p, "10 days", "2 hours", c));
    expect(plazoCorto, "plazo de menos de 24 h").toMatchObject({ estado: "cancelado", recorridos: 0 });
  });
});
