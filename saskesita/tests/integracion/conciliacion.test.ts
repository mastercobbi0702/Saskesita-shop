/**
 * Pruebas de INTEGRACIÓN de la conciliación del webhook de Mercado Pago (PAY-02)
 * contra la Supabase LOCAL (Docker). Ejercitan la tabla append-only
 * `mp_eventos_webhook` y su RLS:
 *   - el service_role (admin) puede INSERTAR y LEER un evento;
 *   - un cliente autenticado NO puede leer la tabla (RLS solo concede SELECT a
 *     admin), por lo que obtiene un conjunto VACÍO.
 *
 * Se SALTAN si no hay credenciales (CI sin Docker). `limpiarTodo` borra los
 * usuarios creados al final. Sigue el patrón de `dinero.test.ts`.
 *
 * Requisito: `supabase start` y `.env.local` con las claves locales.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();
const usuarios: string[] = [];

describe.skipIf(!HAY_DB)(
  "Integración · conciliación webhook MP (PAY-02)",
  () => {
    let cliente: UsuarioPrueba;

    beforeAll(async () => {
      cliente = await crearUsuario();
      usuarios.push(cliente.userId);
    });

    afterAll(async () => {
      await limpiarTodo(usuarios);
    });

    it("el service_role puede insertar y leer un evento en mp_eventos_webhook", async () => {
      const a = admin();
      const paymentId = `mp-conc-${Date.now()}`;

      const { data: insertado, error: errIns } = await a
        .from("mp_eventos_webhook")
        .insert({
          payment_id: paymentId,
          tipo: "payment",
          referencia: "SK-CONC-1",
          resultado: "confirmado",
          procesado_ok: true,
          detalle: { monto: 1100, montoEsperado: 1100 },
        })
        .select("id, payment_id, resultado, procesado_ok")
        .single();
      expect(errIns).toBeNull();
      expect(insertado?.resultado).toBe("confirmado");
      expect(insertado?.procesado_ok).toBe(true);

      const { data: leido, error: errLee } = await a
        .from("mp_eventos_webhook")
        .select("payment_id, resultado, procesado_ok")
        .eq("payment_id", paymentId)
        .maybeSingle();
      expect(errLee).toBeNull();
      expect(leido?.payment_id).toBe(paymentId);

      // Limpieza puntual del evento sembrado (no lo cubre la limpieza por MARCA).
      await a.from("mp_eventos_webhook").delete().eq("payment_id", paymentId);
    });

    it("un cliente sin rol admin NO puede leer mp_eventos_webhook (RLS → vacío)", async () => {
      const a = admin();
      const paymentId = `mp-conc-rls-${Date.now()}`;

      // El service_role siembra un evento (omite RLS).
      const { error: errIns } = await a.from("mp_eventos_webhook").insert({
        payment_id: paymentId,
        tipo: "payment",
        referencia: "SK-CONC-2",
        resultado: "ignorado",
        procesado_ok: false,
        detalle: null,
      });
      expect(errIns).toBeNull();

      // El cliente (authenticated, no admin) lee: RLS solo concede SELECT a admin,
      // así que no ve ninguna fila (sin error, conjunto vacío).
      const { data, error } = await cliente.sb
        .from("mp_eventos_webhook")
        .select("payment_id")
        .eq("payment_id", paymentId);
      expect(error).toBeNull();
      expect(data ?? []).toHaveLength(0);

      await a.from("mp_eventos_webhook").delete().eq("payment_id", paymentId);
    });
  },
);
