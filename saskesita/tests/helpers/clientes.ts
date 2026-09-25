/**
 * Fábricas de clientes Supabase para las pruebas de integración / RLS.
 *
 * - `admin()`  -> cliente con service_role (OMITE RLS). Solo para sembrar y limpiar.
 * - `anonimo()` -> cliente con anon key (sujeto a RLS), como un visitante.
 * - `crearUsuario()` -> crea un usuario en Auth (email ya confirmado) y devuelve
 *   un cliente YA con sesión iniciada, para ejercitar RLS / RPCs como ese usuario.
 *   El trigger `trg_crear_cliente` crea su fila en `clientes` automáticamente.
 * - `crearAdmin()` -> igual, pero además lo da de alta en `usuarios_admin` para
 *   que `es_admin()` sea verdadero.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { entorno, MARCA } from "./entorno";

const OPC = {
  auth: { persistSession: false, autoRefreshToken: false },
} as const;

export function admin(): SupabaseClient {
  return createClient(entorno.url, entorno.serviceKey, OPC);
}

export function anonimo(): SupabaseClient {
  return createClient(entorno.url, entorno.anonKey, OPC);
}

export interface UsuarioPrueba {
  userId: string;
  email: string;
  password: string;
  clienteId: string | null;
  /** Cliente Supabase YA autenticado como este usuario. */
  sb: SupabaseClient;
}

let contador = 0;

/** Crea un usuario cliente confirmado y devuelve su sesión iniciada. */
export async function crearUsuario(
  opts: { esAdmin?: boolean; rol?: string } = {},
): Promise<UsuarioPrueba> {
  const a = admin();
  // Guion, no guion bajo: la limpieza borra `${MARCA}-%`. Con `_u` estas
  // cuentas (y sus pedidos y puntos) nunca se borraban y ensuciaban la base.
  const email = `${MARCA}-u${contador++}@saskesita.test`;
  const password = "Prueba1234!";

  const { data: creado, error: errCrear } = await a.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (errCrear || !creado.user) {
    throw new Error(
      `No se pudo crear el usuario de prueba: ${errCrear?.message}`,
    );
  }
  const userId = creado.user.id;

  if (opts.esAdmin) {
    const { error: errAdmin } = await a.from("usuarios_admin").insert({
      auth_user_id: userId,
      nombre: `QA Admin ${userId.slice(0, 6)}`,
      email,
      rol: opts.rol ?? "administradora",
      activo: true,
    });
    if (errAdmin)
      throw new Error(`No se pudo dar de alta admin: ${errAdmin.message}`);
  }

  // El trigger trg_crear_cliente crea la fila en `clientes`; la leemos.
  const { data: cliente } = await a
    .from("clientes")
    .select("id")
    .eq("auth_user_id", userId)
    .maybeSingle();

  const sb = anonimo();
  const { error: errLogin } = await sb.auth.signInWithPassword({
    email,
    password,
  });
  if (errLogin)
    throw new Error(`No se pudo iniciar sesión: ${errLogin.message}`);

  return { userId, email, password, clienteId: cliente?.id ?? null, sb };
}

export function crearAdmin(rol = "administradora"): Promise<UsuarioPrueba> {
  return crearUsuario({ esAdmin: true, rol });
}
