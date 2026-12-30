import { PlantillaIncompleta, type Plantilla } from "./componer";

/** Los dos correos del chat (0053, diseño 9): nunca llevan el texto ni las fotos. */
type DatosChat = {
  nombre?: string | null;
  pedido_numero?: string | null;
  ruta?: string | null;
  tienda_primero?: boolean;
};

export const tienda_mensaje_nuevo: Plantilla = (r) => {
  const d = r.datos as DatosChat;
  if (!d.ruta) throw new PlantillaIncompleta("tienda_mensaje_nuevo sin ruta");
  const numero = r.pedido?.numero ?? d.pedido_numero ?? null;
  return {
    asunto: `Tienes un mensaje nuevo de ${d.nombre ?? "una clienta"}${numero ? ` (pedido ${numero})` : ""}`,
    titulo: "Tienes un mensaje nuevo",
    parrafos: [
      `${d.nombre ?? "Una clienta"} te escribió en la tienda web y nadie lo ha leído desde hace 15 minutos. Por seguridad, el mensaje no viene en este correo.`,
    ],
    ruta: d.ruta,
  };
};

export const te_contestamos: Plantilla = (r) => {
  const d = r.datos as DatosChat;
  const primero = d.tienda_primero === true; // opción 1: la tienda escribió primero
  const numero = r.pedido?.numero ?? d.pedido_numero ?? null;
  const boton = primero ? "Leer el mensaje" : "Leer la respuesta";
  const donde = r.con_cuenta === true ? "léelo en Mi cuenta → Mensajes." : "léelo en «Mi pedido».";
  const titulo = primero ? "Saskesita te escribió" : "Saskesita te contestó";
  return {
    asunto: titulo,
    titulo,
    parrafos: [
      `${primero ? "Tienes un mensaje de Saskesita" : "Tienes una respuesta de Saskesita"}${numero ? ` sobre tu pedido ${numero}` : ""}. Por seguridad, el mensaje no viene en este correo: ${donde}`,
    ],
    botonChat: boton,
    ...(d.ruta ? { ruta: d.ruta, boton } : {}),
  };
};
