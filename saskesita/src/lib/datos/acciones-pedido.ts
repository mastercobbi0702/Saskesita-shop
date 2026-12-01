"use server";

import { cookies, headers } from "next/headers";
import { after } from "next/server";
import { fijarCookieAcceso } from "@/lib/acceso/cookie";
import { createClient } from "@/lib/supabase/server";
import {
  obtenerPedidoPublico,
  obtenerConfigCheckout,
} from "@/lib/datos/pedidos";
import { mercadoPagoActivo, crearPreferencia } from "@/lib/pagos/mercadopago";
import { correoActivo, enviarCorreo } from "@/lib/correo/resend";
import { correoConfirmacionPedido } from "@/lib/correo/plantillas";
import { dentroDelLimite, ipDeCabeceras } from "@/lib/seguridad/rate-limit";
import { capturarError } from "@/lib/observabilidad";
import { esPuntoEntregaValido } from "@/lib/constantes";
import type { MetodoPago, Paqueteria } from "@/types/database";

/**
 * Server Action para crear un pedido (compra de invitado).
 * Llama a la función SECURITY DEFINER `crear_pedido`, que valida precios,
 * stock y tarifas en el servidor. Aquí NO se confía en ningún importe del
 * cliente: solo se envían variante + cantidad.
 */

export interface ItemPedido {
  varianteId: string;
  cantidad: number;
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
  /** Si el cliente con sesión quiere aplicar su saldo a favor al pago de hoy. */
  usarSaldo?: boolean;
  /** Código de cupón a aplicar (opcional; lo valida `crear_pedido`). */
  cupon?: string;
}

export type ResultadoPedido =
  | { ok: true; numero: string }
  | { ok: false; error: string };

/** Traduce los códigos de error de la función SQL a mensajes para la clienta. */
const MENSAJES: Record<string, string> = {
  EMAIL_INVALIDO: "El correo no es válido.",
  NOMBRE_REQUERIDO: "Falta tu nombre.",
  CARRITO_VACIO: "Tu carrito está vacío.",
  PAQUETERIA_INVALIDA: "Selecciona una paquetería válida.",
  METODO_INVALIDO: "Selecciona un método de pago válido.",
  DIRECCION_REQUERIDA: "Completa tu dirección de envío.",
  VARIANTE_INEXISTENTE: "Uno de los productos ya no está disponible.",
  PRODUCTO_NO_DISPONIBLE: "Uno de los productos ya no está disponible.",
  SIN_STOCK: "No hay suficiente inventario de alguno de los productos.",
  CANTIDAD_EXCEDIDA: "Puedes pedir hasta 99 piezas de cada producto.",
  LIMITE_PIEZAS_EXCEDIDO: "Puedes pedir hasta 20 piezas por pedido.",
  DEMASIADOS_PEDIDOS_ABIERTOS:
    "Tienes varios pedidos sin pagar. Termínalos o espera a que venzan antes de crear otro.",
  DEMASIADOS_INTENTOS:
    "Demasiados pedidos seguidos. Espera un momento e inténtalo de nuevo.",
  PREVENTA_SIN_CONTRA_ENTREGA:
    "Las preventas se pagan por transferencia: tu anticipo aparta la pieza.",
  CONTRA_ENTREGA_FUERA_ZONA:
    "El pago contra entrega solo está disponible en Acapulco.",
  CUPON_INVALIDO: "El cupón no es válido.",
  CUPON_EXPIRADO: "El cupón ya expiró.",
  CUPON_AGOTADO: "El cupón llegó a su límite de usos.",
  CUPON_MINIMO_NO_ALCANZADO: "Tu compra no alcanza el mínimo del cupón.",
  CUPON_NO_APLICA_PREVENTA: "Los cupones no aplican a pedidos con preventa.",
};

export async function crearPedidoAction(
  entrada: EntradaPedido,
): Promise<ResultadoPedido> {
  if (!entrada || !Array.isArray(entrada.items) || entrada.items.length === 0) {
    return { ok: false, error: "Tu carrito está vacío." };
  }

  const supabase = await createClient();

  // Rate limit por IP (SEC-6.7): freno al abuso de creación de pedidos antes de
  // invocar la RPC `crear_pedido`. 20 pedidos por minuto y por IP.
  const ip = await ipDeCabeceras();
  if (!(await dentroDelLimite(supabase, `checkout:${ip}`, 20, 60))) {
    return {
      ok: false,
      error: "Demasiados intentos. Espera un minuto e inténtalo de nuevo.",
    };
  }

  // Punto de entrega personal (T&C sección E): con contra entrega es
  // OBLIGATORIO y debe ser uno de los 4 puntos oficiales de Acapulco; con
  // cualquier otro método se ignora (no viaja en la dirección del pedido).
  // No se confía en la UI: se revalida aquí antes de invocar la RPC.
  const puntoEntrega =
    entrada.metodoPago === "contra_entrega"
      ? (entrada.direccion?.puntoEntrega ?? "").trim()
      : null;
  if (entrada.metodoPago === "contra_entrega") {
    if (!esPuntoEntregaValido(puntoEntrega)) {
      return { ok: false, error: "Elige un punto de entrega en Acapulco." };
    }
  }

  const payload = {
    email: entrada.email,
    nombre: entrada.nombre,
    telefono: entrada.telefono ?? null,
    direccion: {
      nombre_destinatario:
        entrada.direccion.nombreDestinatario ?? entrada.nombre,
      calle: entrada.direccion.calle,
      ciudad: entrada.direccion.ciudad,
      estado: entrada.direccion.estado,
      cp: entrada.direccion.cp,
      telefono: entrada.direccion.telefono ?? entrada.telefono ?? null,
      // Se persiste dentro del jsonb `direccion_envio` del pedido (la RPC
      // `crear_pedido` guarda la dirección tal cual, sin recortar campos).
      ...(puntoEntrega ? { punto_entrega: puntoEntrega } : {}),
    },
    paqueteria: entrada.paqueteria,
    metodo_pago: entrada.metodoPago,
    usar_saldo: entrada.usarSaldo ?? false,
    cupon: entrada.cupon ?? null,
    items: entrada.items.map((i) => ({
      variante_id: i.varianteId,
      cantidad: Math.max(1, Math.floor(i.cantidad)),
    })),
  };

  const { data, error } = await supabase.rpc("crear_pedido", { payload });

  if (error) {
    const codigo = (error.message ?? "").match(/[A-Z_]{4,}/)?.[0] ?? "";
    // C-004/C-024: un error INESPERADO (no un rechazo de negocio conocido como
    // SIN_STOCK) deja traza y alerta; los rechazos conocidos son normales.
    if (!MENSAJES[codigo]) {
      capturarError("pedido.crear.fallo_inesperado", error, { codigo });
    }
    return {
      ok: false,
      error:
        MENSAJES[codigo] ?? "No se pudo crear el pedido. Inténtalo de nuevo.",
    };
  }

  const numero = (data as { numero?: string } | null)?.numero;
  if (!numero) return { ok: false, error: "No se pudo crear el pedido." };

  // Puente de 3g: con la 0036, crear_pedido devuelve el token del enlace y la
  // confirmación redirige a «Mi pedido», que se abre con esta cookie.
  // shortcut: Max-Age fijo de 30 días (= plazos.enlace_dias); 3h reescribe la acción con la vida restante del acceso.
  const token = (data as { token?: string }).token;
  if (token) {
    await fijarCookieAcceso(numero, token, new Date(Date.now() + 30 * 86_400_000).toISOString());
  }

  // Cookie para que la página de confirmación pueda leer el pedido del invitado
  // (el correo es el secreto que autoriza la lectura).
  const cookieStore = await cookies();
  cookieStore.set(
    "saskesita_pedido",
    JSON.stringify({ numero, email: entrada.email }),
    {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 6, // 6 horas
    },
  );

  // Correo de confirmación (best-effort). Se envía DESPUÉS de responder con
  // `after()`: el pedido ya está creado y la clienta no debe esperar a Resend
  // (si tarda, antes veía el spinner hasta el timeout y podía reenviar el form).
  after(async () => {
    try {
      if (correoActivo()) {
        const pedido = await obtenerPedidoPublico(numero, entrada.email);
        if (pedido) {
          const config = await obtenerConfigCheckout();
          const { asunto, html } = correoConfirmacionPedido(pedido, config);
          await enviarCorreo({ para: entrada.email, asunto, html });
        }
      }
    } catch {
      /* el correo es opcional */
    }
  });

  return { ok: true, numero };
}

export type ResultadoPagoMP =
  | { estado: "ok"; url: string }
  | { estado: "no_configurado" }
  | { estado: "error"; error: string };

/**
 * Crea la preferencia de Mercado Pago para un pedido ya creado y devuelve el
 * enlace de pago. El importe se relee del servidor (no del cliente). Si Mercado
 * Pago no está configurado, devuelve `no_configurado` y el checkout sigue su
 * flujo normal (instrucciones de pago).
 */
export async function iniciarPagoMercadoPagoAction(
  numero: string,
  email: string,
): Promise<ResultadoPagoMP> {
  if (!mercadoPagoActivo(await obtenerConfigCheckout())) return { estado: "no_configurado" };

  const supabase = await createClient();
  // C-020: freno al abuso de generación de enlaces de pago por IP.
  const ip = await ipDeCabeceras();
  if (!(await dentroDelLimite(supabase, `pago-mp:${ip}`, 15, 60))) {
    return { estado: "error", error: "Demasiados intentos. Espera un momento." };
  }

  const pedido = await obtenerPedidoPublico(numero, email);
  if (!pedido) return { estado: "error", error: "No se encontró el pedido." };

  const headerList = await headers();
  const origin =
    headerList.get("origin") ??
    process.env.NEXT_PUBLIC_SITE_URL ??
    "http://localhost:3000";

  const pref = await crearPreferencia({
    numero,
    descripcion: `Pedido ${numero} · Saskesita`,
    monto: pedido.a_pagar_hoy,
    email,
    venceEn: null,
    baseUrl: origin,
  });

  if ("error" in pref) {
    // C-004: no poder iniciar el pago con tarjeta es pérdida de venta directa.
    capturarError("pago.mp.iniciar_fallo", pref.error, { numero });
    return { estado: "error", error: pref.error };
  }
  return { estado: "ok", url: pref.url };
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
  const ip = await ipDeCabeceras();
  if (!(await dentroDelLimite(supabase, `cupon:${ip}`, 30, 60))) {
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
