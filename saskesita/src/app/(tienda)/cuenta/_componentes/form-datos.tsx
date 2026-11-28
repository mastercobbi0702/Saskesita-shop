"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { actualizarMisDatosAction } from "./acciones-datos";

interface Props {
  nombreInicial: string;
  telefonoInicial: string;
  correo: string;
  proveedor: string | null;
}

/** Estado del mensaje tras guardar. */
type Aviso = { tipo: "ok" | "error"; texto: string } | null;

/**
 * Formulario editable de datos personales (nombre y teléfono). El correo es de
 * solo lectura (gestionado por el proveedor de login). Usa useTransition para
 * el guardado y refresca la ruta tras éxito.
 */
export function FormDatos({
  nombreInicial,
  telefonoInicial,
  correo,
  proveedor,
}: Props) {
  const router = useRouter();
  const [pendiente, startTransition] = useTransition();
  const [nombre, setNombre] = useState(nombreInicial);
  const [telefono, setTelefono] = useState(telefonoInicial);
  const [aviso, setAviso] = useState<Aviso>(null);

  function guardar(e: React.FormEvent) {
    e.preventDefault();
    setAviso(null);
    startTransition(async () => {
      const r = await actualizarMisDatosAction(nombre, telefono);
      if (r.ok) {
        setAviso({ tipo: "ok", texto: "Datos guardados." });
        router.refresh();
      } else {
        setAviso({ tipo: "error", texto: r.error });
      }
    });
  }

  function cancelar() {
    setNombre(nombreInicial);
    setTelefono(telefonoInicial);
    setAviso(null);
  }

  return (
    <form onSubmit={guardar}>
      {aviso ? (
        <div
          role={aviso.tipo === "error" ? "alert" : "status"}
          className={`mb-4 rounded-[12px] border px-4 py-3 text-[13.5px] ${
            aviso.tipo === "ok"
              ? "border-[#BFDCC4] bg-[#E6F1E8] text-verde"
              : "border-[#E2C5C5] bg-[#F6E7E7] text-rojo"
          }`}
        >
          {aviso.texto}
        </div>
      ) : null}

      <div className="grid gap-x-6 gap-y-5 md:grid-cols-2">
        <div className="flex flex-col">
          <label
            htmlFor="nombre"
            className="mb-[7px] text-[11px] uppercase tracking-[0.14em] text-gris"
          >
            Nombre
          </label>
          <input
            id="nombre"
            type="text"
            value={nombre}
            onChange={(e) => setNombre(e.target.value)}
            className="rounded-[2px] border border-linea bg-white px-[14px] py-3 text-[14.5px] text-tinta outline-none transition-colors focus:border-dorado"
          />
        </div>

        <div className="flex flex-col">
          <label
            htmlFor="telefono"
            className="mb-[7px] text-[11px] uppercase tracking-[0.14em] text-gris"
          >
            Teléfono (WhatsApp)
          </label>
          <input
            id="telefono"
            type="tel"
            value={telefono}
            onChange={(e) => setTelefono(e.target.value)}
            className="rounded-[2px] border border-linea bg-white px-[14px] py-3 text-[14.5px] text-tinta outline-none transition-colors focus:border-dorado"
          />
          <span className="mt-[6px] text-[11.5px] text-gris">
            Lo usamos para avisarte de preventas y envíos.
          </span>
        </div>

        <div className="flex flex-col md:col-span-2">
          <label
            htmlFor="correo"
            className="mb-[7px] text-[11px] uppercase tracking-[0.14em] text-gris"
          >
            Correo electrónico
          </label>
          <input
            id="correo"
            type="email"
            value={correo}
            readOnly
            className="rounded-[2px] border border-linea bg-crema px-[14px] py-3 text-[14.5px] text-gris outline-none"
          />
          <span className="mt-[6px] text-[11.5px] text-gris">
            {proveedor
              ? `Gestionado por ${proveedor}.`
              : "No puede modificarse aquí."}
          </span>
        </div>
      </div>

      <div className="mt-6 flex gap-3">
        <button
          type="submit"
          disabled={pendiente}
          className="rounded-full border border-rosa-vivo bg-rosa-vivo px-7 py-3 text-[13px] font-semibold uppercase tracking-[0.12em] text-white transition-opacity hover:opacity-90 disabled:opacity-60"
        >
          {pendiente ? "Guardando…" : "Guardar cambios"}
        </button>
        <button
          type="button"
          onClick={cancelar}
          disabled={pendiente}
          className="rounded-full border border-linea bg-transparent px-7 py-3 text-[13px] font-semibold uppercase tracking-[0.12em] text-[#4a463f] transition-colors hover:bg-crema disabled:opacity-60"
        >
          Cancelar
        </button>
      </div>
    </form>
  );
}
