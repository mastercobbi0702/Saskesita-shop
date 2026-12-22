"use server";

import { updateTag } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { crearClienteAdmin } from "@/lib/supabase/admin";
import { obtenerUsuarioAdmin } from "@/lib/auth/roles";
import {
  CLAVES_FASE3,
  CLAVES_PARCIALES,
  compuertasMercadoPago,
  pendientesDelBorrador,
  validarClaveFase3,
} from "@/lib/config/fase3";
import { CLAVES_LEGALES } from "@/lib/legales/documentos";
import { LONGITUD_MAX_CONTENIDO_LEGAL } from "@/lib/legales/formato";
import { capturarError } from "@/lib/observabilidad";
import { validarPortada } from "@/lib/portada/marquesina";
import { exigirMismoOrigen } from "@/lib/seguridad/origen";
import { esClabeValida, esCorreoValido, normalizarClabe } from "@/lib/validacion";
import type { Json } from "@/types/supabase";
import { leerCompuertasMercadoPago } from "./configuracion-fase3";
import { avisarDespues, fallo, resolverRpc, type ResultadoPanel } from "./resultado-panel";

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
  // Documentos legales editables (/panel/legales): legal_terminos,
  // legal_aviso_privacidad y legal_devoluciones, con valor { contenido }.
  ...CLAVES_LEGALES,
  // Fase 3 (mapa §3.4). `pedido_confiable` no: la escribe el encendido (3k).
  ...CLAVES_FASE3,
  // Fase 6: marquesina de la portada (spec panel-hoy §5) e interruptor S6-4 (lo lee la 7b).
  "portada",
  "mostrar_agotados",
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
      // B7-bis T7 (P16/5): el pie, /contacto y los botones arman `mailto:` y `wa.me` con esto; mal
      // escritos quedaban enlaces muertos. Vacíos se aceptan: la tienda web solo oculta el dato.
      const email = valor.email.trim();
      const whatsapp = valor.whatsapp.trim();
      if (email && !esCorreoValido(email)) {
        return { ok: false, error: "El correo no es válido: escríbelo completo, como nombre@dominio.com." };
      }
      // wa.me necesita la lada del país: 52 (o 521, el 1 de celular) y los 10 dígitos, que en México
      // no empiezan con 0 ni con 1. Es la regla de telefonoMx (validacion.ts) y crear_pedido (0046),
      // pero aquí la lada es obligatoria.
      if (whatsapp && !(/^[\d\s+().-]+$/.test(whatsapp) && /^521?[2-9]\d{9}$/.test(whatsapp.replace(/\D/g, "")))) {
        return { ok: false, error: "Escribe el WhatsApp con la lada de México: +52 y los 10 dígitos." };
      }
      return {
        ok: true,
        valor: {
          whatsapp,
          email,
          ciudad: valor.ciudad,
          facebook: typeof valor.facebook === "string" ? valor.facebook : "",
          instagram: typeof valor.instagram === "string" ? valor.instagram : "",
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
      // B6 T7 (D11): guardar el Aviso de privacidad es publicarlo, así que no se publica
      // con los corchetes del borrador; mismo mensaje que publicarTerminosAction.
      if (clave === "legal_aviso_privacidad") {
        const pendientes = pendientesDelBorrador(contenido);
        if (pendientes.length > 0) {
          return {
            ok: false,
            error: `Antes de publicar, llena o borra lo que está entre corchetes: ${pendientes.slice(0, 5).join(" · ")}`,
          };
        }
      }
      return { ok: true, valor: { contenido } };
    }

    case "portada":
      return validarPortada(valor);

    case "mostrar_agotados":
      return typeof valor === "boolean"
        ? { ok: true, valor }
        : { ok: false, error: "«Mostrar agotados» debe ser sí o no." };

    default:
      return validarClaveFase3(clave, valor) ?? { ok: false, error: "Clave de configuración no válida." };
  }
}

type Cliente = Awaited<ReturnType<typeof createClient>>;

const SIN_PERMISO: ResultadoConfig = { ok: false, error: "No tienes permiso para esta acción." };

async function esAdministradora(): Promise<boolean> {
  const admin = await obtenerUsuarioAdmin();
  return Boolean(admin && admin.activo && admin.rol === "administradora");
}

/**
 * Bitácora de Configuración (spec §8.7: los modos legales y los días quedan
 * registrados): una fila en auditoria_pedidos con la actora, antes y después.
 */
async function anotarBitacora(supabase: Cliente, clave: string, antes: unknown, despues: unknown): Promise<void> {
  const { data } = await supabase.auth.getUser();
  const servicio = crearClienteAdmin();
  // shortcut: la escribe el servidor después del upsert; si falla, el cambio queda y solo se avisa (Cambios propuestos, C1: trigger en la BD).
  const r = servicio
    ? await servicio.from("auditoria_pedidos").insert({
        tabla: "configuracion",
        registro_id: null,
        accion: "UPDATE",
        datos_antes: { clave, valor: antes } as Json,
        datos_despues: { clave, valor: despues } as Json,
        actor_auth_uid: data.user?.id ?? null,
      })
    : { error: new Error("sin service role") };
  if (r.error) capturarError("panel.config.bitacora", r.error, { clave });
}

/** Upsert de una clave ya validada: mezcla sub-claves, revisa compuertas y deja bitácora. */
async function escribirClave(supabase: Cliente, clave: string, valor: unknown): Promise<ResultadoConfig> {
  const { data: actual, error: errLeer } = await supabase
    .from("configuracion")
    .select("valor")
    .eq("clave", clave)
    .maybeSingle<{ valor: unknown }>();
  if (errLeer) return { ok: false, error: "No se pudo leer la configuración actual." };

  let nuevo = valor;
  if (CLAVES_PARCIALES.has(clave)) {
    if (!esObjetoPlano(actual?.valor)) {
      return { ok: false, error: "Falta la configuración base de esta clave: ¿se aplicó la 0036?" };
    }
    nuevo = { ...actual.valor, ...(valor as Record<string, unknown>) };
  }

  if (clave === "mercadopago" && esObjetoPlano(nuevo) && nuevo.activo === true) {
    const faltan = compuertasMercadoPago(await leerCompuertasMercadoPago(supabase)).filter((c) => !c.ok);
    if (faltan.length > 0) {
      return {
        ok: false,
        error: `Todavía no se puede encender Mercado Pago. ${faltan.map((c) => c.texto).join(" ")}`,
      };
    }
  }

  const { error } = await supabase
    .from("configuracion")
    .upsert({ clave, valor: nuevo as Json }, { onConflict: "clave" });
  if (error) return { ok: false, error: "No se pudo guardar la configuración." };

  await anotarBitacora(supabase, clave, actual?.valor ?? null, nuevo);

  // La config (envío, datos bancarios, contacto, proveedor…) está cacheada con
  // el tag "config"; los documentos legales, con "legales".
  updateTag("config");
  if (clave.startsWith("legal_")) updateTag("legales");
  // Fase 6: la marquesina se cachea aparte (obtenerMarquesina).
  if (clave === "portada") updateTag("portada");
  // S6-4: cambia qué listan el catálogo y la búsqueda (fase 7b).
  if (clave === "mostrar_agotados") {
    updateTag("productos");
    updateTag("catalogo");
  }
  return { ok: true };
}

/**
 * Guarda (upsert) el valor jsonb de una clave de configuración. Solo la
 * administradora; la RLS `configuracion_admin_all` refuerza en la BD.
 */
export async function guardarConfigAction(clave: string, valorJson: unknown): Promise<ResultadoConfig> {
  await exigirMismoOrigen();
  if (!(await esAdministradora())) return SIN_PERMISO;
  if (!CLAVES_PERMITIDAS.has(clave)) return { ok: false, error: "Clave de configuración no válida." };

  // Validamos/normalizamos la forma del jsonb según la clave: así no guardamos
  // basura que luego rompa el cálculo de envío o la lectura de la config.
  const validado = validarValorConfig(clave, valorJson);
  if (!validado.ok) return { ok: false, error: validado.error };

  return escribirClave(await createClient(), clave, validado.valor);
}

/**
 * Reglas legales (A.3, A.1.1, A.5): dependen del visto bueno del abogado. Se
 * validan las cuatro antes de escribir ninguna; cada una deja su bitácora.
 */
export async function guardarReglasLegalesAction(r: {
  regla: string;
  legado: string;
  tope: string;
  envioExtraPagaClienta: boolean;
  consentimientoClabe: boolean;
  revocacionDescuentaEnvio: boolean;
}): Promise<ResultadoConfig> {
  await exigirMismoOrigen();
  if (!(await esAdministradora())) return SIN_PERMISO;
  const cambios: [string, unknown][] = [
    ["preventa_no_liquidada", r.regla],
    ["preventa_no_liquidada_legado", r.legado],
    ["plazos", { pena_preventa_tope: r.tope, envio_extra_lo_paga_clienta: r.envioExtraPagaClienta }],
    [
      "banderas_legales",
      { consentimiento_expreso_clabe: r.consentimientoClabe, revocacion_descuenta_envio: r.revocacionDescuentaEnvio },
    ],
  ];
  const validados: [string, unknown][] = [];
  for (const [clave, valor] of cambios) {
    const v = validarValorConfig(clave, valor);
    if (!v.ok) return { ok: false, error: v.error };
    validados.push([clave, v.valor]);
  }
  const supabase = await createClient();
  for (const [clave, valor] of validados) {
    const res = await escribirClave(supabase, clave, valor);
    if (!res.ok) return res;
  }
  return { ok: true };
}

/**
 * «Enviar prueba» / «Enviar prueba programada» (3f, compuerta del encendido).
 * La inmediata la manda el trabajador al responder; la programada, el job de 5 minutos.
 */
export async function enviarPruebaCorreoAction(programado: boolean): Promise<ResultadoPanel<number>> {
  await exigirMismoOrigen();
  const supabase = await createClient();
  const r = resolverRpc<number>(await supabase.rpc("enviar_aviso_prueba", { p_programado: programado }));
  if (r.ok && !programado) avisarDespues();
  return r;
}

/**
 * Agrega un día inhábil propio (A.2): alarga los plazos de la clienta, no los de la tienda.
 * Fecha y motivo se revisan aquí con texto propio (H11): el de `MOTIVO_INVALIDO`
 * («Elige un motivo de la lista.») confunde ante una fecha mala; la BD vuelve a validar.
 */
export async function agregarDiaInhabilAction(e: { fecha: string; motivo: string }): Promise<ResultadoPanel> {
  await exigirMismoOrigen();
  const motivo = typeof e?.motivo === "string" ? e.motivo.trim() : "";
  // El viaje de ida y vuelta por Date rechaza también 2026-02-30 (que Postgres no recibiría).
  if (typeof e?.fecha !== "string" || new Date(`${e.fecha}T00:00:00Z`).toJSON()?.slice(0, 10) !== e.fecha) {
    return { ok: false, codigo: "MOTIVO_INVALIDO", error: "La fecha no es válida." };
  }
  if (motivo.length < 3 || motivo.length > 120) {
    return { ok: false, codigo: "MOTIVO_INVALIDO", error: "El motivo debe tener de 3 a 120 caracteres." };
  }
  const supabase = await createClient();
  return resolverRpc(await supabase.rpc("agregar_dia_inhabil", { p_fecha: e.fecha, p_motivo: motivo }));
}

/**
 * Publica una versión de los Términos (A.3; spec §8.7): queda inmutable en
 * `terminos_versiones` y es la que acepta cada pedido nuevo. No se publica un
 * texto con marcadores del borrador legal (`[DATO…]`, `[VARIANTE…]`…).
 */
export async function publicarTerminosAction(e: {
  version: string;
  texto: string;
  incluyePenaL2: boolean;
}): Promise<ResultadoPanel<{ version: string; publicado_en: string; sha256: string }>> {
  await exigirMismoOrigen();
  const texto = e.texto.replace(/\r\n/g, "\n");
  const pendientes = pendientesDelBorrador(texto);
  if (pendientes.length > 0) {
    return {
      ok: false,
      codigo: "TEXTO_CON_PENDIENTES",
      error: `Antes de publicar, llena o borra lo que está entre corchetes: ${pendientes.slice(0, 5).join(" · ")}`,
    };
  }
  if (texto.length > LONGITUD_MAX_CONTENIDO_LEGAL) return fallo("VERSION_INVALIDA");
  const supabase = await createClient();
  const r = resolverRpc<{ version: string; publicado_en: string; sha256: string }>(
    await supabase.rpc("publicar_terminos", {
      p_version: e.version.trim(),
      p_texto: texto,
      p_incluye_pena_l2: e.incluyePenaL2,
    }),
  );
  if (r.ok) {
    // /legal/terminos (3h) y la versión vigente de obtener_config_publica.
    updateTag("legales");
    updateTag("config");
  }
  return r;
}
