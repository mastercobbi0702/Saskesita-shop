/**
 * Etiqueta fija que `cancelar_pedido_panel` (0048 §3; B4 T3, C/H17 y D9) deja en
 * `pedidos.motivo_cancelacion` por causa: lo único que llega a la clienta. Una prueba
 * unit (plantillas-avisos) las coteja con la migración.
 */
export const ETIQUETA_CANCELACION_PANEL: Readonly<Record<string, string>> = {
  danada_antes_envio: "Tu pieza se dañó o se perdió antes de enviártela.",
  error_inventario: "Tuvimos un error de inventario: la pieza ya no estaba disponible.",
  // B4 T13: sin «elegiste el reembolso»; ella elige después cómo recibir su dinero (D10) y, contra
  // entrega sin cobro, no hay nada que reembolsar.
  paquete_perdido: "La paquetería perdió o dañó tu paquete y elegiste cancelar.",
  paquete_regreso: "Tu paquete regresó a la tienda y elegiste cancelar.",
};

/**
 * B4 T13: etiqueta fija que `_cancelar_renglones_preventa` (0048 §10.4) deja en
 * `pedidos.motivo_cancelacion` cuando el panel cancela una preventa entera (T&C 6.10 y 6.11).
 * La nota del panel es interna: nunca llega a la clienta. B4-bis T17: la del retraso es neutral
 * (T&C 6.11 no dice que el proveedor no la surtió).
 */
export const ETIQUETA_CANCELACION_PREVENTA: Readonly<Record<"proveedor" | "retraso", string>> = {
  proveedor: "El proveedor canceló tu preventa.",
  retraso: "Tu preventa se retrasó más de 90 días de la fecha estimada.",
};
