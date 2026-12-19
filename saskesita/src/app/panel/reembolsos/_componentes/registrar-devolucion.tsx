"use client";

import { useState, useTransition } from "react";
import {
  buscarPedidoDevolucionAction,
  registrarDevolucionAction,
  type PedidoParaDevolucion,
} from "@/lib/datos/acciones-devoluciones";
import { conFallo } from "@/lib/errores/codigos";
import { ETIQUETA_TIPO_DEVOLUCION, type TipoDevolucion } from "@/lib/reembolsos/presentacion";
import { CLASES, MensajesAccion, useAccionPanel } from "../../_componentes/accion-panel";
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
  const { pendiente, error, ejecutar } = useAccionPanel();
  const ahora = useAhoraLocal();
  const [tipo, setTipo] = useState<TipoDevolucion>("revocacion");
  const [origen, setOrigen] = useState<"correo" | "whatsapp">("whatsapp");
  const [avisadoEn, setAvisadoEn] = useState("");
  const [piezas, setPiezas] = useState<string[]>([]);
  const [nota, setNota] = useState("");
  // B4 T10 (C/H8): un mixto que espera la preventa con lo de existencia ya enviado solo deja
  // reclamar o devolver las piezas de existencia (la preventa todavía no sale).
  const renglones = pedido?.soloExistencia ? pedido.renglones.filter((r) => !r.esPreventa) : (pedido?.renglones ?? []);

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
    });
  }

  function registrar(e: React.FormEvent) {
    e.preventDefault();
    if (!pedido) return;
    const todas = piezas.length === 0 || piezas.length === renglones.length;
    ejecutar(() =>
      registrarDevolucionAction({
        pedidoId: pedido.pedidoId,
        tipo,
        origen,
        avisadoEn: new Date(avisadoEn).toISOString(),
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
              onChange={(e) => setOrigen(e.target.value as "correo" | "whatsapp")}
              className={CLASES.campo}
            >
              <option value="whatsapp">WhatsApp</option>
              <option value="correo">Correo</option>
            </select>
          </label>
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
