/**
 * 3e · Lo que «Mi pedido» muestra de las compensaciones y de «Cancelar mi
 * compra» / «Quiero devolverlo» (mapa §3.8; spec §3.4 y A.2).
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
  conRonda,
  darSaldo,
  datos,
  entregar,
  enviar,
  pagar,
  pedidoDe,
  pedir,
  sql,
  type PedidoPrueba,
} from "../helpers/compensaciones";
import { atrasar } from "../helpers/preventas";

const HAY_DB = credencialesPresentes();
const DB = admin();

const CLAVES_COMP = [
  "bono_pct", "causa", "credito", "estado", "id", "monto_de_pago", "monto_de_saldo",
  "monto_transferir", "opciones", "reembolso_por", "requiere_codigo", "requiere_sesion", "sin_caducidad",
  // B5 T13 (9, revisión; 0049): lo que se le devolvió y cuándo («Te devolvimos $… el …»).
  "transferido_en",
  // B6 T10 (9; 0049): cómo se le devolvió («Te entregamos tu bonificación…» en efectivo).
  "medio_devolucion",
  // B7-quater T1 ([3]; 0049): la que devuelve el saldo de una preventa caída que llegó a tiempo.
  "saldo_a_tiempo",
].sort();

interface CompMiPedido {
  id: string;
  causa: string;
  monto_de_pago: number;
  monto_de_saldo: number;
  bono_pct: number;
  opciones: string[];
  estado: string;
  requiere_codigo: boolean;
  requiere_sesion: boolean;
  sin_caducidad: boolean;
  reembolso_por: string | null;
  /** B4-bis T17 (0048 §12): de cuánto sería el saldo a favor (`_credito_de`). */
  credito: number;
  /** B5 T13 (9, revisión; 0049): lo que se le devolvió y cuándo. */
  monto_transferir: number | null;
  transferido_en: string | null;
  /** B6 T10 (9; 0049): transferencia, efectivo o Mercado Pago; null antes de elegir. */
  medio_devolucion: string | null;
}

interface Cancelar {
  puede_cancelar: boolean;
  solo_preventa: boolean;
  existencia_enviada: boolean;
  cancelar_hasta: string | null;
  devolucion: null | {
    id: string;
    estado: string;
    devolver_hasta: string | null;
    enviar_antes_de: string | null;
  };
  /** B4 T10 (C/H8): lo de existencia de un mixto que espera la preventa; null en los demás. */
  devolver_existencia: null | { puede: boolean; devolver_hasta: string | null; entregada_en: string | null; item_ids: string[] };
  /** B4-bis T15: si un tardío todavía reactiva el pedido (_pedido_reactivable); false si no está cancelado por plazo. */
  reactivable: boolean;
}

const ms = (t: string | Date | null | undefined) => (t ? new Date(t).getTime() : null);

describe.skipIf(!HAY_DB)("mi_pedido · compensaciones y cancelar (0036 §E12)", () => {
  let jefa: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
  }, 120_000);
  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  async function leer(p: PedidoPrueba, u?: UsuarioPrueba) {
    return datos<{ compensaciones: CompMiPedido[]; cancelar: Cancelar; por_sesion: boolean }>(
      await DB.rpc("mi_pedido", {
        p_numero: p.numero,
        p_token: u ? null : p.token,
        p_auth_uid: u?.userId ?? null,
      }),
    );
  }

  const cancelarPorSesion = (p: PedidoPrueba, u: UsuarioPrueba, itemIds: string[] | null = null) =>
    DB.rpc("cancelar_por_clienta", {
      p_numero: p.numero, p_token: null, p_auth_uid: u.userId, p_codigo: null, p_item_ids: itemIds,
    });

  it("antes de pagar: se puede cancelar, sin fecha límite y sin compensaciones", async () => {
    const p = await pedir();
    const r = await leer(p);
    expect(r.compensaciones).toEqual([]);
    expect(r.cancelar).toEqual({
      puede_cancelar: true, solo_preventa: false, existencia_enviada: false, cancelar_hasta: null, devolucion: null,
      devolver_existencia: null,
      reactivable: false,
    });
  });

  it("pagado y cancelado: la revocación sale con sus 16 claves; pide código por enlace y no por sesión", async () => {
    const u = await crearUsuario();
    const p = await pedir([{ precio: 400 }], { clienta: u });
    await pagar(jefa, p.pagoId);
    const total = (await pedidoDe(p.id)).total;
    datos(await cancelarPorSesion(p, u));

    const conSesion = await leer(p, u);
    expect(conSesion.por_sesion).toBe(true);
    expect(conSesion.compensaciones).toHaveLength(1);
    const [c] = conSesion.compensaciones;
    expect(Object.keys(c).sort()).toEqual(CLAVES_COMP);
    expect(c).toMatchObject({
      causa: "revocacion",
      estado: "esperando_eleccion",
      monto_de_pago: total,
      monto_de_saldo: 0,
      bono_pct: 0,
      opciones: ["reembolso", "credito"],
      requiere_codigo: false,
      requiere_sesion: false,
      sin_caducidad: false,
      reembolso_por: "transferencia",
      credito: total,
    });
    expect(conSesion.cancelar).toEqual({
      puede_cancelar: false, solo_preventa: false, existencia_enviada: false, cancelar_hasta: null, devolucion: null,
      devolver_existencia: null,
      reactivable: false,
    });

    const porEnlace = await leer(p);
    expect(porEnlace.compensaciones[0].requiere_codigo).toBe(true);
  });

  // B5 T13 (9, revisión; FX-01/12): ya transferido, «Mi pedido» trae cuánto y cuándo se le devolvió
  // (antes no había de dónde decirlo: solo salía «Tu pedido está cancelado.»).
  it("ya transferido: trae monto_transferir y transferido_en; antes de elegir, los dos en null", async () => {
    const p = await pedir([{ precio: 400 }]);
    await pagar(jefa, p.pagoId);
    const total = (await pedidoDe(p.id)).total;
    const r = datos<{ compensacion_id: string }>(
      await jefa.sb.rpc("cancelar_pedido_panel", {
        p_pedido_id: p.id,
        p_motivo: "danada_antes_envio",
        p_destino: "ofrecer_eleccion",
      }),
    );
    const [antes] = (await leer(p)).compensaciones;
    expect(Object.keys(antes).sort()).toEqual(CLAVES_COMP);
    expect(antes).toMatchObject({
      estado: "esperando_eleccion",
      monto_transferir: null,
      transferido_en: null,
      medio_devolucion: null,
    });

    // Como si ya la hubiera elegido y la tienda la hubiera transferido (las columnas que fija
    // marcar_transferido).
    const [fila] = await sql<{ transferido_en: Date }>(
      `update public.compensaciones
          set estado = 'transferido', opcion_elegida = 'reembolso', monto_transferir = monto_de_pago,
              elegido_en = now(), elegido_por = 'clienta_enlace', transferido_en = now(), referencia = 'T13-FX01',
              medio_devolucion = 'efectivo'
        where id = $1
        returning transferido_en`,
      [r.compensacion_id],
    );
    const [despues] = (await leer(p)).compensaciones;
    expect(despues).toMatchObject({ estado: "transferido", monto_transferir: total, medio_devolucion: "efectivo" });
    expect(ms(despues.transferido_en)).toBe(ms(fila.transferido_en));
  });

  it("mixto: ofrece cancelar solo la preventa y no muestra propuestas ni compensaciones canceladas", async () => {
    const u = await crearUsuario();
    const p = await pedir([{ precio: 300 }, { precio: 1000, preventa: true }], { clienta: u });
    await pagar(jefa, p.pagoId);
    expect((await pedidoDe(p.id)).estado).toBe("preventa_anticipo");
    await sql(
      `select public._crear_compensacion($1, 'retraso', array['reembolso','credito','esperar'],
              100, 0, null, array[$2::uuid], 'propuesta')`,
      [p.id, p.itemIds[1]],
    );
    const manual = datos<string>(
      await jefa.sb.rpc("registrar_compensacion_manual", {
        p_pedido_id: p.id,
        p_causa: "cancelacion_con_pago",
        p_monto_de_pago: 50,
        p_opciones: ["reembolso", "credito"],
        p_nota: "Prueba de mi_pedido 3e",
      }),
    );
    datos(await jefa.sb.rpc("cancelar_compensacion", { p_id: manual, p_nota: "Duplicada por error (prueba)" }));
    expect((await compensacionesDe(p.id)).map((c) => c.estado).sort()).toEqual(["cancelada", "propuesta"]);

    const r = await leer(p, u);
    expect(r.compensaciones).toEqual([]);
    expect(r.cancelar).toEqual({
      puede_cancelar: true, solo_preventa: true, existencia_enviada: false, cancelar_hasta: null, devolucion: null,
      devolver_existencia: null,
      reactivable: false,
    });
  });

  it("decisión 7: con lo de existencia ya enviado, solo ofrece la preventa y avisa que ya salió", async () => {
    const u = await crearUsuario();
    const p = await pedir([{ precio: 300 }, { precio: 1000, preventa: true }], { clienta: u });
    await pagar(jefa, p.pagoId);
    await atrasar([p.itemIds[1]], 1);
    const cargo = datos<{ pago_id: string }>(
      await DB.rpc("pedir_envio_existencia", { p_numero: p.numero, p_token: p.token, p_auth_uid: null }),
    );
    await pagar(jefa, cargo.pago_id);
    datos(await jefa.sb.rpc("enviar_lo_de_existencia", { p_pedido_id: p.id, p_paqueteria: "estafeta", p_guia: "GUIA-3E" }));

    expect((await leer(p, u)).cancelar).toEqual({
      puede_cancelar: true, solo_preventa: true, existencia_enviada: true, cancelar_hasta: null, devolucion: null,
      // B4 T10 (C/H8): y ya puede devolver lo de existencia, sin fecha de entrega todavía.
      devolver_existencia: { puede: true, devolver_hasta: null, entregada_en: null, item_ids: [p.itemIds[0]] },
      reactivable: false,
    });

    // Cancelada la preventa, lo que queda es un pedido enviado: «Quiero devolverlo».
    datos(await cancelarPorSesion(p, u, [p.itemIds[1]]));
    const despues = (await leer(p, u)).cancelar;
    expect(despues).toMatchObject({ puede_cancelar: true, solo_preventa: false, existencia_enviada: true });
    expect(despues.devolver_existencia, "ya enviado, «Quiero devolverlo» es de todo el pedido").toBeNull();
  });

  it("decisión 7 con el saldo en revisión (por_validar): no ofrece cancelar, porque cancelar_por_clienta no deja ni el total ni solo la preventa", async () => {
    const u = await crearUsuario();
    const p = await pedir([{ precio: 300 }, { precio: 1000, preventa: true }], { clienta: u });
    await pagar(jefa, p.pagoId);
    await atrasar([p.itemIds[1]], 1);
    const cargo = datos<{ pago_id: string }>(
      await DB.rpc("pedir_envio_existencia", { p_numero: p.numero, p_token: p.token, p_auth_uid: null }),
    );
    await pagar(jefa, cargo.pago_id);
    datos(await jefa.sb.rpc("enviar_lo_de_existencia", { p_pedido_id: p.id, p_paqueteria: "estafeta", p_guia: "GUIA-3E" }));
    datos(await jefa.sb.rpc("registrar_llegada", { p_pedido_id: p.id, p_item_ids: null }));
    const { data: saldo } = await DB.from("pagos").select("id").eq("pedido_id", p.id).eq("concepto", "saldo").single();
    datos(await jefa.sb.rpc("iniciar_plazo_liquidacion", { p_pago_id: saldo!.id }));

    // Antes del comprobante del saldo, preventa_anticipo: sí se ofrece y el servidor sí deja cancelar la preventa.
    expect((await pedidoDe(p.id)).estado).toBe("preventa_anticipo");
    expect((await leer(p, u)).cancelar).toMatchObject({ puede_cancelar: true, solo_preventa: true, existencia_enviada: true });

    // La clienta sube el comprobante del saldo: _comprobantes_despues_insertar → por_validar.
    await conRonda(jefa, saldo!.id as string);
    expect((await pedidoDe(p.id)).estado).toBe("por_validar");

    expect(codigoDe(await cancelarPorSesion(p, u))).toBe("SOLO_PREVENTA_CANCELABLE");
    expect(codigoDe(await cancelarPorSesion(p, u, [p.itemIds[1]]))).toBe("SOLO_PREVENTA_CANCELABLE");
    expect((await leer(p, u)).cancelar).toMatchObject({ puede_cancelar: false, solo_preventa: false, existencia_enviada: true });
  });

  it("invitada con saldo a favor pendiente de cuenta: pide sesión y código", async () => {
    const p = await pedir([{ precio: 350 }]);
    await pagar(jefa, p.pagoId);
    const { codigo } = await codigoCancelacion(p);
    datos(await DB.rpc("cancelar_por_clienta", {
      p_numero: p.numero, p_token: p.token, p_auth_uid: null, p_codigo: codigo, p_item_ids: null,
    }));
    const [c] = await compensacionesDe(p.id);
    const s = datos<{ codigo: string }>(await DB.rpc("solicitar_codigo_confirmacion", {
      p_numero: p.numero, p_token: p.token, p_auth_uid: null, p_compensacion_id: c.id,
      p_opcion: "credito", p_clabe: null,
    }));
    datos(await DB.rpc("elegir_compensacion", {
      p_numero: p.numero, p_token: p.token, p_auth_uid: null, p_compensacion_id: c.id,
      p_opcion: "credito", p_codigo: s.codigo, p_clabe: null, p_titular: null, p_banco: null,
    }));

    const [m] = (await leer(p)).compensaciones;
    expect(m).toMatchObject({
      id: c.id,
      estado: "credito_pendiente_cuenta",
      requiere_sesion: true,
      requiere_codigo: true,
    });
  });

  it("pagado en parte con saldo a favor: la compensación es solo de lo transferido y dice cómo vuelve", async () => {
    const u = await crearUsuario();
    await darSaldo(u.clienteId!, 100);
    const p = await pedir([{ precio: 400 }], { clienta: u, usarSaldo: true });
    const [{ pagado }] = await sql<{ pagado: string }>(
      "select monto::text as pagado from public.pagos where id = $1",
      [p.pagoId],
    );
    await pagar(jefa, p.pagoId);
    datos(await cancelarPorSesion(p, u));

    const { compensaciones } = await leer(p, u);
    expect(compensaciones).toHaveLength(1);
    // Los 100 del saldo vuelven solos a la cuenta; la compensación es de lo que sí se transfirió.
    expect(compensaciones[0]).toMatchObject({
      monto_de_pago: Number(pagado),
      monto_de_saldo: 0,
      reembolso_por: "transferencia",
      opciones: ["reembolso", "credito"],
    });
  });

  it("preventa: el límite es el fin de la gracia; después ya no se puede cancelar", async () => {
    const u = await crearUsuario();
    const p = await pedir([{ precio: 1000, preventa: true }], { clienta: u });
    await pagar(jefa, p.pagoId);
    datos(await jefa.sb.rpc("registrar_llegada", { p_pedido_id: p.id, p_item_ids: null }));
    const { data: saldo } = await DB.from("pagos").select("id").eq("pedido_id", p.id).eq("concepto", "saldo").single();
    datos(await jefa.sb.rpc("iniciar_plazo_liquidacion", { p_pago_id: saldo!.id }));

    await sql("update public.pagos set vence_en = now() + interval '2 days' where id = $1", [saldo!.id]);
    const [a] = await sql<{ hasta: Date }>(
      "select vence_en + interval '3 days' as hasta from public.pagos where id = $1",
      [saldo!.id],
    );
    const abierta = (await leer(p, u)).cancelar;
    expect(abierta.puede_cancelar).toBe(true);
    expect(ms(abierta.cancelar_hasta)).toBe(a.hasta.getTime());

    await sql("update public.pagos set vence_en = now() - interval '4 days' where id = $1", [saldo!.id]);
    const cerrada = (await leer(p, u)).cancelar;
    expect(cerrada.puede_cancelar).toBe(false);
    expect(cerrada.solo_preventa).toBe(false);
  });

  it("enviado: «Quiero devolverlo» abierto sin entregado_en; entregado hace un mes, cerrado", async () => {
    const u = await crearUsuario();
    const p = await pedir([{ precio: 300 }], { clienta: u });
    await pagar(jefa, p.pagoId);
    await enviar(p.id);
    expect((await leer(p, u)).cancelar).toEqual({
      puede_cancelar: true, solo_preventa: false, existencia_enviada: false, cancelar_hasta: null, devolucion: null,
      devolver_existencia: null,
      reactivable: false,
    });

    await entregar(p.id, new Date(Date.now() - 30 * 86_400_000).toISOString());
    const [h] = await sql<{ hasta: Date }>(
      "select public._devolver_hasta(entregado_en) as hasta from public.pedidos where id = $1",
      [p.id],
    );
    const r = (await leer(p, u)).cancelar;
    expect(r.puede_cancelar).toBe(false);
    expect(ms(r.cancelar_hasta)).toBe(h.hasta.getTime());
  });

  it("con la devolución solicitada: sale su estado y la fecha para enviarla", async () => {
    const u = await crearUsuario();
    const p = await pedir([{ precio: 300 }], { clienta: u });
    await pagar(jefa, p.pagoId);
    await enviar(p.id);
    await entregar(p.id);
    const sol = datos<{ devolucion_id: string; enviar_antes_de: string }>(
      await DB.rpc("solicitar_devolucion", {
        p_numero: p.numero, p_token: null, p_auth_uid: u.userId, p_codigo: null, p_item_ids: null,
      }),
    );

    const r = (await leer(p, u)).cancelar;
    expect(r.puede_cancelar).toBe(false);
    expect(r.devolucion).not.toBeNull();
    expect(r.devolucion!.id).toBe(sol.devolucion_id);
    expect(r.devolucion!.estado).toBe("solicitada");
    expect(ms(r.devolucion!.devolver_hasta)).toBe(ms(r.cancelar_hasta));
    expect(ms(r.devolucion!.enviar_antes_de)).toBe(ms(sol.enviar_antes_de));

    datos(await jefa.sb.rpc("marcar_devolucion_enviada", {
      p_devolucion_id: sol.devolucion_id, p_guia: "GUIA-REGRESO", p_enviado_en: null,
    }));
    expect((await leer(p, u)).cancelar.devolucion!.enviar_antes_de).toBeNull();
  });

  it("T21: tras la reversa de la pena con la devolución de lo de existencia abierta, sale la devolución y sigue ofreciendo la preventa", async () => {
    const u = await crearUsuario();
    const p = await pedir([{ precio: 300 }, { precio: 400, preventa: true }], { clienta: u });
    await pagar(jefa, p.pagoId);
    // Estado como lo deja _revertir_pena_preventa: lo de existencia ya salió y se pidió devolverlo.
    await sql(
      "update public.pedidos set estado = 'enviado', existencia_enviada_en = now(), guia_existencia = 'GUIA-3E', guia_tracking = 'GUIA-3E' where id = $1",
      [p.id],
    );
    const sol = datos<{ devolucion_id: string }>(await DB.rpc("solicitar_devolucion", {
      p_numero: p.numero, p_token: null, p_auth_uid: u.userId, p_codigo: null, p_item_ids: null,
    }));
    await sql(
      "update public.pedidos set estado = 'preventa_anticipo', guia_tracking = null, entregado_en = null where id = $1",
      [p.id],
    );

    const r = (await leer(p, u)).cancelar;
    expect(r).toMatchObject({ puede_cancelar: true, solo_preventa: true, existencia_enviada: true });
    expect(r.devolucion).toMatchObject({ id: sol.devolucion_id, estado: "solicitada", devolver_hasta: null });
    expect(r.devolucion!.enviar_antes_de).not.toBeNull();
  });

  it("devolución rechazada: la clienta puede volver a pedirla dentro de la ventana", async () => {
    const u = await crearUsuario();
    const p = await pedir([{ precio: 300 }], { clienta: u });
    await pagar(jefa, p.pagoId);
    await enviar(p.id);
    await entregar(p.id);
    const sol = datos<{ devolucion_id: string }>(
      await DB.rpc("solicitar_devolucion", {
        p_numero: p.numero, p_token: null, p_auth_uid: u.userId, p_codigo: null, p_item_ids: null,
      }),
    );
    datos(await jefa.sb.rpc("rechazar_devolucion", {
      p_devolucion_id: sol.devolucion_id, p_motivo: "incompleta", p_nota: "Faltó la caja (prueba 3e)",
    }));

    const r = (await leer(p, u)).cancelar;
    expect(r.puede_cancelar).toBe(true);
    // B4 T6 (C/H3): «Mi pedido» muestra por qué no se aceptó.
    expect(r.devolucion).toMatchObject({
      id: sol.devolucion_id,
      estado: "rechazada",
      enviar_antes_de: null,
      motivo_rechazo: "incompleta",
    });
  });

  it("los dos helpers siguen siendo STABLE y nadie los llama por la API", async () => {
    const filas = await sql<{ proname: string; provolatile: string; anon: boolean; aut: boolean; srv: boolean }>(
      `select p.proname, p.provolatile,
              has_function_privilege('anon', p.oid, 'execute') as anon,
              has_function_privilege('authenticated', p.oid, 'execute') as aut,
              has_function_privilege('service_role', p.oid, 'execute') as srv
         from pg_proc p
        where p.pronamespace = 'public'::regnamespace
          and p.proname in ('_mi_pedido_compensaciones', '_mi_pedido_cancelacion')
        order by p.proname`,
    );
    expect(filas).toEqual([
      { proname: "_mi_pedido_cancelacion", provolatile: "s", anon: false, aut: false, srv: false },
      { proname: "_mi_pedido_compensaciones", provolatile: "s", anon: false, aut: false, srv: false },
    ]);
  });
});
