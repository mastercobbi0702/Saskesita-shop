/**
 * «Avísame» en la tienda web (Sección 3 §7; Sección 6, A.4): por qué no se
 * puede comprar y qué aviso se ofrece. Hoy la tienda solo produce «agotado»;
 * M3 (fase 7b) y la fase 5 agregan «preventa_cerrada» y «cupo_lleno».
 */
export type MotivoNoComprable = "agotado" | "preventa_cerrada" | "cupo_lleno";
export type TipoAvisame = "reposicion" | "preventa_lugar" | "preventa_reabre";

export const TIPOS_AVISAME: readonly TipoAvisame[] = ["reposicion", "preventa_lugar", "preventa_reabre"];

/** Lo que dice la tarjeta y la ficha (el estado va en texto, no solo en la banda). */
export const TEXTO_MOTIVO: Record<MotivoNoComprable, string> = {
  agotado: "Agotado · sin piezas",
  preventa_cerrada: "Agotado · preventa cerrada",
  cupo_lleno: "Agotado · cupo lleno",
};

/** El botón de «Avísame» según el motivo (Sección 3 §7). */
export const TEXTO_AVISAME: Record<MotivoNoComprable, string> = {
  agotado: "Avísame cuando vuelva",
  cupo_lleno: "Avísame si se libera un lugar",
  preventa_cerrada: "Avísame si abren más",
};

export const TIPO_AVISAME: Record<MotivoNoComprable, TipoAvisame> = {
  agotado: "reposicion",
  cupo_lleno: "preventa_lugar",
  preventa_cerrada: "preventa_reabre",
};
