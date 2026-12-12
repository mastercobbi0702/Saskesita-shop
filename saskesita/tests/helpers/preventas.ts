/**
 * Helpers de las pruebas de 3d · preventas en la BD (fase 3).
 *
 * Se apoyan en los de 3b (`pedido-y-pago.ts`: `sql`, `pedir`, `pedidoDe`…) y en
 * `conComprobante` de 3a (`pedido-confiable.ts`). Lo que crean lleva la MARCA de
 * la corrida y lo borra `limpiarTodo()`. Las versiones de términos de prueba se
 * publican con fecha de 2000: nunca son la vigente, así que no cambian lo que
 * `crear_pedido` copia en las suites que corren en paralelo.
 */
import { Client } from "pg";
import { expect } from "vitest";
import type { UsuarioPrueba } from "./clientes";
import { DB_URL } from "./limpieza";
import { conComprobante, rpcComoPersonal } from "./pedido-confiable";
import { pedir, sql, type Fila, type PedidoCreado } from "./pedido-y-pago";
import { crearVariante } from "./siembra";

type Respuesta = {
  data: unknown;
  error: { message: string; details?: string | null } | null;
};

/** Datos de una RPC que debe salir bien. */
export function datos<T = Fila>(r: Respuesta): T {
  expect(r.error, r.error?.message).toBeNull();
  return r.data as T;
}

/** Código de error de una RPC, venga como excepción o como {ok:false, error}. */
export function codigoDe(r: Respuesta): string | undefined {
  return r.error?.message ?? (r.data as { error?: string } | null)?.error ?? undefined;
}

export interface RenglonPrueba {
  precio: number;
  cantidad?: number;
  preventa?: boolean;
  /** Stock de la variante (10 por omisión). */
  stock?: number;
  /** Anticipo mínimo de la ficha en porcentaje (50 por omisión en preventa). */
  anticipoPct?: number;
  /** Anticipo elegido en el checkout, en pesos; sin dato = el mínimo. */
  anticipo?: number | null;
}

export interface PedidoPreventa extends PedidoCreado {
  token: string;
  /** Ids de pedido_items en el orden de los renglones. */
  itemIds: string[];
  varianteIds: string[];
  productoIds: string[];
}

/** Crea el pedido con crear_pedido (anon, o la clienta si se da). Cada renglón lleva su variante. */
export async function crearPreventa(
  renglones: RenglonPrueba[],
  opts: { clienta?: UsuarioPrueba } = {},
): Promise<PedidoPreventa> {
  const varianteIds: string[] = [];
  const productoIds: string[] = [];
  for (const r of renglones) {
    const v = await crearVariante({
      precio: r.precio,
      stock: r.stock ?? 10,
      esPreventa: r.preventa ?? false,
      anticipoPct: r.preventa ? (r.anticipoPct ?? 50) : null,
    });
    varianteIds.push(v.varianteId);
    productoIds.push(v.productoId);
  }
  const p = await pedir(
    renglones.map((r, i) => ({
      variante_id: varianteIds[i],
      cantidad: r.cantidad ?? 1,
      ...(r.preventa && r.anticipo != null ? { anticipo: r.anticipo } : {}),
    })),
    opts.clienta ? { sb: opts.clienta.sb, email: opts.clienta.email } : {},
  );
  const filas = await sql<{ id: string; variante_id: string }>(
    "select id, variante_id from public.pedido_items where pedido_id = $1",
    [p.id],
  );
  const itemIds = varianteIds.map((v) => filas.find((f) => f.variante_id === v)!.id);
  return { ...p, token: p.respuesta.token as string, itemIds, varianteIds, productoIds };
}

/** La dueña verifica el pago inicial: comprobante en revisión (3a) y validar_pago. */
export async function verificarAnticipo(jefa: UsuarioPrueba, p: PedidoPreventa): Promise<void> {
  await conComprobante(p.pagoId);
  const r = await rpcComoPersonal(jefa, "validar_pago", { p_pago_id: p.pagoId, aprobar: true });
  expect(r.error, r.error?.message).toBeNull();
}

/** Pedido creado y con el anticipo verificado (preventa_anticipo, o pagado si no hay preventa). */
export async function preventaVerificada(
  jefa: UsuarioPrueba,
  renglones: RenglonPrueba[],
  opts: { clienta?: UsuarioPrueba } = {},
): Promise<PedidoPreventa> {
  const p = await crearPreventa(renglones, opts);
  await verificarAnticipo(jefa, p);
  return p;
}

export interface RenglonLeido {
  id: string;
  es_preventa: boolean;
  cantidad: number;
  anticipo: number;
  saldo: number;
  piezas_apartadas: number;
  llegada_registrada_en: Date | null;
  cancelado_en: Date | null;
  cancelacion_causa: string | null;
  retraso_ofrecido_en: Date | null;
}

/** Renglones del pedido en el orden de `p.itemIds`. */
export async function renglonesDe(p: PedidoPreventa): Promise<RenglonLeido[]> {
  const filas = await sql<RenglonLeido & Fila>(
    `select id, es_preventa, cantidad, anticipo_monto::float8 as anticipo,
            saldo_monto::float8 as saldo, piezas_apartadas, llegada_registrada_en,
            cancelado_en, cancelacion_causa, retraso_ofrecido_en
       from public.pedido_items where pedido_id = $1`,
    [p.id],
  );
  return p.itemIds.map((id) => filas.find((f) => f.id === id)!);
}

/** Pagos de un concepto, del más nuevo al más viejo, con montos como número. */
export async function pagosDe(pedidoId: string, concepto: string): Promise<Fila[]> {
  return sql(
    `select id, monto::float8 as monto, estado::text as estado, vence_en, cerrado_en, cerrado_motivo
       from public.pagos where pedido_id = $1 and concepto = $2 order by creado_en desc, id`,
    [pedidoId, concepto],
  );
}

/** Último pago de saldo del pedido (cualquier estado), o null. */
export async function pagoSaldo(pedidoId: string): Promise<Fila | null> {
  return (await pagosDe(pedidoId, "saldo"))[0] ?? null;
}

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

/** Dentro de `revertido`: lo que sigue corre con la sesión de `userId` (auth.uid()). */
export async function comoSesion(c: Client, userId: string): Promise<void> {
  await c.query("select set_config('request.jwt.claims', $1, true)", [
    JSON.stringify({ sub: userId, role: "authenticated" }),
  ]);
}

/** Fecha en hora del Centro desplazada `dias` (negativo = pasado), `AAAA-MM-DD`. */
export function fechaCentro(dias = 0): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" }).format(
    new Date(Date.now() + dias * 86_400_000),
  );
}

/** Pone la llegada prometida de esos renglones `dias` antes de hoy (hora del Centro). */
export async function atrasar(itemIds: string[], dias: number): Promise<void> {
  await sql("update public.pedido_items set llegada_prometida = $2::date where id = any ($1::uuid[])", [
    itemIds,
    fechaCentro(-dias),
  ]);
}

/**
 * Solo para la Tarea 2 (antes de que exista registrar_llegada): aparta todo lo
 * de preventa, marca la lista y crea el pago de saldo como lo hará _paso_lista.
 */
export async function apartarPorSql(p: PedidoPreventa): Promise<string> {
  const [r] = await sql<{ pago: string }>(
    `with i as (
       update public.pedido_items set piezas_apartadas = cantidad, llegada_registrada_en = now()
        where pedido_id = $1 and es_preventa and cancelado_en is null
        returning variante_id, cantidad),
     inv as (
       update public.inventario v set stock_reservado = v.stock_reservado + s.n
         from (select variante_id, sum(cantidad)::int as n from i group by variante_id) s
        where v.variante_id = s.variante_id
        returning 1),
     pe as (update public.pedidos set preventa_lista_en = now() where id = $1 returning 1)
     insert into public.pagos (pedido_id, tipo, monto, estado, concepto, vence_en)
     select $1, 'transferencia_manual', sum(saldo_monto), 'pendiente', 'saldo',
            public._fin_de_dia(now() + interval '7 days')
       from public.pedido_items where pedido_id = $1 and es_preventa and cancelado_en is null
     returning id as pago`,
    [p.id],
  );
  return r.pago;
}

/** EXECUTE de una función (firma con tipos, p. ej. 'public.registrar_llegada(uuid, uuid[])'). */
export async function permisos(
  firma: string,
): Promise<{ anon: boolean; authenticated: boolean; service_role: boolean }> {
  const [r] = await sql<{ anon: boolean; authenticated: boolean; service_role: boolean }>(
    `select has_function_privilege('anon', $1, 'execute') as anon,
            has_function_privilege('authenticated', $1, 'execute') as authenticated,
            has_function_privilege('service_role', $1, 'execute') as service_role`,
    [firma],
  );
  return r;
}
