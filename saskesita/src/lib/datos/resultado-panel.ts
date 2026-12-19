import "server-only";
import { after } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { procesarAvisos } from "@/lib/avisos/procesar";
import { CODIGOS_ERROR, mensajeDeError } from "@/lib/errores/codigos";
import { capturarError } from "@/lib/observabilidad";

/**
 * Resultado común de las Server Actions del panel de la fase 3.
 *
 * Las RPC de cobro (0036 §B–§F) avisan un error de dos formas: `raise exception
 * '<CODIGO>'` (llega en `error.message`) o `{ok:false, error:'<CODIGO>'}` en los
 * datos. Aquí las dos terminan en `{ok:false, codigo, error}` con el texto de
 * `mensajeDeError` (3g), y el éxito en `{ok:true, datos}`.
 */
export type ResultadoPanel<T = Record<string, unknown>> =
  | { ok: true; datos: T }
  | { ok: false; codigo: string; error: string };

/** Primer código estable (MAYÚSCULAS_CON_GUION_BAJO) dentro de un mensaje. */
export function codigoDeError(mensaje: string | null | undefined): string {
  return (mensaje ?? "").match(/\b[A-Z][A-Z0-9_]{3,}\b/)?.[0] ?? "ERROR_DESCONOCIDO";
}

export function fallo(codigo: string): { ok: false; codigo: string; error: string } {
  return { ok: false, codigo, error: mensajeDeError(codigo) };
}

/**
 * Horas que quedan, del `details` de `TOPE_AMPLIACION`. La BD lo manda como JSON
 * (`{"horas_restantes":68}`, 0036); también se entiende un entero suelto.
 */
function horasQueQuedan(detalle: string | null | undefined): number | null {
  try {
    const v: unknown = JSON.parse(detalle ?? "");
    const h = typeof v === "number" ? v : (v as { horas_restantes?: unknown } | null)?.horas_restantes;
    return typeof h === "number" && Number.isInteger(h) && h >= 0 ? h : null;
  } catch {
    return null;
  }
}

/**
 * `TOPE_AMPLIACION` (tope acumulado de 168 h por pago, decisión D-A del 2026-11-30):
 * con las horas que quedan arma el texto; sin número cae al general de 3g.
 */
export function mensajeTopeAmpliacion(detalle: string | null | undefined): string {
  const h = horasQueQuedan(detalle);
  if (h === null) return mensajeDeError("TOPE_AMPLIACION");
  return h === 0
    ? "Este pago ya llegó al tope de 7 días (168 h) de ampliación; no se puede ampliar más."
    : `Solo se pueden ampliar ${h} h más a este pago (el tope es de 7 días, 168 h, en total).`;
}

/** `fallo`, y si el código no está en `CODIGOS_ERROR` (0036 fuera de orden, `PGRST202`, `40P01`…) lo deja en Sentry. */
function falloRpc(codigo: string, mensaje: string) {
  if (!(CODIGOS_ERROR as string[]).includes(codigo)) {
    capturarError("panel.rpc.codigo_desconocido", new Error(mensaje), { codigo });
  }
  return fallo(codigo);
}

export function resolverRpc<T = Record<string, unknown>>(r: {
  data: unknown;
  error: { message: string; details?: string | null } | null;
}): ResultadoPanel<T> {
  if (r.error) {
    const codigo = codigoDeError(r.error.message);
    return codigo === "TOPE_AMPLIACION"
      ? { ok: false, codigo, error: mensajeTopeAmpliacion(r.error.details) }
      : falloRpc(codigo, r.error.message);
  }
  const d = r.data as { ok?: unknown; error?: unknown; ya_revisado?: unknown } | null;
  // `{ok:false, ya_revisado:true}`: otra persona ya revisó la ronda; la recarga lo muestra.
  if (d?.ok === false && !d.ya_revisado) {
    const codigo = typeof d.error === "string" ? d.error : "ERROR_DESCONOCIDO";
    return falloRpc(codigo, codigo);
  }
  return { ok: true, datos: r.data as T };
}

/** ¿La sesión es personal activo con uno de esos roles? (lo decide la BD). */
export async function esPersonal(
  sb: SupabaseClient,
  roles: ("administradora" | "auxiliar" | "almacen")[] = ["administradora", "auxiliar"],
): Promise<boolean> {
  const { data, error } = await sb.rpc("es_personal", { p_roles: roles });
  return !error && data === true;
}

/** Manda los avisos que encoló la acción sin hacer esperar a la dueña (after.md). */
export function avisarDespues(pedidoId?: string): void {
  after(async () => {
    try {
      await procesarAvisos({ pedidoId });
    } catch (e) {
      capturarError("panel.avisos.fallo", e, { pedidoId });
    }
  });
}
