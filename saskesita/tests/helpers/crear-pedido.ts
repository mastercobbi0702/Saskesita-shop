/**
 * B7 T2 (decisión M11, §1.3-15) · `crear_pedido` como la llama la tienda web.
 *
 * El activar (`0036_activar.sql`) le quita `crear_pedido` a anon y authenticated: la tienda la
 * llama con service role desde `crearPedidoAction` (src/lib/datos/acciones-pedido.ts), con el
 * `auth_uid` de la sesión que verificó con `auth.getUser()`. Los ayudantes que siembran pedidos
 * hacen lo mismo, así pasan igual con la tienda apagada y con toda la suite encendida
 * (`TIENDA_ENCENDIDA=1`). Para probar que anon o authenticated ya no pueden, se llama a mano con
 * su cliente, no con esto.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { admin } from "./clientes";

/** `sesion`: el cliente con la sesión de la clienta (su `auth_uid`); sin ella, el del payload o ninguno. */
export async function crearPedidoComoTienda(payload: Record<string, unknown>, sesion?: SupabaseClient) {
  let authUid = (payload.auth_uid as string | null | undefined) ?? null;
  if (sesion) {
    const { data } = await sesion.auth.getUser();
    authUid = data.user?.id ?? authUid;
  }
  return admin().rpc("crear_pedido", { payload: { ...payload, auth_uid: authUid } });
}
