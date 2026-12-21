/**
 * Helpers de las pruebas de la fase 3 · «Pedido confiable» (spec §12; mapa §3.5).
 *
 * - Conexión directa como `postgres` (`pg`) para lo que PostgREST no deja hacer:
 *   helpers internos [C], transacciones que se deshacen y cambios a datos
 *   globales (configuración, días inhábiles, términos). Las suites corren en
 *   paralelo sobre la misma base: lo global SIEMPRE va en `enTransaccion`.
 * - Lo que se comete lleva la MARCA y lo borra `limpiarTodo()`.
 *
 * 3c agrega al final de este archivo sus helpers (`tokenDe`,
 * `subirComprobanteDePrueba`…); aquí no se definen.
 */
import { createHash, randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Client } from "pg";
import { admin, type UsuarioPrueba } from "./clientes";
import { crearPedidoComoTienda } from "./crear-pedido";
import { MARCA } from "./entorno";
import { DB_URL } from "./limpieza";
import { crearVariante, payloadPedido } from "./siembra";

/** Consulta con su propia conexión como `postgres` (se comete). */
export async function consultaPg<T = Record<string, unknown>>(
  texto: string,
  params: unknown[] = [],
): Promise<T[]> {
  const c = new Client({ connectionString: DB_URL });
  await c.connect();
  try {
    return (await c.query(texto, params)).rows as T[];
  } finally {
    await c.end();
  }
}

/** Corre `fn` dentro de una transacción como `postgres` y la deshace SIEMPRE. */
export async function enTransaccion<T>(fn: (c: Client) => Promise<T>): Promise<T> {
  const c = new Client({ connectionString: DB_URL });
  await c.connect();
  try {
    await c.query("begin");
    return await fn(c);
  } finally {
    try {
      await c.query("rollback");
    } finally {
      await c.end();
    }
  }
}

/**
 * Ejecuta `texto` dentro de un savepoint: devuelve el mensaje de error, o null
 * si pasó. Así una transacción de prueba sigue viva después de un error.
 */
export async function errorSql(
  c: Client,
  texto: string,
  params: unknown[] = [],
): Promise<string | null> {
  await c.query("savepoint intento");
  try {
    await c.query(texto, params);
    await c.query("release savepoint intento");
    return null;
  } catch (e) {
    await c.query("rollback to savepoint intento");
    return (e as Error).message;
  }
}

/** Dentro de la transacción, las consultas siguientes corren como esa usuaria (authenticated). */
export async function comoUsuario(c: Client, userId: string): Promise<void> {
  await c.query("select set_config('request.jwt.claims', $1, true)", [
    JSON.stringify({ sub: userId, role: "authenticated", aal: "aal1" }),
  ]);
  await c.query("set local role authenticated");
}

/** Dentro de la transacción, las consultas siguientes corren como service_role. */
export async function comoServicio(c: Client): Promise<void> {
  await c.query("select set_config('request.jwt.claims', $1, true)", [
    JSON.stringify({ role: "service_role" }),
  ]);
  await c.query("set local role service_role");
}

/** Regresa a `postgres` sin claims. */
export async function comoPostgres(c: Client): Promise<void> {
  await c.query("reset role");
  await c.query("select set_config('request.jwt.claims', '', true)");
}

export interface PedidoPrueba {
  id: string;
  numero: string;
  /** El primer pago del pedido (el inicial). */
  pagoId: string;
  varianteId: string;
  productoId: string;
}

/**
 * Crea un pedido real con `crear_pedido` como la tienda web: service role y, con `cliente`, su
 * `auth_uid` (B7 T2: con la tienda encendida anon y authenticated ya no la ejecutan).
 * Con `preventa`, el producto lleva fecha estimada a 120 días: la exige
 * `crear_pedido` desde 3b (PREVENTA_SIN_FECHA) y no estorba antes.
 */
export async function crearPedidoPrueba(
  opts: {
    metodo?: "transferencia_manual" | "contra_entrega";
    cliente?: UsuarioPrueba;
    preventa?: boolean;
    precio?: number;
    cantidad?: number;
    stock?: number;
  } = {},
): Promise<PedidoPrueba> {
  const v = await crearVariante({
    precio: opts.precio ?? 300,
    stock: opts.stock ?? (opts.preventa ? 0 : 5),
    esPreventa: opts.preventa ?? false,
  });
  if (opts.preventa) {
    const fecha = new Date(Date.now() + 120 * 86_400_000).toISOString().slice(0, 10);
    const { error } = await admin()
      .from("productos")
      .update({ fecha_estimada_llegada: fecha })
      .eq("id", v.productoId);
    if (error) throw new Error(`crearPedidoPrueba fecha: ${error.message}`);
  }
  const r = await crearPedidoComoTienda(
    payloadPedido([{ variante_id: v.varianteId, cantidad: opts.cantidad ?? 1 }], {
      metodo: opts.metodo ?? "transferencia_manual",
      email: opts.cliente?.email,
      cp: "39300",
    }),
    opts.cliente?.sb,
  );
  if (r.error) throw new Error(`crear_pedido: ${r.error.message}`);
  const numero = (r.data as { numero: string }).numero;
  const [p] = await consultaPg<{ id: string; pago_id: string }>(
    `select pe.id,
            (select g.id from public.pagos g where g.pedido_id = pe.id order by g.creado_en, g.id limit 1) as pago_id
       from public.pedidos pe where pe.numero = $1`,
    [numero],
  );
  return { id: p.id, numero, pagoId: p.pago_id, varianteId: v.varianteId, productoId: v.productoId };
}

let nComprobante = 0;

/**
 * Comprobante de PANEL en revisión sobre `pagoId`, insertado con service role.
 * `trg_pagos_guarda` (0036) exige uno para aprobar una transferencia con monto
 * > 0. Devuelve el id del comprobante.
 */
export async function conComprobante(pagoId: string): Promise<string> {
  const { data, error } = await admin()
    .from("comprobantes")
    .insert({
      pago_id: pagoId,
      archivo_url: `${MARCA}/panel/${pagoId}-${nComprobante++}.png`,
      origen: "panel",
      nota: "Comprobante de prueba (conComprobante)",
    })
    .select("id")
    .single();
  if (error || !data) throw new Error(`conComprobante: ${error?.message}`);
  return data.id as string;
}

/** Deja el plazo del pago vencido hace `horasAtras` horas (`pagos.vence_en`). */
export async function vencerPago(pagoId: string, horasAtras = 1): Promise<void> {
  const { error } = await admin()
    .from("pagos")
    .update({ vence_en: new Date(Date.now() - horasAtras * 3_600_000).toISOString() })
    .eq("id", pagoId);
  if (error) throw new Error(`vencerPago: ${error.message}`);
}

/**
 * Corre `liberar_reservas_vencidas()` hasta que estos pedidos queden cancelados (hasta ~3 s).
 * Otras suites la corren en paralelo sobre la misma base: si su transacción tiene bloqueado
 * uno de estos pedidos sin confirmar, esta corrida lo salta (SKIP LOCKED) y leerlo justo
 * después lo da sin cancelar (corrida de cierre de B7-bis: «cancelado por plazo» de
 * mi-pedido). No afirma nada: si alguno sigue sin cancelar, lo dice la prueba que lo pidió.
 */
export async function vencerHastaCancelar(...pedidoIds: string[]): Promise<void> {
  for (let i = 0; i < 15; i++) {
    await consultaPg("select public.liberar_reservas_vencidas()");
    const [f] = await consultaPg<{ vivos: number }>(
      "select count(*)::int as vivos from public.pedidos where id = any($1::uuid[]) and estado <> 'cancelado'",
      [pedidoIds],
    );
    if (f.vivos === 0) return;
    await new Promise((ok) => setTimeout(ok, 200));
  }
}

export interface AvisoDePrueba {
  tipo: string;
  para: string;
  clave_idem: string | null;
  datos: Record<string, unknown>;
  descartado_en: string | null;
  ultimo_error: string | null;
}

/** Avisos encolados para un pedido, en orden de creación. */
export async function avisosDe(pedidoId: string): Promise<AvisoDePrueba[]> {
  return consultaPg<AvisoDePrueba>(
    `select tipo, para, clave_idem, datos, descartado_en, ultimo_error
       from public.avisos where pedido_id = $1 order by id`,
    [pedidoId],
  );
}

export interface Descuadre {
  variante_id: string;
  reservado: number;
  esperado: number;
}

/** I4 sobre esas variantes: vacío = cuadra (usa `_descuadre_reservas` de 0036). */
export async function reservasCuadran(varianteIds: string[]): Promise<Descuadre[]> {
  return consultaPg<Descuadre>("select * from public._descuadre_reservas($1::uuid[])", [varianteIds]);
}

export interface Bolsa {
  r: number;
  s: number;
  kp: number;
  ks: number;
  sr: number;
  bp: number;
  bs: number;
  /** Σ (monto_transferir − monto_bonificacion) de las compensaciones transferidas. */
  transferido: number;
  /** I7: kp ≤ r, ks + sr ≤ s y transferido ≤ kp. */
  ok: boolean;
}

/** La bolsa del pedido (§9.6) y si cumple I7. */
export async function bolsaCuadra(pedidoId: string): Promise<Bolsa> {
  const [b] = await consultaPg<Record<string, string>>(
    `select b.*,
            coalesce((select sum(c.monto_transferir - c.monto_bonificacion) from public.compensaciones c
                       where c.pedido_id = $1 and c.estado = 'transferido'), 0) as transferido
       from public._bolsa($1) b`,
    [pedidoId],
  );
  const n = (k: string) => Number(b[k]);
  return {
    r: n("r"),
    s: n("s"),
    kp: n("kp"),
    ks: n("ks"),
    sr: n("sr"),
    bp: n("bp"),
    bs: n("bs"),
    transferido: n("transferido"),
    ok: n("kp") <= n("r") && n("ks") + n("sr") <= n("s") && n("transferido") <= n("kp"),
  };
}

/**
 * Reproduce un rechazo de transferencia del sistema ANTERIOR a 0036
 * (`validar_pago(false)` de 0034): libera la reserva de contado, deja el pago
 * `rechazado` y regresa el pedido a `pendiente_pago` si no estaba cancelado.
 * Desde 0036 la BD ya no lo permite (RECHAZO_SOLO_POR_COMPROBANTE), pero esos
 * datos siguen en producción y las reglas viejas deben respetarlos. Usa
 * `session_replication_role = replica` para saltarse los triggers.
 */
export async function rechazoDeLegado(pagoId: string): Promise<void> {
  const c = new Client({ connectionString: DB_URL });
  await c.connect();
  try {
    await c.query("begin");
    await c.query("set local session_replication_role = replica");
    await c.query(
      `update public.inventario i
          set stock_reservado = greatest(0, i.stock_reservado - x.c), actualizado_en = now()
         from (select pi.variante_id, sum(pi.cantidad)::int as c
                 from public.pedido_items pi join public.pagos g on g.pedido_id = pi.pedido_id
                where g.id = $1 and not pi.es_preventa and pi.variante_id is not null
                group by pi.variante_id) x
        where i.variante_id = x.variante_id`,
      [pagoId],
    );
    await c.query("update public.pagos set estado = 'rechazado' where id = $1", [pagoId]);
    await c.query(
      `update public.pedidos set estado = 'pendiente_pago'
        where id = (select pedido_id from public.pagos where id = $1) and estado <> 'cancelado'`,
      [pagoId],
    );
    await c.query("commit");
  } catch (e) {
    await c.query("rollback");
    throw e;
  } finally {
    await c.end();
  }
}

// ── 3c · acceso y subida ────────────────────────────────────────────────────

export interface PedidoConToken {
  id: string;
  numero: string;
  email: string;
  pagoId: string;
  /** Token del checkout (`crear_pedido` lo devuelve desde 3b). */
  token: string;
}

/** Llama una RPC de servidor con service role, como lo hará la tienda web. */
export async function rpcServidor<T = Record<string, unknown>>(
  fn: string,
  args: Record<string, unknown>,
): Promise<T> {
  const r = await admin().rpc(fn, args);
  if (r.error) throw new Error(`${fn}: ${r.error.message}`);
  return r.data as T;
}

/** Tipos de los avisos encolados para un pedido (con la tienda apagada llegan descartados). */
export async function tiposDeAviso(pedidoId: string): Promise<string[]> {
  const { data, error } = await admin()
    .from("avisos")
    .select("tipo")
    .eq("pedido_id", pedidoId);
  if (error) throw new Error(`tiposDeAviso: ${error.message}`);
  return (data ?? []).map((a) => a.tipo as string);
}

/**
 * Crea un pedido por la vía del checkout (`crear_pedido`) y devuelve su id, su
 * pago vigente y el token del enlace. `tipo` arma renglones de existencia y/o de
 * preventa (con fecha estimada a un año, que 3b exige).
 */
export async function pedidoConToken(
  opts: {
    tipo?: "contado" | "preventa" | "mixto";
    metodo?: "transferencia_manual" | "contra_entrega";
    sb?: SupabaseClient;
  } = {},
): Promise<PedidoConToken> {
  const tipo = opts.tipo ?? "contado";
  const items: { variante_id: string; cantidad: number }[] = [];
  if (tipo !== "preventa") {
    const v = await crearVariante({ precio: 300, stock: 5 });
    items.push({ variante_id: v.varianteId, cantidad: 1 });
  }
  if (tipo !== "contado") {
    const v = await crearVariante({ precio: 400, stock: 0, esPreventa: true });
    const fecha = new Date(Date.now() + 365 * 86_400_000).toISOString().slice(0, 10);
    const { error } = await admin()
      .from("productos")
      .update({ fecha_estimada_llegada: fecha })
      .eq("id", v.productoId);
    if (error) throw new Error(`pedidoConToken fecha: ${error.message}`);
    items.push({ variante_id: v.varianteId, cantidad: 1 });
  }
  // Como la tienda (B7 T2): service role y, con `sb` de una clienta, su auth_uid.
  const r = await crearPedidoComoTienda(
    payloadPedido(items, {
      metodo: opts.metodo ?? "transferencia_manual",
      cp: "39300",
    }),
    opts.sb,
  );
  if (r.error) throw new Error(`pedidoConToken crear_pedido: ${r.error.message}`);
  const d = r.data as { numero: string; token?: string };
  if (!d.token?.startsWith("skp_")) {
    throw new Error("crear_pedido no devolvió el token del checkout (¿falta 3b?)");
  }
  const a = admin();
  const { data: p, error: ep } = await a
    .from("pedidos")
    .select("id, email")
    .eq("numero", d.numero)
    .single();
  if (ep || !p) throw new Error(`pedidoConToken pedido: ${ep?.message}`);
  const { data: pago, error: eg } = await a
    .from("pagos")
    .select("id")
    .eq("pedido_id", p.id)
    .order("creado_en", { ascending: false })
    .limit(1)
    .single();
  if (eg || !pago) throw new Error(`pedidoConToken pago: ${eg?.message}`);
  return { id: p.id, numero: d.numero, email: p.email, pagoId: pago.id, token: d.token };
}

/** Emite un enlace nuevo del pedido (origen `panel`) y devuelve el token en claro. */
export async function tokenDe(pedidoId: string): Promise<string> {
  const filas = await consultaPg<{ token: string }>(
    "select public._emitir_acceso($1, 'panel') as token",
    [pedidoId],
  );
  return filas[0].token;
}

/** Bytes iniciales válidos por tipo (la tienda web compara la firma con el MIME). */
const FIRMAS = {
  "image/png": { ext: "png", bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  "image/jpeg": { ext: "jpg", bytes: [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10] },
  "image/webp": {
    ext: "webp",
    bytes: [0x52, 0x49, 0x46, 0x46, 0x04, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50],
  },
  "application/pdf": { ext: "pdf", bytes: [0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34] },
} as const;
export type MimeComprobante = keyof typeof FIRMAS;

const rutasSubidas: string[] = [];

/**
 * Sube un archivo al bucket `comprobantes` como lo hace la URL firmada (service
 * role) o, con `cliente`, como la clienta con sesión (vía vieja). Por defecto en
 * `pedidos/<pedido>/<pago>/<uuid>.<ext>`. Cada archivo lleva bytes únicos para
 * que su sha256 no se repita. Devuelve la ruta y el sha256.
 */
export async function subirComprobanteDePrueba(opts: {
  pedidoId: string;
  pagoId: string;
  mime?: MimeComprobante;
  ruta?: string;
  cliente?: SupabaseClient;
}): Promise<{ ruta: string; sha256: string; mime: MimeComprobante; tamano: number }> {
  const mime = opts.mime ?? "image/png";
  const f = FIRMAS[mime];
  const cuerpo = Buffer.concat([Buffer.from(f.bytes), Buffer.from(randomUUID())]);
  const ruta = opts.ruta ?? `pedidos/${opts.pedidoId}/${opts.pagoId}/${randomUUID()}.${f.ext}`;
  const { error } = await (opts.cliente ?? admin())
    .storage.from("comprobantes")
    .upload(ruta, cuerpo, { contentType: mime, upsert: false });
  if (error) throw new Error(`subirComprobanteDePrueba: ${error.message}`);
  rutasSubidas.push(ruta);
  return {
    ruta,
    sha256: createHash("sha256").update(cuerpo).digest("hex"),
    mime,
    tamano: cuerpo.length,
  };
}

/**
 * Borra por la API de Storage lo que subió este archivo de pruebas (el SQL directo está bloqueado).
 * `otras`: rutas que subió el navegador en un e2e, que este archivo no anotó.
 */
export async function borrarSubidasDePrueba(otras: string[] = []): Promise<void> {
  const rutas = [...rutasSubidas.splice(0), ...otras];
  for (let i = 0; i < rutas.length; i += 100) {
    await admin().storage.from("comprobantes").remove(rutas.slice(i, i + 100));
  }
}

/**
 * Llama una RPC como la sesión de `usuario`, pero desde `postgres` y con sus claims.
 * Desde la 0037, authenticated ya no ejecuta validar_pago, validar_pago_saldo,
 * cancelar_pedido ni registrar_pago_efectivo: el panel llega a ellas por sus
 * envoltorios con rol. Las pruebas que revisan su lógica interna las llaman así;
 * adentro, es_admin() sigue mirando auth.uid(). Devuelve la forma de `sb.rpc`.
 */
export async function rpcComoPersonal(
  usuario: { userId: string },
  fn: string,
  args: Record<string, unknown>,
): Promise<{ data: unknown; error: { message: string } | null }> {
  const nombres = Object.keys(args);
  for (const n of [fn, ...nombres]) {
    if (!/^[a-z_][a-z0-9_]*$/.test(n)) throw new Error(`rpcComoPersonal: nombre inválido «${n}»`);
  }
  const c = new Client({ connectionString: DB_URL });
  await c.connect();
  try {
    await c.query("select set_config('request.jwt.claims', $1, false)", [
      JSON.stringify({ sub: usuario.userId, role: "authenticated", aal: "aal1" }),
    ]);
    const lista = nombres.map((n, i) => `${n} => $${i + 1}`).join(", ");
    const r = await c.query<{ r: unknown }>(
      `select public.${fn}(${lista}) as r`,
      nombres.map((n) => args[n]),
    );
    return { data: r.rows[0].r, error: null };
  } catch (e) {
    return { data: null, error: { message: (e as Error).message } };
  } finally {
    await c.end();
  }
}
