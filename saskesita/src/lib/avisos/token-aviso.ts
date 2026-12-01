import "server-only";
import { createHmac } from "node:crypto";

/**
 * Token del enlace de un correo de la bandeja (§3.8). Determinista por aviso:
 * cada reintento lleva el mismo cuerpo, y la BD solo guarda su sha256
 * (`registrar_acceso_aviso`, 3c). Si el secreto se pierde, los enlaces ya
 * enviados siguen valiendo; solo cambian los reintentos (§13, riesgo 18).
 */
export function tokenDeAviso(id: number): string {
  const secreto = process.env.SK_SECRETO_ENLACES;
  if (!secreto) throw new Error("SK_SECRETO_ENLACES no configurado");
  return `skp_${createHmac("sha256", secreto).update(`aviso:${id}`).digest("base64url")}`;
}
