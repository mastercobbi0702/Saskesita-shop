/**
 * B1 T9 (F3/2) · Caracterización: la ficha de clienta de quien entra con
 * Google nace con su nombre y con `proveedor_login = 'google'`.
 *
 * Lo hace el trigger `trg_crear_cliente` → `crear_cliente_para_usuario()`
 * (0005), que toma el nombre de `raw_user_meta_data` (`full_name` es el que
 * manda Google) y el proveedor de `raw_app_meta_data.provider`.
 * Corre en una transacción que se deshace. Se SALTA sin Supabase local.
 */
import { describe, expect, it } from "vitest";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { enTransaccion } from "../helpers/pedido-confiable";

describe.skipIf(!credencialesPresentes())("ficha de clienta al entrar con Google (F3/2)", () => {
  it("nace con el nombre de Google y proveedor_login = 'google'", async () => {
    await enTransaccion(async (c) => {
      const { rows: usuarios } = await c.query<{ id: string }>(
        `insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data, aud, role)
         values (gen_random_uuid(), $1, '{"full_name":"Gaby Google"}',
                 '{"provider":"google","providers":["google"]}', 'authenticated', 'authenticated')
         returning id`,
        [`${MARCA}-g@saskesita.test`],
      );
      const { rows } = await c.query<{ nombre: string | null; proveedor_login: string | null }>(
        "select nombre, proveedor_login from public.clientes where auth_user_id = $1",
        [usuarios[0].id],
      );
      expect(rows).toEqual([{ nombre: "Gaby Google", proveedor_login: "google" }]);
    });
  });
});
