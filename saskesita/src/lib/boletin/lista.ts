import { ZONA_TIENDA } from "@/lib/fechas";

/**
 * Lista del boletín que descarga la administradora (B6 T4; E/P-07): cada correo
 * con su enlace «Darme de baja», para pegarlo al pie de cada boletín. Puro.
 */

export interface FilaLista {
  email: string;
  baja_token: string;
}

/** El mismo sitio que usan los correos (`src/lib/avisos/procesar.ts`). */
const sitioPorOmision = () => process.env.NEXT_PUBLIC_SITE_URL ?? "https://saskesitashop.com.mx";

/** Enlace de la página de baja (`/boletin/baja/[token]`) de una persona. */
export function enlaceBajaBoletin(token: string, sitio: string = sitioPorOmision()): string {
  return `${sitio.replace(/\/+$/, "")}/boletin/baja/${encodeURIComponent(token)}`;
}

/**
 * Una celda de CSV. Lo que empieza como fórmula (`=`, `+`, `-`, `@`, tabulador o
 * retorno) sale con `'` delante para que Excel no lo ejecute; luego se escapa
 * según RFC 4180 (comillas dobladas y entre comillas si lleva `"`, `,` o saltos).
 */
function celda(valor: string): string {
  const texto = /^[=+\-@\t\r]/.test(valor) ? `'${valor}` : valor;
  return /[",\r\n]/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto;
}

/**
 * El BOM de UTF-8 (EF BB BF) al principio del archivo: sin él, Excel en Windows
 * abre el CSV como ANSI y muestra mal los acentos y la ñ (B7 T0, 1).
 */
const BOM = "\uFEFF";

/** CSV con BOM, cabecera `correo,enlace_baja` y líneas terminadas en CRLF. */
export function listaBoletinCsv(filas: FilaLista[], sitio: string = sitioPorOmision()): string {
  const lineas = [
    "correo,enlace_baja",
    ...filas.map((f) => `${celda(f.email)},${celda(enlaceBajaBoletin(f.baja_token, sitio))}`),
  ];
  return BOM + lineas.map((l) => `${l}\r\n`).join("");
}

/** `boletin-AAAA-MM-DD.csv`, con la fecha de la tienda. */
export function nombreArchivoLista(ahora: Date = new Date()): string {
  const dia = new Intl.DateTimeFormat("en-CA", { timeZone: ZONA_TIENDA }).format(ahora);
  return `boletin-${dia}.csv`;
}
