/**
 * Etiqueta fija que `cancelar_pedido_panel` (0048 §3; B4 T3, C/H17 y D9) deja en
 * `pedidos.motivo_cancelacion` por causa: lo único que llega a la clienta. Una prueba
 * unit (plantillas-avisos) las coteja con la migración.
 */
export const ETIQUETA_CANCELACION_PANEL: Readonly<Record<string, string>> = {
  danada_antes_envio: "Tu pieza se dañó o se perdió antes de enviártela.",
  error_inventario: "Tuvimos un error de inventario: la pieza ya no estaba disponible.",
  paquete_perdido: "La paquetería perdió o dañó tu paquete y elegiste el reembolso.",
  paquete_regreso: "Tu paquete regresó a la tienda y elegiste cancelar.",
};
