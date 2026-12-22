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

  // B7-bis T3 (CAT-07/9): los dos «Avísame» de preventa también salen por el trabajador real,
  // con el texto completo, el botón a la ficha y la baja, y cada persona queda avisada una vez.
  it("preventa: «Se liberó un lugar» y «Volvió a abrir la preventa» salen completos, una sola vez", async () => {
    const preventa = (await crearVariante({ precio: 900, esPreventa: true, nombre: `${MARCA} Correo Preventa` }))
      .productoId;
    const lugar = `${MARCA}-correo-lugar@saskesita.test`;
    const reabre = `${MARCA}-correo-reabre@saskesita.test`;
    await enTransaccion(async (c) => {
      await c.query(
        "update public.configuracion set valor = jsonb_set(valor, '{activo}', 'true') where clave = 'pedido_confiable'",
      );
      await c.query(
        "update public.configuracion set valor = jsonb_set(coalesce(valor, '{}'::jsonb), '{pausado}', 'false') where clave = 'avisos'",
      );
      const cierre = (ms: number) =>
        c.query("update public.productos set preventa_cierre_en = $2::timestamptz where id = $1", [
          preventa,
          new Date(Date.now() + ms).toISOString(),
        ]);
      // Cerrada: las dos se apuntan desde la ficha (la fase 5 trae el cierre).
      await cierre(-3_600_000);
      await comoServicio(c);
      for (const [tipo, email] of [
        ["preventa_lugar", lugar],
        ["preventa_reabre", reabre],
      ]) {
        const alta = await c.query<{ r: string }>("select public.suscribir_avisame($1, $2::uuid, $3) as r", [
          tipo,
          preventa,
          email,
        ]);
        expect(alta.rows[0].r, tipo).toBe("ok");
      }
      await comoPostgres(c);
      const filas = (
        await c.query<{ id: string; email: string; slug: string; nombre: string; baja_token: string }>(
          `select a.id, a.email, p.slug, p.nombre, a.baja_token
             from public.avisame a join public.productos p on p.id = a.producto_id
            where a.email = any($1)`,
          [[lugar, reabre]],
        )
      ).rows;
      expect(filas).toHaveLength(2);
      const ids = new Set(filas.map((f) => f.id));
      // La dueña vuelve a abrirla (el trigger de la fase 5 dispara el aviso).
      await cierre(86_400_000);

      puente.rpc = async (fn, args) => {
        await comoServicio(c);
        try {
          const claves = Object.keys(args).filter((k) => args[k] !== undefined);
          const r = await c.query(
            `select * from public.${fn}(${claves.map((k, i) => `${k} => $${i + 1}`).join(", ")})`,
            claves.map((k) => args[k]),
          );
          // shortcut: como arriba, solo los avisos de esta prueba.
          const data =
            fn === "tomar_avisos" ? r.rows.filter((a) => ids.has(a.datos?.avisame_id)) : (r.rows[0]?.[fn] ?? null);
          return { data, error: null };
        } finally {
          await comoPostgres(c);
        }
      };

      expect(await procesarAvisos({ limite: 50 })).toEqual({ enviados: 2, fallidos: 0 });
      expect(estado.correos).toHaveLength(2);
      const esperado = {
        [lugar]: {
          asunto: (n: string) => `Se liberó un lugar en la preventa de ${n}`,
          frase: (n: string) => `Se liberó un lugar en la preventa de ${n}.`,
          prisa: "No podemos guardarte el lugar: si la quieres, apártala pronto, porque se puede volver a llenar.",
        },
        [reabre]: {
          asunto: (n: string) => `Volvió a abrir la preventa de ${n}`,
          frase: (n: string) => `La preventa de ${n} volvió a abrir.`,
          prisa: "No podemos guardarte el lugar: si la quieres, apártala pronto, porque se puede volver a cerrar.",
        },
      };
      for (const f of filas) {
        const correo = estado.correos.find((x) => x.para.includes(f.email));
        expect(correo, f.email).toBeDefined();
        const e = esperado[f.email];
        expect(correo!.para).toEqual([f.email]);
        expect(correo!.asunto).toBe(e.asunto(f.nombre));
        expect(correo!.texto).toContain(e.frase(f.nombre));
        expect(correo!.texto).toContain(e.prisa);
        expect(correo!.texto).toContain(
          "Te escribimos porque pediste que te avisáramos. Es el único correo que te mandamos por este aviso.",
        );
        expect(correo!.texto).toContain("Ver la preventa");
        expect(correo!.html).toContain(`${SITIO}/producto/${f.slug}`);
        expect(correo!.texto).toContain(`${SITIO}/avisame/baja/${f.baja_token}`);
        expect(correo!.texto).not.toMatch(/Ver mi pedido|Recuperar mi pedido|Abrir mi cuenta/);
      }

      // Las dos quedan avisadas; cerrarla y abrirla otra vez ya no les escribe.
      const avisadas = await c.query<{ n: number }>(
        "select count(*)::int as n from public.avisame where id = any($1) and avisado_en is not null",
        [[...ids]],
      );
      expect(avisadas.rows[0].n).toBe(2);
      await cierre(-3_600_000);
      await cierre(2 * 86_400_000);
      expect(await procesarAvisos({ limite: 50 })).toEqual({ enviados: 0, fallidos: 0 });
      expect(estado.correos).toHaveLength(2);
    });
  });
});
