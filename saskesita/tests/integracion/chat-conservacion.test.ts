/**
 * 0053 · Conservación del chat (diseño 12 y 15.1).
 * - P2·T1: `fotos_mensajes_por_borrar` (§6) respeta las 24 h, las filas de `mensajes_fotos` y el tope.
 * - P2·T3: `mantenimiento_diario` (§8), casos 1 a 11 del diseño 15.1, y las invariantes C1 a C6 (15.3).
 * Todo vive en transacciones que se deshacen (`enTransaccion`), en lectura repetible: la base compartida
 * no cambia y las suites en paralelo no se cuelan en las cuentas. Se siembra como postgres, con las fechas
 * calculadas en la base (P2-5). Se SALTA sin Supabase local.
 * - P7·T4: invariantesDelDia de la simulación (D38): ese caso comete sus filas y las limpia con limpiarTodo (MARCA) en su finally.
 */
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fijarActivo, sembrarPedido } from "../helpers/avisos-sql";
import {
  avisosChat,
  conversacion,
  fijarMarcas,
  mensajesDe,
  sembrarConversacion,
  sembrarFoto,
  sembrarMensaje,
} from "../helpers/chat";
import { crearAdmin, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { violacionesChat } from "../helpers/invariantes";
import { comoPostgres, comoUsuario, consultaPg, enTransaccion, errorSql } from "../helpers/pedido-confiable";
import { DB_URL } from "../helpers/limpieza";
import { limpiarTodo } from "../helpers/siembra";
import { invariantesDelDia } from "../helpers/simulacion-bd";

const HAY_DB = credencialesPresentes();

interface PorBorrar {
  rutas: string[];
  alerta: string | null;
}

const porBorrar = async (c: Client, tope?: number): Promise<PorBorrar> =>
  (
    await c.query<{ r: PorBorrar }>(
      tope === undefined
        ? "select public.fotos_mensajes_por_borrar() as r"
        : "select public.fotos_mensajes_por_borrar($1) as r",
      tope === undefined ? [] : [tope],
    )
  ).rows[0].r;

/** Un objeto del depósito `mensajes` con esa antigüedad: solo el registro, sin archivo (se deshace). */
async function objeto(c: Client, ruta: string, horas: number): Promise<void> {
  await c.query(
    `insert into storage.objects (bucket_id, name, created_at)
     values ('mensajes', $1, now() - make_interval(hours => $2))`,
    [ruta, horas],
  );
}

let n = 0;
/** Una clienta con cuenta, sembrada como postgres (sin usuario de Auth). */
async function clienta(c: Client): Promise<string> {
  const { rows } = await c.query<{ id: string }>(
    "insert into public.clientes (nombre, email) values ('QA Chat', $1) returning id",
    [`${MARCA}-chat-${n++}@saskesita.test`],
  );
  return rows[0].id;
}

describe.skipIf(!HAY_DB)("fotos_mensajes_por_borrar (0053 §6)", () => {
  it("regresa los objetos de más de 24 h sin fila; con más del tope, ninguno y la alerta", async () => {
    await enTransaccion(async (c) => {
      await c.query("set transaction isolation level repeatable read");
      // Lo que ya hubiera en la base compartida no cuenta como de esta prueba.
      const antes = (await porBorrar(c, 1_000_000)).rutas;

      const conv = await sembrarConversacion({ clienteId: await clienta(c) }, c);
      const sinFila = [`${conv}/${randomUUID()}.jpg`, `${conv}/${randomUUID()}.png`];
      for (const ruta of sinFila) await objeto(c, ruta, 25);
      const reciente = `${conv}/${randomUUID()}.webp`;
      await objeto(c, reciente, 23); // menos de 24 h: todavía se puede registrar
      const conFila = await sembrarFoto({ conversacionId: conv }, c);
      await objeto(c, conFila.ruta, 25); // tiene fila: no se borra

      const r = await porBorrar(c, 1_000_000);
      expect(r.alerta).toBeNull();
      expect(r.rutas.filter((x) => !antes.includes(x)).sort()).toEqual([...sinFila].sort());
      expect(r.rutas).not.toContain(reciente);
      expect(r.rutas).not.toContain(conFila.ruta);

      // El tope: igual al total, pasan todas; uno menos, ninguna y la alerta de D28.
      const total = r.rutas.length;
      expect(await porBorrar(c, total)).toEqual({ rutas: r.rutas, alerta: null });
      expect(await porBorrar(c, total - 1)).toEqual({
        rutas: [],
        alerta: `Hay ${total} fotos de mensajes sin fila en mensajes/ (tope ${total - 1}): revísalas antes de borrar.`,
      });
      // Sin argumento, el tope es 1000.
      if (total <= 1000) expect(await porBorrar(c)).toEqual({ rutas: r.rutas, alerta: null });
    });
  }, 60_000);
});

type Resultado = Record<string, unknown>;

const mantenimiento = async (c: Client): Promise<Resultado> =>
  (await c.query<{ r: Resultado }>("select public.mantenimiento_diario() as r")).rows[0].r;

/** Los seis contadores del chat del jsonb. */
const delChat = (r: Resultado) => Object.fromEntries(Object.entries(r).filter(([k]) => k.startsWith("chat_")));
const CERO = {
  chat_mensajes: 0,
  chat_fotos: 0,
  chat_fotos_pendientes: 0,
  chat_conversaciones: 0,
  chat_vacias: 0,
  chat_recalculadas: 0,
};
const chat = (o: Partial<typeof CERO>) => ({ ...CERO, ...o });

/** `now() - intervalo`, calculado en la base (P2-5). */
const hace = async (c: Client, intervalo: string): Promise<Date> =>
  (await c.query<{ f: Date }>("select now() - $1::interval as f", [intervalo])).rows[0].f;
const ms = (v: string | Date | null | undefined) => (v == null ? null : new Date(v).getTime());

/** Lectura repetible y una primera corrida que limpia lo viejo de la base compartida (P2-4). */
async function preparar(c: Client): Promise<void> {
  await c.query("set transaction isolation level repeatable read");
  await mantenimiento(c);
}

/** Una conversación de cuenta creada hace `intervalo`. */
async function nueva(c: Client, intervalo = "14 months"): Promise<string> {
  return sembrarConversacion({ clienteId: await clienta(c), creadaEn: await hace(c, intervalo) }, c);
}

describe.skipIf(!HAY_DB)("mantenimiento_diario · el chat (0053 §8; diseño 12 y 15.1)", () => {
  let jefa: UsuarioPrueba;

  beforeAll(async () => {
    jefa = await crearAdmin();
  }, 60_000);

  afterAll(async () => {
    await limpiarTodo();
  }, 60_000);

  it("1 · se va solo el mensaje de más de 12 meses, con sus fotos, y la conversación se recalcula", async () => {
    await enTransaccion(async (c) => {
      await preparar(c);
      const conv = await nueva(c);
      const dViejo = await hace(c, "12 months 1 day");
      const dNuevo = await hace(c, "12 months -1 day");
      const viejo = await sembrarMensaje({ conversacionId: conv, autor: "clienta", creadoEn: dViejo }, c);
      for (let i = 0; i < 2; i++) await sembrarFoto({ conversacionId: conv, mensajeId: viejo, subidaEn: dViejo }, c);
      const nuevo = await sembrarMensaje({ conversacionId: conv, autor: "clienta", creadoEn: dNuevo }, c);
      await fijarMarcas(
        conv,
        { ultimo_mensaje_en: dNuevo, ultimo_autor: "clienta", esperando_desde: dViejo, tienda_sin_leer_desde: dViejo },
        c,
      );

      expect(delChat(await mantenimiento(c))).toEqual(chat({ chat_mensajes: 1, chat_fotos: 2, chat_recalculadas: 1 }));
      expect((await mensajesDe(conv, c)).map((m) => Number(m.id))).toEqual([nuevo]);
      const cv = (await conversacion(conv, c))!;
      expect(ms(cv.ultimo_mensaje_en)).toBe(dNuevo.getTime());
      expect(cv.ultimo_autor).toBe("clienta");
      expect(ms(cv.esperando_desde)).toBe(dNuevo.getTime());
      expect(ms(cv.tienda_sin_leer_desde)).toBe(dNuevo.getTime());
      expect(cv.clienta_sin_leer_desde).toBeNull();
    });
  }, 60_000);

  it("2 · una conversación con todo viejo se borra", async () => {
    await enTransaccion(async (c) => {
      await preparar(c);
      const conv = await nueva(c);
      const d = await hace(c, "13 months");
      const m = await sembrarMensaje({ conversacionId: conv, autor: "clienta", creadoEn: d }, c);
      await sembrarFoto({ conversacionId: conv, mensajeId: m, subidaEn: d }, c);
      await fijarMarcas(
        conv,
        { ultimo_mensaje_en: d, ultimo_autor: "clienta", esperando_desde: d, tienda_sin_leer_desde: d },
        c,
      );
      expect(delChat(await mantenimiento(c))).toEqual(chat({ chat_mensajes: 1, chat_fotos: 1, chat_conversaciones: 1 }));
      expect(await conversacion(conv, c)).toBeNull();
    });
  }, 60_000);

  it("3 · todo viejo con una foto pendiente de 1 h: sigue, con las marcas nulas, y se va en otra corrida", async () => {
    await enTransaccion(async (c) => {
      await preparar(c);
      const conv = await nueva(c);
      const d = await hace(c, "13 months");
      await sembrarMensaje({ conversacionId: conv, autor: "clienta", creadoEn: d }, c);
      const pendiente = await sembrarFoto({ conversacionId: conv, subidaEn: await hace(c, "1 hour") }, c);
      await fijarMarcas(
        conv,
        { ultimo_mensaje_en: d, ultimo_autor: "clienta", esperando_desde: d, tienda_sin_leer_desde: d },
        c,
      );

      expect(delChat(await mantenimiento(c))).toEqual(chat({ chat_mensajes: 1, chat_recalculadas: 1 }));
      expect(await conversacion(conv, c)).toMatchObject({
        ultimo_mensaje_en: null,
        ultimo_autor: null,
        esperando_desde: null,
        tienda_sin_leer_desde: null,
        clienta_sin_leer_desde: null,
      });

      // Al día siguiente la foto ya tiene más de 24 h: se va, y la conversación vacía con ella.
      await c.query("update public.mensajes_fotos set subida_en = now() - interval '25 hours' where id = $1", [
        pendiente.id,
      ]);
      expect(delChat(await mantenimiento(c))).toEqual(chat({ chat_fotos_pendientes: 1, chat_vacias: 1 }));
      expect(await conversacion(conv, c)).toBeNull();
    });
  }, 60_000);

  it("4 · vacías: la de 8 días se va; la de 6 días y la de 8 días con una foto pendiente de 1 h se quedan", async () => {
    await enTransaccion(async (c) => {
      await preparar(c);
      const vieja = await nueva(c, "8 days");
      const joven = await nueva(c, "6 days");
      const salvada = await nueva(c, "8 days");
      await sembrarFoto({ conversacionId: salvada, subidaEn: await hace(c, "1 hour") }, c);

      expect(delChat(await mantenimiento(c))).toEqual(chat({ chat_vacias: 1 }));
      expect(await conversacion(vieja, c)).toBeNull();
      expect(await conversacion(joven, c)).not.toBeNull();
      expect(await conversacion(salvada, c)).not.toBeNull();
    });
  }, 60_000);

  it("5 · pendientes: las de 25 h se van (confirmadas o solo autorizadas); la de 23 h y la mandada de 25 h se quedan", async () => {
    await enTransaccion(async (c) => {
      await preparar(c);
      const conv = await nueva(c, "1 day");
      const reciente = await sembrarMensaje({ conversacionId: conv, autor: "clienta" }, c);
      const d25 = await hace(c, "25 hours");
      await sembrarFoto({ conversacionId: conv, confirmada: true, subidaEn: d25 }, c);
      await sembrarFoto({ conversacionId: conv, confirmada: false, subidaEn: d25 }, c);
      const autorizada23 = await sembrarFoto({ conversacionId: conv, confirmada: false, subidaEn: await hace(c, "23 hours") }, c);
      const mandada25 = await sembrarFoto({ conversacionId: conv, mensajeId: reciente, subidaEn: d25 }, c);

      expect(delChat(await mantenimiento(c))).toEqual(chat({ chat_fotos_pendientes: 2 }));
      const { rows } = await c.query<{ id: string }>(
        "select id::text from public.mensajes_fotos where conversacion_id = $1",
        [conv],
      );
      expect(rows.map((r) => r.id).sort()).toEqual([autorizada23.id, mandada25.id].sort());
    });
  }, 60_000);

  it("6 · lo de la clienta sin leer (13 y 11 meses): la marca y la espera pasan al de 11; lo leído no cambia", async () => {
    await enTransaccion(async (c) => {
      await preparar(c);
      const conv = await nueva(c);
      const d13 = await hace(c, "13 months");
      const d11 = await hace(c, "11 months");
      await sembrarMensaje({ conversacionId: conv, autor: "clienta", creadoEn: d13 }, c);
      await sembrarMensaje({ conversacionId: conv, autor: "clienta", creadoEn: d11 }, c);
      await fijarMarcas(
        conv,
        {
          ultimo_mensaje_en: d11,
          ultimo_autor: "clienta",
          esperando_desde: d13,
          tienda_sin_leer_desde: d13,
          tienda_leyo_hasta: 0,
        },
        c,
      );

      expect(delChat(await mantenimiento(c))).toEqual(chat({ chat_mensajes: 1, chat_recalculadas: 1 }));
      const cv = (await conversacion(conv, c))!;
      expect(ms(cv.esperando_desde)).toBe(d11.getTime());
      expect(ms(cv.tienda_sin_leer_desde)).toBe(d11.getTime());
      expect(Number(cv.tienda_leyo_hasta)).toBe(0);
    });
  }, 60_000);

  it("7 · lo mismo del lado de la clienta: lo que la tienda le escribió y ella no leyó", async () => {
    await enTransaccion(async (c) => {
      await preparar(c);
      const conv = await nueva(c);
      const d13 = await hace(c, "13 months");
      const d11 = await hace(c, "11 months");
      await sembrarMensaje({ conversacionId: conv, autor: "tienda", creadoEn: d13 }, c);
      await sembrarMensaje({ conversacionId: conv, autor: "tienda", creadoEn: d11 }, c);
      await fijarMarcas(
        conv,
        { ultimo_mensaje_en: d11, ultimo_autor: "tienda", clienta_sin_leer_desde: d13, clienta_leyo_hasta: 0 },
        c,
      );

      expect(delChat(await mantenimiento(c))).toEqual(chat({ chat_mensajes: 1, chat_recalculadas: 1 }));
      const cv = (await conversacion(conv, c))!;
      expect(ms(cv.clienta_sin_leer_desde)).toBe(d11.getTime());
      expect(Number(cv.clienta_leyo_hasta)).toBe(0);
      expect(cv.esperando_desde).toBeNull();
      expect(cv.tienda_sin_leer_desde).toBeNull();
    });
  }, 60_000);

  it("8 · si lo único sin leer era lo viejo, la marca queda nula y no se encola ni se descarta ningún aviso", async () => {
    await enTransaccion(async (c) => {
      await preparar(c);
      const conv = await nueva(c);
      const d13 = await hace(c, "13 months");
      const d11 = await hace(c, "11 months");
      await sembrarMensaje({ conversacionId: conv, autor: "clienta", creadoEn: d13 }, c);
      const t11 = await sembrarMensaje({ conversacionId: conv, autor: "tienda", creadoEn: d11 }, c);
      await fijarMarcas(
        conv,
        {
          ultimo_mensaje_en: d11,
          ultimo_autor: "tienda",
          tienda_sin_leer_desde: d13,
          tienda_leyo_hasta: 0,
          clienta_leyo_hasta: t11,
          clienta_sin_leer_desde: null,
        },
        c,
      );
      const contar = async () =>
        (
          await c.query<{ n: number; descartados: number }>(
            `select count(*)::int as n, (count(*) filter (where descartado_en is not null))::int as descartados
               from public.avisos where tipo in ('tienda_mensaje_nuevo', 'te_contestamos')`,
          )
        ).rows[0];
      const antes = await contar();

      expect(delChat(await mantenimiento(c))).toEqual(chat({ chat_mensajes: 1, chat_recalculadas: 1 }));
      expect((await conversacion(conv, c))!.tienda_sin_leer_desde).toBeNull();
      expect(await avisosChat(conv, c)).toEqual([]);
      expect(await contar()).toEqual(antes);
    });
  }, 60_000);

  it("9 · 50 fotos vivas con 10 de un mensaje viejo: antes CHAT_FOTOS_TOPE, después la foto se autoriza", async () => {
    await enTransaccion(async (c) => {
      await preparar(c);
      await fijarActivo(c, true); // autorizar_foto_panel responde CHAT_NO_DISPONIBLE con la tienda apagada (P2-1)
      const conv = await nueva(c);
      const dViejo = await hace(c, "12 months 1 day");
      const viejo = await sembrarMensaje({ conversacionId: conv, autor: "clienta", creadoEn: dViejo }, c);
      for (let i = 0; i < 10; i++) await sembrarFoto({ conversacionId: conv, mensajeId: viejo, subidaEn: dViejo }, c);
      const nuevo = await sembrarMensaje({ conversacionId: conv, autor: "clienta" }, c);
      for (let i = 0; i < 40; i++) await sembrarFoto({ conversacionId: conv, mensajeId: nuevo }, c);
      const autorizar = "select public.autorizar_foto_panel($1, 'image/jpeg', 1000)";

      await comoUsuario(c, jefa.userId);
      expect(await errorSql(c, autorizar, [conv])).toMatch(/CHAT_FOTOS_TOPE/);
      await comoPostgres(c);
      expect(delChat(await mantenimiento(c))).toEqual(chat({ chat_mensajes: 1, chat_fotos: 10, chat_recalculadas: 1 }));
      await comoUsuario(c, jefa.userId);
      expect(await errorSql(c, autorizar, [conv])).toBeNull();
      await comoPostgres(c);
    });
  }, 60_000);

  it("10 · un acceso vencido hace 181 días se borra y su mensaje se queda, con acceso_id nulo (sin MENSAJE_INMUTABLE)", async () => {
    await enTransaccion(async (c) => {
      await preparar(c);
      const p = await sembrarPedido(c);
      const { rows } = await c.query<{ id: string }>(
        `insert into public.pedido_accesos (pedido_id, token_hash, origen, creado_en, expira_en)
         values ($1, extensions.digest($2, 'sha256'), 'checkout', now() - interval '200 days', now() - interval '181 days')
         returning id`,
        [p.id, `${MARCA}-chat-acceso-${randomUUID()}`],
      );
      const conv = await sembrarConversacion({ pedidoId: p.id }, c);
      const m = await sembrarMensaje({ conversacionId: conv, autor: "clienta", accesoId: rows[0].id }, c);

      const r = await mantenimiento(c);
      expect(r.accesos).toBe(1);
      const [fila] = await mensajesDe(conv, c);
      expect(Number(fila.id)).toBe(m);
      expect(fila.acceso_id).toBeNull();
    });
  }, 60_000);

  it("11 · una segunda corrida da 0 en todo y C1 a C6 quedan vacías", async () => {
    await enTransaccion(async (c) => {
      await preparar(c);
      const a = await nueva(c);
      const b = await nueva(c);
      const d13 = await hace(c, "13 months");
      const d11 = await hace(c, "11 months");
      await sembrarMensaje({ conversacionId: a, autor: "clienta", creadoEn: d13 }, c);
      await sembrarMensaje({ conversacionId: a, autor: "clienta", creadoEn: d11 }, c);
      await fijarMarcas(
        a,
        { ultimo_mensaje_en: d11, ultimo_autor: "clienta", esperando_desde: d13, tienda_sin_leer_desde: d13 },
        c,
      );
      await sembrarMensaje({ conversacionId: b, autor: "tienda", creadoEn: d13 }, c);
      await sembrarMensaje({ conversacionId: b, autor: "tienda", creadoEn: d11 }, c);
      await fijarMarcas(b, { ultimo_mensaje_en: d11, ultimo_autor: "tienda", clienta_sin_leer_desde: d13 }, c);

      expect(delChat(await mantenimiento(c))).toEqual(chat({ chat_mensajes: 2, chat_recalculadas: 2 }));
      expect(delChat(await mantenimiento(c))).toEqual(CERO);
      const mias = new Set([a, b]);
      expect((await violacionesChat(c)).filter((v) => mias.has(v.clave))).toEqual([]);
    });
  }, 60_000);
});

describe.skipIf(!HAY_DB)("Invariantes del chat C1 a C6 (diseño 15.3)", () => {
  it("una conversación al día no rompe ninguna; cada una ve lo que la rompe", async () => {
    await enTransaccion(async (c) => {
      const d = await hace(c, "1 hour");
      const bien = await nueva(c, "1 day");
      await sembrarMensaje({ conversacionId: bien, autor: "clienta", creadoEn: d }, c);
      await fijarMarcas(
        bien,
        { ultimo_mensaje_en: d, ultimo_autor: "clienta", esperando_desde: d, tienda_sin_leer_desde: d },
        c,
      );

      // C1: un mensaje vacío sin fotos.
      const c1 = await nueva(c, "1 day");
      await sembrarMensaje({ conversacionId: c1, autor: "clienta", texto: "", creadoEn: d }, c);
      // C2: 51 fotos vivas (pendientes de menos de 24 h).
      const c2 = await nueva(c, "1 day");
      for (let i = 0; i < 51; i++) await sembrarFoto({ conversacionId: c2 }, c);
      // C3: un mensaje y la conversación sin último mensaje.
      const c3 = await nueva(c, "1 day");
      await sembrarMensaje({ conversacionId: c3, autor: "clienta", creadoEn: d }, c);
      // C4: «sin leer» sin nada que leer.
      const c4 = await nueva(c, "1 day");
      await fijarMarcas(c4, { tienda_sin_leer_desde: d }, c);
      // C5: esperando y resuelta.
      const c5 = await nueva(c, "1 day");
      const m5 = await hace(c, "2 hours");
      await sembrarMensaje({ conversacionId: c5, autor: "clienta", creadoEn: m5 }, c);
      await fijarMarcas(
        c5,
        { estado: "resuelta", ultimo_mensaje_en: m5, ultimo_autor: "clienta", esperando_desde: m5, tienda_sin_leer_desde: m5 },
        c,
      );
      // C6: un mensaje de 13 meses que el mantenimiento no ha borrado.
      const c6 = await nueva(c);
      const m6 = await hace(c, "13 months");
      await sembrarMensaje({ conversacionId: c6, autor: "clienta", creadoEn: m6 }, c);
      await fijarMarcas(
        c6,
        { ultimo_mensaje_en: m6, ultimo_autor: "clienta", esperando_desde: m6, tienda_sin_leer_desde: m6 },
        c,
      );

      const v = await violacionesChat(c);
      const de = (conv: string) => v.filter((x) => x.clave === conv).map((x) => x.invariante);
      expect(de(bien)).toEqual([]);
      expect(de(c1)).toContain("C1");
      expect(de(c2)).toContain("C2");
      expect(de(c3)).toContain("C3");
      expect(de(c4)).toContain("C4");
      expect(de(c5)).toEqual(["C5"]);
      expect(de(c6)).toEqual(["C6"]);
    });
  }, 60_000);

  // P7·T4 (D38): la simulación del día suma C1 a C6, pero solo de las conversaciones de la corrida (de una
  // clienta o de un pedido con email like patron). Lo sembrado se comete (invariantesDelDia lee con su
  // propia conexión) y se borra al final con limpiarTodo (MARCA).
  it("invariantesDelDia reporta C1 a C6 solo de las conversaciones de la corrida (D38)", async () => {
    const patron = `${MARCA}-simchat-%`;
    const delChat = (rotas: string[]) => rotas.filter((r) => /^C[1-6] /.test(r));
    const dia = async () => delChat(await invariantesDelDia({ patron, desde: new Date(), variantes: [], cupones: [] }));
    const clientaCon = async (email: string) =>
      (
        await consultaPg<{ id: string }>(
          "insert into public.clientes (nombre, email) values ('QA Chat simulación', $1) returning id",
          [email],
        )
      )[0].id;
    const alDia = async (conv: string) => {
      const [{ f }] = await consultaPg<{ f: Date }>("select now() - interval '1 hour' as f");
      await sembrarMensaje({ conversacionId: conv, autor: "clienta", creadoEn: f });
      await fijarMarcas(conv, { ultimo_mensaje_en: f, ultimo_autor: "clienta", esperando_desde: f, tienda_sin_leer_desde: f });
    };
    try {
      // De la corrida: una conversación de cuenta y una de pedido, al día.
      const deCuenta = await sembrarConversacion({ clienteId: await clientaCon(`${MARCA}-simchat-1@saskesita.test`) });
      const c = new Client({ connectionString: DB_URL });
      await c.connect();
      let pedidoId = "";
      try {
        const p = await sembrarPedido(c);
        await c.query("update public.pedidos set email = $1 where id = $2", [`${MARCA}-simchat-p@saskesita.test`, p.id]);
        pedidoId = p.id;
      } finally {
        await c.end();
      }
      const dePedido = await sembrarConversacion({ pedidoId });
      await alDia(deCuenta);
      await alDia(dePedido);
      // De fuera de la corrida (otro correo, también con MARCA para que se limpie): rompe C1.
      const ajena = await sembrarConversacion({ clienteId: await clientaCon(`${MARCA}-otra-1@saskesita.test`) });
      const mAjeno = await sembrarMensaje({ conversacionId: ajena, autor: "clienta", texto: "" });

      expect(await dia(), "sin violaciones en la corrida, nada del chat").toEqual([]);

      // C1 en las dos de la corrida: un mensaje sin texto y sin fotos.
      const m1 = await sembrarMensaje({ conversacionId: deCuenta, autor: "clienta", texto: "" });
      const m2 = await sembrarMensaje({ conversacionId: dePedido, autor: "clienta", texto: "" });
      const rotas = await dia();
      expect(rotas).toContain(`C1 ${deCuenta}: mensaje ${m1} sin texto y sin fotos`);
      expect(rotas).toContain(`C1 ${dePedido}: mensaje ${m2} sin texto y sin fotos`);
      for (const r of rotas) expect(r).toMatch(new RegExp(`^C[1-6] (${deCuenta}|${dePedido}): `));
      expect(rotas.join("\n")).not.toContain(ajena);
      expect(rotas.join("\n")).not.toContain(`mensaje ${mAjeno} `);
    } finally {
      await limpiarTodo();
    }
  }, 120_000);
});
