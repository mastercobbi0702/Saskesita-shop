"use client";

import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { Resultado } from "@/lib/datos/acciones-mi-pedido";
import { conFallo } from "@/lib/errores/codigos";

/**
 * Confirmación de una acción de dinero (A.2, §9.6): con la sesión de la dueña
 * del pedido basta confirmar; por enlace, un código de 6 dígitos que llega al
 * correo del pedido. Si el núcleo rechaza DESPUÉS de gastar el código (p. ej.
 * el pedido ya salió), la clienta puede pedir otro sin recargar (residual 3,
 * H7). Cada llamada va en `conFallo`: red caída u origen ajeno no deja el botón
 * colgado ni muestra un código crudo (residual 4).
 * `refrescar={false}`: no recarga los datos al terminar, para que `listo` siga a la vista aunque la
 * tarjeta que lo contiene ya no saldría en la recarga (B4 T7, «¿Prefieres saldo a favor?»).
 * B6 T10 (13): `listo` se fija al confirmar; la recarga puede cambiarlo (al cancelar «Solo la
 * preventa» el pedido ya no tiene preventa y el padre pasaría «Cancelaste tu compra»).
 */
export function ConfirmarConCodigo({
  porSesion,
  textoBoton,
  textoConfirmar,
  listo,
  pedirCodigo,
  confirmar,
  refrescar = true,
}: {
  porSesion: boolean;
  textoBoton: string;
  textoConfirmar: string;
  listo: string;
  pedirCodigo: () => Promise<Resultado>;
  confirmar: (codigo: string | null) => Promise<Resultado>;
  refrescar?: boolean;
}) {
  const router = useRouter();
  const [fase, setFase] = useState<"inicio" | "seguro" | "codigo" | "listo">("inicio");
  const [codigo, setCodigo] = useState("");
  const [aviso, setAviso] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [listoFijo, setListoFijo] = useState<string | null>(null);
  const [pendiente, iniciar] = useTransition();
  const idNota = useId();

  const correr = (accion: () => Promise<Resultado>, despues: () => void) =>
    iniciar(async () => {
      setError(null);
      setAviso(null);
      const r = await conFallo(accion());
      if (!r.ok) return setError(r.error);
      despues();
    });
  const terminar = () => {
    setListoFijo(listo);
    setFase("listo");
    if (refrescar) router.refresh();
  };
  const otroCodigo = () =>
    correr(pedirCodigo, () => {
      setCodigo("");
      setAviso("Te enviamos otro código al correo de tu pedido.");
    });

  const boton =
    "mt-3 inline-flex rounded-full border border-rosa-vivo px-5 py-2 text-[13px] font-semibold text-rosa-vivo hover:bg-rosa-suave disabled:opacity-60";

  return (
    <div>
      {fase === "inicio" ? (
        <button
          type="button"
          disabled={pendiente}
          className={boton}
          onClick={() => (porSesion ? setFase("seguro") : correr(pedirCodigo, () => setFase("codigo")))}
        >
          {textoBoton}
        </button>
      ) : null}
      {fase === "seguro" ? (
        <div className="mt-3 flex flex-wrap gap-3">
          {/* El botón que abrió esta fase se desmonta: el foco pasa aquí y no cae al body. */}
          <button
            type="button"
            autoFocus
            disabled={pendiente}
            className={boton}
            onClick={() => correr(() => confirmar(null), terminar)}
          >
            {textoConfirmar}
          </button>
          <button type="button" className="mt-3 text-[13px] text-tinta underline" onClick={() => setFase("inicio")}>
            No, regresar
          </button>
        </div>
      ) : null}
      {fase === "codigo" ? (
        <form
          className="mt-3"
          onSubmit={(e) => {
            e.preventDefault();
            correr(() => confirmar(codigo), terminar);
          }}
        >
          {/* Región viva montada con la fase: «Pedir otro código» cambia su texto y se anuncia. */}
          <p id={idNota} role="status" className="text-[13px] text-tinta">
            {aviso ?? "Te enviamos un código al correo de tu pedido."}
          </p>
          <label className="mt-2 block text-[13.5px] text-tinta">
            Código de 6 dígitos
            <input
              value={codigo}
              onChange={(e) => setCodigo(e.target.value.replace(/\D/g, "").slice(0, 6))}
              inputMode="numeric"
              autoComplete="one-time-code"
              // El botón que abrió esta fase se desmonta: el foco va al campo y el aviso se lee con él.
              autoFocus
              aria-describedby={idNota}
              className="mt-1 block w-[180px] rounded-[10px] border border-linea bg-white px-3 py-2 text-[15px]"
            />
          </label>
          <button type="submit" disabled={pendiente || codigo.length !== 6} className={boton}>
            {textoConfirmar}
          </button>
          <button type="button" disabled={pendiente} onClick={otroCodigo} className="ml-4 mt-3 text-[13px] text-tinta underline">
            Pedir otro código
          </button>
        </form>
      ) : null}
      {fase === "listo" ? (
        <p role="status" className="mt-3 text-[13.5px] text-verde-osc">
          {listoFijo ?? listo}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="mt-3 rounded-[10px] border border-[#E2C5C5] bg-[#F6E7E7] px-3 py-2 text-[13px] text-tinta">
          {error}
        </p>
      ) : null}
    </div>
  );
}
