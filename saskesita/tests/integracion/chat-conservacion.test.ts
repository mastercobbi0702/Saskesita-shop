/**
 * 0053 · Conservación del chat (diseño 12 y 15.1).
 * - P2·T1: `fotos_mensajes_por_borrar` (§6) respeta las 24 h, las filas de `mensajes_fotos` y el tope.
 * - P2·T3: `mantenimiento_diario` (§8), casos 1 a 11 del diseño 15.1, y las invariantes C1 a C6 (15.3).
 * Todo vive en transacciones que se deshacen (`enTransaccion`), en lectura repetible: la base compartida
 * no cambia y las suites en paralelo no se cuelan en las cuentas. Se siembra como postgres, con las fechas
 * calculadas en la base (P2-5). Se SALTA sin Supabase local.
 */
import { randomUUID } from "node:crypto";
import type { Client } from "pg";
import { describe, expect, it } from "vitest";
import { sembrarConversacion, sembrarFoto } from "../helpers/chat";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { enTransaccion } from "../helpers/pedido-confiable";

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
