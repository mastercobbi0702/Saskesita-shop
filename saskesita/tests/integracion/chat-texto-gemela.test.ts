/**
 * Chat (0053) · gemelas: `normalizarTextoChat` y `largoChat` (navegador y acciones) dan lo
 * mismo que `public._chat_texto` y `char_length` (base) en la misma tabla de casos (diseño 6.1,
 * 7.1 y 7.4). `\u0000` no va en la tabla: Postgres no guarda ese carácter (lo cubre
 * chat-reglas.test.ts). Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { largoChat, MAX_TEXTO, normalizarTextoChat } from "@/lib/chat/reglas";
import { sembrarConversacion } from "../helpers/chat";
import { crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { consultaPg, enTransaccion, errorSql } from "../helpers/pedido-confiable";
import { limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();

const CASOS = [
  "",
  "hola",
  " hola ",
  "\r\nhola\r\n",
  "a\rb",
  "a\r\nb",
  "línea 1\r\n\r\nlínea 2",
  "\u0001a\u0008b\u000bc\u001fd",
  "a\u007fb\u0085c\u009fd",
  "\u00A0hola\u00A0",
  "\u3000hola\u3000",
  "\u200Bhola\u200B",
  "\uFEFFhola\uFEFF",
  "\u2028hola\u2029",
  "\u202Fhola\u205F",
  "\u2000\u2001\u200Ahola",
  "hola\u00A0\u3000mundo",
  "👩‍👩‍👧‍👦",
  "‍hola‍",
  "a\tb\nc",
  "\t\n  \n\t",
  "\u0085\u00A0hola\u0085",
  "¿Tienen la figura de Kuromi? 🐰",
  "😀".repeat(2000),
  ` ${"x".repeat(2000)} `,
  "x".repeat(2001),
];

describe.skipIf(!HAY_DB)("0053 · _chat_texto y normalizarTextoChat son gemelas (P1·T2)", () => {
  let ana: UsuarioPrueba;

  beforeAll(async () => {
    ana = await crearUsuario();
  }, 60_000);

  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  it("la misma tabla da el mismo texto y el mismo largo en TS y en la base", async () => {
    const filas = await consultaPg<{ i: number; t: string; n: number }>(
      `select c.i::int as i, public._chat_texto(c.t) as t, char_length(public._chat_texto(c.t))::int as n
         from unnest($1::text[]) with ordinality as c(t, i)
        order by c.i`,
      [CASOS],
    );
    expect(filas).toHaveLength(CASOS.length);
    for (const f of filas) {
      const caso = CASOS[f.i - 1];
      const ts = normalizarTextoChat(caso);
      expect(f.t, JSON.stringify(caso.slice(0, 20))).toBe(ts);
      expect(f.n, JSON.stringify(caso.slice(0, 20))).toBe(largoChat(ts));
    }
  });

  it("_chat_texto es idempotente", async () => {
    const [f] = await consultaPg<{ iguales: boolean }>(
      `select bool_and(public._chat_texto(public._chat_texto(t)) = public._chat_texto(t)) as iguales
         from unnest($1::text[]) t`,
      [CASOS],
    );
    expect(f.iguales).toBe(true);
  });

  it("lo normalizado de hasta 2,000 entra en el CHECK de texto", async () => {
    await enTransaccion(async (c) => {
      const conv = await sembrarConversacion({ clienteId: ana.clienteId! }, c);
      for (const caso of CASOS) {
        const t = normalizarTextoChat(caso);
        if (largoChat(t) > MAX_TEXTO) continue;
        const error = await errorSql(
          c,
          "insert into public.mensajes (conversacion_id, autor, texto) values ($1, 'clienta', $2)",
          [conv, t],
        );
        expect(error, JSON.stringify(caso.slice(0, 20))).toBeNull();
      }
    });
  });
});
