/**
 * Ayudantes de las pruebas del chat (0053; contrato 5.12 y D23).
 *
 * - Siembran como `postgres`: con `c`, dentro de esa transacción; sin `c`, con su propia
 *   conexión, que se comete (la borra `limpiarPorMarca`, que conoce las tablas del chat). No
 *   pasan por las funciones: no mueven marcas ni encolan avisos.
 * - Las fotos de verdad se suben al depósito `mensajes` con el service role y se anotan para
 *   `borrarFotosChatDePrueba`: un objeto de Storage no se borra con SQL (lo impide el disparador
 *   `protect_objects_delete` de `storage.objects`).
 * - Las lecturas usan `to_jsonb`: así llegan como las da PostgREST (bigint como número y fechas
 *   como texto), con la forma de `Database`.
 * - Las tareas 2, 3 y 4 de la Parte 1 agregan sus ayudantes al final.
 */
import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { Client } from "pg";
import type { Database } from "@/types/supabase";
import { admin, type UsuarioPrueba } from "./clientes";
import { comoPostgres, comoServicio, comoUsuario, consultaPg } from "./pedido-confiable";

type Tablas = Database["public"]["Tables"];

// P1·T1
export type MimeFoto = "image/jpeg" | "image/png" | "image/webp";

/** Los primeros bytes de cada tipo: los que revisa `firmaCoincide` (src/lib/archivos/firma-archivo.ts). */
const FIRMA: Record<MimeFoto, number[]> = {
  "image/jpeg": [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10],
  "image/png": [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  "image/webp": [0x52, 0x49, 0x46, 0x46, 0x04, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50],
};

/** La extensión que pone la base en la ruta (autorizar_foto_*). */
const EXTENSION: Record<MimeFoto, "jpg" | "png" | "webp"> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

const rutasSubidas: string[] = [];

async function filas<T>(texto: string, params: unknown[], c?: Client): Promise<T[]> {
  return c ? ((await c.query(texto, params)).rows as T[]) : consultaPg<T>(texto, params);
}

/** Bytes que pasan firmaCoincide para ese tipo, más 16 al azar: cada llamada da otro sha256. */
export function bytesFoto(mime: MimeFoto = "image/jpeg"): Buffer {
  return Buffer.concat([Buffer.from(FIRMA[mime]), randomBytes(16)]);
}

/** Sube `bytes` a `ruta` del depósito `mensajes` con el service role y la anota para borrarla. */
export async function subirAlDeposito(ruta: string, bytes: Buffer, mime: string): Promise<void> {
  const { error } = await admin().storage.from("mensajes").upload(ruta, bytes, { contentType: mime, upsert: false });
  if (error) throw new Error(`subirAlDeposito ${ruta}: ${error.message}`);
  rutasSubidas.push(ruta);
}

export async function sembrarConversacion(
  o: { clienteId?: string; pedidoId?: string; creadaEn?: Date },
  c?: Client,
): Promise<string> {
  const [f] = await filas<{ id: string }>(
    `insert into public.conversaciones (cliente_id, pedido_id, creada_en)
     values ($1, $2, coalesce($3::timestamptz, now()))
     returning id`,
    [o.clienteId ?? null, o.pedidoId ?? null, o.creadaEn ?? null],
    c,
  );
  return f.id;
}

/** Solo la fila (no mueve marcas ni encola avisos). */
export async function sembrarMensaje(
  o: {
    conversacionId: string;
    autor: "clienta" | "tienda";
    texto?: string;
    personalId?: string | null;
    pedidoId?: string | null;
    accesoId?: string | null;
    creadoEn?: Date;
  },
  c?: Client,
): Promise<number> {
  const [f] = await filas<{ id: string }>(
    `insert into public.mensajes (conversacion_id, autor, texto, personal_id, pedido_id, acceso_id, creado_en)
     values ($1, $2, $3, $4, $5, $6, coalesce($7::timestamptz, now()))
     returning id`,
    [
      o.conversacionId,
      o.autor,
      o.texto ?? "Mensaje de prueba",
      o.personalId ?? null,
      o.pedidoId ?? null,
      o.accesoId ?? null,
      o.creadoEn ?? null,
    ],
    c,
  );
  return Number(f.id);
}

/**
 * Solo la fila, sin archivo en el depósito. `confirmada` pone un sha256 y un tamaño reales; sin
 * decirlo, una foto con `mensajeId` nace confirmada (el CHECK no deja mandar una sin confirmar) y
 * una sin `mensajeId` nace solo autorizada (sha256 nulo y 5 MB).
 */
export async function sembrarFoto(
  o: {
    conversacionId: string;
    mensajeId?: number | null;
    subidaPor?: "clienta" | "tienda";
    confirmada?: boolean;
    subidaEn?: Date;
    mime?: MimeFoto;
  },
  c?: Client,
): Promise<{ id: string; ruta: string }> {
  const mime = o.mime ?? "image/jpeg";
  const ruta = `${o.conversacionId}/${randomUUID()}.${EXTENSION[mime]}`;
  const confirmada = o.confirmada ?? o.mensajeId != null;
  const bytes = bytesFoto(mime);
  const [f] = await filas<{ id: string }>(
    `insert into public.mensajes_fotos
       (conversacion_id, mensaje_id, ruta, sha256, mime, tamano_bytes, subida_por, subida_en)
     values ($1, $2, $3, $4, $5, $6, $7, coalesce($8::timestamptz, now()))
     returning id`,
    [
      o.conversacionId,
      o.mensajeId ?? null,
      ruta,
      confirmada ? createHash("sha256").update(bytes).digest("hex") : null,
      mime,
      confirmada ? bytes.length : 5242880,
      o.subidaPor ?? "clienta",
      o.subidaEn ?? null,
    ],
    c,
  );
  return { id: f.id, ruta };
}

export interface MarcasConversacion {
  estado?: "abierta" | "resuelta";
  esperando_desde?: Date | null;
  tienda_leyo_hasta?: number;
  clienta_leyo_hasta?: number;
  tienda_sin_leer_desde?: Date | null;
  clienta_sin_leer_desde?: Date | null;
  ultimo_mensaje_en?: Date | null;
  ultimo_autor?: "clienta" | "tienda" | null;
}

const COLUMNAS_MARCAS = [
  "estado",
  "esperando_desde",
  "tienda_leyo_hasta",
  "clienta_leyo_hasta",
  "tienda_sin_leer_desde",
  "clienta_sin_leer_desde",
  "ultimo_mensaje_en",
  "ultimo_autor",
] as const satisfies readonly (keyof MarcasConversacion)[];

/** Pone las marcas que lleguen (las demás no cambian). */
export async function fijarMarcas(id: string, marcas: MarcasConversacion, c?: Client): Promise<void> {
  const columnas = COLUMNAS_MARCAS.filter((k) => k in marcas);
  if (columnas.length === 0) return;
  const sets = columnas.map((k, i) => `${k} = $${i + 2}`).join(", ");
  await filas(
    `update public.conversaciones set ${sets} where id = $1`,
    [id, ...columnas.map((k) => marcas[k] ?? null)],
    c,
  );
}

export async function conversacion(id: string, c?: Client): Promise<Tablas["conversaciones"]["Row"] | null> {
  const [f] = await filas<{ fila: Tablas["conversaciones"]["Row"] }>(
    "select to_jsonb(cv) as fila from public.conversaciones cv where cv.id = $1",
    [id],
    c,
  );
  return f?.fila ?? null;
}

export async function mensajesDe(conversacionId: string, c?: Client): Promise<Tablas["mensajes"]["Row"][]> {
  const r = await filas<{ fila: Tablas["mensajes"]["Row"] }>(
    "select to_jsonb(m) as fila from public.mensajes m where m.conversacion_id = $1 order by m.id",
    [conversacionId],
    c,
  );
  return r.map((x) => x.fila);
}

/** Borra con la API de Storage, en tandas de 100, lo subido por estos ayudantes y `otras`. */
export async function borrarFotosChatDePrueba(otras: string[] = []): Promise<void> {
  const rutas = [...rutasSubidas.splice(0), ...otras];
  for (let i = 0; i < rutas.length; i += 100) {
    await admin().storage.from("mensajes").remove(rutas.slice(i, i + 100));
  }
}

// P1·T2
/** Los avisos con `datos->>'conversacion_id'` igual a esa conversación, por `id`. */
export async function avisosChat(conversacionId: string, c?: Client): Promise<Tablas["avisos"]["Row"][]> {
  const r = await filas<{ fila: Tablas["avisos"]["Row"] }>(
    "select to_jsonb(a) as fila from public.avisos a where a.datos->>'conversacion_id' = $1 order by a.id",
    [conversacionId],
    c,
  );
  return r.map((x) => x.fila);
}

/** Enciende la tienda dentro de la transacción `c`: se deshace con ella (G6). */
export async function encenderEn(c: Client): Promise<void> {
  await c.query(
    "update public.configuracion set valor = jsonb_set(valor, '{activo}', 'true') where clave = 'pedido_confiable'",
  );
}

/** Quién llama en `rpcEn`: postgres, el service role (la tienda web) o una usuaria con sesión. */
export type QuienLlama = "postgres" | "servidor" | { userId: string };

/**
 * Llama `public.<fn>(arg => valor, …)` dentro de la transacción `c`, como `quien`, en un savepoint:
 * un error no tumba la transacción. Regresa el resultado o el mensaje del error. Los `bigint` que
 * regresa una función llegan como texto (pg); los de un `jsonb`, como número.
 */
export async function rpcEn<T = unknown>(
  c: Client,
  quien: QuienLlama,
  fn: string,
  args: Record<string, unknown>,
): Promise<{ data: T | null; error: string | null }> {
  const nombres = Object.keys(args);
  for (const n of [fn, ...nombres]) {
    if (!/^[a-z_][a-z0-9_]*$/.test(n)) throw new Error(`rpcEn: nombre inválido «${n}»`);
  }
  await c.query("savepoint rpc_en");
  try {
    if (quien === "servidor") await comoServicio(c);
    else if (quien !== "postgres") await comoUsuario(c, quien.userId);
    const r = await c.query<{ r: T }>(
      `select public.${fn}(${nombres.map((n, i) => `${n} => $${i + 1}`).join(", ")}) as r`,
      nombres.map((n) => args[n]),
    );
    await comoPostgres(c);
    await c.query("release savepoint rpc_en");
    return { data: r.rows[0].r, error: null };
  } catch (e) {
    await c.query("rollback to savepoint rpc_en");
    await comoPostgres(c);
    return { data: null, error: (e as Error).message };
  }
}

// P1·T3
export function accesoChat(o: { numero: string | null; token?: string | null; authUid?: string | null }): {
  p_numero: string | null;
  p_token: string | null;
  p_auth_uid: string | null;
} {
  return { p_numero: o.numero, p_token: o.token ?? null, p_auth_uid: o.authUid ?? null };
}

type RpcSinTipos = {
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message: string } | null }>;
};

/** `fn` dentro de `c` (con `rpcEn`) o, sin `c`, por la API con `sb`. Un error de Postgres lanza. */
async function llamarChat<T>(
  c: Client | undefined,
  quien: QuienLlama,
  sb: unknown,
  fn: string,
  args: Record<string, unknown>,
): Promise<T> {
  if (c) {
    const r = await rpcEn<T>(c, quien, fn, args);
    if (r.error) throw new Error(`${fn}: ${r.error}`);
    return r.data as T;
  }
  const r = await (sb as RpcSinTipos).rpc(fn, args);
  if (r.error) throw new Error(`${fn}: ${r.error.message}`);
  return r.data as T;
}

/**
 * autorizar_foto_clienta → sube con el service role → registrar_foto_clienta. Con `c`, las dos
 * funciones corren en esa transacción (la tienda encendida con `encenderEn`) y solo el archivo
 * queda fuera de ella; sin `c`, van por la API del service role. El archivo se anota para
 * `borrarFotosChatDePrueba`.
 */
export async function subirFotoClienta(
  o: {
    numero: string | null;
    token?: string | null;
    authUid?: string | null;
    mime?: MimeFoto;
    bytes?: Buffer;
  },
  c?: Client,
): Promise<{ fotoId: string; ruta: string; sha256: string }> {
  const mime = o.mime ?? "image/jpeg";
  const bytes = o.bytes ?? bytesFoto(mime);
  const acceso = accesoChat(o);
  const a = await llamarChat<{ ok: boolean; ruta?: string; error?: string }>(
    c,
    "servidor",
    admin(),
    "autorizar_foto_clienta",
    { ...acceso, p_mime: mime, p_tamano: bytes.length },
  );
  if (!a.ok || !a.ruta) throw new Error(`autorizar_foto_clienta: ${a.error}`);
  await subirAlDeposito(a.ruta, bytes, mime);
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const r = await llamarChat<{ ok: boolean; foto_id?: string; error?: string }>(
    c,
    "servidor",
    admin(),
    "registrar_foto_clienta",
    { ...acceso, p_ruta: a.ruta, p_sha256: sha256 },
  );
  if (!r.ok || !r.foto_id) throw new Error(`registrar_foto_clienta: ${r.error}`);
  return { fotoId: r.foto_id, ruta: a.ruta, sha256 };
}

// P1·T4
/**
 * autorizar_foto_panel y registrar_foto_panel con la sesión de `personal`; sube con el service
 * role. Con `c`, las dos corren en esa transacción como `personal` (la tienda encendida con
 * `encenderEn`); sin `c`, por la API con `personal.sb`.
 */
export async function subirFotoPanel(
  o: {
    personal: UsuarioPrueba;
    conversacionId: string;
    mime?: MimeFoto;
    bytes?: Buffer;
  },
  c?: Client,
): Promise<{ fotoId: string; ruta: string; sha256: string }> {
  const mime = o.mime ?? "image/jpeg";
  const bytes = o.bytes ?? bytesFoto(mime);
  const quien: QuienLlama = { userId: o.personal.userId };
  const ruta = await llamarChat<string>(c, quien, o.personal.sb, "autorizar_foto_panel", {
    p_conversacion_id: o.conversacionId,
    p_mime: mime,
    p_tamano: bytes.length,
  });
  await subirAlDeposito(ruta, bytes, mime);
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const fotoId = await llamarChat<string>(c, quien, o.personal.sb, "registrar_foto_panel", {
    p_conversacion_id: o.conversacionId,
    p_ruta: ruta,
    p_sha256: sha256,
  });
  return { fotoId, ruta, sha256 };
}
