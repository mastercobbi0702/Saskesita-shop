/**
 * Carga de entorno para las pruebas de integración / RLS.
 *
 * Lee `.env.local` (URL + claves de la Supabase LOCAL en Docker) y, si existe,
 * `.env.test.local`. NO usa dotenv para no añadir dependencias: parsea las dos
 * líneas `CLAVE=valor` que necesitamos a mano.
 *
 * Las pruebas de integración/RLS solo tienen sentido contra una base de datos
 * real (la Supabase local). `dbDisponible()` permite que esas suites se SALTEN
 * de forma elegante cuando no hay BD (p. ej. en un CI sin Docker), de modo que
 * `vitest run` siga en verde corriendo solo unit + contract.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { exigirSesion, faltaSesion } from "./sesion";

function leerEnv(archivo: string): Record<string, string> {
  try {
    const texto = readFileSync(resolve(process.cwd(), archivo), "utf8");
    const out: Record<string, string> = {};
    for (const linea of texto.split("\n")) {
      const limpia = linea.trim();
      if (!limpia || limpia.startsWith("#")) continue;
      const i = limpia.indexOf("=");
      if (i === -1) continue;
      const clave = limpia.slice(0, i).trim();
      let valor = limpia.slice(i + 1).trim();
      if (
        (valor.startsWith('"') && valor.endsWith('"')) ||
        (valor.startsWith("'") && valor.endsWith("'"))
      ) {
        valor = valor.slice(1, -1);
      }
      out[clave] = valor;
    }
    return out;
  } catch {
    return {};
  }
}

const local = leerEnv(".env.local");
const test = leerEnv(".env.test.local");
const fuente = { ...local, ...test, ...process.env };

export const entorno = {
  url: fuente.SUPABASE_TEST_URL ?? fuente.NEXT_PUBLIC_SUPABASE_URL ?? "",
  anonKey:
    fuente.SUPABASE_TEST_ANON_KEY ?? fuente.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
  serviceKey:
    fuente.SUPABASE_TEST_SERVICE_ROLE_KEY ??
    fuente.SUPABASE_SERVICE_ROLE_KEY ??
    "",
};

/**
 * ¿Hay credenciales suficientes para hablar con una BD real? Solo exige URL +
 * service_role (la siembra usa service_role; los inicios de sesión, la anon).
 * Con `EXIGIR_SESION=1` (CI nocturno, B7 T1) no dice «no»: lanza, para que la
 * prueba falle en lugar de saltarse (tests/helpers/sesion.ts).
 */
export function credencialesPresentes(): boolean {
  const hay = Boolean(entorno.url && entorno.serviceKey && entorno.anonKey);
  if (!hay && exigirSesion()) {
    throw faltaSesion("la Supabase local (URL y claves en .env.local o en el entorno)");
  }
  return hay;
}

/**
 * Marca única por corrida para aislar y limpiar los datos de prueba. Solo
 * letras/dígitos (sin `_`, que en `LIKE` es comodín) y se separa con `-` de los
 * sufijos, para que `like('email', MARCA + '-%')` borre exactamente lo nuestro.
 */
// «qa0…»: el 0 garantiza un dígito (buscar_catalogo exige exactas las
// palabras con dígito; Sección 6 §4.3).
export const MARCA = `qa0${Date.now().toString(36)}${process.hrtime
  .bigint()
  .toString(36)
  .slice(-4)}`;

/**
 * B7 T2 (decisión M11): la pasada de toda la suite con la tienda encendida y los permisos reales
 * (`TIENDA_ENCENDIDA=1`; tests/global-encendida.ts). Una spec que solo vale con la tienda apagada
 * se salta con `test.skip(TIENDA_ENCENDIDA, "<motivo>")` y, si la hay, afirma lo equivalente
 * con la tienda encendida.
 */
export const TIENDA_ENCENDIDA = process.env.TIENDA_ENCENDIDA === "1";
