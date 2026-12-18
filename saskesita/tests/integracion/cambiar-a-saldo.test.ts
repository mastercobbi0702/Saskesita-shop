/**
 * B4 T7 (C/H4; T&C 10.7 y 11.1, D7): mientras no se haya transferido, un reembolso se cambia a
 * saldo a favor; el saldo a favor ya no vuelve a transferencia. La base YA lo permite
 * (`_validar_eleccion`, 0036): esta prueba fija ese comportamiento, sin SQL nuevo, para que
 * «Mi pedido» y el panel lo ofrezcan sin pasar por «Reabrir» (que manda el correo de un
 * rechazo bancario que no ocurrió).
 * Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { aPorTransferir, CLABE_PRUEBA, compensacionEsperando } from "../helpers/reembolsos-e2e";
import { asegurarConfig, limpiarTodo } from "../helpers/siembra";
import {
  codigoCancelacion,
  codigoDe,
  compensacionesDe,
  darSaldo,
  datos,
  i7Rotos,
  pagar,
  pedir,
  sql,
  tiposDeAviso,
  type Comp,
} from "../helpers/compensaciones";

const HAY_DB = credencialesPresentes();
const DB = admin();
const OTRA_CLABE = "012180009876543215";

describe.skipIf(!HAY_DB)("Cambiar de transferencia a saldo a favor (B4 T7, C/H4)", () => {
  let jefa: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
  }, 120_000);
  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  type Acceso = { numero: string; token: string | null; uid: string | null };

  /** Reembolso con CLABE ya registrado por WhatsApp y transferible (la espera de 24 h ya pasó). */
  async function porTransferir(clienta?: UsuarioPrueba, precio = 410) {
    const { p, compensacionId } = await compensacionEsperando(jefa, precio, clienta);
    await aPorTransferir(jefa, compensacionId);
    const acceso: Acceso = { numero: p.numero, token: p.respuesta.token as string, uid: null };
    return { pedidoId: p.id, id: compensacionId, acceso };
  }

  const comp = async (pedidoId: string, id: string): Promise<Comp> =>
    (await compensacionesDe(pedidoId)).find((c) => c.id === id)!;

  const pedirCodigo = (a: Acceso, id: string, opcion: string, clabe: string | null = null) =>
    DB.rpc("solicitar_codigo_confirmacion", {
      p_numero: a.numero,
      p_token: a.uid ? null : a.token,
      p_auth_uid: a.uid,
      p_compensacion_id: id,
      p_opcion: opcion,
      p_clabe: clabe,
    });

  const elegir = (a: Acceso, id: string, opcion: string, codigo: string | null) =>
    DB.rpc("elegir_compensacion", {
      p_numero: a.numero,
      p_token: a.uid ? null : a.token,
      p_auth_uid: a.uid,
      p_compensacion_id: id,
      p_opcion: opcion,
      p_codigo: codigo,
      p_clabe: null,
      p_titular: null,
      p_banco: null,
    });

  const porWhatsApp = (id: string, opcion: string, o: { clabe?: string; tel?: boolean } = {}) =>
    jefa.sb.rpc("registrar_eleccion_compensacion", {
      p_id: id,
      p_opcion: opcion,
      p_clabe: o.clabe ?? null,
      p_titular: o.clabe ? "Ana Pérez" : null,
      p_banco: o.clabe ? "BBVA" : null,
      p_telefono_coincide: o.tel ?? true,
      p_nota: "Por WhatsApp: prefiere saldo a favor",
    });

  const transferida = (id: string) =>
    jefa.sb.rpc("marcar_compensacion_transferida", {
      p_id: id, p_referencia: "SPEI-445566", p_ruta: null, p_medio: "transferencia",
    });

  const cuentas = (id: string) => sql("select 1 from public.compensacion_cuentas where compensacion_id = $1", [id]);

  it("por enlace, con el código: saldo a favor emitido por lo pagado, sin CLABE y con su aviso", async () => {
    const u = await crearUsuario();
    const { pedidoId, id, acceso } = await porTransferir(u);
    const antes = await comp(pedidoId, id);
    expect(antes).toMatchObject({ estado: "por_transferir", opcion_elegida: "reembolso", medio_devolucion: "transferencia" });
    expect(antes.opciones).toContain("credito");
    expect(await cuentas(id)).toHaveLength(1);
    const debido = antes.monto_de_pago + antes.monto_de_saldo;

    // Sin el código del correo, por enlace no cambia nada.
    expect(codigoDe(await elegir(acceso, id, "credito", null))).toBe("CODIGO_INVALIDO");
    expect((await comp(pedidoId, id)).estado).toBe("por_transferir");

    const k = datos<{ enviar: boolean; codigo: string; monto: number; clabe_ultimos4: string | null }>(
      await pedirCodigo(acceso, id, "credito"),
    );
    expect(k).toMatchObject({ enviar: true, monto: debido, clabe_ultimos4: null });
    const r = datos<{ ok: boolean; estado: string }>(await elegir(acceso, id, "credito", k.codigo));

    expect(r).toMatchObject({ ok: true, estado: "credito_emitido" });
    const d = await comp(pedidoId, id);
    expect(d).toMatchObject({
      estado: "credito_emitido",
      opcion_elegida: "credito",
      monto_credito: debido,
      monto_transferir: null,
      medio_devolucion: null,
      transferir_antes_de: null,
      elegido_por: "clienta_enlace",
    });
    const [s] = await sql<{ cliente_id: string; monto: string; estado: string }>(
      "select cliente_id, monto, estado from public.saldos_a_favor where id = $1",
      [d.saldo_id],
    );
    expect(s).toEqual({ cliente_id: u.clienteId, monto: debido.toFixed(2), estado: "disponible" });
    expect(await cuentas(id), "la CLABE se borra al cambiar").toHaveLength(0);
    expect(await tiposDeAviso(pedidoId)).toContain("credito_emitido");
    // Ninguna «transferencia rechazada»: no se pasó por «Reabrir».
    expect(await tiposDeAviso(pedidoId)).not.toContain("reembolso_devuelto");

    // Ya no se transfiere (11.1): la administradora no puede marcarla.
    expect(codigoDe(await transferida(id))).toBe("OPCION_NO_DISPONIBLE");
    // Ni vuelve a transferencia.
    expect(codigoDe(await pedirCodigo(acceso, id, "reembolso", CLABE_PRUEBA))).toBe("OPCION_NO_DISPONIBLE");
    expect(await i7Rotos()).toEqual([]);
  });

  it("con la sesión de la dueña del pedido no pide código", async () => {
    const u = await crearUsuario();
    const { pedidoId, id, acceso } = await porTransferir(u, 420);
    const r = datos<{ estado: string }>(await elegir({ ...acceso, uid: u.userId }, id, "credito", null));
    expect(r.estado).toBe("credito_emitido");
    expect((await comp(pedidoId, id)).elegido_por).toBe("clienta_cuenta");
  });

  it("la invitada (pedido sin cuenta) queda con su saldo a favor pendiente de cuenta, sin CLABE", async () => {
    const { pedidoId, id, acceso } = await porTransferir(undefined, 430);
    const k = datos<{ codigo: string }>(await pedirCodigo(acceso, id, "credito"));
    const r = datos<{ estado: string }>(await elegir(acceso, id, "credito", k.codigo));
    expect(r.estado).toBe("credito_pendiente_cuenta");
    const d = await comp(pedidoId, id);
    expect(d).toMatchObject({ opcion_elegida: "credito", monto_transferir: null, saldo_id: null });
    expect(await cuentas(id)).toHaveLength(0);
    expect(codigoDe(await transferida(id))).toBe("OPCION_NO_DISPONIBLE");
  });

  it("sin «saldo a favor» entre las opciones, o ya transferido: OPCION_NO_DISPONIBLE", async () => {
    // Una compensación que solo ofrece reembolso, ya elegida y por transferir.
    const u = await crearUsuario();
    const p = await pedir([{ precio: 1000 }], { clienta: u });
    await pagar(jefa, p.pagoId);
    const [{ id: soloReembolso }] = await sql<{ id: string }>(
      "select public._crear_compensacion($1, 'cancelacion_con_pago', array['reembolso'], 300, 0) as id",
      [p.id],
    );
    const sesion: Acceso = { numero: p.numero, token: null, uid: u.userId };
    const k = datos<{ codigo: string }>(await pedirCodigo(sesion, soloReembolso, "reembolso", CLABE_PRUEBA));
    datos(await DB.rpc("elegir_compensacion", {
      p_numero: p.numero, p_token: null, p_auth_uid: u.userId, p_compensacion_id: soloReembolso,
      p_opcion: "reembolso", p_codigo: k.codigo, p_clabe: CLABE_PRUEBA, p_titular: "Ana Pérez", p_banco: "BBVA",
    }));
    expect((await comp(p.id, soloReembolso)).estado).toBe("por_transferir");
    expect(codigoDe(await pedirCodigo(sesion, soloReembolso, "credito"))).toBe("OPCION_NO_DISPONIBLE");
    expect(codigoDe(await elegir(sesion, soloReembolso, "credito", null))).toBe("OPCION_NO_DISPONIBLE");
    expect(codigoDe(await porWhatsApp(soloReembolso, "credito"))).toBe("OPCION_NO_DISPONIBLE");

    // Ya transferido: la clienta ya recibió su dinero.
    const t = await porTransferir(await crearUsuario(), 440);
    datos(await transferida(t.id));
    expect((await comp(t.pedidoId, t.id)).estado).toBe("transferido");
    expect(codigoDe(await pedirCodigo(t.acceso, t.id, "credito"))).toBe("OPCION_NO_DISPONIBLE");
    expect(codigoDe(await elegir(t.acceso, t.id, "credito", "000000"))).toBe("OPCION_NO_DISPONIBLE");
    expect(codigoDe(await porWhatsApp(t.id, "credito"))).toBe("OPCION_NO_DISPONIBLE");
    expect((await comp(t.pedidoId, t.id)).estado).toBe("transferido");
  });

  it("la administradora registra por WhatsApp el cambio a saldo a favor; a otra CLABE no se cambia", async () => {
    const u = await crearUsuario();
    const { pedidoId, id } = await porTransferir(u, 450);

    // Otra cuenta no: para eso está «Reabrir» (solo si el banco rechazó la transferencia).
    expect(codigoDe(await porWhatsApp(id, "reembolso", { clabe: OTRA_CLABE }))).toBe("OPCION_NO_DISPONIBLE");
    // La misma elección otra vez no hace nada nuevo.
    expect(datos<{ ya_elegida?: boolean }>(await porWhatsApp(id, "reembolso", { clabe: CLABE_PRUEBA })).ya_elegida).toBe(true);
    expect(codigoDe(await porWhatsApp(id, "credito", { tel: false }))).toBe("TELEFONO_NO_COINCIDE");
    expect((await comp(pedidoId, id)).estado).toBe("por_transferir");

    const r = datos<{ ok: boolean; estado: string }>(await porWhatsApp(id, "credito"));

    expect(r).toMatchObject({ ok: true, estado: "credito_emitido" });
    const d = await comp(pedidoId, id);
    expect(d).toMatchObject({ opcion_elegida: "credito", elegido_por: "tienda_whatsapp", monto_transferir: null });
    expect(d.constancia).toMatchObject({ medio: "whatsapp", telefono_coincide: true });
    expect(await cuentas(id)).toHaveLength(0);
    expect(await tiposDeAviso(pedidoId)).toContain("credito_emitido");
    expect(codigoDe(await transferida(id))).toBe("OPCION_NO_DISPONIBLE");
  });

  it("efectivo por entregar (contra entrega): también cambia a saldo a favor y ya no se marca entregado", async () => {
    const u = await crearUsuario();
    const p = await pedir([{ precio: 400 }], { clienta: u, metodo: "contra_entrega" });
    datos(await jefa.sb.rpc("registrar_pago_contra_entrega", { p_pedido_id: p.id }));
    const { codigo } = await codigoCancelacion(p);
    datos(await DB.rpc("cancelar_por_clienta", {
      p_numero: p.numero, p_token: p.token, p_auth_uid: null, p_codigo: codigo, p_item_ids: null,
    }));
    const [c] = await compensacionesDe(p.id);
    expect(c.opciones).toEqual(["efectivo", "reembolso", "credito"]);
    datos(await porWhatsApp(c.id, "efectivo"));
    expect(await comp(p.id, c.id)).toMatchObject({ estado: "por_transferir", medio_devolucion: "efectivo" });

    const enlace: Acceso = { numero: p.numero, token: p.token, uid: null };
    const k = datos<{ codigo: string }>(await pedirCodigo(enlace, c.id, "credito"));
    const r = datos<{ estado: string }>(await elegir(enlace, c.id, "credito", k.codigo));

    expect(r.estado).toBe("credito_emitido");
    expect(await comp(p.id, c.id)).toMatchObject({ opcion_elegida: "credito", medio_devolucion: null, monto_transferir: null });
    const entregado = await jefa.sb.rpc("marcar_compensacion_transferida", {
      p_id: c.id, p_referencia: null, p_ruta: null, p_medio: "efectivo",
      p_entregado_en: new Date(Date.now() - 3600_000).toISOString(),
      p_punto_entrega: "Zócalo de Acapulco", p_nota: "Entregado en mano",
    });
    expect(codigoDe(entregado)).toBe("OPCION_NO_DISPONIBLE");
    expect(await i7Rotos()).toEqual([]);
  });

  /** Preventa con anticipo pagado y una oferta por retraso sobre su renglón; con `existencia`, el pedido sigue vivo. */
  async function retrasoPorTransferir(existencia: boolean) {
    const u = await crearUsuario();
    const p = await pedir(existencia ? [{ precio: 1000, preventa: true }, { precio: 300 }] : [{ precio: 1000, preventa: true }], {
      clienta: u,
    });
    await pagar(jefa, p.pagoId);
    const [{ id }] = await sql<{ id: string }>(
      `select public._crear_compensacion($1, 'retraso', array['reembolso','credito','esperar'],
              500, 0, null, array[$2::uuid]) as id`,
      [p.id, p.itemIds[0]],
    );
    expect(datos<{ estado: string }>(await porWhatsApp(id, "reembolso", { clabe: CLABE_PRUEBA })).estado).toBe("por_transferir");
    return { p, id };
  }

  it("retraso de una preventa con más piezas en el pedido: también cambia a saldo a favor", async () => {
    const { p, id } = await retrasoPorTransferir(true);
    expect(datos<{ estado: string }>(await porWhatsApp(id, "credito")).estado).toBe("credito_emitido");
    expect(await sql("select estado from public.pedidos where id = $1", [p.id])).toEqual([{ estado: "pagado" }]);
    expect(await i7Rotos()).toEqual([]);
  });

  // B4-bis T16 (n.º 3; T&C 10.7): al elegir el reembolso el pedido entero se canceló. Antes
  // `_aplicar_eleccion` (0046) volvía a correr el bloque del retraso al cambiar a saldo a favor y exigía
  // `preventa_anticipo` (OPCION_NO_DISPONIBLE). La 0048 lo corre solo desde `esperando_eleccion`.
  it("retraso que canceló el pedido entero: también cambia a saldo a favor, sin cancelar ni compensar otra vez", async () => {
    const { p, id } = await retrasoPorTransferir(false);
    expect(await sql("select estado from public.pedidos where id = $1", [p.id])).toEqual([{ estado: "cancelado" }]);
    const antes = (await compensacionesDe(p.id)).map((c) => `${c.causa}:${c.monto_de_pago}`).sort();
    expect(datos<{ estado: string }>(await porWhatsApp(id, "credito")).estado).toBe("credito_emitido");
    expect(await comp(p.id, id)).toMatchObject({
      estado: "credito_emitido",
      opcion_elegida: "credito",
      medio_devolucion: null,
      monto_transferir: null,
    });
    // Ni otro «envío no prestado» ni otra cancelación: las mismas compensaciones de antes.
    expect((await compensacionesDe(p.id)).map((c) => `${c.causa}:${c.monto_de_pago}`).sort()).toEqual(antes);
    expect(await sql("select estado from public.pedidos where id = $1", [p.id])).toEqual([{ estado: "cancelado" }]);
    expect(await i7Rotos()).toEqual([]);
  });

  // B4-bis T17 (n.º 5): la tarjeta «¿Prefieres saldo a favor?» dice de cuánto sería. «Mi pedido» lo
  // trae como `credito` (_credito_de: con el 10 % extra del retraso), por enlace y con sesión.
  it("«Mi pedido» trae de cuánto sería el saldo a favor: lo que pide el código y lo que se emite", async () => {
    const { p, id } = await retrasoPorTransferir(true);
    // El 10 % extra depende de la configuración (compensaciones_preventa.bono_activo, apagado en
    // local): se fija en la compensación, como si hubiera nacido con él.
    await sql("update public.compensaciones set bono_pct = 10 where id = $1", [id]);
    const mi = datos<{ compensaciones: { id: string; credito: number }[] }>(
      await DB.rpc("mi_pedido", { p_numero: p.numero, p_token: p.token, p_auth_uid: null }),
    );
    const credito = Number(mi.compensaciones.find((c) => c.id === id)?.credito);
    const [{ esperado }] = await sql<{ esperado: string }>("select public._credito_de($1) as esperado", [id]);
    expect(credito).toBe(Number(esperado));
    // Con el 10 % extra sobre lo pagado por la pieza (anticipo de 500): más que lo que se iba a transferir.
    expect(credito).toBe(550);
    const k = datos<{ monto: number }>(
      await pedirCodigo({ numero: p.numero, token: p.token, uid: null }, id, "credito"),
    );
    expect(Number(k.monto)).toBe(credito);
    expect(datos<{ estado: string }>(await porWhatsApp(id, "credito")).estado).toBe("credito_emitido");
    expect(Number((await comp(p.id, id)).monto_credito)).toBe(credito);
    // Ya emitido, «Mi pedido» dice lo que se emitió.
    const despues = datos<{ compensaciones: { id: string; credito: number }[] }>(
      await DB.rpc("mi_pedido", { p_numero: p.numero, p_token: p.token, p_auth_uid: null }),
    );
    expect(Number(despues.compensaciones.find((c) => c.id === id)?.credito)).toBe(credito);
    expect(await i7Rotos()).toEqual([]);
  });

  // B4-bis T17 (corrección): con una parte pagada con saldo a favor, elegir el reembolso ya devuelve
  // esa parte como saldo (`monto_credito` = monto_de_saldo con `por_transferir`; así nacen la
  // revocación y el retraso con saldo aplicado). La tarjeta no dice esa parte: dice lo mismo que
  // pide el código (`_credito_de`), que es el saldo a favor que deja el cambio.
  it("con una parte pagada con saldo: «Mi pedido» dice lo que pide el código, no lo que ya volvió al saldo", async () => {
    const u = await crearUsuario();
    await darSaldo(u.clienteId!, 100);
    const p = await pedir([{ precio: 500 }], { clienta: u, usarSaldo: true });
    await pagar(jefa, p.pagoId);
    const [{ id }] = await sql<{ id: string }>(
      "select public._crear_compensacion($1, 'revocacion', array['reembolso','credito'], 500, 100) as id",
      [p.id],
    );
    expect(datos<{ estado: string }>(await porWhatsApp(id, "reembolso", { clabe: CLABE_PRUEBA })).estado).toBe("por_transferir");
    const antes = await comp(p.id, id);
    expect(antes).toMatchObject({ estado: "por_transferir", monto_de_pago: 500, monto_de_saldo: 100 });
    expect(Number(antes.monto_credito), "la parte pagada con saldo ya volvió").toBe(100);

    const mi = datos<{ compensaciones: { id: string; credito: number }[] }>(
      await DB.rpc("mi_pedido", { p_numero: p.numero, p_token: p.token, p_auth_uid: null }),
    );
    const credito = Number(mi.compensaciones.find((c) => c.id === id)?.credito);
    const k = datos<{ monto: number }>(
      await pedirCodigo({ numero: p.numero, token: p.token, uid: null }, id, "credito"),
    );
    expect(Number(k.monto)).toBe(600);
    expect(credito).toBe(Number(k.monto));

    expect(datos<{ estado: string }>(await porWhatsApp(id, "credito")).estado).toBe("credito_emitido");
    const d = await comp(p.id, id);
    const [s] = await sql<{ monto: number }>("select monto::float8 as monto from public.saldos_a_favor where id = $1", [
      d.saldo_id,
    ]);
    expect(s.monto, "el saldo a favor que deja el cambio").toBe(credito);
    expect(await i7Rotos()).toEqual([]);
  });
});
