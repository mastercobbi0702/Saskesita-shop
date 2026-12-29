/**
 * Chat (0053) contra la Supabase local (diseño 6, 7.1, 7.2 y 15.1). Cada tarea de la Parte 1
 * agrega su `describe` al final: T1 las tablas, el CHECK de `texto` y el disparador; T2 las
 * internas (rondas, leído y avisos); T3 las seis de la clienta; T4 las nueve del personal.
 * Lo que necesita la tienda encendida corre dentro de una transacción que se deshace
 * (`encenderEn`, G6). Se SALTA sin Supabase local.
 */
import { createHash, randomUUID } from "node:crypto";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { RUTA_FOTO } from "@/lib/chat/reglas";
import {
  accesoChat,
  avisosChat,
  borrarFotosChatDePrueba,
  bytesFoto,
  conversacion,
  encenderEn,
  fijarMarcas,
  mensajesDe,
  rpcEn,
  sembrarConversacion,
  sembrarFoto,
  sembrarMensaje,
  subirAlDeposito,
  subirFotoClienta,
} from "../helpers/chat";
import { admin, crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { DB_URL } from "../helpers/limpieza";
import { consultaPg, enTransaccion, errorSql, pedidoConToken } from "../helpers/pedido-confiable";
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

type Resp = { ok: boolean; error?: string; [llave: string]: unknown };

describe.skipIf(!HAY_DB)("0053 · las seis de la clienta (P1·T3)", () => {
  let ana: UsuarioPrueba;
  let bea: UsuarioPrueba;
  let jefa: UsuarioPrueba;
  let jefaId = "";
  const AHORA = Date.now();
  const hace = (horas: number) => new Date(AHORA - horas * 3_600_000);
  const SIN_ACCESO = { ok: false, error: "SIN_ACCESO" };
  const VENCIDA = { ok: false, error: "CHAT_FOTO_VENCIDA" };
  const INVALIDA = { ok: false, error: "CHAT_FOTO_INVALIDA" };
  const AJENO = { ok: false, error: "CHAT_PEDIDO_AJENO" };

  beforeAll(async () => {
    [ana, bea, jefa] = await Promise.all([crearUsuario(), crearUsuario(), crearAdmin()]);
    const [j] = await consultaPg<{ id: string }>("select id from public.usuarios_admin where auth_user_id = $1", [
      jefa.userId,
    ]);
    jefaId = j.id;
  }, 60_000);

  afterAll(async () => {
    await borrarFotosChatDePrueba();
    await limpiarTodo();
  }, 120_000);

  const deAna = () => accesoChat({ numero: null, authUid: ana.userId });
  /** Una de las seis como la tienda web (service role), dentro de `c`. */
  async function llamar(c: Client, fn: string, args: Record<string, unknown>): Promise<Resp> {
    const r = await rpcEn<Resp>(c, "servidor", fn, args);
    if (r.error) throw new Error(r.error);
    return r.data!;
  }
  const enviarComo = (c: Client, acceso: Record<string, unknown>, pedido: string | null, texto: string, fotos: string[] = []) =>
    llamar(c, "enviar_mensaje_clienta", { ...acceso, p_pedido_numero: pedido, p_texto: texto, p_fotos: fotos, p_visto_hasta: 0 });
  const convDeAna = async (c: Client) =>
    (await c.query<{ id: string }>("select id from public.conversaciones where cliente_id = $1", [ana.clienteId]))
      .rows[0]?.id ?? null;

  it("con la tienda apagada, las seis responden CHAT_NO_DISPONIBLE por la API y no crean nada", async () => {
    const acceso = deAna();
    const respuestas = await Promise.all([
      admin().rpc("mensajes_clienta", acceso),
      admin().rpc("enviar_mensaje_clienta", {
        ...acceso,
        p_pedido_numero: null,
        p_texto: "Hola",
        p_fotos: [],
        p_visto_hasta: 0,
      }),
      admin().rpc("autorizar_foto_clienta", { ...acceso, p_mime: "image/jpeg", p_tamano: 100 }),
      admin().rpc("registrar_foto_clienta", { ...acceso, p_ruta: "x", p_sha256: "0".repeat(64) }),
      admin().rpc("marcar_leida_clienta", { ...acceso, p_hasta_id: 1 }),
      admin().rpc("foto_clienta", { ...acceso, p_foto_id: randomUUID() }),
    ]);
    for (const r of respuestas) {
      expect(r.error, r.error?.message).toBeNull();
      expect(r.data).toEqual({ ok: false, error: "CHAT_NO_DISPONIBLE" });
    }
    const [n] = await consultaPg<{ n: number }>(
      "select count(*)::int as n from public.conversaciones where cliente_id = $1",
      [ana.clienteId],
    );
    expect(n.n).toBe(0);
  }, 60_000);

  it("mensajes_clienta sin conversación no la crea; SIN_ACCESO y CHAT_EN_TU_CUENTA se regresan tal cual", async () => {
    const invitada = await pedidoConToken();
    const deBea = await pedidoConToken({ sb: bea.sb });
    await enTransaccion(async (c) => {
      await encenderEn(c);
      const vacia = { ok: true, conversacion: null, mensajes: [], hay_anteriores: false };
      expect(await llamar(c, "mensajes_clienta", deAna())).toEqual(vacia);
      expect(await llamar(c, "mensajes_clienta", accesoChat({ numero: invitada.numero, token: invitada.token }))).toEqual(
        vacia,
      );
      expect(await llamar(c, "mensajes_clienta", accesoChat({ numero: invitada.numero, token: "skp_otro" }))).toEqual(
        SIN_ACCESO,
      );
      expect(await llamar(c, "mensajes_clienta", accesoChat({ numero: null }))).toEqual(SIN_ACCESO);
      expect(await llamar(c, "mensajes_clienta", accesoChat({ numero: deBea.numero, token: deBea.token }))).toEqual({
        ok: false,
        error: "CHAT_EN_TU_CUENTA",
      });
      const {
        rows: [n],
      } = await c.query("select count(*)::int as n from public.conversaciones where cliente_id = $1 or pedido_id = $2", [
        ana.clienteId,
        invitada.id,
      ]);
      expect(n.n).toBe(0);
    });
  }, 90_000);

  it("la clienta con cuenta escribe: nace su conversación, marca solo pedidos suyos y lee la firma de la tienda sin el personal", async () => {
    const suyo = await pedidoConToken({ sb: ana.sb });
    const borrado = await pedidoConToken({ sb: ana.sb });
    const ajeno = await pedidoConToken({ sb: bea.sb });
    const invitada = await pedidoConToken();
    await enTransaccion(async (c) => {
      await encenderEn(c);
      await c.query("update public.pedidos set eliminado_en = now() where id = $1", [borrado.id]);
      for (const otro of [ajeno.numero, invitada.numero, borrado.numero, "SK-99999999"]) {
        expect(await enviarComo(c, deAna(), otro, "Hola"), otro).toEqual(AJENO);
      }
      const m1 = (await enviarComo(c, deAna(), suyo.numero, "¿Ya salió mi pedido?")).mensaje_id as number;
      const m2 = (await enviarComo(c, deAna(), "", "Y otra cosa")).mensaje_id as number;
      const conv = (await convDeAna(c))!;
      const f = await sembrarFoto({ conversacionId: conv, subidaPor: "tienda", confirmada: true }, c);
      const r3 = await rpcEn<{ ok: boolean; mensaje_id: number }>(c, "postgres", "_chat_registrar_mensaje", {
        p_conversacion_id: conv,
        p_autor: "tienda",
        p_personal_id: jefaId,
        p_acceso_id: null,
        p_pedido_id: null,
        p_texto: "Sale mañana",
        p_fotos: [f.id],
        p_visto_hasta: m2,
      });
      const m3 = r3.data!.mensaje_id;
      expect(await llamar(c, "mensajes_clienta", deAna())).toEqual({
        ok: true,
        conversacion: { id: conv, estado: "abierta", sin_leer: 1, fotos_usadas: 1, clienta_escribio: true },
        mensajes: [
          {
            id: m1,
            autor: "clienta",
            firma: null,
            texto: "¿Ya salió mi pedido?",
            creado_en: expect.any(String),
            pedido_numero: suyo.numero,
            fotos: [],
          },
          {
            id: m2,
            autor: "clienta",
            firma: null,
            texto: "Y otra cosa",
            creado_en: expect.any(String),
            pedido_numero: null,
            fotos: [],
          },
          {
            id: m3,
            autor: "tienda",
            firma: "Saskesita",
            texto: "Sale mañana",
            creado_en: expect.any(String),
            pedido_numero: null,
            fotos: [f.id],
          },
        ],
        hay_anteriores: false,
      });
    });
  }, 120_000);

  it("la invitada escribe con su enlace: su conversación es la del pedido, el mensaje guarda el acceso y solo marca su pedido", async () => {
    const p = await pedidoConToken();
    const otro = await pedidoConToken();
    await enTransaccion(async (c) => {
      await encenderEn(c);
      const acceso = accesoChat({ numero: p.numero, token: p.token });
      expect(await enviarComo(c, acceso, otro.numero, "Hola")).toEqual(AJENO);
      const r = await enviarComo(c, acceso, p.numero, "Hola, soy la del pedido");
      expect(r).toEqual({ ok: true, mensaje_id: expect.any(Number) });
      const {
        rows: [m],
      } = await c.query(
        `select cv.pedido_id as conv_pedido, cv.cliente_id as conv_cliente, m.pedido_id,
                m.acceso_id is not null as con_acceso, m.personal_id
           from public.mensajes m join public.conversaciones cv on cv.id = m.conversacion_id
          where m.id = $1`,
        [r.mensaje_id],
      );
      expect(m).toEqual({ conv_pedido: p.id, conv_cliente: null, pedido_id: p.id, con_acceso: true, personal_id: null });
      const leidos = await llamar(c, "mensajes_clienta", acceso);
      expect((leidos.mensajes as { pedido_numero: string }[]).map((x) => x.pedido_numero)).toEqual([p.numero]);
    });
  }, 90_000);

  it("fotos de la clienta: sin conversación da CHAT_FOTO_VENCIDA; autorizar revisa tipo y tamaño, crea la conversación y da la ruta; se registra y se manda", async () => {
    await enTransaccion(async (c) => {
      await encenderEn(c);
      await c.query("delete from public.rate_limits where clave = 'chat_fotos:global'");
      expect(await enviarComo(c, deAna(), null, "", [randomUUID()])).toEqual(VENCIDA);
      const malas: [string | null, number | null][] = [
        ["image/gif", 100],
        ["application/pdf", 100],
        [null, 100],
        ["image/jpeg", 0],
        ["image/jpeg", 5_242_881],
        ["image/jpeg", null],
      ];
      for (const [mime, tamano] of malas) {
        expect(await llamar(c, "autorizar_foto_clienta", { ...deAna(), p_mime: mime, p_tamano: tamano })).toEqual(
          INVALIDA,
        );
      }
      expect(await convDeAna(c)).toBeNull();
      const foto = await subirFotoClienta({ numero: null, authUid: ana.userId, mime: "image/png" }, c);
      const conv = (await convDeAna(c))!;
      expect(foto.ruta).toMatch(RUTA_FOTO);
      expect(foto.ruta.startsWith(`${conv}/`)).toBe(true);
      expect(foto.ruta.endsWith(".png")).toBe(true);
      const {
        rows: [f],
      } = await c.query(
        "select sha256, tamano_bytes, mime, subida_por, mensaje_id, personal_id from public.mensajes_fotos where id = $1",
        [foto.fotoId],
      );
      expect(f).toEqual({
        sha256: foto.sha256,
        tamano_bytes: 24,
        mime: "image/png",
        subida_por: "clienta",
        mensaje_id: null,
        personal_id: null,
      });
      expect(await llamar(c, "foto_clienta", { ...deAna(), p_foto_id: foto.fotoId })).toEqual({
        ok: true,
        ruta: foto.ruta,
      });
      expect((await enviarComo(c, deAna(), null, "", [foto.fotoId])).ok).toBe(true);
      // Ya mandada: no se vuelve a registrar.
      expect(
        await llamar(c, "registrar_foto_clienta", { ...deAna(), p_ruta: foto.ruta, p_sha256: foto.sha256 }),
      ).toEqual(VENCIDA);
    });
  }, 90_000);

  it("registrar_foto_clienta: sha256 mal formado o sin objeto da CHAT_FOTO_INVALIDA; otra conversación, otra ruta o más de 24 h, CHAT_FOTO_VENCIDA", async () => {
    const p = await pedidoConToken();
    await enTransaccion(async (c) => {
      await encenderEn(c);
      await c.query("delete from public.rate_limits where clave = 'chat_fotos:global'");
      const bytes = bytesFoto("image/jpeg");
      const sha = createHash("sha256").update(bytes).digest("hex");
      expect(await llamar(c, "registrar_foto_clienta", { ...deAna(), p_ruta: "x", p_sha256: sha })).toEqual(VENCIDA);
      const a = await llamar(c, "autorizar_foto_clienta", { ...deAna(), p_mime: "image/jpeg", p_tamano: 1000 });
      const ruta = a.ruta as string;
      const conv = (await convDeAna(c))!;
      const registrar = (acceso: Record<string, unknown>, r: string, s: string | null) =>
        llamar(c, "registrar_foto_clienta", { ...acceso, p_ruta: r, p_sha256: s });
      for (const malo of ["", "A".repeat(64), "a".repeat(63), null]) {
        expect(await registrar(deAna(), ruta, malo)).toEqual(INVALIDA);
      }
      // Sin el archivo en el depósito.
      expect(await registrar(deAna(), ruta, sha)).toEqual(INVALIDA);
      // El archivo con otro tipo que el autorizado.
      await subirAlDeposito(ruta, bytesFoto("image/png"), "image/png");
      expect(await registrar(deAna(), ruta, sha)).toEqual(INVALIDA);
      // De otra conversación (la invitada ya tiene la suya) o una ruta que no se autorizó.
      const deInvitada = accesoChat({ numero: p.numero, token: p.token });
      expect((await enviarComo(c, deInvitada, null, "Hola")).ok).toBe(true);
      expect(await registrar(deInvitada, ruta, sha)).toEqual(VENCIDA);
      expect(await registrar(deAna(), `${conv}/${randomUUID()}.jpg`, sha)).toEqual(VENCIDA);
      // Más de 24 h.
      await c.query("update public.mensajes_fotos set subida_en = now() - interval '25 hours' where ruta = $1", [ruta]);
      expect(await registrar(deAna(), ruta, sha)).toEqual(VENCIDA);
    });
  }, 90_000);

  it("marcar_leida_clienta: sin conversación no hace nada; con ella mueve solo su lado, sin retroceder ni pasar del último", async () => {
    await enTransaccion(async (c) => {
      await encenderEn(c);
      expect(await llamar(c, "marcar_leida_clienta", { ...deAna(), p_hasta_id: 5 })).toEqual({ ok: true });
      expect(await convDeAna(c)).toBeNull();
      const conv = await sembrarConversacion({ clienteId: ana.clienteId! }, c);
      const t1 = await sembrarMensaje({ conversacionId: conv, autor: "tienda", creadoEn: hace(2) }, c);
      const t2 = await sembrarMensaje({ conversacionId: conv, autor: "tienda", creadoEn: hace(1) }, c);
      await fijarMarcas(conv, { clienta_sin_leer_desde: hace(2) }, c);
      const marcar = (hasta: number | null) => llamar(c, "marcar_leida_clienta", { ...deAna(), p_hasta_id: hasta });
      expect(await marcar(t1)).toEqual({ ok: true });
      let cv = (await conversacion(conv, c))!;
      expect(cv.clienta_leyo_hasta).toBe(t1);
      expect(new Date(cv.clienta_sin_leer_desde!).getTime()).toBe(hace(1).getTime());
      await marcar(0);
      await marcar(null);
      expect((await conversacion(conv, c))!.clienta_leyo_hasta).toBe(t1);
      await marcar(999_999_999_999);
      cv = (await conversacion(conv, c))!;
      expect(cv.clienta_leyo_hasta).toBe(t2);
      expect(cv.clienta_sin_leer_desde).toBeNull();
      expect(cv.tienda_leyo_hasta).toBe(0);
    });
  }, 120_000);

  it("foto_clienta: ve las mandadas de los dos lados y sus pendientes confirmadas; nada más", async () => {
    const p = await pedidoConToken();
    await enTransaccion(async (c) => {
      await encenderEn(c);
      const conv = await sembrarConversacion({ clienteId: ana.clienteId! }, c);
      const otra = await sembrarConversacion({ pedidoId: p.id }, c);
      const mt = await sembrarMensaje({ conversacionId: conv, autor: "tienda" }, c);
      const deTienda = await sembrarFoto({ conversacionId: conv, mensajeId: mt, subidaPor: "tienda" }, c);
      const suyaConfirmada = await sembrarFoto({ conversacionId: conv, confirmada: true }, c);
      const suyaSinConfirmar = await sembrarFoto({ conversacionId: conv }, c);
      const tiendaPendiente = await sembrarFoto({ conversacionId: conv, subidaPor: "tienda", confirmada: true }, c);
      const deOtra = await sembrarFoto({ conversacionId: otra, confirmada: true }, c);
      const ver = (acceso: Record<string, unknown>, id: string) => llamar(c, "foto_clienta", { ...acceso, p_foto_id: id });
      expect(await ver(deAna(), deTienda.id)).toEqual({ ok: true, ruta: deTienda.ruta });
      expect(await ver(deAna(), suyaConfirmada.id)).toEqual({ ok: true, ruta: suyaConfirmada.ruta });
      for (const f of [suyaSinConfirmar, tiendaPendiente, deOtra]) {
        expect(await ver(deAna(), f.id)).toEqual(SIN_ACCESO);
      }
      expect(await ver(deAna(), randomUUID())).toEqual(SIN_ACCESO);
      expect(await ver(accesoChat({ numero: p.numero, token: p.token }), deOtra.id)).toEqual({
        ok: true,
        ruta: deOtra.ruta,
      });
    });
  }, 60_000);

  it("mensajes_clienta pagina de 50 en orden ascendente: los más nuevos, antes de un id o desde un id; gana p_desde_id", async () => {
    await enTransaccion(async (c) => {
      await encenderEn(c);
      const conv = await sembrarConversacion({ clienteId: ana.clienteId! }, c);
      await c.query(
        `insert into public.mensajes (conversacion_id, autor, texto)
         select $1, case when g % 2 = 0 then 'tienda' else 'clienta' end, 'Mensaje ' || g
           from generate_series(1, 120) g`,
        [conv],
      );
      const ids = (
        await c.query<{ id: string }>("select id from public.mensajes where conversacion_id = $1 order by id", [conv])
      ).rows.map((r) => Number(r.id));
      const pagina = async (args: { p_desde_id?: number; p_antes_id?: number }) => {
        const r = await llamar(c, "mensajes_clienta", { ...deAna(), p_desde_id: null, p_antes_id: null, ...args });
        return { ids: (r.mensajes as { id: number }[]).map((m) => m.id), hay: r.hay_anteriores };
      };
      expect(await pagina({})).toEqual({ ids: ids.slice(70), hay: true });
      expect(await pagina({ p_antes_id: ids[70] })).toEqual({ ids: ids.slice(20, 70), hay: true });
      expect(await pagina({ p_antes_id: ids[20] })).toEqual({ ids: ids.slice(0, 20), hay: false });
      expect(await pagina({ p_desde_id: ids[9] })).toEqual({ ids: ids.slice(10, 60), hay: false });
      expect(await pagina({ p_desde_id: ids[109], p_antes_id: ids[5] })).toEqual({ ids: ids.slice(110), hay: false });
      const r = await llamar(c, "mensajes_clienta", deAna());
      expect(r.conversacion).toEqual({ id: conv, estado: "abierta", sin_leer: 60, fotos_usadas: 0, clienta_escribio: true });
    });
  }, 60_000);

  it("una invitada escribe también en un pedido cancelado (ninguna de las seis revisa el estado del pedido)", async () => {
    const p = await pedidoConToken();
    await enTransaccion(async (c) => {
      await encenderEn(c);
      await c.query("update public.pedidos set estado = 'cancelado', cancelado_en = now() where id = $1", [p.id]);
      const acceso = accesoChat({ numero: p.numero, token: p.token });
      const r = await enviarComo(c, acceso, p.numero, "Ya cancelé, ¿me ayudan con el reembolso?");
      expect(r).toEqual({ ok: true, mensaje_id: expect.any(Number) });
      const leidos = await llamar(c, "mensajes_clienta", acceso);
      expect((leidos.mensajes as { id: number; pedido_numero: string | null }[]).map((m) => [m.id, m.pedido_numero])).toEqual(
        [[r.mensaje_id, p.numero]],
      );
    });
  }, 90_000);

  /**
   * Dos conexiones crean a la vez la misma conversación (diseño 7.1 y 15.1): la segunda espera a la
   * primera y, con `on conflict`, usa la misma, sin error. Se comete: lo borra `limpiarTodo`.
   */
  async function crearALaVez(numero: string | null, token: string | null, uid: string | null): Promise<string> {
    const c1 = new Client({ connectionString: DB_URL });
    const c2 = new Client({ connectionString: DB_URL });
    await c1.connect();
    await c2.connect();
    try {
      const crear = (c: Client) =>
        c.query<{ r: { ok: boolean; conversacion_id: string } }>(
          "select public._chat_conversacion_clienta($1, $2, $3, true) as r",
          [numero, token, uid],
        );
      await c1.query("begin");
      await c2.query("begin");
      const primera = (await crear(c1)).rows[0].r;
      expect(primera).toMatchObject({ ok: true, conversacion_id: expect.any(String) });
      const segunda = crear(c2);
      const antes = await Promise.race([
        segunda.then(() => "terminó"),
        new Promise((r) => setTimeout(() => r("esperando"), 500)),
      ]);
      expect(antes).toBe("esperando");
      await c1.query("commit");
      expect((await segunda).rows[0].r).toMatchObject({ ok: true, conversacion_id: primera.conversacion_id });
      await c2.query("commit");
      return primera.conversacion_id;
    } finally {
      await c1.end();
      await c2.end();
    }
  }

  it("dos conexiones crean a la vez la conversación de una cuenta: las dos reciben la misma y ninguna da error", async () => {
    const cami = await crearUsuario();
    await crearALaVez(null, null, cami.userId);
    const [n] = await consultaPg<{ n: number }>(
      "select count(*)::int as n from public.conversaciones where cliente_id = $1",
      [cami.clienteId],
    );
    expect(n.n).toBe(1);
  }, 60_000);

  it("dos conexiones crean a la vez la conversación de un pedido de invitada: las dos reciben la misma", async () => {
    const p = await pedidoConToken();
    await crearALaVez(p.numero, p.token, null);
    const [n] = await consultaPg<{ n: number }>(
      "select count(*)::int as n from public.conversaciones where pedido_id = $1",
      [p.id],
    );
    expect(n.n).toBe(1);
  }, 60_000);
});
