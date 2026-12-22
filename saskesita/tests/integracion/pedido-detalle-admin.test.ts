/**
 * 3i · Cargador del detalle del pedido contra la Supabase LOCAL: rondas, avisos
 * (también los descartados, con su motivo), bitácora, compensaciones por rol y
 * accesos (solo agregados, con service role). Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cargarExtrasPedido, estadoAviso, resumirAccesos } from "@/lib/datos/pedido-detalle-admin";
import { admin, anonimo, crearAdmin, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { conComprobante, consultaPg } from "../helpers/pedido-confiable";
import { pedir, rondaDe } from "../helpers/pedido-y-pago";
import { asegurarConfig, crearVariante, limpiarTodo } from "../helpers/siembra";

const hay = credencialesPresentes();

describe.skipIf(!hay)("cargador del detalle del pedido (3i)", () => {
  let aux: UsuarioPrueba;
  let jefa: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    aux = await crearAdmin("auxiliar");
    jefa = await crearAdmin("administradora");
  }, 60_000);

  afterAll(async () => {
    await limpiarTodo();
  });

  it("trae rondas, avisos descartados con su motivo, bitácora y accesos", async () => {
    const v = await crearVariante({ precio: 640, stock: 3 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    await conComprobante(p.pagoId);

    const extras = await cargarExtrasPedido(aux.sb, p.id, [p.pagoId]);
    expect(extras).not.toBeNull();
    expect(extras!.comprobantes).toHaveLength(1);
    const recibido = extras!.avisos.find((a) => a.tipo === "pedido_recibido");
    expect(recibido, "crear_pedido encola pedido_recibido").toBeTruthy();
    // Con la tienda nueva apagada los avisos nacen descartados (3a, _encolar_aviso).
    expect(estadoAviso(recibido!)).toBe("Descartado · inactivo");
    expect(extras!.bitacora.some((e) => e.tabla === "pedidos")).toBe(true);
    // La auxiliar no lee compensaciones (RLS es_administradora): lista vacía, no error.
    expect(extras!.compensaciones).toEqual([]);

    expect(await resumirAccesos(admin(), p.id)).toMatchObject({ total: 1, vigentes: 1, ultimoUsoEn: null });
  });

  it("con un cliente sin permiso devuelve null (error), no listas vacías", async () => {
    const v = await crearVariante({ precio: 300, stock: 3 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    expect(await cargarExtrasPedido(anonimo(), p.id, [p.pagoId])).toBeNull();
    expect(await resumirAccesos(null, p.id)).toBeNull();
  });

  // B5-bis T16 (2): «Dar plazo nuevo y avisarle» deja de ofrecerse con SIN_PENA_PREVENTA del saldo, que
  // se lee aparte: en las 50 entradas más recientes de la bitácora podía quedar fuera.
  it("lee SIN_PENA_PREVENTA del saldo aparte, aunque quede fuera de las 50 entradas de la bitácora", async () => {
    const v = await crearVariante({ precio: 420, stock: 3 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    const otro = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    await consultaPg(
      `insert into public.auditoria_pedidos (tabla, registro_id, accion, datos_antes, datos_despues, creado_en)
       values ('pagos', $1, 'SIN_PENA_PREVENTA', '{}'::jsonb, '{"causa":"falla_nuestra","nota":"prueba T16","monto":0}'::jsonb,
               now() - interval '2 days')`,
      [p.pagoId],
    );
    // 55 entradas más nuevas del pedido: la de SIN_PENA_PREVENTA queda fuera de las 50 que trae la bitácora.
    await consultaPg(
      `insert into public.auditoria_pedidos (tabla, registro_id, accion, datos_antes, datos_despues, creado_en)
       select 'pedidos', $1, 'PRUEBA_T16', null, null, now() - make_interval(mins => g)
         from generate_series(1, 55) g`,
      [p.id],
    );

    const extras = await cargarExtrasPedido(jefa.sb, p.id, [p.pagoId]);
    expect(extras).not.toBeNull();
    expect(extras!.bitacora).toHaveLength(50);
    expect(extras!.bitacora.some((e) => e.accion === "SIN_PENA_PREVENTA")).toBe(false);
    expect(extras!.sinPenaPreventa).toBe(true);

    const sin = await cargarExtrasPedido(jefa.sb, otro.id, [otro.pagoId]);
    expect(sin!.sinPenaPreventa).toBe(false);
    // Sin pagos tampoco (el uuid que nunca existe evita un `.in()` vacío).
    expect((await cargarExtrasPedido(jefa.sb, otro.id, []))!.sinPenaPreventa).toBe(false);
  });

  // B7-ter T2 ([17]): la regla compensaciones_select_administradora no deja leer compensaciones a la
  // auxiliar; con su sesión, «la clienta ya eligió lo que nació al vencer» salía siempre que no, y el
  // detalle le prometía quitar la pena. Con el cliente de servicio (creado después de requiereRol, como
  // en la página) sale como es, y solo como sí/no.
  it("con la sesión de la auxiliar, «la clienta ya eligió» lo lee con el cliente de servicio", async () => {
    const v = await crearVariante({ precio: 380, stock: 3 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    // Pagado: la compensación sale de lo que entró (la bolsa del pedido).
    await conComprobante(p.pagoId);
    const [{ monto }] = await consultaPg<{ monto: number }>("select monto::float8 as monto from public.pagos where id = $1", [p.pagoId]);
    const aprobado = await jefa.sb.rpc("aprobar_revision", {
      p_pago_id: p.pagoId,
      p_comprobante_ids: await rondaDe(p.pagoId),
      p_monto_recibido: monto,
      p_referencia: null,
    });
    expect(aprobado.error, aprobado.error?.message).toBeNull();
    const sembrar = (causa: string, estado: string) =>
      consultaPg(
        `insert into public.compensaciones (pedido_id, causa, opciones, monto_de_pago, monto_de_saldo, estado)
         values ($1, $2, array['reembolso', 'credito'], 100, 0, $3)`,
        [p.id, causa, estado],
      );
    await sembrar("no_liquidado", "esperando_eleccion");
    const porElegir = await cargarExtrasPedido(aux.sb, p.id, [p.pagoId], admin());
    expect(porElegir!.yaEligioVencimiento, "por elegir todavía no cuenta").toBe(false);

    await consultaPg(
      "update public.compensaciones set estado = 'por_transferir', elegido_por = 'clienta_enlace' where pedido_id = $1",
      [p.id],
    );
    const suya = await cargarExtrasPedido(aux.sb, p.id, [p.pagoId]);
    expect(suya!.compensaciones, "la auxiliar no lee compensaciones").toEqual([]);
    expect(suya!.yaEligioVencimiento, "con su sesión no lo ve").toBe(false);
    const conServicio = await cargarExtrasPedido(aux.sb, p.id, [p.pagoId], admin());
    expect(conServicio!.compensaciones, "la lista sigue siendo la de su sesión").toEqual([]);
    expect(conServicio!.yaEligioVencimiento).toBe(true);
    // La administradora lo ve también sin el cliente de servicio.
    expect((await cargarExtrasPedido(jefa.sb, p.id, [p.pagoId]))!.yaEligioVencimiento).toBe(true);
  });
});
