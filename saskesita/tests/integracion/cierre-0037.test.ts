/**
 * 3k · 0037: la aserción de I1 y la reversa exacta. Corre la migración y su reversa
 * DENTRO de una transacción que se deshace. Toma candados fuertes (política de
 * storage.objects y la función del trigger de pedidos), así que corre SOLA:
 *   PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism tests/integracion/cierre-0037.test.ts
 */
import { describe, expect, it } from "vitest";
import { credencialesPresentes } from "../helpers/entorno";
import { crearPedidoPrueba, enTransaccion, errorSql } from "../helpers/pedido-confiable";
import { huella0037, leerSql, sinTransaccion } from "../helpers/encendido-bd";

const ACTIVA = credencialesPresentes() && process.env.PRUEBA_ENCENDIDO === "1";

describe.skipIf(!ACTIVA)("0037_pedido_confiable_cierre.sql y reversa-0037.sql", () => {
  const CIERRE = sinTransaccion(leerSql("supabase/migrations/0037_pedido_confiable_cierre.sql"));
  const REVERSA = sinTransaccion(leerSql("supabase/reversa/reversa-0037.sql"));

  it("con I1 rota aborta, nombra el pedido y no cambia nada", async () => {
    const p = await crearPedidoPrueba();
    await enTransaccion(async (c) => {
      await c.query("set local session_replication_role = replica");
      await c.query("update public.pedidos set estado = 'por_validar' where id = $1", [p.id]);
      await c.query("set local session_replication_role = origin");
      const antes = await huella0037(c);
      const error = await errorSql(c, CIERRE);
      expect(error ?? "").toMatch(/^I1_ROTA: /);
      expect(error).toContain(p.numero);
      expect(await huella0037(c)).toEqual(antes);
    });
  });

  it("un comprobante en revisión sobre un cargo envio_extra no es una I1 rota", async () => {
    const p = await crearPedidoPrueba({ preventa: true, precio: 900 });
    await enTransaccion(async (c) => {
      await c.query("set local session_replication_role = replica");
      await c.query("update public.pedidos set estado = 'preventa_anticipo' where id = $1", [p.id]);
      await c.query("set local session_replication_role = origin");
      const pago = (
        await c.query(
          `insert into public.pagos (pedido_id, tipo, monto, estado, concepto)
           values ($1, 'transferencia_manual', 150, 'pendiente', 'envio_extra') returning id`,
          [p.id],
        )
      ).rows[0].id;
      await c.query("insert into public.comprobantes (pago_id, archivo_url) values ($1, $2)", [
        pago,
        `envio_extra/${pago}.png`,
      ]);
      expect((await errorSql(c, CIERRE)) ?? "").not.toContain(p.numero);
    });
  });

  it("la reversa deja exactamente el estado de la 0036, y la 0037 se puede volver a aplicar", async () => {
    await enTransaccion(async (c) => {
      expect(await errorSql(c, REVERSA)).toBeNull();
      const de0036 = await huella0037(c);
      expect(de0036.compatibilidad).toBe(true);
      expect(Object.values(de0036.permisos as Record<string, boolean>)).toEqual([true, true, true, true]);
      expect(String(de0036.politica)).toContain("es_admin()");

      expect(await errorSql(c, CIERRE)).toBeNull();
      expect(await errorSql(c, CIERRE)).toBeNull();
      const de0037 = await huella0037(c);
      expect(de0037.compatibilidad).toBe(false);
      expect(Object.values(de0037.permisos as Record<string, boolean>)).toEqual([false, false, false, false]);
      expect(String(de0037.politica)).toContain("es_personal");

      expect(await errorSql(c, REVERSA)).toBeNull();
      expect(await huella0037(c)).toEqual(de0036);
    });
  });
});
