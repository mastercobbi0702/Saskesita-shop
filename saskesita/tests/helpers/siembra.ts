/**
 * Siembra y limpieza de datos para las pruebas de integración / RLS.
 * Todo lo creado lleva la `MARCA` de la corrida para poder borrarlo después.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { conCandadoConfig } from "./candado";
import { admin } from "./clientes";
import { MARCA } from "./entorno";
import { limpiarPorMarca } from "./limpieza";

let nProd = 0;
let nPedido = 0;
let nTel = 0;

/** Teléfono de prueba único por corrida (10 dígitos, empieza con 5; no es de nadie). */
export function telefonoPrueba(): string {
  return `5${String(Date.now()).slice(-7)}${String(nTel++ % 100).padStart(2, "0")}`;
}

export interface Variante {
  productoId: string;
  varianteId: string;
  precio: number;
}

/**
 * Crea un producto activo con una variante e inventario. Devuelve los ids.
 * Por defecto: producto de contado, activo, con stock 10 y país «Japón».
 */
export async function crearVariante(opts: {
  precio: number;
  stock?: number;
  esPreventa?: boolean;
  anticipoPct?: number | null;
  activo?: boolean;
  estado?: "activo" | "borrador" | "inactivo";
  /**
   * Fecha estimada de llegada (YYYY-MM-DD). En preventa, por omisión hoy + 60
   * días: desde la 0036 no se vende una preventa sin fecha. `null` = sin fecha.
   */
  fechaEstimada?: string | null;
  /** Anticipo mínimo por pieza, en pesos (excluye `anticipoPct`; CHECK de 0036). */
  anticipoMinimoMonto?: number;
  /** Detalles del empaque de la variante (A.5, RL-13). */
  detallesEmpaque?: string;
  /**
   * Nombre del producto. Debe EMPEZAR con la MARCA (aislamiento de la
   * búsqueda, Sección 6 §4.3). Por omisión: `${MARCA} Producto N`.
   */
  nombre?: string;
  /** Categoría, fabricante y serie (fase 7b). */
  categoriaId?: string | null;
  fabricanteId?: string | null;
  franquiciaId?: string | null;
  /** Precio de la variante (`precio_override`); null = el `precio_base`. */
  precioOverride?: number | null;
  /**
   * País de origen; por omisión «Japón». Con la tienda encendida la 0046 no deja
   * un producto activo sin país (A/H13). `null` = sin país (solo con la tienda apagada).
   */
  paisOrigen?: string | null;
}): Promise<Variante> {
  const a = admin();
  const n = nProd++;
  const slug = `${MARCA}-p${n}`;

  const { data: prod, error: ep } = await a
    .from("productos")
    .insert({
      nombre: opts.nombre ?? `${MARCA} Producto ${n}`,
      categoria_id: opts.categoriaId ?? null,
      fabricante_id: opts.fabricanteId ?? null,
      franquicia_id: opts.franquiciaId ?? null,
      slug,
      precio_base: opts.precio,
      estado: opts.estado ?? "activo",
      es_preventa: opts.esPreventa ?? false,
      anticipo_pct:
        opts.anticipoMinimoMonto != null
          ? null
          : (opts.anticipoPct ?? (opts.esPreventa ? 50 : null)),
      anticipo_minimo_monto: opts.anticipoMinimoMonto ?? null,
      pais_origen: opts.paisOrigen !== undefined ? opts.paisOrigen : "Japón",
      fecha_estimada_llegada:
        opts.fechaEstimada !== undefined
          ? opts.fechaEstimada
          : opts.esPreventa
            ? new Date(Date.now() + 60 * 86_400_000).toISOString().slice(0, 10)
            : null,
    })
    .select("id")
    .single();
  if (ep || !prod) throw new Error(`crearVariante producto: ${ep?.message}`);

  const { data: variante, error: ev } = await a
    .from("variantes")
    .insert({
      producto_id: prod.id,
      talla: "U",
      color: "Rosa",
      sku: `${slug}-sku`,
      activo: opts.activo ?? true,
      detalles_empaque: opts.detallesEmpaque ?? null,
      precio_override: opts.precioOverride ?? null,
    })
    .select("id")
    .single();
  if (ev || !variante)
    throw new Error(`crearVariante variante: ${ev?.message}`);

  const { error: ei } = await a.from("inventario").insert({
    variante_id: variante.id,
    stock_actual: opts.stock ?? 10,
    stock_reservado: 0,
  });
  if (ei) throw new Error(`crearVariante inventario: ${ei.message}`);

  return { productoId: prod.id, varianteId: variante.id, precio: opts.precio };
}

/** Lee el inventario (actual/reservado) de una variante. */
export async function inventarioDe(
  varianteId: string,
): Promise<{ stock_actual: number; stock_reservado: number }> {
  const { data } = await admin()
    .from("inventario")
    .select("stock_actual, stock_reservado")
    .eq("variante_id", varianteId)
    .single();
  return data ?? { stock_actual: 0, stock_reservado: 0 };
}

/**
 * Fija las tarifas de envío y el umbral de envío gratis a valores conocidos,
 * para que las aserciones de totales sean deterministas independientemente del
 * seed. Tarifas alineadas al T&C oficial (igual que el seed y producción):
 * estafeta 200 / fedex 250 / correos 100; gratis a partir de 5000.
 * B7 T5: con el candado de la configuración (tests/helpers/candado.ts), para no
 * pisar a media prueba a config-dinero.dinero.spec.ts, que las cambia por el panel.
 */
export async function asegurarConfig(): Promise<void> {
  await conCandadoConfig(async () => {
    const a = admin();
    await a.from("configuracion").upsert(
      {
        clave: "tarifas_envio",
        valor: { estafeta: 200, fedex: 250, correos: 100 },
      },
      { onConflict: "clave" },
    );
    await a
      .from("configuracion")
      .upsert(
        { clave: "umbral_envio_gratis", valor: { monto: 5000 } },
        { onConflict: "clave" },
      );
  });
}

/** Construye un payload de checkout válido para `crear_pedido`. */
export function payloadPedido(
  items: { variante_id: string; cantidad: number }[],
  opts: {
    metodo?: string;
    paqueteria?: string;
    cp?: string;
    email?: string;
    usarSaldo?: boolean;
  } = {},
): Record<string, unknown> {
  return {
    // Correo ÚNICO por defecto: cada pedido simula una compradora distinta, para
    // no chocar con el tope de pedidos abiertos por correo (0034). Un test que
    // necesite reusar un correo lo pasa explícito en `opts.email`.
    email: opts.email ?? `${MARCA}-pedido${nPedido++}@saskesita.test`,
    nombre: "QA Comprador",
    // Sin teléfono por defecto: el tope de pedidos abiertos (0034) cuenta por
    // correo O teléfono. El correo ya es único por corrida (MARCA); un teléfono
    // fijo, en cambio, chocaría con pedidos de OTRAS corridas (la limpieza borra
    // por MARCA, no por teléfono). El cap por teléfono se cubre aparte.
    // B2 T8 (A/H5): con contra entrega y la tienda encendida, crear_pedido pide
    // el WhatsApp; va uno único por llamada, que no choca con nadie.
    telefono: opts.metodo === "contra_entrega" ? telefonoPrueba() : null,
    paqueteria: opts.paqueteria ?? "estafeta",
    metodo_pago: opts.metodo ?? "transferencia_manual",
    usar_saldo: opts.usarSaldo ?? false,
    // B7 T2: las casillas que exige crear_pedido con la tienda encendida (0040: Términos y, con
    // saldo de preventa en modo «retener», la pena; la privacidad la exige la acción). Con la
    // tienda apagada se ignoran. Una prueba de «falta aceptar» las pone en false.
    acepta_terminos: true,
    acepta_privacidad: true,
    acepta_pena_preventa: true,
    direccion: {
      calle: "Calle de Prueba 1",
      ciudad: "Acapulco",
      estado: "Guerrero",
      cp: opts.cp ?? "39300",
    },
    items,
  };
}

/** Devuelve el primer pago (id, monto, tipo, estado) de un pedido por número. */
export async function pagoDePedido(numero: string): Promise<{
  id: string;
  pedido_id: string;
  monto: number;
  tipo: string;
  estado: string;
} | null> {
  const a = admin();
  const { data: pedido } = await a
    .from("pedidos")
    .select("id")
    .eq("numero", numero)
    .single();
  if (!pedido) return null;
  const { data: pago } = await a
    .from("pagos")
    .select("id, pedido_id, monto, tipo, estado")
    .eq("pedido_id", pedido.id)
    .order("creado_en", { ascending: false })
    .limit(1)
    .maybeSingle();
  return pago ?? null;
}

/**
 * Borra TODO lo creado por esta corrida (por MARCA), incluidos pedidos/pagos/
 * comprobantes aunque 0017 los proteja con triggers de inmutabilidad: la
 * limpieza usa una conexión directa con los triggers desactivados (ver
 * `limpieza.ts`). El parámetro `userIds` se mantiene por compatibilidad pero ya
 * no es necesario: la limpieza borra los usuarios de Auth por su email marcado.
 */
export async function limpiarTodo(_userIds: string[] = []): Promise<void> {
  await limpiarPorMarca();
}

/** Espera un import de tipo para los consumidores. */
export type { SupabaseClient };
