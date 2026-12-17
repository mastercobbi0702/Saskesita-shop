/**
 * B1 T12 · «Mis direcciones» de verdad (0045 §3; FX-12/1-2, F8/5, PANT-CUENTA/5).
 *
 * «Mis datos» prometía «Se guardarán al usarlas en tu próxima compra», pero
 * nada escribía en `direcciones` (solo el seed de la 0003). El trigger
 * `trg_pedidos_guardar_direccion` (AFTER INSERT en pedidos) guarda el domicilio
 * de cada compra con cuenta: sin duplicados (calle sin mayúsculas ni espacios
 * de sobra, y cp), hasta 10, la primera como principal; nunca los puntos de
 * entrega, nunca de invitada, y nunca tumba la compra si faltan datos.
 *
 * Las primeras pruebas compran de verdad con `crear_pedido`; las demás clonan
 * el pedido base con otra dirección dentro de una transacción que se deshace.
 * Se SALTA sin Supabase local.
 */
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { anonimo, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import {
  consultaPg,
  crearPedidoPrueba,
  enTransaccion,
  errorSql,
  type PedidoPrueba,
} from "../helpers/pedido-confiable";
import { asegurarConfig, crearVariante, limpiarTodo, payloadPedido } from "../helpers/siembra";

interface Direccion {
  nombre_destinatario: string;
  calle: string;
  ciudad: string;
  estado: string;
  cp: string;
  telefono: string | null;
  es_principal: boolean;
}

const SELECT_DIRECCIONES = `select nombre_destinatario, calle, ciudad, estado, cp, telefono, es_principal
  from public.direcciones where cliente_id = $1 order by creado_en, id`;

/** El domicilio que manda `payloadPedido` (tests/helpers/siembra.ts). */
const DOMICILIO = {
  nombre_destinatario: "QA Comprador",
  calle: "Calle de Prueba 1",
  ciudad: "Acapulco",
  estado: "Guerrero",
  cp: "39300",
};

/** Clona el pedido `base` con otra `direccion_envio` (como postgres, en la transacción). */
const CLONAR = `insert into public.pedidos
  select (jsonb_populate_record(null::public.pedidos,
          to_jsonb(p) || jsonb_build_object('id', gen_random_uuid(), 'numero', $3::text, 'direccion_envio', $2::jsonb))).*
  from public.pedidos p where p.id = $1`;

let nClon = 0;

describe.skipIf(!credencialesPresentes())("0045 §3 · las compras con cuenta guardan su domicilio", () => {
  let clienta: UsuarioPrueba;
  let base: PedidoPrueba;

  async function direcciones(c?: Client): Promise<Direccion[]> {
    if (c) return (await c.query<Direccion>(SELECT_DIRECCIONES, [clienta.clienteId])).rows;
    return consultaPg<Direccion>(SELECT_DIRECCIONES, [clienta.clienteId]);
  }

  /** Inserta un clon del pedido base con `dir`; devuelve el error o null. */
  function clonar(c: Client, dir: Record<string, unknown>): Promise<string | null> {
    return errorSql(c, CLONAR, [base.id, JSON.stringify(dir), `${MARCA}-dir-${nClon++}`]);
  }

  beforeAll(async () => {
    await asegurarConfig();
    clienta = await crearUsuario();
  }, 120_000);

  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  it("la primera compra con cuenta guarda su domicilio como principal", async () => {
    base = await crearPedidoPrueba({ cliente: clienta });
    expect(await direcciones()).toEqual([{ ...DOMICILIO, telefono: null, es_principal: true }]);
  });

  it("una segunda compra con el mismo domicilio no lo duplica", async () => {
    await crearPedidoPrueba({ cliente: clienta });
    expect(await direcciones()).toHaveLength(1);
  });

  it("una compra de invitada no guarda nada, aunque use el correo de una cuenta", async () => {
    const otra = await crearUsuario();
    const v = await crearVariante({ precio: 250, stock: 3 });
    const r = await anonimo().rpc("crear_pedido", {
      payload: payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }], { email: otra.email }),
    });
    expect(r.error).toBeNull();
    const [pedido] = await consultaPg<{ cliente_id: string | null }>(
      "select cliente_id from public.pedidos where numero = $1",
      [(r.data as { numero: string }).numero],
    );
    expect(pedido.cliente_id).toBeNull();
    expect(await consultaPg(SELECT_DIRECCIONES, [otra.clienteId])).toEqual([]);
  });

  it("la misma calle con otras mayúsculas o espacios y el mismo cp no se duplica", async () => {
    await enTransaccion(async (c) => {
      expect(await clonar(c, { ...DOMICILIO, calle: "  calle de prueba 1 ", cp: " 39300 " })).toBeNull();
      expect(await direcciones(c)).toHaveLength(1);
    });
  });

  it("con punto de entrega (contra entrega) no se guarda", async () => {
    await enTransaccion(async (c) => {
      const dir = { ...DOMICILIO, calle: "Otra Calle 9", punto_entrega: "Plaza Bahía" };
      expect(await clonar(c, dir)).toBeNull();
      expect(await direcciones(c)).toHaveLength(1);
    });
  });

  it("sin estado, sin cp o sin destinatario no se guarda y el pedido sí entra", async () => {
    await enTransaccion(async (c) => {
      const otra = { ...DOMICILIO, calle: "Otra Calle 9" };
      const { estado: _e, ...sinEstado } = otra;
      const { cp: _c, ...sinCp } = otra;
      expect(await clonar(c, sinEstado)).toBeNull();
      expect(await clonar(c, sinCp)).toBeNull();
      expect(await clonar(c, { ...otra, nombre_destinatario: "  " })).toBeNull();
      expect(await direcciones(c)).toHaveLength(1);
    });
  });

  it("un domicilio distinto se guarda, sin ser principal y con su teléfono", async () => {
    await enTransaccion(async (c) => {
      const dir = { ...DOMICILIO, calle: " Av. Costera 500 ", cp: "39390", telefono: " 7441234567 " };
      expect(await clonar(c, dir)).toBeNull();
      expect(await direcciones(c)).toEqual([
        { ...DOMICILIO, telefono: null, es_principal: true },
        { ...DOMICILIO, calle: "Av. Costera 500", cp: "39390", telefono: "7441234567", es_principal: false },
      ]);
    });
  });

  it("con 10 guardadas, la 11.ª no se guarda", async () => {
    await enTransaccion(async (c) => {
      for (let i = 2; i <= 10; i++) {
        expect(await clonar(c, { ...DOMICILIO, calle: `Calle Diez ${i}` })).toBeNull();
      }
      expect(await direcciones(c)).toHaveLength(10);
      expect(await clonar(c, { ...DOMICILIO, calle: "Calle Once 11" })).toBeNull();
      const guardadas = await direcciones(c);
      expect(guardadas).toHaveLength(10);
      expect(guardadas.map((d) => d.calle)).not.toContain("Calle Once 11");
    });
  });

  it("la función del trigger no se puede llamar desde fuera", async () => {
    const [r] = await consultaPg<{ anon: boolean; auth: boolean; servicio: boolean }>(
      `select has_function_privilege('anon', 'public._pedidos_guardar_direccion()', 'execute') as anon,
              has_function_privilege('authenticated', 'public._pedidos_guardar_direccion()', 'execute') as auth,
              has_function_privilege('service_role', 'public._pedidos_guardar_direccion()', 'execute') as servicio`,
    );
    expect(r).toEqual({ anon: false, auth: false, servicio: false });
  });
});
