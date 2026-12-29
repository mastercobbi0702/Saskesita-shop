"use client";

import { useId, useRef } from "react";
import { MAX_FOTOS_MENSAJE, MAX_TEXTO, largoChat, normalizarTextoChat, puedeEnviar } from "@/lib/chat/reglas";

/** Una foto agregada a la caja: `vista` es la URL local de la vista previa. */
export interface FotoCaja {
  clave: string;
  vista: string;
  estado: "subiendo" | "lista" | "error";
  fotoId: string | null;
  error: string | null;
}

const MILES = new Intl.NumberFormat("es-MX");
const BOTON =
  "inline-flex items-center gap-2 rounded-full border px-5 py-[10px] text-[13px] font-semibold transition-opacity disabled:cursor-not-allowed disabled:opacity-60";

/**
 * La caja (diseño 4.3): «Tu mensaje» con su contador (cuenta como la base, sin maxLength), «Agregar fotos»
 * (hasta 3, jpeg/png/webp, sin capture), «Enviar», el pedido marcado y los errores. Las dos líneas de
 * comprobante y CLABE salen solo del lado de la clienta.
 */
export function CajaMensaje(p: {
  lado: "clienta" | "panel";
  texto: string;
  onTexto: (texto: string) => void;
  fotos: FotoCaja[];
  onAgregarFotos: (archivos: File[]) => void;
  onQuitarFoto: (clave: string) => void;
  /** Clienta: el número del chip. Panel: el id elegido en la lista. */
  pedido: string | null;
  onPedido: (pedido: string | null) => void;
  pedidos?: { valor: string; etiqueta: string }[];
  enviando: boolean;
  error: string | null;
  onEnviar: () => void;
}) {
  const id = useId();
  const entrada = useRef<HTMLInputElement>(null);
  const largo = largoChat(normalizarTextoChat(p.texto));
  const listas = p.fotos.filter((f) => f.estado === "lista").length;
  const puede = puedeEnviar({
    texto: p.texto,
    fotosListas: listas,
    fotosPendientes: p.fotos.length - listas,
    enviando: p.enviando,
  });

  return (
    <form
      className="flex flex-col gap-3 rounded-[14px] border border-linea bg-white p-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (puede) p.onEnviar();
      }}
    >
      {p.lado === "clienta" && p.pedido ? (
        <p className="text-[12.5px] text-tinta">
          <span>Sobre el pedido {p.pedido}</span> ·{" "}
          <button type="button" onClick={() => p.onPedido(null)} className="underline">
            Quitar
          </button>
        </p>
      ) : null}
      {p.lado === "panel" && p.pedidos && p.pedidos.length > 0 ? (
        <label className="flex items-center gap-2 text-[12.5px] text-tinta">
          Sobre el pedido
          <select
            value={p.pedido ?? ""}
            onChange={(e) => p.onPedido(e.target.value === "" ? null : e.target.value)}
            className="rounded-[8px] border border-linea bg-white px-2 py-1"
          >
            <option value="">Ninguno</option>
            {p.pedidos.map((o) => (
              <option key={o.valor} value={o.valor}>
                {o.etiqueta}
              </option>
            ))}
          </select>
        </label>
      ) : null}

      <label htmlFor={`${id}-texto`} className="text-[13px] font-semibold text-tinta">
        Tu mensaje
      </label>
      <textarea
        id={`${id}-texto`}
        value={p.texto}
        onChange={(e) => p.onTexto(e.target.value)}
        rows={3}
        aria-describedby={`${id}-contador`}
        className="w-full resize-y rounded-[10px] border border-linea px-3 py-2 text-[14px] text-tinta"
      />
      <p
        id={`${id}-contador`}
        className={`-mt-2 text-right text-[12px] ${largo > MAX_TEXTO ? "font-semibold text-[#9b2c2c]" : "text-gris"}`}
      >
        {MILES.format(largo)}/{MILES.format(MAX_TEXTO)}
      </p>

      {p.fotos.length > 0 ? (
        <ul className="flex flex-wrap gap-3">
          {p.fotos.map((f, i) => (
            <li key={f.clave} className="flex w-24 flex-col gap-1">
              {/* eslint-disable-next-line @next/next/no-img-element -- vista previa local (blob:) */}
              <img src={f.vista} alt={`Foto ${i + 1} para mandar`} className="h-24 w-24 rounded-[10px] object-cover" />
              <span aria-live="polite" className="text-[11.5px] text-gris">
                {f.estado === "subiendo" ? "Subiendo…" : f.estado === "lista" ? "Lista" : f.error}
              </span>
              <button
                type="button"
                onClick={() => p.onQuitarFoto(f.clave)}
                aria-label={`Quitar la foto ${i + 1}`}
                className="text-left text-[12px] underline"
              >
                Quitar
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <input
          ref={entrada}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          multiple
          className="hidden"
          onChange={(e) => {
            const archivos = Array.from(e.target.files ?? []);
            e.target.value = "";
            if (archivos.length > 0) p.onAgregarFotos(archivos);
          }}
        />
        <button
          type="button"
          onClick={() => entrada.current?.click()}
          disabled={p.enviando || p.fotos.length >= MAX_FOTOS_MENSAJE}
          className={`${BOTON} border-linea bg-white text-tinta`}
        >
          Agregar fotos
        </button>
        <button type="submit" disabled={!puede} className={`${BOTON} border-rosa-vivo bg-rosa-vivo text-white`}>
          {p.enviando ? "Enviando…" : "Enviar"}
        </button>
      </div>

      {p.lado === "clienta" ? (
        <>
          <p className="text-[12px] text-gris">
            ¿Es tu comprobante de pago? Súbelo en «Subir comprobante» de tu pedido. Solo si el sitio ya no te deja,
            mándanos aquí una captura y lo revisamos.
          </p>
          <p className="text-[12px] text-gris">
            No mandes aquí tu CLABE: tu cuenta para un reembolso va en «Mi pedido», con un código a tu correo.
          </p>
        </>
      ) : null}

      {p.error ? (
        <p role="alert" className="rounded-[12px] border border-[#E2C5C5] bg-[#F6E7E7] px-3 py-2 text-[12.5px] text-tinta">
          {p.error}
        </p>
      ) : null}
    </form>
  );
}
