/**
 * Ayudantes de BD de las preventas SIN vitest (B5 T0), para que también los usen
 * las E2E de Playwright. Antes vivían en `preventas.ts`, que importa `expect` de
 * vitest; `preventas.ts` los reexporta, así que las pruebas de vitest siguen
 * importándolos de ahí. Solo importa `pg`, `./limpieza` y `./pedido-y-pago`.
 */
import { Client } from "pg";
import { DB_URL } from "./limpieza";
import { sql, type Fila } from "./pedido-y-pago";

type Consulta = <T extends Fila = Fila>(texto: string, params?: unknown[]) => Promise<T[]>;

/** Con `c`, la consulta corre dentro de su transacción; sin `c`, en una conexión propia. */
function con(c?: Client): Consulta {
  if (!c) return sql;
  return async <T extends Fila = Fila>(texto: string, params: unknown[] = []) =>
    (await c.query(texto, params)).rows as T[];
}

/**
 * Corre `fn` en UNA transacción que se CONFIRMA. Sirve para vencer un pedido sin
 * que la cola de otra suite (que también llama a vencer_anticipos_preventa) lo
 * tome a medio preparar: nadie lo ve vencido hasta que ya se procesó.
 */
export async function confirmado<T>(fn: (c: Client) => Promise<T>): Promise<T> {
  const c = new Client({ connectionString: DB_URL });
  await c.connect();
  try {
    await c.query("begin");
    const r = await fn(c);
    await c.query("commit");
    return r;
  } catch (e) {
    await c.query("rollback").catch(() => undefined);
    throw e;
  } finally {
    await c.end();
  }
}

/**
 * Deja el plazo del saldo al fin del día de hace `dias` (con `dias` ≥ 4 ya pasó la
 * gracia de 3; con `dias` negativo, en el futuro).
 */
export async function vencerSaldo(pagoId: string, dias: number, c?: Client): Promise<void> {
  await con(c)(
    "update public.pagos set vence_en = public._fin_de_dia(now() - make_interval(days => $2::int)) where id = $1",
    [pagoId, dias],
  );
}

export const TRES_AVISOS = ["preventa_llego", "recordatorio_liquidar", "gracia_liquidar"] as const;

/**
 * Deja como ENTREGADOS los avisos del saldo para su plazo vigente (A.3): el
 * recordatorio con la clave del `vence_en` actual y la gracia enviada después
 * de `vence_en`. Si ya existían (descartados por la tienda apagada), los marca.
 */
export async function entregarAvisosSaldo(
  pedidoId: string,
  pagoId: string,
  tipos: readonly string[] = TRES_AVISOS,
  c?: Client,
): Promise<void> {
  for (const tipo of tipos) {
    const clave =
      tipo === "preventa_llego"
        ? `'llego:' || g.id`
        : tipo === "recordatorio_liquidar"
          ? `'rec:' || g.id || ':' || extract(epoch from g.vence_en)::bigint`
          : `'gracia:' || g.id`;
    const enviado =
      tipo === "gracia_liquidar" ? "g.vence_en + interval '1 hour'" : "g.vence_en - interval '3 days'";
    await con(c)(
      `insert into public.avisos (pedido_id, tipo, para, datos, clave_idem, caduca_en, enviado_en)
       select $1, $2, 'clienta', jsonb_build_object('pago_id', g.id), ${clave},
              now() + interval '7 days', ${enviado}
         from public.pagos g where g.id = $3
       on conflict (clave_idem) do update
         set enviado_en = excluded.enviado_en, descartado_en = null,
             ultimo_error = null, rebotado_en = null`,
      [pedidoId, tipo, pagoId],
    );
  }
}

/**
 * Versión de términos de prueba (con o sin L2). terminos_versiones es inmutable, así que
 * son dos filas FIJAS (se reusan con on conflict, nunca se acumulan) y de fechas remotas (1999-2000):
 * ni empatan la «vigente» de otras suites ni les ganan en número ('900.0', '999.10'…).
 * La sin L2 es la vigente si nadie publica otra: se comporta como el legado (decisión 6).
 */
export async function terminosConL2(incluyePena = true): Promise<string> {
  const [version, publicado] = incluyePena ? ["0.1", "1999-12-31"] : ["0.2", "2000-01-01"];
  await sql(
    `insert into public.terminos_versiones (version, publicado_en, texto, sha256, incluye_pena_l2)
     values ($1, $2, 'Términos de prueba ' || $1,
             encode(extensions.digest('terminos ' || $1, 'sha256'), 'hex'), $3)
     on conflict (version) do nothing`,
    [version, publicado, incluyePena],
  );
  return version;
}

/** Regla L2 del pedido, como la habría copiado crear_pedido con la tienda activa. */
export async function fijarRegla(
  pedidoId: string,
  o: {
    regla?: "retener" | "saldo_a_favor";
    acepto?: boolean;
    version?: string | null;
    tope?: "todo_lo_adelantado" | "anticipo_minimo";
  },
  c?: Client,
): Promise<void> {
  await con(c)(
    `update public.pedidos
        set regla_no_liquidada = coalesce($2, regla_no_liquidada),
            acepto_pena_preventa_en = case when $3::boolean then now() else null end,
            version_terminos = $4,
            pena_tope = coalesce($5, pena_tope)
      where id = $1`,
    [pedidoId, o.regla ?? null, o.acepto ?? false, o.version ?? null, o.tope ?? null],
  );
}

/** Corre el vencimiento de UN pedido (no toca los de otras suites). Con `c`, dentro de su transacción. */
export async function vencerUno(pedidoId: string, pagoId: string | null, c?: Client): Promise<string> {
  const [f] = await con(c)<{ r: string }>("select public._vencer_preventa($1, $2) as r", [pedidoId, pagoId]);
  return f.r;
}

/** Fecha en hora del Centro desplazada `dias` (negativo = pasado), `AAAA-MM-DD`. */
export function fechaCentro(dias = 0): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" }).format(
    new Date(Date.now() + dias * 86_400_000),
  );
}
