/**
 * Guardia E9 «0 KB de adornos antes del LCP» de tests/adornos.publico.spec.ts (sin Playwright:
 * tests/unit/adornos-lcp.test.ts la prueba con mediciones reales).
 *
 * Un adorno «antes del LCP» es uno que le compite la red a lo que el LCP necesita. Por la regla
 * S20 de la fase 4, toda mascota visible al cargar se monta después de `load` (MascotaTrasCarga):
 * para entonces ya bajó todo lo de la carga (fuentes, CSS, JS y las fotos del HTML). Si el LCP es
 * una foto que baja después, el adorno además espera a que termine. No se compara con la hora del
 * LCP: es la hora en que el navegador presenta el cuadro, y con la máquina cargada llega varios
 * cuadros tarde (B7 T1: el texto de un estado vacío se presentaba después de pedir la mascota).
 */

/** Lo que mide la spec en una página; los tiempos, en ms desde el inicio de la navegación. */
export type MedidaAdornos = {
  /** Cuándo empezó el evento `load`. */
  load: number;
  /** Hora del último candidato a LCP (cuando el navegador presentó ese cuadro). */
  lcp: number;
  /** Su URL si es una imagen; vacía si es texto. */
  lcpUrl: string;
  /** Si es una imagen, cuándo terminó de bajar. */
  lcpCarga: number;
  adornos: { url: string; inicio: number; bytes: number }[];
};

/**
 * Los adornos que le compiten la red a la carga o a la foto del LCP. En un estado vacío la
 * mascota puede ser el LCP: no compite consigo misma.
 */
export function adornosQueCompiten(m: MedidaAdornos): MedidaAdornos["adornos"] {
  return m.adornos.filter(
    (a) => a.inicio < m.load || (m.lcpUrl !== "" && a.url !== m.lcpUrl && a.inicio < m.lcpCarga),
  );
}
