import { createClient } from "@/lib/supabase/server";
import type { EstadoPanel, PasoFila } from "@/lib/preventas/estado";

/**
 * Lecturas de la pantalla «Preventas» (spec preventas §6). Las RPC revisan el rol
 * (administradora o auxiliar) y devuelven JSON en snake_case; aquí se conserva tal
 * cual. `null` = la lectura falló: la página lo dice, nunca muestra una lista vacía falsa.
 */

/** Una fila de `panel_preventas()`: conteos en piezas y estado derivado. */
export interface ProductoPreventaPanel {
  producto_id: string;
  nombre: string;
  slug: string;
  foto: string | null;
  cierre_en: string | null;
  cupo: number | null;
  limite: number | null;
  fecha_estimada: string | null;
  cancelada_en: string | null;
  apartadas: number;
  pagadas: number;
  por_liquidar: number;
  en_gracia: number;
  llegadas: number;
  canceladas: number;
  esperando: number;
  abiertos: number;
  disponible: number;
  estado: EstadoPanel;
}

/** Un renglón de la fila, en orden de compra (`panel_fila_preventa`). */
export interface RenglonFilaPanel extends PasoFila {
  item_id: string;
  pedido_id: string;
  numero: string;
  clienta: string | null;
  variante_id: string;
  variante_desc: string | null;
  anticipo: number;
  pedido_estado: string;
}

export interface DetallePreventaPanel {
  producto: ProductoPreventaPanel | null;
  variantes: { id: string; descripcion: string | null; disponible: number }[];
  fila: RenglonFilaPanel[];
}

export async function listarPreventasPanel(): Promise<ProductoPreventaPanel[] | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("panel_preventas", {});
  return error ? null : ((data ?? []) as unknown as ProductoPreventaPanel[]);
}

export async function obtenerDetallePreventa(productoId: string): Promise<DetallePreventaPanel | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("panel_fila_preventa", { p_producto_id: productoId });
  return error || !data ? null : (data as unknown as DetallePreventaPanel);
}
