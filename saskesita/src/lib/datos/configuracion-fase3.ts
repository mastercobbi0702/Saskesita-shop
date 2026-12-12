import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { EstadoCompuertasMp } from "@/lib/config/fase3";
import type { Carga } from "@/lib/datos/comprobantes-admin";

/**
 * Lecturas de la Configuración de la fase 3 (spec §8.7) con la sesión de quien
 * mira. Distinguen error de vacío. Las compuertas de Mercado Pago leen además
 * las variables de entorno del servidor (mapa §6).
 */

export interface DiaInhabilFila {
  fecha: string;
  motivo: string;
  fijo: boolean;
}

export async function cargarDiasInhabiles(sb: SupabaseClient, desde: string): Promise<Carga<DiaInhabilFila>> {
  const { data, error } = await sb
    .from("dias_inhabiles")
    .select("fecha, motivo, fijo")
    .gte("fecha", desde)
    .order("fecha")
    .limit(200);
  if (error || !data) return { ok: false };
  return { ok: true, filas: data as DiaInhabilFila[], total: data.length };
}

export interface PruebaCorreo {
  id: number;
  programado: boolean;
  creado_en: string;
  enviado_en: string | null;
  ultimo_error: string | null;
  descartado_en: string | null;
}

/** Las dos últimas pruebas de correo (la inmediata y la programada; compuerta del encendido). */
export async function cargarPruebasCorreo(sb: SupabaseClient): Promise<Carga<PruebaCorreo>> {
  const { data, error } = await sb
    .from("avisos")
    .select("id, datos, creado_en, enviado_en, ultimo_error, descartado_en")
    .eq("tipo", "prueba")
    .order("id", { ascending: false })
    .limit(2);
  if (error || !data) return { ok: false };
  const filas = (data as (Omit<PruebaCorreo, "programado"> & { datos: { programado?: boolean } })[]).map(
    ({ datos, ...resto }) => ({ ...resto, programado: datos?.programado === true }),
  );
  return { ok: true, filas, total: filas.length };
}

export async function leerCompuertasMercadoPago(sb: SupabaseClient): Promise<EstadoCompuertasMp> {
  const [conf, terminos] = await Promise.all([
    sb.from("configuracion").select("valor").eq("clave", "pedido_confiable").maybeSingle<{ valor: { activo?: unknown } }>(),
    sb.rpc("obtener_terminos", { p_version: null }),
  ]);
  return {
    token: Boolean(process.env.MERCADOPAGO_ACCESS_TOKEN),
    secreto: Boolean(process.env.MERCADOPAGO_WEBHOOK_SECRET),
    tiendaActiva: conf.data?.valor?.activo === true,
    terminos: (terminos.data as { texto?: string } | null)?.texto ?? null,
  };
}

export interface VersionPublicada {
  version: string;
  publicado_en: string;
  sha256: string;
  incluye_pena_l2: boolean;
}

export async function cargarVersionesTerminos(sb: SupabaseClient): Promise<Carga<VersionPublicada>> {
  const { data, error } = await sb
    .from("terminos_versiones")
    .select("version, publicado_en, sha256, incluye_pena_l2")
    .order("publicado_en", { ascending: false })
    .limit(20);
  if (error || !data) return { ok: false };
  return { ok: true, filas: data as VersionPublicada[], total: data.length };
}

export async function leerTerminosVigentes(
  sb: SupabaseClient,
): Promise<{ version: string; texto: string; incluye_pena_l2: boolean } | null> {
  const { data, error } = await sb.rpc("obtener_terminos", { p_version: null });
  if (error || !data) return null;
  return data as { version: string; texto: string; incluye_pena_l2: boolean };
}
