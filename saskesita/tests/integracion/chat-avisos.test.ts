/**
 * 0053 · Avisos del chat (diseño 9; contrato 5.5, D27): un aviso por ronda, con 15 minutos y 7 días; la
 * premisa (si el otro lado ya leyó, si se borró el mensaje o la conversación, `tomar_avisos` lo descarta con
 * 'premisa'); el render (17 llaves, destinatarios, `ruta`, `tienda_primero`, `con_cuenta`, nunca el texto);
 * y `con_cuenta` en la rama de pedido. Los mensajes entran por `_chat_registrar_mensaje`, la interna de las
 * funciones de la clienta y del panel, con la tienda encendida DENTRO de la transacción (P2-1).
 * El envío de punta a punta a Mailpit lo suma P5·T7 en otro `describe`. Se SALTA sin Supabase local.
 */
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fijarActivo, fijarConfig, insertarAviso, sembrarPedido } from "../helpers/avisos-sql";
import { fijarMarcas, sembrarConversacion } from "../helpers/chat";
import { crearAdmin } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { enTransaccion } from "../helpers/pedido-confiable";
import { limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();
const SECRETO = `Mensaje secreto ${MARCA}`;
const LLAVES = [
  "compensaciones",
  "con_cuenta",
  "datos",
  "datos_bancarios",
  "devolucion",
  "pago",
  "para",
  "pedido",
  "preventa",
  "proveedor",
  "renglones",
  "saldo",
  "terminos_vigentes",
  "tiempos_entrega",
  "tienda",
  "tipo",
  "v",
];

interface AvisoChat {
  id: string;
  tipo: string;
  para: string;
  pedido_id: string | null;
  clave_idem: string;
  datos: { conversacion_id: string; mensaje_id: number };
  espera: number;
  caduca_siete: boolean;
  descartado: boolean;
  ultimo_error: string | null;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Render = Record<string, any>;

/** Un mensaje por la interna: mueve las marcas y encola los avisos como en la tienda web. */
async function escribir(
  c: Client,
  conv: string,
  autor: "clienta" | "tienda",
  pedidoId: string | null = null,
): Promise<number> {
  const { rows } = await c.query<{ r: { ok: boolean; mensaje_id?: number; error?: string } }>(
    `select public._chat_registrar_mensaje($1, $2, null, null, $3, $4, '{}'::uuid[], null) as r`,
    [conv, autor, pedidoId, SECRETO],
  );
  if (!rows[0].r.ok) throw new Error(`_chat_registrar_mensaje: ${rows[0].r.error}`);
  return Number(rows[0].r.mensaje_id);
}

/** Los avisos del chat de esa conversación, con la espera y la caducidad medidas en la base. */
async function avisos(c: Client, conv: string): Promise<AvisoChat[]> {
  const { rows } = await c.query<AvisoChat>(
    `select a.id::text, a.tipo, a.para, a.pedido_id, a.clave_idem, a.datos, a.ultimo_error,
            extract(epoch from a.enviar_desde - now())::int as espera,
            a.caduca_en = now() + interval '7 days' as caduca_siete,
            a.descartado_en is not null as descartado
       from public.avisos a
      where a.tipo in ('tienda_mensaje_nuevo', 'te_contestamos') and a.datos->>'conversacion_id' = $1
      order by a.id`,
    [conv],
  );
  return rows;
}

const premisa = async (c: Client, id: string): Promise<boolean> =>
  (await c.query<{ ok: boolean }>("select public._premisa_aviso(a) as ok from public.avisos a where a.id = $1", [id]))
    .rows[0].ok;

const render = async (c: Client, id: string): Promise<Render | null> =>
  (await c.query<{ r: Render | null }>("select public._render_aviso(a) as r from public.avisos a where a.id = $1", [id]))
    .rows[0].r;

let n = 0;
/** Una clienta con cuenta (sin usuario de Auth) y su correo. */
async function clienta(c: Client, nombre: string): Promise<{ id: string; email: string }> {
  const email = `${MARCA}-chat-av${n++}@saskesita.test`;
  const { rows } = await c.query<{ id: string }>(
    "insert into public.clientes (nombre, email) values ($1, $2) returning id",
    [nombre, email],
  );
  return { id: rows[0].id, email };
}

describe.skipIf(!HAY_DB)("Avisos del chat (0053 §7)", () => {
  beforeAll(async () => {
    await crearAdmin(); // al menos una administradora activa con correo: la red de seguridad de los destinatarios
  }, 60_000);

  afterAll(async () => {
    await limpiarTodo();
  }, 60_000);

  it("invitada: un aviso por ronda, con 15 minutos y 7 días; la tienda contesta con te_contestamos y su pedido", async () => {
    await enTransaccion(async (c) => {
      await fijarActivo(c, true);
      const p = await sembrarPedido(c);
      const conv = await sembrarConversacion({ pedidoId: p.id }, c);
      const m1 = await escribir(c, conv, "clienta");
      const m2 = await escribir(c, conv, "clienta"); // misma ronda: no encola
      expect(
        (await avisos(c, conv)).map(({ tipo, para, pedido_id, clave_idem, datos, espera, caduca_siete }) => ({
          tipo,
          para,
          pedido_id,
          clave_idem,
          datos,
          espera,
          caduca_siete,
        })),
      ).toEqual([
        {
          tipo: "tienda_mensaje_nuevo",
          para: "tienda",
          pedido_id: p.id,
          clave_idem: `chat:tienda:${m1}`,
          datos: { conversacion_id: conv, mensaje_id: m1 },
          espera: 900,
          caduca_siete: true,
        },
      ]);
      // La tienda lee: la ronda se cierra y el siguiente mensaje abre otra.
      await fijarMarcas(conv, { tienda_leyo_hasta: m2, tienda_sin_leer_desde: null }, c);
      const m3 = await escribir(c, conv, "clienta");
      const m4 = await escribir(c, conv, "tienda");
      await escribir(c, conv, "tienda"); // misma ronda del otro lado: no encola
      expect((await avisos(c, conv)).map((a) => [a.tipo, a.para, a.clave_idem, a.pedido_id, a.espera])).toEqual([
        ["tienda_mensaje_nuevo", "tienda", `chat:tienda:${m1}`, p.id, 900],
        ["tienda_mensaje_nuevo", "tienda", `chat:tienda:${m3}`, p.id, 900],
        ["te_contestamos", "clienta", `chat:clienta:${m4}`, p.id, 900],
      ]);
    });
  }, 60_000);

  it("cuenta: el aviso a la tienda lleva el pedido marcado en el mensaje (o ninguno); te_contestamos va sin pedido", async () => {
    await enTransaccion(async (c) => {
      await fijarActivo(c, true);
      const ana = await clienta(c, "Ana QA");
      const pe = await sembrarPedido(c);
      await c.query("update public.pedidos set cliente_id = $1, es_invitado = false where id = $2", [ana.id, pe.id]);
      const conv = await sembrarConversacion({ clienteId: ana.id }, c);
      const m1 = await escribir(c, conv, "clienta", pe.id);
      await fijarMarcas(conv, { tienda_leyo_hasta: m1, tienda_sin_leer_desde: null }, c);
      await escribir(c, conv, "clienta");
      await escribir(c, conv, "tienda");
      expect((await avisos(c, conv)).map((a) => [a.tipo, a.pedido_id])).toEqual([
        ["tienda_mensaje_nuevo", pe.id],
        ["tienda_mensaje_nuevo", null],
        ["te_contestamos", null],
      ]);
    });
  }, 60_000);

  it("la premisa: falsa si el otro lado ya leyó, si se borró el mensaje o la conversación; tomar_avisos descarta con 'premisa'", async () => {
    await enTransaccion(async (c) => {
      await fijarActivo(c, true);
      await fijarConfig(c, "avisos", "pausado", false);

      // Ya leído por la tienda: tomar_avisos lo descarta con 'premisa'.
      const p = await sembrarPedido(c);
      const conv = await sembrarConversacion({ pedidoId: p.id }, c);
      const m1 = await escribir(c, conv, "clienta");
      const [a1] = await avisos(c, conv);
      expect(await premisa(c, a1.id)).toBe(true);
      await fijarMarcas(conv, { tienda_leyo_hasta: m1, tienda_sin_leer_desde: null }, c);
      expect(await premisa(c, a1.id)).toBe(false);
      await c.query("update public.avisos set enviar_desde = now() - interval '1 minute' where id = $1", [a1.id]);
      const tomados = (await c.query<{ id: string }>("select id::text from public.tomar_avisos(20, $1)", [p.id])).rows;
      expect(tomados.map((t) => t.id)).not.toContain(a1.id);
      expect((await avisos(c, conv))[0]).toMatchObject({ descartado: true, ultimo_error: "premisa" });

      // te_contestamos: falsa en cuanto la clienta lee.
      const m2 = await escribir(c, conv, "tienda");
      const a2 = (await avisos(c, conv)).find((a) => a.tipo === "te_contestamos")!;
      expect(await premisa(c, a2.id)).toBe(true);
      await fijarMarcas(conv, { clienta_leyo_hasta: m2, clienta_sin_leer_desde: null }, c);
      expect(await premisa(c, a2.id)).toBe(false);

      // Se borró el mensaje.
      const p3 = await sembrarPedido(c);
      const conv3 = await sembrarConversacion({ pedidoId: p3.id }, c);
      const m3 = await escribir(c, conv3, "clienta");
      const [a3] = await avisos(c, conv3);
      await c.query("delete from public.mensajes where id = $1", [m3]);
      expect(await premisa(c, a3.id)).toBe(false);

      // Se borró la conversación (la cascada de una cuenta borrada, por ejemplo).
      const p4 = await sembrarPedido(c);
      const conv4 = await sembrarConversacion({ pedidoId: p4.id }, c);
      await escribir(c, conv4, "clienta");
      const [a4] = await avisos(c, conv4);
      await c.query("delete from public.conversaciones where id = $1", [conv4]);
      expect(await premisa(c, a4.id)).toBe(false);
      expect(await render(c, a4.id)).toBeNull();
    });
  }, 60_000);

  it("render de la invitada: 17 llaves, destinatarios de la tienda, ruta al panel y nunca el texto; tomar_avisos lo congela", async () => {
    await enTransaccion(async (c) => {
      await fijarActivo(c, true);
      await fijarConfig(c, "avisos", "pausado", false);
      await fijarConfig(c, "avisos", "correos_tienda", ["tienda-qa@saskesita.test"]);
      const p = await sembrarPedido(c);
      const conv = await sembrarConversacion({ pedidoId: p.id }, c);
      const m1 = await escribir(c, conv, "clienta");
      const [a1] = await avisos(c, conv);

      const r = (await render(c, a1.id))!;
      expect(Object.keys(r).sort()).toEqual(LLAVES);
      expect(r).toMatchObject({
        v: 1,
        tipo: "tienda_mensaje_nuevo",
        para: ["tienda-qa@saskesita.test"],
        tienda: { whatsapp: null, nombre: expect.any(String) },
        datos: {
          conversacion_id: conv,
          mensaje_id: m1,
          nombre: "QA",
          pedido_numero: p.numero,
          ruta: `/panel/mensajes/${conv}`,
          tienda_primero: false,
        },
        pedido: { id: p.id, numero: p.numero },
        con_cuenta: false,
        terminos_vigentes: null,
        pago: null,
        datos_bancarios: null,
        preventa: null,
        devolucion: null,
        saldo: null,
        tiempos_entrega: null,
        renglones: [],
        compensaciones: [],
      });
      expect(Object.keys(r.pedido).sort()).toEqual(["id", "numero"]);
      expect(JSON.stringify(r)).not.toContain(SECRETO);

      // «Correos de la tienda» vacío: las administradoras activas con correo, por correo.
      await fijarConfig(c, "avisos", "correos_tienda", []);
      const { rows } = await c.query<{ correos: string[] }>(
        `select coalesce(array_agg(ua.email order by ua.email), '{}') as correos
           from public.usuarios_admin ua
          where ua.activo and ua.rol = 'administradora' and ua.email is not null`,
      );
      expect(rows[0].correos.length).toBeGreaterThan(0);
      expect((await render(c, a1.id))!.para).toEqual(rows[0].correos);

      // La tienda contesta: a la invitada, a su correo y sin ruta (su botón sale del enlace, P5).
      await escribir(c, conv, "tienda");
      const a2 = (await avisos(c, conv)).find((a) => a.tipo === "te_contestamos")!;
      const r2 = (await render(c, a2.id))!;
      expect(Object.keys(r2).sort()).toEqual(LLAVES);
      expect(r2).toMatchObject({
        tipo: "te_contestamos",
        para: [p.email],
        datos: { nombre: "QA", pedido_numero: p.numero, ruta: null, tienda_primero: false },
        con_cuenta: false,
      });
      expect(JSON.stringify(r2)).not.toContain(SECRETO);

      // tomar_avisos lo toma (premisa verdadera) y congela este mismo render.
      await c.query("update public.avisos set enviar_desde = now() - interval '1 minute' where id = $1", [a2.id]);
      const { rows: tomado } = await c.query<{ id: string; render: Render }>(
        "select id::text, render from public.tomar_avisos(20, $1) where id = $2",
        [p.id, a2.id],
      );
      expect(tomado).toHaveLength(1);
      expect(tomado[0].render).toEqual(r2);
    });
  }, 60_000);

  it("render de la cuenta: la tienda escribió primero (tienda_primero), ruta a Mi cuenta, sin pedido; nombre sin espacios", async () => {
    await enTransaccion(async (c) => {
      await fijarActivo(c, true);
      const ana = await clienta(c, "  Ana QA  ");
      const conv = await sembrarConversacion({ clienteId: ana.id }, c);
      const t1 = await escribir(c, conv, "tienda"); // «Escribirle a la clienta» (diseño 5.5)
      const [a1] = await avisos(c, conv);
      const r = (await render(c, a1.id))!;
      expect(Object.keys(r).sort()).toEqual(LLAVES);
      expect(r).toMatchObject({
        tipo: "te_contestamos",
        para: [ana.email],
        datos: {
          conversacion_id: conv,
          mensaje_id: t1,
          nombre: "Ana QA",
          pedido_numero: null,
          ruta: "/cuenta/mensajes",
          tienda_primero: true,
        },
        pedido: null,
        con_cuenta: true,
      });

      // Ella contesta; lee; la tienda vuelve a escribir: ya no es «primero».
      const c1 = await escribir(c, conv, "clienta");
      await fijarMarcas(conv, { clienta_leyo_hasta: c1, clienta_sin_leer_desde: null }, c);
      await escribir(c, conv, "tienda");
      const a3 = (await avisos(c, conv)).filter((a) => a.tipo === "te_contestamos")[1];
      expect((await render(c, a3.id))!.datos.tienda_primero).toBe(false);

      // Sin nombre: null (las plantillas dicen «una clienta», P5).
      const sinNombre = await clienta(c, "   ");
      const conv2 = await sembrarConversacion({ clienteId: sinNombre.id }, c);
      await escribir(c, conv2, "clienta");
      const [b1] = await avisos(c, conv2);
      expect((await render(c, b1.id))!.datos).toMatchObject({ nombre: null, ruta: `/panel/mensajes/${conv2}` });
    });
  }, 60_000);

  it("la rama de pedido suma con_cuenta: false de invitada y true de una cuenta", async () => {
    await enTransaccion(async (c) => {
      const p = await sembrarPedido(c);
      const id = String(await insertarAviso(c, { pedidoId: p.id, tipo: "pedido_recibido" }));
      const r = (await render(c, id))!;
      expect(r).toMatchObject({ tipo: "pedido_recibido", con_cuenta: false });
      const ana = await clienta(c, "Ana QA");
      await c.query("update public.pedidos set cliente_id = $1 where id = $2", [ana.id, p.id]);
      expect((await render(c, id))!.con_cuenta).toBe(true);
    });
  }, 60_000);
});
