/**
 * B7 T9 (Compra 9, Panel 11; B3 T16) · Los procesos automáticos de pg_cron.
 * - Los jobs que crean las migraciones existen, están activos, con su horario y su orden, y
 *   lo que llaman existe: si una migración borra o renombra una de esas funciones, el job
 *   fallaría en cada vuelta y solo lo diría el banner del panel.
 * - El encendido (`0036_activar.sql`) exige todos: los de las migraciones y `avisos-saskesita`,
 *   que vive en el snippet con Vault (`0036_programar_avisos.sql`), nunca en una migración.
 *   Que el activar lo reporte cuando falta lo prueba `encendido-0036.test.ts` (COMPUERTAS).
 * - Con `PRUEBA_LENTA=1`, cada job corre de verdad en pg_cron y termina bien: una copia con su
 *   misma orden, base y usuario (el de la conexión), cada 2 segundos, hasta su primera vuelta (se borra al terminar;
 *   los jobs reales no se tocan). Corre los procesos completos de la base local: sola y con el
 *   lanzador de pg_cron prendido (`cron.launch_active_jobs`; el CI nocturno lo apaga):
 *     PRUEBA_LENTA=1 npx vitest run --project integracion tests/integracion/jobs-cron.test.ts
 * Solo lee (salvo la lenta). Se SALTA sin Supabase local.
 */
import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { JOBS_ENCENDIDO, leerSql } from "../helpers/encendido-bd";
import { credencialesPresentes } from "../helpers/entorno";
import { consultaPg } from "../helpers/pedido-confiable";

const HAY_DB = credencialesPresentes();
const LENTA = HAY_DB && process.env.PRUEBA_LENTA === "1";

/** Los jobs de las migraciones (0014, 0015 y 0036 §F6) y lo que llama cada uno. */
const JOBS: Record<string, { horario: string; llama: string[] }> = {
  "vencer-anticipos-saskesita": {
    horario: "0 9 * * *",
    llama: ["vencer_anticipos_preventa"],
  },
  "liberar-reservas-saskesita": {
    horario: "0 * * * *",
    llama: ["liberar_reservas_vencidas"],
  },
  "recordatorios-saskesita": {
    horario: "15 * * * *",
    llama: ["programar_recordatorios"],
  },
  "resumen-retrasos-saskesita": {
    horario: "0 14 * * *",
    llama: ["detectar_preventas_retrasadas", "resumen_diario_tienda"],
  },
  "mantenimiento-saskesita": {
    horario: "30 10 * * *",
    llama: ["mantenimiento_diario"],
  },
};
const AVISOS = "avisos-saskesita";

interface Job {
  jobname: string;
  schedule: string;
  command: string;
  active: boolean;
  database: string;
  username: string;
}

const jobsDeLaTienda = () =>
  consultaPg<Job>(
    `select jobname, schedule, command, active, database, username
       from cron.job where jobname like '%-saskesita' and jobname <> $1 order by jobname`,
    [AVISOS],
  );

/** Las funciones `public.x()` que llama una orden de pg_cron. */
const llamadas = (orden: string) =>
  [...orden.matchAll(/public\.(\w+)\(\)/g)].map((m) => m[1]);

describe.skipIf(!HAY_DB)("Procesos automáticos de pg_cron (B7 T9)", () => {
  it("los de las migraciones existen, activos, con su horario y en la base de la tienda", async () => {
    const filas = await jobsDeLaTienda();
    expect(
      filas.map((j) => [j.jobname, j.schedule, j.active, j.database]),
    ).toEqual(
      Object.entries(JOBS)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([nombre, j]) => [nombre, j.horario, true, "postgres"]),
    );
  });

  it("cada uno llama lo que debe, y eso existe", async () => {
    for (const j of await jobsDeLaTienda()) {
      expect(llamadas(j.command), j.jobname).toEqual(JOBS[j.jobname].llama);
      const [r] = await consultaPg<{ faltan: string[] | null }>(
        `select array_agg(f) filter (where to_regprocedure('public.' || f || '()') is null) as faltan
           from unnest($1::text[]) f`,
        [JOBS[j.jobname].llama],
      );
      expect(r.faltan, `${j.jobname}: no existe`).toBeNull();
    }
  });

  it("avisos-saskesita lo crea el snippet con Vault, nunca una migración, y llama disparar_avisos", async () => {
    const migraciones = readdirSync(
      new URL("../../supabase/migrations/", import.meta.url),
    ).filter((f) => f.endsWith(".sql"));
    expect(
      migraciones.filter((f) =>
        leerSql(`supabase/migrations/${f}`).includes(`'${AVISOS}'`),
      ),
    ).toEqual([]);
    const snippet = leerSql("supabase/snippets/0036_programar_avisos.sql");
    expect(snippet).toContain(
      `cron.schedule('${AVISOS}', '*/5 * * * *', 'select public.disparar_avisos();')`,
    );
    expect(snippet).toContain("FALTAN_SECRETOS_VAULT");
    const [r] = await consultaPg<{ existe: boolean }>(
      "select to_regprocedure('public.disparar_avisos()') is not null as existe",
    );
    expect(r.existe).toBe(true);
  });

  it("el encendido exige todos: los de las migraciones y avisos-saskesita", () => {
    const activar = leerSql("supabase/snippets/0036_activar.sql");
    const lista =
      /from unnest\(array\[([^\]]+)\]\) n\s+where not exists \(select 1 from cron\.job/.exec(
        activar,
      );
    expect(
      lista,
      "la compuerta de los jobs en 0036_activar.sql",
    ).not.toBeNull();
    const exigidos = [...lista![1].matchAll(/'([^']+)'/g)]
      .map((m) => m[1])
      .sort();
    const todos = [...Object.keys(JOBS), AVISOS].sort();
    expect(exigidos).toEqual(todos);
    // El ayudante que prepara las compuertas en las pruebas activa los mismos.
    expect([...JOBS_ENCENDIDO].sort()).toEqual(todos);
  });
});

describe.skipIf(!LENTA)(
  "Procesos automáticos de pg_cron · corren de verdad (PRUEBA_LENTA=1)",
  () => {
    it(
      "cada job termina bien en pg_cron, con su misma orden, base y usuario",
      { timeout: 150_000 },
      async () => {
        const [{ lanza }] = await consultaPg<{ lanza: string }>(
          "select current_setting('cron.launch_active_jobs') as lanza",
        );
        expect(
          lanza,
          "el lanzador de pg_cron está apagado (cron.launch_active_jobs)",
        ).toBe("on");
        // B7-bis T2: la copia no termina en «-saskesita» (si se quedara, «corrida_fallida» y los
        // que buscan los jobs de la tienda la contarían como uno de ellos).
        const copia = (nombre: string) =>
          `qa-corre-${nombre.replace(/-saskesita$/, "")}`;
        await consultaPg(
          "select cron.unschedule(jobid) from cron.job where jobname like 'qa-corre-%'",
        );
        const reales = await jobsDeLaTienda();
        // La copia corre como quien la crea (solo un superusuario elige otro usuario): el mismo de los reales.
        const [{ yo }] = await consultaPg<{ yo: string }>(
          "select current_user as yo",
        );
        expect(reales.map((j) => j.username)).toEqual(reales.map(() => yo));
        try {
          // Por jobid (las copias de una corrida anterior tenían otro) y no por hora: el reloj
          // del contenedor de la base puede ir atrás del de la máquina.
          const copias: Record<string, string> = {};
          for (const j of reales) {
            const [r] = await consultaPg<{ id: string }>(
              "select cron.schedule_in_database($1, '2 seconds', $2, $3, null, true) as id",
              [copia(j.jobname), j.command, j.database],
            );
            copias[r.id] = copia(j.jobname);
          }
          // B7-bis T2: cada copia se borra en cuanto termina su primera corrida. Antes seguían
          // corriendo cada 2 s (liberar, vencer…) sobre la base de las otras suites hasta el final.
          const corridas = new Map<
            string,
            { jobid: string; status: string; return_message: string | null }
          >();
          for (let i = 0; i < 600 && corridas.size < reales.length; i++) {
            const nuevas = await consultaPg<{
              jobid: string;
              status: string;
              return_message: string | null;
            }>(
              `select distinct on (d.jobid) d.jobid::text as jobid, d.status, d.return_message
             from cron.job_run_details d
            where d.jobid = any($1::bigint[]) and d.status in ('succeeded', 'failed')
            order by d.jobid, d.start_time`,
              [Object.keys(copias).filter((id) => !corridas.has(id))],
            );
            for (const c of nuevas) {
              corridas.set(c.jobid, c);
              await consultaPg("select cron.unschedule($1::bigint)", [c.jobid]);
            }
            if (corridas.size < reales.length)
              await new Promise((r) => setTimeout(r, 200));
          }
          expect(
            [...corridas.values()]
              .map((c) => [
                copias[c.jobid],
                c.status,
                c.status === "failed" ? c.return_message : null,
              ])
              .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
          ).toEqual(
            reales
              .map((j) => [copia(j.jobname), "succeeded", null])
              .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
          );
          // Revisión de T2: esto va ANTES del finally (que borra toda copia `qa-corre-%` pase lo que
          // pase): ninguna de estas copias sigue programada, porque cada una se borró al terminar su
          // primera corrida, no al final de la prueba.
          expect(
            await consultaPg<{ jobname: string }>(
              "select jobname from cron.job where jobid = any($1::bigint[]) order by jobname",
              [Object.keys(copias)],
            ),
            "cada copia se borra en cuanto corre: no queda ninguna",
          ).toEqual([]);
        } finally {
          await consultaPg(
            "select cron.unschedule(jobid) from cron.job where jobname like 'qa-corre-%'",
          );
        }
        // Los jobs reales siguen como estaban.
        expect(await jobsDeLaTienda()).toEqual(reales);
      },
    );
  },
);
