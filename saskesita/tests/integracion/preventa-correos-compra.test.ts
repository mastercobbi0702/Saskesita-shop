/**
 * B7-bis T5 · inv:preventas/PV-03/8: los correos de la compra de una preventa, desde crear_pedido.
 * Hasta ahora solo se armaba la plantilla con datos de mano (tests/unit/plantillas-avisos.test.ts).
 * Aquí la tienda se enciende dentro de una transacción que se deshace, crear_pedido se llama como la
 * acción del checkout (service role) y se revisa que nacen vivos:
 *  - «Recibimos tu pedido» (pedido_recibido) a la clienta, con el anticipo de hoy, el saldo que
 *    pagará cuando llegue y la fecha estimada que se le prometió;
 *  - «Pedido nuevo» (tienda_pedido_nuevo) a la tienda, con el total del pedido.
 * Cada render pasa por su plantilla, para ver el texto que de verdad saldría. El producto se siembra
 * antes (con la MARCA) y lo borra `limpiarTodo()`. Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PLANTILLAS } from "@/lib/avisos/plantillas";
import { dia, mesAnio, pesos, type Render } from "@/lib/avisos/plantillas/componer";
import { fijarActivo, fijarConfig } from "../helpers/avisos-sql";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { crearPreventaProducto } from "../helpers/fila";
import { consultaPg, enTransaccion } from "../helpers/pedido-confiable";
import { asegurarConfig, limpiarTodo, payloadPedido } from "../helpers/siembra";

const SITIO = "https://saskesitashop.com.mx";
/** Datos de proveedor de prueba: sin ellos «Recibimos tu pedido» no se arma (T&C 2). */
const PROVEEDOR = {
  nombre_comercial: "Saskesita QA",
  tipo_persona: "fisica",
  titular_o_razon_social: "Persona de Prueba QA",
  rfc: "XAXX010101000",
  domicilio: { calle: "Av. Prueba", numero: "1", colonia: "Centro", cp: "39300", municipio: "Acapulco de Juárez", estado: "Guerrero" },
  telefono: "7440000000",
  correo: "qa-tienda@saskesita.test",
};

interface AvisoVivo {
  tipo: string;
  para: string;
  descartado_en: Date | null;
  ultimo_error: string | null;
  premisa: boolean;
  render: Render;
}

describe.skipIf(!credencialesPresentes())("B7-bis T5 · PV-03/8: los correos de la compra de una preventa", () => {
  beforeAll(async () => {
    await asegurarConfig();
  }, 60_000);
  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  it("«Recibimos tu pedido» con anticipo, saldo y fecha estimada, y «Pedido nuevo» a la tienda, nacen vivos", async () => {
    const pv = await crearPreventaProducto({ precio: 1000 }); // anticipo del 50 %
    // Se le promete el mes de la fecha estimada: hasta su último día (desde ahí cuentan los 90 días).
    const [{ fecha, finDeMes }] = await consultaPg<{ fecha: string; finDeMes: string }>(
      `select fecha_estimada_llegada::text as fecha,
              (date_trunc('month', fecha_estimada_llegada) + interval '1 month - 1 day')::date::text as "finDeMes"
         from public.productos where id = $1`,
      [pv.productoId],
    );

    const { pedido, avisos } = await enTransaccion(async (c) => {
      await fijarActivo(c, true);
      await c.query("update public.configuracion set valor = $1::jsonb where clave = 'proveedor'", [
        JSON.stringify(PROVEEDOR),
      ]);
      await fijarConfig(c, "avisos", "correos_tienda", [`${MARCA}-tienda@saskesita.test`]);
      // Como la acción del checkout: service role, con las casillas que pide la tienda encendida.
      await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ role: "service_role" })]);
      const payload = payloadPedido([{ variante_id: pv.varianteId, cantidad: 1 }], {
        email: `${MARCA}-correos-compra@saskesita.test`,
      });
      const { rows } = await c.query<{ r: { numero: string } }>("select public.crear_pedido($1::jsonb) as r", [
        JSON.stringify({ ...payload, auth_uid: null }),
      ]);
      const { rows: p } = await c.query<{
        id: string;
        numero: string;
        total: number;
        envio: number;
        anticipo: number;
        saldo: number;
        prometida: string;
      }>(
        `select pe.id, pe.numero, pe.total::float8 as total, pe.envio_costo::float8 as envio,
                i.anticipo_monto::float8 as anticipo, i.saldo_monto::float8 as saldo, i.llegada_prometida::text as prometida
           from public.pedidos pe join public.pedido_items i on i.pedido_id = pe.id where pe.numero = $1`,
        [rows[0].r.numero],
      );
      const id = p[0].id;
      const { rows: a } = await c.query<AvisoVivo>(
        `select a.tipo, a.para, a.descartado_en, a.ultimo_error,
                public._premisa_aviso(a) as premisa, public._render_aviso(a) as render
           from public.avisos a where a.pedido_id = $1 order by a.tipo`,
        [id],
      );
      return { pedido: p[0], avisos: a };
    });

    expect(pedido).toMatchObject({ anticipo: 500, saldo: 500, prometida: finDeMes });
    expect(avisos.map((a) => [a.tipo, a.para])).toEqual([
      ["pedido_recibido", "clienta"],
      ["tienda_pedido_nuevo", "tienda"],
    ]);
    for (const a of avisos) {
      expect(a.descartado_en, `${a.tipo} nace vivo`).toBeNull();
      expect(a.ultimo_error, `${a.tipo} sin error`).toBeNull();
      expect(a.premisa, `${a.tipo} con la premisa en verdadero`).toBe(true);
    }

    const [recibido, nuevo] = avisos.map((a) => PLANTILLAS[a.tipo as keyof typeof PLANTILLAS](a.render, SITIO));
    expect(recibido.asunto).toBe(`Recibimos tu pedido ${pedido.numero}`);
    const texto = recibido.parrafos.join("\n");
    expect(texto).toContain(
      `Tu preventa: hoy pagas el anticipo de ${pesos(500)} y, cuando llegue, pagarás tu saldo de ${pesos(500)}. Apartamos tu pieza al verificar tu anticipo.`,
    );
    expect(texto).toContain(`Fecha estimada: ${mesAnio(fecha)} (contamos los 90 días desde el ${dia(finDeMes)}).`);
    // Hoy transfiere el anticipo y el envío.
    expect(Number(avisos[0].render.pago?.monto)).toBe(500 + pedido.envio);

    expect(nuevo.asunto).toBe(`Pedido nuevo ${pedido.numero} · ${pesos(pedido.total)}`);
    expect(nuevo.parrafos).toEqual([
      `Pedido ${pedido.numero} por ${pesos(pedido.total)}.`,
      "Forma de pago: Transferencia manual.",
    ]);
    expect(pedido.total).toBe(1000 + pedido.envio);
  });
});
