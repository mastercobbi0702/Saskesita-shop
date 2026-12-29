/**
 * Chat (0053) contra la Supabase local (diseño 6, 7.1, 7.2 y 15.1). Cada tarea de la Parte 1
 * agrega su `describe` al final: T1 las tablas, el CHECK de `texto` y el disparador; T2 las
 * internas (rondas, leído y avisos); T3 las seis de la clienta; T4 las nueve del personal.
 * Lo que necesita la tienda encendida corre dentro de una transacción que se deshace
 * (`encenderEn`, G6). Se SALTA sin Supabase local.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mensajesDe, sembrarConversacion, sembrarFoto, sembrarMensaje } from "../helpers/chat";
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
