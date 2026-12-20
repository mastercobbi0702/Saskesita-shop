/**
 * B5 T13 (5) · La limpieza por MARCA también borra los cupones de prueba (código `MARCA-…`), también
 * el que ya usó un pedido de prueba. Antes `bonificacion-aparte.test.ts` dejaba un `MARCA-b18b` por
 * corrida en la base local. Los cupones de otra marca no se tocan. B7 T5: el panel guarda el código
 * en mayúsculas (`QA0…-CRUD` de admin-cupones.admin.spec.ts) y también se borra.
 *
 * Se SALTA si no hay credenciales (CI sin Docker).
 */
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { admin } from "../helpers/clientes";
import { pedir, sql } from "../helpers/compensaciones";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { limpiarPorMarca } from "../helpers/limpieza";

const HAY_DB = credencialesPresentes();
const DB = admin();

const cupones = async (codigos: string[]) =>
  (
    await sql<{ codigo: string }>(
      "select codigo from public.cupones where codigo = any($1) order by codigo",
      [codigos],
    )
  ).map((c) => c.codigo);

describe.skipIf(!HAY_DB)(
  "Integración · la limpieza borra los cupones de la MARCA (B5 T13)",
  () => {
    it("borra los cupones de prueba (también el que usó un pedido) y deja los de otra marca", async () => {
      const usado = `${MARCA}-usado`;
      const suelto = `${MARCA}-suelto`;
      const ajeno = `otra${randomUUID().slice(0, 8)}-cupon`;
      const { error } = await DB.from("cupones").insert(
        [usado, suelto, ajeno].map((codigo) => ({
          codigo,
          tipo: "porcentaje",
          valor: 10,
          activo: true,
          minimo_compra: 0,
          usos_maximos: null,
          usos_actuales: 0,
          expira_en: null,
        })),
      );
      expect(error, error?.message).toBeNull();
      try {
        await pedir([{ precio: 200 }], { cupon: usado });
        await limpiarPorMarca();
        expect(await cupones([usado, suelto, ajeno])).toEqual([ajeno]);
      } finally {
        await DB.from("cupones").delete().eq("codigo", ajeno);
      }
    }, 120_000);

    it("B7 T5: también el que el panel guardó en MAYÚSCULAS (el código de la MARCA es minúsculas)", async () => {
      const delPanel = `${MARCA}-panel`.toUpperCase();
      const { error } = await DB.from("cupones").insert({
        codigo: delPanel,
        tipo: "monto",
        valor: 50,
        activo: true,
        minimo_compra: 0,
        usos_maximos: null,
        usos_actuales: 0,
        expira_en: null,
      });
      expect(error, error?.message).toBeNull();
      await limpiarPorMarca();
      expect(await cupones([delPanel])).toEqual([]);
    }, 60_000);
  },
);
