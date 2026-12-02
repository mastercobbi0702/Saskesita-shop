/**
 * Fase 4 · el correo de «Avísame» de punta a punta con el TRABAJADOR REAL
 * (Sección 3 §7): alta → vuelven las piezas → aviso en la bandeja →
 * `procesarAvisos` (tomar_avisos, render, plantilla, envío, marcar_aviso) →
 * correo capturado y persona «avisada». Solo se simulan Resend (dobles de 3g) y
 * el cliente admin, que aquí habla con la transacción de la prueba: nada se
 * comete y todo se deshace al final.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const puente = vi.hoisted(() => ({
  rpc: null as null | ((fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: null }>),
}));
vi.mock("@/lib/supabase/admin", () => ({
  crearClienteAdmin: () => ({ rpc: (fn: string, args: Record<string, unknown>) => puente.rpc!(fn, args) }),
}));
vi.mock("@/lib/correo/resend", async () => (await import("../helpers/acciones-servidor")).moduloResend);
vi.mock("@/lib/observabilidad", () => ({ capturarError: vi.fn() }));

import { procesarAvisos } from "@/lib/avisos/procesar";
import { estado, reiniciar } from "../helpers/acciones-servidor";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { comoPostgres, comoServicio, enTransaccion } from "../helpers/pedido-confiable";
import { crearVariante, limpiarTodo } from "../helpers/siembra";

const SITIO = "https://saskesitashop.com.mx";

describe.skipIf(!credencialesPresentes())("Integración · correo de «Avísame» con el trabajador real", () => {
  let varianteId = "";
  beforeAll(async () => {
    varianteId = (await crearVariante({ precio: 450, stock: 0 })).varianteId;
  });
  beforeEach(() => {
    reiniciar();
    vi.stubEnv("SK_SECRETO_ENLACES", "secreto-de-prueba-avisame");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", SITIO);
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    await limpiarTodo();
  });

  it("la clienta recibe la pieza, el botón a su ficha y su enlace de baja; y queda avisada una sola vez", async () => {
    const email = `${MARCA}-correo@saskesita.test`;
    await enTransaccion(async (c) => {
      await c.query(
        "update public.configuracion set valor = jsonb_set(valor, '{activo}', 'true') where clave = 'pedido_confiable'",
      );
      // La bandeja sin pausa (3f): el cambio se deshace con la transacción.
      await c.query(
        "update public.configuracion set valor = jsonb_set(coalesce(valor, '{}'::jsonb), '{pausado}', 'false') where clave = 'avisos'",
      );
      await comoServicio(c);
      await c.query("select public.suscribir_avisame('reposicion', $1::uuid, $2)", [varianteId, email]);
      await comoPostgres(c);
      await c.query("update public.inventario set stock_actual = 1 where variante_id = $1", [varianteId]);
      const {
        rows: [fila],
      } = await c.query<{ id: string; slug: string; baja_token: string }>(
        `select a.id, p.slug, a.baja_token
           from public.avisame a
           join public.variantes v on v.id = a.variante_id
           join public.productos p on p.id = v.producto_id
          where a.email = $1`,
        [email],
      );

      // El cliente admin del trabajador habla con ESTA transacción, como service_role.
      // shortcut: de lo que toma `tomar_avisos` solo se devuelve el aviso de esta prueba (si la base
      // local arrastrara más de 50 avisos pendientes, el nuestro podría no entrar en la toma).
      puente.rpc = async (fn, args) => {
        await comoServicio(c);
        try {
          const claves = Object.keys(args).filter((k) => args[k] !== undefined);
          const r = await c.query(
            `select * from public.${fn}(${claves.map((k, i) => `${k} => $${i + 1}`).join(", ")})`,
            claves.map((k) => args[k]),
          );
          const data =
            fn === "tomar_avisos"
              ? r.rows.filter((a) => a.datos?.avisame_id === fila.id)
              : (r.rows[0]?.[fn] ?? null);
          return { data, error: null };
        } finally {
          await comoPostgres(c);
        }
      };

      expect(await procesarAvisos({ limite: 50 })).toEqual({ enviados: 1, fallidos: 0 });
      expect(estado.correos).toHaveLength(1);
      const correo = estado.correos[0];
      expect(correo.para).toEqual([email]);
      expect(correo.asunto).toMatch(/^Volvió .+ a la tienda$/);
      expect(correo.html).toContain(`${SITIO}/producto/${fila.slug}`);
      expect(correo.texto).toContain(`${SITIO}/avisame/baja/${fila.baja_token}`);
      expect(correo.texto).not.toMatch(/Ver mi pedido|Recuperar mi pedido|Abrir mi cuenta/);
      expect(`${correo.html}${correo.texto}`).not.toContain("skp_");
      expect(correo.llaveIdempotencia).toMatch(/^aviso-\d+$/);

      // El trabajador cerró el ciclo: la persona queda avisada y no se le escribe otra vez.
      const avisada = await c.query<{ avisado_en: Date | null }>("select avisado_en from public.avisame where id = $1", [
        fila.id,
      ]);
      expect(avisada.rows[0].avisado_en).not.toBeNull();
      expect(await procesarAvisos({ limite: 50 })).toEqual({ enviados: 0, fallidos: 0 });
      expect(estado.correos).toHaveLength(1);
    });
  });
});
