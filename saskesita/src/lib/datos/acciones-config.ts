"use server";

import { revalidateTag } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { obtenerUsuarioAdmin } from "@/lib/auth/roles";
import { CLAVES_LEGALES } from "@/lib/legales/documentos";
import { LONGITUD_MAX_CONTENIDO_LEGAL } from "@/lib/legales/formato";
import { esClabeValida, normalizarClabe } from "@/lib/validacion";
import type { Json } from "@/types/supabase";

/**
 * Server Actions de la sección de Configuración del panel.
 *
 * Guardan valores en la tabla `configuracion` (clave/valor jsonb). Solo la
 * administradora puede escribir: se valida con `obtenerUsuarioAdmin()` y la
 * política RLS `configuracion_admin_all` (basada en `es_admin()`) refuerza el
 * control del lado de la base de datos.
 */

export type ResultadoConfig = { ok: true } | { ok: false; error: string };

/** Claves de configuración que esta acción acepta editar. */
const CLAVES_PERMITIDAS = new Set<string>([
  "tarifas_envio",
  "umbral_envio_gratis",
  "datos_bancarios",
  "contacto",
  "textos_legales",
  // Documentos legales editables (/panel/legales): legal_terminos,
  // legal_aviso_privacidad y legal_devoluciones, con valor { contenido }.
  ...CLAVES_LEGALES,
]);

/** Paqueterías válidas para las tarifas de envío (deben coincidir con `Paqueteria`). */
const PAQUETERIAS_TARIFA = ["estafeta", "fedex", "correos"] as const;

function esObjetoPlano(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Número finito y no negativo (los montos/tarifas no pueden ser negativos). */
function esMontoValido(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v) && v >= 0;
}

/**
 * Valida y NORMALIZA la estructura de `valorJson` según la clave, para no
 * guardar formas que luego rompan el cálculo de envío o la lectura del jsonb.
 * Devuelve el valor normalizado (solo los campos esperados) o un error claro.
 */
function validarValorConfig(
  clave: string,
  valor: unknown,
): { ok: true; valor: unknown } | { ok: false; error: string } {
  switch (clave) {
    case "tarifas_envio": {
      // Debe ser un objeto con una tarifa numérica (≥ 0) por cada paquetería.
      if (!esObjetoPlano(valor)) {
        return {
          ok: false,
          error: "Las tarifas de envío deben ser un objeto.",
        };
      }
      const normalizado: Record<string, number> = {};
      for (const paq of PAQUETERIAS_TARIFA) {
        if (!esMontoValido(valor[paq])) {
          return {
            ok: false,
            error: `La tarifa de "${paq}" debe ser un número mayor o igual a 0.`,
          };
        }
        normalizado[paq] = valor[paq];
      }
      return { ok: true, valor: normalizado };
    }

    case "umbral_envio_gratis": {
      // Forma esperada por la lectura del checkout: { monto: number }.
      if (!esObjetoPlano(valor) || !esMontoValido(valor.monto)) {
        return {
          ok: false,
          error:
            "El umbral de envío gratis debe ser un número mayor o igual a 0.",
        };
      }
      return { ok: true, valor: { monto: valor.monto } };
    }

    case "datos_bancarios": {
      if (
        !esObjetoPlano(valor) ||
        typeof valor.banco !== "string" ||
        typeof valor.clabe !== "string" ||
        typeof valor.titular !== "string"
      ) {
        return {
          ok: false,
          error:
            "Los datos bancarios requieren banco, CLABE y titular en texto.",
        };
      }
      // De estos tres datos depende cobrar: la clienta transfiere a lo que se
      // guarde aquí. Por eso no basta con que sean texto.
      const banco = valor.banco.trim();
      const titular = valor.titular.trim();
      const clabe = normalizarClabe(valor.clabe);
      if (!banco || !titular) {
        return {
          ok: false,
          error: "Escribe el nombre del banco y el del titular de la cuenta.",
        };
      }
      if (!/^\d{18}$/.test(clabe)) {
        return { ok: false, error: "La CLABE debe tener exactamente 18 dígitos." };
      }
      if (!esClabeValida(clabe)) {
        return {
          ok: false,
          error:
            "Esa CLABE no es válida: su dígito verificador no cuadra. Revisa que no se haya cambiado o saltado ningún número.",
        };
      }
      return { ok: true, valor: { banco, clabe, titular } };
    }

    case "contacto": {
      if (
        !esObjetoPlano(valor) ||
        typeof valor.whatsapp !== "string" ||
        typeof valor.email !== "string" ||
        typeof valor.ciudad !== "string"
      ) {
        return {
          ok: false,
          error: "El contacto requiere WhatsApp, email y ciudad en texto.",
        };
      }
      // Facebook e Instagram son opcionales (URLs de redes); se guardan vacíos
      // si no se capturan. Solo validamos que, si vienen, sean texto.
      if (
        (valor.facebook !== undefined && typeof valor.facebook !== "string") ||
        (valor.instagram !== undefined && typeof valor.instagram !== "string")
      ) {
        return {
          ok: false,
          error: "Facebook e Instagram deben ser texto (URL).",
        };
      }
      return {
        ok: true,
        valor: {
          whatsapp: valor.whatsapp,
          email: valor.email,
          ciudad: valor.ciudad,
          facebook: typeof valor.facebook === "string" ? valor.facebook : "",
          instagram: typeof valor.instagram === "string" ? valor.instagram : "",
        },
      };
    }

    case "textos_legales": {
      if (
        !esObjetoPlano(valor) ||
        typeof valor.aviso_privacidad !== "string" ||
        typeof valor.terminos !== "string" ||
        typeof valor.politica_preventa !== "string"
      ) {
        return {
          ok: false,
          error:
            "Los textos legales requieren aviso, términos y política en texto.",
        };
      }
      return {
        ok: true,
        valor: {
          aviso_privacidad: valor.aviso_privacidad,
          terminos: valor.terminos,
          politica_preventa: valor.politica_preventa,
        },
      };
    }

    case "legal_terminos":
    case "legal_aviso_privacidad":
    case "legal_devoluciones": {
      // Documento legal editable: { contenido: string } en el mini-formato de
      // src/lib/legales/formato.ts. Se renderiza SIEMPRE como texto (JSX), por
      // lo que aquí solo se valida presencia y longitud razonable.
      if (!esObjetoPlano(valor) || typeof valor.contenido !== "string") {
        return {
          ok: false,
          error: "El documento legal requiere su contenido en texto.",
        };
      }
      // Normalizamos saltos de línea de Windows para que el parser y el
      // contador de caracteres del editor vean lo mismo.
      const contenido = valor.contenido.replace(/\r\n/g, "\n");
      if (contenido.trim().length === 0) {
        return {
          ok: false,
          error:
            "El contenido no puede estar vacío. Si quieres volver al texto oficial, conserva el documento sin guardar.",
        };
      }
      if (contenido.length > LONGITUD_MAX_CONTENIDO_LEGAL) {
        return {
          ok: false,
          error: `El contenido supera el máximo de ${LONGITUD_MAX_CONTENIDO_LEGAL.toLocaleString("es-MX")} caracteres.`,
        };
      }
      return { ok: true, valor: { contenido } };
    }

    default:
      return { ok: false, error: "Clave de configuración no válida." };
  }
}

/**
 * Guarda (upsert) el valor jsonb de una clave de configuración.
 *
 * `valorJson` es la forma ya validada por el formulario (objeto plano). Se
 * envía como jsonb a Supabase. Si la clave no existe se inserta; si existe se
 * actualiza, vía `upsert` sobre la PK `clave`.
 */
export async function guardarConfigAction(
  clave: string,
  valorJson: unknown,
): Promise<ResultadoConfig> {
  // Validación de permisos del lado del servidor.
  const admin = await obtenerUsuarioAdmin();
  if (!admin || !admin.activo || admin.rol !== "administradora") {
    return { ok: false, error: "No tienes permiso para esta acción." };
  }

  if (!CLAVES_PERMITIDAS.has(clave)) {
    return { ok: false, error: "Clave de configuración no válida." };
  }

  // Validamos/normalizamos la forma del jsonb según la clave: así no guardamos
  // basura que luego rompa el cálculo de envío o la lectura de la config.
  const validado = validarValorConfig(clave, valorJson);
  if (!validado.ok) {
    return { ok: false, error: validado.error };
  }

  const supabase = await createClient();

  // Upsert sobre la PK `clave`: inserta si no existe, actualiza si ya está.
  const { error } = await supabase
    .from("configuracion")
    .upsert({ clave, valor: validado.valor as Json }, { onConflict: "clave" });

  if (error) {
    return { ok: false, error: "No se pudo guardar la configuración." };
  }

  // La config (envío, datos bancarios, contacto) está cacheada vía
  // obtenerConfigCheckout (tag "config"); invalidamos para que el cambio
  // aplique de inmediato en el checkout y la tienda.
  revalidateTag("config", "max");

  // Los documentos legales editables se cachean aparte (tag "legales", ver
  // obtenerContenidosLegales); al guardarlos, la página /legal/* debe
  // reflejar el texto nuevo de inmediato.
  if (clave.startsWith("legal_")) {
    revalidateTag("legales", "max");
  }
  return { ok: true };
}
