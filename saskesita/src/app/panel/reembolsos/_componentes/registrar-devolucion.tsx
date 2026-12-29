"use client";

import { useState, useTransition } from "react";
import {
  buscarPedidoDevolucionAction,
  registrarDevolucionAction,
  type PedidoParaDevolucion,
} from "@/lib/datos/acciones-devoluciones";
import { notaDeMensaje } from "@/lib/chat/reglas";
import type { MensajeConstancia } from "@/lib/chat/tipos";
import type { MedioConstancia } from "@/lib/datos/acciones-cancelacion";
import { conFallo } from "@/lib/errores/codigos";
import { ETIQUETA_TIPO_DEVOLUCION, type TipoDevolucion } from "@/lib/reembolsos/presentacion";
import { CLASES, MensajesAccion, useAccionPanel } from "../../_componentes/accion-panel";
import { ElegirMensaje } from "../../_componentes/elegir-mensaje";
import { useAhoraLocal } from "../../_componentes/ahora-local";

const TIPOS = Object.keys(ETIQUETA_TIPO_DEVOLUCION) as TipoDevolucion[];

/**
 * «Registrar una devolución o reclamación» (A.2; decisión 11): la clienta avisó
 * por correo o WhatsApp. La hora del mensaje es la que cuenta para el plazo.
 */
export function RegistrarDevolucion() {
  const [numero, setNumero] = useState("");
  const [pedido, setPedido] = useState<PedidoParaDevolucion | null>(null);
  const [errorBusqueda, setErrorBusqueda] = useState<string | null>(null);
  const [buscando, iniciar] = useTransition();
  const { pendiente, error, ejecutar, avisar } = useAccionPanel();
  const ahora = useAhoraLocal();
  const [tipo, setTipo] = useState<TipoDevolucion>("revocacion");
  const [origen, setOrigen] = useState<"chat" | "correo" | "whatsapp">("whatsapp");
  const [elegido, setElegido] = useState<MensajeConstancia | null>(null);
  const [avisadoEn, setAvisadoEn] = useState("");
  const [piezas, setPiezas] = useState<string[]>([]);
  const [nota, setNota] = useState("");
  // B4 T10 (C/H8): un mixto que espera la preventa con lo de existencia ya enviado solo deja
  // reclamar o devolver las piezas de existencia (la preventa todavía no sale).
  const renglones = pedido?.soloExistencia ? pedido.renglones.filter((r) => !r.esPreventa) : (pedido?.renglones ?? []);
  // P6 (diseño 17.6): los mensajes de la clienta que sirven de constancia ([] sin la 0054).
  const mensajes = pedido?.mensajes ?? [];

  function buscar(e: React.FormEvent) {
    e.preventDefault();
    setErrorBusqueda(null);
    iniciar(async () => {
      // conFallo: un origen ajeno o una red caída no deben mandar el panel al error.tsx.
      const r = await conFallo(buscarPedidoDevolucionAction(numero));
      if (!r.ok) {
        setPedido(null);
        setErrorBusqueda(r.error);
        return;
      }
      setPedido(r.datos);
      setPiezas([]);
      // Con mensajes, «Por mensaje en la tienda web» va primero y elegido.
      setOrigen((r.datos.mensajes ?? []).length > 0 ? "chat" : "whatsapp");
      setElegido(null);
    });
  }

  function registrar(e: React.FormEvent) {
    e.preventDefault();
    if (!pedido) return;
    let medio: MedioConstancia;
    if (origen !== "chat") medio = origen;
    else if (elegido) medio = `chat:${elegido.id}` as const;
    else {
      avisar("Elige el mensaje de la clienta.");
      return;
    }
    const todas = piezas.length === 0 || piezas.length === renglones.length;
    ejecutar(() =>
      registrarDevolucionAction({
        pedidoId: pedido.pedidoId,
        tipo,
        origen: medio,
        // P6: con un mensaje, nula (la base toma la hora del mensaje).
        avisadoEn: origen === "chat" ? null : new Date(avisadoEn).toISOString(),
        itemIds: todas ? null : piezas,
        nota,
      }),
    );
  }

  return (
    <section
      aria-labelledby="registrar-devolucion"
      className="mb-5 rounded-md border border-linea bg-white px-5 py-4"
    >
      <h2 id="registrar-devolucion" className="font-serif text-lg text-tinta">
        Registrar una devolución o reclamación
      </h2>
      <p className="mb-3 text-xs text-gris">
        Para cuando la clienta te escribe por correo o WhatsApp. Ella también puede pedirla desde «Mi pedido».
      </p>
      <form onSubmit={buscar} className="flex flex-wrap items-end gap-3">
        <label className="block">
          <span className={CLASES.etiqueta}>Número de pedido</span>
          <input value={numero} onChange={(e) => setNumero(e.target.value)} required className={CLASES.campo} />
        </label>
        <button type="submit" disabled={buscando} className={CLASES.secundario}>
          {buscando ? "Buscando…" : "Buscar pedido"}
        </button>
        {errorBusqueda ? (
          // #9a4a4a y no text-rojo: AA sobre blanco (preflight, sección A).
          <p role="alert" className="w-full text-xs text-[#9a4a4a]">
            {errorBusqueda}
          </p>
        ) : null}
      </form>

      {pedido ? (
        <form onSubmit={registrar} className="mt-4 space-y-3">
          <p className="text-sm text-tinta">Pedido #{pedido.numero}</p>
          <label className="block">
            <span className={CLASES.etiqueta}>Tipo</span>
            <select value={tipo} onChange={(e) => setTipo(e.target.value as TipoDevolucion)} className={CLASES.campo}>
              {TIPOS.map((t) => (
                <option key={t} value={t}>
                  {ETIQUETA_TIPO_DEVOLUCION[t]}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className={CLASES.etiqueta}>Llegó por</span>
            <select
              value={origen}
              onChange={(e) => setOrigen(e.target.value as "chat" | "correo" | "whatsapp")}
              className={CLASES.campo}
            >
              {mensajes.length > 0 ? <option value="chat">Mensaje en la tienda web</option> : null}
              <option value="whatsapp">WhatsApp</option>
              <option value="correo">Correo</option>
            </select>
          </label>
          {origen === "chat" ? (
            <ElegirMensaje
              nombre="devolucion-mensaje"
              mensajes={mensajes}
              elegido={elegido?.id ?? null}
              onElegir={(m) => {
                setElegido(m);
                setNota(notaDeMensaje(m.id, m.texto));
              }}
            />
          ) : (
            <label className="block">
              <span className={CLASES.etiqueta}>Fecha y hora del mensaje</span>
              <input
                type="datetime-local"
                value={avisadoEn}
                max={ahora}
                onChange={(e) => setAvisadoEn(e.target.value)}
                required
                className={CLASES.campo}
              />
            </label>
          )}
          <fieldset>
            <legend className={CLASES.etiqueta}>
              {pedido.soloExistencia
                ? "Solo estas piezas de existencia (si no marcas ninguna, son todas; la preventa todavía no sale)"
                : "Solo estas piezas (si no marcas ninguna, es todo el pedido)"}
            </legend>
            {renglones.map((r) => (
              <label key={r.id} className="flex items-center gap-2 text-sm text-tinta">
                <input
                  type="checkbox"
                  checked={piezas.includes(r.id)}
                  onChange={() =>
                    setPiezas((prev) => (prev.includes(r.id) ? prev.filter((x) => x !== r.id) : [...prev, r.id]))
                  }
                  className="h-4 w-4 accent-rosa-vivo"
                />
                {r.cantidad} × {r.descripcion}
              </label>
            ))}
          </fieldset>
          <label className="block">
            <span className={CLASES.etiqueta}>Nota o evidencias</span>
            <textarea
              value={nota}
              onChange={(e) => setNota(e.target.value)}
              rows={2}
              required
              minLength={5}
              maxLength={500}
              className={CLASES.campo}
            />
          </label>
          <button type="submit" disabled={pendiente} className={CLASES.primario}>
            Registrar
          </button>
          <MensajesAccion pendiente={pendiente} error={error} />
        </form>
      ) : null}
    </section>
  );
}
