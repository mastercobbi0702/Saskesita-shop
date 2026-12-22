/**
 * Códigos TOTP (RFC 6238) para las pruebas de verificación en dos pasos: hacen
 * lo mismo que la aplicación de autenticación (HMAC-SHA1, pasos de 30 s y
 * 6 dígitos), sin dependencias nuevas.
 */
import { createHmac } from "node:crypto";

const PASO_MS = 30_000;
const ALFABETO = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function base32ABytes(secreto: string): Buffer {
  const limpio = secreto.toUpperCase().replace(/[\s=]/g, "");
  let bits = 0;
  let valor = 0;
  const bytes: number[] = [];
  for (const letra of limpio) {
    const i = ALFABETO.indexOf(letra);
    if (i === -1)
      throw new Error(`codigoTotp: el secreto no es base32 («${letra}»)`);
    valor = (valor << 5) | i;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((valor >>> bits) & 0xff);
    }
  }
  return Buffer.from(bytes);
}

/** Código de 6 dígitos de la ventana de 30 s en la que cae `ahoraMs`. */
export function codigoTotp(
  secretoBase32: string,
  ahoraMs: number = Date.now(),
): string {
  const contador = Buffer.alloc(8);
  contador.writeBigUInt64BE(BigInt(Math.floor(ahoraMs / PASO_MS)));
  const hmac = createHmac("sha1", base32ABytes(secretoBase32))
    .update(contador)
    .digest();
  const desfase = hmac[hmac.length - 1] & 0x0f;
  const numero = hmac.readUInt32BE(desfase) & 0x7fffffff;
  return String(numero % 1_000_000).padStart(6, "0");
}

/**
 * Espera a que empiece la siguiente ventana de 30 s: así un segundo `verify`
 * no reutiliza el código de la ventana anterior (Supabase lo rechaza).
 */
export function esperarVentanaNueva(): Promise<void> {
  const falta = PASO_MS - (Date.now() % PASO_MS);
  return new Promise((listo) => setTimeout(listo, falta + 50));
}
