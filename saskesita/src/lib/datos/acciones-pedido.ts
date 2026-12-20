"use server";

import { updateTag } from "next/cache";
import { headers } from "next/headers";
import { after } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { crearClienteAdmin } from "@/lib/supabase/admin";
import { obtenerConfigCheckout } from "@/lib/datos/pedidos";
import { leerMiPedido } from "@/lib/mi-pedido/leer";
import { ESQUEMA_MINIMO, versionEsquema } from "@/lib/datos/version-esquema";
import { mercadoPagoActivo, crearPreferencia } from "@/lib/pagos/mercadopago";
import { fijarCookieAcceso } from "@/lib/acceso/cookie";
import { codigoDe, mensajeDeError } from "@/lib/errores/codigos";
import { errorDePreventa, type AjustePreventa } from "@/lib/preventas/estado";
import { paraCrearPedido } from "@/lib/checkout/payload";
import { errorDePrecio } from "@/lib/checkout/precio-cambio";
import { dentroDelLimite, ipDeCabeceras, limitePorIp } from "@/lib/seguridad/rate-limit";
import { capturarError } from "@/lib/observabilidad";
import { esPuntoEntregaValido } from "@/lib/constantes";
import { telefonoMx } from "@/lib/validacion";
import type { MetodoPago, Paqueteria } from "@/types/database";

/**
 * Server Action para crear un pedido (spec pedido confiable §3.8). Llama a
 * `crear_pedido` (0036) con service role y el uid verificado con
 * `auth.getUser()`: la BD valida precios, stock, tarifas, anticipos y casillas.
 * No se confía en ningún importe del cliente para cobrar: la BD cobra lo suyo.
 * Lo que vio la clienta (precio, anticipo mínimo y cifras) solo se compara: si
 * no coincide al centavo, PRECIO_CAMBIO y no se crea el pedido (B2 T6, A/H1).
 */

export interface ItemPedido {
  varianteId: string;
  cantidad: number;
  /** Precio unitario que vio la clienta; crear_pedido lo compara al centavo (A/H1). */
  precio: number;
  /** Anticipo elegido en pesos; solo si supera el mínimo (§3.8). null = el mínimo. */
  anticipo?: number | null;
  /** Anticipo mínimo del renglón que vio la clienta (solo preventa). */
  anticipoMinimo?: number | null;
}

export interface EntradaPedido {
  email: string;
  nombre: string;
  telefono?: string;
  direccion: {
    nombreDestinatario?: string;
    calle: string;
    ciudad: string;
    estado: string;
    cp: string;
    telefono?: string;
    /** Punto de entrega personal (T&C sección E); solo con contra entrega. */
    puntoEntrega?: string;
  };
  paqueteria: Paqueteria;
  metodoPago: MetodoPago;
  items: ItemPedido[];
  /** Las cifras del resumen que aceptó (A/H1): total, lo de hoy antes del saldo y lo que paga hoy. */
  esperado: { total: number; hoy: number; aPagar: number };
  /** Si el cliente con sesión quiere aplicar su saldo a favor al pago de hoy. */
  usarSaldo?: boolean;
  /** Código de cupón a aplicar (opcional; lo valida `crear_pedido`). */
  cupon?: string;
  /** Casilla 1 (A.3, COH-24): Términos y Política de cancelaciones. */
  aceptaTerminos?: boolean;
  /** Aviso de privacidad: se valida aquí; la BD no lo guarda (mapa §3.3). */
  aceptaPrivacidad?: boolean;
  /** Casilla 2 (A.3): condiciones de la preventa con saldo por pagar. */
  aceptaPenaPreventa?: boolean;
}

export type ResultadoPedido =
  | { ok: true; numero: string; urlPago: string | null }
  // Fase 5: con cierre, cupo o límite, el checkout ofrece ajustar el carrito.
  // B2 T6: `precioCambio` cuando cambió un precio, un anticipo o el total (A/H1).
  // Revisión de B7 T8: `escribenos` cuando el mensaje pide escribirnos (tope de la 3.7).
  | { ok: false; error: string; ajuste?: AjustePreventa; precioCambio?: true; escribenos?: true };

const MANTENIMIENTO =
  "La tienda está en mantenimiento. Inténtalo de nuevo en unos minutos.";

/** Origen del sitio para los enlaces de retorno de Mercado Pago. */
async function baseDelSitio(): Promise<string> {
  const h = await headers();
  return h.get("origin") ?? process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
}

export async function crearPedidoAction(
  entrada: EntradaPedido,
): Promise<ResultadoPedido> {
  if (!entrada || !Array.isArray(entrada.items) || entrada.items.length === 0) {
    return { ok: false, error: mensajeDeError("CARRITO_VACIO") };
  }

  // §3.8: la tienda nueva solo crea pedidos sobre la 0036 (caché de 60 s).
  if ((await versionEsquema().catch(() => 0)) < ESQUEMA_MINIMO) {
    capturarError("pedido.crear.esquema_viejo", new Error(`version_esquema < ${ESQUEMA_MINIMO}`));
    return { ok: false, error: MANTENIMIENTO };
  }
  const admin = crearClienteAdmin();
  if (!admin) {
    capturarError("pedido.crear.sin_service_role", new Error("Falta SUPABASE_SERVICE_ROLE_KEY"));
    return { ok: false, error: MANTENIMIENTO };
  }

  // Rate limit por IP (SEC-6.7), con service role: falla cerrado.
  const ip = await ipDeCabeceras();
  if (!(await dentroDelLimite(admin, `checkout:${ip}`, 20, 60))) {
    return {
      ok: false,
      error: "Demasiados intentos. Espera un minuto e inténtalo de nuevo.",
    };
  }

  const config = await obtenerConfigCheckout();
  if (entrada.metodoPago === "mercadopago" && !mercadoPagoActivo(config)) {
    return { ok: false, error: mensajeDeError("METODO_NO_DISPONIBLE") };
  }
  if (config.pedidoConfiableActivo && entrada.aceptaPrivacidad !== true) {
    return { ok: false, error: "Para continuar, confirma que leíste el Aviso de privacidad." };
  }

  // Punto de entrega personal (T&C sección E): con contra entrega es
  // OBLIGATORIO y debe ser uno de los 4 puntos oficiales de Acapulco; con
  // cualquier otro método se ignora (no viaja en la dirección del pedido).
  const puntoEntrega =
    entrada.metodoPago === "contra_entrega"
      ? (entrada.direccion?.puntoEntrega ?? "").trim()
      : null;
  if (entrada.metodoPago === "contra_entrega") {
    if (!esPuntoEntregaValido(puntoEntrega)) {
      return { ok: false, error: "Elige un punto de entrega en Acapulco." };
    }
    // B2 T8 (A/H5; T&C 5.3): la entrega se coordina por WhatsApp. Desde la
    // tienda web se exige siempre; crear_pedido, solo con la tienda encendida.
    if (!telefonoMx(entrada.telefono)) {
      return { ok: false, error: mensajeDeError("TELEFONO_REQUERIDO") };
    }
  }
  // El teléfono viaja en 10 dígitos si es de México (así cuenta igual en el
  // tope por teléfono y el enlace de WhatsApp del panel); si no, como vino.
  // Si no es texto (la acción se puede llamar a mano), no viaja.
  const telefono =
    telefonoMx(entrada.telefono) ??
    (typeof entrada.telefono === "string" ? entrada.telefono.trim() || null : null);

  // El uid lo verifica Supabase Auth; con service role, crear_pedido solo
  // respeta `auth_uid` del payload (0036 §B1 b).
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const payload = {
    email: entrada.email,
    nombre: entrada.nombre,
    telefono,
    direccion: {
      nombre_destinatario:
        entrada.direccion.nombreDestinatario ?? entrada.nombre,
      calle: entrada.direccion.calle,
      ciudad: entrada.direccion.ciudad,
      estado: entrada.direccion.estado,
      cp: entrada.direccion.cp,
      telefono: entrada.direccion.telefono ?? telefono,
      ...(puntoEntrega ? { punto_entrega: puntoEntrega } : {}),
    },
    paqueteria: entrada.paqueteria,
    metodo_pago: entrada.metodoPago,
    usar_saldo: entrada.usarSaldo ?? false,
    cupon: entrada.cupon ?? null,
    auth_uid: user?.id ?? null,
    acepta_terminos: entrada.aceptaTerminos === true,
    acepta_privacidad: entrada.aceptaPrivacidad === true,
    acepta_pena_preventa: entrada.aceptaPenaPreventa === true,
    // items (con precio, anticipo y anticipo mínimo) y esperado, redondeados a
    // centavos: crear_pedido rechaza más de 2 decimales en el anticipo
    // (ANTICIPO_INVALIDO) y compara lo demás al centavo (PRECIO_CAMBIO).
    ...paraCrearPedido(entrada),
  };

  // Spec §3.1: un interbloqueo (40P01) aborta la transacción entera; se reintenta UNA vez.
  let { data, error } = await admin.rpc("crear_pedido", { payload });
  if (error?.code === "40P01") ({ data, error } = await admin.rpc("crear_pedido", { payload }));

  if (error) {
    // Solo un `raise exception '<CODIGO>'` (P0001, mensaje = código) es de negocio. Cualquier
    // otro error de Postgres (22P02, 23505, un 40P01 repetido…) es inesperado aunque su texto
    // traiga mayúsculas: mensaje genérico y alerta.
    const texto = (error.message ?? "").trim();
    const candidato =
      (!error.code || error.code === "P0001") && /^[A-Z][A-Z0-9_]{3,}$/.test(texto) ? texto : "";
    const codigo = codigoDe(candidato);
    // B2 T6 (A/H1): qué cambió va en error.details; el checkout lo muestra (T7).
    const precio = codigo ? errorDePrecio(codigo, error.details) : null;
    if (precio) return { ok: false, error: precio, precioCambio: true };
    // Fase 5 (spec preventas §2): los números van en error.details.
    const preventa = codigo ? errorDePreventa(codigo, error.details) : null;
    if (preventa) return { ok: false, error: preventa.mensaje, ajuste: preventa.ajuste };
    // C-004/C-024: un error INESPERADO deja traza y alerta; los de negocio son normales.
    if (!codigo) {
      capturarError("pedido.crear.fallo_inesperado", error, { codigo: candidato || (error.code ?? "") });
      return { ok: false, error: "No se pudo crear el pedido. Inténtalo de nuevo." };
    }
    // Revisión de B7 T8: la 3.7 dice «escríbenos y lo resolvemos contigo»; el checkout pone el contacto.
    if (codigo === "DEMASIADOS_PEDIDOS_ABIERTOS") return { ok: false, error: mensajeDeError(codigo), escribenos: true };
    return { ok: false, error: mensajeDeError(codigo) };
  }

  const r = (data ?? null) as {
    numero?: string;
    token?: string;
    a_pagar_hoy?: number;
    pago_vence_en?: string | null;
  } | null;
  if (!r?.numero) return { ok: false, error: "No se pudo crear el pedido." };
  const numero = r.numero;
  // B2 T13 (CAT-06/8): el pedido ya apartó sus piezas. La ficha y el catálogo
  // dejan de ofrecerlas al momento, no en hasta 60 s (R10: updateTag, no "max").
  updateTag("productos");

  // Enlace privado (§4): la cookie dura lo mismo que el acceso que abrió crear_pedido.
  if (r.token) {
    const { data: acceso } = await admin.rpc("abrir_acceso", { p_token: r.token });
    const expira = (acceso as { expira_en?: string } | null)?.expira_en;
    if (expira) await fijarCookieAcceso(numero, r.token, expira);
    else capturarError("pedido.crear.sin_acceso", new Error("abrir_acceso no devolvió expira_en"), { numero });
  } else {
    capturarError("pedido.crear.sin_token", new Error("crear_pedido no devolvió token"), { numero });
  }

  // Los correos salen de la bandeja (pedido_recibido y tienda_pedido_nuevo, 3b):
  // nada de correo directo. El envío inmediato va después de responder.
  after(async () => {
    try {
      const { data: fila } = await admin.from("pedidos").select("id").eq("numero", numero).single();
      // Carga perezosa: la bandeja de avisos pesa ~37 KB en el arranque de /checkout (trinquete de rendimiento).
      if (fila?.id) await (await import("@/lib/avisos/procesar")).procesarAvisos({ pedidoId: fila.id });
    } catch (e) {
      capturarError("pedido.crear.avisos_fallo", e, { numero });
    }
  });

  // Mercado Pago: la preferencia se crea aquí porque la cookie del enlace
  // (Path=/pedido/<numero>) no llega a /checkout. Si falla —incluso si `fetch` lanza por un
  // corte de red— el pedido ya existe: se responde ok sin enlace y «Mi pedido» ofrece
  // «Pagar ahora» (C-005). Rechazar aquí haría reintentar a la clienta y duplicaría el pedido.
  let urlPago: string | null = null;
  if (entrada.metodoPago === "mercadopago" && Number(r.a_pagar_hoy ?? 0) > 0) {
    try {
      const pref = await crearPreferencia({
        numero,
        descripcion: `Pedido ${numero} · Saskesita`,
        monto: Number(r.a_pagar_hoy),
        email: entrada.email,
        baseUrl: await baseDelSitio(),
        venceEn: r.pago_vence_en ?? null,
      });
      if ("url" in pref) urlPago = pref.url;
      else capturarError("pago.mp.iniciar_fallo", pref.error, { numero });
    } catch (e) {
      capturarError("pago.mp.iniciar_fallo", e, { numero });
    }
  }

  return { ok: true, numero, urlPago };
}

export type ResultadoPagoMP =
  | { estado: "ok"; url: string }
  | { estado: "no_configurado" }
  | { estado: "error"; error: string };

/**
 * Crea la preferencia de Mercado Pago de un pedido que ya existe («Pagar
 * ahora» en «Mi pedido», C-005). Autoriza con la cookie del enlace o con la
 * sesión de la dueña del pedido a través de `mi_pedido` (que usa
 * `_acceso_pedido`), nunca con el correo. El monto y el plazo se releen del
 * servidor. Solo el pago inicial va por Mercado Pago (mapa §2.3, D1).
 */
export async function iniciarPagoMercadoPagoAction(
  numero: string,
): Promise<ResultadoPagoMP> {
  if (!mercadoPagoActivo(await obtenerConfigCheckout())) return { estado: "no_configurado" };

  const admin = crearClienteAdmin();
  if (!admin) {
    capturarError("pago.mp.sin_service_role", new Error("Falta SUPABASE_SERVICE_ROLE_KEY"), { numero });
    return { estado: "error", error: MANTENIMIENTO };
  }
  // C-020: freno al abuso de generación de enlaces de pago por IP.
  const ip = await ipDeCabeceras();
  if (!(await dentroDelLimite(admin, `pago-mp:${ip}`, 15, 60))) {
    return { estado: "error", error: "Demasiados intentos. Espera un momento." };
  }

  // La misma lectura autorizada que pinta «Mi pedido»: cookie del enlace o sesión.
  const { mi: pedido } = await leerMiPedido(numero);
  if (!pedido) return { estado: "error", error: mensajeDeError("SIN_ACCESO") };
  if (pedido.estado !== "pendiente_pago" || pedido.pago?.tipo !== "mercadopago") {
    return { estado: "error", error: "Este pedido ya no tiene un pago pendiente con Mercado Pago." };
  }

  const { data: fila } = await admin
    .from("pedidos")
    .select("email")
    .eq("numero", pedido.numero)
    .single();
  try {
    const pref = await crearPreferencia({
      numero: pedido.numero,
      descripcion: `Pedido ${pedido.numero} · Saskesita`,
      monto: Number(pedido.pago.monto),
      email: (fila as { email?: string } | null)?.email ?? null,
      baseUrl: await baseDelSitio(),
      venceEn: pedido.pago.vence_en,
    });
    if ("url" in pref) return { estado: "ok", url: pref.url };
    // C-004: no poder iniciar el pago con tarjeta es pérdida de venta directa.
    capturarError("pago.mp.iniciar_fallo", pref.error, { numero });
    return { estado: "error", error: pref.error };
  } catch (e) {
    // Un corte de red hace lanzar a `fetch`: respuesta visible en el botón, no un 500.
    capturarError("pago.mp.iniciar_fallo", e, { numero });
    return { estado: "error", error: "No pudimos abrir Mercado Pago. Inténtalo de nuevo en un momento." };
  }
}

export type ResultadoCupon =
  | { ok: true; codigo: string; descuento: number }
  | { ok: false; motivo: string };

/**
 * Previsualiza un cupón en el carrito SIN consumirlo (llama a la función
 * `previsualizar_cupon`). Devuelve el descuento que aplicaría o el motivo del
 * rechazo. El descuento real lo recalcula `crear_pedido` al confirmar.
 */
export async function previsualizarCuponAction(
  codigo: string,
  subtotal: number,
  tienePreventa: boolean,
): Promise<ResultadoCupon> {
  const code = String(codigo ?? "").trim();
  if (!code) return { ok: false, motivo: "Escribe un código de cupón." };

  const supabase = await createClient();
  // C-020: la previsualización revela si un código existe; sin freno se puede
  // ENUMERAR cupones. Límite por IP (más holgado que el checkout: se prueba al
  // teclear, pero acota el barrido masivo).
  if (!(await limitePorIp("cupon", 30, 60))) {
    return { ok: false, motivo: "Demasiados intentos. Espera un momento." };
  }

  const { data, error } = await supabase.rpc("previsualizar_cupon", {
    p_codigo: code,
    p_subtotal: Number.isFinite(subtotal) ? subtotal : 0,
    p_tiene_preventa: !!tienePreventa,
  });

  if (error) return { ok: false, motivo: "No se pudo validar el cupón." };

  const r = (data ?? {}) as {
    ok?: boolean;
    descuento?: number;
    codigo?: string;
    motivo?: string;
  };
  if (!r.ok) return { ok: false, motivo: r.motivo ?? "Cupón no válido." };
  return {
    ok: true,
    codigo: r.codigo ?? code.toUpperCase(),
    descuento: Number(r.descuento ?? 0),
  };
}
