"use client";

import { useState, useTransition, type FormEvent } from "react";
import { enlaceWhatsApp } from "@/lib/contacto";
import {
  canjearCodigoAction,
  reenviarEnlaceVencidoAction,
  solicitarCodigoAction,
} from "@/lib/datos/acciones-mi-pedido";
import { conFallo } from "@/lib/errores/codigos";

/**
 * Recuperar «Mi pedido» (spec §4 «Recuperación» y legal §12.4): número +
 * correo → código de 6 dígitos (15 minutos) → recarga dura. La respuesta nunca
 * dice si el pedido existe. WhatsApp siempre a la vista, por si el correo no
 * llega. «Envíame un enlace nuevo» solo con la cookie corta del enlace vencido
 * y con la tienda activa (antes del encendido ese correo sale descartado).
 * Cada acción va en `conFallo`: red caída u origen ajeno no deja el botón
 * colgado ni muestra un código crudo (residual 4).
 */
const CAMPO =
  "mt-1 w-full rounded-[10px] border border-linea bg-white px-3 py-2 text-[15px] text-tinta focus:border-rosa-vivo focus:outline-none";
const BOTON =
  "mt-4 inline-flex rounded-full border border-rosa-vivo bg-rosa-vivo px-[26px] py-[12px] text-[13px] font-semibold uppercase tracking-[0.08em] text-white hover:opacity-90 disabled:opacity-60";

export function FormularioRecuperar({
  numeroInicial,
  enlaceVencido,
  activo,
  whatsapp,
}: {
  numeroInicial: string;
  enlaceVencido: boolean;
  activo: boolean;
  whatsapp: string | null;
}) {
  const [numero, setNumero] = useState(numeroInicial);
  const [correo, setCorreo] = useState("");
  const [codigo, setCodigo] = useState("");
  const [fase, setFase] = useState<"datos" | "codigo">("datos");
  const [aviso, setAviso] = useState<string | null>(null);
  const [reenviadoA, setReenviadoA] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendiente, iniciar] = useTransition();
  const wa = enlaceWhatsApp(
    whatsapp,
    numero ? `Hola, no me llega el código de mi pedido ${numero}.` : "Hola, necesito ayuda para ver mi pedido.",
  );

  function pedir(e: FormEvent) {
    e.preventDefault();
    iniciar(async () => {
      setError(null);
      const r = await conFallo(solicitarCodigoAction(numero, correo));
      if (!r.ok) return setError(r.error);
      setAviso(r.mensaje);
      setFase("codigo");
    });
  }

  function canjear(e: FormEvent) {
    e.preventDefault();
    iniciar(async () => {
      setError(null);
      const r = await conFallo(canjearCodigoAction(numero, codigo));
      if (!r.ok) return setError(r.error);
      // Recarga dura: la cookie nueva viaja en la siguiente petición.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign(`/pedido/${encodeURIComponent(r.numero)}`);
    });
  }

  function reenviar() {
    iniciar(async () => {
      setError(null);
      const r = await conFallo(reenviarEnlaceVencidoAction());
      if (!r.ok) return setError(r.error);
      setReenviadoA(r.correo);
    });
  }

  function otroCodigo() {
    setCodigo("");
    setError(null);
    setFase("datos");
  }

  return (
    <div>
      {/* B7-bis T4: la acción borra la cookie corta y Next vuelve a pintar la página con
          enlaceVencido=false; el aviso de «Listo» se queda (el estado del formulario sigue). */}
      {(enlaceVencido || reenviadoA !== null) && activo ? (
        <div className="mb-6 rounded-[12px] border border-linea bg-crema p-5">
          {reenviadoA !== null ? (
            <p role="status" className="text-[14px] text-tinta">
              Listo: te enviamos un enlace nuevo a {reenviadoA || "el correo de tu pedido"}.
            </p>
          ) : (
            <>
              <p className="text-[14px] text-tinta">Te podemos mandar un enlace nuevo al correo de tu pedido.</p>
              <button type="button" onClick={reenviar} disabled={pendiente} className={BOTON}>
                Envíame un enlace nuevo al correo de mi pedido
              </button>
            </>
          )}
        </div>
      ) : null}

      {fase === "datos" ? (
        <form onSubmit={pedir} noValidate>
          <label htmlFor="recuperar-numero" className="block text-[14px] text-tinta">
            Número de pedido
          </label>
          <input
            id="recuperar-numero"
            value={numero}
            onChange={(e) => setNumero(e.target.value)}
            placeholder="SK-01023"
            autoComplete="off"
            required
            className={CAMPO}
          />
          <label htmlFor="recuperar-correo" className="mt-4 block text-[14px] text-tinta">
            Correo de tu pedido
          </label>
          <input
            id="recuperar-correo"
            type="email"
            value={correo}
            onChange={(e) => setCorreo(e.target.value)}
            autoComplete="email"
            required
            className={CAMPO}
          />
          <button type="submit" disabled={pendiente || !numero || !correo} className={BOTON}>
            Enviarme un código
          </button>
        </form>
      ) : (
        <form onSubmit={canjear} noValidate>
          {aviso ? (
            <p id="recuperar-aviso" role="status" className="mb-4 text-[14px] text-tinta">
              {aviso}
            </p>
          ) : null}
          <label htmlFor="recuperar-codigo" className="block text-[14px] text-tinta">
            Código de 6 dígitos
          </label>
          <input
            id="recuperar-codigo"
            value={codigo}
            onChange={(e) => setCodigo(e.target.value.replace(/\D/g, "").slice(0, 6))}
            inputMode="numeric"
            autoComplete="one-time-code"
            required
            // Al pasar de «datos» a «código» el foco va al campo y el aviso se lee con él.
            autoFocus
            aria-describedby={aviso ? "recuperar-aviso recuperar-vigencia" : "recuperar-vigencia"}
            className={CAMPO}
          />
          <p id="recuperar-vigencia" className="mt-2 text-[12.5px] text-gris">Vale 15 minutos. Revisa también tu correo no deseado.</p>
          <button type="submit" disabled={pendiente || codigo.length !== 6} className={BOTON}>
            Ver mi pedido
          </button>
          <button type="button" onClick={otroCodigo} className="ml-4 mt-4 text-[13px] text-tinta underline">
            Pedir otro código
          </button>
        </form>
      )}

      {error ? (
        <p role="alert" className="mt-4 rounded-[12px] border border-[#E2C5C5] bg-[#F6E7E7] px-3 py-2 text-[13px] text-tinta">
          {error}
        </p>
      ) : null}

      {wa ? (
        <p className="mt-6 text-[13.5px] text-gris">
          ¿No te llega el código?{" "}
          <a href={wa} target="_blank" rel="noopener noreferrer" className="underline">
            Escríbenos por WhatsApp con tu número de pedido
          </a>
          .
        </p>
      ) : null}
    </div>
  );
}
