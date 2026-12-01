/**
 * Helpers SQL de la fase 3f (bandeja de avisos). Siembran pedidos, pagos y
 * avisos con una conexión directa como `postgres` (no pasan por las RPC) para
 * fijar el estado exacto que cada prueba necesita.
 *
 * Casi todas las pruebas de 3f corren dentro de `begin … rollback` en el mismo
 * cliente: así pueden encender `pedido_confiable.activo` sin afectar a las
 * demás suites que corren en paralelo contra la misma base local, y no dejan
 * basura. Lo que sí se confirma (pruebas por REST) lleva la MARCA en el correo.
 */
import { Client } from "pg";
import { MARCA } from "./entorno";
import { DB_URL } from "./limpieza";

export async function conectar(): Promise<Client> {
  const c = new Client({ connectionString: DB_URL });
  await c.connect();
  return c;
}

/** Enciende o apaga `pedido_confiable.activo` (úsalo dentro de una transacción). */
export async function fijarActivo(c: Client, activo: boolean): Promise<void> {
  await fijarConfig(c, "pedido_confiable", "activo", activo);
}

/** `configuracion[clave].valor[ruta] = valor` (una sola ruta de primer nivel). */
export async function fijarConfig(
  c: Client,
  clave: string,
  ruta: string,
  valor: unknown,
): Promise<void> {
  await c.query(
    `update public.configuracion
        set valor = jsonb_set(coalesce(valor, '{}'::jsonb), array[$2], $3::jsonb)
      where clave = $1`,
    [clave, ruta, JSON.stringify(valor)],
  );
}

let n = 0;

export interface RenglonSql {
  preventa?: boolean;
  precio?: number;
  cantidad?: number;
  /** Saldo pendiente del renglón de preventa (por omisión, la mitad). */
  saldo?: number;
  llegadaPrometida?: string | null;
}
export interface PagoSql {
  tipo?: string;
  monto?: number;
  concepto?: string;
  estado?: string;
  /** ISO; `null` = sin plazo. Por omisión, dentro de 48 h. */
  venceEn?: string | null;
}
export interface OpcionesPedido {
  estado?: string;
  metodo?: string;
  paqueteria?: string | null;
  renglones?: RenglonSql[];
  /** Por omisión, un pago inicial pendiente por el total. `[]` = sin pagos. */
  pagos?: PagoSql[];
}
export interface PedidoSql {
  id: string;
  numero: string;
  email: string;
  pagoIds: string[];
}

export async function sembrarPedido(
  c: Client,
  o: OpcionesPedido = {},
): Promise<PedidoSql> {
  const k = n++;
  const email = `${MARCA}-av${k}@saskesita.test`;
  const numero = `SK-${MARCA}-${k}`;
  const metodo = o.metodo ?? "transferencia_manual";
  const { rows } = await c.query<{ id: string }>(
    `insert into public.pedidos (numero, email, es_invitado, estado, subtotal, envio_costo, total,
                                 metodo_pago, paqueteria, direccion_envio)
     values ($1, $2, true, $3::public.estado_pedido, 500, 100, 600, $4::public.metodo_pago,
             $5::public.paqueteria,
             '{"calle":"Calle Secreta 1","colonia":"Centro","ciudad":"Acapulco","estado":"Guerrero","cp":"39300","nombre_destinatario":"QA"}')
     returning id`,
    [
      numero,
      email,
      o.estado ?? "pendiente_pago",
      metodo,
      o.paqueteria === undefined ? "estafeta" : o.paqueteria,
    ],
  );
  const id = rows[0].id;
  for (const r of o.renglones ?? [{}]) {
    const precio = r.precio ?? 500;
    const cantidad = r.cantidad ?? 1;
    const saldo = r.preventa ? (r.saldo ?? (precio * cantidad) / 2) : 0;
    await c.query(
      `insert into public.pedido_items (pedido_id, producto_nombre, precio_unitario, cantidad,
                                        es_preventa, anticipo_monto, saldo_monto, llegada_prometida)
       values ($1, $2, $3, $4, $5, $6, $7, $8::date)`,
      [
        id,
        `${MARCA} ${r.preventa ? "preventa" : "pieza"}`,
        precio,
        cantidad,
        r.preventa ?? false,
        r.preventa ? precio * cantidad - saldo : 0,
        saldo,
        r.llegadaPrometida ?? null,
      ],
    );
  }
  const pagoIds: string[] = [];
  for (const p of o.pagos ?? [{}]) {
    const res = await c.query<{ id: string }>(
      `insert into public.pagos (pedido_id, tipo, monto, concepto, estado, vence_en)
       values ($1, $2::public.metodo_pago, $3, $4, $5::public.estado_pago, $6::timestamptz)
       returning id`,
      [
        id,
        p.tipo ?? metodo,
        p.monto ?? 600,
        p.concepto ?? "completo",
        p.estado ?? "pendiente",
        p.venceEn === undefined
          ? new Date(Date.now() + 48 * 3600e3).toISOString()
          : p.venceEn,
      ],
    );
    pagoIds.push(res.rows[0].id);
  }
  return { id, numero, email, pagoIds };
}

export interface OpcionesAviso {
  pedidoId: string | null;
  tipo: string;
  para?: "clienta" | "tienda";
  datos?: Record<string, unknown>;
  clave?: string;
  /** ISO. Por omisión, dentro de 1 h. */
  caducaEn?: string;
  /** ISO. Por omisión, ahora. */
  enviarDesde?: string;
  enviadoEn?: string | null;
  creadoEn?: string;
}

/** Inserta un aviso pendiente sin pasar por `_encolar_aviso` (no lo descarta el corte). */
export async function insertarAviso(c: Client, o: OpcionesAviso): Promise<number> {
  const { rows } = await c.query<{ id: string }>(
    `insert into public.avisos (pedido_id, tipo, para, datos, clave_idem, caduca_en, enviar_desde, enviado_en, creado_en)
     values ($1, $2, $3, $4::jsonb, $5, $6::timestamptz, $7::timestamptz, $8::timestamptz, coalesce($9::timestamptz, now()))
     returning id`,
    [
      o.pedidoId,
      o.tipo,
      o.para ?? "clienta",
      JSON.stringify(o.datos ?? {}),
      o.clave ?? `${MARCA}:${o.tipo}:${n++}`,
      o.caducaEn ?? new Date(Date.now() + 3600e3).toISOString(),
      o.enviarDesde ?? new Date(Date.now() - 1000).toISOString(),
      o.enviadoEn ?? null,
      o.creadoEn ?? null,
    ],
  );
  return Number(rows[0].id);
}

export interface FilaAviso {
  id: string;
  tipo: string;
  para: string;
  clave_idem: string;
  datos: Record<string, unknown>;
  render: Record<string, unknown> | null;
  enviado_en: Date | null;
  descartado_en: Date | null;
  ultimo_error: string | null;
  intentos: number;
  enviar_desde: Date;
  tomado_en: Date | null;
  caduca_en: Date;
  rebotado_en: Date | null;
}

export async function avisosSql(c: Client, pedidoId: string): Promise<FilaAviso[]> {
  const { rows } = await c.query<FilaAviso>(
    `select id, tipo, para, clave_idem, datos, render, enviado_en, descartado_en, ultimo_error,
            intentos, enviar_desde, tomado_en, caduca_en, rebotado_en
       from public.avisos where pedido_id = $1 order by id`,
    [pedidoId],
  );
  return rows;
}
