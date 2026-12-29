"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Burbuja } from "@/components/chat/Burbuja";
import { CajaMensaje, type FotoCaja } from "@/components/chat/CajaMensaje";
import { VisorFoto } from "@/components/chat/VisorFoto";
import { AvisoSimplificado } from "@/components/legal/AvisoSimplificado";
import { TAMANO_MAXIMO } from "@/lib/archivos/firma-archivo";
import { reducir } from "@/lib/archivos/reducir-foto";
import { canalDe, type ClaveCanal } from "@/lib/chat/canal";
import { INTERVALO_MS, MAX_FOTOS_CONVERSACION, MAX_FOTOS_MENSAJE, puedeEnviar } from "@/lib/chat/reglas";
import type { MensajeVista, PaginaVista } from "@/lib/chat/vista";
import { mensajeDeError } from "@/lib/errores/codigos";

export interface PropsConversacion {
  clave: ClaveCanal;
  /** La primera página, ya convertida en el servidor. */
  inicial: PaginaVista;
  /** Panel: la lista «Sobre el pedido» (valor = id del pedido, etiqueta = número). */
  pedidos?: { valor: string; etiqueta: string }[];
  /** Panel: el id de `?pedido=` si está en `pedidos`. Cuenta: el número de `?pedido=` ya revisado (el chip «Sobre el pedido … · Quitar»). */
  pedidoInicial?: string | null;
  /** El texto con que empieza la caja (`textoBorrador`). Nunca texto de la URL. */
  borrador?: string | null;
  /** Panel con la tienda apagada: en lugar de la caja, «La tienda está apagada: por ahora no se pueden mandar mensajes.». */
  apagada?: boolean;
}

/** Junta dos listas por id, sin repetir, en orden ascendente. */
function juntar(a: MensajeVista[], b: MensajeVista[]): MensajeVista[] {
  const porId = new Map<number, MensajeVista>();
  for (const m of [...a, ...b]) porId.set(m.id, m);
  return [...porId.values()].sort((x, y) => x.id - y.id);
}

/**
 * Lo que queda en la caja al terminar de enviar `enviado`: lo que ella escribió mientras se mandaba, sin
 * repetir lo mandado. Si cambió lo ya mandado, no se adivina y se queda todo.
 */
export function textoTrasEnviar(actual: string, enviado: string): string {
  return actual.startsWith(enviado) ? actual.slice(enviado.length).trimStart() : actual;
}

/**
 * La conversación (diseño 4.3; contrato 5.9), igual para la clienta y el panel. Guarda su propio estado y
 * lee con su canal: cada 10 s con la pestaña visible y al volver a ella. Nunca recarga la página ni llama a
 * router.refresh (G23). Marca leído hasta el último mensaje que mostró, con la pestaña visible y la
 * conversación en pantalla.
 */
export function Conversacion({
  clave,
  inicial,
  pedidos,
  pedidoInicial = null,
  borrador = null,
  apagada = false,
}: PropsConversacion) {
  const [canal] = useState(() => canalDe(clave));
  const esClienta = clave.lado === "clienta";
  const [mensajes, setMensajes] = useState<MensajeVista[]>(inicial.mensajes);
  const [hayAnteriores, setHayAnteriores] = useState(inicial.hayAnteriores);
  const [fotosUsadas, setFotosUsadas] = useState(inicial.fotosUsadas);
  const [cargandoAnteriores, setCargandoAnteriores] = useState(false);
  const [texto, setTexto] = useState(borrador ?? "");
  const [fotos, setFotos] = useState<FotoCaja[]>([]);
  const [pedido, setPedido] = useState<string | null>(pedidoInicial);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [visor, setVisor] = useState<string | null>(null);
  const [visible, setVisible] = useState(() => typeof document === "undefined" || document.visibilityState === "visible");
  const [enPantalla, setEnPantalla] = useState(() => typeof IntersectionObserver === "undefined");
  const registro = useRef<HTMLDivElement>(null);
  const ultimoRef = useRef(0);
  const marcado = useRef(0);
  const siguiente = useRef(0);

  const ultimo = mensajes.length > 0 ? mensajes[mensajes.length - 1].id : 0;

  useEffect(() => {
    ultimoRef.current = ultimo;
  }, [ultimo]);

  const leerNuevos = useCallback(async () => {
    if (document.visibilityState !== "visible") return;
    try {
      const desde = ultimoRef.current;
      const r = await canal.leer(desde > 0 ? { desdeId: desde } : {});
      if (!r.ok) return;
      setMensajes((a) => juntar(a, r.datos.mensajes));
      setFotosUsadas(r.datos.fotosUsadas);
      if (desde === 0) setHayAnteriores(r.datos.hayAnteriores);
    } catch {
      // Red caída: la siguiente vuelta lo vuelve a intentar.
    }
  }, [canal]);

  useEffect(() => {
    const vuelta = window.setInterval(() => void leerNuevos(), INTERVALO_MS);
    const alCambiar = () => {
      const ahora = document.visibilityState === "visible";
      setVisible(ahora);
      if (ahora) void leerNuevos();
    };
    document.addEventListener("visibilitychange", alCambiar);
    return () => {
      window.clearInterval(vuelta);
      document.removeEventListener("visibilitychange", alCambiar);
    };
  }, [leerNuevos]);

  useEffect(() => {
    const el = registro.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const observador = new IntersectionObserver(([e]) => setEnPantalla(e.isIntersecting));
    observador.observe(el);
    return () => observador.disconnect();
  }, []);

  useEffect(() => {
    if (!visible || !enPantalla || ultimo <= marcado.current) return;
    marcado.current = ultimo;
    void canal.marcarLeida(ultimo);
  }, [visible, enPantalla, ultimo, canal]);

  async function verAnteriores() {
    if (mensajes.length === 0) return;
    setCargandoAnteriores(true);
    try {
      const r = await canal.leer({ antesId: mensajes[0].id });
      if (!r.ok) return setError(r.error);
      setMensajes((a) => juntar(r.datos.mensajes, a));
      setHayAnteriores(r.datos.hayAnteriores);
    } catch {
      setError(mensajeDeError(null));
    } finally {
      setCargandoAnteriores(false);
    }
  }

  function cambiarFoto(claveFoto: string, cambio: Partial<FotoCaja>) {
    setFotos((a) => a.map((f) => (f.clave === claveFoto ? { ...f, ...cambio } : f)));
  }

  async function subir(archivo: File, claveFoto: string) {
    const falla = (codigoOTexto: { codigo: string } | { texto: string }) =>
      cambiarFoto(claveFoto, {
        estado: "error",
        error: "codigo" in codigoOTexto ? mensajeDeError(codigoOTexto.codigo) : codigoOTexto.texto,
      });
    try {
      const blob = await reducir(archivo, { siempre: true });
      if (!blob || blob.size > TAMANO_MAXIMO) return falla({ codigo: "CHAT_FOTO_INVALIDA" });
      const prep = await canal.prepararFoto({ mime: blob.type, tamano: blob.size });
      if (!prep.ok) return falla({ texto: prep.error });
      // Perezoso: supabase-js solo se baja al subir, no con la página (como SubirComprobante).
      const { createClient } = await import("@/lib/supabase/client");
      const { error: errorSubida } = await createClient()
        .storage.from("mensajes")
        .uploadToSignedUrl(prep.datos.ruta, prep.datos.token, blob, { contentType: "image/jpeg" });
      if (errorSubida) return falla({ codigo: "ERROR_DESCONOCIDO" });
      const conf = await canal.confirmarFoto(prep.datos.ruta);
      if (!conf.ok) return falla({ texto: conf.error });
      cambiarFoto(claveFoto, { estado: "lista", fotoId: conf.datos.fotoId });
    } catch {
      falla({ codigo: "ERROR_DESCONOCIDO" });
    }
  }

  function agregarFotos(archivos: File[]) {
    setError(null);
    const libres = MAX_FOTOS_MENSAJE - fotos.length;
    if (archivos.length > libres) setError(mensajeDeError("CHAT_FOTOS_MAXIMO"));
    const tomadas = archivos.slice(0, Math.max(0, libres));
    if (tomadas.length === 0) return;
    if (fotosUsadas + fotos.length + tomadas.length > MAX_FOTOS_CONVERSACION) {
      return setError(mensajeDeError("CHAT_FOTOS_TOPE"));
    }
    const nuevas = tomadas.map((archivo) => {
      siguiente.current += 1;
      return { archivo, foto: { clave: `f${siguiente.current}`, vista: URL.createObjectURL(archivo), estado: "subiendo" as const, fotoId: null, error: null } };
    });
    setFotos((a) => [...a, ...nuevas.map((n) => n.foto)]);
    for (const n of nuevas) void subir(n.archivo, n.foto.clave);
  }

  function quitarFoto(claveFoto: string) {
    setFotos((a) => {
      const f = a.find((x) => x.clave === claveFoto);
      if (f) URL.revokeObjectURL(f.vista);
      return a.filter((x) => x.clave !== claveFoto);
    });
  }

  async function enviar() {
    const listas = fotos.filter((f) => f.estado === "lista");
    if (!puedeEnviar({ texto, fotosListas: listas.length, fotosPendientes: fotos.length - listas.length, enviando })) {
      return;
    }
    const enviado = texto;
    setEnviando(true);
    setError(null);
    try {
      const r = await canal.enviar({
        pedido,
        texto: enviado,
        fotos: listas.map((f) => f.fotoId as string),
        vistoHasta: ultimoRef.current,
      });
      // Si falla, el texto y las fotos se quedan (diseño 4.3).
      if (!r.ok) return setError(r.error);
      for (const f of fotos) URL.revokeObjectURL(f.vista);
      setTexto((t) => textoTrasEnviar(t, enviado));
      setFotos([]);
      await leerNuevos();
    } catch {
      setError(mensajeDeError(null));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {hayAnteriores ? (
        <button
          type="button"
          onClick={() => void verAnteriores()}
          disabled={cargandoAnteriores}
          className="self-center rounded-full border border-linea bg-white px-4 py-2 text-[12.5px] font-semibold text-tinta disabled:opacity-60"
        >
          {cargandoAnteriores ? "Cargando…" : "Ver mensajes anteriores"}
        </button>
      ) : null}
      <div ref={registro} role="log" aria-live="polite" aria-label="Mensajes">
        {mensajes.length === 0 ? (
          <p className="text-[13.5px] text-gris">
            {esClienta ? "Todavía no hay mensajes. ¿En qué te ayudamos?" : "Todavía no hay mensajes."}
          </p>
        ) : (
          <ol className="flex flex-col gap-3">
            {mensajes.map((m) => (
              <Burbuja key={m.id} mensaje={m} urlFoto={canal.urlFoto} onVerFoto={setVisor} />
            ))}
          </ol>
        )}
      </div>
      {apagada ? (
        <p role="status" className="rounded-[12px] border border-linea bg-crema px-4 py-3 text-[13.5px] text-tinta">
          La tienda está apagada: por ahora no se pueden mandar mensajes.
        </p>
      ) : (
        <CajaMensaje
          lado={esClienta ? "clienta" : "panel"}
          texto={texto}
          onTexto={setTexto}
          fotos={fotos}
          onAgregarFotos={agregarFotos}
          onQuitarFoto={quitarFoto}
          pedido={pedido}
          onPedido={setPedido}
          pedidos={pedidos}
          enviando={enviando}
          error={error}
          onEnviar={() => void enviar()}
        />
      )}
      {esClienta ? <AvisoSimplificado contexto="mensajes" activo /> : null}
      {visor ? <VisorFoto src={canal.urlFoto(visor)} alt="Foto del mensaje" alCerrar={() => setVisor(null)} /> : null}
    </div>
  );
}
