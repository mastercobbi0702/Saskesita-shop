/**
 * B4 T2 · Cancelar en camino ya no repone (0048 §2.2–§2.4, D11).
 *
 *   - `cancelar_pedido` en `enviado`/`en_reparto` NO repone el inventario ni
 *     dispara «Avísame»: la pieza sigue en la paquetería. Deja la marca
 *     `pedidos.regreso_pendiente_desde`.
 *   - `registrar_regreso_paquete(p, volvió, nota)` (administradora, auxiliar y
 *     almacén) repone UNA sola vez lo que salió si volvió, borra la marca y
 *     deja la bitácora `REGRESO_PAQUETE`; repetirlo responde `ya_registrado`.
 *   - Contra entrega en camino sin cobro: al cancelar se suelta lo apartado y
 *     la pieza deja de contar (`en_camino_cancelado`); vuelve al registrar.
 *   - `paquetes_por_volver()` lista los pedidos con la marca para el personal.
 *   - Antes del envío todo sigue igual: se repone al momento.
 *
 * Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { reservasCuadran } from "../helpers/pedido-confiable";
import { CAUSA_PRUEBA, codigoDe, datos, enviar, pagar, pedir, sql } from "../helpers/compensaciones";
import { asegurarConfig, inventarioDe, limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();
/** Los dos estados «en camino» (D11): enviado y en reparto. */
const EN_CAMINO = ["enviado", "en_reparto"] as const;
type EnCamino = (typeof EN_CAMINO)[number];
const HOY = new Date().toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" });
const CONSTANCIA = {
  medio: "whatsapp",
  fecha: HOY,
  telefono_coincide: true,
  nota: "Me escribió que ya no quiere el paquete",
};

describe.skipIf(!HAY_DB)("B4 T2 · cancelar en camino y «Paquete por volver»", () => {
  let jefa: UsuarioPrueba;
  let aux: UsuarioPrueba;
  let almacen: UsuarioPrueba;
  let clienta: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
    aux = await crearAdmin("auxiliar");
    almacen = await crearAdmin("almacen");
    clienta = await crearUsuario();
  }, 120_000);

  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  const fijarStock = (varianteId: string, n: number) =>
    sql("update public.inventario set stock_actual = $2 where variante_id = $1", [varianteId, n]);

  const cancelarEnCamino = (pedidoId: string) =>
    jefa.sb.rpc("cancelar_pedido_panel", {
      p_pedido_id: pedidoId,
      p_motivo: "paquete_regreso",
      p_destino: "ofrecer_eleccion",
      p_constancia: CONSTANCIA,
    });

  const registrar = (quien: UsuarioPrueba, pedidoId: string, volvio: boolean, nota = "Volvió por Estafeta") =>
    quien.sb.rpc("registrar_regreso_paquete", { p_pedido_id: pedidoId, p_volvio: volvio, p_nota: nota });

  async function marca(pedidoId: string): Promise<{ estado: string; regreso_pendiente_desde: Date | null }> {
    const [f] = await sql<{ estado: string; regreso_pendiente_desde: Date | null }>(
      "select estado::text as estado, regreso_pendiente_desde from public.pedidos where id = $1",
      [pedidoId],
    );
    return f;
  }

  async function movimientos(pedidoId: string) {
    return sql<{ variante_id: string; delta: number; motivo: string; nota: string | null; con_quien: boolean }>(
      `select variante_id, delta, motivo::text as motivo, nota, usuario_admin_id is not null as con_quien
         from public.movimientos_inventario where pedido_id = $1 order by creado_en, id`,
      [pedidoId],
    );
  }

  async function bitacoraRegreso(pedidoId: string) {
    return sql<{ datos_despues: Record<string, unknown> }>(
      `select datos_despues from public.auditoria_pedidos
        where tabla = 'pedidos' and registro_id = $1 and accion = 'REGRESO_PAQUETE'`,
      [pedidoId],
    );
  }

  /** En camino: enviado con guía y, si se pide, ya en reparto (B4 T11: las dos cuentan como en camino). */
  async function ponerEnCamino(pedidoId: string, estado: EnCamino = "enviado") {
    await enviar(pedidoId);
    if (estado === "en_reparto") {
      await sql("update public.pedidos set estado = 'en_reparto' where id = $1", [pedidoId]);
    }
    expect((await marca(pedidoId)).estado).toBe(estado);
  }

  /** Pedido de contado de 1 pieza, pagado y en camino; stock inicial `stock` (la venta deja stock − 1). */
  async function pagadoEnCamino(stock: number, estado: EnCamino = "enviado") {
    const p = await pedir([{ precio: 400 }]);
    const v = p.varianteIds[0];
    await fijarStock(v, stock);
    await pagar(jefa, p.pagoId);
    await ponerEnCamino(p.id, estado);
    return { ...p, v };
  }

  it.each(EN_CAMINO)("1 · pagado y %s: cancelar deja la marca, no repone y no anota reposición", async (estado) => {
    const p = await pagadoEnCamino(5, estado);
    expect(await inventarioDe(p.v), "la venta lo deja en 4").toEqual({ stock_actual: 4, stock_reservado: 0 });

    const r = await cancelarEnCamino(p.id);
    expect(r.error, r.error?.message).toBeNull();

    const m = await marca(p.id);
    expect(m.estado).toBe("cancelado");
    expect(m.regreso_pendiente_desde).not.toBeNull();
    expect(await inventarioDe(p.v), "la pieza sigue en la paquetería").toEqual({ stock_actual: 4, stock_reservado: 0 });
    expect((await movimientos(p.id)).filter((x) => x.nota === "reposicion_cancelacion")).toEqual([]);
  }, 120_000);

  it("2 · Avísame: cancelar en camino no avisa; registrar que volvió repone una vez, avisa y borra la marca", async () => {
    const p = await pagadoEnCamino(1);
    expect(await inventarioDe(p.v)).toEqual({ stock_actual: 0, stock_reservado: 0 });
    const [s] = await sql<{ id: string }>(
      "insert into public.avisame (tipo, variante_id, email) values ('reposicion', $1, $2) returning id",
      [p.v, `${MARCA}-b4t2-avisame@saskesita.test`],
    );
    const avisosAvisame = async () =>
      sql<{ id: string }>(
        "select id from public.avisos where tipo = 'avisame_disponible' and datos->>'avisame_id' = $1",
        [s.id],
      );

    expect((await cancelarEnCamino(p.id)).error).toBeNull();
    expect(await inventarioDe(p.v)).toEqual({ stock_actual: 0, stock_reservado: 0 });
    expect(await avisosAvisame(), "sin aviso con la pieza fuera").toHaveLength(0);
    const [sus] = await sql<{ avisado_en: Date | null }>("select avisado_en from public.avisame where id = $1", [s.id]);
    expect(sus.avisado_en).toBeNull();

    const r = datos<Record<string, unknown>>(await registrar(jefa, p.id, true));
    expect(r).toMatchObject({ ok: true, ya_registrado: false, volvio: true, piezas: 1 });
    expect(await inventarioDe(p.v)).toEqual({ stock_actual: 1, stock_reservado: 0 });
    const repos = (await movimientos(p.id)).filter((x) => x.nota === "reposicion_cancelacion");
    expect(repos).toEqual([{ variante_id: p.v, delta: 1, motivo: "ajuste", nota: "reposicion_cancelacion", con_quien: true }]);
    expect(await avisosAvisame(), "el trigger de la 0039 encola el aviso").toHaveLength(1);
    expect((await marca(p.id)).regreso_pendiente_desde).toBeNull();
    const [b] = await bitacoraRegreso(p.id);
    expect(b.datos_despues).toEqual({ volvio: true, nota: "Volvió por Estafeta", piezas: 1 });
  }, 120_000);

  it("3 · repetir responde ya_registrado sin reponer otra vez; sin marca ni registro previo, REGRESO_NO_PENDIENTE", async () => {
    const p = await pagadoEnCamino(5);
    expect((await cancelarEnCamino(p.id)).error).toBeNull();
    datos(await registrar(aux, p.id, true));
    expect(await inventarioDe(p.v)).toEqual({ stock_actual: 5, stock_reservado: 0 });

    const otra = await registrar(almacen, p.id, true, "Otra vez lo mismo");
    expect(datos(otra)).toEqual({ ok: true, ya_registrado: true });
    expect(await inventarioDe(p.v), "no repone dos veces").toEqual({ stock_actual: 5, stock_reservado: 0 });
    expect(await bitacoraRegreso(p.id)).toHaveLength(1);

    // Pedido sin enviar: cancelado antes del envío, nunca tuvo marca.
    const q = await pedir([{ precio: 300 }]);
    expect((await jefa.sb.rpc("cancelar_pedido_panel", { p_pedido_id: q.id, p_motivo: CAUSA_PRUEBA })).error).toBeNull();
    expect(codigoDe(await registrar(jefa, q.id, true))).toBe("REGRESO_NO_PENDIENTE");
    // Uno que ni existe.
    expect(codigoDe(await registrar(jefa, "00000000-0000-0000-0000-000000000000", true))).toBe("PEDIDO_INEXISTENTE");
  }, 120_000);

  it("valida la nota (5 a 300) y la respuesta antes de tocar nada", async () => {
    const p = await pagadoEnCamino(5);
    expect((await cancelarEnCamino(p.id)).error).toBeNull();
    for (const nota of ["", "ok", "x".repeat(301)]) {
      // B4 T13: la nota tiene su propio código (antes MOTIVO_INVALIDO, «Elige un motivo de la lista»).
      expect(codigoDe(await registrar(jefa, p.id, true, nota)), JSON.stringify(nota)).toBe("NOTA_REGRESO_INVALIDA");
    }
    const sinRespuesta = await jefa.sb.rpc("registrar_regreso_paquete", {
      p_pedido_id: p.id,
      p_volvio: null as unknown as boolean,
      p_nota: "Volvió por Estafeta",
    });
    expect(codigoDe(sinRespuesta)).toBe("MOTIVO_INVALIDO");
    expect((await marca(p.id)).regreso_pendiente_desde).not.toBeNull();
    expect(await inventarioDe(p.v)).toEqual({ stock_actual: 4, stock_reservado: 0 });
  }, 120_000);

  it("4 · «No volvió»: el stock no cambia, la marca se borra y la bitácora dice volvio:false", async () => {
    const p = await pagadoEnCamino(5);
    expect((await cancelarEnCamino(p.id)).error).toBeNull();

    const r = datos<Record<string, unknown>>(await registrar(jefa, p.id, false, "La paquetería lo dio por perdido"));
    expect(r).toMatchObject({ ok: true, ya_registrado: false, volvio: false, piezas: 0 });
    expect(await inventarioDe(p.v)).toEqual({ stock_actual: 4, stock_reservado: 0 });
    expect((await marca(p.id)).regreso_pendiente_desde).toBeNull();
    const [b] = await bitacoraRegreso(p.id);
    expect(b.datos_despues).toEqual({ volvio: false, nota: "La paquetería lo dio por perdido", piezas: 0 });
    expect((await movimientos(p.id)).filter((x) => x.nota === "reposicion_cancelacion")).toEqual([]);
    // Y ya no se puede «volver» después: queda registrado.
    expect(datos(await registrar(jefa, p.id, true))).toEqual({ ok: true, ya_registrado: true });
    expect(await inventarioDe(p.v)).toEqual({ stock_actual: 4, stock_reservado: 0 });
  }, 120_000);

  it.each(EN_CAMINO)("5 · contra entrega en %s sin cobro: baja al cancelar, I4 en cero, y vuelve al registrar", async (estado) => {
    const p = await pedir([{ precio: 300 }], { metodo: "contra_entrega" });
    const v = p.varianteIds[0];
    expect(await inventarioDe(v)).toEqual({ stock_actual: 10, stock_reservado: 1 });
    await ponerEnCamino(p.id, estado);

    expect((await cancelarEnCamino(p.id)).error).toBeNull();
    expect(await inventarioDe(v), "suelta lo apartado y la pieza deja de contar").toEqual({
      stock_actual: 9,
      stock_reservado: 0,
    });
    expect(await reservasCuadran([v])).toEqual([]);
    expect((await marca(p.id)).regreso_pendiente_desde).not.toBeNull();

    expect(datos(await registrar(almacen, p.id, true))).toMatchObject({ ok: true, volvio: true, piezas: 1 });
    expect(await inventarioDe(v)).toEqual({ stock_actual: 10, stock_reservado: 0 });
    expect(await reservasCuadran([v])).toEqual([]);
    expect((await movimientos(p.id)).map((x) => [x.delta, x.nota])).toEqual([
      [-1, "en_camino_cancelado"],
      [1, "reposicion_cancelacion"],
    ]);
  }, 120_000);

  it("6 · antes del envío (pagado o en preparación) sigue reponiendo al momento y sin marca", async () => {
    for (const estado of ["pagado", "en_preparacion"]) {
      const p = await pedir([{ precio: 400 }]);
      const v = p.varianteIds[0];
      await fijarStock(v, 5);
      await pagar(jefa, p.pagoId);
      if (estado === "en_preparacion") {
        await sql("update public.pedidos set estado = 'en_preparacion' where id = $1", [p.id]);
      }
      expect(await inventarioDe(v)).toEqual({ stock_actual: 4, stock_reservado: 0 });

      const r = await jefa.sb.rpc("cancelar_pedido_panel", { p_pedido_id: p.id, p_motivo: CAUSA_PRUEBA });
      expect(r.error, r.error?.message).toBeNull();
      expect(await inventarioDe(v), estado).toEqual({ stock_actual: 5, stock_reservado: 0 });
      expect((await marca(p.id)).regreso_pendiente_desde, estado).toBeNull();
      expect((await paquetes(jefa)).map((x) => x.pedido_id)).not.toContain(p.id);
    }
  }, 120_000);

  async function paquetes(quien: UsuarioPrueba) {
    const r = await quien.sb.rpc("paquetes_por_volver");
    expect(r.error, r.error?.message).toBeNull();
    return r.data as {
      pedido_id: string;
      numero: string;
      cancelado_en: string;
      regreso_pendiente_desde: string;
      guia: string | null;
      piezas: number;
    }[];
  }

  it("7 · paquetes_por_volver lo lista para administradora, auxiliar y almacén; la clienta no", async () => {
    const p = await pedir([{ precio: 400, cantidad: 2 }]);
    const v = p.varianteIds[0];
    await fijarStock(v, 5);
    await pagar(jefa, p.pagoId);
    await enviar(p.id);
    expect((await cancelarEnCamino(p.id)).error).toBeNull();

    for (const quien of [jefa, aux, almacen]) {
      const fila = (await paquetes(quien)).find((x) => x.pedido_id === p.id);
      expect(fila).toMatchObject({ numero: p.numero, guia: "GUIA-3E", piezas: 2 });
      expect(fila?.cancelado_en).toBeTruthy();
      expect(fila?.regreso_pendiente_desde).toBeTruthy();
    }
    expect(codigoDe(await clienta.sb.rpc("paquetes_por_volver"))).toBe("ROL_INSUFICIENTE");

    datos(await registrar(aux, p.id, true));
    expect((await paquetes(jefa)).map((x) => x.pedido_id)).not.toContain(p.id);
    expect(await inventarioDe(v)).toEqual({ stock_actual: 5, stock_reservado: 0 });
  }, 120_000);
});
