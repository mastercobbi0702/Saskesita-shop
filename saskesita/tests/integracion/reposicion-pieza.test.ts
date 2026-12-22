/**
 * B4-bis T18 · Reponer la pieza de una reclamación (T&C 7.3: «tú eliges: reposición de la pieza,
 * si la hay, o reembolso por transferencia, además de la bonificación de la cláusula 9.4»; Política
 * 5.1; la Ayuda: «eliges cambio o reembolso […] Los envíos de ese cambio los pagamos nosotros»).
 * `reponer_pieza` (0048 §13) saca del inventario la pieza nueva con un movimiento ligado al pedido,
 * marca la reclamación «repuesta», avisa a la clienta y no mueve dinero. Es idempotente; la guía
 * se puede agregar después. Sin pieza disponible responde STOCK_INSUFICIENTE (el panel dice «no hay
 * pieza para reponer: ofrece el reembolso»). Un paquete perdido con reposición no se cancela (D10).
 * Se SALTA sin Supabase local.
 */
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PLANTILLAS } from "@/lib/avisos/plantillas";
import type { Render } from "@/lib/avisos/plantillas/componer";
import { fijarActivo } from "../helpers/avisos-sql";
import { admin, crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import {
  codigoDe,
  compensacionesDe,
  datos,
  idDeDevolucion,
  entregar,
  enviar,
  hoyCentro,
  i7Rotos,
  pagar,
  pedidoDe,
  pedir,
  pedirDeHaceUnMes,
  sql,
  tiposDeAviso,
  type PedidoPrueba,
  type Renglon,
} from "../helpers/compensaciones";
import { credencialesPresentes } from "../helpers/entorno";
import { comoPostgres, comoUsuario, enTransaccion } from "../helpers/pedido-confiable";
import { atrasar, pagoSaldo } from "../helpers/preventas";
import { asegurarConfig, inventarioDe, limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();
const DB = admin();
const SITIO = "https://saskesitashop.com.mx";
const ENVIOS_CAMBIO = "Los envíos de ese cambio los pagamos nosotros.";

interface Pieza {
  item_id: string;
  cantidad: number;
}

describe.skipIf(!HAY_DB)("B4-bis T18 · reponer la pieza de una reclamación (T&C 7.3)", () => {
  let jefa: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
  }, 120_000);
  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  /** Pedido pagado, enviado y (con `entregado`) entregado, con su reclamación registrada en el panel. */
  async function conReclamacion(
    tipo: "defecto" | "faltante" | "distinto" | "paquete_perdido",
    renglones: Renglon[] = [{ precio: 300 }, { precio: 200 }],
    { entregado = true, piezas }: { entregado?: boolean; piezas?: (p: PedidoPrueba) => string[] | null } = {},
  ): Promise<{ p: PedidoPrueba; dev: string }> {
    const p = await pedir(renglones);
    await pagar(jefa, p.pagoId);
    await enviar(p.id);
    if (entregado) await entregar(p.id);
    const dev = idDeDevolucion(
      await jefa.sb.rpc("registrar_devolucion_panel", {
        p_pedido_id: p.id,
        p_tipo: tipo,
        p_origen: "whatsapp",
        p_avisado_en: new Date(Date.now() - 3600_000).toISOString(),
        p_item_ids: piezas ? piezas(p) : [p.itemIds[0]],
        p_nota: "Mandó fotos por WhatsApp (T18)",
      }),
    );
    return { p, dev };
  }

  const reponer = (
    dev: string,
    piezas: Pieza[] | null,
    o: { guia?: string | null; paqueteria?: string | null; quien?: UsuarioPrueba } = {},
  ) =>
    (o.quien ?? jefa).sb.rpc("reponer_pieza", {
      p_devolucion_id: dev,
      p_piezas: piezas,
      p_guia: o.guia ?? null,
      p_paqueteria: o.paqueteria ?? null,
    });

  const devolucion = async (id: string) =>
    (
      await sql<{
        estado: string;
        repuesta_en: Date | null;
        reposicion_piezas: { item_id: string; variante_id: string; cantidad: number }[] | null;
        reposicion_guia: string | null;
        reposicion_paqueteria: string | null;
        compensacion_id: string | null;
      }>(
        `select estado, repuesta_en, reposicion_piezas, reposicion_guia, reposicion_paqueteria::text,
                compensacion_id
           from public.devoluciones where id = $1`,
        [id],
      )
    )[0];

  const movimientos = (pedidoId: string) =>
    sql<{ variante_id: string; delta: number; motivo: string; nota: string; con_quien: boolean }>(
      `select variante_id, delta, motivo::text, nota, usuario_admin_id is not null as con_quien
         from public.movimientos_inventario
        where pedido_id = $1 and nota = 'reposicion_pieza'
        order by creado_en, id`,
      [pedidoId],
    );

  const bolsa = async (pedidoId: string) =>
    (await sql<{ bp: string; bs: string }>("select bp, bs from public._bolsa($1)", [pedidoId]))[0];

  it("pieza distinta: baja el stock con un movimiento ligado al pedido, la reclamación queda repuesta y no se mueve dinero", async () => {
    const { p, dev } = await conReclamacion("distinto");
    const antes = await inventarioDe(p.varianteIds[0]);
    const otra = await inventarioDe(p.varianteIds[1]);
    const bolsaAntes = await bolsa(p.id);

    const r = datos<{ ok: boolean; ya_repuesta: boolean }>(
      await reponer(dev, [{ item_id: p.itemIds[0], cantidad: 1 }]),
    );
    expect(r).toMatchObject({ ok: true, ya_repuesta: false, guia_agregada: false });

    expect(await inventarioDe(p.varianteIds[0])).toEqual({
      stock_actual: antes.stock_actual - 1,
      stock_reservado: antes.stock_reservado,
    });
    expect(await inventarioDe(p.varianteIds[1])).toEqual(otra);
    expect(await movimientos(p.id)).toEqual([
      { variante_id: p.varianteIds[0], delta: -1, motivo: "ajuste", nota: "reposicion_pieza", con_quien: true },
    ]);
    const d = await devolucion(dev);
    expect(d).toMatchObject({
      estado: "repuesta",
      reposicion_piezas: [{ item_id: p.itemIds[0], variante_id: p.varianteIds[0], cantidad: 1 }],
      reposicion_guia: null,
      reposicion_paqueteria: null,
      compensacion_id: null,
    });
    expect(d.repuesta_en).not.toBeNull();

    // Nada de dinero: ni compensación ni cambio en la bolsa; el pedido sigue entregado.
    expect(await compensacionesDe(p.id)).toEqual([]);
    expect(await bolsa(p.id)).toEqual(bolsaAntes);
    expect((await pedidoDe(p.id)).estado).toBe("entregado");
    expect(await tiposDeAviso(p.id)).toContain("reposicion_enviada");
    expect(await i7Rotos()).toEqual([]);
  });

  it("es idempotente: repetirla no baja otra vez el stock; la guía que llega después se agrega y avisa una vez", async () => {
    const { p, dev } = await conReclamacion("defecto");
    const pieza = [{ item_id: p.itemIds[0], cantidad: 1 }];
    datos(await reponer(dev, pieza));
    const tras = await inventarioDe(p.varianteIds[0]);

    expect(datos(await reponer(dev, pieza))).toMatchObject({ ok: true, ya_repuesta: true, guia_agregada: false });
    expect(await inventarioDe(p.varianteIds[0])).toEqual(tras);
    expect(await movimientos(p.id)).toHaveLength(1);

    // Después llega la guía: se agrega (con su paquetería) y sale otro aviso con ella.
    expect(datos(await reponer(dev, null, { guia: " GUIA-REPO-1 ", paqueteria: "estafeta" }))).toMatchObject({
      ok: true,
      ya_repuesta: true,
      guia_agregada: true,
    });
    expect(await devolucion(dev)).toMatchObject({ reposicion_guia: "GUIA-REPO-1", reposicion_paqueteria: "estafeta" });
    expect(datos(await reponer(dev, null, { guia: "GUIA-REPO-2" }))).toMatchObject({ guia_agregada: false });
    expect((await devolucion(dev)).reposicion_guia).toBe("GUIA-REPO-1");
    expect((await tiposDeAviso(p.id)).filter((t) => t === "reposicion_enviada")).toHaveLength(2);
    expect(await inventarioDe(p.varianteIds[0])).toEqual(tras);
  });

  it("dos a la vez: sale una sola pieza", async () => {
    const { p, dev } = await conReclamacion("faltante");
    const antes = await inventarioDe(p.varianteIds[0]);
    const rs = await Promise.all([
      reponer(dev, [{ item_id: p.itemIds[0], cantidad: 1 }]),
      reponer(dev, [{ item_id: p.itemIds[0], cantidad: 1 }]),
    ]);
    expect(rs.map((r) => (datos<{ ya_repuesta: boolean }>(r)).ya_repuesta).sort()).toEqual([false, true]);
    expect((await inventarioDe(p.varianteIds[0])).stock_actual).toBe(antes.stock_actual - 1);
    expect(await movimientos(p.id)).toHaveLength(1);
  });

  it("roles: la clienta no; el almacén y la auxiliar sí (los mismos del envío)", async () => {
    const clienta = await crearUsuario();
    const almacen = await crearAdmin("almacen");
    const auxiliar = await crearAdmin("auxiliar");
    const { p, dev } = await conReclamacion("defecto");
    const pieza = [{ item_id: p.itemIds[0], cantidad: 1 }];

    expect(codigoDe(await reponer(dev, pieza, { quien: clienta }))).toBe("ROL_INSUFICIENTE");
    expect((await devolucion(dev)).estado).toBe("solicitada");
    expect(datos(await reponer(dev, pieza, { quien: almacen }))).toMatchObject({ ok: true, ya_repuesta: false });

    const otra = await conReclamacion("defecto");
    expect(
      datos(await reponer(otra.dev, [{ item_id: otra.p.itemIds[0], cantidad: 1 }], { quien: auxiliar })),
    ).toMatchObject({ ok: true });
  });

  it("sin pieza para reponer: STOCK_INSUFICIENTE y nada cambia (tampoco lo de otra pieza que sí había)", async () => {
    const { p, dev } = await conReclamacion("defecto", [{ precio: 300 }, { precio: 200 }], {
      piezas: () => null, // todo el pedido
    });
    // La segunda pieza ya no tiene nada disponible: lo que queda está apartado para otras clientas.
    await sql("update public.inventario set stock_actual = 2, stock_reservado = 2 where variante_id = $1", [
      p.varianteIds[1],
    ]);
    const antes = [await inventarioDe(p.varianteIds[0]), await inventarioDe(p.varianteIds[1])];

    const r = await reponer(dev, [
      { item_id: p.itemIds[0], cantidad: 1 },
      { item_id: p.itemIds[1], cantidad: 1 },
    ]);
    expect(codigoDe(r)).toBe("STOCK_INSUFICIENTE");
    expect([await inventarioDe(p.varianteIds[0]), await inventarioDe(p.varianteIds[1])]).toEqual(antes);
    expect(await movimientos(p.id)).toEqual([]);
    expect((await devolucion(dev)).estado).toBe("solicitada");
    expect(await tiposDeAviso(p.id)).not.toContain("reposicion_enviada");

    // Con la que sí hay, se repone solo esa.
    datos(await reponer(dev, [{ item_id: p.itemIds[0], cantidad: 1 }]));
    expect((await inventarioDe(p.varianteIds[0])).stock_actual).toBe(antes[0].stock_actual - 1);
  });

  it("validaciones: solo una reclamación abierta, sus piezas y cuántas, la guía y la paquetería", async () => {
    const { p, dev } = await conReclamacion("defecto", [{ precio: 300, cantidad: 2 }, { precio: 200 }]);
    const pieza = [{ item_id: p.itemIds[0], cantidad: 1 }];

    // Piezas: de la reclamación, sin repetir y sin pasar de lo que compró.
    expect(codigoDe(await reponer(dev, null))).toBe("PIEZAS_REPOSICION_INVALIDAS");
    expect(codigoDe(await reponer(dev, []))).toBe("PIEZAS_REPOSICION_INVALIDAS");
    expect(codigoDe(await reponer(dev, [{ item_id: p.itemIds[1], cantidad: 1 }]))).toBe(
      "PIEZAS_REPOSICION_INVALIDAS",
    );
    expect(codigoDe(await reponer(dev, [{ item_id: p.itemIds[0], cantidad: 3 }]))).toBe(
      "PIEZAS_REPOSICION_INVALIDAS",
    );
    expect(codigoDe(await reponer(dev, [{ item_id: p.itemIds[0], cantidad: 0 }]))).toBe(
      "PIEZAS_REPOSICION_INVALIDAS",
    );
    expect(codigoDe(await reponer(dev, [...pieza, ...pieza]))).toBe("PIEZAS_REPOSICION_INVALIDAS");
    expect(
      codigoDe(await reponer(dev, [{ item_id: "no-es-uuid", cantidad: 1 } as unknown as Pieza])),
    ).toBe("PIEZAS_REPOSICION_INVALIDAS");
    // Guía y paquetería.
    expect(codigoDe(await reponer(dev, pieza, { guia: "ab" }))).toBe("GUIA_INVALIDA");
    expect(codigoDe(await reponer(dev, pieza, { paqueteria: "dhl" }))).toBe("PAQUETERIA_INVALIDA");
    expect((await devolucion(dev)).estado).toBe("solicitada");

    // Las dos piezas de un renglón de 2.
    datos(await reponer(dev, [{ item_id: p.itemIds[0], cantidad: 2 }]));
    expect((await movimientos(p.id)).map((m) => m.delta)).toEqual([-2]);

    // Ya repuesta: ni compensación ligada ni rechazo (es una u otra, T&C 7.3).
    expect(
      codigoDe(
        await jefa.sb.rpc("registrar_compensacion_manual", {
          p_pedido_id: p.id,
          p_causa: "defecto",
          p_monto_de_pago: 100,
          p_opciones: ["reembolso"],
          p_nota: "También quiere reembolso (T18)",
          p_reclamado_en: new Date(Date.now() - 3600_000).toISOString(),
          p_devolucion_id: dev,
        }),
      ),
    ).toBe("OPCION_NO_DISPONIBLE");
    expect(
      codigoDe(await jefa.sb.rpc("rechazar_devolucion", {
        p_devolucion_id: dev, p_motivo: "no_procede", p_nota: "Ya se le repuso la pieza (T18)",
      })),
    ).toBe("DEVOLUCION_NO_RECIBIBLE");

    // Una revocación (8.1) no se repone: se devuelve y se reembolsa.
    const rev = idDeDevolucion(
      await jefa.sb.rpc("registrar_devolucion_panel", {
        p_pedido_id: p.id,
        p_tipo: "revocacion",
        p_origen: "correo",
        p_avisado_en: new Date(Date.now() - 1800_000).toISOString(),
        p_item_ids: [p.itemIds[1]],
        p_nota: "Ya no la quiere (T18)",
      }),
    );
    expect(codigoDe(await reponer(rev, [{ item_id: p.itemIds[1], cantidad: 1 }]))).toBe("REPOSICION_NO_APLICA");

    // Una reclamación ya compensada (eligió el reembolso) tampoco.
    const c = await conReclamacion("defecto");
    datos(
      await jefa.sb.rpc("registrar_compensacion_manual", {
        p_pedido_id: c.p.id,
        p_causa: "defecto",
        p_monto_de_pago: 100,
        p_opciones: ["reembolso"],
        p_nota: "Eligió el reembolso (T18)",
        p_reclamado_en: new Date(Date.now() - 3600_000).toISOString(),
        p_devolucion_id: c.dev,
      }),
    );
    expect(codigoDe(await reponer(c.dev, [{ item_id: c.p.itemIds[0], cantidad: 1 }]))).toBe(
      "REPOSICION_NO_APLICA",
    );
    // Ni una que no existe.
    expect(codigoDe(await reponer("00000000-0000-0000-0000-000000000000", pieza))).toBe("REPOSICION_NO_APLICA");
  });

  it("paquete perdido con reposición: el pedido no se cancela y sigue en camino (D10)", async () => {
    const { p, dev } = await conReclamacion("paquete_perdido", [{ precio: 300 }, { precio: 200 }], {
      entregado: false,
      piezas: () => null,
    });
    datos(
      await reponer(
        dev,
        p.itemIds.map((item_id) => ({ item_id, cantidad: 1 })),
        { guia: "GUIA-PERDIDO-2", paqueteria: "fedex" },
      ),
    );
    const pe = await pedidoDe(p.id);
    expect(pe).toMatchObject({ estado: "enviado", cancelado_en: null, cancelado_origen: null });
    const [{ regreso }] = await sql<{ regreso: Date | null }>(
      "select regreso_pendiente_desde as regreso from public.pedidos where id = $1",
      [p.id],
    );
    expect(regreso).toBeNull();
    expect(await compensacionesDe(p.id)).toEqual([]);
    expect((await movimientos(p.id)).map((m) => m.delta)).toEqual([-1, -1]);
    expect(await devolucion(dev)).toMatchObject({
      estado: "repuesta",
      reposicion_guia: "GUIA-PERDIDO-2",
      reposicion_paqueteria: "fedex",
    });
  });

  // B4-bis T18b (n.º 2): o la pieza nueva o el reembolso (T&C 7.3), no los dos. Si la pieza nueva también se
  // pierde, la salida es una reclamación nueva y la compensación manual, con su constancia.
  it("paquete perdido ya repuesto: cancelarlo por «paquete perdido» da REPOSICION_HECHA; la compensación manual sigue libre", async () => {
    const { p, dev } = await conReclamacion("paquete_perdido", [{ precio: 300 }], {
      entregado: false,
      piezas: () => null,
    });
    datos(await reponer(dev, [{ item_id: p.itemIds[0], cantidad: 1 }]));
    const cancelar = await jefa.sb.rpc("cancelar_pedido_panel", {
      p_pedido_id: p.id,
      p_motivo: "paquete_perdido",
      p_destino: "ofrecer_eleccion",
      p_constancia: { medio: "whatsapp", fecha: hoyCentro(), telefono_coincide: true, nota: "La pieza nueva también se perdió" },
    });
    expect(codigoDe(cancelar)).toBe("REPOSICION_HECHA");
    expect(await pedidoDe(p.id)).toMatchObject({ estado: "enviado", cancelado_en: null });
    expect(await compensacionesDe(p.id)).toEqual([]);

    // La salida a propósito, con constancia: la compensación manual del pedido (sin la reclamación repuesta).
    datos(
      await jefa.sb.rpc("registrar_compensacion_manual", {
        p_pedido_id: p.id,
        p_causa: "paqueteria",
        p_monto_de_pago: 100,
        p_opciones: ["reembolso"],
        p_nota: "La pieza nueva también se perdió; eligió el reembolso (T18b)",
        p_reclamado_en: new Date(Date.now() - 3600_000).toISOString(),
        p_devolucion_id: null,
      }),
    );
    expect((await compensacionesDe(p.id)).map((c) => [c.causa, c.monto_de_pago])).toEqual([["paqueteria", 100]]);
  });

  /** Mixto atrasado (existencia de $300 y preventa de $100) con lo de existencia ya enviado aparte. */
  async function mixtoConExistenciaFuera(): Promise<{ p: PedidoPrueba; existencia: string; preventa: string }> {
    // Comprado hace un mes: los avisos del panel son de una hora atrás (B7-ter T1, D-a).
    const p = await pedirDeHaceUnMes([{ precio: 300 }, { precio: 100, preventa: true }]);
    const [existencia, preventa] = p.itemIds;
    await pagar(jefa, p.pagoId);
    await atrasar([preventa], 1);
    const cargo = datos<{ pago_id: string }>(
      await DB.rpc("pedir_envio_existencia", { p_numero: p.numero, p_token: p.token, p_auth_uid: null }),
    );
    await pagar(jefa, cargo.pago_id);
    datos(
      await jefa.sb.rpc("enviar_lo_de_existencia", { p_pedido_id: p.id, p_paqueteria: "estafeta", p_guia: "GUIA-T13-EX" }),
    );
    return { p, existencia, preventa };
  }

  /** Llega la preventa, liquida su saldo y sale en su propio paquete («enviado»). */
  async function saleLaPreventa(p: PedidoPrueba, preventa: string): Promise<void> {
    datos(await jefa.sb.rpc("registrar_llegada", { p_pedido_id: p.id, p_item_ids: [preventa] }));
    await pagar(jefa, (await pagoSaldo(p.id))!.id as string);
    expect((await pedidoDe(p.id)).estado).toBe("pagado");
    await enviar(p.id);
  }

  const cancelarEnCamino = (p: PedidoPrueba, motivo: "paquete_perdido" | "paquete_regreso", nota: string) =>
    jefa.sb.rpc("cancelar_pedido_panel", {
      p_pedido_id: p.id,
      p_motivo: motivo,
      p_destino: "ofrecer_eleccion",
      p_constancia: { medio: "whatsapp", fecha: hoyCentro(), telefono_coincide: true, nota },
    });

  // B5 T13 (2): REPOSICION_HECHA mira el envío que se da por perdido, no todo el pedido. En un mixto
  // atrasado, lo de existencia sale aparte, se pierde y se repone; después sale la preventa y ese
  // paquete también se pierde: la reposición fue de otro envío, así que no es REPOSICION_HECHA.
  // Mientras lo que va en camino es lo de existencia ya repuesto, sí se bloquea.
  // B5 T13 (revisión): cancelar todo el pedido devolvería también lo de existencia (la pieza nueva que
  // ya se le mandó): EXISTENCIA_YA_ENVIADA. La salida es la reclamación del paquete de la preventa,
  // que compensa solo lo de ella (T&C 7.3: la pieza nueva o el reembolso, no los dos).
  it("mixto con los dos paquetes perdidos: la reposición de lo de existencia no bloquea el envío de la preventa", async () => {
    const { p, existencia, preventa } = await mixtoConExistenciaFuera();
    const dev = idDeDevolucion(
      await jefa.sb.rpc("registrar_devolucion_panel", {
        p_pedido_id: p.id,
        p_tipo: "paquete_perdido",
        p_origen: "whatsapp",
        p_avisado_en: new Date(Date.now() - 3600_000).toISOString(),
        p_item_ids: [existencia],
        p_nota: "No llegó el paquete de lo de existencia (T13)",
      }),
    );
    datos(await reponer(dev, [{ item_id: existencia, cantidad: 1 }], { guia: "GUIA-T13-EX2", paqueteria: "estafeta" }));

    // Lo de existencia (ya repuesto) sigue en camino: ese envío ya se repuso.
    expect(codigoDe(await cancelarEnCamino(p, "paquete_perdido", "Tampoco llegó la pieza nueva"))).toBe(
      "REPOSICION_HECHA",
    );
    expect((await pedidoDe(p.id)).estado).toBe("preventa_anticipo");

    await saleLaPreventa(p, preventa);

    // Ese paquete (la preventa) también se pierde: la reposición de antes fue de otro envío (no es
    // REPOSICION_HECHA), pero cancelar todo le devolvería también lo de existencia que ya se le repuso.
    expect(
      codigoDe(await cancelarEnCamino(p, "paquete_perdido", "Se perdió el paquete de la preventa; eligió cancelar")),
    ).toBe("EXISTENCIA_YA_ENVIADA");
    expect((await pedidoDe(p.id)).estado).toBe("enviado");
    expect(await compensacionesDe(p.id)).toEqual([]);
    expect(await devolucion(dev)).toMatchObject({ estado: "repuesta" });

    // La salida: la reclamación del paquete de la preventa, compensada solo por lo de ella ($100).
    const devPreventa = idDeDevolucion(
      await jefa.sb.rpc("registrar_devolucion_panel", {
        p_pedido_id: p.id,
        p_tipo: "paquete_perdido",
        p_origen: "whatsapp",
        p_avisado_en: new Date(Date.now() - 3600_000).toISOString(),
        p_item_ids: [preventa],
        p_nota: "No llegó el paquete de la preventa (T13)",
      }),
    );
    datos(
      await jefa.sb.rpc("registrar_compensacion_manual", {
        p_pedido_id: p.id,
        p_causa: "paqueteria",
        p_monto_de_pago: 100,
        p_opciones: ["reembolso", "credito"],
        p_nota: "Paquete de la preventa perdido; eligió el reembolso",
        p_reclamado_en: new Date(Date.now() - 3600_000).toISOString(),
        p_devolucion_id: devPreventa,
      }),
    );
    expect((await compensacionesDe(p.id)).map((c) => [c.causa, c.monto_de_pago])).toEqual([["paqueteria", 100]]);
    expect(await devolucion(devPreventa)).toMatchObject({ estado: "compensada" });
    expect(await i7Rotos()).toEqual([]);
  }, 180_000);

  // B5 T13 (revisión): ya lo pasaba en la 0048. Lo de existencia ya entregado («Ya las recibí») y el
  // paquete de la preventa perdido o de regreso: cancelar todo le devolvía los $500 (también los $300
  // de lo que ya tiene). Ahora se frena y no nace ninguna compensación.
  it("mixto con lo de existencia ya recibido: el paquete de la preventa perdido o de regreso no cancela todo", async () => {
    const { p, preventa } = await mixtoConExistenciaFuera();
    datos(await jefa.sb.rpc("marcar_existencia_entregada", { p_pedido_id: p.id }));
    await saleLaPreventa(p, preventa);

    expect(codigoDe(await cancelarEnCamino(p, "paquete_perdido", "Se perdió el paquete de la preventa"))).toBe(
      "EXISTENCIA_YA_ENVIADA",
    );
    expect(codigoDe(await cancelarEnCamino(p, "paquete_regreso", "Regresó el paquete de la preventa"))).toBe(
      "EXISTENCIA_YA_ENVIADA",
    );
    expect((await pedidoDe(p.id)).estado).toBe("enviado");
    expect(await compensacionesDe(p.id)).toEqual([]);
  }, 180_000);

  // B5 T13 (revisión): la rama de en medio cuando sí frena. Lo de existencia salió aparte (y no se
  // perdió); la preventa sale, se pierde y se repone; la pieza nueva también se pierde: ese envío ya
  // se repuso, así que es REPOSICION_HECHA.
  it("mixto con lo de existencia enviado aparte: la preventa ya repuesta y perdida otra vez da REPOSICION_HECHA", async () => {
    const { p, preventa } = await mixtoConExistenciaFuera();
    await saleLaPreventa(p, preventa);
    const dev = idDeDevolucion(
      await jefa.sb.rpc("registrar_devolucion_panel", {
        p_pedido_id: p.id,
        p_tipo: "paquete_perdido",
        p_origen: "whatsapp",
        p_avisado_en: new Date(Date.now() - 3600_000).toISOString(),
        p_item_ids: [preventa],
        p_nota: "No llegó el paquete de la preventa (T13)",
      }),
    );
    // La pieza nueva de la preventa sale del inventario: que haya una disponible.
    await sql("update public.inventario set stock_actual = stock_actual + 1 where variante_id = $1", [
      p.varianteIds[1],
    ]);
    datos(await reponer(dev, [{ item_id: preventa, cantidad: 1 }], { guia: "GUIA-T13-PV2", paqueteria: "estafeta" }));

    expect(codigoDe(await cancelarEnCamino(p, "paquete_perdido", "Tampoco llegó la pieza nueva"))).toBe(
      "REPOSICION_HECHA",
    );
    expect((await pedidoDe(p.id)).estado).toBe("enviado");
    expect(await compensacionesDe(p.id)).toEqual([]);
  }, 180_000);

  // B5 T13 (2): si la preventa se cae, el pedido queda «enviado» con solo lo de existencia (su paquete es
  // el que va en camino): ese envío ya se repuso y la guarda lo sigue viendo.
  it("mixto cuya preventa se cayó: el único envío es lo de existencia ya repuesto y sigue dando REPOSICION_HECHA", async () => {
    const { p, existencia, preventa } = await mixtoConExistenciaFuera();
    const dev = idDeDevolucion(
      await jefa.sb.rpc("registrar_devolucion_panel", {
        p_pedido_id: p.id,
        p_tipo: "paquete_perdido",
        p_origen: "whatsapp",
        p_avisado_en: new Date(Date.now() - 3600_000).toISOString(),
        p_item_ids: [existencia],
        p_nota: "No llegó el paquete de lo de existencia (T13)",
      }),
    );
    datos(await reponer(dev, [{ item_id: existencia, cantidad: 1 }]));
    datos(
      await jefa.sb.rpc("cancelar_preventa_renglones", {
        p_pedido_id: p.id,
        p_item_ids: [preventa],
        p_causa: "proveedor",
        p_motivo: "El proveedor canceló (prueba B5 T13)",
      }),
    );
    expect((await pedidoDe(p.id)).estado).toBe("enviado");

    expect(codigoDe(await cancelarEnCamino(p, "paquete_perdido", "Tampoco llegó la pieza nueva"))).toBe(
      "REPOSICION_HECHA",
    );
    expect((await pedidoDe(p.id)).estado).toBe("enviado");
  }, 180_000);

  it("un pedido cancelado (eligió el reembolso) ya no se repone", async () => {
    const { p, dev } = await conReclamacion("paquete_perdido", [{ precio: 300 }], { entregado: false });
    await sql("update public.pedidos set estado = 'cancelado', cancelado_en = now() where id = $1", [p.id]);
    expect(codigoDe(await reponer(dev, [{ item_id: p.itemIds[0], cantidad: 1 }]))).toBe("REPOSICION_NO_APLICA");
  });

  it("con la tienda encendida el aviso nace vivo y el correo dice qué pieza va, la guía y quién paga el envío", async () => {
    const { p, dev } = await conReclamacion("distinto");
    const { rows: renglon } = await DB.from("pedido_items")
      .select("producto_nombre")
      .eq("id", p.itemIds[0])
      .then((r) => ({ rows: r.data ?? [] }));
    const nombre = String(renglon[0].producto_nombre);

    const avisos = await enTransaccion(async (c: Client) => {
      await fijarActivo(c, true);
      await comoUsuario(c, jefa.userId);
      await c.query("select public.reponer_pieza($1, $2::jsonb, 'GUIA-T18-9', 'estafeta')", [
        dev,
        JSON.stringify([{ item_id: p.itemIds[0], cantidad: 1 }]),
      ]);
      await comoPostgres(c);
      const { rows } = await c.query<{
        tipo: string;
        para: string;
        datos: Record<string, unknown>;
        descartado_en: Date | null;
        premisa: boolean;
        render: Render;
      }>(
        `select a.tipo, a.para, a.datos, a.descartado_en, public._premisa_aviso(a) as premisa,
                public._render_aviso(a) as render
           from public.avisos a where a.pedido_id = $1 and a.creado_en = now() order by a.id`,
        [p.id],
      );
      return rows;
    });

    // Un solo aviso, a la clienta y vivo; ninguno de dinero.
    expect(avisos.map((a) => a.tipo)).toEqual(["reposicion_enviada"]);
    const [a] = avisos;
    expect(a).toMatchObject({ para: "clienta", descartado_en: null, premisa: true });
    expect(a.datos).toMatchObject({
      devolucion_id: dev,
      guia: "GUIA-T18-9",
      paqueteria: "estafeta",
      piezas: [{ producto_nombre: nombre, cantidad: 1 }],
    });
    const correo = PLANTILLAS.reposicion_enviada(a.render, SITIO);
    expect(correo.asunto).toMatch(/^Te enviamos otra pieza · /);
    const t = correo.parrafos.join("\n");
    expect(t).toContain(`1 × ${nombre}`);
    expect(t).toContain("GUIA-T18-9");
    expect(t).toContain("Estafeta");
    expect(t).toContain(ENVIOS_CAMBIO);
    // La bonificación de 9.4 sigue a su alcance (7.3: «además de la bonificación»).
    expect(t).toContain("bonificación de al menos el 20 %");
  });

  it("«Mi pedido» muestra la reposición con sus piezas y la guía", async () => {
    const { p, dev } = await conReclamacion("distinto");
    datos(await reponer(dev, [{ item_id: p.itemIds[0], cantidad: 1 }], { guia: "GUIA-MI-1", paqueteria: "correos" }));
    const mi = datos<{
      cancelar: {
        reposiciones: {
          id: string;
          tipo: string;
          repuesta_en: string;
          guia: string | null;
          paqueteria: string | null;
          piezas: { producto_nombre: string; variante_desc: string | null; cantidad: number }[];
        }[];
      };
    }>(await DB.rpc("mi_pedido", { p_numero: p.numero, p_token: p.token, p_auth_uid: null }));
    expect(mi.cancelar.reposiciones).toHaveLength(1);
    expect(mi.cancelar.reposiciones[0]).toMatchObject({
      id: dev,
      tipo: "distinto",
      guia: "GUIA-MI-1",
      paqueteria: "correos",
      piezas: [{ cantidad: 1 }],
    });
    expect(mi.cancelar.reposiciones[0].piezas[0].producto_nombre).toContain(" ");
    expect(mi.cancelar.reposiciones[0].repuesta_en).toBeTruthy();
  });
});
