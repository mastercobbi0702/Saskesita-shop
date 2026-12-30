/**
 * B5 T7 · B/PV-06: plazo nuevo para liquidar una preventa (T&C 6.9, viñeta «No
 * aplicamos esta pena…»; aviso 4 «Siempre» de §3.6 del texto legal). Cuando la
 * clienta no pudo pagar ni cancelar por una falla nuestra o por fuerza mayor, la
 * administradora le da un plazo nuevo con dar_plazo_nuevo_preventa (0049):
 * - antes de la pena (rama A): 7 días desde hoy más 3 de gracia, con sus avisos;
 * - después de la pena (rama B), si la pieza sigue: se revierte la pena
 *   (_revertir_pena_preventa con la bandera saskesita.plazo_nuevo) y plazo nuevo;
 * - después de la pena y sin pieza: no hay pena y se le ofrece todo lo adelantado.
 * Revisión del orquestador: al revertir la pena (también por el panel, con el
 * comprobante a tiempo) lo que llegó del saldo en rondas de «monto incompleto»
 * vuelve al pago: su «pago_incompleto» sin pagar queda cancelada, con rastro
 * (ANULAR_RECIBIDO) y, si estaba «por transferir», aviso a la tienda.
 * Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { conFaltante } from "@/lib/avisos/faltante";
import { conSinPena } from "@/lib/avisos/sin-pena";
import { PLANTILLAS } from "@/lib/avisos/plantillas";
import { pesos, type Render } from "@/lib/avisos/plantillas/componer";
import { cargarExtrasPedido, casoPlazoNuevo } from "@/lib/datos/pedido-detalle-admin";
import { admin, crearAdmin, type UsuarioPrueba } from "../helpers/clientes";
import { compensacionesDe, type Comp } from "../helpers/compensaciones";
import { credencialesPresentes } from "../helpers/entorno";
import { disponible, enFila } from "../helpers/fila";
import {
  avisosDe,
  bolsaCuadra,
  conComprobante,
  consultaPg,
  enTransaccion,
  reservasCuadran,
  rpcComoPersonal,
  rpcServidor,
} from "../helpers/pedido-confiable";
import { pedidoDe, rondaDe, sql, type Fila } from "../helpers/pedido-y-pago";
import {
  codigoDe,
  confirmado,
  datos,
  entregarAvisosSaldo,
  fechaCentro,
  fijarRegla,
  pagoSaldo,
  preventaVerificada,
  renglonesDe,
  terminosConL2,
  vencerSaldo,
  vencerUno,
  type PedidoPreventa,
  type RenglonPrueba,
} from "../helpers/preventas";
import { asegurarConfig, inventarioDe, limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();
const NOTA = "El sitio no dejó subir el comprobante";
const UNA: RenglonPrueba[] = [{ precio: 1000, preventa: true, stock: 1 }];
/** CLABE de prueba con dígito verificador correcto (la de cancelar-panel.test.ts). */
const CLABE = "002180001234567896";

type Resultado = {
  ok: boolean;
  resultado?: "plazo_nuevo" | "sin_cambio" | "devuelto";
  vence_en?: string;
  revertida?: boolean;
  compensacion_id?: string | null;
  monto?: number;
  ya_aplicado?: boolean;
  /** B6 T10 (8): por qué se devolvió en vez de revertir la pena; sin_pieza solo si se revisó el inventario. */
  sin_pieza?: boolean;
  motivo?: "sin_pieza" | "saldo_registrado" | "recibido_devuelto" | "sin_reversa";
};

const vivas = (cs: Comp[]) => cs.filter((c) => !["cancelada", "sin_efecto", "propuesta"].includes(c.estado));
const epoch = (t: string) => Math.round(new Date(t).getTime() / 1000);

describe.skipIf(!HAY_DB)("B5 T7 · plazo nuevo para liquidar una preventa (B/PV-06, T&C 6.9)", () => {
  let jefa: UsuarioPrueba;
  let aux: UsuarioPrueba;
  let l2: string;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
    aux = await crearAdmin("auxiliar");
    l2 = await terminosConL2(true);
  }, 120_000);
  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  const plazoNuevo = (quien: UsuarioPrueba, pedidoId: string, causa = "falla_nuestra", nota = NOTA) =>
    quien.sb.rpc("dar_plazo_nuevo_preventa", { p_pedido_id: pedidoId, p_causa: causa, p_nota: nota });

  /** El fin del día (hora del Centro) de dentro de 7 días, como lo calcula la BD. */
  const sieteDias = async () =>
    (await sql<{ t: Date }>("select public._fin_de_dia(now() + interval '7 days') as t"))[0].t.getTime();

  const avisosDelPago = (pagoId: string) =>
    sql<{
      tipo: string;
      clave_idem: string;
      datos: Record<string, unknown>;
      enviar_desde: Date;
      descartado_en: Date | null;
      ultimo_error: string | null;
    }>(
      `select tipo, clave_idem, datos, enviar_desde, descartado_en, ultimo_error
         from public.avisos where datos->>'pago_id' = $1 order by id`,
      [pagoId],
    );

  const bitacora = (registroId: string, accion: string) =>
    sql<{ antes: Fila; despues: Fila; actor: string | null }>(
      `select datos_antes as antes, datos_despues as despues, actor_auth_uid::text as actor
         from public.auditoria_pedidos where registro_id = $1 and accion = $2 order by id`,
      [registroId, accion],
    );

  /** Preventa verificada, con la llegada registrada y el plazo iniciado («Ya le avisé»). */
  async function conPlazo(renglones: RenglonPrueba[] = UNA): Promise<{ p: PedidoPreventa; pago: string }> {
    const p = await preventaVerificada(jefa, renglones);
    // B3 T7 (0047): la fecha de la transferencia no puede ser anterior al pedido; en la vida real es de antes.
    await sql("update public.pedidos set creado_en = now() - interval '30 days' where id = $1", [p.id]);
    datos(await jefa.sb.rpc("registrar_llegada", { p_pedido_id: p.id, p_item_ids: null }));
    const pago = (await pagoSaldo(p.id))!.id as string;
    datos(await jefa.sb.rpc("iniciar_plazo_liquidacion", { p_pago_id: pago }));
    return { p, pago };
  }

  /** Abre una ronda (comprobante de panel) en el saldo y la rechaza como la auxiliar. */
  async function rechazar(pagoId: string, tipo: "otro" | "monto_incompleto", falta?: number) {
    await conComprobante(pagoId);
    datos(
      await aux.sb.rpc("rechazar_revision", {
        p_pago_id: pagoId,
        p_comprobante_ids: await rondaDe(pagoId),
        p_motivo: tipo === "monto_incompleto" ? "Llegó solo una parte del monto" : "La imagen no se lee.",
        p_tipo: tipo,
        p_faltante: tipo === "monto_incompleto" ? falta : null,
      }),
    );
  }

  /**
   * Vencida hace 5 días con la pena (o con la regla de saldo a favor), en una transacción
   * que se confirma (la cola de otra suite no la toma a medio preparar). Con `incompleto`,
   * antes se rechaza una ronda del saldo por «faltan $incompleto».
   */
  async function conPena(
    o: {
      regla?: "retener" | "saldo_a_favor";
      tope?: "todo_lo_adelantado" | "anticipo_minimo";
      renglones?: RenglonPrueba[];
      incompleto?: number;
    } = {},
  ) {
    const x = await conPlazo(o.renglones);
    if (o.incompleto) await rechazar(x.pago, "monto_incompleto", o.incompleto);
    const r = await confirmado(async (c) => {
      await vencerSaldo(x.pago, 5, c);
      await fijarRegla(x.p.id, { regla: o.regla ?? "retener", acepto: true, version: l2, tope: o.tope }, c);
      await entregarAvisosSaldo(x.p.id, x.pago, undefined, c);
      return vencerUno(x.p.id, x.pago, c);
    });
    expect(r).toBe("vencido");
    const [v] = await sql<{ regla: string }>(
      "select datos->>'regla' as regla from public.avisos where clave_idem = 'vencida:' || $1",
      [x.p.id],
    );
    expect(v?.regla, "la regla aplicada queda en el aviso del vencimiento").toBe(o.regla ?? "retener");
    return x;
  }

  /** La compensación queda «por transferir» (la administradora registró su elección). */
  async function porTransferir(compId: string) {
    datos(
      await jefa.sb.rpc("registrar_eleccion_compensacion", {
        p_id: compId,
        p_opcion: "reembolso",
        p_clabe: CLABE,
        p_titular: "Titular de Prueba",
        p_banco: "Banco de Prueba",
        p_telefono_coincide: true,
        p_nota: "Lo eligió por WhatsApp desde su número",
      }),
    );
  }

  /** Otro pedido entra a la fila de la variante y el panel le aparta la pieza liberada («en turno»). */
  async function otroLaAparta(varianteId: string) {
    const otro = await enFila(jefa, varianteId);
    datos(await jefa.sb.rpc("registrar_llegada", { p_pedido_id: otro.id, p_item_ids: null }));
    expect(await disponible(varianteId), "el otro pedido apartó la pieza liberada").toBe(0);
  }

  const anticipoDe = async (pedidoId: string) =>
    Number(
      (
        await sql<{ a: string }>(
          "select coalesce(sum(anticipo_monto), 0) as a from public.pedido_items where pedido_id = $1 and es_preventa",
          [pedidoId],
        )
      )[0].a,
    );

  const montoDe = async (pagoId: string) =>
    Number((await sql<{ m: string }>("select monto as m from public.pagos where id = $1", [pagoId]))[0].m);

  /** Lo que devolvería una caída total del pedido (_bolsa_caida: sin lo que retuvo la pena L2). */
  const bolsaCaida = async (pedidoId: string) => {
    const [b] = await sql<{ r: string; bp: string; bs: string }>("select * from public._bolsa_caida($1)", [pedidoId]);
    return { r: Number(b.r), bp: Number(b.bp), bs: Number(b.bs) };
  };

  /** El panel adjunta el comprobante que la clienta mandó por WhatsApp, con la fecha de la transferencia. */
  async function adjuntar(pagoId: string, fecha: string) {
    return datos<{ ronda: number; pena: { resultado?: string; revertida?: boolean } | null }>(
      await jefa.sb.rpc("adjuntar_comprobante_panel", {
        p_pago_id: pagoId,
        p_ruta: null,
        p_nota: "Me lo mandó por WhatsApp",
        p_sha256: null,
        p_fecha_transferencia: fecha,
      }),
    );
  }

  /** Decide la ronda abierta del pago como lo hace el panel. */
  async function decidir(
    pagoId: string,
    como: { aprobar: "surtir" | "registrar_y_compensar"; monto: number; fecha?: string } | { rechazar: number | null },
  ) {
    const ronda = await rondaDe(pagoId);
    if ("rechazar" in como) {
      return datos(
        await aux.sb.rpc("rechazar_revision", {
          p_pago_id: pagoId,
          p_comprobante_ids: ronda,
          p_motivo: como.rechazar ? "Llegó solo una parte del monto" : "La imagen no se lee.",
          p_tipo: como.rechazar ? "monto_incompleto" : "otro",
          p_faltante: como.rechazar,
        }),
      );
    }
    return datos(
      await jefa.sb.rpc("aprobar_revision", {
        p_pago_id: pagoId,
        p_comprobante_ids: ronda,
        p_monto_recibido: como.monto,
        p_referencia: null,
        p_modo: como.aprobar,
        p_fecha_transferencia: como.fecha ?? null,
      }),
    );
  }

  // ── Rama A · antes de la pena ────────────────────────────────────────────────

  it("1 · en gracia: 7 días desde hoy, avisos del plazo nuevo, la gracia vieja se descarta y queda en la bitácora", async () => {
    const { p, pago } = await conPlazo();
    await vencerSaldo(pago, 1);
    // Una gracia del plazo viejo que todavía no sale (como la encola programar_recordatorios).
    await sql(
      `insert into public.avisos (pedido_id, tipo, para, datos, clave_idem, caduca_en, enviar_desde)
       values ($1, 'gracia_liquidar', 'clienta', jsonb_build_object('pago_id', $2::text), 'gracia:' || $2,
               now() + interval '3 days', now() + interval '1 day')`,
      [p.id, pago],
    );

    const r = datos<Resultado>(await plazoNuevo(jefa, p.id));

    expect(r).toMatchObject({ ok: true, resultado: "plazo_nuevo", revertida: false });
    expect(new Date(r.vence_en!).getTime()).toBe(await sieteDias());
    const e = epoch(r.vence_en!);
    const [g] = await sql<{ vence_en: Date; recordatorio_en: Date | null; cerrado_en: Date | null }>(
      "select vence_en, recordatorio_en, cerrado_en from public.pagos where id = $1",
      [pago],
    );
    expect(g.vence_en.getTime()).toBe(new Date(r.vence_en!).getTime());
    expect(g.recordatorio_en).toBeNull();
    expect(g.cerrado_en).toBeNull();
    expect((await pedidoDe(p.id)).estado).toBe("preventa_anticipo");

    const avisos = await avisosDelPago(pago);
    const ext = avisos.find((a) => a.clave_idem === `plazo_nuevo:${pago}:${e}`);
    expect(ext?.tipo).toBe("plazo_extendido");
    expect(ext?.datos).toMatchObject({ pago_id: pago, plazo_nuevo: true });
    expect(ext?.datos, "todavía puede subir: sin la marca (B5-bis T15, 2)").not.toHaveProperty("sin_subida");
    expect(avisos.find((a) => a.clave_idem === `rec:${pago}:${e}`)?.tipo).toBe("recordatorio_liquidar");
    const gracia = avisos.find((a) => a.clave_idem === `gracia:${pago}:pn${e}`);
    expect(gracia?.tipo, "ya había gracia:<pago>: la nueva lleva :pn<epoch>").toBe("gracia_liquidar");
    expect(gracia?.enviar_desde.getTime(), "la gracia nueva sale al vencer el plazo nuevo").toBe(
      new Date(r.vence_en!).getTime(),
    );
    const vieja = avisos.find((a) => a.clave_idem === `gracia:${pago}`);
    expect(vieja?.descartado_en).not.toBeNull();
    expect(vieja?.ultimo_error).toBe("plazo_nuevo");

    const [b] = await bitacora(pago, "PLAZO_NUEVO_PREVENTA");
    expect(b?.despues).toMatchObject({ causa: "falla_nuestra", nota: NOTA, revertida: false });
    expect(b?.actor).toBe(jefa.userId);
  }, 180_000);

  it("2 · repetirlo el mismo día no cambia nada ni encola avisos nuevos", async () => {
    const { p, pago } = await conPlazo();
    await vencerSaldo(pago, 1);
    const r1 = datos<Resultado>(await plazoNuevo(jefa, p.id));
    const antes = (await avisosDe(p.id)).length;

    const r2 = datos<Resultado>(await plazoNuevo(jefa, p.id, "fuerza_mayor", "Otra vez, por si acaso"));

    expect(r2).toMatchObject({ ok: true, resultado: "sin_cambio" });
    expect(new Date(r2.vence_en!).getTime()).toBe(new Date(r1.vence_en!).getTime());
    expect((await avisosDe(p.id)).length).toBe(antes);
    expect(await bitacora(pago, "PLAZO_NUEVO_PREVENTA")).toHaveLength(1);
  }, 180_000);

  it("3 · el plazo que vale es el nuevo: los avisos del viejo ya no cuentan; vigente no vence nada; vencido, con sus avisos, aplica la pena", async () => {
    const { p, pago } = await conPlazo();
    await vencerSaldo(pago, 1);
    await fijarRegla(p.id, { regla: "retener", acepto: true, version: l2 });
    // Los tres avisos del plazo viejo ya salieron: con ese plazo, la pena procedía.
    await entregarAvisosSaldo(p.id, pago);
    const pena = async () =>
      (await sql<{ j: { retener: boolean; faltan: string[] } }>("select public._pena_preventa($1, $2) as j", [p.id, pago]))[0]
        .j;
    expect((await pena()).retener, "con el plazo viejo").toBe(true);

    const r = datos<Resultado>(await plazoNuevo(jefa, p.id));

    // Con el plazo nuevo, el recordatorio y la gracia ya entregados del viejo dejan de contar (el «¡Llegó!» sí
    // cuenta: es el mismo); la pena solo procede si salen los del plazo nuevo.
    expect(await pena()).toMatchObject({ retener: false, faltan: ["recordatorio_liquidar", "gracia_liquidar"] });
    const e = epoch(r.vence_en!);
    await sql(
      `update public.avisos
          set enviado_en = case when tipo = 'gracia_liquidar' then $3::timestamptz + interval '1 hour' else now() end,
              descartado_en = null, ultimo_error = null
        where clave_idem in ($1, $2)`,
      [`rec:${pago}:${e}`, `gracia:${pago}:pn${e}`, r.vence_en],
    );
    expect((await pena()).retener, "con los avisos del plazo nuevo entregados").toBe(true);

    expect(await vencerUno(p.id, pago), "con el plazo nuevo vigente").toBe("omitido");
    expect((await pedidoDe(p.id)).estado).toBe("preventa_anticipo");

    const vencio = await confirmado(async (c) => {
      await vencerSaldo(pago, 4, c);
      await entregarAvisosSaldo(p.id, pago, undefined, c);
      return vencerUno(p.id, pago, c);
    });
    expect(vencio).toBe("vencido");
    expect((await pedidoDe(p.id)).estado).toBe("cancelado");
    const [v] = await sql<{ regla: string }>(
      "select datos->>'regla' as regla from public.avisos where clave_idem = 'vencida:' || $1",
      [p.id],
    );
    expect(v?.regla).toBe("retener");
  }, 180_000);

  it("4 · errores: rol, causa o nota, sin saldo, plazo sin empezar, comprobante en revisión y saldo aprobado", async () => {
    const x = await conPlazo();
    await vencerSaldo(x.pago, 1);
    expect(codigoDe(await plazoNuevo(aux, x.p.id))).toBe("ROL_INSUFICIENTE");
    expect(codigoDe(await plazoNuevo(jefa, x.p.id, "olvido"))).toBe("MOTIVO_INVALIDO");
    expect(codigoDe(await plazoNuevo(jefa, x.p.id, "falla_nuestra", "  abc  "))).toBe("MOTIVO_INVALIDO");
    expect(codigoDe(await plazoNuevo(jefa, x.p.id, "fuerza_mayor", "x".repeat(501)))).toBe("MOTIVO_INVALIDO");

    const sinSaldo = await preventaVerificada(jefa, UNA);
    expect(codigoDe(await plazoNuevo(jefa, sinSaldo.id))).toBe("SIN_SALDO_PREVENTA");

    const sinEmpezar = await preventaVerificada(jefa, UNA);
    datos(await jefa.sb.rpc("registrar_llegada", { p_pedido_id: sinEmpezar.id, p_item_ids: null }));
    expect(codigoDe(await plazoNuevo(jefa, sinEmpezar.id))).toBe("PLAZO_SIN_EMPEZAR");

    const enRevision = await conPlazo();
    await conComprobante(enRevision.pago);
    expect(codigoDe(await plazoNuevo(jefa, enRevision.p.id))).toBe("COMPROBANTE_EN_REVISION");

    const aprobado = await conPlazo();
    await conComprobante(aprobado.pago);
    datos(await rpcComoPersonal(jefa, "validar_pago_saldo", { p_pago_id: aprobado.pago, aprobar: true }));
    expect((await pedidoDe(aprobado.p.id)).estado).toBe("pagado");
    expect(codigoDe(await plazoNuevo(jefa, aprobado.p.id))).toBe("PAGO_NO_PENDIENTE");

    // Nada de lo anterior tocó el plazo.
    expect(await bitacora(x.pago, "PLAZO_NUEVO_PREVENTA")).toEqual([]);
  }, 180_000);

  it("§1.3-2 · saldo con 3 rondas rechazadas: el aviso del plazo nuevo sí sale y el panel adjunta su comprobante sin tope", async () => {
    const { p, pago } = await conPlazo();
    for (let i = 0; i < 3; i++) await rechazar(pago, "otro");
    const [s] = await sql<{ sin: boolean }>("select public._pago_sin_subida($1) as sin", [pago]);
    expect(s.sin, "con 3 rechazos ya no puede subir").toBe(true);
    await vencerSaldo(pago, 1);

    const r = datos<Resultado>(await plazoNuevo(jefa, p.id));

    const e = epoch(r.vence_en!);
    const [a] = await sql<{ premisa: boolean; plazo_nuevo: boolean; sin_subida: boolean }>(
      `select public._premisa_aviso(a) as premisa, (a.datos->>'plazo_nuevo')::boolean as plazo_nuevo,
              (a.datos->>'sin_subida')::boolean as sin_subida
         from public.avisos a where a.clave_idem = $1`,
      [`plazo_nuevo:${pago}:${e}`],
    );
    expect(a).toEqual({ premisa: true, plazo_nuevo: true, sin_subida: true });
    // B5-bis T15 (2) y 13.3 del chat (0053): el correo le dice que nos lo mande en un mensaje antes de la fecha nueva.
    const { c } = await correo(`plazo_nuevo:${pago}:${e}`);
    expect(c.parrafos.at(-1)).toMatch(
      /^Ya no puedes subir comprobantes desde el sitio: escríbenos un mensaje con una captura de tu comprobante antes del .+\.$/,
    );
    // No había gracia:<pago> (la tienda está apagada): la nueva toma esa clave.
    expect((await avisosDelPago(pago)).find((x) => x.clave_idem === `gracia:${pago}`)?.tipo).toBe("gracia_liquidar");

    // La clienta ya no puede subir (3 rechazos): manda su comprobante en un mensaje y el panel lo
    // adjunta sin tope (B3 D4), en el plazo nuevo; se aprueba y la preventa queda pagada.
    const adj = await adjuntar(pago, fechaCentro(0));
    expect(adj.ronda, "una cuarta ronda, del panel").toBe(4);
    expect(adj.pena ?? null, "el pago está abierto: no hay pena que revertir").toBeNull();
    await decidir(pago, { aprobar: "surtir", monto: await montoDe(pago) });
    expect((await pedidoDe(p.id)).estado).toBe("pagado");
  }, 180_000);

  // ── Rama B · después de la pena ──────────────────────────────────────────────

  it("5 · con la pieza: se revierte la pena, el pedido vuelve a preventa y tiene plazo nuevo", async () => {
    const x = await conPena();
    const v = x.p.varianteIds[0];
    expect(await inventarioDe(v)).toEqual({ stock_actual: 1, stock_reservado: 0 });
    expect(vivas(await compensacionesDe(x.p.id)).map((c) => c.causa)).toContain("envio_no_prestado");

    const r = datos<Resultado>(await plazoNuevo(jefa, x.p.id, "fuerza_mayor", "Hubo una inundación en la paquetería"));

    expect(r).toMatchObject({ ok: true, resultado: "plazo_nuevo", revertida: true });
    expect(new Date(r.vence_en!).getTime()).toBe(await sieteDias());
    expect(await pedidoDe(x.p.id)).toMatchObject({ estado: "preventa_anticipo", cancelado_origen: null });
    const [g] = await sql<{ estado: string; cerrado_en: Date | null; cerrado_motivo: string | null; vence_en: Date }>(
      "select estado::text, cerrado_en, cerrado_motivo, vence_en from public.pagos where id = $1",
      [x.pago],
    );
    expect(g).toMatchObject({ estado: "pendiente", cerrado_en: null, cerrado_motivo: null });
    expect(g.vence_en.getTime()).toBe(new Date(r.vence_en!).getTime());
    const [ren] = await renglonesDe(x.p);
    expect(ren).toMatchObject({ cancelado_en: null, cancelacion_causa: null, piezas_apartadas: 1, saldo: 500 });
    expect(await inventarioDe(v), "la pieza vuelve a apartarse").toEqual({ stock_actual: 1, stock_reservado: 1 });
    const cs = await compensacionesDe(x.p.id);
    expect(cs.filter((c) => ["no_liquidado", "envio_no_prestado"].includes(c.causa)).map((c) => c.estado)).toEqual(
      cs.filter((c) => ["no_liquidado", "envio_no_prestado"].includes(c.causa)).map(() => "cancelada"),
    );
    expect(vivas(cs)).toEqual([]);

    const claves = (await avisosDe(x.p.id)).map((a) => a.clave_idem ?? "");
    expect(claves).not.toContain(`vencida:${x.p.id}`);
    expect(claves.some((k) => k.startsWith(`vencida:${x.p.id}:rev`)), "el aviso del vencimiento se archiva").toBe(true);
    const e = epoch(r.vence_en!);
    expect(claves).toContain(`plazo_nuevo:${x.pago}:${e}`);
    expect(claves).toContain(`gracia:${x.pago}:pn${e}`);

    const [b] = await bitacora(x.pago, "PLAZO_NUEVO_PREVENTA");
    expect(b?.despues).toMatchObject({ causa: "fuerza_mayor", revertida: true });
    expect(b?.antes).toMatchObject({ cerrado_motivo: "preventa_vencida" });
    const bolsa = await bolsaCuadra(x.p.id);
    expect(bolsa.ok, JSON.stringify(bolsa)).toBe(true);
    expect(bolsa.bp).toBeGreaterThanOrEqual(0);
    expect(await reservasCuadran([v])).toEqual([]);

    // Ya reabierta, otra vez el mismo día: el plazo ya es el nuevo.
    expect(datos<Resultado>(await plazoNuevo(jefa, x.p.id))).toMatchObject({ resultado: "sin_cambio" });
  }, 180_000);

  it("6 · sin la pieza (otro pedido la apartó): no hay pena y se le ofrece todo lo adelantado, una sola vez", async () => {
    const x = await conPena();
    const v = x.p.varianteIds[0];
    await otroLaAparta(v);
    const anticipo = await anticipoDe(x.p.id);

    const r = datos<Resultado>(await plazoNuevo(jefa, x.p.id));

    expect(r).toMatchObject({ ok: true, resultado: "devuelto", monto: anticipo });
    // B6 T10 (8): se revisó el inventario y la pieza ya no estaba.
    expect(r).toMatchObject({ sin_pieza: true, motivo: "sin_pieza" });
    expect((await pedidoDe(x.p.id)).estado).toBe("cancelado");
    const comp = (await compensacionesDe(x.p.id)).find((c) => c.id === r.compensacion_id);
    expect(comp).toMatchObject({
      causa: "no_liquidado",
      opciones: ["reembolso", "credito"],
      estado: "esperando_eleccion",
      pago_id: null,
    });
    expect(comp!.monto_de_pago + comp!.monto_de_saldo).toBe(anticipo);
    const of = (await avisosDe(x.p.id)).find((a) => a.clave_idem === `comp_of:${r.compensacion_id}`);
    expect(of?.tipo).toBe("compensacion_ofrecida");
    expect(of?.datos).toMatchObject({ compensacion_id: r.compensacion_id, sin_pena: true });
    const [b] = await bitacora(x.pago, "SIN_PENA_PREVENTA");
    expect(b?.despues).toMatchObject({ causa: "falla_nuestra", nota: NOTA, compensacion_id: r.compensacion_id });
    const bolsa = await bolsaCuadra(x.p.id);
    expect(bolsa, JSON.stringify(bolsa)).toMatchObject({ ok: true, bp: 0 });

    const n = (await compensacionesDe(x.p.id)).length;
    expect(datos<Resultado>(await plazoNuevo(jefa, x.p.id))).toEqual({ ok: true, ya_aplicado: true });
    expect((await compensacionesDe(x.p.id)).length).toBe(n);
    expect(await bitacora(x.pago, "SIN_PENA_PREVENTA")).toHaveLength(1);
  }, 180_000);

  // B7-bis T1 (revisión, ronda 2): tras devolver sin pena, la caja «Cancelamos tu preventa» de «Mi pedido»
  // seguía con la regla del aviso del vencimiento («lo que adelantaste ($X) no se devuelve») mientras la
  // tarjeta de al lado le ofrecía ese mismo dinero. Ahora `regla` es 'sin_pena' (SIN_PENA_PREVENTA).
  it("6b · «Mi pedido» tras devolver sin pena: la regla ya no es «retener»", async () => {
    const x = await conPena();
    const regla = async () =>
      (
        await rpcServidor<{ preventa_vencida: { regla: string } | null } | null>("mi_pedido", {
          p_numero: x.p.numero,
          p_token: x.p.token,
          p_auth_uid: null,
        })
      )?.preventa_vencida?.regla;
    expect(await regla()).toBe("retener");
    await otroLaAparta(x.p.varianteIds[0]);

    expect(datos<Resultado>(await plazoNuevo(jefa, x.p.id))).toMatchObject({ resultado: "devuelto" });

    expect(await regla()).toBe("sin_pena");
  }, 180_000);

  it("7 · tope «anticipo mínimo» con el excedente ya compensado al vencer: sin pieza, el resto del anticipo", async () => {
    const x = await conPena({
      tope: "anticipo_minimo",
      renglones: [{ precio: 1000, preventa: true, stock: 1, anticipo: 700 }],
    });
    const exc = vivas(await compensacionesDe(x.p.id)).find((c) => c.causa === "no_liquidado");
    expect(exc, "al vencer se compensó lo pagado de más sobre el mínimo").toBeDefined();
    expect(exc!.monto_de_pago + exc!.monto_de_saldo).toBe(200);
    await otroLaAparta(x.p.varianteIds[0]);

    const r = datos<Resultado>(await plazoNuevo(jefa, x.p.id));

    expect(r).toMatchObject({ resultado: "devuelto", monto: 500 });
    const nl = vivas(await compensacionesDe(x.p.id)).filter((c) => c.causa === "no_liquidado");
    expect(nl.reduce((s, c) => s + c.monto_de_pago + c.monto_de_saldo, 0), "todo lo adelantado, una vez").toBe(700);
    expect((await bolsaCuadra(x.p.id)).ok).toBe(true);
  }, 180_000);

  it("8 · con la regla de saldo a favor no hubo pena: SIN_PENA", async () => {
    const x = await conPena({ regla: "saldo_a_favor" });
    expect(codigoDe(await plazoNuevo(jefa, x.p.id))).toBe("SIN_PENA");
    expect((await pedidoDe(x.p.id)).estado).toBe("cancelado");
  }, 180_000);

  it("R·1 · con la pieza, pero la clienta ya eligió el reembolso del envío: no hay reversa, el pago no se reabre como tardío y se devuelve lo adelantado", async () => {
    const x = await conPena();
    const v = x.p.varianteIds[0];
    // El correo de «Cancelamos tu preventa» le ofreció el envío que no se usó y ya eligió el reembolso.
    const envio = vivas(await compensacionesDe(x.p.id)).find((c) => c.causa === "envio_no_prestado" && !c.pago_id);
    expect(envio, "al vencer se le ofreció el envío").toBeDefined();
    await porTransferir(envio!.id);
    expect(await inventarioDe(v), "la pieza sigue").toEqual({ stock_actual: 1, stock_reservado: 0 });
    const anticipo = await anticipoDe(x.p.id);

    // _revertir_pena_preventa con la bandera: la reversa no aplica (lo que nació al vencer ya se eligió)
    // y regresa null; sin la bandera reabriría el pago como tardío y aquí saldría SIN_PIEZA_REVERSA.
    const r = datos<Resultado>(await plazoNuevo(jefa, x.p.id));

    expect(r).toMatchObject({ ok: true, resultado: "devuelto", monto: anticipo });
    const [g] = await sql<{ estado: string; cerrado_en: Date | null; cerrado_motivo: string | null }>(
      "select estado::text, cerrado_en, cerrado_motivo from public.pagos where id = $1",
      [x.pago],
    );
    expect(g.estado).toBe("pendiente");
    expect(g.cerrado_en, "el pago sigue cerrado: no se reabrió como tardío").not.toBeNull();
    expect(g.cerrado_motivo).toBe("preventa_vencida");
    expect((await pedidoDe(x.p.id)).estado).toBe("cancelado");
    expect(await inventarioDe(v)).toEqual({ stock_actual: 1, stock_reservado: 0 });
    expect((await compensacionesDe(x.p.id)).find((c) => c.id === envio!.id)?.estado).toBe("por_transferir");
    expect(await bitacora(x.pago, "PLAZO_NUEVO_PREVENTA")).toEqual([]);
    const [b] = await bitacora(x.pago, "SIN_PENA_PREVENTA");
    expect(b?.antes).toMatchObject({ cerrado_motivo: "preventa_vencida", tardio: false });
    const bolsa = await bolsaCuadra(x.p.id);
    expect(bolsa, JSON.stringify(bolsa)).toMatchObject({ ok: true, bp: 0, kp: envio!.monto_de_pago + anticipo });
  }, 180_000);

  it("L·1 · un solo orden de candados: con una preventa ya pagada completa no toma una variante mayor antes que una menor", async () => {
    // Los ids de las variantes salen al azar: se busca el caso en que la pagada completa (la que
    // _revertir_pena_preventa vuelve a apartar, su v_vend) tiene el id menor que la de la pena.
    let x: Awaited<ReturnType<typeof conPena>> | undefined;
    for (let i = 0; i < 12 && !x; i++) {
      const y = await conPena({
        renglones: [
          { precio: 600, preventa: true, anticipoPct: 100 },
          { precio: 1000, preventa: true, stock: 1 },
        ],
      });
      const [{ menor }] = await sql<{ menor: boolean }>("select $1::uuid < $2::uuid as menor", y.p.varianteIds);
      if (menor) x = y;
    }
    expect(x, "una pagada completa con la variante de id menor").toBeDefined();
    const [pagada, otra] = x!.p.varianteIds;

    let pendiente: Promise<Awaited<ReturnType<typeof plazoNuevo>>> | undefined;
    const choque = await enTransaccion(async (c) => {
      // Otra transacción toma los candados del inventario en orden: primero la variante menor…
      await c.query("select 1 from public.inventario where variante_id = $1 for update", [pagada]);
      pendiente = Promise.resolve(plazoNuevo(jefa, x!.p.id)); // arranca la llamada sin esperarla
      // …el plazo nuevo se queda esperando ese candado…
      let esperando = false;
      for (let i = 0; i < 60 && !esperando; i++) {
        await new Promise((ok) => setTimeout(ok, 100));
        const [{ n }] = await consultaPg<{ n: number }>(
          `select count(*)::int as n from pg_stat_activity
            where wait_event_type = 'Lock' and query ilike '%dar_plazo_nuevo_preventa%'`,
        );
        esperando = n > 0;
      }
      expect(esperando, "el plazo nuevo espera el candado de la variante menor").toBe(true);
      // …y no debe tener ya la mayor: si la tuviera, la otra transacción y esta se bloquearían entre sí.
      try {
        await c.query("select 1 from public.inventario where variante_id = $1 for update nowait", [otra]);
        return null;
      } catch (e) {
        return (e as { code?: string }).code ?? String(e);
      }
    });
    expect(choque, "el plazo nuevo tomó la variante mayor antes que la menor").toBeNull();
    expect(datos<Resultado>(await pendiente!)).toMatchObject({ ok: true, resultado: "plazo_nuevo", revertida: true });
    expect(await reservasCuadran([pagada, otra])).toEqual([]);
  }, 300_000);

  // ── Lo recibido en rondas de «monto incompleto» al revertir la pena ──────────

  it("PI·1 · revertir por el panel (comprobante a tiempo): lo que llegó del saldo vuelve al pago, con rastro", async () => {
    const x = await conPena({ incompleto: 100 });
    const [inc] = vivas(await compensacionesDe(x.p.id)).filter((c) => c.causa === "pago_incompleto");
    expect(inc).toMatchObject({ pago_id: x.pago, monto_de_pago: 400, estado: "esperando_eleccion" });

    const a = datos<{ pena: { revertida: boolean } }>(
      await jefa.sb.rpc("adjuntar_comprobante_panel", {
        p_pago_id: x.pago,
        p_ruta: null,
        p_nota: "Lo vi en mi banco: transferencia a tiempo",
        p_sha256: null,
        p_fecha_transferencia: fechaCentro(-3),
      }),
    );

    expect(a.pena).toMatchObject({ revertida: true });
    expect((await compensacionesDe(x.p.id)).find((c) => c.id === inc.id)?.estado).toBe("cancelada");
    expect(vivas(await compensacionesDe(x.p.id))).toEqual([]);
    const [b] = await bitacora(x.p.id, "ANULAR_RECIBIDO");
    expect(b?.antes).toEqual({ compensaciones: [{ compensacion_id: inc.id, estado: "esperando_eleccion", monto: 400 }] });
    expect(b?.despues).toMatchObject({ pago_id: x.pago, revertida: true, plazo_nuevo: false });
    expect((await avisosDe(x.p.id)).filter((v) => v.tipo === "tienda_reembolso_por_transferir")).toEqual([]);
    // El dinero sigue contando para el saldo: solo le faltan $100.
    const [rec] = await sql<{ r: string }>("select public._recibido_de_pago($1) as r", [x.pago]);
    expect(Number(rec.r)).toBe(400);
    const bolsa = await bolsaCuadra(x.p.id);
    expect(bolsa.ok, JSON.stringify(bolsa)).toBe(true);
    expect(bolsa.bp).toBeGreaterThanOrEqual(0);
  }, 180_000);

  it("PI·2 · plazo nuevo con el reembolso de lo recibido «por transferir»: se anula y la tienda recibe «no lo transfieras»", async () => {
    const x = await conPena({ incompleto: 100 });
    const [inc] = vivas(await compensacionesDe(x.p.id)).filter((c) => c.causa === "pago_incompleto");
    await porTransferir(inc.id);

    const r = datos<Resultado>(await plazoNuevo(jefa, x.p.id));

    expect(r).toMatchObject({ resultado: "plazo_nuevo", revertida: true });
    expect((await compensacionesDe(x.p.id)).find((c) => c.id === inc.id)?.estado).toBe("cancelada");
    const [b] = await bitacora(x.p.id, "ANULAR_RECIBIDO");
    expect(b?.antes).toEqual({ compensaciones: [{ compensacion_id: inc.id, estado: "por_transferir", monto: 400 }] });
    expect(b?.despues).toMatchObject({ pago_id: x.pago, revertida: true, plazo_nuevo: true });
    const tienda = (await avisosDe(x.p.id)).filter((v) => v.tipo === "tienda_reembolso_por_transferir" && v.datos.anulado);
    expect(tienda.map((v) => [v.para, v.clave_idem, v.datos])).toEqual([
      ["tienda", `tienda_reemb_anulado:${inc.id}`, { compensacion_id: inc.id, anulado: true, pena_revertida: true }],
    ]);
    // El correo a la tienda dice por qué se anuló (no «la clienta completó su pago»).
    const [f] = await sql<{ render: Render }>(
      `select public._render_aviso(a) as render from public.avisos a where a.clave_idem = $1`,
      [`tienda_reemb_anulado:${inc.id}`],
    );
    const texto = PLANTILLAS.tienda_reembolso_por_transferir(f.render, "https://saskesitashop.com.mx").parrafos.join(" ");
    expect(texto).toContain(`Se anuló el reembolso de ${pesos(400)}`);
    expect(texto).toContain("se revirtió la pena de su preventa");
    expect(texto).toContain("No lo transfieras.");
    const bolsa = await bolsaCuadra(x.p.id);
    expect(bolsa, JSON.stringify(bolsa)).toMatchObject({ ok: true, kp: 0 });
    expect(bolsa.bp).toBeGreaterThanOrEqual(0);
  }, 180_000);

  it("PI·3 · sin la pieza, lo recibido sigue ofrecido aparte y se devuelve todo una sola vez (bolsa en 0)", async () => {
    const x = await conPena({ incompleto: 100 });
    const [inc] = vivas(await compensacionesDe(x.p.id)).filter((c) => c.causa === "pago_incompleto");
    await otroLaAparta(x.p.varianteIds[0]);

    const r = datos<Resultado>(await plazoNuevo(jefa, x.p.id));

    expect(r).toMatchObject({ resultado: "devuelto", monto: 500 });
    expect((await compensacionesDe(x.p.id)).find((c) => c.id === inc.id)?.estado).toBe("esperando_eleccion");
    expect(await bitacora(x.p.id, "ANULAR_RECIBIDO")).toEqual([]);
    const bolsa = await bolsaCuadra(x.p.id);
    expect(bolsa, JSON.stringify(bolsa)).toMatchObject({ ok: true, bp: 0 });
  }, 180_000);

  it("PI·4 · ya devuelto sin pena, llega tarde otra ronda incompleta: lo nuevo se le ofrece (ya no se retiene nada)", async () => {
    const x = await conPena({ incompleto: 100 });
    const [inc] = vivas(await compensacionesDe(x.p.id)).filter((c) => c.causa === "pago_incompleto");
    await otroLaAparta(x.p.varianteIds[0]);
    expect(datos<Resultado>(await plazoNuevo(jefa, x.p.id))).toMatchObject({ resultado: "devuelto", monto: 500 });

    // Manda otra transferencia, ya tarde: entra como tardía y se rechaza porque todavía faltan $50.
    expect((await adjuntar(x.pago, fechaCentro(0))).pena).toMatchObject({ resultado: "tardio" });
    await decidir(x.pago, { rechazar: 50 });

    // _compensar_recibido: con el pedido cancelado, su tope ya no resta como retenido el anticipo devuelto.
    expect((await compensacionesDe(x.p.id)).find((c) => c.id === inc.id)).toMatchObject({
      estado: "esperando_eleccion",
      monto_de_pago: 450,
    });
    const bolsa = await bolsaCuadra(x.p.id);
    expect(bolsa, JSON.stringify(bolsa)).toMatchObject({ ok: true, bp: 0 });
  }, 180_000);

  it("PI·5 · lo que llegó del saldo ya se le transfirió de vuelta: el plazo nuevo no revierte la pena y devuelve lo adelantado", async () => {
    const x = await conPena({ incompleto: 100 });
    const [inc] = vivas(await compensacionesDe(x.p.id)).filter((c) => c.causa === "pago_incompleto");
    await porTransferir(inc.id);
    await sql("update public.compensaciones set disponible_desde = now() - interval '1 minute' where id = $1", [inc.id]);
    datos(await jefa.sb.rpc("marcar_compensacion_transferida", { p_id: inc.id, p_referencia: "SPEI-PV06-5", p_ruta: null }));
    const v = x.p.varianteIds[0];
    expect(await inventarioDe(v), "la pieza sigue").toEqual({ stock_actual: 1, stock_reservado: 0 });

    const r = datos<Resultado>(await plazoNuevo(jefa, x.p.id));

    // Revertir pediría «faltan $100» cuando ya se le devolvieron los $400 (aprobar_revision: RECIBIDO_YA_DEVUELTO).
    expect(r).toMatchObject({ ok: true, resultado: "devuelto", monto: 500 });
    // B6 T10 (8): la pieza seguía; no se revisó el inventario.
    expect(r).toMatchObject({ sin_pieza: false, motivo: "recibido_devuelto" });
    expect((await pedidoDe(x.p.id)).estado).toBe("cancelado");
    expect((await compensacionesDe(x.p.id)).find((c) => c.id === inc.id)?.estado).toBe("transferido");
    expect(await bitacora(x.p.id, "ANULAR_RECIBIDO")).toEqual([]);
    expect(await inventarioDe(v)).toEqual({ stock_actual: 1, stock_reservado: 0 });
    const bolsa = await bolsaCuadra(x.p.id);
    expect(bolsa, JSON.stringify(bolsa)).toMatchObject({ ok: true, bp: 0 });
  }, 180_000);

  // ── Mixto: lo devuelto sin pena ya no cuenta como retenido (revisión de T7) ──

  it.each([
    ["todo_lo_adelantado", 500],
    ["anticipo_minimo", 700],
  ] as const)(
    "M·1 · mixto con la pena y sin la pieza (tope %s): tras devolver lo adelantado, cancelar devuelve lo de existencia y el envío",
    async (tope, anticipo) => {
      const x = await conPena({ tope, renglones: [{ precio: 300 }, { precio: 1000, preventa: true, stock: 1, anticipo }] });
      expect((await pedidoDe(x.p.id)).estado, "lo de existencia sigue: el pedido queda pagado").toBe("pagado");
      const [{ envio }] = await sql<{ envio: string }>("select envio_costo as envio from public.pedidos where id = $1", [
        x.p.id,
      ]);
      const antes = await bolsaCaida(x.p.id);
      expect(antes.bp, "con la pena, una caída devuelve lo de existencia y el envío").toBe(300 + Number(envio));
      await otroLaAparta(x.p.varianteIds[1]);

      const r = datos<Resultado>(await plazoNuevo(jefa, x.p.id));
      expect(r).toMatchObject({ resultado: "devuelto", monto: 500 });

      // (a) El anticipo ya se ofreció aparte (Kp): no se vuelve a restar como retenido.
      const b = await bolsaCuadra(x.p.id);
      const caida = await bolsaCaida(x.p.id);
      expect(caida.bp, JSON.stringify({ antes, caida, b })).toBe(b.r - b.kp);
      expect(caida.bp).toBe(antes.bp);

      // (b) La tienda cancela por un error suyo: se le ofrece lo de existencia y el envío.
      const c = datos<{ ok: boolean; compensacion_id: string | null }>(
        await jefa.sb.rpc("cancelar_pedido_panel", {
          p_pedido_id: x.p.id,
          p_motivo: "error_inventario",
          p_destino: "ofrecer_eleccion",
          p_constancia: null,
          p_nota_interna: null,
        }),
      );
      expect(c.compensacion_id, "cancelar por culpa de la tienda devuelve lo de existencia y el envío").not.toBeNull();
      const comp = (await compensacionesDe(x.p.id)).find((k) => k.id === c.compensacion_id);
      expect(comp!.monto_de_pago + comp!.monto_de_saldo).toBe(antes.bp);
      const fin = await bolsaCuadra(x.p.id);
      expect(fin, JSON.stringify(fin)).toMatchObject({ ok: true, bp: 0 });
    },
    240_000,
  );

  // ── El panel ya lo adjuntó como tardío (revisión de T7) ──────────────────────

  it("T·1 · entró como tardío: con la ronda en revisión pide decidirla; rechazada, el plazo nuevo revierte la pena", async () => {
    const x = await conPena();
    const v = x.p.varianteIds[0];
    expect((await adjuntar(x.pago, fechaCentro(0))).pena).toMatchObject({ revertida: false, resultado: "tardio" });
    expect((await pedidoDe(x.p.id)).estado).toBe("cancelado");
    expect(codigoDe(await plazoNuevo(jefa, x.p.id))).toBe("COMPROBANTE_EN_REVISION");
    await decidir(x.pago, { rechazar: null });

    const r = datos<Resultado>(await plazoNuevo(jefa, x.p.id));

    expect(r).toMatchObject({ ok: true, resultado: "plazo_nuevo", revertida: true });
    expect((await pedidoDe(x.p.id)).estado).toBe("preventa_anticipo");
    const [g] = await sql<{ cerrado_en: Date | null; cerrado_motivo: string | null; vence_en: Date }>(
      "select cerrado_en, cerrado_motivo, vence_en from public.pagos where id = $1",
      [x.pago],
    );
    expect(g).toMatchObject({ cerrado_en: null, cerrado_motivo: null });
    expect(g.vence_en.getTime()).toBe(new Date(r.vence_en!).getTime());
    expect(await inventarioDe(v)).toEqual({ stock_actual: 1, stock_reservado: 1 });
    expect(vivas(await compensacionesDe(x.p.id))).toEqual([]);
    expect((await bolsaCuadra(x.p.id)).ok).toBe(true);
  }, 180_000);

  it("T·2 · entró como tardío y se registró y compensó: el plazo nuevo devuelve además lo adelantado, una vez", async () => {
    const x = await conPena();
    await adjuntar(x.pago, fechaCentro(0));
    const monto = await montoDe(x.pago);
    const rc = (await decidir(x.pago, { aprobar: "registrar_y_compensar", monto, fecha: fechaCentro(0) })) as {
      compensacion_id: string;
      causa: string;
    };
    expect(rc.causa).toBe("pago_tardio");
    expect(codigoDe(await plazoNuevo(jefa, x.p.id, "falla_nuestra", "x"))).toBe("MOTIVO_INVALIDO");

    const r = datos<Resultado>(await plazoNuevo(jefa, x.p.id));

    expect(r).toMatchObject({ ok: true, resultado: "devuelto", monto: await anticipoDe(x.p.id) });
    // B6 T10 (8): el saldo ya se registró con «registrar y compensar»; no se revisó el inventario.
    expect(r).toMatchObject({ sin_pieza: false, motivo: "saldo_registrado" });
    expect((await pedidoDe(x.p.id)).estado).toBe("cancelado");
    expect((await compensacionesDe(x.p.id)).find((c) => c.id === rc.compensacion_id)?.monto_de_pago).toBe(monto);
    const bolsa = await bolsaCuadra(x.p.id);
    expect(bolsa, JSON.stringify(bolsa)).toMatchObject({ ok: true, bp: 0 });
    expect(datos<Resultado>(await plazoNuevo(jefa, x.p.id))).toEqual({ ok: true, ya_aplicado: true });
  }, 180_000);

  // ── B5 T8 · lo que leen la clienta y el panel ───────────────────────────────

  /**
   * El pedido como lo lee el detalle del panel: obtenerPedido, más la bitácora y la regla del
   * vencimiento que trae cargarExtrasPedido con la sesión de la administradora.
   */
  async function comoElPanel(pedidoId: string) {
    const [pd] = await sql<{ estado: string; cancelado_origen: string | null }>(
      "select estado, cancelado_origen from public.pedidos where id = $1",
      [pedidoId],
    );
    const pedido_items = await sql<{ es_preventa: boolean; cancelacion_causa: string | null }>(
      "select es_preventa, cancelacion_causa from public.pedido_items where pedido_id = $1",
      [pedidoId],
    );
    const pagos = await sql<{
      id: string;
      concepto: string;
      estado: string;
      creado_en: string;
      vence_en: string | null;
      cerrado_en: string | null;
      cerrado_motivo: string | null;
    }>(
      `select id::text, concepto, estado, creado_en::text, vence_en::text, cerrado_en::text, cerrado_motivo
         from public.pagos where pedido_id = $1`,
      [pedidoId],
    );
    const extras = await cargarExtrasPedido(jefa.sb, pedidoId, pagos.map((g) => g.id));
    expect(extras, "el detalle carga sus extras").not.toBeNull();
    return casoPlazoNuevo({ ...pd, pedido_items, pagos }, extras!.sinPenaPreventa, extras!.reglaVencimiento);
  }

  /**
   * El correo del aviso con esa clave: el render de la BD, más lo que agrega el trabajador (lo que
   * falta y la bandera «sin pena» del recordatorio).
   */
  async function correo(clave: string) {
    const [f] = await sql<{ render: Render }>(
      "select public._render_aviso(a) as render from public.avisos a where a.clave_idem = $1",
      [clave],
    );
    const r = await conSinPena(admin(), await conFaltante(admin(), f.render));
    return { r, c: PLANTILLAS[r.tipo as keyof typeof PLANTILLAS](r, "https://saskesitashop.com.mx") };
  }

  // B7-ter T1 (1; [1]): mantenimiento_diario borra el aviso del vencimiento a los 180 días. El panel saca la
  // regla aplicada con el mismo respaldo que _regla_vencida_aplicada (0047 §9): sin el aviso, sigue
  // ofreciendo «Dar plazo nuevo» después de la pena, como lo acepta la base.
  it("sin el aviso del vencimiento (purgado), el panel sigue ofreciendo el plazo nuevo después de la pena", async () => {
    const x = await conPena({});
    await sql("delete from public.avisos where clave_idem = $1", [`vencida:${x.p.id}`]);
    expect(await comoElPanel(x.p.id)).toEqual({ conPena: true });
    expect(datos<Resultado>(await plazoNuevo(jefa, x.p.id))).toMatchObject({ resultado: "plazo_nuevo", revertida: true });
  });

  it("T8·1 · con la pieza: el panel ofrece el botón antes y después de la pena, y el correo pide solo lo que falta", async () => {
    const x = await conPena({ incompleto: 100 });
    expect(await comoElPanel(x.p.id), "después de la pena").toEqual({ conPena: true });

    const r = datos<Resultado>(await plazoNuevo(jefa, x.p.id));
    expect(r).toMatchObject({ resultado: "plazo_nuevo", revertida: true });
    expect(await comoElPanel(x.p.id), "ya revertida: de nuevo antes de la pena").toEqual({ conPena: false });

    const { r: render, c } = await correo(`plazo_nuevo:${x.pago}:${epoch(r.vence_en!)}`);
    expect(render.faltante_vigente).toBe(100);
    expect(c.asunto).toMatch(/^Te damos un plazo nuevo para tu preventa · /);
    const texto = c.parrafos.join(" ");
    expect(texto).toContain("no aplicamos la pena y te damos un plazo nuevo (cláusula 6.9)");
    expect(texto).toContain(`para pagar los ${pesos(100)} que faltan de tu saldo o cancelar`);
    if (render.datos_bancarios) expect(texto).toContain(`Paga ${pesos(100)} a:`);
    expect(texto).not.toContain(pesos(await montoDe(x.pago)));
  }, 180_000);

  it("T8·2 · sin la pieza: el correo empieza con «No aplicamos la pena…» y el panel ya no ofrece el botón", async () => {
    const x = await conPena();
    await otroLaAparta(x.p.varianteIds[0]);

    const r = datos<Resultado>(await plazoNuevo(jefa, x.p.id));
    expect(r).toMatchObject({ resultado: "devuelto" });

    const { c } = await correo(`comp_of:${r.compensacion_id}`);
    expect(c.parrafos[0]).toBe(
      "No aplicamos la pena de tu preventa (cláusula 6.9): te devolvemos todo lo que adelantaste por ella.",
    );
    expect(c.parrafos.join(" ")).not.toContain("no se liquidó a tiempo");
    expect(await comoElPanel(x.p.id), "ya se le ofreció devolver lo adelantado").toBeNull();

    // El recordatorio de los 7 días, como lo encola programar_recordatorios (solo compensacion_id):
    // no contradice al primer correo.
    const clave = `comp_rec:${r.compensacion_id}:7`;
    await sql(
      `select public._encolar_aviso($1, 'compensacion_recordatorio', 'clienta',
                jsonb_build_object('compensacion_id', $2::uuid), $3, now() + interval '7 days')`,
      [x.p.id, r.compensacion_id, clave],
    );
    const rec = await correo(clave);
    expect(rec.c.asunto).toMatch(/^Todavía no eliges cómo recibir tu dinero · /);
    expect(rec.c.parrafos[0]).toBe(
      "No aplicamos la pena de tu preventa (cláusula 6.9): te devolvemos todo lo que adelantaste por ella.",
    );
    expect(rec.c.parrafos.join(" ")).not.toContain("no se liquidó a tiempo");
  }, 180_000);

  it("T8·3 · con la regla «saldo a favor» no hubo pena: el panel no ofrece el botón (la RPC daría SIN_PENA)", async () => {
    const x = await conPena({ regla: "saldo_a_favor" });
    expect(await comoElPanel(x.p.id)).toBeNull();
    expect(codigoDe(await plazoNuevo(jefa, x.p.id))).toBe("SIN_PENA");
  }, 180_000);
});
