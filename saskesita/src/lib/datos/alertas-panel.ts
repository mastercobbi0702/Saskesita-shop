import { cache } from "react";
import { createClient } from "@/lib/supabase/server";

/**
 * Banner del panel (spec §8 «Alertas»): `alertas_panel()` de 3f, que no depende
 * del correo. `cache()` lo deja en una sola llamada por request aunque lo lean
 * `generateMetadata` (contador en el título) y el layout (banner y menú).
 */

export interface AlertaPanel {
  clave: string;
  texto: string;
  nivel: "rojo";
}

export type LecturaAlertas =
  | { ok: true; alertas: AlertaPanel[]; porRevisar: number }
  | { ok: false };

export const leerAlertasPanel = cache(async (): Promise<LecturaAlertas> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("alertas_panel");
  if (error || !data) return { ok: false };
  const d = data as { alertas?: AlertaPanel[]; por_revisar?: number };
  return { ok: true, alertas: d.alertas ?? [], porRevisar: d.por_revisar ?? 0 };
});
