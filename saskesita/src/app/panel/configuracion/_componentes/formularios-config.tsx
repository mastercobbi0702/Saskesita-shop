"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { guardarConfigAction } from "@/lib/datos/acciones-config";
import type {
  TarifasEnvio,
  UmbralEnvioGratis,
  DatosBancarios,
  Contacto,
  TextosLegales,
} from "./lectura-config";

/**
 * Formularios de la sección de Configuración. Cada tarjeta edita una clave de
 * la tabla `configuracion` (valor jsonb) y guarda con `guardarConfigAction`.
 * Tras un guardado correcto se refresca la ruta para releer el valor del
 * servidor. Las formas y los helpers de lectura del jsonb viven en
 * `lectura-config.ts` (módulo sin `"use client"`, lo usa el servidor).
 */

// ---------------------------------------------------------------------------
// Componentes de presentación reutilizables.
// ---------------------------------------------------------------------------

const CLASE_INPUT =
  "w-full rounded-[10px] border border-linea bg-white px-3 py-2 text-sm text-tinta outline-none focus:border-dorado";

function Tarjeta({
  titulo,
  descripcion,
  children,
}: {
  titulo: string;
  descripcion?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="mb-6 rounded-md border border-linea bg-white p-6">
      <h2 className="font-serif text-lg text-tinta">{titulo}</h2>
      {descripcion ? (
        <p className="mb-4 mt-1 text-xs text-gris">{descripcion}</p>
      ) : (
        <div className="mb-4" />
      )}
      {children}
    </section>
  );
}

function Campo({
  etiqueta,
  children,
}: {
  etiqueta: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs uppercase tracking-wider text-gris">
        {etiqueta}
      </span>
      {children}
    </label>
  );
}

function BarraGuardar({
  pendiente,
  ok,
  error,
}: {
  pendiente: boolean;
  ok: boolean;
  error: string | null;
}) {
  return (
    <div className="mt-5 flex items-center justify-end gap-3">
      {ok ? (
        <span role="status" className="text-xs text-verde">
          ✓ Guardado
        </span>
      ) : null}
      {error ? (
        <span role="alert" className="text-xs text-rojo">
          {error}
        </span>
      ) : null}
      <button
        type="submit"
        disabled={pendiente}
        className="rounded-full border border-rosa-vivo bg-rosa-vivo px-5 py-2 text-sm text-white transition-colors hover:bg-rosa-vivo/90 disabled:opacity-60"
      >
        {pendiente ? "Guardando…" : "Guardar cambios"}
      </button>
    </div>
  );
}

/**
 * Hook compartido por todos los formularios: gestiona el envío a la acción,
 * los estados de pendiente/ok/error y el refresh tras un guardado correcto.
 */
function useGuardar(clave: string) {
  const router = useRouter();
  const [pendiente, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState(false);

  function guardar(valor: unknown) {
    setError(null);
    setOk(false);
    startTransition(async () => {
      const res = await guardarConfigAction(clave, valor);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setOk(true);
      router.refresh();
    });
  }

  return { guardar, pendiente, error, ok };
}

// ---------------------------------------------------------------------------
// 1) Tarifas de envío
// ---------------------------------------------------------------------------

export function FormTarifasEnvio({ inicial }: { inicial: TarifasEnvio }) {
  const [v, setV] = useState(inicial);
  const { guardar, pendiente, error, ok } = useGuardar("tarifas_envio");

  function num(campo: keyof TarifasEnvio) {
    return (e: React.ChangeEvent<HTMLInputElement>) =>
      setV({ ...v, [campo]: Number(e.target.value) || 0 });
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        guardar(v);
      }}
    >
      <Tarjeta
        titulo="Tarifas de envío"
        descripcion="Costo por paquetería. Se muestra a la clienta en el checkout."
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Campo etiqueta="Estafeta">
            <input
              type="number"
              min={0}
              step="0.01"
              value={v.estafeta}
              onChange={num("estafeta")}
              className={CLASE_INPUT}
            />
          </Campo>
          <Campo etiqueta="FedEx">
            <input
              type="number"
              min={0}
              step="0.01"
              value={v.fedex}
              onChange={num("fedex")}
              className={CLASE_INPUT}
            />
          </Campo>
          <Campo etiqueta="Correos de México">
            <input
              type="number"
              min={0}
              step="0.01"
              value={v.correos}
              onChange={num("correos")}
              className={CLASE_INPUT}
            />
          </Campo>
        </div>
        <BarraGuardar pendiente={pendiente} ok={ok} error={error} />
      </Tarjeta>
    </form>
  );
}

// ---------------------------------------------------------------------------
// 2) Umbral de envío gratis
// ---------------------------------------------------------------------------

export function FormUmbralEnvio({ inicial }: { inicial: UmbralEnvioGratis }) {
  const [v, setV] = useState(inicial);
  const { guardar, pendiente, error, ok } = useGuardar("umbral_envio_gratis");

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        guardar(v);
      }}
    >
      <Tarjeta
        titulo="Envío gratis"
        descripcion="Las compras iguales o mayores a este monto no pagan envío."
      >
        <Campo etiqueta="Monto a partir del cual el envío es gratis">
          <input
            type="number"
            min={0}
            step="0.01"
            value={v.monto}
            onChange={(e) => setV({ monto: Number(e.target.value) || 0 })}
            className={`${CLASE_INPUT} max-w-xs`}
          />
        </Campo>
        <BarraGuardar pendiente={pendiente} ok={ok} error={error} />
      </Tarjeta>
    </form>
  );
}

// ---------------------------------------------------------------------------
// 3) Datos bancarios
// ---------------------------------------------------------------------------

export function FormDatosBancarios({ inicial }: { inicial: DatosBancarios }) {
  const [v, setV] = useState(inicial);
  const { guardar, pendiente, error, ok } = useGuardar("datos_bancarios");

  function txt(campo: keyof DatosBancarios) {
    return (e: React.ChangeEvent<HTMLInputElement>) =>
      setV({ ...v, [campo]: e.target.value });
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        guardar(v);
      }}
    >
      <Tarjeta
        titulo="Datos bancarios"
        descripcion="Se muestran a quien elija transferencia bancaria."
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Campo etiqueta="Banco">
            <input
              value={v.banco}
              onChange={txt("banco")}
              required
              className={CLASE_INPUT}
            />
          </Campo>
          <Campo etiqueta="Titular de la cuenta">
            <input
              value={v.titular}
              onChange={txt("titular")}
              required
              className={CLASE_INPUT}
            />
          </Campo>
        </div>
        <div className="mt-4">
          <Campo etiqueta="CLABE interbancaria">
            <input
              value={v.clabe}
              onChange={txt("clabe")}
              inputMode="numeric"
              required
              autoComplete="off"
              spellCheck={false}
              aria-describedby="ayuda-clabe"
              className={`${CLASE_INPUT} font-mono`}
            />
          </Campo>
          {/* Fuera del <label>: así la pista se anuncia como descripción y no
              se suma al nombre accesible del campo. */}
          <p id="ayuda-clabe" className="mt-1.5 text-xs text-gris">
            18 dígitos. Se revisa el dígito verificador para atrapar un número
            mal copiado antes de que una clienta transfiera a otra cuenta.
          </p>
        </div>
        <BarraGuardar pendiente={pendiente} ok={ok} error={error} />
      </Tarjeta>
    </form>
  );
}

// ---------------------------------------------------------------------------
// 4) Contacto
// ---------------------------------------------------------------------------

export function FormContacto({ inicial }: { inicial: Contacto }) {
  const [v, setV] = useState(inicial);
  const { guardar, pendiente, error, ok } = useGuardar("contacto");

  function txt(campo: keyof Contacto) {
    return (e: React.ChangeEvent<HTMLInputElement>) =>
      setV({ ...v, [campo]: e.target.value });
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        guardar(v);
      }}
    >
      <Tarjeta
        titulo="Contacto"
        descripcion="Datos de contacto visibles en la tienda."
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Campo etiqueta="WhatsApp">
            <input
              value={v.whatsapp}
              onChange={txt("whatsapp")}
              className={CLASE_INPUT}
            />
          </Campo>
          <Campo etiqueta="Email">
            <input
              type="email"
              value={v.email}
              onChange={txt("email")}
              className={CLASE_INPUT}
            />
          </Campo>
          <Campo etiqueta="Ciudad">
            <input
              value={v.ciudad}
              onChange={txt("ciudad")}
              className={CLASE_INPUT}
            />
          </Campo>
          <Campo etiqueta="Facebook (URL)">
            <input
              value={v.facebook}
              onChange={txt("facebook")}
              placeholder="https://www.facebook.com/Saskesita/"
              className={CLASE_INPUT}
            />
          </Campo>
          <Campo etiqueta="Instagram (URL)">
            <input
              value={v.instagram}
              onChange={txt("instagram")}
              placeholder="https://www.instagram.com/saskesiita/"
              className={CLASE_INPUT}
            />
          </Campo>
        </div>
        <BarraGuardar pendiente={pendiente} ok={ok} error={error} />
      </Tarjeta>
    </form>
  );
}

// ---------------------------------------------------------------------------
// 5) Textos legales
// ---------------------------------------------------------------------------

export function FormTextosLegales({ inicial }: { inicial: TextosLegales }) {
  const [v, setV] = useState(inicial);
  const { guardar, pendiente, error, ok } = useGuardar("textos_legales");

  function txt(campo: keyof TextosLegales) {
    return (e: React.ChangeEvent<HTMLTextAreaElement>) =>
      setV({ ...v, [campo]: e.target.value });
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        guardar(v);
      }}
    >
      <Tarjeta
        titulo="Textos legales"
        descripcion="Documentos visibles en el pie de la tienda. Edítalos cuando cambien tus políticas."
      >
        <div className="space-y-4">
          <Campo etiqueta="Aviso de privacidad">
            <textarea
              rows={5}
              value={v.aviso_privacidad}
              onChange={txt("aviso_privacidad")}
              className={CLASE_INPUT}
            />
          </Campo>
          <Campo etiqueta="Términos y condiciones">
            <textarea
              rows={5}
              value={v.terminos}
              onChange={txt("terminos")}
              className={CLASE_INPUT}
            />
          </Campo>
          <Campo etiqueta="Política de preventa">
            <textarea
              rows={5}
              value={v.politica_preventa}
              onChange={txt("politica_preventa")}
              className={CLASE_INPUT}
            />
          </Campo>
        </div>
        <BarraGuardar pendiente={pendiente} ok={ok} error={error} />
      </Tarjeta>
    </form>
  );
}
