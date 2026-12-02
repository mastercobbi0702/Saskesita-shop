"use client";

import { useState } from "react";
import { fechaHoraPanel } from "@/lib/comprobantes/revision";
import { pendientesDelBorrador } from "@/lib/config/fase3";
import { publicarTerminosAction } from "@/lib/datos/acciones-config";
import type { Carga } from "@/lib/datos/comprobantes-admin";
import type { VersionPublicada } from "@/lib/datos/configuracion-fase3";
import { CLASES, MensajesAccion, useAccionPanel } from "../../_componentes/accion-panel";

/**
 * Versiones de los Términos (A.3): cada pedido guarda la que aceptó la clienta y
 * /legal/terminos?v= la muestra. Una versión publicada no se cambia ni se borra:
 * si algo está mal, se publica la siguiente. El texto sale del borrador legal
 * revisado por el abogado, ya sin corchetes.
 */
export function PublicarTerminos({
  versiones,
  versionSugerida,
  textoInicial,
}: {
  versiones: Carga<VersionPublicada>;
  versionSugerida: string;
  textoInicial: string;
}) {
  const { pendiente, error, ejecutar } = useAccionPanel();
  const [version, setVersion] = useState(versionSugerida);
  const [texto, setTexto] = useState(textoInicial);
  const [conPena, setConPena] = useState(false);
  const pendientes = pendientesDelBorrador(texto);

  return (
    <section aria-labelledby="terminos-versiones" className="mb-6 rounded-md border border-linea bg-white p-6">
      <h2 id="terminos-versiones" className="font-serif text-lg text-tinta">
        Versiones publicadas de los Términos
      </h2>
      <p className="mb-4 mt-1 text-xs text-gris">
        Con la tienda nueva encendida, la página de Términos muestra la versión vigente y cada pedido guarda la que
        aceptó la clienta. Publícala el día del encendido, después de la revisión del abogado.
      </p>

      {!versiones.ok ? (
        <p role="alert" className="mb-4 text-sm text-[#9a4a4a]">
          No se pudieron leer las versiones publicadas.
        </p>
      ) : versiones.filas.length === 0 ? (
        <p className="mb-4 text-sm text-gris">Todavía no hay ninguna versión publicada.</p>
      ) : (
        <ul className="mb-4 space-y-1 text-sm text-tinta">
          {versiones.filas.map((v) => (
            <li key={v.version}>
              Versión {v.version} · publicada el {fechaHoraPanel(v.publicado_en)} ·{" "}
              {v.incluye_pena_l2 ? "con" : "sin"} la pena de la cláusula 6.9 · huella{" "}
              <span className="font-mono text-xs">{v.sha256.slice(0, 12)}</span>
            </li>
          ))}
        </ul>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          ejecutar(
            () => publicarTerminosAction({ version, texto, incluyePenaL2: conPena }),
            `Una versión publicada no se puede cambiar ni borrar. ¿Publicar la versión ${version}?`,
          );
        }}
        className="space-y-3"
      >
        <label className="block max-w-xs">
          <span className={CLASES.etiqueta}>Número de versión</span>
          <input
            value={version}
            onChange={(e) => setVersion(e.target.value)}
            pattern="\d+\.\d+"
            required
            className={`${CLASES.campo} font-mono`}
          />
        </label>
        <label className="block">
          <span className={CLASES.etiqueta}>Texto de la versión a publicar</span>
          <textarea
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            rows={16}
            required
            className={`${CLASES.campo} font-mono text-xs`}
          />
        </label>
        <label className="flex items-start gap-2 text-sm text-tinta">
          <input
            type="checkbox"
            checked={conPena}
            onChange={(e) => setConPena(e.target.checked)}
            className="mt-1 h-4 w-4 accent-rosa-vivo"
          />
          <span>Esta versión incluye la pena por preventa no liquidada (cláusula 6.9)</span>
        </label>
        {pendientes.length > 0 ? (
          <p role="status" className="text-xs text-dorado-osc">
            Faltan por llenar o borrar: {pendientes.slice(0, 8).join(" · ")}
          </p>
        ) : null}
        <button
          type="submit"
          disabled={pendiente || pendientes.length > 0 || texto.trim().length === 0}
          className={CLASES.primario}
        >
          Publicar versión
        </button>
        <MensajesAccion pendiente={pendiente} error={error} />
      </form>
    </section>
  );
}
