/**
 * 3e · A.2 reclamaciones defecto / paqueteria con compensación manual (tope Bp).
 * B4 T8 (0048 §5.4): registrar_bonificacion se borró; la bonificación aparte
 * (registrar_bonificacion_pedido) se prueba en bonificacion-aparte.test.ts.
 * Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { asegurarConfig, limpiarTodo } from "../helpers/siembra";
import {
  codigoDe,
  compensacionesDe,
  datos,
  idDeDevolucion,
  entregar,
  enviar,
  i7Rotos,
  pagar,
  pedidoDe,
  // Los reclamos se fechan horas o días atrás: la compra fue antes (B7-ter T1, D-a).
  pedirDeHaceUnMes as pedir,
  sql,
  tiposDeAviso,
  type PedidoPrueba,
} from "../helpers/compensaciones";

const HAY_DB = credencialesPresentes();
const DB = admin();
const CLABE = "012180001234567899";

describe.skipIf(!HAY_DB)("Compensación manual de reclamaciones (0036 §E11)", () => {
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

  it("reclamación por defecto: compensación manual ligada a la devolución, con su fecha de reclamo", async () => {
    const p = await pedir([{ precio: 300 }, { precio: 200 }]);
    await pagar(jefa, p.pagoId);
    await enviar(p.id);
    await entregar(p.id);
    const reclamado = new Date(Date.now() - 2 * 86_400_000).toISOString();
    const dev = idDeDevolucion(await jefa.sb.rpc("registrar_devolucion_panel", {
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

  // Revisión de B7-ter T1 (4; D-a): la hora del reclamo no puede ser anterior a la compra (error de captura).
  it("la hora del reclamo anterior a la compra → FECHA_ANTERIOR_AL_PEDIDO, sin rastro", async () => {
    const p = await pedir([{ precio: 300 }]);
    await pagar(jefa, p.pagoId);
    await enviar(p.id);
    await entregar(p.id);
    const [{ creado }] = await sql<{ creado: Date }>("select creado_en as creado from public.pedidos where id = $1", [p.id]);
    const antes = new Date(Math.floor(creado.getTime() / 60_000) * 60_000 - 1000).toISOString();
    expect(codigoDe(await manual(p, { reclamado: antes }))).toBe("FECHA_ANTERIOR_AL_PEDIDO");
    expect(await compensacionesDe(p.id)).toEqual([]);
    expect(datos<string>(await manual(p, { reclamado: creado.toISOString() }))).toMatch(
      /^[0-9a-f-]{36}$/,
    );
  });

  it("paquete perdido antes de llegar: causa paqueteria", async () => {
    const p = await pedir([{ precio: 300 }]);
    await pagar(jefa, p.pagoId);
    await enviar(p.id);
    const dev = idDeDevolucion(await jefa.sb.rpc("registrar_devolucion_panel", {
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
      idDeDevolucion(await jefa.sb.rpc("registrar_devolucion_panel", {
        p_pedido_id: q.id, p_tipo: tipo, p_origen: "correo",
        p_avisado_en: new Date(Date.now() - haceHoras * 3600_000).toISOString(),
        p_item_ids: null, p_nota: "Aviso por correo (prueba)",
      }));
    const estadoDe = async (id: string) =>
      (await sql<{ estado: string }>("select estado from public.devoluciones where id = $1", [id]))[0].estado;

    const revocacion_ = await devolucion(p, "revocacion", 1);
    const ajena = await devolucion(otro, "defecto", 2);
    const rechazada = await devolucion(p, "defecto", 3);
    datos(await jefa.sb.rpc("rechazar_devolucion", { p_devolucion_id: rechazada, p_motivo: "no_procede", p_nota: "Venía usada (prueba)" }));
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
