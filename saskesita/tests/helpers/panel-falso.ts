/**
 * Clientes falsos de Supabase para las pruebas contract de las acciones del
 * panel (3i). `clienteFalso` responde las RPC por nombre (es_personal = true por
 * omisión) y las lecturas `.from(t).select().eq().maybeSingle()` con `filas[t]`.
 */
import { vi } from "vitest";

export type RespuestaRpc = { data: unknown; error: { message: string; details?: string | null } | null };

export function clienteFalso(
  rpcs: Record<string, RespuestaRpc> = {},
  filas: Record<string, unknown> = {},
) {
  const rpc = vi.fn(async (nombre: string, _args?: Record<string, unknown>) => {
    if (rpcs[nombre]) return rpcs[nombre];
    return nombre === "es_personal"
      ? { data: true, error: null }
      : { data: { ok: true }, error: null };
  });
  const from = vi.fn((tabla: string) => {
    const consulta = {
      select: () => consulta,
      eq: () => consulta,
      maybeSingle: async () => ({ data: filas[tabla] ?? null, error: null }),
    };
    return consulta;
  });
  return { rpc, from };
}

/**
 * Cliente de servicio con el bucket `comprobantes` falso. `errores` hace fallar
 * una operación de Storage (firma de subida, descarga o borrado).
 */
export function servicioFalso(
  bytes: Uint8Array<ArrayBuffer> = new Uint8Array(),
  errores: { firma?: boolean; descarga?: boolean; borrado?: boolean } = {},
) {
  const caida = { message: "Storage caído" };
  const bucket = {
    createSignedUploadUrl: vi.fn(async (ruta: string) =>
      errores.firma
        ? { data: null, error: caida }
        : { data: { token: "tok", path: ruta, signedUrl: `https://x/${ruta}` }, error: null },
    ),
    download: vi.fn(async () =>
      errores.descarga ? { data: null, error: caida } : { data: new Blob([bytes]), error: null },
    ),
    remove: vi.fn(async () => (errores.borrado ? { data: null, error: caida } : { data: [], error: null })),
  };
  return { cliente: { storage: { from: vi.fn(() => bucket) } }, bucket };
}
