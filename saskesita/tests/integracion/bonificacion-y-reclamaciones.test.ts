/**
 * 3e · A.4 bonificación (fuera de la bolsa) y A.2 reclamaciones defecto /
 * paqueteria con compensación manual (tope Bp).
 * Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { asegurarConfig, limpiarTodo } from "../helpers/siembra";
import {
  codigoCancelacion,
  codigoDe,
  compensacionesDe,
  datos,
  entregar,
  enviar,
  i7Rotos,
  pagar,
  pedidoDe,
  pedir,
  sql,
  tiposDeAviso,
  type Comp,
  type PedidoPrueba,
} from "../helpers/compensaciones";

const HAY_DB = credencialesPresentes();
const DB = admin();
const CLABE = "012180001234567899";

describe.skipIf(!HAY_DB)("Bonificación y compensación manual (0036 §E11)", () => {
  let jefa: UsuarioPrueba;
  let auxiliar: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
    auxiliar = await crearAdmin("auxiliar");
  }, 120_000);
  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  async function revocacion(): Promise<{ p: PedidoPrueba; c: Comp }> {
    const p = await pedir([{ precio: 400 }]);
    await pagar(jefa, p.pagoId);
    const { codigo } = await codigoCancelacion(p);
    datos(await DB.rpc("cancelar_por_clienta", {
      p_numero: p.numero, p_token: p.token, p_auth_uid: null, p_codigo: codigo, p_item_ids: null,
    }));
    const [c] = await compensacionesDe(p.id);
    return { p, c };
  }

  const bonificar = (quien: UsuarioPrueba, id: string, monto: number, nota = "La clienta la pidió por WhatsApp") =>
    quien.sb.rpc("registrar_bonificacion", { p_compensacion_id: id, p_monto: monto, p_nota: nota });

  const reembolsoPorWhatsApp = (id: string) =>
    jefa.sb.rpc("registrar_eleccion_compensacion", {
      p_id: id, p_opcion: "reembolso", p_clabe: CLABE, p_titular: "Ana Pérez López", p_banco: "BBVA",
      p_telefono_coincide: true, p_nota: "Pidió reembolso por WhatsApp",
    });

  const manual = (
    p: Pick<PedidoPrueba, "id">,
    o: {
      causa?: string;
      monto?: number;
      opciones?: string[];
      reclamado?: string | null;
      devolucion?: string | null;
      quien?: UsuarioPrueba;
      nota?: string;
    } = {},
  ) =>
    (o.quien ?? jefa).sb.rpc("registrar_compensacion_manual", {
      p_pedido_id: p.id,
      p_causa: o.causa ?? "defecto",
      p_monto_de_pago: o.monto ?? 150,
      p_opciones: o.opciones ?? ["reembolso", "credito"],
      p_nota: o.nota ?? "Pieza dañada; mandó fotos por WhatsApp",
      p_reclamado_en: o.reclamado === undefined ? new Date(Date.now() - 86_400_000).toISOString() : o.reclamado,
      p_devolucion_id: o.devolucion ?? null,
    });

  it("la bonificación va fuera de la bolsa: no dispara BOLSA_EXCEDIDA y se suma al reembolso", async () => {
    const { p, c } = await revocacion();
    expect(datos<{ monto_bonificacion: number }>(await bonificar(jefa, c.id, 50)).monto_bonificacion).toBe(50);
    datos(await reembolsoPorWhatsApp(c.id));
    const [d] = await compensacionesDe(p.id);
    expect(d.monto_transferir).toBe(c.monto_de_pago + 50);
    expect(await i7Rotos()).toEqual([]);
  });

  it("en por transferir sube lo que hay que transferir; ya transferida queda como segunda transferencia", async () => {
    const { p, c } = await revocacion();
    datos(await reembolsoPorWhatsApp(c.id));
    datos(await bonificar(jefa, c.id, 30));
    expect((await compensacionesDe(p.id))[0].monto_transferir).toBe(c.monto_de_pago + 30);

    await sql("update public.compensaciones set disponible_desde = now() - interval '1 minute' where id = $1", [c.id]);
    datos(await jefa.sb.rpc("marcar_compensacion_transferida", {
      p_id: c.id, p_referencia: "SPEI-1", p_ruta: null, p_medio: "transferencia",
      p_entregado_en: null, p_punto_entrega: null, p_nota: null,
    }));
    datos(await bonificar(jefa, c.id, 20, "Transferí la bonificación aparte, SPEI-2"));
    const [d] = await compensacionesDe(p.id);
    expect(d).toMatchObject({ estado: "transferido", monto_bonificacion: 50, monto_transferir: c.monto_de_pago + 50 });
    expect(d.nota).toContain("transferida aparte");
    expect(await i7Rotos()).toEqual([]);
  });

  it("en saldo a favor la bonificación se suma después del bono, y el bono va solo sobre V", async () => {
    const u = await crearUsuario();
    const p = await pedir([{ precio: 1000, preventa: true }], { clienta: u });
    await pagar(jefa, p.pagoId);
    const [{ id }] = await sql<{ id: string }>(
      `select public._crear_compensacion($1, 'retraso', array['reembolso','credito','esperar'],
              500, 0, null, array[$2::uuid]) as id`,
      [p.id, p.itemIds[0]],
    );
    await sql("update public.compensaciones set bono_pct = 10 where id = $1", [id]);
    datos(await bonificar(jefa, id, 20));

    datos(await DB.rpc("elegir_compensacion", {
      p_numero: p.numero, p_token: null, p_auth_uid: u.userId, p_compensacion_id: id, p_opcion: "credito",
      p_codigo: null, p_clabe: null, p_titular: null, p_banco: null,
    }));

    const d = (await compensacionesDe(p.id)).find((x) => x.id === id)!;
    expect(d.monto_credito).toBe(570);
  });

  it("validaciones: monto, nota, estado y rol", async () => {
    const { c } = await revocacion();
    expect(codigoDe(await bonificar(jefa, c.id, 0))).toBe("MONTO_INSUFICIENTE");
    expect(codigoDe(await bonificar(jefa, c.id, 10, "ok"))).toBe("CONSTANCIA_REQUERIDA");
    expect(codigoDe(await bonificar(auxiliar, c.id, 10))).toBe("ROL_INSUFICIENTE");
    datos(await jefa.sb.rpc("cancelar_compensacion", { p_id: c.id, p_nota: "Se canceló (prueba)" }));
    expect(codigoDe(await bonificar(jefa, c.id, 10))).toBe("OPCION_NO_DISPONIBLE");
  });

  it("reclamación por defecto: compensación manual ligada a la devolución, con su fecha de reclamo", async () => {
    const p = await pedir([{ precio: 300 }, { precio: 200 }]);
    await pagar(jefa, p.pagoId);
    await enviar(p.id);
    await entregar(p.id);
    const reclamado = new Date(Date.now() - 2 * 86_400_000).toISOString();
    const dev = datos<string>(await jefa.sb.rpc("registrar_devolucion_panel", {
      p_pedido_id: p.id, p_tipo: "defecto", p_origen: "whatsapp", p_avisado_en: reclamado,
      p_item_ids: [p.itemIds[0]], p_nota: "Llegó rota; 3 fotos",
    }));

    const id = datos<string>(await manual(p, { reclamado, devolucion: dev }));

    const [c] = await compensacionesDe(p.id);
    expect(c).toMatchObject({ id, causa: "defecto", estado: "esperando_eleccion", monto_de_pago: 150, devolucion_id: dev });
    expect(new Date(c.reclamado_en!).toISOString()).toBe(reclamado);
    const [d] = await sql<{ estado: string; compensacion_id: string }>(
      "select estado, compensacion_id from public.devoluciones where id = $1",
      [dev],
    );
    expect(d).toEqual({ estado: "compensada", compensacion_id: id });
    expect(await tiposDeAviso(p.id)).toContain("compensacion_ofrecida");
    expect((await pedidoDe(p.id)).estado).toBe("entregado");
  });

  it("paquete perdido antes de llegar: causa paqueteria", async () => {
    const p = await pedir([{ precio: 300 }]);
    await pagar(jefa, p.pagoId);
    await enviar(p.id);
    const dev = datos<string>(await jefa.sb.rpc("registrar_devolucion_panel", {
      p_pedido_id: p.id, p_tipo: "paquete_perdido", p_origen: "correo",
      p_avisado_en: new Date(Date.now() - 3600_000).toISOString(), p_item_ids: null, p_nota: "La guía dice extraviado",
    }));
    datos(await manual(p, { causa: "paqueteria", monto: 300, devolucion: dev }));
    expect((await compensacionesDe(p.id)).map((c) => c.causa)).toEqual(["paqueteria"]);
  });

  it("tope Bp: no se compensa más de lo recibido", async () => {
    const p = await pedir([{ precio: 300 }]);
    await pagar(jefa, p.pagoId);
    const total = (await pedidoDe(p.id)).total;
    expect(codigoDe(await manual(p, { monto: total + 1 }))).toBe("BOLSA_EXCEDIDA");
    datos(await manual(p, { monto: total }));
    expect(codigoDe(await manual(p, { monto: 1 }))).toBe("BOLSA_EXCEDIDA");
    expect(await i7Rotos()).toEqual([]);
  });

  it("validaciones de la manual", async () => {
    const p = await pedir([{ precio: 300 }]);
    await pagar(jefa, p.pagoId);
    expect(codigoDe(await manual(p, { reclamado: null }))).toBe("AVISO_FUTURO");
    expect(codigoDe(await manual(p, { opciones: ["efectivo"] }))).toBe("OPCION_NO_DISPONIBLE");
    expect(codigoDe(await manual(p, { causa: "revocacion" }))).toBe("MOTIVO_INVALIDO");
    expect(codigoDe(await manual(p, { monto: 0 }))).toBe("MONTO_INSUFICIENTE");
    expect(await compensacionesDe(p.id)).toEqual([]);
  });

  // ── Añadidas en la tarea 11, sobre lo que el brief no cubría ──────────────────

  /** Invitada que canceló y eligió saldo a favor: queda credito_pendiente_cuenta. */
  async function pendienteDeCuenta(): Promise<{ p: PedidoPrueba; c: Comp }> {
    const { p, c } = await revocacion();
    const k = datos<{ codigo: string }>(await DB.rpc("solicitar_codigo_confirmacion", {
      p_numero: p.numero, p_token: p.token, p_auth_uid: null, p_compensacion_id: c.id, p_opcion: "credito", p_clabe: null,
    }));
    datos(await DB.rpc("elegir_compensacion", {
      p_numero: p.numero, p_token: p.token, p_auth_uid: null, p_compensacion_id: c.id, p_opcion: "credito",
      p_codigo: k.codigo, p_clabe: null, p_titular: null, p_banco: null,
    }));
    const [d] = await compensacionesDe(p.id);
    expect(d.estado).toBe("credito_pendiente_cuenta");
    return { p, c: d };
  }

  it("saldo a favor pendiente de cuenta: la bonificación sube el monto fijado y es lo que reclama al crear su cuenta", async () => {
    const { p, c } = await pendienteDeCuenta();
    expect(c.monto_credito).toBe(c.monto_de_pago);

    datos(await bonificar(jefa, c.id, 40));
    const [d] = await compensacionesDe(p.id);
    expect(d).toMatchObject({
      estado: "credito_pendiente_cuenta",
      monto_bonificacion: 40,
      monto_credito: c.monto_de_pago + 40,
    });

    const u = await crearUsuario();
    const codigo = datos<{ codigo: string }>(await DB.rpc("solicitar_codigo_confirmacion", {
      p_numero: p.numero, p_token: p.token, p_auth_uid: u.userId, p_compensacion_id: c.id, p_opcion: "credito", p_clabe: null,
    })).codigo;
    const r = datos<{ saldo_id: string; monto: number }>(await DB.rpc("reclamar_credito_pendiente", {
      p_auth_uid: u.userId, p_compensacion_id: c.id, p_codigo: codigo,
    }));
    expect(Number(r.monto)).toBe(c.monto_de_pago + 40);
    const [s] = await sql<{ monto: string }>("select monto from public.saldos_a_favor where id = $1", [r.saldo_id]);
    expect(Number(s.monto)).toBe(c.monto_de_pago + 40);
    expect(await i7Rotos()).toEqual([]);
  });

  it("saldo a favor ya emitido: la bonificación se rechaza sin tocar nada (el saldo ya salió)", async () => {
    const u = await crearUsuario();
    const p = await pedir([{ precio: 400 }], { clienta: u });
    await pagar(jefa, p.pagoId);
    datos(await DB.rpc("cancelar_por_clienta", {
      p_numero: p.numero, p_token: null, p_auth_uid: u.userId, p_codigo: null, p_item_ids: null,
    }));
    const [c] = await compensacionesDe(p.id);
    datos(await DB.rpc("elegir_compensacion", {
      p_numero: p.numero, p_token: null, p_auth_uid: u.userId, p_compensacion_id: c.id, p_opcion: "credito",
      p_codigo: null, p_clabe: null, p_titular: null, p_banco: null,
    }));
    expect((await compensacionesDe(p.id))[0].estado).toBe("credito_emitido");

    expect(codigoDe(await bonificar(jefa, c.id, 25))).toBe("OPCION_NO_DISPONIBLE");
    expect((await compensacionesDe(p.id))[0]).toMatchObject({ monto_bonificacion: 0, nota: c.nota });
  });

  it("la bonificación puede pasar de lo recibido: Bp no se mueve, ya transferida sigue sana y I7 también", async () => {
    const { p, c } = await revocacion();
    const bp = async () =>
      Number((await sql<{ bp: string }>("select bp from public._bolsa($1)", [p.id]))[0].bp);
    const antes = await bp();

    datos(await bonificar(jefa, c.id, 1000));
    datos(await reembolsoPorWhatsApp(c.id));
    await sql("update public.compensaciones set disponible_desde = now() - interval '1 minute' where id = $1", [c.id]);
    datos(await jefa.sb.rpc("marcar_compensacion_transferida", {
      p_id: c.id, p_referencia: "SPEI-9", p_ruta: null, p_medio: "transferencia",
      p_entregado_en: null, p_punto_entrega: null, p_nota: null,
    }));

    expect((await compensacionesDe(p.id))[0]).toMatchObject({
      estado: "transferido",
      monto_bonificacion: 1000,
      monto_transferir: c.monto_de_pago + 1000,
    });
    expect(await bp()).toBe(antes);
    expect(await i7Rotos()).toEqual([]);
  });

  it("la bonificación y la elección de la dueña a la vez (5 veces): sin interbloqueo y se transfiere base + bonificación", async () => {
    for (let i = 0; i < 5; i++) {
      const { p, c } = await revocacion();
      const [b, e] = await Promise.all([bonificar(jefa, c.id, 50), reembolsoPorWhatsApp(c.id)]);
      expect(codigoDe(b), `bonificación #${i}`).toBeUndefined();
      expect(codigoDe(e), `elección #${i}`).toBeUndefined();
      const [d] = await compensacionesDe(p.id);
      expect(d).toMatchObject({
        estado: "por_transferir",
        monto_bonificacion: 50,
        monto_transferir: c.monto_de_pago + 50,
      });
    }
    expect(await i7Rotos()).toEqual([]);
  });

  it("dos compensaciones manuales a la vez por todo lo recibido: pasa una y la otra es BOLSA_EXCEDIDA", async () => {
    const p = await pedir([{ precio: 300 }]);
    await pagar(jefa, p.pagoId);
    const total = (await pedidoDe(p.id)).total;

    const rs = await Promise.all([manual(p, { monto: total }), manual(p, { monto: total })]);

    expect(rs.map(codigoDe).filter(Boolean)).toEqual(["BOLSA_EXCEDIDA"]);
    expect(await compensacionesDe(p.id)).toHaveLength(1);
    expect(await i7Rotos()).toEqual([]);
  });

  it("manual: rol, constancia, aviso futuro y pedido inexistente; ninguna deja rastro", async () => {
    const p = await pedir([{ precio: 300 }]);
    await pagar(jefa, p.pagoId);
    const clienta = await crearUsuario();

    expect(codigoDe(await manual(p, { quien: auxiliar }))).toBe("ROL_INSUFICIENTE");
    expect(codigoDe(await manual(p, { quien: clienta }))).toBe("ROL_INSUFICIENTE");
    expect(codigoDe(await manual(p, { nota: "ok" }))).toBe("CONSTANCIA_REQUERIDA");
    expect(codigoDe(await manual(p, { reclamado: new Date(Date.now() + 86_400_000).toISOString() }))).toBe("AVISO_FUTURO");
    expect(codigoDe(await manual({ id: "00000000-0000-0000-0000-000000000001" }))).toBe("PEDIDO_INEXISTENTE");
    expect(await compensacionesDe(p.id)).toEqual([]);
    expect(await tiposDeAviso(p.id)).not.toContain("compensacion_ofrecida");
  });

  it("cancelación con pago de legado: sin fecha de reclamo y el pedido no se toca", async () => {
    const p = await pedir([{ precio: 300 }]);
    await pagar(jefa, p.pagoId);
    const antes = await pedidoDe(p.id);

    const id = datos<string>(await manual(p, { causa: "cancelacion_con_pago", reclamado: null, monto: 100 }));

    const [c] = await compensacionesDe(p.id);
    expect(c).toMatchObject({ id, causa: "cancelacion_con_pago", estado: "esperando_eleccion", reclamado_en: null, devolucion_id: null });
    expect(await pedidoDe(p.id)).toEqual(antes);
  });

  it("manual: la devolución tiene que ser una reclamación abierta de ese pedido", async () => {
    const p = await pedir([{ precio: 300 }, { precio: 200 }]);
    await pagar(jefa, p.pagoId);
    await enviar(p.id);
    const otro = await pedir([{ precio: 300 }]);
    await pagar(jefa, otro.pagoId);
    await enviar(otro.id);

    const devolucion = async (q: PedidoPrueba, tipo: string, haceHoras: number) =>
      datos<string>(await jefa.sb.rpc("registrar_devolucion_panel", {
        p_pedido_id: q.id, p_tipo: tipo, p_origen: "correo",
        p_avisado_en: new Date(Date.now() - haceHoras * 3600_000).toISOString(),
        p_item_ids: null, p_nota: "Aviso por correo (prueba)",
      }));
    const estadoDe = async (id: string) =>
      (await sql<{ estado: string }>("select estado from public.devoluciones where id = $1", [id]))[0].estado;

    const revocacion_ = await devolucion(p, "revocacion", 1);
    const ajena = await devolucion(otro, "defecto", 2);
    const rechazada = await devolucion(p, "defecto", 3);
    datos(await jefa.sb.rpc("rechazar_devolucion", { p_devolucion_id: rechazada, p_motivo: "pieza_usada", p_nota: "Venía usada (prueba)" }));
    const buena = await devolucion(p, "faltante", 4);

    expect(codigoDe(await manual(p, { devolucion: revocacion_ }))).toBe("OPCION_NO_DISPONIBLE");
    expect(codigoDe(await manual(p, { devolucion: ajena }))).toBe("OPCION_NO_DISPONIBLE");
    expect(codigoDe(await manual(p, { devolucion: rechazada }))).toBe("OPCION_NO_DISPONIBLE");
    expect(codigoDe(await manual(p, { devolucion: "00000000-0000-0000-0000-000000000002" }))).toBe("OPCION_NO_DISPONIBLE");
    expect(await compensacionesDe(p.id)).toEqual([]);

    datos(await manual(p, { devolucion: buena, monto: 100 }));
    expect(codigoDe(await manual(p, { devolucion: buena, monto: 100 }))).toBe("OPCION_NO_DISPONIBLE");
    expect(await compensacionesDe(p.id)).toHaveLength(1);
    expect([await estadoDe(buena), await estadoDe(revocacion_), await estadoDe(ajena)]).toEqual([
      "compensada", "solicitada", "solicitada",
    ]);
  });

  it("una compensación manual sigue el camino de las demás: reembolso por WhatsApp y saldo a favor con cuenta", async () => {
    const p = await pedir([{ precio: 300 }]);
    await pagar(jefa, p.pagoId);
    const id = datos<string>(await manual(p, { monto: 150 }));
    datos(await reembolsoPorWhatsApp(id));
    const [c] = await compensacionesDe(p.id);
    expect(c).toMatchObject({ estado: "por_transferir", monto_transferir: 150, opcion_elegida: "reembolso" });
    expect(c.transferir_antes_de).not.toBeNull();

    const u = await crearUsuario();
    const q = await pedir([{ precio: 300 }], { clienta: u });
    await pagar(jefa, q.pagoId);
    const id2 = datos<string>(await manual(q, { causa: "paqueteria", monto: 120, reclamado: new Date(Date.now() - 3600_000).toISOString() }));
    datos(await DB.rpc("elegir_compensacion", {
      p_numero: q.numero, p_token: null, p_auth_uid: u.userId, p_compensacion_id: id2, p_opcion: "credito",
      p_codigo: null, p_clabe: null, p_titular: null, p_banco: null,
    }));
    const [d] = await compensacionesDe(q.id);
    expect(d).toMatchObject({ estado: "credito_emitido", monto_credito: 120, bono_pct: 0 });
    const [s] = await sql<{ monto: string; cliente_id: string }>(
      "select monto, cliente_id from public.saldos_a_favor where id = $1", [d.saldo_id]);
    expect({ monto: Number(s.monto), cliente_id: s.cliente_id }).toEqual({ monto: 120, cliente_id: u.clienteId });
    expect(await i7Rotos()).toEqual([]);
  });
});
