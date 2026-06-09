"use server";

import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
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
  };
  paqueteria: Paqueteria;
  metodoPago: MetodoPago;
  items: ItemPedido[];
  /** Si el cliente con sesión quiere aplicar su saldo a favor al pago de hoy. */
  usarSaldo?: boolean;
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
};

export async function crearPedidoAction(
  entrada: EntradaPedido,
): Promise<ResultadoPedido> {
  if (!entrada || !Array.isArray(entrada.items) || entrada.items.length === 0) {
    return { ok: false, error: "Tu carrito está vacío." };
  }

  const supabase = await createClient();

  const payload = {
    email: entrada.email,
    nombre: entrada.nombre,
    telefono: entrada.telefono ?? null,
    direccion: {
      nombre_destinatario: entrada.direccion.nombreDestinatario ?? entrada.nombre,
      calle: entrada.direccion.calle,
      ciudad: entrada.direccion.ciudad,
      estado: entrada.direccion.estado,
      cp: entrada.direccion.cp,
      telefono: entrada.direccion.telefono ?? entrada.telefono ?? null,
    },
    paqueteria: entrada.paqueteria,
    metodo_pago: entrada.metodoPago,
    usar_saldo: entrada.usarSaldo ?? false,
    items: entrada.items.map((i) => ({
      variante_id: i.varianteId,
      cantidad: Math.max(1, Math.floor(i.cantidad)),
    })),
  };

  const { data, error } = await supabase.rpc("crear_pedido", { payload });

  if (error) {
    const codigo = (error.message ?? "").match(/[A-Z_]{4,}/)?.[0] ?? "";
    return {
      ok: false,
      error: MENSAJES[codigo] ?? "No se pudo crear el pedido. Inténtalo de nuevo.",
    };
  }

  const numero = (data as { numero?: string } | null)?.numero;
  if (!numero) return { ok: false, error: "No se pudo crear el pedido." };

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

  return { ok: true, numero };
}
