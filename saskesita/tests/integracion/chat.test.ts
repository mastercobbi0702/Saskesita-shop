/**
 * Chat (0053) contra la Supabase local (diseño 6, 7.1, 7.2 y 15.1). Cada tarea de la Parte 1
 * agrega su `describe` al final: T1 las tablas, el CHECK de `texto` y el disparador; T2 las
 * internas (rondas, leído y avisos); T3 las seis de la clienta; T4 las nueve del personal.
 * Lo que necesita la tienda encendida corre dentro de una transacción que se deshace
 * (`encenderEn`, G6). Se SALTA sin Supabase local.
 */
import { randomUUID } from "node:crypto";
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  avisosChat,
  conversacion,
  encenderEn,
  fijarMarcas,
  mensajesDe,
  rpcEn,
  sembrarConversacion,
  sembrarFoto,
  sembrarMensaje,
} from "../helpers/chat";
import { crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { enTransaccion, errorSql, pedidoConToken } from "../helpers/pedido-confiable";
import { limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();

describe.skipIf(!HAY_DB)("0053 · tablas, CHECK de texto y disparador (P1·T1)", () => {
  let ana: UsuarioPrueba;

  beforeAll(async () => {
    ana = await crearUsuario();
  }, 60_000);

  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  it("el CHECK de texto deja pasar lo normalizado y rechaza orillas, controles y más de 2,000", async () => {
    await enTransaccion(async (c) => {
      const conv = await sembrarConversacion({ clienteId: ana.clienteId! }, c);
      const insertar = (texto: string) =>
        errorSql(c, "insert into public.mensajes (conversacion_id, autor, texto) values ($1, 'clienta', $2)", [
          conv,
          texto,
        ]);
      // '' es un mensaje con solo fotos; la familia de emoji lleva ZWJ (U+200D), que se queda.
      const pasan = ["", "hola", "hola\nmundo", "a\tb", "👩‍👩‍👧‍👦", "x".repeat(2000), "😀".repeat(2000)];
      for (const t of pasan) expect(await insertar(t), JSON.stringify(t.slice(0, 20))).toBeNull();
      const fallan = [
        " hola",
        "hola\n",
        "a\rb",
        "\u00A0hola",
        "hola\u3000",
        "a\u0085b",
        "\u200Bhola",
        "hola\uFEFF",
        "x".repeat(2001),
      ];
      for (const t of fallan) {
        expect(await insertar(t), JSON.stringify(t.slice(0, 20))).toMatch(/mensajes_texto_check/);
      }
    });
  });

  it("una conversación es de una cuenta o de un pedido: ni de los dos, ni de ninguno, ni dos de la misma", async () => {
    const p = await pedidoConToken();
    await enTransaccion(async (c) => {
      const insertar = (clienteId: string | null, pedidoId: string | null) =>
        errorSql(c, "insert into public.conversaciones (cliente_id, pedido_id) values ($1, $2)", [clienteId, pedidoId]);
      expect(await insertar(ana.clienteId!, p.id)).toMatch(/conversaciones_check/);
      expect(await insertar(null, null)).toMatch(/conversaciones_check/);
      expect(await insertar(ana.clienteId!, null)).toBeNull();
      expect(await insertar(ana.clienteId!, null)).toMatch(/conversaciones_cliente_id_key/);
      expect(await insertar(null, p.id)).toBeNull();
      expect(await insertar(null, p.id)).toMatch(/conversaciones_pedido_id_key/);
    });
  }, 60_000);

  it("un mensaje no se puede cambiar: id, texto, autor, conversación ni fecha (MENSAJE_INMUTABLE)", async () => {
    const p = await pedidoConToken();
    await enTransaccion(async (c) => {
      const conv = await sembrarConversacion({ clienteId: ana.clienteId! }, c);
      const otra = await sembrarConversacion({ pedidoId: p.id }, c);
      const m = await sembrarMensaje({ conversacionId: conv, autor: "clienta", texto: "Hola" }, c);
      const cambiar = (set: string, params: unknown[] = []) =>
        errorSql(c, `update public.mensajes set ${set} where id = $1`, [m, ...params]);
      expect(await cambiar("texto = 'Otro'")).toMatch(/MENSAJE_INMUTABLE/);
      expect(await cambiar("autor = 'tienda'")).toMatch(/MENSAJE_INMUTABLE/);
      expect(await cambiar("conversacion_id = $2", [otra])).toMatch(/MENSAJE_INMUTABLE/);
      expect(await cambiar("creado_en = creado_en - interval '1 day'")).toMatch(/MENSAJE_INMUTABLE/);
      expect(await cambiar("id = default")).toMatch(/MENSAJE_INMUTABLE/);
      // Las llaves que se ponen en nulo con «on delete set null» sí cambian.
      expect(await cambiar("personal_id = null, pedido_id = null, acceso_id = null")).toBeNull();
      const [fila] = await mensajesDe(conv, c);
      expect(fila).toMatchObject({ id: m, texto: "Hola", autor: "clienta" });
    });
  }, 60_000);

  it("borrar el acceso con que se escribió deja acceso_id nulo, sin MENSAJE_INMUTABLE (la purga de accesos sigue)", async () => {
    const p = await pedidoConToken();
    await enTransaccion(async (c) => {
      const conv = await sembrarConversacion({ pedidoId: p.id }, c);
      const {
        rows: [acc],
      } = await c.query<{ id: string }>("select id from public.pedido_accesos where pedido_id = $1 limit 1", [p.id]);
      await sembrarMensaje({ conversacionId: conv, autor: "clienta", texto: "Con enlace", accesoId: acc.id }, c);
      expect(await errorSql(c, "delete from public.pedido_accesos where id = $1", [acc.id])).toBeNull();
      const [fila] = await mensajesDe(conv, c);
      expect(fila.acceso_id).toBeNull();
      expect(fila.texto).toBe("Con enlace");
    });
  }, 60_000);

  it("las fotos: la ruta va en la carpeta de su conversación y solo se pega a un mensaje una foto confirmada", async () => {
    const p = await pedidoConToken();
    await enTransaccion(async (c) => {
      const conv = await sembrarConversacion({ clienteId: ana.clienteId! }, c);
      const otra = await sembrarConversacion({ pedidoId: p.id }, c);
      const m = await sembrarMensaje({ conversacionId: conv, autor: "clienta" }, c);
      const insertar = (ruta: string, mensajeId: number | null, sha: string | null) =>
        errorSql(
          c,
          `insert into public.mensajes_fotos (conversacion_id, mensaje_id, ruta, sha256, mime, tamano_bytes, subida_por)
           values ($1, $2, $3, $4, 'image/jpeg', 100, 'clienta')`,
          [conv, mensajeId, ruta, sha],
        );
      const sha = "a".repeat(64);
      expect(await insertar(`${otra}/${randomUUID()}.jpg`, null, null)).toMatch(/mensajes_fotos_check/);
      expect(await insertar(`${conv}/${randomUUID()}.gif`, null, null)).toMatch(/mensajes_fotos_check/);
      expect(await insertar(`${conv}/${randomUUID()}.jpg`, m, null)).toMatch(/mensajes_fotos_check/);
      expect(await insertar(`${conv}/${randomUUID()}.jpg`, null, "no-es-hex")).toMatch(/mensajes_fotos_sha256_check/);
      expect(await insertar(`${conv}/${randomUUID()}.jpg`, m, sha)).toBeNull();
    });
  }, 60_000);

  it("los mensajes y sus fotos se van en cascada con su conversación", async () => {
    await enTransaccion(async (c) => {
      const conv = await sembrarConversacion({ clienteId: ana.clienteId! }, c);
      const m = await sembrarMensaje({ conversacionId: conv, autor: "clienta" }, c);
      await sembrarFoto({ conversacionId: conv, mensajeId: m }, c);
      await sembrarFoto({ conversacionId: conv }, c);
      expect(await errorSql(c, "delete from public.conversaciones where id = $1", [conv])).toBeNull();
      const {
        rows: [n],
      } = await c.query<{ mensajes: number; fotos: number }>(
        `select (select count(*)::int from public.mensajes where conversacion_id = $1) as mensajes,
                (select count(*)::int from public.mensajes_fotos where conversacion_id = $1) as fotos`,
        [conv],
      );
      expect(n).toEqual({ mensajes: 0, fotos: 0 });
    });
  });
});

type Registro = { ok: boolean; mensaje_id?: number; error?: string };

describe.skipIf(!HAY_DB)("0053 · internas: rondas, leído, texto, fotos, límite y avisos (P1·T2)", () => {
  let ana: UsuarioPrueba;
  const AHORA = Date.now();
  const hace = (horas: number) => new Date(AHORA - horas * 3_600_000);

  beforeAll(async () => {
    ana = await crearUsuario();
  }, 60_000);

  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  /** _chat_registrar_mensaje como postgres, dentro de `c`. */
  async function registrar(
    c: Client,
    o: {
      conv: string;
      autor: "clienta" | "tienda";
      texto?: string;
      fotos?: (string | null)[];
      visto?: number;
      pedidoId?: string | null;
    },
  ): Promise<Registro> {
    const r = await rpcEn<Registro>(c, "postgres", "_chat_registrar_mensaje", {
      p_conversacion_id: o.conv,
      p_autor: o.autor,
      p_personal_id: null,
      p_acceso_id: null,
      p_pedido_id: o.pedidoId ?? null,
      p_texto: o.texto ?? "Hola",
      p_fotos: o.fotos ?? [],
      p_visto_hasta: o.visto ?? 0,
    });
    if (r.error) throw new Error(r.error);
    return r.data!;
  }
  const idDe = (r: Registro) => {
    if (!r.ok) throw new Error(r.error);
    return r.mensaje_id!;
  };
  /** now() de la transacción con el formato de to_jsonb (el de `conversacion()`). */
  const ahoraEn = async (c: Client) =>
    (await c.query<{ a: string }>("select to_jsonb(now()) #>> '{}' as a")).rows[0].a;
  const VACIO = { ok: false, error: "CHAT_MENSAJE_VACIO" };
  const LARGO = { ok: false, error: "CHAT_TEXTO_LARGO" };
  const VENCIDA = { ok: false, error: "CHAT_FOTO_VENCIDA" };

  it("rondas: la clienta abre una, la tienda contesta y abre la suya; un aviso por ronda, a los 15 minutos", async () => {
    await enTransaccion(async (c) => {
      await encenderEn(c);
      const conv = await sembrarConversacion({ clienteId: ana.clienteId! }, c);
      const t0 = await ahoraEn(c);
      const m1 = idDe(await registrar(c, { conv, autor: "clienta", texto: "Hola" }));
      expect(await conversacion(conv, c)).toMatchObject({
        estado: "abierta",
        ultimo_autor: "clienta",
        ultimo_mensaje_en: t0,
        esperando_desde: t0,
        tienda_sin_leer_desde: t0,
        clienta_sin_leer_desde: null,
        tienda_leyo_hasta: 0,
        clienta_leyo_hasta: 0,
      });

      // Con la ronda abierta, otro mensaje de la clienta no mueve sus marcas ni encola otro aviso.
      await fijarMarcas(conv, { esperando_desde: hace(1), tienda_sin_leer_desde: hace(1) }, c);
      const m2 = idDe(await registrar(c, { conv, autor: "clienta", texto: "¿Siguen ahí?", visto: m1 }));
      let cv = (await conversacion(conv, c))!;
      expect(new Date(cv.esperando_desde!).getTime()).toBe(hace(1).getTime());
      expect(new Date(cv.tienda_sin_leer_desde!).getTime()).toBe(hace(1).getTime());
      expect(cv.clienta_leyo_hasta).toBe(m1);

      // La tienda contesta habiendo visto hasta m2: cierra «sin contestar» y abre la ronda de la clienta.
      const m3 = idDe(await registrar(c, { conv, autor: "tienda", texto: "Sí, aquí estamos", visto: m2 }));
      expect(await conversacion(conv, c)).toMatchObject({
        estado: "abierta",
        ultimo_autor: "tienda",
        ultimo_mensaje_en: t0,
        esperando_desde: null,
        tienda_leyo_hasta: m2,
        tienda_sin_leer_desde: null,
        clienta_sin_leer_desde: t0,
      });
      await registrar(c, { conv, autor: "tienda", texto: "¿Te ayudo con algo más?", visto: m3 });

      // La clienta escribe habiendo visto solo m3: m4 sigue sin leer; la tienda ya había leído todo: ronda nueva.
      const m5 = idDe(await registrar(c, { conv, autor: "clienta", texto: "Gracias", visto: m3 }));
      expect(await conversacion(conv, c)).toMatchObject({
        clienta_leyo_hasta: m3,
        clienta_sin_leer_desde: t0,
        tienda_sin_leer_desde: t0,
        esperando_desde: t0,
      });

      // p_visto_hasta no pasa del último mensaje que había antes de este.
      const m6 = idDe(await registrar(c, { conv, autor: "clienta", texto: "Listo", visto: 999_999_999_999 }));
      cv = (await conversacion(conv, c))!;
      expect(cv.clienta_leyo_hasta).toBe(m5);
      expect(cv.clienta_sin_leer_desde).toBeNull();
      expect(m6).toBeGreaterThan(m5);

      const avisos = await avisosChat(conv, c);
      expect(avisos.map((a) => [a.tipo, a.para, a.clave_idem, a.pedido_id, a.descartado_en])).toEqual([
        ["tienda_mensaje_nuevo", "tienda", `chat:tienda:${m1}`, null, null],
        ["te_contestamos", "clienta", `chat:clienta:${m3}`, null, null],
        ["tienda_mensaje_nuevo", "tienda", `chat:tienda:${m5}`, null, null],
      ]);
      expect(avisos[0].datos).toEqual({ conversacion_id: conv, mensaje_id: m1 });
      const {
        rows: [tiempos],
      } = await c.query(
        `select bool_and(enviar_desde = now() + interval '15 minutes') as quince,
                bool_and(caduca_en = now() + interval '7 days') as siete
           from public.avisos where datos->>'conversacion_id' = $1`,
        [conv],
      );
      expect(tiempos).toEqual({ quince: true, siete: true });
    });
  }, 60_000);

  it("con la tienda apagada el aviso nace descartado con 'inactivo'", async () => {
    await enTransaccion(async (c) => {
      const conv = await sembrarConversacion({ clienteId: ana.clienteId! }, c);
      idDe(await registrar(c, { conv, autor: "clienta" }));
      const [a] = await avisosChat(conv, c);
      expect(a.ultimo_error).toBe("inactivo");
      expect(a.descartado_en).not.toBeNull();
    });
  });

  it("el aviso de una invitada lleva su pedido; el de una cuenta, el pedido marcado (a la tienda) o ninguno (a la clienta)", async () => {
    const invitada = await pedidoConToken();
    const deAna = await pedidoConToken({ sb: ana.sb });
    await enTransaccion(async (c) => {
      await encenderEn(c);
      const convInvitada = await sembrarConversacion({ pedidoId: invitada.id }, c);
      const a1 = idDe(await registrar(c, { conv: convInvitada, autor: "clienta" }));
      await registrar(c, { conv: convInvitada, autor: "tienda", visto: a1 });
      const convAna = await sembrarConversacion({ clienteId: ana.clienteId! }, c);
      const b1 = idDe(await registrar(c, { conv: convAna, autor: "clienta", pedidoId: deAna.id }));
      await registrar(c, { conv: convAna, autor: "tienda", visto: b1, pedidoId: deAna.id });
      expect((await avisosChat(convInvitada, c)).map((a) => [a.tipo, a.pedido_id])).toEqual([
        ["tienda_mensaje_nuevo", invitada.id],
        ["te_contestamos", invitada.id],
      ]);
      expect((await avisosChat(convAna, c)).map((a) => [a.tipo, a.pedido_id])).toEqual([
        ["tienda_mensaje_nuevo", deAna.id],
        ["te_contestamos", null],
      ]);
    });
  }, 90_000);

  it("un mensaje con solo fotos guarda texto '' y pega sus fotos, de la clienta y de la tienda, y abre la ronda", async () => {
    await enTransaccion(async (c) => {
      await encenderEn(c);
      const conv = await sembrarConversacion({ clienteId: ana.clienteId! }, c);
      const f1 = await sembrarFoto({ conversacionId: conv, subidaPor: "clienta", confirmada: true }, c);
      const f2 = await sembrarFoto({ conversacionId: conv, subidaPor: "clienta", confirmada: true }, c);
      const m1 = idDe(await registrar(c, { conv, autor: "clienta", texto: " \n ", fotos: [f1.id, f2.id] }));
      const f3 = await sembrarFoto({ conversacionId: conv, subidaPor: "tienda", confirmada: true }, c);
      const m2 = idDe(await registrar(c, { conv, autor: "tienda", texto: "", fotos: [f3.id], visto: m1 }));
      expect((await mensajesDe(conv, c)).map((m) => [m.id, m.autor, m.texto])).toEqual([
        [m1, "clienta", ""],
        [m2, "tienda", ""],
      ]);
      const {
        rows: [pegadas],
      } = await c.query(
        `select count(*) filter (where mensaje_id = $2)::int as de_m1, count(*) filter (where mensaje_id = $3)::int as de_m2
           from public.mensajes_fotos where conversacion_id = $1`,
        [conv, m1, m2],
      );
      expect(pegadas).toEqual({ de_m1: 2, de_m2: 1 });
      expect((await avisosChat(conv, c)).map((a) => a.tipo)).toEqual(["tienda_mensaje_nuevo", "te_contestamos"]);
    });
  }, 120_000);

  it("texto: vacío o solo espacios da CHAT_MENSAJE_VACIO; 2,001 da CHAT_TEXTO_LARGO; 2,000 emojis pasan; se guarda normalizado", async () => {
    await enTransaccion(async (c) => {
      const conv = await sembrarConversacion({ clienteId: ana.clienteId! }, c);
      const cuatro = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
      expect(await registrar(c, { conv, autor: "clienta", texto: "" })).toEqual(VACIO);
      expect(await registrar(c, { conv, autor: "clienta", texto: " \n\u00A0\u3000\t " })).toEqual(VACIO);
      expect(await registrar(c, { conv, autor: "tienda", texto: "" })).toEqual(VACIO);
      expect(await registrar(c, { conv, autor: "clienta", texto: "x".repeat(2001) })).toEqual(LARGO);
      // El orden de la base: largo, fotos y vacío.
      expect(await registrar(c, { conv, autor: "clienta", texto: "x".repeat(2001), fotos: cuatro })).toEqual(LARGO);
      expect(await registrar(c, { conv, autor: "clienta", texto: "", fotos: cuatro })).toEqual({
        ok: false,
        error: "CHAT_FOTOS_MAXIMO",
      });
      const emojis = idDe(await registrar(c, { conv, autor: "clienta", texto: "😀".repeat(2000) }));
      const normal = idDe(await registrar(c, { conv, autor: "clienta", texto: " \r\nHola\r\nmundo\u0085 \u00A0" }));
      const filas = await mensajesDe(conv, c);
      expect(filas.map((m) => m.id)).toEqual([emojis, normal]);
      expect(filas[1].texto).toBe("Hola\nmundo");
      expect(await registrar(c, { conv: randomUUID(), autor: "clienta" })).toEqual({
        ok: false,
        error: "CHAT_NO_EXISTE",
      });
    });
  });

  it("una foto de otra conversación, del otro lado, ya mandada, sin confirmar, de más de 24 h, repetida o nula da CHAT_FOTO_VENCIDA y no inserta nada", async () => {
    const p = await pedidoConToken();
    await enTransaccion(async (c) => {
      const conv = await sembrarConversacion({ clienteId: ana.clienteId! }, c);
      const otra = await sembrarConversacion({ pedidoId: p.id }, c);
      const m0 = await sembrarMensaje({ conversacionId: conv, autor: "clienta" }, c);
      const buena = await sembrarFoto({ conversacionId: conv, confirmada: true }, c);
      const malas = [
        (await sembrarFoto({ conversacionId: otra, confirmada: true }, c)).id,
        (await sembrarFoto({ conversacionId: conv, subidaPor: "tienda", confirmada: true }, c)).id,
        (await sembrarFoto({ conversacionId: conv, mensajeId: m0 }, c)).id,
        (await sembrarFoto({ conversacionId: conv, confirmada: false }, c)).id,
        (await sembrarFoto({ conversacionId: conv, confirmada: true, subidaEn: hace(25) }, c)).id,
      ];
      for (const mala of malas) {
        expect(await registrar(c, { conv, autor: "clienta", texto: "Con foto", fotos: [buena.id, mala] })).toEqual(
          VENCIDA,
        );
      }
      expect(await registrar(c, { conv, autor: "clienta", fotos: [buena.id, buena.id] })).toEqual(VENCIDA);
      expect(await registrar(c, { conv, autor: "clienta", fotos: [buena.id, null] })).toEqual(VENCIDA);
      expect((await mensajesDe(conv, c)).map((m) => m.id)).toEqual([m0]);
      const {
        rows: [f],
      } = await c.query("select mensaje_id from public.mensajes_fotos where id = $1", [buena.id]);
      expect(f.mensaje_id).toBeNull();
      // La buena sola sí sirve.
      expect((await registrar(c, { conv, autor: "clienta", fotos: [buena.id] })).ok).toBe(true);
    });
  }, 60_000);

  it("con 20 mensajes de la clienta en la ventana, el siguiente da CHAT_ESPERA y el contador queda guardado; la tienda no tiene límite", async () => {
    await enTransaccion(async (c) => {
      const conv = await sembrarConversacion({ clienteId: ana.clienteId! }, c);
      await c.query(
        `insert into public.rate_limits (clave, ventana_inicio, conteo)
         values ('chat:' || $1, to_timestamp(floor(extract(epoch from now()) / 600) * 600), 20)
         on conflict (clave, ventana_inicio) do update set conteo = 20`,
        [conv],
      );
      expect(await registrar(c, { conv, autor: "clienta" })).toEqual({ ok: false, error: "CHAT_ESPERA" });
      const {
        rows: [r],
      } = await c.query<{ conteo: number }>("select conteo from public.rate_limits where clave = 'chat:' || $1", [
        conv,
      ]);
      expect(r.conteo).toBe(21);
      expect((await registrar(c, { conv, autor: "tienda" })).ok).toBe(true);
      expect(await mensajesDe(conv, c)).toHaveLength(1);
    });
  });

  it("_chat_conversacion_clienta: por sesión, por enlace, CHAT_EN_TU_CUENTA y SIN_ACCESO; crea solo si se pide", async () => {
    const invitada = await pedidoConToken();
    const deAna = await pedidoConToken({ sb: ana.sb });
    await enTransaccion(async (c) => {
      const acceso = async (numero: string | null, token: string | null, uid: string | null, crear: boolean) =>
        (
          await rpcEn<Record<string, unknown>>(c, "postgres", "_chat_conversacion_clienta", {
            p_numero: numero,
            p_token: token,
            p_auth_uid: uid,
            p_crear: crear,
          })
        ).data;
      const SIN_ACCESO = { ok: false, error: "SIN_ACCESO" };
      expect(await acceso(null, null, ana.userId, false)).toEqual({
        ok: true,
        conversacion_id: null,
        cliente_id: ana.clienteId,
        pedido_id: null,
        acceso_id: null,
      });
      const creada = (await acceso(null, null, ana.userId, true))!.conversacion_id;
      expect(creada).toEqual(expect.any(String));
      expect((await acceso(null, null, ana.userId, true))!.conversacion_id).toBe(creada);
      expect(await acceso(null, null, null, true)).toEqual(SIN_ACCESO);
      expect(await acceso(null, null, randomUUID(), true)).toEqual(SIN_ACCESO);

      const porEnlace = (await acceso(invitada.numero, invitada.token, null, false))!;
      expect(porEnlace).toMatchObject({ ok: true, conversacion_id: null, cliente_id: null, pedido_id: invitada.id });
      expect(porEnlace.acceso_id).toEqual(expect.any(String));
      expect(await acceso(invitada.numero, "skp_otro", null, true)).toEqual(SIN_ACCESO);
      expect(await acceso(invitada.numero, null, ana.userId, true)).toEqual(SIN_ACCESO);

      expect(await acceso(deAna.numero, deAna.token, null, true)).toEqual({ ok: false, error: "CHAT_EN_TU_CUENTA" });
      expect(await acceso(deAna.numero, null, ana.userId, true)).toEqual({ ok: false, error: "CHAT_EN_TU_CUENTA" });
      const {
        rows: [n],
      } = await c.query("select count(*)::int as n from public.conversaciones where pedido_id = $1", [deAna.id]);
      expect(n.n).toBe(0);

      const ninguno = await rpcEn(c, "postgres", "_chat_crear_conversacion", { p_cliente_id: null, p_pedido_id: null });
      expect(ninguno.error).toMatch(/CHAT_NO_EXISTE/);
    });
  }, 90_000);

  it("_chat_fotos_vivas cuenta las mandadas y las pendientes de menos de 24 h; _chat_sin_leer_desde da el primer mensaje del otro lado sin leer", async () => {
    await enTransaccion(async (c) => {
      const conv = await sembrarConversacion({ clienteId: ana.clienteId! }, c);
      const m1 = await sembrarMensaje({ conversacionId: conv, autor: "clienta", creadoEn: hace(3) }, c);
      const m2 = await sembrarMensaje({ conversacionId: conv, autor: "tienda", creadoEn: hace(2) }, c);
      const m3 = await sembrarMensaje({ conversacionId: conv, autor: "clienta", creadoEn: hace(1) }, c);
      await sembrarFoto({ conversacionId: conv, mensajeId: m1, subidaEn: hace(30) }, c); // mandada: cuenta
      await sembrarFoto({ conversacionId: conv, subidaPor: "tienda" }, c); // autorizada: cuenta
      await sembrarFoto({ conversacionId: conv, confirmada: true }, c); // confirmada: cuenta
      await sembrarFoto({ conversacionId: conv, confirmada: true, subidaEn: hace(25) }, c); // vieja sin mandar: no
      const {
        rows: [vivas],
      } = await c.query<{ n: number }>("select public._chat_fotos_vivas($1) as n", [conv]);
      expect(vivas.n).toBe(3);
      const desde = async (autor: string, hasta: number) =>
        (
          await c.query<{ d: string | null }>(
            "select to_jsonb(public._chat_sin_leer_desde($1, $2, $3)) #>> '{}' as d",
            [conv, autor, hasta],
          )
        ).rows[0].d;
      expect(new Date((await desde("clienta", 0))!).getTime()).toBe(hace(3).getTime());
      expect(new Date((await desde("clienta", m1))!).getTime()).toBe(hace(1).getTime());
      expect(await desde("clienta", m3)).toBeNull();
      expect(new Date((await desde("tienda", m1))!).getTime()).toBe(hace(2).getTime());
      expect(await desde("tienda", m2)).toBeNull();
    });
  });
});
