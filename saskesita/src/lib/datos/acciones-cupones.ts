"use server";

import { createClient } from "@/lib/supabase/server";
import { obtenerUsuarioAdmin } from "@/lib/auth/roles";

/**
 * Server Actions del CRUD de cupones. El admin autenticado escribe vía la
 * política RLS `cupones_admin_all` (0005). Cada acción valida que sea la
 * administradora (defensa en profundidad). Los cupones NO tienen caché pública
 * (se validan en vivo en `crear_pedido` / `previsualizar_cupon`), así que no
 * hay que invalidar tags; el panel refresca con `router.refresh()`.
 */

const ERR_UNIQUE = "23505";

export interface CuponInput {
  codigo: string;
  tipo: "porcentaje" | "monto";
  valor: number;
  minimoCompra: number;
  /** null = sin límite de usos. */
  usosMaximos: number | null;
  /** "YYYY-MM-DD" o null = sin vencimiento. */
  expiraEn: string | null;
  activo: boolean;
}

export type ResultadoCupon =
  | { ok: true; id?: string }
  | { ok: false; error: string };

async function esAdministradora(): Promise<boolean> {
  const admin = await obtenerUsuarioAdmin();
  return !!admin && admin.activo && admin.rol === "administradora";
}

interface DatosCupon {
  codigo: string;
  tipo: string;
  valor: number;
  minimo_compra: number;
  usos_maximos: number | null;
  expira_en: string | null;
  activo: boolean;
}

function prepararDatos(
  datos: CuponInput,
): { ok: true; valor: DatosCupon } | { ok: false; error: string } {
  const codigo = datos.codigo.trim().toUpperCase().slice(0, 40);
  if (!codigo) return { ok: false, error: "El código es obligatorio." };
  if (!/^[A-Z0-9._-]+$/.test(codigo)) {
    return {
      ok: false,
      error: "El código solo admite letras, números y . _ -",
    };
  }
  if (datos.tipo !== "porcentaje" && datos.tipo !== "monto") {
    return { ok: false, error: "Tipo de cupón inválido." };
  }
  const valor = Number(datos.valor);
  if (!Number.isFinite(valor) || valor <= 0) {
    return { ok: false, error: "El valor del descuento debe ser mayor que 0." };
  }
  if (datos.tipo === "porcentaje" && valor > 100) {
    return { ok: false, error: "Un descuento por porcentaje no puede superar 100." };
  }
  const minimo =
    Number.isFinite(datos.minimoCompra) && datos.minimoCompra > 0
      ? datos.minimoCompra
      : 0;
  const usosMaximos =
    datos.usosMaximos != null && Number.isFinite(datos.usosMaximos)
      ? Math.max(1, Math.trunc(datos.usosMaximos))
      : null;
  const expira =
    datos.expiraEn && datos.expiraEn.trim() !== "" ? datos.expiraEn : null;

  return {
    ok: true,
    valor: {
      codigo,
      tipo: datos.tipo,
      valor,
      minimo_compra: minimo,
      usos_maximos: usosMaximos,
      expira_en: expira,
      activo: !!datos.activo,
    },
  };
}

export async function crearCuponAction(
  datos: CuponInput,
): Promise<ResultadoCupon> {
  if (!(await esAdministradora())) return { ok: false, error: "No autorizado." };

  const prep = prepararDatos(datos);
  if (!prep.ok) return prep;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("cupones")
    .insert(prep.valor)
    .select("id")
    .single<{ id: string }>();

  if (error) {
    if (error.code === ERR_UNIQUE) {
      return { ok: false, error: `Ya existe un cupón con el código "${prep.valor.codigo}".` };
    }
    return { ok: false, error: "No se pudo crear el cupón." };
  }
  return { ok: true, id: data?.id };
}

export async function actualizarCuponAction(
  id: string,
  datos: CuponInput,
): Promise<ResultadoCupon> {
  if (!(await esAdministradora())) return { ok: false, error: "No autorizado." };

  const prep = prepararDatos(datos);
  if (!prep.ok) return prep;

  const supabase = await createClient();
  const { error } = await supabase
    .from("cupones")
    .update(prep.valor)
    .eq("id", id);

  if (error) {
    if (error.code === ERR_UNIQUE) {
      return { ok: false, error: `Ya existe un cupón con el código "${prep.valor.codigo}".` };
    }
    return { ok: false, error: "No se pudo actualizar el cupón." };
  }
  return { ok: true, id };
}

export async function eliminarCuponAction(
  id: string,
): Promise<ResultadoCupon> {
  if (!(await esAdministradora())) return { ok: false, error: "No autorizado." };

  const supabase = await createClient();
  // La FK `pedidos.cupon_id → cupones(id)` es ON DELETE SET NULL: borrar un
  // cupón NO borra los pedidos que lo usaron (conservan su descuento snapshot).
  const { error } = await supabase.from("cupones").delete().eq("id", id);
  if (error) return { ok: false, error: "No se pudo eliminar el cupón." };
  return { ok: true };
}
