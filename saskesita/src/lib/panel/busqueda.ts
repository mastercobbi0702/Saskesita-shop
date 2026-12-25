/**
 * Parte 1 (0051) · Lo que decide /panel/buscar sin la base. Las reglas son las de buscar_pedidos_panel
 * (supabase/migrations/0051_buscador_panel.sql): un número de pedido tiene la forma de _pedido_por_numero
 * («SK-00042», «sk42», «#42», «42», sin importar mayúsculas) y una búsqueda necesita 2 letras o números.
 */

/** Cuántas filas pide la página por sección (la función acepta de 1 a 100). */
export const TOPE_BUSQUEDA = 30;

/** El `q` de la dirección: el primer valor, a lo más 200 caracteres y sin espacios en las orillas. */
export function limpiarBusqueda(q: string | string[] | undefined): string {
  const valor = Array.isArray(q) ? q[0] : q;
  return (valor ?? "").slice(0, 200).trim();
}

/** Letras y números de la búsqueda, sin contar acentos ni signos. */
export function caracteresUtiles(q: string): number {
  return q
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9]/g, "").length;
}

/** ¿Tiene la forma de un número de pedido? */
export function esNumeroDePedido(q: string): boolean {
  return /^(SK-?|#)?[0-9]+$/.test(q.trim().toUpperCase());
}

/** Los dígitos de un número de pedido, sin ceros a la izquierda; null si no queda ninguno. */
export function digitosDeNumero(q: string): string | null {
  const d = q.replace(/\D/g, "").replace(/^0+/, "");
  return d === "" ? null : d;
}

/**
 * Si la búsqueda es un número de pedido, el id del pedido al que la página lleva directo: el que se
 * escribió tal cual (sin importar mayúsculas) o, si no hay, el único con esos dígitos. Si hay dos posibles
 * («42» con SK-00042 y #42), ninguno: la página muestra la lista.
 */
export function pedidoDestino(q: string, filas: { id: string; numero: string }[]): string | null {
  if (!esNumeroDePedido(q)) return null;
  const exacto = q.trim().toUpperCase();
  const iguales = filas.filter((f) => f.numero.toUpperCase() === exacto);
  if (iguales.length === 1) return iguales[0].id;
  const digitos = digitosDeNumero(q);
  if (digitos === null) return null;
  const mismos = filas.filter((f) => digitosDeNumero(f.numero) === digitos);
  return mismos.length === 1 ? mismos[0].id : null;
}

/** `clientes.proveedor_login` en palabras para la ficha. */
export function comoSeRegistro(proveedor: string | null): string {
  if (!proveedor) return "—";
  if (proveedor === "email") return "Correo y contraseña";
  if (proveedor === "google") return "Google";
  return proveedor.charAt(0).toUpperCase() + proveedor.slice(1);
}
