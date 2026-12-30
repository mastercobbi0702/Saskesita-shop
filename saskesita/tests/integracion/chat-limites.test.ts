/**
 * Chat (0053): los límites de la base (diseño 8, 10 y 15.1). Los 20 mensajes cada 10 minutos,
 * las 3 fotos por mensaje, el tope de 50 fotos vivas y la cuota diaria en MB (con el tamaño real
 * de las confirmadas) y en fotos. Las dos conexiones que crean la misma conversación a la vez
 * van en chat.test.ts (contrato 1.1, P1·T3). Lo que necesita la tienda encendida corre en una
 * transacción que se deshace (G6). Se SALTA sin Supabase local.
 */
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { accesoChat, encenderEn, rpcEn, sembrarConversacion, sembrarFoto, sembrarMensaje } from "../helpers/chat";
import { crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { enTransaccion } from "../helpers/pedido-confiable";
import { limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();
const MB5 = 5_242_880;
const CUOTA_MB = 157_286_400;
type Resp = { ok: boolean; error?: string; ruta?: string; mensaje_id?: number };

describe.skipIf(!HAY_DB)("0053 · límites del chat (P1·T3)", () => {
  let ana: UsuarioPrueba;

  beforeAll(async () => {
    ana = await crearUsuario();
  }, 60_000);

  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  const deAna = () => accesoChat({ numero: null, authUid: ana.userId });
  async function llamar(c: Client, fn: string, args: Record<string, unknown>): Promise<Resp> {
    const r = await rpcEn<Resp>(c, "servidor", fn, args);
    if (r.error) throw new Error(r.error);
    return r.data!;
  }
  const autorizar = (c: Client) =>
    llamar(c, "autorizar_foto_clienta", { ...deAna(), p_mime: "image/jpeg", p_tamano: 1000 });
  /** Lo que suman hoy (día del Centro) las fotos de las clientas, visto desde `c`. */
  async function sumaDeHoy(c: Client): Promise<number> {
    const {
      rows: [s],
    } = await c.query<{ s: string }>(
      `select coalesce(sum(tamano_bytes), 0)::text as s from public.mensajes_fotos
        where subida_por = 'clienta'
          and subida_en >= (date_trunc('day', now() at time zone 'America/Mexico_City') at time zone 'America/Mexico_City')`,
    );
    return Number(s.s);
  }
  /** `n` fotos autorizadas de 5 MB en `conv`, de `subidaPor`, con la hora de la transacción. */
  async function rellenar(c: Client, conv: string, n: number, subidaPor: "clienta" | "tienda"): Promise<void> {
    await c.query(
      `insert into public.mensajes_fotos (conversacion_id, ruta, mime, tamano_bytes, subida_por)
       select cv.id, cv.id::text || '/' || gen_random_uuid() || '.jpg', 'image/jpeg', ${MB5}, $3
         from public.conversaciones cv, generate_series(1, $2::int)
        where cv.id = $1::uuid`,
      [conv, n, subidaPor],
    );
  }

  it("el mensaje 21 de la clienta en 10 minutos da CHAT_ESPERA y no se guarda; el contador sí", async () => {
    await enTransaccion(async (c) => {
      await encenderEn(c);
      const enviar = (i: number) =>
        llamar(c, "enviar_mensaje_clienta", {
          ...deAna(),
          p_pedido_numero: null,
          p_texto: `Mensaje ${i}`,
          p_fotos: [],
          p_visto_hasta: 0,
        });
      for (let i = 1; i <= 20; i++) expect((await enviar(i)).ok, `mensaje ${i}`).toBe(true);
      expect(await enviar(21)).toEqual({ ok: false, error: "CHAT_ESPERA" });
      const {
        rows: [r],
      } = await c.query(
        `select (select count(*)::int from public.mensajes m
                   join public.conversaciones cv on cv.id = m.conversacion_id where cv.cliente_id = $1) as mensajes,
                (select rl.conteo from public.rate_limits rl
                   join public.conversaciones cv on rl.clave = 'chat:' || cv.id where cv.cliente_id = $1) as conteo`,
        [ana.clienteId],
      );
      expect(r).toEqual({ mensajes: 20, conteo: 21 });
    });
  }, 60_000);

  it("3 fotos por mensaje: con 4 confirmadas da CHAT_FOTOS_MAXIMO y no pega ninguna; con 3 pasa", async () => {
    await enTransaccion(async (c) => {
      await encenderEn(c);
      const conv = await sembrarConversacion({ clienteId: ana.clienteId! }, c);
      const fotos: string[] = [];
      for (let i = 0; i < 4; i++) fotos.push((await sembrarFoto({ conversacionId: conv, confirmada: true }, c)).id);
      const enviar = (f: string[]) =>
        llamar(c, "enviar_mensaje_clienta", {
          ...deAna(),
          p_pedido_numero: null,
          p_texto: "",
          p_fotos: f,
          p_visto_hasta: 0,
        });
      const pegadas = async () =>
        (
          await c.query<{ n: number }>(
            "select count(*)::int as n from public.mensajes_fotos where conversacion_id = $1 and mensaje_id is not null",
            [conv],
          )
        ).rows[0].n;
      expect(await enviar(fotos)).toEqual({ ok: false, error: "CHAT_FOTOS_MAXIMO" });
      expect(await pegadas()).toBe(0);
      expect((await enviar(fotos.slice(0, 3))).ok).toBe(true);
      expect(await pegadas()).toBe(3);
    });
  }, 120_000);

  it("50 fotos vivas, contando las de la tienda y las mandadas viejas, dan CHAT_FOTOS_TOPE; las pendientes de más de 24 h no cuentan", async () => {
    await enTransaccion(async (c) => {
      await encenderEn(c);
      await c.query("delete from public.rate_limits where clave = 'chat_fotos:global'");
      expect(await sumaDeHoy(c), "lo de hoy ya pasa de 145 MB").toBeLessThanOrEqual(CUOTA_MB - MB5);
      const conv = await sembrarConversacion({ clienteId: ana.clienteId! }, c);
      const m = await sembrarMensaje({ conversacionId: conv, autor: "clienta" }, c);
      await sembrarFoto({ conversacionId: conv, mensajeId: m, subidaEn: new Date(Date.now() - 40 * 86_400_000) }, c);
      await rellenar(c, conv, 48, "tienda");
      for (let i = 0; i < 3; i++) {
        await sembrarFoto(
          { conversacionId: conv, confirmada: true, subidaEn: new Date(Date.now() - 25 * 3_600_000) },
          c,
        );
      }
      expect(await autorizar(c)).toEqual({
        ok: true,
        ruta: expect.stringMatching(new RegExp(`^${conv}/[0-9a-f-]{36}\\.jpg$`)),
      });
      expect(await autorizar(c)).toEqual({ ok: false, error: "CHAT_FOTOS_TOPE" });
      const {
        rows: [n],
      } = await c.query<{ n: number }>("select public._chat_fotos_vivas($1) as n", [conv]);
      expect(n.n).toBe(50);
    });
  }, 60_000);

  it("cuota en MB: con lo de hoy a menos de 5 MB de 150 MB, la siguiente da CHAT_CUOTA_DIARIA; las de la tienda y las de ayer no cuentan; una confirmada cuenta su tamaño real", async () => {
    await enTransaccion(async (c) => {
      await encenderEn(c);
      await c.query("delete from public.rate_limits where clave = 'chat_fotos:global'");
      const conv = await sembrarConversacion({ clienteId: ana.clienteId! }, c);
      const n = Math.floor((CUOTA_MB - MB5 - (await sumaDeHoy(c))) / MB5);
      expect(n, "lo de hoy ya pasa de 140 MB").toBeGreaterThanOrEqual(1);
      await rellenar(c, conv, n, "clienta");
      await rellenar(c, conv, 10, "tienda");
      expect((await autorizar(c)).ok).toBe(true);
      expect(await autorizar(c)).toEqual({ ok: false, error: "CHAT_CUOTA_DIARIA" });
      // Una de las de hoy pasa a ayer (un segundo antes de las 00:00 del Centro): deja lugar para una más.
      await c.query(
        `update public.mensajes_fotos
            set subida_en = (date_trunc('day', now() at time zone 'America/Mexico_City') at time zone 'America/Mexico_City')
                            - interval '1 second'
          where id = (select f.id from public.mensajes_fotos f
                       where f.conversacion_id = $1 and f.subida_por = 'clienta' limit 1)`,
        [conv],
      );
      expect((await autorizar(c)).ok).toBe(true);
      // Lleno otra vez. Una foto confirmada cuenta su tamaño real (aquí 1,000 bytes), no 5 MB:
      // con dos de las de hoy confirmadas, cabe otra.
      expect(await autorizar(c)).toEqual({ ok: false, error: "CHAT_CUOTA_DIARIA" });
      await c.query(
        `update public.mensajes_fotos set sha256 = repeat('a', 64), tamano_bytes = 1000
          where id in (select f.id from public.mensajes_fotos f
                        where f.conversacion_id = $1 and f.subida_por = 'clienta' and f.sha256 is null
                          and f.subida_en >= (date_trunc('day', now() at time zone 'America/Mexico_City')
                                              at time zone 'America/Mexico_City')
                        limit 2)`,
        [conv],
      );
      expect((await autorizar(c)).ok).toBe(true);
    });
  }, 60_000);

  it("cuota en fotos: la autorización 201 del día en toda la tienda web da CHAT_CUOTA_DIARIA y no inserta", async () => {
    await enTransaccion(async (c) => {
      await encenderEn(c);
      // Que la cuota en MB (paso 5) no responda antes que la de fotos (paso 6) en la autorización 201.
      expect(await sumaDeHoy(c), "lo de hoy ya pasa de 140 MB").toBeLessThanOrEqual(CUOTA_MB - 2 * MB5);
      await c.query(
        `insert into public.rate_limits (clave, ventana_inicio, conteo)
         values ('chat_fotos:global', to_timestamp(floor(extract(epoch from now()) / 86400) * 86400), 199)
         on conflict (clave, ventana_inicio) do update set conteo = 199`,
      );
      expect((await autorizar(c)).ok).toBe(true);
      expect(await autorizar(c)).toEqual({ ok: false, error: "CHAT_CUOTA_DIARIA" });
      const {
        rows: [r],
      } = await c.query(
        `select (select count(*)::int from public.mensajes_fotos f
                   join public.conversaciones cv on cv.id = f.conversacion_id where cv.cliente_id = $1) as fotos,
                (select rl.conteo from public.rate_limits rl
                  where rl.clave = 'chat_fotos:global'
                    and rl.ventana_inicio = to_timestamp(floor(extract(epoch from now()) / 86400) * 86400)) as conteo`,
        [ana.clienteId],
      );
      expect(r).toEqual({ fotos: 1, conteo: 201 });
    });
  }, 60_000);
});
