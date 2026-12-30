export type AutorChat = "clienta" | "tienda";
export type EstadoConversacion = "abierta" | "resuelta";
export type FiltroBandeja = "todas" | "sin_contestar" | "resueltas";

/** Resultado de las acciones de la clienta: el código va aparte para que la vista decida qué pintar. */
export type ResultadoChat<T extends object = object> =
  | ({ ok: true } & T)
  | { ok: false; codigo: string; error: string };

/** mensajes_clienta (5.3, 8). */
export interface MensajeClienta {
  id: number;
  autor: AutorChat;
  firma: "Saskesita" | null;
  texto: string;
  creado_en: string;
  pedido_numero: string | null;
  fotos: string[];
}
export interface ConversacionClienta {
  id: string;
  estado: EstadoConversacion;
  sin_leer: number;
  fotos_usadas: number;
  clienta_escribio: boolean;
}
export interface PaginaClienta {
  conversacion: ConversacionClienta | null;
  mensajes: MensajeClienta[];
  hay_anteriores: boolean;
}
/** Lo que lee «Mi pedido»: la página, o que el pedido es de una cuenta (CHAT_EN_TU_CUENTA). */
export type ChatDeMiPedido = PaginaClienta | { enCuenta: true };

/** bandeja_mensajes_panel (5.3, 14). */
export interface FilaBandeja {
  id: string;
  nombre: string | null;
  invitada: boolean;
  pedido_numero: string | null;
  extracto: string;
  fotos: number;
  ultimo_autor: AutorChat;
  ultimo_mensaje_en: string;
  esperando_desde: string | null;
  sin_leer: boolean;
  estado: EstadoConversacion;
}
export interface Bandeja {
  total: number;
  filas: FilaBandeja[];
}

/** conversacion_panel (5.3, 15). */
export interface MensajePanel {
  id: number;
  autor: AutorChat;
  personal_nombre: string | null;
  texto: string;
  creado_en: string;
  pedido_id: string | null;
  pedido_numero: string | null;
  fotos: string[];
}
export interface PedidoDeConversacion {
  id: string;
  numero: string;
  estado: string;
  creado_en: string;
}
export interface ConversacionPanel {
  conversacion: {
    id: string;
    estado: EstadoConversacion;
    resuelta_en: string | null;
    resuelta_por_nombre: string | null;
    creada_en: string;
    ultimo_mensaje_en: string | null;
    ultimo_autor: AutorChat | null;
    esperando_desde: string | null;
    sin_leer: boolean;
    tienda_leyo_hasta: number;
    fotos_usadas: number;
  };
  clienta: {
    nombre: string | null;
    email: string | null;
    telefono: string | null;
    cliente_id: string | null;
    invitada: boolean;
  };
  pedidos: PedidoDeConversacion[];
  mensajes: MensajePanel[];
  hay_anteriores: boolean;
}

/** mensajes_de_pedido_panel (5.3, 22). */
export interface MensajeDePedido {
  id: number;
  autor: AutorChat;
  personal_nombre: string | null;
  texto: string;
  creado_en: string;
  fotos: number;
}
export interface MensajesDePedido {
  conversacion_id: string | null;
  mensajes: MensajeDePedido[];
}

/** mensajes_para_constancia_panel (5.6): un mensaje de la clienta que sirve de constancia para el pedido. */
export interface MensajeConstancia {
  id: number;
  conversacion_id: string;
  creado_en: string;
  texto: string;
  sobre_este_pedido: boolean;
  fotos: number;
}
