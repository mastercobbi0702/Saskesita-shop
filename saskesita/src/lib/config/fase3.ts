import { NOMBRE_PAQUETERIA } from "@/lib/checkout/entrega";
import { esCorreoValido } from "@/lib/validacion";
import type { Paqueteria } from "@/types/database";

/**
 * Validación pura de las claves de configuración de la fase 3 (spec pedido
 * confiable §8.7; mapa §3.4; A.3, A.5). La usan la Server Action de
 * Configuración y sus formularios. `faltantesProveedor` es el espejo de
 * `_proveedor_completo` (0036 §A); la prueba `proveedor-espejo` los compara.
 */

export const PAQUETERIAS: Paqueteria[] = ["estafeta", "fedex", "correos"];

type Resultado = { ok: true; valor: unknown } | { ok: false; error: string };

const obj = (v: unknown): Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const txt = (v: unknown): string => (typeof v === "string" ? v : "");
const esBool = (v: unknown): v is boolean => typeof v === "boolean";

// ── Proveedor (A.5, decisión 4) ───────────────────────────────────────────────

export interface DomicilioProveedor {
  calle: string;
  numero: string;
  colonia: string;
  cp: string;
  municipio: string;
  estado: string;
}

export interface Proveedor {
  nombre_comercial: string;
  tipo_persona: string;
  titular_o_razon_social: string;
  rfc: string;
  domicilio: DomicilioProveedor;
  telefono: string;
  correo: string;
}

export function leerProveedor(v: unknown): Proveedor {
  const o = obj(v);
  const d = obj(o.domicilio);
  return {
    nombre_comercial: txt(o.nombre_comercial),
    tipo_persona: txt(o.tipo_persona),
    titular_o_razon_social: txt(o.titular_o_razon_social),
    rfc: txt(o.rfc),
    domicilio: {
      calle: txt(d.calle),
      numero: txt(d.numero),
      colonia: txt(d.colonia),
      cp: txt(d.cp),
      municipio: txt(d.municipio),
      estado: txt(d.estado),
    },
    telefono: txt(o.telefono),
    correo: txt(o.correo),
  };
}

export function normalizarProveedor(p: Proveedor): Proveedor {
  const d = p.domicilio;
  return {
    nombre_comercial: p.nombre_comercial.trim(),
    tipo_persona: p.tipo_persona.trim(),
    titular_o_razon_social: p.titular_o_razon_social.trim(),
    rfc: p.rfc.trim().toUpperCase(),
    domicilio: {
      calle: d.calle.trim(),
      numero: d.numero.trim(),
      colonia: d.colonia.trim(),
      cp: d.cp.replace(/\D/g, ""),
      municipio: d.municipio.trim(),
      estado: d.estado.trim(),
    },
    telefono: p.telefono.replace(/\D/g, ""),
    correo: p.correo.trim().toLowerCase(),
  };
}

/** Lo que le falta para el encendido; `[]` = completo. Mismas reglas que `_proveedor_completo`. */
export function faltantesProveedor(p: Proveedor): string[] {
  const f: string[] = [];
  const vacio = (s: string) => s.trim().length === 0;
  if (p.nombre_comercial.trim().length < 2) f.push("nombre comercial");
  if (p.tipo_persona !== "fisica" && p.tipo_persona !== "moral") f.push("tipo de persona");
  if (p.titular_o_razon_social.trim().length < 3) f.push("titular o razón social");
  if (!/^[A-ZÑ&]{3,4}[0-9]{6}[A-Z0-9]{3}$/.test(p.rfc.trim().toUpperCase())) f.push("RFC de 12 o 13 caracteres");
  const d = p.domicilio;
  if (vacio(d.calle)) f.push("calle");
  if (vacio(d.numero)) f.push("número");
  if (vacio(d.colonia)) f.push("colonia");
  if (!/^[0-9]{5}$/.test(d.cp)) f.push("código postal de 5 dígitos");
  if (vacio(d.municipio)) f.push("municipio");
  if (vacio(d.estado)) f.push("estado");
  if (!/^[0-9]{10}$/.test(p.telefono.replace(/[^0-9]/g, ""))) f.push("teléfono de 10 dígitos");
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/i.test(p.correo)) f.push("correo");
  return f;
}

// ── Tiempos de entrega y tarifas desde 4 piezas (A.5, decisión 8) ────────────

export interface TiemposEntrega {
  paqueteria: Record<Paqueteria, { min: number; max: number }>;
  acapulco: string;
}

export function leerTiempos(v: unknown): TiemposEntrega {
  const o = obj(v);
  const pq = obj(o.paqueteria);
  const paqueteria = Object.fromEntries(
    PAQUETERIAS.map((k) => {
      const r = obj(pq[k]);
      return [k, { min: Number(r.min ?? 0) || 0, max: Number(r.max ?? 0) || 0 }];
    }),
  ) as TiemposEntrega["paqueteria"];
  return { paqueteria, acapulco: txt(o.acapulco) };
}

export function faltantesTiempos(t: TiemposEntrega): string[] {
  const f: string[] = [];
  for (const k of PAQUETERIAS) {
    const { min, max } = t.paqueteria[k];
    if (!Number.isInteger(min) || !Number.isInteger(max) || min < 1 || max > 60 || min > max) {
      f.push(`${NOMBRE_PAQUETERIA[k]}: días hábiles de 1 a 60, con el mínimo menor o igual al máximo.`);
    }
  }
  const a = t.acapulco.trim();
  if (a.length < 3 || a.length > 200) f.push("Escribe cómo es la entrega en Acapulco (3 a 200 caracteres).");
  return f;
}

export function leerTarifasDesde4(v: unknown): Record<Paqueteria, number> {
  const o = obj(v);
  return Object.fromEntries(PAQUETERIAS.map((k) => [k, Number(o[k] ?? 0) || 0])) as Record<Paqueteria, number>;
}

export function validarTarifasDesde4(t: Record<Paqueteria, unknown>): string | null {
  for (const k of PAQUETERIAS) {
    const m = t[k];
    if (typeof m !== "number" || !Number.isFinite(m) || m <= 0 || m > 10_000) {
      return `La tarifa desde 4 piezas de ${NOMBRE_PAQUETERIA[k]} debe ser mayor que 0.`;
    }
  }
  return null;
}

// ── Correos de la tienda (D5) ─────────────────────────────────────────────────

export function normalizarCorreosTienda(
  lista: unknown,
): { ok: true; correos: string[] } | { ok: false; error: string } {
  if (!Array.isArray(lista)) return { ok: false, error: "Los correos de la tienda deben ser una lista." };
  const correos = [...new Set(lista.map((c) => txt(c).trim().toLowerCase()).filter(Boolean))];
  const malo = correos.find((c) => !esCorreoValido(c));
  if (malo) return { ok: false, error: `«${malo}» no es un correo válido.` };
  if (correos.length > 5) return { ok: false, error: "Escribe como máximo 5 correos." };
  return { ok: true, correos };
}

// ── Términos y Mercado Pago (A.3; mapa §6) ────────────────────────────────────

/**
 * Marcadores del borrador legal que no deben publicarse: «[DATO…», «[VARIANTE…»,
 * «[VALIDAR…», y también las notas que empiezan en minúscula o con una palabra
 * normal («[Con la VARIANTE B…]», «[El abogado decide…]», «[se quita si…]»).
 * Un corchete cuenta si trae 3 MAYÚSCULAS seguidas o una de las palabras de las notas.
 */
const NOTA_DEL_BORRADOR = /abogad|dueñ|variante|validar|b[oó]rr|se quita|criterio/i;
export function pendientesDelBorrador(texto: string): string[] {
  const corchetes = texto.match(/\[[^\]\n]{1,200}\]?/g) ?? [];
  return [...new Set(corchetes.filter((c) => /[A-ZÁÉÍÓÚÜÑ]{3,}/.test(c) || NOTA_DEL_BORRADOR.test(c)))];
}

/** ¿Los Términos ya traen la cláusula de Mercado Pago (sin el marcador del borrador)? */
export function incluyeMercadoPago(texto: string | null): boolean {
  return !!texto && /Mercado Pago/.test(texto) && !/\[SOLO CUANDO SE ACTIVE MERCADO PAGO/i.test(texto);
}

export interface EstadoCompuertasMp {
  token: boolean;
  secreto: boolean;
  tiendaActiva: boolean;
  terminos: string | null;
}

export interface Compuerta {
  clave: "token" | "secreto" | "tienda" | "terminos";
  ok: boolean;
  texto: string;
}

export function compuertasMercadoPago(e: EstadoCompuertasMp): Compuerta[] {
  return [
    { clave: "token", ok: e.token, texto: "Falta MERCADOPAGO_ACCESS_TOKEN de producción en Vercel." },
    {
      clave: "secreto",
      ok: e.secreto,
      texto: "Falta MERCADOPAGO_WEBHOOK_SECRET y dar de alta el webhook en la cuenta de Mercado Pago de la dueña.",
    },
    { clave: "tienda", ok: e.tiendaActiva, texto: "Primero se enciende la tienda nueva (pedido confiable)." },
    {
      clave: "terminos",
      ok: incluyeMercadoPago(e.terminos),
      texto: "Los Términos vigentes no mencionan Mercado Pago: publica una versión con la cláusula 4.1 completa.",
    },
  ];
}

export function siguienteVersion(vigente: string | null): string {
  if (!vigente || !/^\d+\.\d+$/.test(vigente)) return "1.0";
  const [mayor, menor] = vigente.split(".").map(Number);
  return `${mayor}.${menor + 1}`;
}

// ── Las claves que escribe el panel (mapa §3.4) ───────────────────────────────

export const CLAVES_FASE3 = [
  "avisos",
  "horario_atencion",
  "proveedor",
  "tiempos_entrega",
  "tarifas_envio_desde_4",
  "preventa_no_liquidada",
  "preventa_no_liquidada_legado",
  "banderas_legales",
  "compensaciones_preventa",
  "mercadopago",
  "plazos",
  // B4 T5 (D1): el tope del descuento por daño de una devolución.
  "devoluciones",
] as const;

/** Claves de las que el panel cambia solo unas sub-claves: se mezclan con el valor actual. */
export const CLAVES_PARCIALES = new Set<string>(["plazos", "compensaciones_preventa"]);

/**
 * B4 T5 (D1; T&C 8.5 «A DEFINIR CON EL ABOGADO»): % del tope del descuento por daño, leído
 * EXACTAMENTE como lo lee `_recibir_devolucion` (0048 §4.1; B4 T6): el número de la clave (JSON
 * número o texto) escrito con 1 a 3 enteros y hasta 4 decimales, acotado a 1–50. Lo demás
 * (negativo, texto, vacío, desmesurado) es el 20 % de omisión.
 */
const PCT_TOPE = /^[0-9]{1,3}(\.[0-9]{1,4})?$/;
export function leerTopeDescuento(v: unknown): number {
  const pct = obj(v).descuento_dano_tope_pct;
  const texto = typeof pct === "number" ? String(pct) : typeof pct === "string" ? pct : "";
  return PCT_TOPE.test(texto) ? Math.min(Math.max(Number(texto), 1), 50) : 20;
}

const REGLAS = ["retener", "saldo_a_favor"];
const TOPES = ["todo_lo_adelantado", "anticipo_minimo"];

export function validarClaveFase3(clave: string, valor: unknown): Resultado | null {
  const o = obj(valor);
  switch (clave) {
    case "avisos": {
      if (!esBool(o.pausado)) return { ok: false, error: "Falta indicar si los avisos están en pausa." };
      const c = normalizarCorreosTienda(o.correos_tienda);
      return c.ok ? { ok: true, valor: { pausado: o.pausado, correos_tienda: c.correos } } : c;
    }
    case "horario_atencion": {
      const t = txt(o.texto).trim();
      return t.length >= 5 && t.length <= 120
        ? { ok: true, valor: { texto: t } }
        : { ok: false, error: "El horario debe tener de 5 a 120 caracteres." };
    }
    case "proveedor": {
      const p = normalizarProveedor(leerProveedor(valor));
      const f = faltantesProveedor(p);
      return f.length > 0 ? { ok: false, error: `Faltan o no son válidos: ${f.join(", ")}.` } : { ok: true, valor: p };
    }
    case "tiempos_entrega": {
      const t = leerTiempos(valor);
      const f = faltantesTiempos(t);
      return f.length > 0
        ? { ok: false, error: f.join(" ") }
        : { ok: true, valor: { paqueteria: t.paqueteria, acapulco: t.acapulco.trim() } };
    }
    case "tarifas_envio_desde_4": {
      const t = Object.fromEntries(PAQUETERIAS.map((k) => [k, o[k]])) as Record<Paqueteria, unknown>;
      const e = validarTarifasDesde4(t);
      return e ? { ok: false, error: e } : { ok: true, valor: t };
    }
    case "preventa_no_liquidada":
    case "preventa_no_liquidada_legado":
      return REGLAS.includes(valor as string)
        ? { ok: true, valor }
        : { ok: false, error: "La regla debe ser «se retiene» o «pasa a saldo a favor»." };
    case "banderas_legales":
      return esBool(o.consentimiento_expreso_clabe) && esBool(o.revocacion_descuenta_envio)
        ? {
            ok: true,
            valor: {
              consentimiento_expreso_clabe: o.consentimiento_expreso_clabe,
              revocacion_descuenta_envio: o.revocacion_descuenta_envio,
            },
          }
        : { ok: false, error: "Las banderas legales deben ser sí o no." };
    case "compensaciones_preventa":
      return esBool(o.bono_activo) && esBool(o.detector_retraso_activo)
        ? { ok: true, valor: { bono_activo: o.bono_activo, detector_retraso_activo: o.detector_retraso_activo } }
        : { ok: false, error: "El bono y el detector deben ser sí o no." };
    case "mercadopago":
      return esBool(o.activo)
        ? { ok: true, valor: { activo: o.activo } }
        : { ok: false, error: "Falta indicar si Mercado Pago está encendido." };
    case "devoluciones": {
      const pct = o.descuento_dano_tope_pct;
      return typeof pct === "number" && Number.isInteger(pct) && pct >= 1 && pct <= 50
        ? { ok: true, valor: { descuento_dano_tope_pct: pct } }
        : { ok: false, error: "El tope del descuento por daño debe ser un entero de 1 a 50 %." };
    }
    case "plazos":
      return TOPES.includes(o.pena_preventa_tope as string) && esBool(o.envio_extra_lo_paga_clienta)
        ? {
            ok: true,
            valor: { pena_preventa_tope: o.pena_preventa_tope, envio_extra_lo_paga_clienta: o.envio_extra_lo_paga_clienta },
          }
        : { ok: false, error: "Elige qué se retiene con la pena y quién paga el envío extra." };
    default:
      return null;
  }
}
