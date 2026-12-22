/**
 * Dobles para probar las Server Actions y las rutas de «Mi pedido» (3g)
 * contra la Supabase LOCAL. Solo se simula lo que no existe fuera de Next:
 * `next/headers` (cookies y cabeceras), `after()`, `updateTag` (B2 T13), la
 * sesión, Resend y el trabajador de correos. El cliente admin es el service role real de pruebas.
 *
 * Uso en cada archivo de prueba (los `vi.mock` se elevan solos):
 *   vi.mock("next/headers", async () => (await import("../helpers/acciones-servidor")).moduloHeaders);
 */
import { randomUUID } from "node:crypto";
import { admin } from "./clientes";

export interface Galleta {
  value: string;
  path?: string;
  maxAge?: number;
  httpOnly?: boolean;
  sameSite?: string;
  secure?: boolean;
}

export interface CorreoCapturado {
  para: string | string[];
  asunto: string;
  html: string;
  texto?: string;
  llaveIdempotencia?: string;
}

export const estado = {
  galletas: new Map<string, Galleta>(),
  cabeceras: new Headers(),
  pendientes: [] as (() => unknown)[],
  correos: [] as CorreoCapturado[],
  usuarioId: null as string | null,
  procesados: [] as { limite?: number; pedidoId?: string }[],
  /** Etiquetas que invalidaron las acciones con `updateTag` (B2 T13). */
  etiquetas: [] as string[],
};

/** Estado limpio y una IP nueva (cada prueba con su propio límite por IP). */
export function reiniciar(): void {
  estado.galletas.clear();
  estado.cabeceras = new Headers({
    origin: "http://localhost:3000",
    host: "localhost:3000",
    "x-real-ip": `prueba-${randomUUID()}`,
  });
  estado.pendientes = [];
  estado.correos = [];
  estado.usuarioId = null;
  estado.procesados = [];
  estado.etiquetas = [];
}

/** Corre lo que las acciones dejaron en `after()`. */
export async function correrAfter(): Promise<void> {
  while (estado.pendientes.length) await estado.pendientes.shift()!();
}

/** El código de 6 dígitos del último correo «capturado». */
export function ultimoCodigo(): string {
  const m = /Tu código es: (\d{6})/.exec(estado.correos.at(-1)?.texto ?? "");
  if (!m) throw new Error("no se mandó ningún correo con código");
  return m[1];
}

export const after = (fn: () => unknown): void => {
  estado.pendientes.push(fn);
};

export const moduloHeaders = {
  cookies: async () => ({
    get: (n: string) =>
      estado.galletas.has(n) ? { name: n, value: estado.galletas.get(n)!.value } : undefined,
    set: (n: string, v: string, o: Omit<Galleta, "value"> = {}) => {
      if (o.maxAge === 0) estado.galletas.delete(n);
      else estado.galletas.set(n, { value: v, ...o });
    },
  }),
  headers: async () => estado.cabeceras,
};

/** `updateTag` real solo vale dentro de una Server Action de Next: aquí se anota. */
export const moduloCache = {
  updateTag: (etiqueta: string): void => {
    estado.etiquetas.push(etiqueta);
  },
};

export const moduloAdmin = { crearClienteAdmin: () => admin() };

export const moduloSesion = {
  obtenerUsuario: async () => (estado.usuarioId ? { id: estado.usuarioId } : null),
};

export const moduloProcesar = {
  procesarAvisos: async (o: { limite?: number; pedidoId?: string } = {}) => {
    estado.procesados.push(o);
    return { enviados: 0, fallidos: 0 };
  },
};

export const moduloResend = {
  correoActivo: () => true,
  enviarCorreo: async (c: CorreoCapturado) => {
    estado.correos.push(c);
    return { ok: true, status: 200 };
  },
};
