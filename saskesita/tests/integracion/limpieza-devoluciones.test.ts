/**
 * B4 T5 · La limpieza por MARCA también borra las fotos del daño (bucket
 * `devoluciones`, carpeta = la devolución), como las pruebas borran los
 * comprobantes: el SQL directo sobre `storage.objects` está bloqueado, así que
 * va por la API de Storage. Lo de otras carpetas no se toca.
 *
 * Se SALTA si no hay credenciales (CI sin Docker).
 */
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { admin, crearAdmin } from "../helpers/clientes";
import { codigoCancelacion, datos, entregar, enviar, pagar, pedir, sql } from "../helpers/compensaciones";
import { credencialesPresentes } from "../helpers/entorno";
import { limpiarPorMarca } from "../helpers/limpieza";

const HAY_DB = credencialesPresentes();
const DB = admin();
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9]);

const existe = async (ruta: string) =>
  (
    await sql<{ n: number }>(
      "select count(*)::int as n from storage.objects where bucket_id = 'devoluciones' and name = $1",
      [ruta],
    )
  )[0].n === 1;

describe.skipIf(!HAY_DB)("Integración · la limpieza borra las fotos del daño (B4 T5)", () => {
  it("borra las fotos de las devoluciones de prueba y deja las de otras carpetas", async () => {
    const jefa = await crearAdmin();
    const p = await pedir([{ precio: 250 }]);
    await pagar(jefa, p.pagoId);
    await enviar(p.id);
    await entregar(p.id);
    const { codigo } = await codigoCancelacion(p);
    const dev = datos<{ devolucion_id: string }>(
      await DB.rpc("solicitar_devolucion", {
        p_numero: p.numero,
        p_token: p.token,
        p_auth_uid: null,
        p_codigo: codigo,
        p_item_ids: null,
      }),
    ).devolucion_id;

    const nuestra = `${dev}/${randomUUID()}.jpg`;
    const ajena = `${randomUUID()}/${randomUUID()}.jpg`;
    for (const ruta of [nuestra, ajena]) {
      const { error } = await DB.storage.from("devoluciones").upload(ruta, JPG, { contentType: "image/jpeg" });
      expect(error, error?.message).toBeNull();
    }
    try {
      await limpiarPorMarca();
      expect(await existe(nuestra)).toBe(false);
      expect(await existe(ajena)).toBe(true);
    } finally {
      await DB.storage.from("devoluciones").remove([nuestra, ajena]);
    }
  }, 120_000);
});
