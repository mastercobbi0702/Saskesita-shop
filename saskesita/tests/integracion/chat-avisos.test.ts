/**
 * 0053 · Avisos del chat (diseño 9; contrato 5.5, D27): un aviso por ronda, con 15 minutos y 7 días; la
 * premisa (si el otro lado ya leyó, si se borró el mensaje o la conversación, `tomar_avisos` lo descarta con
 * 'premisa'); el render (17 llaves, destinatarios, `ruta`, `tienda_primero`, `con_cuenta`, nunca el texto);
 * y `con_cuenta` en la rama de pedido. Los mensajes entran por `_chat_registrar_mensaje`, la interna de las
 * funciones de la clienta y del panel, con la tienda encendida DENTRO de la transacción (P2-1).
 * El envío de punta a punta a Mailpit lo suma P5·T7 en otro `describe`. Se SALTA sin Supabase local.
 */
import type { Client } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { fijarActivo, fijarConfig, insertarAviso, sembrarPedido } from "../helpers/avisos-sql";
import { accesoChat, fijarMarcas, rpcEn, sembrarConversacion, sembrarFoto, sembrarMensaje } from "../helpers/chat";
import { crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { enTransaccion } from "../helpers/pedido-confiable";
import { limpiarTodo } from "../helpers/siembra";
import { procesarAvisos } from "@/lib/avisos/procesar";
import { borrarCorreosPara, correosPara, urlMailpit } from "../helpers/mailpit";

// P5·T7 (P5-6): el trabajador real habla con la base por este puente. Cada .rpc corre su función en la
// conexión de la transacción de la prueba (como postgres): ve lo sembrado y todo se deshace al final.
const puente = vi.hoisted(() => {
  const estado: { c: Client | null; llamadas: string[] } = { c: null, llamadas: [] };
  /** Las tres funciones que usa procesarAvisos, con sus argumentos con nombre, en el orden de su firma. */
  const FUNCIONES: Record<string, { sql: string; args: string[]; vacia?: boolean }> = {
    tomar_avisos: {
      sql: "select coalesce(jsonb_agg(to_jsonb(t) order by t.id), '[]'::jsonb) as data from public.tomar_avisos($1::integer, $2::uuid) t",
      args: ["p_limite", "p_pedido_id"],
    },
    registrar_acceso_aviso: {
      sql: "select public.registrar_acceso_aviso($1::bigint, $2::bytea) as data",
      args: ["p_aviso_id", "p_token_hash"],
    },
    marcar_aviso: {
      sql: "select public.marcar_aviso($1::bigint, $2::text, $3::text)",
      args: ["p_id", "p_resultado", "p_error"],
      vacia: true,
    },
  };
  const capturarError = vi.fn();
  function cliente(c: Client) {
    return {
      rpc: async (fn: string, args: Record<string, unknown> = {}) => {
        estado.llamadas.push(fn);
        const f = FUNCIONES[fn];
        if (!f) return { data: null, error: { code: "PUENTE", message: `el puente no conoce ${fn}` } };
        try {
          const { rows } = await c.query<{ data?: unknown }>(f.sql, f.args.map((k) => args[k] ?? null));
          return { data: f.vacia ? null : (rows[0]?.data ?? null), error: null };
        } catch (e) {
          return { data: null, error: { code: "PUENTE", message: e instanceof Error ? e.message : String(e) } };
        }
      },
    };
  }
  return { estado, cliente, capturarError };
});
vi.mock("server-only", () => ({}));
vi.mock("@/lib/observabilidad", () => ({ capturarError: puente.capturarError }));
vi.mock("@/lib/supabase/admin", () => ({
  crearClienteAdmin: () => (puente.estado.c ? puente.cliente(puente.estado.c) : null),
}));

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

/**
 * Un mensaje por la interna: mueve las marcas y encola los avisos como en la tienda web. `visto` es el
 * `p_visto_hasta` de quien manda (lo último que tenía a la vista); nulo, no mueve su marca.
 */
async function escribir(
  c: Client,
  conv: string,
  autor: "clienta" | "tienda",
  pedidoId: string | null = null,
  visto: number | null = null,
): Promise<number> {
  const { rows } = await c.query<{ r: { ok: boolean; mensaje_id?: number; error?: string } }>(
    `select public._chat_registrar_mensaje($1, $2, null, null, $3, $4, '{}'::uuid[], $5) as r`,
    [conv, autor, pedidoId, SECRETO, visto],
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

/** La tienda lee hasta `hasta` como el panel: `marcar_leida_panel` con la sesión de `quien`. */
async function leeLaTienda(c: Client, quien: UsuarioPrueba, conv: string, hasta: number): Promise<void> {
  const r = await rpcEn(c, { userId: quien.userId }, "marcar_leida_panel", { p_conversacion_id: conv, p_hasta_id: hasta });
  if (r.error) throw new Error(`marcar_leida_panel: ${r.error}`);
}

/** La clienta de la cuenta de `quien` lee hasta `hasta` como la tienda web: `marcar_leida_clienta` (service role). */
async function leeLaClienta(c: Client, quien: UsuarioPrueba, hasta: number): Promise<void> {
  const r = await rpcEn<{ ok: boolean; error?: string }>(c, "servidor", "marcar_leida_clienta", {
    ...accesoChat({ numero: null, authUid: quien.userId }),
    p_hasta_id: hasta,
  });
  if (r.error || !r.data?.ok) throw new Error(`marcar_leida_clienta: ${r.error ?? r.data?.error}`);
}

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
  let jefa: UsuarioPrueba;
  let ana: UsuarioPrueba;

  beforeAll(async () => {
    // Al menos una administradora activa con correo (la red de seguridad de los destinatarios), que además
    // lee en el panel; y una clienta con cuenta y usuario de Auth, que lee en «Mi cuenta → Mensajes».
    [jefa, ana] = await Promise.all([crearAdmin(), crearUsuario()]);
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
      // Una sola foto de la base para la lista de administradoras y el render (otra suite puede crear o
      // borrar administradoras en medio).
      await c.query("set transaction isolation level repeatable read");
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

      // Una administradora inactiva y una auxiliar activa, con su correo: ninguna recibe el aviso.
      const INACTIVA = `${MARCA}-chat-admin-inactiva@saskesita.test`;
      const AUXILIAR = `${MARCA}-chat-auxiliar@saskesita.test`;
      await c.query(
        `insert into public.usuarios_admin (nombre, email, rol, activo)
         values ('Inactiva QA', $1, 'administradora', false), ('Auxiliar QA', $2, 'auxiliar', true)`,
        [INACTIVA, AUXILIAR],
      );

      // «Correos de la tienda» vacío: las administradoras activas con correo, por correo.
      await fijarConfig(c, "avisos", "correos_tienda", []);
      const { rows } = await c.query<{ correos: string[] }>(
        `select coalesce(array_agg(ua.email order by ua.email), '{}') as correos
           from public.usuarios_admin ua
          where ua.activo and ua.rol = 'administradora' and ua.email is not null`,
      );
      expect(rows[0].correos.length).toBeGreaterThan(0);
      const paraTienda = (await render(c, a1.id))!.para;
      expect(paraTienda).not.toContain(INACTIVA);
      expect(paraTienda).not.toContain(AUXILIAR);
      expect(paraTienda).toEqual(rows[0].correos);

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

  // Revisión de la rama, A1 (D2-1): una lectura a medias deja la ronda abierta y el aviso de su primer mensaje con
  // la premisa falsa. Quien lee a medias encola el aviso del primer mensaje que le quedó sin leer, con el mismo tipo,
  // la misma carga y la misma clave que el de la ronda (idempotente), a los 15 minutos de ese mensaje.
  it("lectura a medias de la tienda: encola el aviso del primer mensaje que quedó sin leer; el de antes pierde la premisa", async () => {
    await enTransaccion(async (c) => {
      await fijarActivo(c, true);
      const p = await sembrarPedido(c);
      const conv = await sembrarConversacion({ pedidoId: p.id }, c);
      const m1 = await escribir(c, conv, "clienta");
      const m2 = await escribir(c, conv, "clienta");
      await leeLaTienda(c, jefa, conv, m1);
      const lista = await avisos(c, conv);
      expect(
        lista.map(({ tipo, para, pedido_id, clave_idem, datos, espera, caduca_siete, descartado }) => ({
          tipo,
          para,
          pedido_id,
          clave_idem,
          datos,
          espera,
          caduca_siete,
          descartado,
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
          descartado: false,
        },
        {
          tipo: "tienda_mensaje_nuevo",
          para: "tienda",
          pedido_id: p.id,
          clave_idem: `chat:tienda:${m2}`,
          datos: { conversacion_id: conv, mensaje_id: m2 },
          espera: 900,
          caduca_siete: true,
          descartado: false,
        },
      ]);
      expect(await premisa(c, lista[0].id)).toBe(false);
      expect(await premisa(c, lista[1].id)).toBe(true);

      // tomar_avisos descarta el de m1 con 'premisa' y toma el de m2.
      await c.query("update public.avisos set enviar_desde = now() - interval '1 minute' where datos->>'conversacion_id' = $1", [
        conv,
      ]);
      const tomados = (await c.query<{ id: string }>("select id::text from public.tomar_avisos(20, $1)", [p.id])).rows;
      expect(tomados.map((t) => t.id)).toEqual([lista[1].id]);
      expect((await avisos(c, conv))[0]).toMatchObject({ descartado: true, ultimo_error: "premisa" });

      // Al leer m2, la ronda se cierra: su aviso también pierde la premisa y no se encola nada más.
      await leeLaTienda(c, jefa, conv, m2);
      expect(await premisa(c, lista[1].id)).toBe(false);
      expect(await avisos(c, conv)).toHaveLength(2);
    });
  }, 60_000);

  it("el aviso de la lectura a medias sale a los 15 minutos de su mensaje, o ya si pasaron", async () => {
    await enTransaccion(async (c) => {
      await fijarActivo(c, true);
      const ahora = (await c.query<{ a: Date }>("select now() as a")).rows[0].a.getTime();
      const hace = (min: number) => new Date(ahora - min * 60_000);
      const p = await sembrarPedido(c);
      const conv = await sembrarConversacion({ pedidoId: p.id }, c);
      const viejo1 = await sembrarMensaje({ conversacionId: conv, autor: "clienta", creadoEn: hace(120) }, c);
      const viejo2 = await sembrarMensaje({ conversacionId: conv, autor: "clienta", creadoEn: hace(60) }, c);
      const reciente = await sembrarMensaje({ conversacionId: conv, autor: "clienta", creadoEn: hace(5) }, c);
      await fijarMarcas(conv, { tienda_sin_leer_desde: hace(120), ultimo_mensaje_en: hace(5), ultimo_autor: "clienta" }, c);
      await leeLaTienda(c, jefa, conv, viejo1);
      await leeLaTienda(c, jefa, conv, viejo2);
      expect((await avisos(c, conv)).map((a) => [a.clave_idem, a.espera, a.caduca_siete])).toEqual([
        [`chat:tienda:${viejo2}`, 0, true],
        [`chat:tienda:${reciente}`, 600, true],
      ]);
    });
  }, 60_000);

  it("lectura a medias de la clienta (el espejo): te_contestamos del primero que quedó sin leer; sigue «te escribió»", async () => {
    await enTransaccion(async (c) => {
      await fijarActivo(c, true);
      const conv = await sembrarConversacion({ clienteId: ana.clienteId! }, c);
      const t1 = await escribir(c, conv, "tienda"); // la tienda escribe primero (diseño 5.5)
      const t2 = await escribir(c, conv, "tienda");
      await leeLaClienta(c, ana, t1);
      const lista = await avisos(c, conv);
      expect(lista.map((a) => [a.tipo, a.para, a.pedido_id, a.clave_idem, a.datos, a.espera, a.caduca_siete])).toEqual([
        ["te_contestamos", "clienta", null, `chat:clienta:${t1}`, { conversacion_id: conv, mensaje_id: t1 }, 900, true],
        ["te_contestamos", "clienta", null, `chat:clienta:${t2}`, { conversacion_id: conv, mensaje_id: t2 }, 900, true],
      ]);
      expect(await premisa(c, lista[0].id)).toBe(false);
      expect(await premisa(c, lista[1].id)).toBe(true);
      // Ella no ha escrito: el que queda también es «Saskesita te escribió» (diseño 9, opción 1).
      expect((await render(c, lista[1].id))!.datos).toMatchObject({ mensaje_id: t2, tienda_primero: true });

      await leeLaClienta(c, ana, t2);
      expect(await premisa(c, lista[1].id)).toBe(false);
      expect(await avisos(c, conv)).toHaveLength(2);
    });
  }, 60_000);

  it("quien manda con p_visto_hasta a medias recibe el aviso del primer mensaje que no vio, de los dos lados", async () => {
    await enTransaccion(async (c) => {
      await fijarActivo(c, true);
      const pe = await sembrarPedido(c);
      await c.query("update public.pedidos set cliente_id = $1, es_invitado = false where id = $2", [ana.clienteId, pe.id]);
      const conv = await sembrarConversacion({ clienteId: ana.clienteId! }, c);
      const t1 = await escribir(c, conv, "tienda");
      const t2 = await escribir(c, conv, "tienda");
      // La clienta contesta habiendo visto solo t1: abre la ronda de la tienda y t2 le queda sin leer.
      const c1 = await escribir(c, conv, "clienta", null, t1);
      // Otra de la clienta, del pedido; la tienda contesta habiendo visto solo c1: c2 le queda sin leer.
      const c2 = await escribir(c, conv, "clienta", pe.id, t1);
      await escribir(c, conv, "tienda", null, c1);
      const lista = await avisos(c, conv);
      expect(lista.map((a) => [a.tipo, a.pedido_id, a.clave_idem, a.espera])).toEqual([
        ["te_contestamos", null, `chat:clienta:${t1}`, 900],
        ["tienda_mensaje_nuevo", null, `chat:tienda:${c1}`, 900],
        ["te_contestamos", null, `chat:clienta:${t2}`, 900],
        ["tienda_mensaje_nuevo", pe.id, `chat:tienda:${c2}`, 900],
      ]);
      expect(await Promise.all(lista.map((a) => premisa(c, a.id)))).toEqual([false, false, true, true]);
    });
  }, 60_000);

  it("una lectura completa no encola nada, ni una marca que no sube", async () => {
    await enTransaccion(async (c) => {
      await fijarActivo(c, true);
      const conv = await sembrarConversacion({ clienteId: ana.clienteId! }, c);
      const m1 = await escribir(c, conv, "clienta");
      const m2 = await escribir(c, conv, "clienta");
      await leeLaTienda(c, jefa, conv, m2);
      await leeLaTienda(c, jefa, conv, m1);
      const t1 = await escribir(c, conv, "tienda", null, m2);
      const t2 = await escribir(c, conv, "tienda", null, m2);
      await leeLaClienta(c, ana, t2);
      await leeLaClienta(c, ana, t1);
      expect((await avisos(c, conv)).map((a) => a.clave_idem)).toEqual([`chat:tienda:${m1}`, `chat:clienta:${t1}`]);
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

// P5·T7 (diseño 9 y 15.1; contrato 5.11, P5-2 y P5-6): el envío con el trabajador real, procesarAvisos, por
// el puente, al Mailpit de la pila. Nunca lleva el texto ni las fotos; un correo por ronda; la invitada
// recibe su enlace propio con #mensajes; la cuenta, /cuenta/mensajes sin enlace privado; y si el otro lado
// ya leyó, el aviso se descarta con 'premisa' y no sale nada.
describe.skipIf(!HAY_DB)("Avisos del chat · el envío por el trabajador real (0053, P5·T7)", () => {
  const SITIO = "http://localhost:3100";
  const TIENDA = `${MARCA}-tienda-p5t7@saskesita.test`;
  let jefa: UsuarioPrueba;

  beforeAll(async () => {
    jefa = await crearAdmin(); // lee en el panel (A1)
  }, 60_000);

  afterAll(async () => {
    await limpiarTodo();
  }, 60_000);

  beforeEach(() => {
    vi.stubEnv("RESEND_API_KEY", "");
    vi.stubEnv("CORREO_PRUEBA_MAILPIT", urlMailpit());
    vi.stubEnv("SK_SECRETO_ENLACES", "desechable-chat");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", SITIO);
    puente.estado.llamadas = [];
    puente.capturarError.mockClear();
  });
  afterEach(() => {
    puente.estado.c = null;
    vi.unstubAllEnvs();
  });

  /** Aparta los pendientes ajenos que ya podían salir (se deshace con la transacción). */
  async function apartarAjenos(c: Client, conv: string): Promise<void> {
    await c.query(
      `update public.avisos set descartado_en = now(), ultimo_error = 'p5_t7_ajeno'
        where enviado_en is null and descartado_en is null and enviar_desde <= now()
          and coalesce(datos->>'conversacion_id', '') <> $1`,
      [conv],
    );
  }

  /** Los 15 minutos ya pasaron: los avisos pendientes de esa conversación pueden salir. */
  async function adelantar(c: Client, conv: string): Promise<void> {
    await c.query(
      `update public.avisos set enviar_desde = now() - interval '1 minute'
        where enviado_en is null and descartado_en is null and datos->>'conversacion_id' = $1`,
      [conv],
    );
  }

  /** El correo de `para` con ese asunto, con su texto y su HTML. Falla si no llega en 15 s. */
  async function mensajeDe(para: string, asunto: string): Promise<{ Text: string; HTML: string }> {
    const hasta = Date.now() + 15_000;
    for (;;) {
      const m = (await correosPara(para)).find((x) => x.Subject === asunto);
      if (m) return (await (await fetch(`${urlMailpit()}/api/v1/message/${m.ID}`)).json()) as { Text: string; HTML: string };
      if (Date.now() > hasta) throw new Error(`No llegó «${asunto}» a ${para} en Mailpit`);
      await new Promise((listo) => setTimeout(listo, 300));
    }
  }

  const enviados = async (c: Client, conv: string) =>
    (
      await c.query<{ tipo: string; enviado: boolean }>(
        `select tipo, enviado_en is not null as enviado from public.avisos
          where tipo in ('tienda_mensaje_nuevo', 'te_contestamos') and datos->>'conversacion_id' = $1 order by id`,
        [conv],
      )
    ).rows;

  it("invitada: a la tienda y a la clienta, un correo por ronda, sin el texto ni la foto; ella con su enlace a #mensajes", async () => {
    await enTransaccion(async (c) => {
      puente.estado.c = c;
      await fijarActivo(c, true);
      await fijarConfig(c, "avisos", "pausado", false);
      await fijarConfig(c, "avisos", "correos_tienda", [TIENDA]);
      const p = await sembrarPedido(c);
      const conv = await sembrarConversacion({ pedidoId: p.id }, c);
      const foto = await sembrarFoto({ conversacionId: conv, subidaPor: "clienta", confirmada: true }, c);
      const { rows } = await c.query<{ r: { ok: boolean; error?: string } }>(
        "select public._chat_registrar_mensaje($1, 'clienta', null, null, null, $2, $3::uuid[], null) as r",
        [conv, SECRETO, [foto.id]],
      );
      expect(rows[0].r.ok, rows[0].r.error).toBe(true);
      await escribir(c, conv, "clienta"); // misma ronda: no encola
      await apartarAjenos(c, conv);
      await adelantar(c, conv);
      await borrarCorreosPara(TIENDA);
      await borrarCorreosPara(p.email);

      // La tienda: «Tienes un mensaje nuevo de QA (pedido …)», con el botón al panel.
      expect(await procesarAvisos()).toEqual({ enviados: 1, fallidos: 0 });
      const t = await mensajeDe(TIENDA, `Tienes un mensaje nuevo de QA (pedido ${p.numero})`);
      expect(t.Text).toContain(
        "QA te escribió en la tienda web y nadie lo ha leído desde hace 15 minutos. Por seguridad, el mensaje no viene en este correo.",
      );
      expect(t.Text).toContain(`Abrir en el panel: ${SITIO}/panel/mensajes/${conv}`);
      for (const secreto of [SECRETO, foto.ruta, foto.id]) expect(`${t.Text}\n${t.HTML}`).not.toContain(secreto);
      expect(`${t.Text}\n${t.HTML}`).not.toMatch(/whatsapp|wa\.me|skp_/i);

      // La tienda contesta tres veces: un solo aviso y un solo correo a la clienta.
      for (let i = 0; i < 3; i++) await escribir(c, conv, "tienda");
      await adelantar(c, conv);
      expect(await procesarAvisos()).toEqual({ enviados: 1, fallidos: 0 });
      const m = await mensajeDe(p.email, "Saskesita te contestó");
      expect((await correosPara(p.email)).filter((x) => x.Subject === "Saskesita te contestó")).toHaveLength(1);
      expect(m.Text).toContain(
        `Tienes una respuesta de Saskesita sobre tu pedido ${p.numero}. Por seguridad, el mensaje no viene en este correo: léelo en «Mi pedido».`,
      );
      const href = m.Text.match(/Leer la respuesta: (\S+)/)?.[1] ?? "";
      expect(href).toMatch(new RegExp(`^${SITIO}/p/skp_[A-Za-z0-9_-]+#mensajes$`));
      expect(m.HTML).toContain(`href="${href}"`);
      expect(m.Text).not.toContain("Ver mi pedido");
      for (const secreto of [SECRETO, foto.ruta, foto.id]) expect(`${m.Text}\n${m.HTML}`).not.toContain(secreto);
      expect(`${m.Text}\n${m.HTML}`).not.toMatch(/whatsapp|wa\.me/i);

      // El enlace del botón es el que registró el trabajador para este aviso y este pedido.
      const token = href.slice(`${SITIO}/p/`.length, -"#mensajes".length);
      const aviso = (await avisos(c, conv)).find((a) => a.tipo === "te_contestamos")!;
      const { rows: accesos } = await c.query<{ n: number }>(
        `select count(*)::int as n from public.pedido_accesos
          where aviso_id = $1 and pedido_id = $2 and token_hash = public._hash($3) and origen = 'correo'`,
        [aviso.id, p.id, token],
      );
      expect(accesos[0].n).toBe(1);

      expect(await enviados(c, conv)).toEqual([
        { tipo: "tienda_mensaje_nuevo", enviado: true },
        { tipo: "te_contestamos", enviado: true },
      ]);
      expect(puente.capturarError).not.toHaveBeenCalled();
    });
  }, 60_000);

  it("cuenta, la tienda escribió primero (opción 1): «Saskesita te escribió», sin pedido, botón a /cuenta/mensajes y sin enlace privado", async () => {
    await enTransaccion(async (c) => {
      puente.estado.c = c;
      await fijarActivo(c, true);
      await fijarConfig(c, "avisos", "pausado", false);
      const ana = await clienta(c, "Ana QA");
      const conv = await sembrarConversacion({ clienteId: ana.id }, c);
      await escribir(c, conv, "tienda"); // «Escribirle a la clienta» (diseño 5.5)
      await apartarAjenos(c, conv);
      await adelantar(c, conv);
      await borrarCorreosPara(ana.email);

      expect(await procesarAvisos()).toEqual({ enviados: 1, fallidos: 0 });
      const m = await mensajeDe(ana.email, "Saskesita te escribió");
      expect(m.Text).toContain(
        "Tienes un mensaje de Saskesita. Por seguridad, el mensaje no viene en este correo: léelo en Mi cuenta → Mensajes.",
      );
      expect(m.Text).toContain(`Leer el mensaje: ${SITIO}/cuenta/mensajes`);
      expect(m.HTML).toContain(`href="${SITIO}/cuenta/mensajes"`);
      expect(m.Text).not.toContain("sobre tu pedido");
      expect(`${m.Text}\n${m.HTML}`).not.toMatch(/\/p\/|skp_|whatsapp|wa\.me/i);
      expect(`${m.Text}\n${m.HTML}`).not.toContain(SECRETO);
      expect(puente.estado.llamadas).not.toContain("registrar_acceso_aviso");
      expect(await enviados(c, conv)).toEqual([{ tipo: "te_contestamos", enviado: true }]);
    });
  }, 60_000);

  it("si la tienda ya leyó, el trabajador lo descarta con 'premisa' y no sale ningún correo", async () => {
    await enTransaccion(async (c) => {
      puente.estado.c = c;
      await fijarActivo(c, true);
      await fijarConfig(c, "avisos", "pausado", false);
      await fijarConfig(c, "avisos", "correos_tienda", [TIENDA]);
      const p = await sembrarPedido(c);
      const conv = await sembrarConversacion({ pedidoId: p.id }, c);
      const m1 = await escribir(c, conv, "clienta");
      await fijarMarcas(conv, { tienda_leyo_hasta: m1, tienda_sin_leer_desde: null }, c); // la abrió antes de 15 min
      await apartarAjenos(c, conv);
      await adelantar(c, conv);
      await borrarCorreosPara(TIENDA);

      expect(await procesarAvisos()).toEqual({ enviados: 0, fallidos: 0 });
      expect((await avisos(c, conv))[0]).toMatchObject({ descartado: true, ultimo_error: "premisa" });
      expect(await enviados(c, conv)).toEqual([{ tipo: "tienda_mensaje_nuevo", enviado: false }]);
      expect(await correosPara(TIENDA)).toEqual([]);
    });
  }, 60_000);

  // Revisión de la rama, A1 (D2-1): el correo de la ronda no se pierde con una lectura a medias, y una ronda leída no
  // da un segundo correo.
  /** Con la tienda encendida, sus correos en TIENDA y una conversación de invitada con su pedido. */
  async function preparar(c: Client): Promise<{ conv: string }> {
    puente.estado.c = c;
    await fijarActivo(c, true);
    await fijarConfig(c, "avisos", "pausado", false);
    await fijarConfig(c, "avisos", "correos_tienda", [TIENDA]);
    const p = await sembrarPedido(c);
    return { conv: await sembrarConversacion({ pedidoId: p.id }, c) };
  }

  /** Manda lo pendiente de esa conversación: lo que dio el trabajador, los correos de la tienda y de qué aviso. */
  async function mandar(
    c: Client,
    conv: string,
  ): Promise<{ resultado: { enviados: number; fallidos: number }; correos: number; enviado: string[] }> {
    await apartarAjenos(c, conv);
    await adelantar(c, conv);
    await borrarCorreosPara(TIENDA);
    const resultado = await procesarAvisos();
    if (resultado.enviados > 0) {
      await expect.poll(async () => (await correosPara(TIENDA)).length, { timeout: 15_000 }).toBeGreaterThan(0);
    }
    const correos = (await correosPara(TIENDA)).length;
    const enviado = (
      await c.query<{ clave_idem: string }>(
        `select clave_idem from public.avisos
          where enviado_en is not null and datos->>'conversacion_id' = $1 order by id`,
        [conv],
      )
    ).rows.map((r) => r.clave_idem);
    return { resultado, correos, enviado };
  }

  it("lectura a medias: a la tienda le llega un solo correo, el del primer mensaje que quedó sin leer", async () => {
    await enTransaccion(async (c) => {
      const { conv } = await preparar(c);
      const m1 = await escribir(c, conv, "clienta");
      const m2 = await escribir(c, conv, "clienta");
      await leeLaTienda(c, jefa, conv, m1);
      expect(await mandar(c, conv)).toEqual({
        resultado: { enviados: 1, fallidos: 0 },
        correos: 1,
        enviado: [`chat:tienda:${m2}`],
      });
      expect((await avisos(c, conv))[0]).toMatchObject({ descartado: true, ultimo_error: "premisa" });
    });
  }, 60_000);

  it("dos lecturas a medias seguidas: un solo correo, el del último primer mensaje sin leer", async () => {
    await enTransaccion(async (c) => {
      const { conv } = await preparar(c);
      const m1 = await escribir(c, conv, "clienta");
      const m2 = await escribir(c, conv, "clienta");
      const m3 = await escribir(c, conv, "clienta");
      await leeLaTienda(c, jefa, conv, m1);
      await leeLaTienda(c, jefa, conv, m2);
      expect(await mandar(c, conv)).toEqual({
        resultado: { enviados: 1, fallidos: 0 },
        correos: 1,
        enviado: [`chat:tienda:${m3}`],
      });
    });
  }, 60_000);

  it("una ronda leída completa y una ronda nueva: un solo correo, el de la nueva", async () => {
    await enTransaccion(async (c) => {
      const { conv } = await preparar(c);
      const m1 = await escribir(c, conv, "clienta");
      await leeLaTienda(c, jefa, conv, m1);
      const m2 = await escribir(c, conv, "clienta");
      expect(await mandar(c, conv)).toEqual({
        resultado: { enviados: 1, fallidos: 0 },
        correos: 1,
        enviado: [`chat:tienda:${m2}`],
      });
    });
  }, 60_000);
});
