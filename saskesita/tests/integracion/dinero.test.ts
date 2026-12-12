/**
 * Pruebas de INTEGRACIÓN del flujo de dinero (QA-01, QA-02) contra la Supabase
 * LOCAL (Docker). Ejercitan las RPCs SECURITY DEFINER reales:
 *   crear_pedido · validar_pago · confirmar_pago_externo · cancelar_pedido ·
 *   canjear_puntos.
 *
 * Se SALTAN si no hay credenciales (CI sin Docker). Cada caso siembra sus datos
 * con la MARCA de la corrida; `limpiarTodo` borra todo al final.
 *
 * Requisito: `supabase start` y `.env.local` con las claves locales.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  admin,
  anonimo,
  crearAdmin,
  crearUsuario,
  type UsuarioPrueba,
} from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import {
  asegurarConfig,
  crearVariante,
  inventarioDe,
  limpiarTodo,
  pagoDePedido,
  payloadPedido,
} from "../helpers/siembra";
import { conComprobante, rpcComoPersonal } from "../helpers/pedido-confiable";
import { crearPedidoMercadoPago } from "../helpers/pedido-y-pago";

const HAY_DB = credencialesPresentes();
const usuarios: string[] = [];

describe.skipIf(!HAY_DB)("Integración · flujo de dinero", () => {
  let adminUser: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    adminUser = await crearAdmin();
    usuarios.push(adminUser.userId);
  });

  afterAll(async () => {
    await limpiarTodo(usuarios);
  });

  // ───────────────────────── crear_pedido ─────────────────────────
  describe("crear_pedido", () => {
    it("calcula subtotal, envío y total (estafeta, sin envío gratis)", async () => {
      const v = await crearVariante({ precio: 850, stock: 10 });
      const { data, error } = await anonimo().rpc("crear_pedido", {
        payload: payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }]),
      });
      expect(error).toBeNull();
      expect(Number(data.subtotal)).toBe(850);
      expect(Number(data.envio)).toBe(200);
      expect(Number(data.total)).toBe(1050);
      expect(Number(data.a_pagar_hoy)).toBe(1050);
      expect(data.estado).toBe("pendiente_pago"); // 0036: espera su comprobante
    });

    it("aplica envío gratis cuando el subtotal alcanza el umbral (5000)", async () => {
      const v = await crearVariante({ precio: 5000, stock: 5 });
      const { data, error } = await anonimo().rpc("crear_pedido", {
        payload: payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }]),
      });
      expect(error).toBeNull();
      expect(Number(data.envio)).toBe(0);
      expect(Number(data.total)).toBe(5000);
    });

    it("reserva stock al crear el pedido (stock_reservado += cantidad)", async () => {
      const v = await crearVariante({ precio: 200, stock: 10 });
      await anonimo().rpc("crear_pedido", {
        payload: payloadPedido([{ variante_id: v.varianteId, cantidad: 3 }]),
      });
      const inv = await inventarioDe(v.varianteId);
      expect(inv.stock_actual).toBe(10); // aún no se descuenta
      expect(inv.stock_reservado).toBe(3); // se reserva
    });

    it("rechaza con SIN_STOCK cuando el disponible no alcanza", async () => {
      const v = await crearVariante({ precio: 200, stock: 1 });
      // Primer pedido reserva la única unidad.
      await anonimo().rpc("crear_pedido", {
        payload: payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }]),
      });
      // Segundo pedido ya no tiene disponible.
      const { error } = await anonimo().rpc("crear_pedido", {
        payload: payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }]),
      });
      expect(error?.message ?? "").toContain("SIN_STOCK");
    });

    it("rechaza contra_entrega fuera de Acapulco y acepta un CP de la zona", async () => {
      const v = await crearVariante({ precio: 300, stock: 10 });
      const fuera = await anonimo().rpc("crear_pedido", {
        payload: payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }], {
          metodo: "contra_entrega",
          cp: "06000", // CDMX
        }),
      });
      expect(fuera.error?.message ?? "").toContain("CONTRA_ENTREGA_FUERA_ZONA");

      const dentro = await anonimo().rpc("crear_pedido", {
        payload: payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }], {
          metodo: "contra_entrega",
          cp: "39300", // Acapulco
        }),
      });
      expect(dentro.error).toBeNull();
    });

    // Desde la 0031 los puntos NO se acreditan al crear el pedido (eso era la
    // fuga): se informan como "por ganar" y llegan al confirmarse el pago. Ver
    // tests/integracion/puntos-al-pagar.test.ts.
    it("informa los puntos por ganar (floor(subtotal/100)) a un cliente con sesión", async () => {
      const cliente = await crearUsuario();
      usuarios.push(cliente.userId);
      const v = await crearVariante({ precio: 850, stock: 10 });
      const { data, error } = await cliente.sb.rpc("crear_pedido", {
        payload: payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }], {
          email: cliente.email,
        }),
      });
      expect(error).toBeNull();
      expect(Number(data.puntos_por_ganar)).toBe(8);
    });
  });

  // ───────────────────────── validar_pago ─────────────────────────
  describe("validar_pago (admin, transferencia)", () => {
    it("aprueba: pasa a pagado, descuenta stock_actual y libera la reserva", async () => {
      const v = await crearVariante({ precio: 200, stock: 10 });
      const r = await anonimo().rpc("crear_pedido", {
        payload: payloadPedido([{ variante_id: v.varianteId, cantidad: 2 }]),
      });
      const pago = await pagoDePedido(r.data.numero);
      await conComprobante(pago!.id);
      const { error } = await rpcComoPersonal(adminUser, "validar_pago", {
        p_pago_id: pago!.id,
        aprobar: true,
      });
      expect(error).toBeNull();
      const inv = await inventarioDe(v.varianteId);
      expect(inv.stock_actual).toBe(8); // 10 - 2 vendidas
      expect(inv.stock_reservado).toBe(0); // reserva liberada
    });

    it("es idempotente: aprobar dos veces descuenta una sola vez", async () => {
      const v = await crearVariante({ precio: 200, stock: 10 });
      const r = await anonimo().rpc("crear_pedido", {
        payload: payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }]),
      });
      const pago = await pagoDePedido(r.data.numero);
      await conComprobante(pago!.id);
      await rpcComoPersonal(adminUser, "validar_pago", {
        p_pago_id: pago!.id,
        aprobar: true,
      });
      const segunda = await rpcComoPersonal(adminUser, "validar_pago", {
        p_pago_id: pago!.id,
        aprobar: true,
      });
      expect((segunda.data as { ya_aprobado: boolean }).ya_aprobado).toBe(true);
      const inv = await inventarioDe(v.varianteId);
      expect(inv.stock_actual).toBe(9); // -1, no -2
    });

    it("rechaza un pago que no es transferencia_manual", async () => {
      const v = await crearVariante({ precio: 200, stock: 10 });
      // 0036: Mercado Pago solo con su bandera; el helper la enciende en su transacción.
      const r = await crearPedidoMercadoPago(
        payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }]),
      );
      const pago = await pagoDePedido(r.numero);
      const { error } = await rpcComoPersonal(adminUser, "validar_pago", {
        p_pago_id: pago!.id,
        aprobar: true,
      });
      expect(error?.message ?? "").toContain("METODO_NO_VALIDABLE_MANUALMENTE");
    });

    it("un cliente sin rol admin recibe NO_AUTORIZADO", async () => {
      const cliente = await crearUsuario();
      usuarios.push(cliente.userId);
      const v = await crearVariante({ precio: 200, stock: 10 });
      const r = await anonimo().rpc("crear_pedido", {
        payload: payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }]),
      });
      const pago = await pagoDePedido(r.data.numero);
      const { error } = await rpcComoPersonal(cliente, "validar_pago", {
        p_pago_id: pago!.id,
        aprobar: true,
      });
      expect(error?.message ?? "").toContain("NO_AUTORIZADO");
    });
  });

  // ─────────────────── confirmar_pago_externo (PAY-01) ───────────────────
  describe("confirmar_pago_externo (webhook MP) — fix PAY-01", () => {
    it("confirma el pago, descuenta stock_actual Y libera stock_reservado", async () => {
      const v = await crearVariante({ precio: 200, stock: 10 });
      const r = { data: await crearPedidoMercadoPago(payloadPedido([{ variante_id: v.varianteId, cantidad: 2 }])) };
      const antes = await inventarioDe(v.varianteId);
      expect(antes.stock_reservado).toBe(2); // reservado al crear

      const { error } = await admin().rpc("confirmar_pago_externo", {
        p_numero: r.data.numero,
        p_referencia: "mp-test-1",
      });
      expect(error).toBeNull();

      const inv = await inventarioDe(v.varianteId);
      expect(inv.stock_actual).toBe(8); // vendidas
      expect(inv.stock_reservado).toBe(0); // ← la corrección: reserva liberada
    });

    it("es idempotente: confirmar dos veces no descuenta de más", async () => {
      const v = await crearVariante({ precio: 200, stock: 10 });
      const r = { data: await crearPedidoMercadoPago(payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }])) };
      await admin().rpc("confirmar_pago_externo", {
        p_numero: r.data.numero,
        p_referencia: "mp-test-2",
      });
      const segunda = await admin().rpc("confirmar_pago_externo", {
        p_numero: r.data.numero,
        p_referencia: "mp-test-2",
      });
      expect(segunda.data.ya_aprobado).toBe(true);
      const inv = await inventarioDe(v.varianteId);
      expect(inv.stock_actual).toBe(9); // -1, no -2
      expect(inv.stock_reservado).toBe(0);
    });
  });

  // ───────────────────────── cancelar_pedido ─────────────────────────
  describe("cancelar_pedido (admin)", () => {
    it("un pedido sin pagar libera la reserva sin tocar stock_actual", async () => {
      const v = await crearVariante({ precio: 200, stock: 10 });
      const r = await anonimo().rpc("crear_pedido", {
        payload: payloadPedido([{ variante_id: v.varianteId, cantidad: 4 }]),
      });
      const pedidoId = (
        await admin()
          .from("pedidos")
          .select("id")
          .eq("numero", r.data.numero)
          .single()
      ).data!.id;
      const { error } = await rpcComoPersonal(adminUser, "cancelar_pedido", {
        p_pedido_id: pedidoId,
        p_motivo: "prueba",
      });
      expect(error).toBeNull();
      const inv = await inventarioDe(v.varianteId);
      expect(inv.stock_actual).toBe(10); // nunca se descontó
      expect(inv.stock_reservado).toBe(0); // reserva liberada
    });
  });

  // ───────────────────────── canjear_puntos ─────────────────────────
  describe("canjear_puntos (cliente)", () => {
    it("rechaza canje con puntos insuficientes", async () => {
      const cliente = await crearUsuario();
      usuarios.push(cliente.userId);
      const { error } = await cliente.sb.rpc("canjear_puntos", {
        p_puntos: 50,
      });
      expect(error?.message ?? "").toContain("PUNTOS_INSUFICIENTES");
    });

    it("descuenta puntos y genera saldo a favor 1:1", async () => {
      const cliente = await crearUsuario();
      usuarios.push(cliente.userId);
      await admin()
        .from("cuenta_puntos")
        .upsert(
          { cliente_id: cliente.clienteId, puntos: 100 },
          { onConflict: "cliente_id" },
        );

      const { data, error } = await cliente.sb.rpc("canjear_puntos", {
        p_puntos: 60,
      });
      expect(error).toBeNull();
      expect(Number(data.puntos_restantes)).toBe(40);
      expect(Number(data.saldo_generado)).toBe(60);

      const { data: saldos } = await admin()
        .from("saldos_a_favor")
        .select("monto, estado")
        .eq("cliente_id", cliente.clienteId);
      expect(
        (saldos ?? []).some(
          (s) => Number(s.monto) === 60 && s.estado === "disponible",
        ),
      ).toBe(true);
    });
  });
});
