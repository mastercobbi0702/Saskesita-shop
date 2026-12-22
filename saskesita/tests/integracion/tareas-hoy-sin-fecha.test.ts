/**
 * B7 T6 (Panel 9) · la cola «preventas sin fecha» de «Hoy» (tareas_hoy(), 0049 §T12, 7): la
 * preventa viva sin fecha estimada cuenta; la retirada o con fecha, no.
 *
 * B7-bis T2: va aparte de tareas-hoy-colas.test.ts y corre SOLA. Desde la 0041 el CHECK
 * chk_productos_preventa_fecha no deja una preventa sin fecha: la prueba lo quita con un ALTER
 * dentro de una transacción que se deshace, y el ALTER toma el candado exclusivo de toda la tabla
 * productos. En `npm run test:db`, mientras esperaba su turno (hasta 20 s), detenía cualquier
 * lectura de productos de las demás suites en paralelo. Ahora pide PRUEBA_ENCENDIDO=1, como las
 * demás que corren solas (tests/README.md; el CI nocturno la corre en su paso aparte):
 *   PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism tests/integracion/tareas-hoy-sin-fecha.test.ts
 * Se SALTA sin Supabase local o sin la variable.
 */
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Cola, ResumenHoy } from "@/lib/hoy/tareas";
import { crearAdmin, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import {
  comoPostgres,
  comoUsuario,
  enTransaccion,
} from "../helpers/pedido-confiable";
import { limpiarTodo } from "../helpers/siembra";

const ACTIVA = credencialesPresentes() && process.env.PRUEBA_ENCENDIDO === "1";

interface Respuesta {
  colas: Cola[];
  resumen: ResumenHoy | null;
}

async function tareas(c: Client, userId: string): Promise<Respuesta> {
  await comoUsuario(c, userId);
  const { rows } = await c.query<{ r: Respuesta }>(
    "select public.tareas_hoy() as r",
  );
  await comoPostgres(c);
  return rows[0].r;
}

const de = (t: Respuesta, clave: string) =>
  t.colas.find((x) => x.clave === clave);
const total = (t: Respuesta, clave: string) =>
  de(t, clave)?.total ?? Number.NaN;
const rojos = (t: Respuesta, clave: string) =>
  de(t, clave)?.rojos ?? Number.NaN;
const ambar = (t: Respuesta, clave: string) =>
  de(t, clave)?.ambar ?? Number.NaN;
/** Cuánto subió una cola entre dos lecturas de la misma foto de la base. */
const subio = (antes: Respuesta, despues: Respuesta, clave: string) => ({
  total: total(despues, clave) - total(antes, clave),
  rojos: rojos(despues, clave) - rojos(antes, clave),
  ambar: ambar(despues, clave) - ambar(antes, clave),
});

let nProducto = 0;

describe.skipIf(!ACTIVA)(
  "tareas_hoy(): preventas sin fecha (B7 T6; sola desde B7-bis T2)",
  () => {
    let jefa: UsuarioPrueba;

    beforeAll(async () => {
      jefa = await crearAdmin("administradora");
    }, 60_000);

    afterAll(async () => {
      await limpiarTodo();
    });

    it("preventas sin fecha: la preventa viva sin fecha estimada cuenta; la inactiva o con fecha no", async () => {
      await enTransaccion(async (c) => {
        // Desde la 0041 el CHECK chk_productos_preventa_fecha ya no deja una preventa sin fecha: la cola
        // es para lo que llegara a quedar así. Se quita dentro de la transacción (se deshace) y va
        // primero, antes de tocar otra tabla, para tener el candado de productos el menor tiempo posible.
        await c.query("set transaction isolation level repeatable read");
        // Sola en la base (PRUEBA_ENCENDIDO=1, --no-file-parallelism): nadie más tiene productos tomado.
        await c.query("set local lock_timeout = '5s'");
        await c.query(
          "alter table public.productos drop constraint if exists chk_productos_preventa_fecha",
        );
        const antes = await tareas(c, jefa.userId);

        async function preventa(
          estado: string,
          conFecha: boolean,
        ): Promise<string> {
          const k = nProducto++;
          const nombre = `${MARCA} Preventa sin fecha ${k}`;
          await c.query(
            `insert into public.productos (nombre, slug, precio_base, estado, pais_origen, es_preventa, anticipo_pct,
                                         fecha_estimada_llegada)
           values ($1, $2, 500, $3::public.estado_producto, 'Japón', true, 50,
                   case when $4 then current_date + 60 end)`,
            [nombre, `${MARCA}-preventa-sin-fecha-${k}`, estado, conFecha],
          );
          return nombre;
        }
        const borrador = await preventa("borrador", false);
        const activa = await preventa("activo", false);
        await preventa("inactivo", false); // retirada: no es pendiente
        await preventa("activo", true); // con fecha

        const despues = await tareas(c, jefa.userId);
        expect(subio(antes, despues, "preventas_sin_fecha")).toEqual({
          total: 2,
          rojos: 0,
          ambar: 0,
        });
        if (total(antes, "preventas_sin_fecha") === 0) {
          // Las dos nacen en la misma transacción (mismo creado_en): el caso es cualquiera de ellas.
          expect([borrador, activa]).toContain(
            de(despues, "preventas_sin_fecha")?.caso?.etiqueta,
          );
        }
      });
    }, 60_000);
  },
);
