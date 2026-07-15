import { Fragment } from "react";
import { parsearFormatoLegal, type TramoLegal } from "@/lib/legales/formato";

/**
 * Renderiza el contenido legal editable (mini-formato de `formato.ts`) como
 * JSX con los MISMOS estilos que las páginas legales hardcodeadas. Todo el
 * texto viaja como nodos de texto de React (nunca HTML crudo), así que
 * cualquier etiqueta que escriba la administradora se muestra literal.
 */

// Estilos idénticos a los de src/app/legal/*/page.tsx.
const H2 = "mt-10 font-serif text-[22px] font-medium text-tinta";
const UL = "mt-3 list-disc space-y-2 pl-6";

function Tramos({ tramos }: { tramos: TramoLegal[] }) {
  return (
    <>
      {tramos.map((t, i) =>
        t.negrita ? (
          <strong key={i}>{t.texto}</strong>
        ) : (
          <Fragment key={i}>{t.texto}</Fragment>
        ),
      )}
    </>
  );
}

export function ContenidoLegal({ contenido }: { contenido: string }) {
  const bloques = parsearFormatoLegal(contenido);

  return (
    <>
      {bloques.map((bloque, i) => {
        if (bloque.tipo === "subtitulo") {
          return (
            <h2 key={i} className={H2}>
              <Tramos tramos={bloque.tramos} />
            </h2>
          );
        }
        if (bloque.tipo === "lista") {
          return (
            <ul key={i} className={UL}>
              {bloque.elementos.map((elemento, j) => (
                <li key={j}>
                  <Tramos tramos={elemento} />
                </li>
              ))}
            </ul>
          );
        }
        return (
          <p key={i} className="mt-3">
            <Tramos tramos={bloque.tramos} />
          </p>
        );
      })}
    </>
  );
}
