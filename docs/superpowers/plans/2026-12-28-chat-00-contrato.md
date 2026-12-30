# Chat entre clientas y la tienda · Contrato del plan (Parte 0)

> Contrato que comparten los siete planes del chat. Cada plan de parte se escribe aparte y en paralelo, y las partes se coordinan **solo** con este archivo. Lo que aquí se fija (nombres, firmas, llaves, textos, archivos y anclas) es obligatorio: ninguna parte lo cambia. Si a una parte le falta algo que este contrato no decide, lo decide ella sin contradecirlo y lo anota en sus «Notas para quien ejecuta».

**Diseño:** `/Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/docs/superpowers/specs/2026-12-24-chat-tienda-design.md` (enmendado el 2026-12-28 y el 2026-12-29, con las precisiones de este contrato). «Diseño 7.1» quiere decir su sección 7.1.

**Rutas:** el código es relativo a `saskesita/`; `docs/`, `scripts/` y `.github/` están en la raíz del worktree; `.superpowers/` está fuera de git, en `/Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/`.

**Punto de partida** (comprobado el 2026-12-28, solo lectura; la rama se rebasó el 2026-12-29):
- Worktree `/Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a`, rama `feat/chat`, sobre `main` 693728a (trae #127 y #128). Su cabeza al empezar la construcción es `e3e6852` («docs(chat): planes de las siete partes, escritos y revisados») o un commit de `docs(chat)` encima. El árbol está limpio. Los números de línea del código citados no cambiaron con el rebase: los dos archivos que tocan #127 y #128 no los cita nadie.
- La base local (`postgresql://postgres:postgres@127.0.0.1:54332/postgres`) está en la 0052:
  - `version_esquema()` = 36 y la tienda está apagada;
  - no existen `public.conversaciones` ni el depósito `mensajes`;
  - sí existen `extensions.unaccent(regdictionary,text)` y su diccionario.
- Las marcas que piden las guardas de la 0053 y de la 0054 están en las funciones de hoy. Los md5 están en 5.4 y 5.6.

**Lo que el usuario confirmó el 2026-12-28 («sí a todo»; sección 9):**
1. **Las excepciones de la decisión 15 se aceptan.** Son el aviso de contra entrega (T&C 5.3, `LoQueSigue.tsx:330-331`), el pie (`Footer.tsx`), el ticket (`TicketCompra.tsx:164`) y el error de Mercado Pago (`boton-pagar-mp.tsx:29`). **No** se hace lo de «Si no se aceptan las excepciones» (diseño 13).
2. **Cuando la tienda escribe primero, se usa la opción 1:** asunto «Saskesita te escribió», botón «Leer el mensaje» y aviso «Saskesita te escribió · Leer». Por eso `_render_aviso` suma `tienda_primero` y `mensajes_clienta` suma `clienta_escribio`.
3. **La CLABE nunca se registra por mensaje.** `registrar_eleccion_compensacion` no cambia.
4. **El hueco de la cuota de MB de los comprobantes** (riesgo 16 del diseño) queda fuera de este PR.
5. **No hay botón para borrar la cuenta.** La conversación se va con su fila de `clientes`, en cascada.

## 0. Cómo se escribe cada plan de parte

Cada parte escribe **un** archivo, `docs/superpowers/plans/2026-12-28-chat-parteN-<slug>.md`, con el N y el slug de la sección 1. Lleva, en este orden:

1. **Encabezado:** «# Parte N · <nombre> Implementation Plan».
2. **La nota, literal:** «> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.»
3. **Datos del plan:** **Goal**, **Architecture**, **Tech Stack**, **Spec** (la ruta absoluta del diseño y las secciones que cubre) y **Contrato** (la ruta absoluta de este archivo).
4. **«## Global Constraints»:** las G1–G30 de la sección 4, copiadas literal, más las de la parte.
5. **«## Mapa de archivos»:** una tabla `Archivo | Tarea | Qué` con todo lo que la parte crea o cambia, también lo de fuera de git.
6. **«## Interfaces que comparte todo el plan»:** copia exacta, sin resumir, de lo de la sección 5 que la parte usa o produce.
7. **Las tareas**, «### Task N: …», en el orden de la sección 2. Cada una lleva:
   - **Files:** Create, Modify y Test. En Modify va el ancla de texto comprobada en esta rama: la línea exacta que se busca. Los números de línea son solo una ayuda.
   - **Interfaces:** Consumes y Produces, con los nombres de la sección 5.
   - **Pasos** «- [ ] **Step k: …**» (nunca «Paso k»), en ciclo TDD:
     1. la prueba que falla, con el código completo;
     2. correrla y verla fallar, con el comando exacto y el fallo que se espera;
     3. el código mínimo, completo;
     4. correrla y verla pasar;
     5. el commit, con `git add` de rutas explícitas. El mensaje termina con una línea en blanco y `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
   - Una tarea que solo toca archivos fuera de git termina con un paso «sin commit», como las Tareas 10, 11 y 12 de `docs/superpowers/plans/2026-12-23-parte2-corregir-envio.md`.
8. **Sin marcadores.** Ni en el código ni en los pasos van «TBD», «TODO», «similar a la tarea N» o «etc.».
   - El SQL va completo y cumple G14.
   - Para redefinir una función se parte de su cuerpo **de hoy** (`pg_get_functiondef` en la base local) y se muestra entera.
9. **Al final**, en este orden: «## Textos nuevos para el abogado», «## Autorrevisión» (tabla «lo que pide el diseño → dónde») y «## Notas para quien ejecuta».

## 1. Partición

| N | Slug | Nombre | Plan | Prefijos de commit |
|---|---|---|---|---|
| 1 | `bd-chat` | La base del chat: tablas, depósito y funciones (0053 §1–§5) | `docs/superpowers/plans/2026-12-28-chat-parte1-bd-chat.md` | `feat(0053):`, `test(0053):` |
| 2 | `bd-avisos-conservacion` | La base: avisos, borrado, «Hoy», reversa, guarda y runbook de la 0053 | `docs/superpowers/plans/2026-12-28-chat-parte2-bd-avisos-conservacion.md` | `feat(0053):`, `test(0053):`, `docs(0053):` |
| 3 | `clienta` | Lo que ve la clienta | `docs/superpowers/plans/2026-12-28-chat-parte3-clienta.md` | `feat(chat):`, `test(chat):` |
| 4 | `panel` | El panel | `docs/superpowers/plans/2026-12-28-chat-parte4-panel.md` | `feat(chat):`, `test(chat):` |
| 5 | `correos-limpieza` | Los correos y el borrado de las fotos | `docs/superpowers/plans/2026-12-28-chat-parte5-correos-limpieza.md` | `feat(chat):`, `test(chat):` |
| 6 | `constancias-0054` | El mensaje como constancia (0054) | `docs/superpowers/plans/2026-12-28-chat-parte6-constancias-0054.md` | `feat(0054):`, `test(0054):`, `docs(0054):` |
| 7 | `respaldo-produccion` | Respaldo, WhatsApp de punta a punta, invariantes y producción | `docs/superpowers/plans/2026-12-28-chat-parte7-respaldo-produccion.md` | `feat(chat):`, `test(chat):`, `docs(chat):` |

**Por qué siete y no ocho.** Una octava parte solo podía salir de partir la clienta (3) o el panel (4). Las dos comparten `Conversacion`, `CajaMensaje`, `canal.ts` y `vista.ts`: partirlas de nuevo sumaría archivos compartidos sin quitar trabajo. Siete partes caben en el orden serial de la sección 3 y cada una cierra con su regresión.

**Ajustes a la propuesta de siete partes**, cada uno con su razón:
1. **La 0053 se parte en dos partes de base, la 1 y la 2.** Son unas 2,000 líneas de SQL y 27 funciones.
   - La 1 deja las tablas y las 22 funciones propias del chat, ya probadas.
   - La 2 escribe las que tocan lo que ya existe (avisos, mantenimiento y «Hoy») y, al final, la reversa, la guarda y el runbook, cuando el SQL ya no cambia.
2. **`CancelarCompra` (diseño 17.7) va a la parte 3, no a la 6.** No depende de la 0054, porque su prop `chat` sale de `ctx.chat`. Además comparte `lo-que-sigue-acciones.test.ts` y `whatsapp-mi-pedido.test.ts` con los otros cambios de «Mi pedido».
3. **`permisos.ts` (la sección `mensajes`) va a la parte 2, no a la 4.** La `tareas_hoy` de la parte 2 ya devuelve la cola nueva, y `tareas-hoy-colas.test.ts` la compara con `colasVisibles()`, que necesita el permiso.
4. **El caso `con_cuenta` del render va a `chat-avisos.test.ts` de la parte 2.** El diseño lo pone en `chat.test.ts` (15.1), pero `_render_aviso` es de la parte 2.
5. **Los textos de 13.3 se reparten según su gemelo.**
   - Las filas 1, 4, 6 y 8 tienen gemelo en «Mi pedido» y van a la parte 3, junto con él: `lo-que-sigue-pago.test.ts` compara el correo con «Mi pedido», así que cambiar uno sin el otro la rompe.
   - Las filas 2, 3, 5, 7 y 9 y `botonChat` van a la parte 5.
6. **La E2E de WhatsApp de punta a punta (15.2-5), las invariantes del día (15.3) y la matriz R15 van a la parte 7.** Necesitan todo lo demás. La simulación de 10,000 operaciones va después de este PR (D38).
7. **El texto de la tarjeta «Correos de la tienda» (diseño 9) va a la parte 4.** Es una pantalla del panel.

### 1.1 Sección del diseño → Parte → Tarea
- Cada fila es de **una sola** parte. «P3·T8» quiere decir Parte 3, Tarea 8.
- «Sin cambio» quiere decir que la parte comprueba, con la prueba que nombra la fila, que eso se queda como está.
- Una sección que se construye en varias partes va partida en filas, cada una con su parte.

**Secciones 1 a 12**

| Sección | Qué | Parte·Tarea |
|---|---|---|
| 1 | Contexto y objetivo | P7·T9 (autorrevisión final) |
| 2 y 2b | Decisiones 1 a 19 y lo aceptado el 2026-12-28 | P7·T9 (autorrevisión final contra cada decisión); cada decisión se construye donde dicen las filas siguientes |
| 3 | Enfoque y alternativas descartadas | P7·T9 |
| 4.1 | «Mi cuenta → Mensajes», `NavLateral` con `conMensajes`, «Escríbenos sobre este pedido» y el chip | P3·T7 (el botón dentro de `VistaMiPedido` con `contexto="cuenta"` va en P3·T6) |
| 4.2 | Sección `#mensajes` de «Mi pedido», aviso «… · Leer», pedido de cuenta abierto con su enlace, enlace vencido | P3·T6 |
| 4.3 | Burbujas, fotos, caja, líneas del comprobante y de la CLABE, aviso simplificado, borradores, actualización, leído, historial y errores | P3·T5 |
| 4.4 | Con la tienda apagada | P3·T7 |
| 5.1 | Roles y la sección `"mensajes"` en `permisos.ts` | P2·T4 (los `requiereRol` de las páginas van en P4·T5 y P4·T6) |
| 5.2 | Menú, contador y «Más» | P4·T1 |
| 5.3 | Bandeja (la página) | P4·T5 (la función `bandeja_mensajes_panel` va en P1·T4) |
| 5.4 | Conversación del panel | P4·T6 (la función, P1·T4; `canalPanel` y `vistaDePanel`, P4·T4) |
| 5.5 | «Mensajes de este pedido», «Escribirle a la clienta» y la ficha | P4·T7 |
| 6.1 | Tablas, índices, CHECK y disparador | P1·T1 |
| 6.2 | Rondas | P1·T2 |
| 6.3 | RLS, permisos de las tablas, depósito y su política | P1·T1 |
| 7.1 | `_mensajes_inmutables` | P1·T1 |
| 7.1 | Las seis internas `_chat_*` | P1·T2 |
| 7.1 | Las seis funciones de la clienta | P1·T3 |
| 7.2 | Las nueve funciones del personal | P1·T4 |
| 7.2 | `fotos_mensajes_por_borrar` | P2·T1 |
| 7.3 | `_premisa_aviso` y `_render_aviso` | P2·T2 |
| 7.3 | `mantenimiento_diario` | P2·T3 |
| 7.3 | `tareas_hoy` | P2·T4 |
| 7.4 | `reglas.ts`: constantes, `normalizarTextoChat`, `largoChat` y `revisarMensaje` | P1·T2 |
| 7.4 | `reglas.ts`: `puedeEnviar`, `BORRADORES` y `hrefConBorrador` | P3·T1 |
| 7.4 | `reglas.ts`: `notaDeMensaje` | P6·T6 |
| 7.4 | `acciones-chat.ts` y `leerChatClienta` | P3·T3 |
| 7.4 | `acciones-chat-panel.ts` (menos `mensajesParaConstanciaAction`), `leerBandeja`, `leerConversacionPanel` y `mensajesDePedidoPanel` | P4·T2 |
| 7.4 | `mensajesParaConstanciaAction` y `mensajesParaConstancia` | P6·T6 |
| 7.4 | La prueba nueva de `rpc-revocadas.test.ts` | P3·T4 |
| 7.5 | `src/app/(tienda)/cuenta/mensajes/page.tsx` | P3·T7 |
| 7.5 | Las dos rutas de foto de la clienta | P3·T4 |
| 7.5 | `src/app/panel/mensajes/page.tsx` | P4·T5 |
| 7.5 | `src/app/panel/mensajes/[id]/page.tsx` | P4·T6 |
| 7.5 | La ruta de foto del panel | P4·T3 |
| 7.5 | `elegir-mensaje.tsx` | P6·T6 |
| 7.5 | `Conversacion`, `Burbuja`, `CajaMensaje` y `VisorFoto`, completos | P3·T5 (`canalPanel` y `vistaDePanel`, P4·T4) |
| 7.5 | `SeccionMensajesPedido`, `ContextoMiPedido.chat` y `VistaMiPedido` | P3·T6 |
| 7.5 | `reducir-foto.ts` | P3·T2 |
| 7.5 | `src/lib/avisos/plantillas/mensajes.ts` | P5·T2 |
| 7.6 | `MENSAJE_INMUTABLE` | P1·T1 |
| 7.6 | `CHAT_ESPERA`, `CHAT_MENSAJE_VACIO`, `CHAT_TEXTO_LARGO`, `CHAT_FOTOS_MAXIMO`, `CHAT_FOTO_VENCIDA`, `CHAT_NO_EXISTE` y `CHAT_EN_TU_CUENTA` | P1·T2 |
| 7.6 | `CHAT_FOTOS_TOPE`, `CHAT_FOTO_INVALIDA`, `CHAT_CUOTA_DIARIA`, `CHAT_PEDIDO_AJENO` y `CHAT_NO_DISPONIBLE` | P1·T3 |
| 7.6 | `CONSTANCIA_CHAT_INVALIDA` y `REEMBOLSO_POR_MENSAJE` | P6·T2 |
| 8 | Elegir la foto (`accept`), reducirla (`siempre`), `esMimeFotoChat` y revisar los bytes (`revisarFotoSubida`) | P3·T2 |
| 8 | Subirla la clienta (`prepararFotoAction` y `confirmarFotoAction`) | P3·T3 |
| 8 | Subirla el personal (`prepararFotoPanelAction` y `confirmarFotoPanelAction`) | P4·T2 |
| 8 | Verla: rutas de la clienta | P3·T4 |
| 8 | Verla: ruta del panel | P4·T3 |
| 8 | Topes: 3 por mensaje, 50 vivas y la cuota diaria | P1·T3 |
| 9 | Encolar: `_encolar_aviso`, la clave, 15 minutos, 7 días y un correo por ronda | P1·T2 |
| 9 | Premisa, render, destinatarios (decisión 19), `con_cuenta` y `tienda_primero` | P2·T2 |
| 9 | `componer`: `botonChat` y `con_cuenta` | P5·T1 |
| 9 | Plantillas de `tienda_mensaje_nuevo` y `te_contestamos` (con la opción 1) y `TIPOS_AVISO` con 57 tipos | P5·T2 |
| 9 | Texto de la tarjeta «Correos de la tienda» | P4·T9 |
| 10 | `chat:` 20/600 en la base | P1·T2 |
| 10 | 50 fotos vivas y la cuota diaria (200 fotos y 150 MB) | P1·T3 |
| 10 | `limitePorIp("chat", 40, 600)`, `limitePorIp("chat_foto", 30, 600)` y `limitePorIp("chat_confirmar", 30, 600)` | P3·T3 (`chat_confirmar`: arreglos de la revisión final de P3) |
| 11 | `tareas_hoy` (la fila de `permisos`, en el orden 2 de D8, y la rama `mensajes_sin_contestar`), `ClaveCola`, `DefCola.caso`, `COLAS` y `TARJETAS` | P2·T4 |
| 11 | `textoCaso` con `switch`, `cuantoLleva` y la E2E de «Hoy» | P4·T8 |
| 12 | Paso 1: el bloque del chat en `mantenimiento_diario`, con sus candados | P2·T3 |
| 12 | `fotos_mensajes_por_borrar` | P2·T1 |
| 12 | Paso 2: `borrarFotosMensajes()` en el cron de Vercel | P5·T6 |

**13.1 · Lo que encuentra `git grep -nE "whatsapp|wa\.me"`** (las 27 filas del diseño, en su orden)

| # | Archivo | Con el chat | Parte·Tarea |
|---|---|---|---|
| 1 | `contacto/page.tsx` | Se queda | P7·T3 (la E2E lo comprueba) |
| 2 | `legal/devoluciones/page.tsx` | Se queda (lo revisa el abogado) | P7·T9 (sin cambio) |
| 3 | `pedido/[numero]/page.tsx:20` (`SinAcceso`) | Se queda | P3·T6 (sin cambio) |
| 4 | `pedido/recuperar/page.tsx:57` | Se queda | P7·T3 |
| 5 | `producto/[slug]/page.tsx:118` | Se queda | P7·T3 |
| 6 | `formulario-checkout.tsx:238` | Se queda | P7·T9 (sin cambio) |
| 7 | `tarjeta-hoy.tsx:47, 49` | Se queda | P4·T8 (sin cambio) |
| 8 | `formularios-config.tsx:320, 321` y `lectura-config.ts:24, 69` | Se queda | P7·T9 (sin cambio) |
| 9 | `cancelar-pedido.tsx:141, 380` y `preventa-pedido.tsx:83, 343` | Se queda y suma «Por mensaje en la tienda web» | P6·T7 |
| 10 | `registrar-devolucion.tsx`, `tarjeta-compensacion.tsx` y `tarjeta-devolucion.tsx` | Se quedan y suman el mensaje | P6 (`registrar-devolucion.tsx` en T7; las tarjetas en T8) |
| 11 | `datos-clienta.tsx:2, 8` | Se queda | P7·T9 (sin cambio) |
| 12 | `CancelarCompra.tsx:77, 174, 183` | Cambia (17.7) | P3·T8 |
| 13 | `FormularioRecuperar.tsx` | Se queda | P7·T3 |
| 14 | `LoQueSigue.tsx:38` (`ContextoMiPedido.whatsapp`) | Se queda y suma `chat` | P3·T6 |
| 15 | `LoQueSigue.tsx:191` | Cambia | P3·T8 |
| 16 | `LoQueSigue.tsx:246` | Cambia | P3·T8 |
| 17 | `LoQueSigue.tsx:304` | Cambia | P3·T8 |
| 18 | `LoQueSigue.tsx:416` | Cambia (borrador `comprobante`) | P3·T8 |
| 19 | `LoQueSigue.tsx:604` | Se queda y suma `chat={ctx.chat}` | P3·T8 |
| 20 | `SinAcceso.tsx:5, 6` | Se queda | P3·T6 (sin cambio) |
| 21 | `VistaMiPedido.tsx:127` | Se queda y suma `ctx.chat` | P3·T6 |
| 22 | `CompartirProducto.tsx:77` | Se queda | P7·T9 (sin cambio) |
| 23 | `Footer.tsx` | Se queda (excepción de la decisión 15) | P7·T3 (fuera de `main#contenido`) |
| 24 | `TicketCompra.tsx:164` | Se queda (excepción de la decisión 15) | P7·T3 (en `<body>`) |
| 25 | `componer.ts:100, 386` | Se queda; los dos correos nuevos lo llevan nulo | P5·T1 |
| 26 | `acciones-cancelacion.ts:42`, `acciones-devoluciones.ts:101`, `pedido-detalle-admin.ts:250` y `reembolsos-admin.ts:394` | Se quedan y suman el mensaje | P6 (las acciones en T7; `pedido-detalle-admin.ts` y `reembolsos-admin.ts` en T8) |
| 27 | `revision.ts`, `contacto.ts`, `acciones-config.ts`, `config-publica.ts` y `tareas.ts` (sus líneas de WhatsApp) | Se quedan | P7·T9 (sin cambio) |

**13.2 · Textos con «WhatsApp» que el `grep` no encuentra** (las 14 filas)

| # | Archivo:línea | Parte·Tarea |
|---|---|---|
| 1 | `LoQueSigue.tsx:47` | P3·T8 |
| 2 | `LoQueSigue.tsx:201` | P3·T8 |
| 3 | `LoQueSigue.tsx:330-331` (contra entrega; se queda) | P3·T8 (lo fija `whatsapp-mi-pedido.test.ts`) |
| 4 | `LoQueSigue.tsx:406`, `:413` y `:415` | P3·T8 |
| 5 | `LoQueSigue.tsx:474` | P3·T8 |
| 6 | `CancelarCompra.tsx:186`, `:204` y `:207` | P3·T8 |
| 7 | `textos-checkout.ts:58` (`REGRESO_SIN_COSTO`) | P3·T8 |
| 8 | `codigos.ts:15-16` (`LIMITE_COMPROBANTES`) | P3·T8 |
| 9 | `codigos.ts:96-97` (`CUOTA_DIARIA`) | P3·T8 |
| 10 | `codigos.ts:117-118` (`SOLO_PREVENTA_CANCELABLE`) | P3·T8 |
| 11 | `codigos.ts:119` (`FUERA_DE_PLAZO`) | P3·T8 |
| 12 | `INVENTARIO_INEXISTENTE`, `TELEFONO_REQUERIDO` y `CAMBIO_A_SALDO` (se quedan) | P3·T8 (sin cambio) |
| 13 | `boton-pagar-mp.tsx:29` (se queda) | P3·T8 (sin cambio) |
| 14 | `form-datos.tsx:91` (se queda) | P7·T9 (sin cambio) |

**13.3 · Correos de después de la compra** (las 19 filas, más lo que va fuera de la tabla)

| # | Archivo:línea | Parte·Tarea |
|---|---|---|
| 1 | `pago.ts:103-104` (`tercerRechazo`; gemelo `LoQueSigue.tsx:415`) | P3·T8 |
| 2 | `pago.ts:218` | P5·T3 |
| 3 | `pago.ts:227` | P5·T3 |
| 4 | `pago.ts:233` (gemelo `LoQueSigue.tsx:406`) | P3·T8 |
| 5 | `pago.ts:292` | P5·T3 |
| 6 | `pago.ts:330` (gemelo `LoQueSigue.tsx:201`) | P3·T8 |
| 7 | `pago.ts:360` | P5·T3 |
| 8 | `REGRESO_SIN_COSTO` | P3·T8 |
| 9 | `dinero.ts:273` | P5·T3 |
| 10 | `componer.ts:327-330` (`BONIFICACION_33`): no cambia en este PR | P7·T2 (queda en la Etapa B) |
| 11 | `dinero.ts:99-102` (`BONIFICACION_94`): no cambia en este PR | P7·T2 (queda en la Etapa B) |
| 12 | `pago.ts:56` (se queda) | P5·T5 (lista blanca de `whatsapp-correos.test.ts`) |
| 13 | `pago.ts:301` (se queda) | P5·T5 |
| 14 | `dinero.ts:360` (se queda) | P5·T5 |
| 15 | `dinero.ts:216` (se queda) | P5·T5 |
| 16 | `seguridad.ts:33` (se queda) | P5·T5 |
| 17 | `seguridad.ts:57` (se queda) | P5·T5 |
| 18 | `componer.ts:386-395`, el pie (se queda) | P5·T5 |
| 19 | `src/lib/correo/plantillas.ts:105` (`correoConfirmacionPedido`): se borra | P5·T4 |
| — | `botonChat` «Escribir un mensaje» en las cinco ramas y el comentario de `pago.ts:289` | P5·T3 |

**Secciones 14 a 20**

| Sección | Qué | Parte·Tarea |
|---|---|---|
| 14 | Respaldo diario con 5 depósitos: script, workflow, runbook de respaldo, pruebas y arnés | P7·T1 |
| 14 | Respaldo de la cadena: `chat.sh` con 5 depósitos y su copia fijada en `prod/chat/` | P7·T7 |
| 14 | Volver a fijar `prod/respaldo/` después del merge | P7·T9 (lo deja escrito en el cuerpo del PR: se hace después del merge, fuera de este plan) |
| 16.1 | Punto de partida | P7·T9 (cuerpo del PR) |
| 16.2 | Orden: los ensayos y `chat.sh`. «Revisar la cabeza» se hace al correr la cadena, fuera de este plan (5.14) | P7·T7 (P7·T9 lo deja escrito en el cuerpo del PR) |
| 16.3 | Los dos órdenes: primero el SQL | P2·T7 («Qué hace» de §0053) |
| 16.4 | Si la cadena se corre en dos días | P7·T7 (ensayo 5 de `probar-chat.sh`) |
| 16.5 | Cabecera, `begin` y guarda de la 0053 | P1·T1 (las secciones, en sus filas) |
| 16.6 | Runbook §0053 y la frase de §0051 | P2·T7 |
| 16.7 | Migración 0054: cabecera y guarda | P6·T1 |
| 16.7 | Runbook §0054 | P6·T5 |
| 16.8 | `aplicar-0053.sh`, `SIGUIENTE="0053"` en `aplicar-0052.sh`, y la 0053 en `lecturas.mjs` y `fijar.mjs` | P7·T5 |
| 16.8 | El freno de `mejoras-panel.sh` (lo necesita el caso 5 de `probar-aplicar-0053.sh`) | P7·T5 |
| 16.8 | `aplicar-0054.sh` y la 0054 en `lecturas.mjs` y `fijar.mjs` | P7·T6 |
| 16.8 | `chat.sh` y el bloque `prod/chat/` de `fijar.mjs` | P7·T7 |
| 16.9 | `probar-aplicar-0053.sh` | P7·T5 |
| 16.9 | `probar-aplicar-0054.sh` | P7·T6 |
| 16.9 | `probar-chat.sh` | P7·T7 |
| 16.10 | `reversa-0053.test.ts`, `sin0053` y las pruebas de la 0051 y la 0052 | P2·T5 |
| 16.10 | `guarda-0053.test.ts` | P2·T6 |
| 16.10 | `runbook-0051.test.ts` (`redefinidasDespues`, D9) | P2·T4 |
| 16.10 | `runbook-0053.test.ts` | P2·T7 |
| 16.10 | `reversa-0054.test.ts` y `sin0054` | P6·T3 |
| 16.10 | `guarda-0054.test.ts` | P6·T4 |
| 16.10 | `runbook-0054.test.ts` | P6·T5 |
| 16.11 | Lo que difiere entre la base local y producción, en las lecturas de §0053 | P2·T7 |
| 16.11 | Lo mismo, en las lecturas de §0054 | P6·T5 |
| 16.12 | Etapa B | P7·T2 |
| 17.1 a 17.4 | Reglas de la constancia por mensaje | P6·T2 |
| 17.5 §1 a §3 | `devoluciones.mensaje_id`, los dos CHECK, `_mensajes_constancia`, `_constancia_chat` y `mensajes_para_constancia_panel` | P6·T1 |
| 17.5 §4 | Las cinco funciones de dinero | P6·T2 |
| 17.6 | Lecturas y `elegir-mensaje.tsx` | P6·T6 |
| 17.6 | Acciones y formularios | P6·T7 |
| 17.6 | Lo que se muestra después | P6·T8 |
| 17.7 | `CancelarCompra` | P3·T8 |
| 17.8 | Pruebas de la 0054 | Por archivo, en la tabla de pruebas de abajo |
| 17.9 | Riesgos de la 0054 | P6·T5 («Qué hace» de §0054) |
| 18 | Aviso de privacidad, T&C, políticas, ficha de preventa, correos y preguntas | P2·T7 (la lista completa en «Textos nuevos para el abogado» de §0053) |
| 18 | `AvisoSimplificado` con `mensajes` | P3·T5 |
| 18 | Los textos de las constancias (`por_validar` de `CancelarCompra` y la T&C 8.2) en §0054 | P6·T5 |
| 19 | Fuera del alcance | P7·T9 (autorrevisión: nada de eso se construye) |
| 20 | Riesgos y preguntas | P7·T9 (el riesgo 11, iPhone real, lo anota la Etapa B en P7·T2; el 16 queda fuera) |

**Sección 15 y 17.8 · Pruebas**

| Prueba | Parte·Tarea |
|---|---|
| `tests/unit/chat-reglas.test.ts`: normalización, `largoChat` y `revisarMensaje` | P1·T2 (la crea) |
| La misma: `puedeEnviar`, `BORRADORES` y `hrefConBorrador` | P3·T1 |
| La misma: `notaDeMensaje` | P6·T6 |
| `tests/unit/chat-burbuja.test.ts` | P3·T5 |
| `tests/unit/chat-vista.test.ts` (nueva, del contrato): `vistaDeClienta` | P3·T5 (la crea) |
| La misma: `vistaDePanel` | P4·T4 |
| `tests/unit/reducir-foto.test.ts` | P3·T2 |
| `tests/unit/menu-panel.test.ts` (`:16` y `:38-42`) | P4·T1 |
| `tests/unit/hoy-tareas.test.ts`: el orden de `COLAS` y `TARJETAS` y `colasVisibles` con la cola nueva | P2·T4 |
| La misma: «el más viejo lleva 5 h» y los enlaces por rol | P4·T8 |
| `tests/unit/plantillas-avisos.test.ts`: `:470` y `:742` | P3·T8 |
| La misma: `componer` con `botonChat`, `con_cuenta`, la tienda y el pie | P5·T1 |
| La misma: los dos tipos nuevos (`MAPA`, sin texto ni fotos, sus asuntos) | P5·T2 |
| La misma: `:773` y `:1284-1294` | P5·T3 |
| `tests/unit/plantillas-pago.test.ts`: las frases de las filas 1, 4 y 6 | P3·T8 |
| La misma: filas 2, 3, 5 y 7, los títulos de `:399` y `:460`, y `botonChat` en las cinco ramas y en ninguna otra | P5·T3 |
| `tests/unit/lo-que-sigue-pago.test.ts` y `tests/unit/lo-que-sigue-acciones.test.ts` | P3·T8 |
| `tests/unit/correo-plantillas-enlace.test.ts` | P5·T4 |
| `tests/unit/whatsapp-mi-pedido.test.ts` (nueva) | P3·T8 |
| `tests/unit/whatsapp-correos.test.ts` (nueva) | P5·T5 |
| `tests/unit/elegir-mensaje.test.ts` (nueva) | P6·T6 |
| `tests/unit/pedido-detalle.test.ts` | P6·T8 |
| `tests/unit/panel-vistas.test.ts`: «Mensajes de este pedido» | P4·T7 |
| La misma: tarjetas de devolución y de compensación | P6·T8 |
| `tests/unit/respaldo-workflow.test.ts` | P7·T1 |
| `tests/unit/errores-codigos.test.ts` (`DEL_CONTRATO`) | P1·T1 (la extienden P1·T2, P1·T3 y P6·T2) |
| `tests/unit/errores-codigos-sql.test.ts` (no cambia; la corren P1·T1 a T3 y P6·T2) | P1·T1 |
| `tests/unit/rpc-revocadas.test.ts` | P3·T4 |
| `tests/unit/componentes-legales.test.ts` (el contexto `mensajes`) | P3·T5 |
| `tests/unit/chat-bandeja.test.ts` (nueva, del contrato) | P4·T5 (P4·T6 suma `textoResuelta`) |
| `tests/unit/correos-tienda.test.ts` (nueva, del contrato) | P4·T9 |
| `tests/contract/acciones-chat.test.ts` | P3·T3 |
| `tests/contract/acciones-chat-panel.test.ts` | P4·T2 (P6·T6 suma `mensajesParaConstanciaAction`) |
| `tests/contract/chat-foto-ruta.test.ts`: las dos rutas de la clienta | P3·T4 (la crea) |
| La misma: la ruta del panel | P4·T3 |
| `tests/contract/cron-jobs.test.ts` | P5·T6 |
| `tests/contract/avisos-procesar.test.ts`: `te_contestamos` | P5·T2 |
| La misma: `recordatorio_pago` con `sin_subida`, con y sin `con_cuenta` | P5·T3 |
| `tests/contract/acciones-detalle.test.ts` y `tests/contract/acciones-devoluciones.test.ts` | P6·T7 |
| `tests/rls/chat.test.ts`: tablas y depósito | P1·T1 (la crea) |
| La misma: las funciones de la clienta, solo service role | P1·T3 |
| La misma: las funciones del personal (almacén, anon, clienta y service role) | P1·T4 |
| La misma: `fotos_mensajes_por_borrar` | P2·T1 |
| `tests/rls/constancia-chat.test.ts` | P6·T1 |
| `tests/rls/funciones-servidor.test.ts` (no cambia; cubre las internas) | P1·T4 (la corre) |
| `tests/integracion/chat.test.ts`: el CHECK de `texto` insertado directo y el disparador | P1·T1 (la crea) |
| La misma: rondas, leído, `p_visto_hasta`, solo fotos con `texto = ''`, vacío, 2,001 caracteres y 2,000 emojis, fotos que no sirven y los avisos encolados (con las internas) | P1·T2 |
| La misma: acceso por token y por sesión, `CHAT_EN_TU_CUENTA`, pedido ajeno, tienda apagada (las seis), dos creaciones a la vez (con la cuenta y con la invitada, con la interna `_chat_conversacion_clienta`, que crea con `_chat_crear_conversacion`, desde dos conexiones con `crearALaVez`; la tienda local sigue apagada, G6) y pedido cancelado | P1·T3 |
| La misma: tienda apagada (las cuatro del personal que escriben; las demás funcionan), `ultimo_mensaje_en`, orden y búsqueda de la bandeja, resuelta y reabierta | P1·T4 |
| `tests/integracion/chat-texto-gemela.test.ts` | P1·T2 |
| `tests/integracion/chat-limites.test.ts` | P1·T3 |
| `tests/integracion/chat-avisos.test.ts`: premisa, render, `con_cuenta`, `tienda_primero` y destinatarios | P2·T2 (la crea) |
| La misma: el envío con el trabajador real, sin el texto | P5·T7 |
| `tests/integracion/chat-conservacion.test.ts`: `fotos_mensajes_por_borrar` (24 h y tope) | P2·T1 (la crea) |
| La misma: casos 1 a 11 | P2·T3 |
| `tests/integracion/mantenimiento-purgas.test.ts` (`:141` y `:191`) | P2·T3 |
| `tests/integracion/chat-fotos.test.ts` | P3·T2 |
| `tests/integracion/tareas-hoy.test.ts`, `tareas-hoy-colas.test.ts` y `tareas-hoy-rendimiento.test.ts` | P2·T4 |
| `tests/integracion/reversa-0053.test.ts` | P2·T5 |
| `tests/integracion/guarda-0053.test.ts` | P2·T6 |
| `tests/integracion/runbook-0051.test.ts` | P2·T4 (D9) |
| `tests/integracion/runbook-0053.test.ts` | P2·T7 (P7·T2 le suma un caso de la Etapa B) |
| `tests/integracion/constancia-chat.test.ts`: `_mensajes_constancia` y `mensajes_para_constancia_panel` | P6·T1 (la crea) |
| La misma: las cinco funciones | P6·T2 |
| `tests/integracion/reversa-0054.test.ts` | P6·T3 |
| `tests/integracion/guarda-0054.test.ts` | P6·T4 |
| `tests/integracion/runbook-0054.test.ts` | P6·T5 |
| `tests/integracion/respaldar-archivos.test.ts` (el arnés) | P7·T1 |
| 15.3, la simulación de 10,000 operaciones con el chat | Fuera de este PR (D38): va en la simulación general de la tienda web, que viene después; hereda C1 a C6 de `invariantesDelDia` (P7·T4) |
| 15.2-1 `tests/chat-clienta.encendido.spec.ts`: Ana escribe, adjunta, manda solo una foto y ve la respuesta firmada «Saskesita» sin recargar | P3·T7 (la crea) |
| La misma: la dueña ve «Mensajes (1)» y «Sobre el pedido», y contesta desde el panel | P4·T10 |
| La misma: el correo en Mailpit, uno solo aunque la tienda mande tres | P5·T7 |
| 15.2-2 `tests/chat-invitada.encendido.spec.ts`: enlace, respuesta y enlace vencido | P3·T6 (la crea) |
| La misma: el botón del correo abre `#mensajes` | P5·T7 |
| 15.2-3 `tests/chat-panel.encendido.spec.ts` | P4·T10 (la crea) |
| La misma: abrir antes de 15 minutos evita el correo a la tienda | P5·T7 |
| 15.2-4 `tests/chat-movil.encendido-movil.spec.ts` | P3·T9 |
| 15.2-5 `tests/chat-whatsapp.encendido.spec.ts` | P7·T3 |
| 15.2-6 y 17.8 `tests/constancia-chat.encendido.spec.ts` | P6·T9 |
| E2E que cambian por los textos: `postventa-correos.encendido.spec.ts:525` y `:535`, `procesos-automaticos.encendido.spec.ts:226`, y `compra-topes.dinero.spec.ts:94`, `:117`, `:124-129`, `:144` y `:197` | P3·T8 |
| `tests/hoy-colas.admin.spec.ts` | P4·T8 |
| Axe en cada pantalla nueva | En su spec: P3·T6, P3·T7, P4·T10 y P6·T9 |
| 15.3 Matriz R15 (`cierre-chat.py`, FX-17) | P7·T8 |
| 15.3 Invariantes C1 a C6 (`invariantes_chat.sql` y `violacionesChat`) | P2·T3 |
| 15.3 Invariantes en `invariantesDelDia` | P7·T4 |

## 2. Las partes

Cada tarea dice su título, los archivos que crea (C) y los que modifica (M), y de qué depende. Todas las partes terminan con una tarea de cierre (pila desde cero y regresión, G15), que solo hace commit si algo cambió.

### Parte 1 · `bd-chat` · La base del chat (0053 §1–§5)
- **Plan:** `docs/superpowers/plans/2026-12-28-chat-parte1-bd-chat.md`.
- **Objetivo:** crear `supabase/migrations/0053_chat.sql` con todo lo que sigue, más los tipos, los códigos, las reglas puras y los ayudantes de prueba que consumen las demás partes:
  - la cabecera, el `begin`, la guarda **completa** de 5.1 y el cierre (`notify` y `commit`);
  - §1 (tablas, índices, disparador y RLS);
  - §2 (el depósito y su política);
  - §3 (las seis internas `_chat_*`);
  - §4 (las seis de la clienta);
  - §5 (las nueve del personal).
- **Diseño:** 6.1, 6.2, 6.3, 7.1, 7.2 (menos `fotos_mensajes_por_borrar`), 7.4 (la parte pura de `reglas.ts`), 7.6 (los 13 códigos de la 0053), 8 (topes) y 10 (lo de la base), y la cabecera y la guarda de 16.5.
- **Prefijos:** `feat(0053):` y `test(0053):`.
- **Tareas:**
  1. **Tablas, índices, disparador, RLS y depósito (§1 y §2), con la cabecera, la guarda y el cierre.**
     - C: `supabase/migrations/0053_chat.sql`, `tests/helpers/chat.ts` (las funciones de 5.12 marcadas P1·T1), `tests/integracion/chat.test.ts` y `tests/rls/chat.test.ts`.
     - M: `src/types/supabase.ts` (las tres tablas), `src/lib/errores/codigos.ts` (`MENSAJE_INMUTABLE`), `tests/unit/errores-codigos.test.ts` y `tests/helpers/limpieza.ts` (las sentencias de 5.12).
     - Depende de: nada.
  2. **Internas y rondas (§3)**, con `reglas.ts` (lo puro) y `tipos.ts`.
     - C: `src/lib/chat/reglas.ts`, `src/lib/chat/tipos.ts`, `tests/unit/chat-reglas.test.ts` y `tests/integracion/chat-texto-gemela.test.ts`.
     - M: `0053_chat.sql` (§3), `src/types/supabase.ts` (las seis internas), `codigos.ts` (7 códigos), `errores-codigos.test.ts`, `chat.test.ts` y `tests/helpers/chat.ts` (`avisosChat`).
     - Depende de: T1.
  3. **Las seis de la clienta (§4)**, con los límites, el tope de 50 y la cuota diaria.
     - C: `tests/integracion/chat-limites.test.ts`.
     - M: `0053_chat.sql` (§4), `src/types/supabase.ts`, `codigos.ts` (5 códigos), `errores-codigos.test.ts`, `chat.test.ts`, `tests/rls/chat.test.ts` y `tests/helpers/chat.ts` (`accesoChat` y `subirFotoClienta`).
     - Depende de: T2.
  4. **Las nueve del personal (§5).**
     - M: `0053_chat.sql` (§5), `src/types/supabase.ts`, `chat.test.ts`, `tests/rls/chat.test.ts` y `tests/helpers/chat.ts` (`subirFotoPanel`).
     - Depende de: T3.
  5. **Cierre de la parte:** la 0053 dos veces con psql, la pila desde cero y la regresión (G15).
     - Depende de: T4.
- **Deja listo:**
  - las tres tablas, el depósito y 22 funciones nuevas (7 internas, 6 de la clienta y 9 del personal), con sus tipos;
  - 13 códigos con su texto;
  - `reglas.ts` y `tipos.ts`;
  - los ayudantes `tests/helpers/chat.ts` y la limpieza del chat en `limpiarPorMarca`.

### Parte 2 · `bd-avisos-conservacion` · Avisos, borrado, «Hoy», reversa, guarda y runbook (0053 §6–§9)
- **Plan:** `docs/superpowers/plans/2026-12-28-chat-parte2-bd-avisos-conservacion.md`.
- **Objetivo:** completar la 0053 con:
  - §6 `fotos_mensajes_por_borrar`;
  - §7 `_premisa_aviso` y `_render_aviso`;
  - §8 `mantenimiento_diario`;
  - §9 `tareas_hoy`, con la sección `mensajes` en `permisos.ts` y la cola en `tareas.ts`.

  Al final escribe la reversa, la prueba de la guarda y el runbook §0053, con la frase nueva de §0051.
- **Diseño:** 5.1 (el permiso), 7.2 (`fotos_mensajes_por_borrar`), 7.3, 9 (premisa, render y destinatarios), 11 (lo de la base, la cola y la tarjeta), 12 (paso 1 y la función), 15.3 (invariantes C1 a C6), 16.3, 16.6, 16.10 (lo de la 0053), 16.11 (§0053) y 18 (la lista del abogado en §0053).
- **Prefijos:** `feat(0053):`, `test(0053):` y `docs(0053):`.
- **Tareas:**
  1. **`fotos_mensajes_por_borrar` (§6).**
     - C: `tests/integracion/chat-conservacion.test.ts`.
     - M: `0053_chat.sql` (§6, antes del ancla de cierre), `src/types/supabase.ts` y `tests/rls/chat.test.ts`.
     - Depende de: P1.
  2. **`_premisa_aviso` y `_render_aviso` (§7).**
     - C: `tests/integracion/chat-avisos.test.ts`.
     - M: `0053_chat.sql` (§7).
     - Depende de: T1.
  3. **`mantenimiento_diario` (§8) y las invariantes del chat.**
     - C: `supabase/snippets/invariantes_chat.sql`.
     - M: `0053_chat.sql` (§8), `chat-conservacion.test.ts` (casos 1 a 11), `tests/integracion/mantenimiento-purgas.test.ts` y `tests/helpers/invariantes.ts` (`SQL_INVARIANTES_CHAT` y `violacionesChat`).
     - Depende de: T2.
  4. **`tareas_hoy` (§9), el permiso, la cola y su tarjeta.**
     - M: `0053_chat.sql` (§9), `src/lib/auth/permisos.ts`, `src/lib/hoy/tareas.ts` (`ClaveCola`, `DefCola.caso`, la entrada de `COLAS` y la de `TARJETAS`, las dos en segundo lugar, D8), `tests/unit/hoy-tareas.test.ts`, `tests/integracion/tareas-hoy.test.ts`, `tareas-hoy-colas.test.ts`, `tareas-hoy-rendimiento.test.ts` y `tests/integracion/runbook-0051.test.ts` (`redefinidasDespues` y el filtro de las dos subpruebas que esperaban una sola fila, D9).
     - Depende de: T3.
  5. **Reversa de la 0053.**
     - C: `supabase/reversa/reversa-0053.sql` y `tests/integracion/reversa-0053.test.ts`.
     - M: `tests/helpers/reversas.ts` (`antesDe0053`, `sin0053`, y que `sin0051` la llame primero).
     - Corre con `PRUEBA_ENCENDIDO=1` las reversas de la 0045 a la 0052 y los bloques «tras la reversa» de `runbook-0051.test.ts` y `runbook-0052.test.ts`, y solo si alguna falla la adapta (D10).
     - Depende de: T4.
  6. **Prueba de la guarda de la 0053.**
     - C: `tests/integracion/guarda-0053.test.ts`.
     - M: `0053_chat.sql`, solo si la guarda necesita arreglo.
     - Depende de: T5.
  7. **Runbook §0053 y la frase de §0051.**
     - C: `tests/integracion/runbook-0053.test.ts` (también comprueba la frase de §0051).
     - M: `docs/runbooks/antes-de-encender.md`.
     - Depende de: T6.
  8. **Cierre de la parte**, con `PRUEBA_ENCENDIDO=1` para los bloques de reversa.
     - Depende de: T7.
- **Deja listo:**
  - la 0053 entera: 23 funciones nuevas y 4 redefinidas;
  - su reversa, la prueba de su guarda y su runbook con la huella de 27 renglones;
  - `sin0053`, la sección `mensajes` en los permisos, la cola en `COLAS` con su tarjeta en `TARJETAS` (el texto y el enlace del caso los arregla P4·T8) y `violacionesChat()`.

### Parte 3 · `clienta` · Lo que ve la clienta
- **Plan:** `docs/superpowers/plans/2026-12-28-chat-parte3-clienta.md`.
- **Objetivo:**
  - las acciones y lecturas de la clienta;
  - las fotos: reducirlas, revisarlas y verlas;
  - los componentes del chat del lado de la clienta;
  - la sección de «Mi pedido» y «Mi cuenta → Mensajes»;
  - el cambio de WhatsApp a mensaje en «Mi pedido» con sus gemelos (13.1, 13.2, las filas 1, 4, 6 y 8 de 13.3, y 17.7);
  - la E2E del celular.
- **Diseño:** 4.1 a 4.4, 7.4 (lo de la clienta), 7.5 (lo de la clienta), 8, 10 (`limitePorIp`), 13.1, 13.2, 13.3 (filas 1, 4, 6 y 8), 15.2-1, 15.2-2, 15.2-4, 17.7 y 18 (aviso simplificado).
- **Prefijos:** `feat(chat):` y `test(chat):`.
- **Tareas:**
  1. **Reglas de la caja:** `puedeEnviar`, `BORRADORES`, `esClaveBorrador`, `textoBorrador` y `hrefConBorrador`.
     - M: `src/lib/chat/reglas.ts` y `tests/unit/chat-reglas.test.ts`.
     - Depende de: P1·T2.
  2. **Fotos:** `reducir-foto.ts`, `SubirComprobante` la usa, `esMimeFotoChat` y `revisarFotoSubida`.
     - C: `src/lib/archivos/reducir-foto.ts`, `src/lib/chat/fotos-servidor.ts`, `tests/unit/reducir-foto.test.ts` y `tests/integracion/chat-fotos.test.ts`.
     - M: `src/components/pedido/SubirComprobante.tsx` y `src/lib/archivos/firma-archivo.ts`.
     - Depende de: T1.
  3. **`acciones-chat.ts` y `leerChatClienta`.**
     - C: `src/lib/datos/acciones-chat.ts`, `src/lib/chat/leer.ts` y `tests/contract/acciones-chat.test.ts`.
     - Depende de: T2.
  4. **Las dos rutas de foto de la clienta, y `rpc-revocadas`.**
     - C: `src/app/(tienda)/cuenta/mensajes/foto/[id]/route.ts`, `src/app/(tienda)/pedido/[numero]/mensajes/foto/[id]/route.ts` y `tests/contract/chat-foto-ruta.test.ts`.
     - M: `tests/unit/rpc-revocadas.test.ts`.
     - Depende de: T3.
  5. **Los componentes del chat, completos, y el aviso simplificado.**
     - C: `src/components/chat/Conversacion.tsx`, `Burbuja.tsx`, `CajaMensaje.tsx` y `VisorFoto.tsx` con sus props finales de 5.9 (también la lista «Sobre el pedido» y `apagada`, que usa el panel), `src/lib/chat/canal.ts` (`canalClienta`), `src/lib/chat/vista.ts` (`vistaDeClienta`), `tests/unit/chat-burbuja.test.ts` y `tests/unit/chat-vista.test.ts` (D18).
     - M: `src/components/legal/AvisoSimplificado.tsx` y `tests/unit/componentes-legales.test.ts`.
     - Depende de: T4.
  6. **«Mi pedido»:** la sección `#mensajes`, el aviso «… · Leer», `ctx.chat` y el botón «Escríbenos sobre este pedido».
     - C: `src/components/chat/SeccionMensajesPedido.tsx`, `tests/helpers/chat-e2e.ts` y `tests/chat-invitada.encendido.spec.ts`.
     - C (pruebas): `tests/unit/mi-pedido-chat.test.ts`.
     - M: `src/components/pedido/LoQueSigue.tsx` (solo `ContextoMiPedido.chat?`), `src/components/pedido/VistaMiPedido.tsx` y `src/app/(tienda)/pedido/[numero]/page.tsx`.
     - M (pruebas): `tests/unit/mi-pedido-vista.test.ts` (el doble de `@/lib/datos/acciones-chat`).
     - Depende de: T5.
  7. **«Mi cuenta → Mensajes».**
     - C: `src/app/(tienda)/cuenta/mensajes/page.tsx`, `tests/chat-clienta.encendido.spec.ts` y `tests/unit/cuenta-mensajes.test.ts`.
     - M: `src/app/(tienda)/cuenta/layout.tsx` y `src/app/(tienda)/cuenta/_componentes/nav-lateral.tsx`.
     - Depende de: T6.
  8. **De WhatsApp a mensaje en «Mi pedido», con sus gemelos.**
     - C: `tests/unit/whatsapp-mi-pedido.test.ts`.
     - M (código): `LoQueSigue.tsx`, `src/components/pedido/CancelarCompra.tsx`, `src/lib/avisos/plantillas/pago.ts` (filas 1, 4 y 6), `src/lib/legales/textos-checkout.ts` (`REGRESO_SIN_COSTO`) y `src/lib/errores/codigos.ts` (cuatro textos).
     - M (pruebas): `tests/unit/lo-que-sigue-pago.test.ts`, `lo-que-sigue-acciones.test.ts`, `plantillas-pago.test.ts` (filas 1, 4 y 6) y `plantillas-avisos.test.ts` (`:470` y `:742`), y las E2E `tests/postventa-correos.encendido.spec.ts`, `tests/procesos-automaticos.encendido.spec.ts` y `tests/compra-topes.dinero.spec.ts` (también su línea `:14`, que importa `TIENDA_ENCENDIDA`).
     - Depende de: T7.
  9. **El celular.**
     - C: `tests/chat-movil.encendido-movil.spec.ts` y `tests/unit/imagenes-exif.test.ts`.
     - M: `tests/helpers/imagenes.ts` (`imagenDeRuido` movida tal cual, `conExifGps`, `tieneExif` y `tieneGps`) y `tests/subida-celular.encendido-movil.spec.ts` (importa `imagenDeRuido`).
     - Depende de: T8.
  10. **Cierre de la parte.**
      - Depende de: T9.
- **Deja listo:**
  - `Conversacion` y su caja, completas del lado de la clienta;
  - `canal.ts` y `vista.ts`, con el lado de la clienta;
  - `leer.ts`, con `leerChatClienta`;
  - `chat-e2e.ts`, y las E2E de la clienta y de la invitada (sin correo);
  - «Mi pedido» sin WhatsApp con el chat.

### Parte 4 · `panel` · El panel
- **Plan:** `docs/superpowers/plans/2026-12-28-chat-parte4-panel.md`.
- **Objetivo:**
  - el menú y su contador;
  - las acciones y lecturas del personal y su ruta de foto;
  - el canal y la vista del panel para `Conversacion`;
  - la bandeja, la conversación y «Marcar como resuelta»;
  - «Mensajes de este pedido» y «Escribirle a la clienta»;
  - el texto y el enlace del caso de la tarjeta de «Hoy»;
  - el texto de «Correos de la tienda»;
  - las E2E del panel.
- **Diseño:** 5.1 a 5.5, 7.4 (lo del panel), 7.5 (lo del panel), 8 (lo del panel), 9 (el texto de la tarjeta «Correos de la tienda»), 11 (`textoCaso` y `cuantoLleva`) y 15.2-3.
- **Prefijos:** `feat(chat):` y `test(chat):`.
- **Tareas:**
  1. **Menú y contador.**
     - M: `src/lib/panel/menu.ts`, `src/app/panel/layout.tsx`, `tests/unit/menu-panel.test.ts`, `tests/unit/panel-layout-alertas.test.ts`, `tests/unit/caja-busqueda-panel.test.ts` y `tests/acceso-personal.dinero.spec.ts`.
     - Depende de: P2·T4 (el permiso).
  2. **Acciones y lecturas del panel.**
     - C: `src/lib/datos/acciones-chat-panel.ts` y `tests/contract/acciones-chat-panel.test.ts`.
     - M: `src/lib/chat/leer.ts`.
     - Depende de: T1 y P3·T3.
  3. **La ruta de foto del panel.**
     - C: `src/app/panel/mensajes/foto/[id]/route.ts`.
     - M: `tests/contract/chat-foto-ruta.test.ts`.
     - Depende de: T2.
  4. **El canal y la vista del panel.**
     - M: `src/lib/chat/canal.ts` (`ClaveCanal` del panel, `canalPanel` y el cuerpo de `canalDe`), `src/lib/chat/vista.ts` (`vistaDePanel`) y `tests/unit/chat-vista.test.ts`. No toca los componentes (D18).
     - M (pruebas de P3): además de `chat-vista.test.ts`, `tests/unit/mi-pedido-vista.test.ts`, `mi-pedido-chat.test.ts`, `cuenta-mensajes.test.ts` y `whatsapp-mi-pedido.test.ts`. En las cinco, un `vi.mock("@/lib/datos/acciones-chat-panel")`, porque `canal.ts` lo importa y trae `server-only`.
     - Depende de: T3.
  5. **La bandeja.**
     - C: `src/app/panel/mensajes/page.tsx`, `src/lib/chat/bandeja.ts` y `tests/unit/chat-bandeja.test.ts`.
     - Depende de: T4.
  6. **La conversación y «Marcar como resuelta».**
     - C: `src/app/panel/mensajes/[id]/page.tsx` y `src/app/panel/mensajes/[id]/_componentes/resolver.tsx`.
     - M: `src/lib/chat/bandeja.ts` (`textoResuelta`) y `tests/unit/chat-bandeja.test.ts`.
     - Depende de: T5.
  7. **«Mensajes de este pedido» y «Escribirle a la clienta».**
     - C: `src/app/panel/_componentes/escribirle-clienta.tsx` y `src/app/panel/pedidos/[id]/_componentes/mensajes-pedido.tsx`.
     - M: `src/app/panel/pedidos/[id]/page.tsx`, `src/app/panel/clientes/[id]/page.tsx`, `tests/unit/panel-vistas.test.ts` y `tests/unit/panel-ficha-clienta.test.ts`.
     - Depende de: T6.
  8. **El caso de la tarjeta de «Hoy».**
     - M: `src/lib/hoy/tareas.ts` (`textoCaso` con `switch` y `cuantoLleva`), `tests/unit/hoy-tareas.test.ts` y `tests/hoy-colas.admin.spec.ts`. La entrada de `TARJETAS` ya la puso P2·T4 (D8).
     - Depende de: T7.
  9. **El texto de «Correos de la tienda».**
     - C: `tests/unit/correos-tienda.test.ts`.
     - M: `src/app/panel/configuracion/_componentes/formularios-fase3.tsx`.
     - Depende de: T8.
  10. **E2E del panel.**
      - C: `tests/chat-panel.encendido.spec.ts`.
      - M: `tests/chat-clienta.encendido.spec.ts` (la parte de la dueña) y `tests/helpers/chat-e2e.ts`.
      - Depende de: T9.
  11. **Cierre de la parte.**
      - Depende de: T10.
- **Deja listo:**
  - todo el panel del chat;
  - `acciones-chat-panel.ts`;
  - `leer.ts`, con las lecturas del panel;
  - en `pedidos/[id]/page.tsx`, la variable `mensajesPedido` en el `Promise.all`.

### Parte 5 · `correos-limpieza` · Los correos y el borrado de las fotos
- **Plan:** `docs/superpowers/plans/2026-12-28-chat-parte5-correos-limpieza.md`.
- **Objetivo:**
  - `botonChat` y `con_cuenta` en `componer`;
  - las plantillas de los dos avisos nuevos;
  - los textos de 13.3 que faltan (filas 2, 3, 5, 7 y 9), `botonChat` en las cinco ramas, y quitar `correoConfirmacionPedido`;
  - la prueba de WhatsApp en los correos;
  - el borrado de las fotos en el cron;
  - el envío de los avisos del chat de punta a punta (trabajador real y Mailpit).
- **Diseño:** 9 (`componer` y plantillas), 12 (paso 2), 13.3 (filas 2, 3, 5, 7, 9, 12 a 19 y `botonChat`) y 15.1 (lo de correos, cron y avisos).
- **Prefijos:** `feat(chat):` y `test(chat):`.
- **Tareas:**
  1. **`componer`: `botonChat` y `con_cuenta`.**
     - M: `src/lib/avisos/plantillas/componer.ts` y `tests/unit/plantillas-avisos.test.ts`.
     - Depende de: P2·T2 y P3.
  2. **Plantillas de `tienda_mensaje_nuevo` y `te_contestamos`.**
     - C: `src/lib/avisos/plantillas/mensajes.ts`.
     - M: `src/lib/avisos/plantillas/index.ts`, `tests/unit/plantillas-avisos.test.ts` y `tests/contract/avisos-procesar.test.ts`.
     - Depende de: T1.
  3. **Textos de las filas 2, 3, 5, 7 y 9, `botonChat` en las cinco ramas y el comentario de `pago.ts:289`.**
     - M: `src/lib/avisos/plantillas/pago.ts`, `src/lib/avisos/plantillas/dinero.ts`, `tests/unit/plantillas-pago.test.ts`, `tests/unit/plantillas-avisos.test.ts`, `tests/contract/avisos-procesar.test.ts`, `tests/integracion/preventa-plazo-nuevo.test.ts` y `tests/integracion/preventa-revertir-pena.test.ts` (las dos fijan el texto viejo de las filas 5 y 2).
     - Depende de: T2.
  4. **Quitar `correoConfirmacionPedido`.**
     - M: `src/lib/correo/plantillas.ts` y `tests/unit/correo-plantillas-enlace.test.ts`.
     - Depende de: T3.
  5. **WhatsApp en los correos.**
     - C: `tests/unit/whatsapp-correos.test.ts`.
     - Depende de: T4.
  6. **El borrado de las fotos en el cron.**
     - M: `src/app/api/cron/liberar-reservas/route.ts` y `tests/contract/cron-jobs.test.ts`.
     - Depende de: T5 y P2·T1.
  7. **Los avisos del chat de punta a punta.**
     - M: `tests/integracion/chat-avisos.test.ts`, `tests/helpers/chat-e2e.ts` (`adelantarAvisosChat`), `tests/chat-clienta.encendido.spec.ts`, `tests/chat-invitada.encendido.spec.ts` y `tests/chat-panel.encendido.spec.ts`.
     - Depende de: T6.
  8. **Cierre de la parte.**
     - Depende de: T7.
- **Deja listo:**
  - los correos del chat;
  - los correos de después de la compra que llevan al chat;
  - el borrado de las fotos.

### Parte 6 · `constancias-0054` · El mensaje como constancia
- **Plan:** `docs/superpowers/plans/2026-12-28-chat-parte6-constancias-0054.md`.
- **Objetivo:**
  - `supabase/migrations/0054_constancia_chat.sql`, con su reversa, la prueba de su guarda y su runbook §0054;
  - en el panel: «Por mensaje en la tienda web», «¿Cuál mensaje?» y «Elegir su mensaje»;
  - lo que se muestra después;
  - la E2E de la constancia.
- **Diseño:** 16.7, 16.10 (lo de la 0054), 16.11 (§0054), 17 (menos 17.7) y 18 (los textos de las constancias en §0054).
- **Prefijos:** `feat(0054):`, `test(0054):` y `docs(0054):`.
- **Tareas:**
  1. **La 0054 §1 a §3**, con la cabecera, la guarda y el cierre.
     - C: `supabase/migrations/0054_constancia_chat.sql`, `tests/integracion/constancia-chat.test.ts` y `tests/rls/constancia-chat.test.ts`.
     - M: `src/types/supabase.ts` (`devoluciones.mensaje_id` y las tres funciones).
     - Depende de: P5.
  2. **Las cinco funciones (§4).**
     - M: `0054_constancia_chat.sql`, `codigos.ts` (2 códigos), `errores-codigos.test.ts` y `constancia-chat.test.ts`.
     - Depende de: T1.
  3. **Reversa de la 0054.**
     - C: `supabase/reversa/reversa-0054.sql` y `tests/integracion/reversa-0054.test.ts`.
     - M: `tests/helpers/reversas.ts` (`sin0054`, y el cuerpo de `antesDe0053` pasa a `await sin0054(c)`), `tests/integracion/reversa-0053.test.ts` y `tests/integracion/runbook-0053.test.ts` (de P2: con la 0054 puesta, `reversa-0053.sql` se niega, así que pasan por `sin0054`).
     - Depende de: T2.
  4. **Prueba de la guarda de la 0054.**
     - C: `tests/integracion/guarda-0054.test.ts`.
     - Depende de: T3.
  5. **Runbook §0054.**
     - C: `tests/integracion/runbook-0054.test.ts`.
     - M: `docs/runbooks/antes-de-encender.md`.
     - Depende de: T4.
  6. **`notaDeMensaje`, `mensajesParaConstancia`, `mensajesParaConstanciaAction` y `elegir-mensaje.tsx`.**
     - C: `src/app/panel/_componentes/elegir-mensaje.tsx` y `tests/unit/elegir-mensaje.test.ts`.
     - M: `src/lib/chat/reglas.ts`, `tests/unit/chat-reglas.test.ts`, `src/lib/chat/tipos.ts`, `src/lib/chat/leer.ts`, `src/lib/datos/acciones-chat-panel.ts` y `tests/contract/acciones-chat-panel.test.ts` (un `describe` al final, sección 6).
     - Depende de: T5.
  7. **Formularios y acciones.**
     - M (acciones): `src/lib/datos/acciones-cancelacion.ts` (`MedioConstancia`), `acciones-preventa.ts` y `acciones-devoluciones.ts` (también `SOLICITUD_YA_ABIERTA` y `PedidoParaDevolucion`).
     - M (formularios): `src/app/panel/pedidos/[id]/_componentes/cancelar-pedido.tsx`, `preventa-pedido.tsx`, `src/app/panel/reembolsos/_componentes/registrar-devolucion.tsx` y `src/app/panel/validacion-pagos/_componentes/acciones-esperando.tsx`.
     - M (página y pruebas): `src/app/panel/pedidos/[id]/page.tsx`, `tests/contract/acciones-detalle.test.ts`, `tests/contract/acciones-devoluciones.test.ts`, `tests/unit/panel-vistas.test.ts` (`mensajesParaConstanciaAction` en el doble `chatPanel` de P4·T7, más un `describe`) y `tests/postventa-panel-recorrido.dinero.spec.ts:667` (el texto nuevo de `SOLICITUD_YA_ABIERTA`).
     - Depende de: T6.
  8. **Lo que se muestra después.**
     - M: `src/lib/datos/pedido-detalle-admin.ts`, `src/lib/datos/reembolsos-admin.ts`, `src/app/panel/reembolsos/_componentes/tarjeta-devolucion.tsx`, `tarjeta-compensacion.tsx`, `tests/unit/pedido-detalle.test.ts` y `tests/unit/panel-vistas.test.ts`.
     - Depende de: T7.
  9. **E2E de la constancia.**
     - C: `tests/constancia-chat.encendido.spec.ts`.
     - Depende de: T8.
  10. **Cierre de la parte**, con `PRUEBA_ENCENDIDO=1`.
      - Depende de: T9.
- **Deja listo:** la 0054 entera, con su reversa, la prueba de su guarda, su runbook con la huella de 8 renglones y `sin0054`, y las constancias por mensaje en el panel.

### Parte 7 · `respaldo-produccion` · Respaldo, WhatsApp de punta a punta, invariantes y producción
- **Plan:** `docs/superpowers/plans/2026-12-28-chat-parte7-respaldo-produccion.md`.
- **Objetivo:**
  - el respaldo diario con cinco depósitos;
  - las tareas de la Etapa B;
  - la E2E de WhatsApp de punta a punta;
  - las invariantes del chat en `invariantesDelDia` (la simulación de 10,000 operaciones va después, en la simulación general; D38);
  - fuera de git: los scripts de la cadena con sus lecturas, copias fijadas y ensayos, y la matriz R15;
  - la regresión final, el push y el PR en borrador.
- **Diseño:** 1, 2, 2b, 3, 14, 15.2-5, 15.3 (matriz e invariantes), 16.1, 16.2, 16.4, 16.8, 16.9, 16.12, 19 y 20.
- **Prefijos:** `feat(chat):`, `test(chat):` y `docs(chat):`.
- **Tareas:**
  1. **Respaldo con cinco depósitos.**
     - M: `scripts/respaldar-archivos.mjs`, `.github/workflows/respaldo-diario.yml`, `docs/runbooks/respaldo.md`, `saskesita/tests/unit/respaldo-workflow.test.ts` y `saskesita/tests/integracion/respaldar-archivos.test.ts`.
     - Depende de: P6.
  2. **Etapa B.**
     - M: `docs/runbooks/antes-de-encender.md` (`## Etapa B · lo que falta para encender`) y `tests/integracion/runbook-0053.test.ts` (un caso que exige los renglones nuevos).
     - Depende de: T1.
  3. **WhatsApp de punta a punta.**
     - C: `tests/chat-whatsapp.encendido.spec.ts`.
     - Depende de: T2.
  4. **Invariantes del chat en la simulación del día.**
     - M: `tests/helpers/simulacion-bd.ts` (`invariantesDelDia` suma `violacionesChat`) y `tests/integracion/chat-conservacion.test.ts` (un caso nuevo al final de su `describe`: con una violación de C1 sembrada en una conversación de la corrida, `invariantesDelDia` la reporta; sin violaciones, no reporta nada del chat).
     - No se crea `simulacion-chat.test.ts` (D38).
     - Depende de: T3.
  5. **Producción de la 0053** (fuera de git, sin commit): `aplicar-0053.sh`, `SIGUIENTE="0053"` en `aplicar-0052.sh`, el freno de `mejoras-panel.sh` (lo necesita el caso 5 de `probar-aplicar-0053.sh`), `cadena/lecturas.mjs`, `cadena/fijar.mjs`, `prod/0053/` y `pruebas/probar-aplicar-0053.sh`.
     - Depende de: T4.
  6. **Producción de la 0054** (fuera de git, sin commit): `aplicar-0054.sh`, `lecturas.mjs`, `fijar.mjs`, `prod/0054/` y `pruebas/probar-aplicar-0054.sh`.
     - Depende de: T5.
  7. **La cadena `chat.sh`** (fuera de git, sin commit): `chat.sh`, el bloque `prod/chat/` de `fijar.mjs` y `pruebas/probar-chat.sh`. El freno de `mejoras-panel.sh` ya lo puso T5.
     - Depende de: T6.
  8. **Matriz R15** (fuera de git, sin commit): `.superpowers/scripts/matriz/cierre-chat.py` e `inventario-flujos-2026-12-16.json`.
     - Depende de: T7.
  9. **Cierre del PR.**
     - Pila desde cero, regresión completa y autorrevisión contra 1 a 3, 19, 20 y las decisiones.
     - Si algo de `supabase/` o del runbook cambió, otra vez `node lecturas.mjs generar`, `node fijar.mjs fijar` y `node fijar.mjs revisar`.
     - Push y PR en borrador. El cuerpo termina con «🤖 Generated with [Claude Code](https://claude.com/claude-code)». Nunca se fusiona.
     - Depende de: T8.
- **Deja listo:** el PR en borrador de `feat/chat` y la cadena `chat.sh` ensayada en local, lista para que Claude revise la cabeza y el usuario la corra.

## 3. Orden de construcción y dependencias

Los planes se escriben en paralelo, pero se **ejecutan en serie**: P1 → P2 → P3 → P4 → P5 → P6 → P7, una tarea tras otra.
- Todo pasa en el mismo worktree (`/Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a`, rama `feat/chat`), con la misma base local (puerto 54332) y el mismo puerto de Playwright (3100).
- Dos partes nunca corren a la vez: comparten la base, el archivo de la 0053, `src/types/supabase.ts`, `codigos.ts` y el servidor de prueba.

| Parte | Empieza cuando | Lo que encuentra al empezar | Lo que usa de las anteriores |
|---|---|---|---|
| P1 | Ya | `e3e6852` (o un commit de `docs(chat)` encima), sobre `main` 693728a; la base local en la 0052 | Nada |
| P2 | Cierra P1 | La 0053 con §1–§5 aplicada en local; los tipos, los 13 códigos, `reglas.ts` (lo puro), `tipos.ts` y `tests/helpers/chat.ts` | Las tablas y las funciones de §1–§5; los ayudantes de 5.12 |
| P3 | Cierra P2 | La 0053 completa, con reversa, guarda y runbook; `permisos.ts` con `mensajes`; la cola y la tarjeta de «Hoy» | Las seis funciones de la clienta; `tipos.ts`; `reglas.ts`; `codigos.ts` |
| P4 | Cierra P3 | Los componentes del chat completos; `canal.ts`, `vista.ts` y `leer.ts` del lado de la clienta; `chat-e2e.ts` y las E2E de la clienta | El permiso (P2·T4); `Conversacion` y `CajaMensaje` (P3·T5); `leer.ts` (P3·T3); `chat-e2e.ts` (P3·T6) |
| P5 | Cierra P4 | Todo el panel del chat | `_render_aviso` (P2·T2); `fotos_mensajes_por_borrar` (P2·T1); las tres E2E (P3·T6, P3·T7 y P4·T10); los textos de las filas 1, 4, 6 y 8 de 13.3 (P3·T8) |
| P6 | Cierra P5 | Los correos y el borrado de las fotos | `sin0053` y `antesDe0053` (P2·T5); `reglas.ts`, `tipos.ts` y `leer.ts`; `acciones-chat-panel.ts` (P4·T2); `mensajesPedido` en `pedidos/[id]/page.tsx` (P4·T7) |
| P7 | Cierra P6 | Las dos migraciones con sus reversas, guardas y runbooks | Todo lo anterior; `violacionesChat()` (P2·T3) |

**Dentro de cada parte** las tareas van en el orden de la sección 2. Cada una deja todo en verde: sus pruebas y las que toca.

**Si algo se rompe:**
1. Si una tarea rompe una prueba que ya existía, la arregla **en la misma tarea** y suma ese archivo a sus Files. Ejemplos: `menu-panel.test.ts` en P4·T1; `runbook-0051.test.ts` en P2·T4 (D9).
2. Si el arreglo pide cambiar algo de la sección 5 (una firma, una llave, un texto o un ancla), **se detiene** y lo reporta: ninguna parte cambia el contrato.
3. Si el ancla de un Modify no está en el archivo, se detiene. No se busca «algo parecido».
4. Si la base local queda a medias (un `psql` que falló a la mitad), se corre otra vez el archivo completo, que es re-ejecutable (G3). Si eso no basta, `npx supabase db reset` y `node scripts/sembrar-qa.mjs` desde `saskesita/`, y se sigue.
5. Si después de P2·T7 alguien cambia el SQL de la 0053, o después de P6·T5 el de la 0054, en la misma tarea vuelve a sacar las huellas y actualiza su runbook y sus pruebas (G27).

## 4. Global Constraints comunes

Cada plan de parte copia estas treinta, literal, en su «## Global Constraints».

- **G1 · Definición vigente (R1).** Antes de redefinir una función se busca su última definición: `grep -n "function public.<nombre>(" saskesita/supabase/migrations/00*.sql | tail -1`, y se compara con `pg_get_functiondef` en la base local.
  - Se copia **completa** con `create or replace function public.<nombre>(`, escrito así, literal: las pruebas de los runbooks buscan esa forma.
  - Cada cambio se marca con `-- 0053:` o `-- 0054:`.
- **G2 · Una dueña por función.** La tabla de 5.2 (y la de 5.6 para la 0054) dice qué tarea escribe cada función. Ninguna otra la toca.
- **G3 · Forma de la migración (R2).**
  - Cabecera como `0052_corregir_envio.sql:1-24`.
  - `begin;` y `commit;`, cada uno en su línea; `set local lock_timeout = '5s';` y `set local statement_timeout = '60s';`.
  - La guarda va primero, en un bloque que empieza con la línea `do $$ begin` y termina con la línea `end $$;`.
  - Re-ejecutable: `create … if not exists`, `create or replace`, `drop … if exists` antes de `create policy` y de `create trigger`, y `on conflict` en el depósito.
  - `notify pgrst, 'reload schema';` antes del `commit;`.
  - Cuerpos entre `$$`, nunca `begin atomic`.
- **G4 · Guarda de cadena.** La 0053 se niega sin la 0052 y la 0054 sin la 0053, con los textos exactos de 5.1 y 5.6.
- **G5 · Permisos explícitos (R3).** Toda función nueva o redefinida lleva `revoke all on function … from public, anon, authenticated, service_role;` y después su `grant execute` de 5.2 o 5.6. Al redefinir se repiten los permisos de hoy.
- **G6 · Nada se enciende.** `version_esquema()` sigue en 36. Ninguna migración ni prueba deja la tienda encendida fuera de una transacción que se deshace o de la compuerta de las specs encendidas.
- **G7 · Tipos a mano (R4).**
  - `src/types/supabase.ts` se edita a mano, en las anclas de 5.8. Prohibido `npm run types:db`.
  - Para comparar: `npx supabase gen types typescript --local > <scratchpad de la sesión>/tipos.ts`, sin sobrescribir nada del repo.
  - Las funciones de disparador no van en los tipos.
- **G8 · Nunca producción (R5).**
  - Solo la pila local del worktree: API 54331, base 54332, Mailpit 54334. Antes de una prueba de base se confirma con `npx supabase status`.
  - Nunca los puertos 54321, 54322, 55321 ni 55322; nunca `--linked`, `db push`, `hnhregqfoosabkworvgt`, `*.supabase.co`, `saskesitashop.com.mx` ni Vercel.
  - Nunca se leen, crean ni cambian archivos `.env*`.
- **G9 · Cómo se aplica en local (R6).**
  - Antes de `psql`, `node` o `npx`: `export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH`.
  - Desde `saskesita/`: `psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -v ON_ERROR_STOP=1 -f supabase/migrations/0053_chat.sql`, **dos veces seguidas** (lo mismo con la 0054).
- **G10 · Comandos de prueba.** Desde `saskesita/`:
  - `npx vitest run --project unit <ruta>`, y lo mismo con `--project contract`, `--project integracion` o `--project rls`;
  - lo que quita o redefine funciones (reversas, guardas y bloques «tras la reversa»): `PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism <ruta>`, sola;
  - tipos: `npx tsc --noEmit`; estilo: `npx eslint <rutas>`.
- **G11 · Playwright (R7).**
  - Siempre con `-c playwright.fase7a.config.ts`: puerto 3100, no versionado, y construye solo salvo `PW_YA_CONSTRUIDO=1`.
  - Specs encendidas: `PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY= npx playwright test -c playwright.fase7a.config.ts --project encendido --workers 1 <spec>`. Con `--project encendido-movil` para las del celular (con las mismas variables) y `--project admin` para las del panel sin encender. Las reglas de esas órdenes y de las pruebas que apagan la tienda están en 5.12 («E2E con la tienda encendida y apagada»).
  - Para correr varias seguidas: `NEXT_PUBLIC_SITE_URL=http://localhost:3100 npm run build` una vez y luego `PW_YA_CONSTRUIDO=1`.
- **G12 · Reversas y runbook únicos (R8).** `saskesita/supabase/reversa/reversa-0053.sql` y `reversa-0054.sql`; un solo runbook, `docs/runbooks/antes-de-encender.md`.
- **G13 · Scripts de producción (R9).** Solo P7·T5 a P7·T8 escriben en `.superpowers/`. Ninguna otra tarea lo toca.
- **G14 · SQL completo.**
  - Todo bloque de SQL de un plan va entero, sin «…».
  - `set search_path = ''` y nombres con su esquema (`public.`, `storage.`, `extensions.`, `auth.`).
  - Los códigos de error van literales, `raise exception 'CHAT_…'` o `'error', 'CHAT_…'`, para que `errores-codigos-sql.test.ts` los lea.
  - El texto de una guarda lleva espacios, para que esa prueba no lo tome por código.
- **G15 · Cierre de cada parte (R6).** Desde `saskesita/`:
  1. `npx supabase db reset`;
  2. `node scripts/sembrar-qa.mjs`;
  3. `npx playwright test -c playwright.fase7a.config.ts --project setup`;
  4. la regresión: `npx tsc --noEmit`, `npm run lint`, `npm run test:ci`, `npm run test:db`, las de `PRUEBA_ENCENDIDO=1` que toque la parte (P2, P6 y P7 corren todas las `reversa-*`, `guarda-*` y `runbook-*`) y las E2E de la parte.

  Solo hace commit si algo cambió.
- **G16 · Caché (R10).** El chat no tiene caché: ninguna acción del chat llama a `updateTag` ni a `revalidateTag`. Las acciones que ya existen y se tocan (P6·T7) conservan sus `updateTag`.
- **G17 · Códigos (R11).** Cada código nuevo va en `codigos.ts`, con el texto exacto de 5.7, y en `DEL_CONTRATO` de `tests/unit/errores-codigos.test.ts`, en la misma tarea que lo lanza por primera vez.
- **G18 · Textos (R12).**
  - Español de México. «tienda web», nunca «app»; «código», no «token», en lo que se ve.
  - «WhatsApp» es nombre propio.
  - Lo que viene del documento legal se copia, sin parafrasear.
  - Ningún texto de `codigos.ts` lleva «app», «crédito», «garantía» ni «depósito» (`errores-codigos.test.ts`).
- **G19 · Commits (R13).**
  - Un commit por tarea, en español, con los prefijos de la sección 1 y `git add` de rutas explícitas (nunca `-A` ni `.`).
  - El mensaje termina con una línea en blanco y `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
  - Solo P7·T9 hace push y abre el PR en borrador. Nadie fusiona. Nada de secretos: el repo es público por ahora.
- **G20 · Sesiones de prueba (R14).** No se enrolan factores en la administradora compartida (`tests/.auth/admin.json`). Las E2E nuevas usan `ipDePrueba()` y sus propias usuarias (`crearUsuario`, `crearAdmin`).
- **G21 · Matriz (R15).** Solo P7·T8, con `.superpowers/scripts/matriz/cierre-chat.py`.
- **G22 · Datos de prueba.**
  - Lo sembrado lleva `MARCA` (`tests/helpers/entorno.ts`) y se limpia con `limpiarPorMarca` o `limpiarTodo`.
  - Las fotos subidas al depósito `mensajes` se borran con `borrarFotosChatDePrueba()` (5.12).
  - Nunca se vacían las tablas del chat de la base compartida fuera de una transacción que se deshace.
- **G23 · Sin `router.refresh` en el panel (bug de Next #86055).** Las acciones del panel terminan con `useAccionPanel().ejecutar` (recarga dura) o con `window.location.assign`. `Conversacion` nunca recarga ni llama a `router.refresh`: guarda su propio estado y lee con sus acciones.
- **G24 · Service role solo en el servidor.** `crearClienteAdmin()` solo en archivos `"use server"`, en rutas y en módulos con `import "server-only"`. Las seis funciones de la clienta solo se llaman desde `acciones-chat.ts`, `src/lib/chat/leer.ts` y las dos rutas de foto de la clienta.
- **G25 · RPC con nombre literal.** Las llamadas del chat se escriben `.rpc("nombre", { … })`, con el nombre literal: `rpc-revocadas.test.ts` las busca así. Nada de `llamar(fn)` con el nombre en una variable.
- **G26 · Anclas de texto.** Los Modify llevan la línea exacta que se busca (sección 6). Los números de línea son solo una ayuda.
- **G27 · Huellas al día.** Los md5 y los atributos de los runbooks §0053 y §0054 salen del archivo final. Quien cambie después el SQL de una de las dos migraciones vuelve a sacarlos y actualiza el runbook y sus pruebas en la misma tarea.
- **G28 · Lo aceptado.** Se construye con los cinco puntos del principio de este contrato. No se hace nada de «Si no se aceptan las excepciones». Nunca se registra una CLABE por mensaje. El riesgo 16 queda fuera. No hay botón para borrar la cuenta.
- **G29 · Textos para el abogado.** Todo texto nuevo que ve la clienta va en «Textos nuevos para el abogado» del plan, y P2·T7 y P6·T5 lo juntan en el runbook.
- **G30 · Accesibilidad.** Cada pantalla nueva pasa axe dentro de su spec (`@axe-core/playwright`, como `tests/hoy-colas.admin.spec.ts`). Las fotos llevan `alt`, los botones nombre y los íconos decorativos `aria-hidden`.

## 5. Interfaces exactas

Todo lo que sigue es obligatorio. «Literal del diseño N» quiere decir que se copia de esa sección, sin cambiar una letra.

### 5.1 El archivo de la 0053

**Archivo:** `saskesita/supabase/migrations/0053_chat.sql`. Lo crea P1·T1 con la cabecera, la guarda, §1, §2 y el cierre; cada tarea siguiente inserta su sección **inmediatamente antes** de la línea `-- ── Cierre`.

**Cabecera**, literal (P1·T1 la escribe completa, también lo de §6 a §9):
```sql
-- ============================================================================
-- Saskesita · 0053 · Chat entre clientas y la tienda
-- (diseño 2026-12-24 «chat entre clientas y la tienda», enmendado el 2026-12-28)
-- ----------------------------------------------------------------------------
-- Qué cambia y por qué:
-- - §1 Tablas conversaciones, mensajes y mensajes_fotos, con sus índices, el
--   disparador mensajes_inmutables y RLS: solo el personal lee y nadie escribe
--   directo; todo pasa por las funciones.
-- - §2 Depósito privado «mensajes» (5 MB; jpeg, png y webp) y su política de
--   lectura para la administradora y la auxiliar.
-- - §3 Las internas del chat: texto, conversación, mensaje, fotos vivas y
--   sin leer.
-- - §4 Las seis de la clienta (solo service role).
-- - §5 Las nueve del personal (authenticated; el rol se revisa adentro).
-- - §6 fotos_mensajes_por_borrar: las fotos sin fila que borra el cron.
-- - §7 _premisa_aviso y _render_aviso: tienda_mensaje_nuevo, te_contestamos
--   y con_cuenta en la rama de pedido.
-- - §8 mantenimiento_diario: borra lo del chat de más de 12 meses, primero.
-- - §9 tareas_hoy: la cola mensajes_sin_contestar.
-- Redefine tareas_hoy (0051), mantenimiento_diario (0046), _premisa_aviso y
-- _render_aviso (0039). No hay datos que migrar.
-- version_esquema() sigue en 36. Re-ejecutable.
-- Reversa: saskesita/supabase/reversa/reversa-0053.sql
-- Guía: docs/runbooks/antes-de-encender.md §0053
-- ============================================================================
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';
```

**Guarda**, literal (P1·T1; P2·T6 la prueba y solo la cambia si falla):
```sql
do $$ begin
  -- Guarda de cadena (R2): lo que dejó la 0052.
  if to_regprocedure('public.corregir_envio_pedido(uuid,jsonb,text)') is null then
    raise exception 'Falta la 0052 (corregir_envio_pedido): aplícala antes';
  end if;
  -- Lo que la 0053 usa sin redefinir.
  if to_regprocedure('public.es_personal(public.rol_admin[])') is null
     or to_regprocedure('public._encolar_aviso(uuid,text,text,jsonb,text,timestamptz,timestamptz)') is null
     or to_regprocedure('public._acceso_pedido(text,text,uuid)') is null
     or to_regprocedure('public.consumir_rate_limit(text,integer,integer)') is null
     or to_regprocedure('public._solo_servidor()') is null
     or to_regprocedure('extensions.unaccent(regdictionary,text)') is null
     or not exists (select 1 from pg_ts_dict d
                     where d.dictname = 'unaccent' and d.dictnamespace = 'extensions'::regnamespace) then
    raise exception 'GUARDA_0053: falta es_personal, _encolar_aviso, _acceso_pedido, consumir_rate_limit o _solo_servidor (0036), o extensions.unaccent con su diccionario';
  end if;
  -- Las cuatro que la 0053 redefine: que existan y que sean las de la cadena (contenido, no huella).
  if to_regprocedure('public.tareas_hoy()') is null
     or to_regprocedure('public.mantenimiento_diario()') is null
     or to_regprocedure('public._premisa_aviso(public.avisos)') is null
     or to_regprocedure('public._render_aviso(public.avisos)') is null then
    raise exception 'GUARDA_0053: falta tareas_hoy, mantenimiento_diario, _premisa_aviso o _render_aviso';
  end if;
  if position('_enviados_sin_entregar()' in (select p.prosrc from pg_proc p
                                              where p.oid = 'public.tareas_hoy()'::regprocedure)) = 0 then
    raise exception 'GUARDA_0053: tareas_hoy no es la de la 0051 (sin _enviados_sin_entregar)';
  end if;
  if position('rate_limits' in (select p.prosrc from pg_proc p
                                 where p.oid = 'public.mantenimiento_diario()'::regprocedure)) = 0 then
    raise exception 'GUARDA_0053: mantenimiento_diario no es la de la 0046 (sin rate_limits)';
  end if;
  if position('avisame_disponible' in (select p.prosrc from pg_proc p
                                        where p.oid = 'public._premisa_aviso(public.avisos)'::regprocedure)) = 0 then
    raise exception 'GUARDA_0053: _premisa_aviso no es la de la 0039 (sin avisame_disponible)';
  end if;
  if position('avisame_disponible' in (select p.prosrc from pg_proc p
                                        where p.oid = 'public._render_aviso(public.avisos)'::regprocedure)) = 0 then
    raise exception 'GUARDA_0053: _render_aviso no es la de la 0039 (sin avisame_disponible)';
  end if;
end $$;
```
Las cuatro marcas siguen en las versiones de la 0053: por eso la 0053 corre dos veces.

**Marcas de sección**, cada una en su línea, literal y sin relleno al final:

| Línea | La escribe |
|---|---|
| `-- ── §1 · Tablas, índices, disparador y RLS` | P1·T1 |
| `-- ── §2 · Depósito mensajes y su política` | P1·T1 |
| `-- ── §3 · Internas del chat` | P1·T2 |
| `-- ── §4 · Funciones de la clienta` | P1·T3 |
| `-- ── §5 · Funciones del personal` | P1·T4 |
| `-- ── §6 · fotos_mensajes_por_borrar` | P2·T1 |
| `-- ── §7 · _premisa_aviso y _render_aviso` | P2·T2 |
| `-- ── §8 · mantenimiento_diario` | P2·T3 |
| `-- ── §9 · tareas_hoy` | P2·T4 |
| `-- ── Cierre` | P1·T1; debajo van `notify pgrst, 'reload schema';`, una línea en blanco y `commit;` |

**§1 (P1·T1).**
- Las tres tablas: literal del diseño 6.1 (los tres `create table if not exists`, sin las líneas de comentario `-- Índices: …`). Las tablas nacen completas: nadie les hace `alter` después en la 0053.
- `_mensajes_inmutables` y su disparador, literal:
  ```sql
  create or replace function public._mensajes_inmutables() returns trigger
    language plpgsql set search_path = ''
  as $$
  begin
    -- Columna por columna: el «on delete set null» de personal_id, acceso_id y pedido_id es un UPDATE y debe pasar.
    if new.id is distinct from old.id
       or new.texto is distinct from old.texto
       or new.autor is distinct from old.autor
       or new.conversacion_id is distinct from old.conversacion_id
       or new.creado_en is distinct from old.creado_en then
      raise exception 'MENSAJE_INMUTABLE';
    end if;
    return new;
  end;
  $$;
  revoke all on function public._mensajes_inmutables() from public, anon, authenticated, service_role;
  drop trigger if exists mensajes_inmutables on public.mensajes;
  create trigger mensajes_inmutables before update on public.mensajes
    for each row execute function public._mensajes_inmutables();
  ```
- Índices, literal (los nombres los fija este contrato; el diseño solo nombra dos):
  ```sql
  create index if not exists idx_conversaciones_esperando on public.conversaciones (esperando_desde) where esperando_desde is not null;
  create index if not exists idx_conversaciones_sin_leer on public.conversaciones (tienda_sin_leer_desde) where tienda_sin_leer_desde is not null;
  create index if not exists idx_conversaciones_ultimo on public.conversaciones (ultimo_mensaje_en desc);
  create index if not exists idx_mensajes_conversacion on public.mensajes (conversacion_id, id);
  create index if not exists idx_mensajes_pedido on public.mensajes (pedido_id, id) where pedido_id is not null;
  create index if not exists idx_mensajes_creado_en on public.mensajes (creado_en);
  create index if not exists idx_mensajes_acceso on public.mensajes (acceso_id) where acceso_id is not null;
  create index if not exists idx_mensajes_fotos_conversacion on public.mensajes_fotos (conversacion_id);
  create index if not exists idx_mensajes_fotos_mensaje on public.mensajes_fotos (mensaje_id) where mensaje_id is not null;
  create index if not exists idx_mensajes_fotos_subida on public.mensajes_fotos (subida_en);
  ```
- RLS, permisos y políticas, literal:
  ```sql
  alter table public.conversaciones enable row level security;
  alter table public.mensajes enable row level security;
  alter table public.mensajes_fotos enable row level security;
  revoke all on public.conversaciones, public.mensajes, public.mensajes_fotos from anon, authenticated, service_role;
  grant select on public.conversaciones, public.mensajes, public.mensajes_fotos to authenticated;
  drop policy if exists conversaciones_lee_personal on public.conversaciones;
  create policy conversaciones_lee_personal on public.conversaciones for select to authenticated
    using ((select public.es_personal('{administradora,auxiliar}'::public.rol_admin[])));
  drop policy if exists mensajes_lee_personal on public.mensajes;
  create policy mensajes_lee_personal on public.mensajes for select to authenticated
    using ((select public.es_personal('{administradora,auxiliar}'::public.rol_admin[])));
  drop policy if exists mensajes_fotos_lee_personal on public.mensajes_fotos;
  create policy mensajes_fotos_lee_personal on public.mensajes_fotos for select to authenticated
    using ((select public.es_personal('{administradora,auxiliar}'::public.rol_admin[])));
  ```

**§2 (P1·T1)**, literal:
```sql
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('mensajes', 'mensajes', false, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists mensajes_select_personal on storage.objects;
create policy mensajes_select_personal on storage.objects
  for select to authenticated
  using (bucket_id = 'mensajes'
         and (select public.es_personal('{administradora,auxiliar}'::public.rol_admin[])));
```
Sin políticas de insert, update ni delete en el depósito.

### 5.2 Las funciones de la 0053: firma, atributos, permisos y dueña

Todas llevan `set search_path = ''`. «definer» quiere decir `security definer`. Permisos (G5): primero `revoke all on function <firma> from public, anon, authenticated, service_role;` y después el `grant execute` de la columna. «Nadie» quiere decir sin `grant`.

| # | Firma (como la lee `to_regprocedure`) | Regresa | Atributos | `grant execute` a | Tarea |
|---|---|---|---|---|---|
| 1 | `public._mensajes_inmutables()` | `trigger` | invoker, volatile, plpgsql | nadie | P1·T1 |
| 2 | `public._chat_texto(text)` | `text` | invoker, immutable, `parallel safe`, sql; cuerpo literal del diseño 7.1 | nadie | P1·T2 |
| 3 | `public._chat_crear_conversacion(uuid,uuid)` | `uuid` | definer, volatile, plpgsql | nadie | P1·T2 |
| 4 | `public._chat_conversacion_clienta(text,text,uuid,boolean)` | `jsonb` | definer, volatile, plpgsql | nadie | P1·T2 |
| 5 | `public._chat_fotos_vivas(uuid)` | `integer` | definer, stable, sql; cuerpo literal del diseño 7.1 | nadie | P1·T2 |
| 6 | `public._chat_sin_leer_desde(uuid,text,bigint)` | `timestamptz` | definer, stable, sql; cuerpo literal del diseño 7.1 | nadie | P1·T2 |
| 7 | `public._chat_registrar_mensaje(uuid,text,uuid,uuid,uuid,text,uuid[],bigint)` | `jsonb` | definer, volatile, plpgsql | nadie | P1·T2 |
| 8 | `public.mensajes_clienta(text,text,uuid,bigint,bigint)` | `jsonb` | definer, stable, plpgsql | `service_role` | P1·T3 |
| 9 | `public.enviar_mensaje_clienta(text,text,uuid,text,text,uuid[],bigint)` | `jsonb` | definer, volatile, plpgsql | `service_role` | P1·T3 |
| 10 | `public.autorizar_foto_clienta(text,text,uuid,text,integer)` | `jsonb` | definer, volatile, plpgsql | `service_role` | P1·T3 |
| 11 | `public.registrar_foto_clienta(text,text,uuid,text,text)` | `jsonb` | definer, volatile, plpgsql | `service_role` | P1·T3 |
| 12 | `public.marcar_leida_clienta(text,text,uuid,bigint)` | `jsonb` | definer, volatile, plpgsql | `service_role` | P1·T3 |
| 13 | `public.foto_clienta(text,text,uuid,uuid)` | `jsonb` | definer, stable, plpgsql | `service_role` | P1·T3 |
| 14 | `public.bandeja_mensajes_panel(text,text,integer)` | `jsonb` | definer, stable, plpgsql | `authenticated` | P1·T4 |
| 15 | `public.conversacion_panel(uuid,bigint,bigint)` | `jsonb` | definer, stable, plpgsql | `authenticated` | P1·T4 |
| 16 | `public.enviar_mensaje_panel(uuid,uuid,text,uuid[],bigint)` | `bigint` | definer, volatile, plpgsql | `authenticated` | P1·T4 |
| 17 | `public.abrir_conversacion_panel(uuid,uuid)` | `uuid` | definer, volatile, plpgsql | `authenticated` | P1·T4 |
| 18 | `public.marcar_leida_panel(uuid,bigint)` | `void` | definer, volatile, plpgsql | `authenticated` | P1·T4 |
| 19 | `public.resolver_conversacion_panel(uuid)` | `void` | definer, volatile, plpgsql | `authenticated` | P1·T4 |
| 20 | `public.autorizar_foto_panel(uuid,text,integer)` | `text` | definer, volatile, plpgsql | `authenticated` | P1·T4 |
| 21 | `public.registrar_foto_panel(uuid,text,text)` | `uuid` | definer, volatile, plpgsql | `authenticated` | P1·T4 |
| 22 | `public.mensajes_de_pedido_panel(uuid,integer)` | `jsonb` | definer, stable, plpgsql | `authenticated` | P1·T4 |
| 23 | `public.fotos_mensajes_por_borrar(integer)` | `jsonb` | definer, stable, plpgsql | `service_role` | P2·T1 |
| 24 | `public._premisa_aviso(public.avisos)` | `boolean` | redefinida (5.4) | nadie | P2·T2 |
| 25 | `public._render_aviso(public.avisos)` | `jsonb` | redefinida (5.4) | nadie | P2·T2 |
| 26 | `public.mantenimiento_diario()` | `jsonb` | redefinida (5.4) | nadie | P2·T3 |
| 27 | `public.tareas_hoy()` | `jsonb` | redefinida (5.4) | `authenticated` y `service_role` | P2·T4 |

**Nombres de los argumentos y valores por omisión**, los del diseño 7.1 y 7.2:
- 2 `p_texto`; 3 `p_cliente_id, p_pedido_id`; 4 `p_numero, p_token, p_auth_uid, p_crear`; 5 `p_conversacion_id`; 6 `p_conversacion_id, p_autor, p_leido_hasta`; 7 `p_conversacion_id, p_autor, p_personal_id, p_acceso_id, p_pedido_id, p_texto, p_fotos, p_visto_hasta`.
- 8 `p_numero, p_token, p_auth_uid, p_desde_id bigint default null, p_antes_id bigint default null`; 9 `p_numero, p_token, p_auth_uid, p_pedido_numero, p_texto, p_fotos, p_visto_hasta`; 10 `p_numero, p_token, p_auth_uid, p_mime, p_tamano`; 11 `p_numero, p_token, p_auth_uid, p_ruta, p_sha256`; 12 `p_numero, p_token, p_auth_uid, p_hasta_id`; 13 `p_numero, p_token, p_auth_uid, p_foto_id`.
- 14 `p_filtro text default 'todas', p_q text default null, p_pagina integer default 1` (por eso la firma de la fila 14 es `(text,text,integer)`, corregida el 2026-12-29); 15 `p_id, p_desde_id bigint default null, p_antes_id bigint default null`; 16 `p_conversacion_id, p_pedido_id, p_texto, p_fotos, p_visto_hasta`; 17 `p_cliente_id, p_pedido_id`; 18 `p_conversacion_id, p_hasta_id`; 19 `p_conversacion_id`; 20 `p_conversacion_id, p_mime, p_tamano`; 21 `p_conversacion_id, p_ruta, p_sha256`; 22 `p_pedido_id, p_limite integer default 5`; 23 `p_tope integer default 1000`.

Cada función nueva lleva `comment on function … is '0053: …';` con una frase de qué hace.

### 5.3 Qué hace cada función y qué regresa

Convenciones de esta sección:
- Las llaves de `jsonb` van tal cual, en `snake_case`. Los `uuid` van como texto, los `bigint` y `integer` como número y los `timestamptz` como los arma `to_jsonb` o `jsonb_build_object`.
- «Ronda» y «leído» son las del diseño 6.2. La marca de lo leído siempre se calcula así: `<lado>_leyo_hasta = greatest(<lado>_leyo_hasta, least(coalesce(X, 0), coalesce(<id máximo de la conversación>, 0)))`, y después `<lado>_sin_leer_desde = public._chat_sin_leer_desde(id, <autor del otro lado>, <lado>_leyo_hasta nuevo)`.
- Toda función que cambia una conversación la bloquea primero con `select … for update`, en una sentencia aparte (diseño 6.2, «Candados»).

**Reglas comunes de las seis de la clienta (8 a 13)**, en este orden:
1. `perform public._solo_servidor();`
2. Con la tienda apagada, `if not coalesce((public._config('pedido_confiable')->>'activo')::boolean, false) then return jsonb_build_object('ok', false, 'error', 'CHAT_NO_DISPONIBLE'); end if;`
3. Revisa sus argumentos (dice cuáles cada una), salvo `registrar_foto_clienta` (n.º 11), que revisa primero el acceso y después `p_sha256`.
4. Resuelve el acceso con `public._chat_conversacion_clienta(p_numero, p_token, p_auth_uid, <p_crear>)`: si regresa `ok` falso, lo regresa tal cual.
5. Los errores **se regresan** (`jsonb_build_object('ok', false, 'error', 'CODIGO')`); nunca `raise`, para que el contador de `consumir_rate_limit` quede guardado.

**4 · `_chat_conversacion_clienta`** → `{"ok": true, "conversacion_id": uuid|null, "cliente_id": uuid|null, "pedido_id": uuid|null, "acceso_id": uuid|null}`, o `{"ok": false, "error": "SIN_ACCESO"|"CHAT_EN_TU_CUENTA"}`.
- `p_numero` nulo: sin `p_auth_uid`, o sin fila en `clientes` con `auth_user_id = p_auth_uid`, da `SIN_ACCESO`. Si no, `cliente_id` es esa fila y `pedido_id` y `acceso_id` van nulos.
- `p_numero` con valor: `select a.pedido_id, a.acceso_id from public._acceso_pedido(p_numero, p_token, p_auth_uid) a`. Sin fila, `SIN_ACCESO`. Si el pedido tiene `cliente_id`, `CHAT_EN_TU_CUENTA`. Si no, `pedido_id` y `acceso_id` son los de esa fila y `cliente_id` va nulo.
- `conversacion_id`: la que ya existe con ese `cliente_id` o `pedido_id`. Si no hay y `p_crear` es verdadero, la crea con `_chat_crear_conversacion`; si no, va nulo.

**3 · `_chat_crear_conversacion(p_cliente_id, p_pedido_id)`** → el `id`.
- Con `p_cliente_id`: `insert into public.conversaciones (cliente_id) values (p_cliente_id) on conflict (cliente_id) do nothing returning id into v_id;` y, si `v_id` es nulo, `select c.id into v_id from public.conversaciones c where c.cliente_id = p_cliente_id;`.
- Con `p_pedido_id`: lo mismo con `pedido_id`.
- Si no recibe exactamente uno de los dos (llegan los dos o ninguno), lanza `CHAT_NO_EXISTE` (`raise exception`).
- Es la única que inserta en `conversaciones`.

**7 · `_chat_registrar_mensaje`** → `{"ok": true, "mensaje_id": bigint}` o `{"ok": false, "error": …}`. Los pasos 1 a 8 del diseño 7.1, en ese orden, con estos detalles:
- Errores, en el orden en que se revisan: `CHAT_NO_EXISTE`, `CHAT_TEXTO_LARGO` (más de 2,000 con `char_length` del texto ya pasado por `_chat_texto`), `CHAT_FOTOS_MAXIMO` (más de 3), `CHAT_MENSAJE_VACIO` (texto `''` y sin fotos), `CHAT_FOTO_VENCIDA` y `CHAT_ESPERA`.
- Fotos (paso 5): una nula o repetida en `p_fotos` da `CHAT_FOTO_VENCIDA`. Se bloquean con `for update` las de `id = any(p_fotos)` que cumplan `conversacion_id = p_conversacion_id`, `subida_por = p_autor`, `mensaje_id is null`, `sha256 is not null` y `subida_en >= now() - interval '24 hours'`. Si no son todas, `CHAT_FOTO_VENCIDA`.
- Límite (paso 6), solo de la clienta: `if not public.consumir_rate_limit('chat:' || p_conversacion_id, 20, 600) then return … 'CHAT_ESPERA'`.
- Antes de insertar se guarda el id máximo de la conversación: es el tope de la marca de lo leído del que manda.
- Inserta en `mensajes` (`texto` normalizado, `personal_id`, `acceso_id` y `pedido_id` de los argumentos) y pega las fotos: `update public.mensajes_fotos set mensaje_id = v_id where id = any(p_fotos)`. Si `row_count` no es igual a `cardinality(p_fotos)`, `raise exception 'CHAT_FOTO_VENCIDA'`.
- Marcas (paso 8), según 6.2:
  - de la clienta: `esperando_desde = coalesce(esperando_desde, now())`, `estado = 'abierta'`, `resuelta_en = null`, `resuelta_por = null`, su lado de lo leído con `p_visto_hasta`, y `tienda_sin_leer_desde = coalesce(tienda_sin_leer_desde, now())`;
  - de la tienda: `esperando_desde = null`, su lado de lo leído con `p_visto_hasta`, y `clienta_sin_leer_desde = coalesce(clienta_sin_leer_desde, now())`;
  - los dos: `ultimo_mensaje_en = now()` y `ultimo_autor = p_autor`.
- Avisos (sección 9). Solo si el `*_sin_leer_desde` del otro lado **era nulo** antes de este mensaje:
  - de la clienta: `perform public._encolar_aviso(coalesce(c.pedido_id, p_pedido_id), 'tienda_mensaje_nuevo', 'tienda', jsonb_build_object('conversacion_id', c.id, 'mensaje_id', v_id), 'chat:tienda:' || v_id, now() + interval '7 days', now() + interval '15 minutes');`
  - de la tienda: `perform public._encolar_aviso(c.pedido_id, 'te_contestamos', 'clienta', jsonb_build_object('conversacion_id', c.id, 'mensaje_id', v_id), 'chat:clienta:' || v_id, now() + interval '7 days', now() + interval '15 minutes');`
- Aviso de lo que quedó sin leer al que manda (revisión de la rama, A1; diseño 9, «Un correo por ronda»). Si su marca de lo leído subió con `p_visto_hasta` y le queda un mensaje del otro lado sin leer, el primero (`order by id limit 1`, `id >` su marca nueva) lleva su aviso, igual que el de la ronda pero con `enviar_desde = greatest(now(), <creado_en de ese mensaje> + interval '15 minutes')`:
  - la clienta manda: `te_contestamos`, `'clienta'`, `c.pedido_id`, clave `'chat:clienta:' || <id>`;
  - la tienda manda: `tienda_mensaje_nuevo`, `'tienda'`, `coalesce(c.pedido_id, <pedido_id de ese mensaje>)`, clave `'chat:tienda:' || <id>`.
  - La clave es la del aviso de ese mensaje: si ya existe, `_encolar_aviso` no lo repite.

**8 · `mensajes_clienta`** → `{"ok": true, "conversacion": null | {"id", "estado", "sin_leer": integer, "fotos_usadas": integer, "clienta_escribio": boolean}, "mensajes": [{"id", "autor", "firma": "Saskesita"|null, "texto", "creado_en", "pedido_numero": text|null, "fotos": [uuid]}], "hay_anteriores": boolean}`.
- `p_crear` falso: sin conversación, `{"ok": true, "conversacion": null, "mensajes": [], "hay_anteriores": false}`.
- `sin_leer`: los mensajes de la tienda con `id > clienta_leyo_hasta`. `fotos_usadas`: `_chat_fotos_vivas(id)`. `clienta_escribio`: si existe un mensaje suyo en la conversación (opción 1).
- `firma`: `'Saskesita'` en los de la tienda y nulo en los suyos. Nunca regresa `personal_id` ni el nombre del personal.
- `pedido_numero`: el `numero` del pedido marcado. `fotos`: los `id` de sus fotos, ordenados por `subida_en, id`.
- Páginas de 50, siempre en orden ascendente de `id`:
  - con `p_desde_id`, los de `id > p_desde_id` (los 50 primeros), y `hay_anteriores` falso;
  - si no, con `p_antes_id`, los 50 más nuevos con `id < p_antes_id`;
  - sin los dos, los 50 más nuevos.
  - En los dos últimos casos, `hay_anteriores` dice si hay alguno más viejo que el primero regresado. Si llegan los dos, gana `p_desde_id`.

**9 · `enviar_mensaje_clienta`** → `{"ok": true, "mensaje_id": bigint}`.
- Acceso con `p_crear = coalesce(cardinality(p_fotos), 0) = 0`. Si la conversación sigue nula (traía fotos), `CHAT_FOTO_VENCIDA`.
- Pedido marcado (`p_pedido_numero`, comparado tal cual con `pedidos.numero`; nulo o `''` es «ninguno»):
  - cuenta: debe tener `cliente_id` = el de la conversación y `eliminado_en is null`;
  - invitada: solo el suyo (`pedidos.id` = el `pedido_id` de la conversación).
  - Si no, `CHAT_PEDIDO_AJENO`.
- Registra con `_chat_registrar_mensaje(<conversación>, 'clienta', null, <acceso_id>, <pedido marcado>, p_texto, p_fotos, p_visto_hasta)` y regresa lo que ella regrese.
- No revisa el estado del pedido: una invitada escribe también en un pedido cancelado.
- Si el primer mensaje no pasa las reglas del texto (`CHAT_MENSAJE_VACIO` o `CHAT_TEXTO_LARGO`), la conversación que creó el acceso se queda creada y sin mensajes. No es un fallo: hay una sola por pedido o por cuenta, la bandeja la esconde (`ultimo_mensaje_en is not null`), el siguiente mensaje la reutiliza y `abrir_conversacion_panel` (n.º 17) ya crea conversaciones vacías a propósito. Las invariantes C1 a C6 (P2·T3) y la purga de `mantenimiento_diario` no suponen que toda conversación tenga mensajes: C3 tolera `ultimo_mensaje_en` y `ultimo_autor` nulos con 0 mensajes (con `is distinct from`, nulo contra nulo no es violación).

**10 · `autorizar_foto_clienta`** → `{"ok": true, "ruta": text}`. En este orden:
1. `p_mime` en `image/jpeg`, `image/png` o `image/webp`, y `p_tamano` entre 1 y 5242880; si no, `CHAT_FOTO_INVALIDA`.
2. Acceso con `p_crear` verdadero.
3. Bloquea la conversación; si ya no existe, `CHAT_NO_EXISTE`.
4. `_chat_fotos_vivas(id) >= 50` da `CHAT_FOTOS_TOPE`.
5. Cuota en MB: la suma de `tamano_bytes` de las fotos con `subida_por = 'clienta'` y `subida_en >= (date_trunc('day', now() at time zone 'America/Mexico_City') at time zone 'America/Mexico_City')`, más 5242880, si pasa de 157286400, da `CHAT_CUOTA_DIARIA`.
6. Cuota en fotos: `if not public.consumir_rate_limit('chat_fotos:global', 200, 86400)` da `CHAT_CUOTA_DIARIA`.
7. Inserta la foto autorizada: `ruta = <conversacion_id> || '/' || gen_random_uuid() || '.' || <jpg|png|webp>`, `mime = p_mime`, `tamano_bytes = 5242880`, `subida_por = 'clienta'`, `sha256` nulo. Regresa la ruta.

**11 · `registrar_foto_clienta`** → `{"ok": true, "foto_id": uuid}`. En este orden:
1. Acceso con `p_crear` falso; sin conversación, `CHAT_FOTO_VENCIDA`.
2. `p_sha256 !~ '^[0-9a-f]{64}$'` da `CHAT_FOTO_INVALIDA`.
3. Bloquea (`for update`) la foto con `ruta = p_ruta`, de esa conversación, `subida_por = 'clienta'`, `sha256 is null`, `mensaje_id is null` y `subida_en >= now() - interval '24 hours'`. Si no hay, `CHAT_FOTO_VENCIDA`.
4. El objeto: `select o.metadata->>'mimetype', (o.metadata->>'size')::bigint from storage.objects o where o.bucket_id = 'mensajes' and o.name = p_ruta`, como `registrar_comprobante` (`0036:4151-4158`). Si no está, si el tipo no es el de la foto o si el tamaño no está entre 1 y 5242880, `CHAT_FOTO_INVALIDA`.
5. `update … set sha256 = p_sha256, tamano_bytes = <tamaño real>`. Regresa su `id`.

**12 · `marcar_leida_clienta`** → `{"ok": true}`. Acceso con `p_crear` falso; sin conversación, `{"ok": true}` sin hacer nada. Si no, bloquea y aplica la marca de la clienta con `p_hasta_id`. Si la marca subió y queda un mensaje de la tienda sin leer, encola el aviso del primero como `_chat_registrar_mensaje` (`te_contestamos`, `c.pedido_id`, `'chat:clienta:' || <id>`, `now() + interval '7 days'`, `greatest(now(), <creado_en> + interval '15 minutes')`; revisión de la rama, A1).

**13 · `foto_clienta`** → `{"ok": true, "ruta": text}`. Acceso con `p_crear` falso. La foto debe ser de su conversación y estar mandada (`mensaje_id` no nulo) o ser suya, pendiente y confirmada (`subida_por = 'clienta'` y `sha256` no nulo). Si no, `SIN_ACCESO`.

**Reglas comunes de las nueve del personal (14 a 22):**
1. `if not public.es_personal('{administradora,auxiliar}') then raise exception 'ROL_INSUFICIENTE'; end if;`
2. La persona que escribe: `(select ua.id from public.usuarios_admin ua where ua.auth_user_id = (select auth.uid()) and ua.activo limit 1)`.
3. Con la tienda apagada (la misma lectura de la clienta), `raise exception 'CHAT_NO_DISPONIBLE'` en 16, 17, 20 y 21. Las demás funcionan siempre.
4. Los errores van con `raise exception 'CODIGO'`.

**14 · `bandeja_mensajes_panel`** → `{"total": integer, "filas": [{"id", "nombre": text|null, "invitada": boolean, "pedido_numero": text|null, "extracto": text, "fotos": integer, "ultimo_autor", "ultimo_mensaje_en", "esperando_desde": timestamptz|null, "sin_leer": boolean, "estado"}]}`.
- Solo conversaciones con `ultimo_mensaje_en is not null`. `p_filtro`: `'sin_contestar'` (`esperando_desde is not null`), `'resueltas'` (`estado = 'resuelta'`) o `'todas'`; cualquier otro valor, o nulo, vale `'todas'`.
- `total` cuenta las filas con el filtro y la búsqueda, sin la página.
- Orden:
  - `'sin_contestar'`: `esperando_desde, id`;
  - `'todas'`: `(esperando_desde is null), esperando_desde, ultimo_mensaje_en desc, id`;
  - `'resueltas'`: `ultimo_mensaje_en desc, id`.
- Página: 25 filas, `offset (greatest(coalesce(p_pagina, 1), 1) - 1) * 25`.
- `nombre`: de cuenta, `nullif(btrim(clientes.nombre), '')`; de invitada, `nullif(btrim(pedidos.direccion_envio->>'nombre_destinatario'), '')`. `invitada`: `pedido_id is not null`.
- `pedido_numero`: de invitada, su pedido; de cuenta, el del último mensaje marcado (el de `id` mayor con `pedido_id` no nulo), o nulo.
- `extracto`: `left(<texto del último mensaje>, 80)`, `''` si es solo de fotos. `fotos`: cuántas tiene el último mensaje. `sin_leer`: `tienda_sin_leer_desde is not null`.
- `p_q` (con `btrim` y vacío = sin búsqueda): normaliza en línea como `buscar_pedidos_panel` (`lower`, `extensions.unaccent('extensions.unaccent', …)` y lo que no es letra ni dígito a espacio), contra el nombre y el correo (`clientes.email` o `pedidos.email`). Si `p_q` cumple `^(SK-?|#)?[0-9]+$` (en mayúsculas y sin espacios), busca además por número, con la regla de `_acceso_pedido`: la conversación de esa invitada o la de la cuenta dueña de ese pedido. La comparación se copia de `buscar_pedidos_panel` (0051 §1), sin llamarla.

**15 · `conversacion_panel`** → `{"conversacion": {"id", "estado", "resuelta_en", "resuelta_por_nombre": text|null, "creada_en", "ultimo_mensaje_en", "ultimo_autor", "esperando_desde", "sin_leer": boolean, "tienda_leyo_hasta": bigint, "fotos_usadas": integer}, "clienta": {"nombre": text|null, "email": text|null, "telefono": text|null, "cliente_id": uuid|null, "invitada": boolean}, "pedidos": [{"id", "numero", "estado", "creado_en"}], "mensajes": [{"id", "autor", "personal_nombre": text|null, "texto", "creado_en", "pedido_id": uuid|null, "pedido_numero": text|null, "fotos": [uuid]}], "hay_anteriores": boolean}`.
- Si no existe, `raise exception 'CHAT_NO_EXISTE'`. No marca leído.
- `clienta`: de cuenta, `clientes.nombre`, `email` y `telefono`; de invitada, el nombre de quien recibe, `pedidos.email` y `pedidos.telefono`.
- `pedidos`: de cuenta, los 10 más recientes de su `cliente_id` sin `eliminado_en`, del más nuevo al más viejo; de invitada, el suyo.
- `personal_nombre` y `resuelta_por_nombre`: `usuarios_admin.nombre`.
- Páginas: la misma regla de `mensajes_clienta`, con `p_desde_id` y `p_antes_id`.

**16 · `enviar_mensaje_panel`** → el `id` del mensaje.
- Revisa la tienda apagada, después la conversación (`CHAT_NO_EXISTE`) y después el pedido: con `p_pedido_id`, de cuenta debe tener `cliente_id` = el de la conversación y `eliminado_en is null`; de invitada, debe ser el suyo. Si no, `CHAT_PEDIDO_AJENO`.
- `_chat_registrar_mensaje(p_conversacion_id, 'tienda', <persona>, null, p_pedido_id, p_texto, p_fotos, p_visto_hasta)`. Si regresa `ok` falso, `raise exception` con su `error`.

**17 · `abrir_conversacion_panel`** → el `id` de la conversación.
- Con `p_pedido_id`: si no existe o tiene `eliminado_en`, `PEDIDO_INEXISTENTE`.
  - De cuenta: si `p_cliente_id` llega y no es el dueño, `CHAT_PEDIDO_AJENO`; si no, la de su cuenta.
  - De invitada: si `p_cliente_id` llega, `CHAT_PEDIDO_AJENO`; si no, la del pedido.
- Solo con `p_cliente_id`: si no existe en `clientes`, `CHAT_NO_EXISTE`; si existe, la de la cuenta.
- Sin los dos, `CHAT_NO_EXISTE`.
- Si no existe, la crea con `_chat_crear_conversacion`.

**18 · `marcar_leida_panel`**: si la conversación no existe, no hace nada. Si existe, bloquea y aplica la marca de la tienda con `p_hasta_id`. Si la marca subió y queda un mensaje de la clienta sin leer, encola el aviso del primero (`tienda_mensaje_nuevo`, `coalesce(c.pedido_id, <pedido_id del mensaje>)`, `'chat:tienda:' || <id>`, `now() + interval '7 days'`, `greatest(now(), <creado_en> + interval '15 minutes')`; revisión de la rama, A1).

**19 · `resolver_conversacion_panel`**: si no existe, `CHAT_NO_EXISTE`; ya resuelta, no cambia nada. Si no, `estado = 'resuelta'`, `resuelta_en = now()`, `resuelta_por = <persona>` y `esperando_desde = null`.

**20 · `autorizar_foto_panel`** → la ruta. Revisa la tienda apagada, después `p_mime` y `p_tamano` (`CHAT_FOTO_INVALIDA`), después bloquea la conversación (`CHAT_NO_EXISTE`) y después el tope de 50 (`CHAT_FOTOS_TOPE`). Sin cuota diaria. Inserta como la de la clienta, con `subida_por = 'tienda'` y `personal_id` = la persona.

**21 · `registrar_foto_panel`** → el `id` de la foto. Como la 11, con `subida_por = 'tienda'`, sin acceso de clienta y con `raise`: `CHAT_FOTO_INVALIDA` (sha256) → `CHAT_FOTO_VENCIDA` (sin la autorizada) → `CHAT_FOTO_INVALIDA` (el objeto).

**22 · `mensajes_de_pedido_panel`** → `{"conversacion_id": uuid|null, "mensajes": [{"id", "autor", "personal_nombre": text|null, "texto", "creado_en", "fotos": integer}]}`.
- Pedido de cuenta: la conversación de su cuenta y los mensajes marcados con ese pedido. De invitada: todos los de su conversación.
- Del más nuevo al más viejo, `limit least(greatest(coalesce(p_limite, 5), 1), 20)`.
- Si el pedido o la conversación no existen, `{"conversacion_id": null, "mensajes": []}`.

**23 · `fotos_mensajes_por_borrar`** → `{"rutas": [text], "alerta": text|null}`. Gemela de `subidas_huerfanas` (`0036:4448-4476`):
- `perform public._solo_servidor();`
- Rutas: los objetos de `storage.objects` con `bucket_id = 'mensajes'` y `created_at < now() - interval '24 hours'`, sin fila en `mensajes_fotos` con `ruta = o.name`, ordenados por `name`.
- Si son más que `coalesce(p_tope, 1000)`: `{"rutas": [], "alerta": format('Hay %s fotos de mensajes sin fila en mensajes/ (tope %s): revísalas antes de borrar.', <cuántas>, <tope>)}`. Si no, `{"rutas": [...], "alerta": null}`.

### 5.4 Las cuatro que la 0053 redefine

Comprobado el 2026-12-28 en la base local (en la 0052). Las cuatro son de `postgres`, sin sobrecargas, con `search_path=""`, plpgsql y `strict=false`.

| Función | Última versión | md5 crudo (`md5(prosrc)`) | md5 sin espacios (`md5(regexp_replace(prosrc, '[ \t\n\r]+', '', 'g'))`) | Atributos de hoy | Permisos de hoy |
|---|---|---|---|---|---|
| `mantenimiento_diario()` | `0046_checkout_precios_saldo.sql:1026-1090` | `8ba4aedf95b9f474779bd391948f4d3c` | `e2e83a3b5ef061e34780c5274ede49d3` | definer volatile, `devuelve=jsonb`, sin argumentos | nadie |
| `tareas_hoy()` | `0051_buscador_panel.sql:356-666` | `cbc2fd2f26a5c01cc76e0f0d350ef5ae` | `6102b5d2ad183b1e9c734ddd07b33df4` | definer stable, `devuelve=jsonb`, sin argumentos | `authenticated` y `service_role` |
| `_premisa_aviso(avisos)` | `0039_avisame.sql:227-243` | `ea733be4cbc4f80b3bd3be7b4f940edb` | `71de5b6d6e43ef6949cae24dd72c83eb` | definer stable, `devuelve=boolean`, `argumentos=p_aviso avisos` | nadie |
| `_render_aviso(avisos)` | `0039_avisame.sql:245-288` | `5c549105940d30c1104bbb980ab24d0a` | `9287fed1c912a7884601615492487cd3` | definer stable, `devuelve=jsonb`, `argumentos=p_aviso avisos` | nadie |

- La 0053 las redefine con los mismos atributos y los mismos permisos (G1 y G5).
- El md5 crudo es el que sale hoy de la base. El sin espacios es el `.esperado` de la previa c de §0053 (P2·T7).
- `reversa-0053.sql` las devuelve con el cuerpo literal de esas últimas versiones y comprueba su md5 crudo.

**`tareas_hoy` (P2·T4).** Dos cambios sobre la de la 0051 (D8):
1. **`permisos`.** `mensajes_sin_contestar` va en el orden 2, con `'{administradora,auxiliar}'`, y las de hoy del 2 al 23 pasan al 3 a 24, sin cambiar su clave ni sus roles. Queda: `(1, 'comprobantes', …)`, `(2, 'mensajes_sin_contestar', '{administradora,auxiliar}')`, `(3, 'pagos_tardios', …)` … `(24, 'stock_bajo', '{administradora,almacen}')`.
2. **`filas`** suma, después de la rama de `comprobantes`, la de diseño 11, literal.

**`mantenimiento_diario` (P2·T3).** El bloque del chat de diseño 12, literal, **al principio** del cuerpo. Su `jsonb` suma, al final y en este orden: `chat_mensajes`, `chat_fotos`, `chat_fotos_pendientes`, `chat_conversaciones`, `chat_vacias` y `chat_recalculadas`, todas `integer`.

### 5.5 Avisos: tipos, premisa y render (P2·T2)

**Los dos tipos nuevos** (5.11 les pone plantilla):

| Tipo | `para` | `pedido_id` del aviso | `datos` al encolar | `clave_idem` | Caduca | `enviar_desde` |
|---|---|---|---|---|---|---|
| `tienda_mensaje_nuevo` | `tienda` | el de la invitada; de cuenta, el marcado en el mensaje o nulo | `{conversacion_id, mensaje_id}` | `chat:tienda:<mensaje_id>` | `now() + 7 días` | `now() + 15 minutos` |
| `te_contestamos` | `clienta` | el de la invitada; de cuenta, nulo | `{conversacion_id, mensaje_id}` | `chat:clienta:<mensaje_id>` | `now() + 7 días` | `now() + 15 minutos` |

**`_premisa_aviso`**: suma al principio la rama del diseño 9, literal. Lo demás queda igual.

**`_render_aviso`**:
- Antes del `if p_aviso.tipo <> 'avisame_disponible' then` de hoy suma la rama del chat. Esa línea pasa a regresar `public._render_aviso_pedido(p_aviso) || jsonb_build_object('con_cuenta', exists (select 1 from public.pedidos pe where pe.id = p_aviso.pedido_id and pe.cliente_id is not null))`, literal del diseño 9.
- La rama del chat (`p_aviso.tipo in ('tienda_mensaje_nuevo', 'te_contestamos')`): sin la conversación de `datos->>'conversacion_id'`, regresa `null`. Si existe, regresa, con estas llaves y nada más:

| Llave | Valor |
|---|---|
| `v` | `1` |
| `tipo` | `p_aviso.tipo` |
| `para` | `to_jsonb(<text[]>)`. Para la tienda, la regla de `_render_aviso_pedido` (`0049_preventas_avisame.sql:1739-1747`): `avisos.correos_tienda` y, si está vacío, las administradoras activas con correo, por `email`. Para la clienta: de cuenta, `clientes.email`; de invitada, `pedidos.email` (con `array_remove(…, null)`). |
| `tienda` | `{nombre: coalesce(v_proveedor->>'nombre_comercial', 'Saskesita'), horario: public._config('horario_atencion')->>'texto', whatsapp: null, correo: coalesce(v_proveedor->>'correo', v_contacto->>'email')}`, como la rama de «Avísame» |
| `proveedor` | `v_proveedor` |
| `datos` | `p_aviso.datos \|\| jsonb_build_object('nombre', <nombre>, 'pedido_numero', <número del pedido del aviso o nulo>, 'ruta', <ruta>, 'tienda_primero', <booleano>)` |
| `pedido` | `{id, numero}` del pedido del aviso; nulo si no tiene |
| `con_cuenta` | `cliente_id` de la conversación no nulo |
| `terminos_vigentes`, `pago`, `datos_bancarios`, `preventa`, `devolucion`, `saldo`, `tiempos_entrega` | `null` |
| `renglones`, `compensaciones` | `[]` |

- `nombre`: de cuenta, `nullif(btrim(clientes.nombre), '')`; de invitada, `nullif(btrim(pedidos.direccion_envio->>'nombre_destinatario'), '')`.
- `ruta`: para la tienda, `'/panel/mensajes/' || <conversacion_id>`; para la clienta de cuenta, `'/cuenta/mensajes'`; para la invitada, nulo (su botón sale del enlace, 5.11).
- `tienda_primero`: en `te_contestamos`, verdadero si no hay ningún mensaje de la clienta en esa conversación con `id <` el `mensaje_id` del aviso; en `tienda_mensaje_nuevo`, falso.
- Nunca lleva el texto ni las fotos.

### 5.6 La 0054 (P6)

**Archivo:** `saskesita/supabase/migrations/0054_constancia_chat.sql`. Cabecera como la de 5.1 («Saskesita · 0054 · El mensaje como constancia»), el mismo `begin` y los mismos `set local`, y al final `notify pgrst, 'reload schema';` y `commit;`. Marcas de sección, literal:
- `-- ── §1 · devoluciones.mensaje_id y sus CHECK`
- `-- ── §2 · Internas de la constancia`
- `-- ── §3 · mensajes_para_constancia_panel`
- `-- ── §4 · Las cinco funciones`
- `-- ── Cierre`

**Guarda**, literal (P6·T1):
```sql
do $$ begin
  -- Guarda de cadena (R2): lo que dejó la 0053.
  if to_regclass('public.conversaciones') is null
     or to_regclass('public.mensajes') is null
     or to_regclass('public.mensajes_fotos') is null
     or to_regprocedure('public.mensajes_de_pedido_panel(uuid,integer)') is null then
    raise exception 'Falta la 0053 (chat): aplícala antes';
  end if;
  -- Lo que usan los cuerpos sin redefinir.
  if to_regprocedure('public._bloquear_pedido(uuid)') is null
     or to_regprocedure('public._cancelacion_clienta(uuid,timestamptz,uuid[],jsonb)') is null
     or to_regprocedure('public._cancelacion_ya_hecha(uuid,uuid[])') is null
     or to_regprocedure('public._crear_cargo_envio_extra(uuid)') is null
     or to_regprocedure('public._devolver_hasta(timestamptz)') is null
     or to_regprocedure('public.aprobar_revision(uuid,uuid[],numeric,text,text,date)') is null then
    raise exception 'GUARDA_0054: falta _bloquear_pedido, _cancelacion_clienta, _cancelacion_ya_hecha, _crear_cargo_envio_extra, _devolver_hasta o aprobar_revision';
  end if;
  -- Las cinco que la 0054 redefine: que sean las de la cadena (contenido, no huella).
  if position('v_pv_viva' in coalesce((select p.prosrc from pg_proc p
       where p.oid = to_regprocedure('public.cancelar_pedido_panel(uuid,text,text,jsonb,text)')), '')) = 0
     or position('SALDO_INCOMPLETO_SOLO_PREVENTA' in coalesce((select p.prosrc from pg_proc p
       where p.oid = to_regprocedure('public.cancelar_solo_preventa_panel(uuid,text,timestamptz,boolean,text,numeric,text,date)')), '')) = 0
     or position('AVISO_ANTERIOR_AL_PEDIDO' in coalesce((select p.prosrc from pg_proc p
       where p.oid = to_regprocedure('public.cancelar_por_clienta_panel(uuid,text,timestamptz,boolean,text,uuid[])')), '')) = 0
     or position('coalesce(p_avisado_en, now())' in coalesce((select p.prosrc from pg_proc p
       where p.oid = to_regprocedure('public.enviar_existencia_mixto(uuid,text,timestamptz,text)')), '')) = 0
     or position('ya_existia' in coalesce((select p.prosrc from pg_proc p
       where p.oid = to_regprocedure('public.registrar_devolucion_panel(uuid,text,text,timestamptz,uuid[],text)')), '')) = 0 then
    raise exception 'GUARDA_0054: alguna de las cinco funciones de dinero no es la de la cadena (0048 y 0049)';
  end if;
end $$;
```

**§1 a §3 (P6·T1)**: literal del diseño 17.5 (§1, §2 y §3), con estos permisos: `_mensajes_constancia(uuid)` y `_constancia_chat(uuid,text)`, nadie; `mensajes_para_constancia_panel(uuid,integer)`, `authenticated`.

| Firma | Regresa | Atributos |
|---|---|---|
| `public._mensajes_constancia(uuid)` | `setof public.mensajes` | definer, stable, sql |
| `public._constancia_chat(uuid,text)` | `record` (`out mensaje_id bigint, out creado_en timestamptz`) | definer, stable, sql |
| `public.mensajes_para_constancia_panel(uuid,integer)` | `jsonb`: un arreglo `[{"id": bigint, "conversacion_id": uuid, "creado_en": timestamptz, "texto": text, "sobre_este_pedido": boolean, "fotos": integer}]`, del más nuevo al más viejo; `p_limite` default 20, entre 1 y 50; `ROL_INSUFICIENTE` para quien no es administradora ni auxiliar | definer, stable, plpgsql |

**§4 (P6·T2)**: las cinco, con la misma firma, desde su cuerpo de hoy (G1), con los cambios de diseño 17.5 §4 marcados `-- 0054:`. Mismos permisos de hoy: `anon` no, `authenticated` sí, `service_role` sí.

| Función | md5 crudo de hoy | md5 sin espacios | Atributos de hoy |
|---|---|---|---|
| `cancelar_pedido_panel(uuid,text,text,jsonb,text)` | `baf429901d27ce3b5f27eac218d706f9` | `9583d221807ba0f288e5b0b86502cf9b` | definer volatile plpgsql, `devuelve=jsonb` |
| `cancelar_solo_preventa_panel(uuid,text,timestamptz,boolean,text,numeric,text,date)` | `2948e30383f62915bf4b82fbd408b658` | `4512a74a47fad3eff620fde636c18720` | ídem |
| `cancelar_por_clienta_panel(uuid,text,timestamptz,boolean,text,uuid[])` | `cbefb689d9f067ba25fc30765ca144c5` | `c61dc7454c45d07871a436106f957beb` | ídem |
| `enviar_existencia_mixto(uuid,text,timestamptz,text)` | `cb0a42208a0d8b71820e4a419511c673` | `8d28623b8d0c7415e5ebc2a2e7b2c8d9` | ídem |
| `registrar_devolucion_panel(uuid,text,text,timestamptz,uuid[],text)` | `12e485939137b8c44c2493e70060897b` | `47d823b12337848454409a6b8a327455` | ídem |

- El medio viaja en el argumento de hoy: `p_origen = 'chat:<id>'` y, en `cancelar_pedido_panel`, `p_constancia.medio = 'chat:<id>'` (diseño 17.2). El formato es `^chat:[1-9][0-9]{0,17}$`.
- Códigos: `CONSTANCIA_CHAT_INVALIDA` y `REEMBOLSO_POR_MENSAJE` (5.7).
- La constancia que se guarda: la tabla «Con mensaje» del diseño 17.3, con esas llaves.
- `cancelar_por_clienta_panel` suma la fila `CANCELAR_POR_CLIENTA` de la bitácora (diseño 17.5), una sola vez.

### 5.7 Códigos de error

**Los 15 nuevos**, con su texto literal (diseño 7.6). Cada uno lo agrega la tarea que lo lanza por primera vez (G17):

| Código | Texto | Tarea |
|---|---|---|
| `MENSAJE_INMUTABLE` | `"Los mensajes no se pueden cambiar."` | P1·T1 |
| `CHAT_ESPERA` | `"Espera unos minutos antes de mandar otro mensaje."` | P1·T2 |
| `CHAT_MENSAJE_VACIO` | `"Escribe un mensaje o agrega una foto."` | P1·T2 |
| `CHAT_TEXTO_LARGO` | `"Tu mensaje pasa de 2,000 caracteres. Acórtalo o mándalo en dos partes."` | P1·T2 |
| `CHAT_FOTOS_MAXIMO` | `"Puedes mandar hasta 3 fotos por mensaje."` | P1·T2 |
| `CHAT_FOTO_VENCIDA` | `"No pudimos adjuntar tus fotos. Quítalas y vuelve a agregarlas."` | P1·T2 |
| `CHAT_NO_EXISTE` | `"Esa conversación ya no existe. Recarga la página."` | P1·T2 |
| `CHAT_EN_TU_CUENTA` | `"Este pedido es de una cuenta: escríbenos desde Mi cuenta → Mensajes."` | P1·T2 |
| `CHAT_FOTOS_TOPE` | `"Esta conversación ya tiene 50 fotos, el máximo. Puedes seguir escribiendo."` | P1·T3 |
| `CHAT_FOTO_INVALIDA` | `"Esa foto no se pudo leer. Prueba con otra o con una captura de pantalla."` | P1·T3 |
| `CHAT_CUOTA_DIARIA` | `"Por ahora no podemos recibir más fotos. Manda tu mensaje sin foto o inténtalo más tarde."` | P1·T3 |
| `CHAT_PEDIDO_AJENO` | `"Ese pedido no es de esta cuenta."` | P1·T3 |
| `CHAT_NO_DISPONIBLE` | `"Los mensajes todavía no están disponibles. Escríbenos por WhatsApp."` | P1·T3 |
| `CONSTANCIA_CHAT_INVALIDA` | `"Elige un mensaje que la clienta haya escrito sobre este pedido, después de comprarlo."` | P6·T2 |
| `REEMBOLSO_POR_MENSAJE` | `"Con un mensaje de la tienda web no se registra su cuenta: elige «Ofrecerle elegir» y ella pone su CLABE en «Mi pedido», con un código a su correo."` | P6·T2 |

Se reutilizan, sin cambiarlos: `SIN_ACCESO`, `ROL_INSUFICIENTE`, `DEMASIADOS_INTENTOS` y `PEDIDO_INEXISTENTE`. Para un error que no es de negocio, las acciones usan `codigo: "ERROR_DESCONOCIDO"` con el texto genérico (`mensajeDeError(null)`), como `fallo("ERROR_DESCONOCIDO")` del panel.

**Dónde van:**
- `src/lib/errores/codigos.ts`: al final de `MENSAJES`, inmediatamente antes de la línea `} as const satisfies Record<string, string>;`.
  - P1·T1 escribe primero la línea de comentario `  // Chat (0053): diseño 7.6.` y debajo su código. P1·T2 y P1·T3 agregan los suyos debajo de los anteriores, siempre antes de esa línea de cierre.
  - P6·T2 escribe `  // Constancia por mensaje (0054): diseño 7.6 y 17.` y sus dos códigos.
  - Formato de las entradas de alrededor: una línea; si pasa de 110 columnas, la clave en una línea y el texto en la siguiente, con cuatro espacios.
- `tests/unit/errores-codigos.test.ts`: cada tarea agrega sus códigos en un renglón nuevo, `  "CODIGO", "CODIGO",`, inmediatamente antes de la línea `];` que cierra `DEL_CONTRATO` (la primera `];` después de `const DEL_CONTRATO = [`).

**Los cuatro textos que cambian** (P3·T8, diseño 13.2). Se cambia la línea del texto, literal:

| Código | Línea de hoy | Línea nueva |
|---|---|---|
| `LIMITE_COMPROBANTES` | `    "Ya no puedes subir más comprobantes desde el sitio. Escríbenos por WhatsApp.",` | `    "Ya no puedes subir más comprobantes desde el sitio. Escríbenos y lo resolvemos contigo.",` |
| `CUOTA_DIARIA` | `    "Por ahora no podemos recibir archivos; envíanos tu comprobante por WhatsApp.",` | `    "Por ahora no podemos recibir archivos. Escríbenos y lo resolvemos contigo.",` |
| `SOLO_PREVENTA_CANCELABLE` | `    "En línea puedes cancelar todo el pedido o solo la preventa. Para otras piezas, escríbenos por WhatsApp.",` | `    "En línea puedes cancelar todo el pedido o solo la preventa. Para otras piezas, escríbenos.",` |
| `FUERA_DE_PLAZO` | `  FUERA_DE_PLAZO: "El plazo para hacer esto ya terminó. Escríbenos por WhatsApp.",` | `  FUERA_DE_PLAZO: "El plazo para hacer esto ya terminó. Escríbenos y lo revisamos.",` |

### 5.8 Tipos de la base y módulos de TypeScript

**`src/types/supabase.ts`** (G7). Cada entrada nueva va inmediatamente antes de la línea que **empieza** con el texto de la tabla (seis espacios de sangría), con la forma exacta que da `gen types`. Donde dos tareas usan la misma ancla, la segunda escribe debajo de la primera.

| Lo nuevo | Antes de la línea que empieza con | Tarea |
|---|---|---|
| Tabla `conversaciones` (Row, Insert, Update y Relationships) | `      cuenta_puntos: {` | P1·T1 |
| Tablas `mensajes` y `mensajes_fotos` | `      movimientos_inventario: {` | P1·T1 |
| `_chat_conversacion_clienta`, `_chat_crear_conversacion`, `_chat_fotos_vivas`, `_chat_registrar_mensaje`, `_chat_sin_leer_desde` y `_chat_texto` | `      _clabe_valida:` | P1·T2 |
| `autorizar_foto_clienta`; debajo, `autorizar_foto_panel` (P1·T4) | `      autorizar_subida_comprobante:` | P1·T3 |
| `enviar_mensaje_clienta`; debajo, `enviar_mensaje_panel` (P1·T4) | `      es_admin:` | P1·T3 |
| `foto_clienta`; debajo, `fotos_mensajes_por_borrar` (P2·T1) | `      iniciar_plazo_liquidacion:` | P1·T3 |
| `marcar_leida_clienta`; debajo, `marcar_leida_panel` (P1·T4) | `      marcar_preventa_lista:` | P1·T3 |
| `mensajes_clienta`; debajo, `mensajes_de_pedido_panel` (P1·T4) y `mensajes_para_constancia_panel` (P6·T1) | `      mi_pedido:` | P1·T3 |
| `registrar_foto_clienta`; debajo, `registrar_foto_panel` (P1·T4) | `      registrar_llegada: {` | P1·T3 |
| `abrir_conversacion_panel` | `      adjuntar_comprobante_panel:` | P1·T4 |
| `bandeja_mensajes_panel` | `      buscar_catalogo:` | P1·T4 |
| `conversacion_panel` | `      corregir_correo_pedido:` | P1·T4 |
| `resolver_conversacion_panel` | `      resumen_diario_tienda:` | P1·T4 |
| `_mensajes_constancia` | `      _mi_pedido_cancelacion:` | P6·T1 |
| `_constancia_chat` | `      _consumir_codigo:` | P6·T1 |
| `devoluciones.mensaje_id` | dentro de `      devoluciones: {`, después de cada una de sus tres líneas de `medio_regreso`: `number \| null` en Row y `?: number \| null` en Insert y Update | P6·T1 |

`_mensajes_inmutables` no va (es de disparador). Las cuatro que la 0053 redefine ya están, con la misma firma.

**`src/lib/chat/tipos.ts`.** Lo crea P1·T2 completo, menos `MensajeConstancia`, que P6·T6 agrega al final. Son las formas de 5.3, tal cual llegan de la base (llaves en `snake_case`):
```ts
export type AutorChat = "clienta" | "tienda";
export type EstadoConversacion = "abierta" | "resuelta";
export type FiltroBandeja = "todas" | "sin_contestar" | "resueltas";

/** Resultado de las acciones de la clienta: el código va aparte para que la vista decida qué pintar. */
export type ResultadoChat<T extends object = object> =
  | ({ ok: true } & T)
  | { ok: false; codigo: string; error: string };

/** mensajes_clienta (5.3, 8). */
export interface MensajeClienta {
  id: number;
  autor: AutorChat;
  firma: "Saskesita" | null;
  texto: string;
  creado_en: string;
  pedido_numero: string | null;
  fotos: string[];
}
export interface ConversacionClienta {
  id: string;
  estado: EstadoConversacion;
  sin_leer: number;
  fotos_usadas: number;
  clienta_escribio: boolean;
}
export interface PaginaClienta {
  conversacion: ConversacionClienta | null;
  mensajes: MensajeClienta[];
  hay_anteriores: boolean;
}
/** Lo que lee «Mi pedido»: la página, o que el pedido es de una cuenta (CHAT_EN_TU_CUENTA). */
export type ChatDeMiPedido = PaginaClienta | { enCuenta: true };

/** bandeja_mensajes_panel (5.3, 14). */
export interface FilaBandeja {
  id: string;
  nombre: string | null;
  invitada: boolean;
  pedido_numero: string | null;
  extracto: string;
  fotos: number;
  ultimo_autor: AutorChat;
  ultimo_mensaje_en: string;
  esperando_desde: string | null;
  sin_leer: boolean;
  estado: EstadoConversacion;
}
export interface Bandeja {
  total: number;
  filas: FilaBandeja[];
}

/** conversacion_panel (5.3, 15). */
export interface MensajePanel {
  id: number;
  autor: AutorChat;
  personal_nombre: string | null;
  texto: string;
  creado_en: string;
  pedido_id: string | null;
  pedido_numero: string | null;
  fotos: string[];
}
export interface PedidoDeConversacion {
  id: string;
  numero: string;
  estado: string;
  creado_en: string;
}
export interface ConversacionPanel {
  conversacion: {
    id: string;
    estado: EstadoConversacion;
    resuelta_en: string | null;
    resuelta_por_nombre: string | null;
    creada_en: string;
    ultimo_mensaje_en: string | null;
    ultimo_autor: AutorChat | null;
    esperando_desde: string | null;
    sin_leer: boolean;
    tienda_leyo_hasta: number;
    fotos_usadas: number;
  };
  clienta: {
    nombre: string | null;
    email: string | null;
    telefono: string | null;
    cliente_id: string | null;
    invitada: boolean;
  };
  pedidos: PedidoDeConversacion[];
  mensajes: MensajePanel[];
  hay_anteriores: boolean;
}

/** mensajes_de_pedido_panel (5.3, 22). */
export interface MensajeDePedido {
  id: number;
  autor: AutorChat;
  personal_nombre: string | null;
  texto: string;
  creado_en: string;
  fotos: number;
}
export interface MensajesDePedido {
  conversacion_id: string | null;
  mensajes: MensajeDePedido[];
}
```
P6·T6 agrega al final:
```ts
/** mensajes_para_constancia_panel (5.6). */
export interface MensajeConstancia {
  id: number;
  conversacion_id: string;
  creado_en: string;
  texto: string;
  sobre_este_pedido: boolean;
  fotos: number;
}
```

**`src/lib/chat/reglas.ts`.** Puro: no importa nada de servidor ni de React. Lo usan el navegador, las acciones y las pruebas.
- P1·T2 lo crea con:
  ```ts
  export const MAX_TEXTO = 2000;
  export const MAX_FOTOS_MENSAJE = 3;
  export const MAX_FOTOS_CONVERSACION = 50;
  export const INTERVALO_MS = 10_000;
  /** La forma de la ruta de una foto: la misma del CHECK de mensajes_fotos.ruta. */
  export const RUTA_FOTO = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png|webp)$/;
  export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  // normalizarTextoChat y largoChat: literal del diseño 7.4 (CONTROLES, ORILLA y ORILLAS incluidas).
  export type ErrorMensaje = "CHAT_TEXTO_LARGO" | "CHAT_FOTOS_MAXIMO" | "CHAT_MENSAJE_VACIO";
  /** Normaliza y revisa en el orden de _chat_registrar_mensaje: largo, fotos y vacío. */
  export function revisarMensaje(texto: string, fotos: number): ErrorMensaje | null;
  ```
- P3·T1 agrega al final:
  ```ts
  /** `fotosPendientes`: las agregadas que no están listas (subiendo o con error). */
  export function puedeEnviar(e: {
    texto: string;
    fotosListas: number;
    fotosPendientes: number;
    enviando: boolean;
  }): boolean;
  export const BORRADORES = {
    comprobante: "Ya subí mi comprobante.",
    cancelar: "Quiero cancelar mi pedido {numero}.",
  } as const;
  export type ClaveBorrador = keyof typeof BORRADORES;
  export function esClaveBorrador(v: unknown): v is ClaveBorrador;
  /** Cambia `{numero}` por el número; sin número, «Quiero cancelar mi pedido.». */
  export function textoBorrador(clave: ClaveBorrador, numero: string | null): string;
  /** Agrega `escribir=<clave>` antes del `#`, con `?` o `&` (diseño 7.4). */
  export function hrefConBorrador(href: string, borrador: ClaveBorrador): string;
  ```
  `puedeEnviar` es verdadero si no está enviando, no hay fotos pendientes, `largoChat(normalizarTextoChat(texto)) <= MAX_TEXTO`, y el texto normalizado tiene al menos un carácter o hay al menos una foto lista.
- P6·T6 agrega al final `export function notaDeMensaje(id: number, texto: string): string;`, con las reglas del diseño 7.4 y 17.4.

**`src/lib/archivos/firma-archivo.ts`** (P3·T2) agrega al final:
```ts
/** Lo que acepta una foto del chat: las imágenes del comprobante, sin PDF (diseño 8). */
export type MimeFotoChat = Exclude<MimeComprobante, "application/pdf">;
export function esMimeFotoChat(m: string): m is MimeFotoChat;
```

**`src/lib/archivos/reducir-foto.ts`** (P3·T2). Sale de `SubirComprobante.tsx` (`const LADO_MAXIMO = 2000;` y `async function reducir(archivo: File): Promise<Blob> {`), que la importa de aquí:
```ts
export const LADO_MAXIMO = 2000;
/** El comprobante, como hoy: reduce si pasa de 2000 px y se queda con la más chica; si no puede leerla, la deja igual. */
export function reducir(archivo: File): Promise<Blob>;
/** El chat: siempre la vuelve a dibujar (lado máximo 2000 px) y la guarda en JPEG 0.85, sin metadatos.
 *  `null` si el navegador no la puede abrir (HEIC) o codificar: la caja muestra CHAT_FOTO_INVALIDA. */
export function reducir(archivo: File, opciones: { siempre: true }): Promise<Blob | null>;
```

**`src/lib/chat/fotos-servidor.ts`** (P3·T2), con `import "server-only";`:
```ts
export type FotoRevisada = { ok: true; sha256: string; mime: MimeFotoChat; tamano: number } | { ok: false };
/**
 * Baja `ruta` del depósito `mensajes` con el service role y revisa el tamaño (1 a TAMANO_MAXIMO), el tipo
 * (el de la extensión, con MIME_POR_EXTENSION) y la firma de los bytes (firmaCoincide). Si no pasa, borra el
 * archivo y regresa { ok: false }. Si pasa, regresa su sha256 en hexadecimal.
 */
export async function revisarFotoSubida(admin: SupabaseClient, ruta: string): Promise<FotoRevisada>;
```

**`src/lib/datos/acciones-chat.ts`** (P3·T3), `"use server"`, con el service role y la forma de `acciones-mi-pedido.ts`:
```ts
export async function leerMensajesAction(e: {
  numero: string | null;
  desdeId?: number;
  antesId?: number;
}): Promise<ResultadoChat<{ pagina: PaginaClienta }>>;
export async function enviarMensajeAction(e: {
  numero: string | null;
  pedido: string | null;
  texto: string;
  fotos: string[];
  vistoHasta: number;
}): Promise<ResultadoChat<{ mensajeId: number }>>;
export async function prepararFotoAction(e: {
  numero: string | null;
  mime: string;
  tamano: number;
}): Promise<ResultadoChat<{ ruta: string; token: string }>>;
export async function confirmarFotoAction(e: {
  numero: string | null;
  ruta: string;
}): Promise<ResultadoChat<{ fotoId: string }>>;
export async function marcarLeidaAction(e: { numero: string | null; hastaId: number }): Promise<ResultadoChat>;
```
Reglas, en este orden:
1. `await exigirMismoOrigen()` primero. Su `ORIGEN_INVALIDO` no se atrapa.
2. Límites por IP:
   - `enviarMensajeAction`: `limitePorIp("chat", 40, 600)`; si da falso, `CHAT_ESPERA`;
   - `prepararFotoAction`: `limitePorIp("chat_foto", 30, 600)`; si da falso, `DEMASIADOS_INTENTOS`;
   - `confirmarFotoAction`: `limitePorIp("chat_confirmar", 30, 600)`; si da falso, `DEMASIADOS_INTENTOS`. Contador propio, para no partir las 30 de `chat_foto`: cada confirmación baja hasta 5 MB del depósito antes de que la base revise el acceso (revisión final de P3, F2);
   - leer y marcar no llevan límite (diseño 10).
3. Argumentos, sin llamar a la base:
   - más de 3 fotos, `CHAT_FOTOS_MAXIMO`; una foto sin forma de `UUID`, `CHAT_FOTO_VENCIDA`;
   - `mime` que no pasa `esMimeFotoChat`, o `tamano` que no es entero de 1 a `TAMANO_MAXIMO`, `CHAT_FOTO_INVALIDA`;
   - `ruta` que no pasa `RUTA_FOTO`, `CHAT_FOTO_VENCIDA`;
   - `vistoHasta` y `hastaId` que no son enteros seguros ≥ 0 valen 0; `desdeId` y `antesId` que no son enteros seguros > 0 no se mandan.
4. Acceso: `{ p_numero: numero, p_token: numero ? await leerTokenPedido(numero) : null, p_auth_uid: usuario?.id ?? null }`, con `obtenerUsuario()`. Con `numero` nulo y sin sesión, `SIN_ACCESO` sin llamar a la base.
5. RPC con nombre literal (G25):
   - `leerMensajesAction` → `mensajes_clienta`, con `p_desde_id` y `p_antes_id`;
   - `enviarMensajeAction` → `enviar_mensaje_clienta`, con `p_pedido_numero: pedido`, `p_texto: normalizarTextoChat(texto)` (el vacío no se rechaza), `p_fotos` y `p_visto_hasta`;
   - `prepararFotoAction` → `autorizar_foto_clienta`, con `p_mime` y `p_tamano`. Con la `ruta` que regresa, `createSignedUploadUrl(ruta, { upsert: false })` en el depósito `mensajes`. Si la firma falla, Sentry `chat.foto.firma` y `ERROR_DESCONOCIDO`;
   - `confirmarFotoAction`: primero `revisarFotoSubida(admin, ruta)`; si no pasa, `CHAT_FOTO_INVALIDA`. Si pasa, `registrar_foto_clienta` con `p_ruta` y `p_sha256` → `{ fotoId: foto_id }`. La base revisa que la foto sea de su conversación;
   - `marcarLeidaAction` → `marcar_leida_clienta`, con `p_hasta_id`.
6. Errores:
   - `{ ok: false, error }` de la base da `{ ok: false, codigo: error, error: mensajeDeError(error) }`;
   - un error de PostgREST se lee con `codigoDe(message)`;
   - sin código conocido, Sentry `chat.<nombre de la función>` y `ERROR_DESCONOCIDO`.
7. Sin `after()`, `updateTag` ni `revalidateTag` (G16). No manda avisos: los manda la bandeja a los 15 minutos.

**`src/lib/chat/leer.ts`**, con `import "server-only";`:
```ts
// P3·T3: con el service role y el acceso de la regla 4 de arriba, sin p_desde_id ni p_antes_id (los 50 más nuevos).
export async function leerChatClienta(numero: string | null): Promise<ChatDeMiPedido | null>;
// P4·T2: con la sesión (createClient()).
export async function leerBandeja(filtro: FiltroBandeja, q: string | null, pagina: number): Promise<Bandeja | null>;
export async function leerConversacionPanel(id: string): Promise<ConversacionPanel | null>;
export async function mensajesDePedidoPanel(pedidoId: string): Promise<MensajesDePedido | null>;
// P6·T6: con la sesión.
export async function mensajesParaConstancia(pedidoId: string): Promise<MensajeConstancia[]>;
```
- `leerChatClienta`: `CHAT_EN_TU_CUENTA` da `{ enCuenta: true }`. Cualquier otro error da `null`; si no es de negocio, avisa a Sentry. Con `numero` nulo y sin sesión, `null`.
- `leerBandeja` llama `bandeja_mensajes_panel` con `p_filtro`, `p_q` y `p_pagina`. `leerConversacionPanel` llama `conversacion_panel` solo con `p_id` (`CHAT_NO_EXISTE` da `null`). `mensajesDePedidoPanel` llama `mensajes_de_pedido_panel` con `p_limite: 5`. Un error da `null` y avisa a Sentry (`chat.panel.<función>`), salvo `CHAT_NO_EXISTE`.
- `mensajesParaConstancia` llama `mensajes_para_constancia_panel` con `p_limite: 20`. Un error, también sin la 0054, da `[]` y avisa a Sentry (diseño 17.6).

**`src/lib/datos/acciones-chat-panel.ts`** (P4·T2), `"use server"`, con la sesión y `resolverRpc`, `fallo` y `esPersonal` de `resultado-panel.ts`:
```ts
export async function leerConversacionPanelAction(e: {
  id: string;
  desdeId?: number;
  antesId?: number;
}): Promise<ResultadoPanel<ConversacionPanel>>;
export async function enviarMensajePanelAction(e: {
  conversacionId: string;
  pedidoId: string | null;
  texto: string;
  fotos: string[];
  vistoHasta: number;
}): Promise<ResultadoPanel<{ mensajeId: number }>>;
export async function abrirConversacionAction(e: {
  clienteId: string | null;
  pedidoId: string | null;
}): Promise<ResultadoPanel<{ id: string }>>;
export async function marcarLeidaPanelAction(e: { conversacionId: string; hastaId: number }): Promise<ResultadoPanel<null>>;
export async function resolverConversacionAction(conversacionId: string): Promise<ResultadoPanel<null>>;
export async function prepararFotoPanelAction(e: {
  conversacionId: string;
  mime: string;
  tamano: number;
}): Promise<ResultadoPanel<{ ruta: string; token: string }>>;
export async function confirmarFotoPanelAction(e: {
  conversacionId: string;
  ruta: string;
}): Promise<ResultadoPanel<{ fotoId: string }>>;
// P6·T6:
export async function mensajesParaConstanciaAction(pedidoId: string): Promise<ResultadoPanel<{ mensajes: MensajeConstancia[] }>>;
```
- Cada una empieza con `await exigirMismoOrigen()`, como `prepararComprobanteReembolsoAction`.
- Revisa los argumentos sin llamar a la base:
  - un id de conversación sin forma de `UUID`, `CHAT_NO_EXISTE`; uno de pedido o de clienta, `PEDIDO_INEXISTENTE`;
  - fotos, `mime`, `tamano` y `ruta`: las reglas de la clienta (3 de arriba);
  - en `confirmarFotoPanelAction`, además, la `ruta` debe empezar con `<conversacionId>/`; si no, `CHAT_FOTO_VENCIDA`.
- `prepararFotoPanelAction` y `confirmarFotoPanelAction` revisan `esPersonal(sesión)` antes de crear el cliente de service role; si no, `ROL_INSUFICIENTE`.
  - `autorizar_foto_panel` y `registrar_foto_panel` se llaman con la **sesión**.
  - El service role solo firma la subida y baja los bytes (`revisarFotoSubida`).
- `enviarMensajePanelAction` manda `p_texto: normalizarTextoChat(texto)`.
- Ninguna redirige (D17). `abrirConversacionAction` regresa el `id`. Las pantallas recargan con `window.location.assign` o con `useAccionPanel().ejecutar` (G23).

### 5.9 Vista, canal, componentes, páginas y rutas

**`src/lib/chat/vista.ts`** (puro). P3·T5 lo crea con `vistaDeClienta`; P4·T4 suma `vistaDePanel` al final (D19):
```ts
export interface MensajeVista {
  id: number;
  /** Del lado de quien mira: la clienta en la tienda web, la tienda en el panel. */
  mio: boolean;
  firma: string;
  texto: string;
  creadoEn: string;
  /** «Sobre el pedido SK-01023»; `href` nulo donde no se enlaza. */
  pedido: { numero: string; href: string | null } | null;
  fotos: string[];
}
export interface PaginaVista {
  conversacionId: string | null;
  mensajes: MensajeVista[];
  hayAnteriores: boolean;
  fotosUsadas: number;
}
/** `numero`: el del enlace; nulo en «Mi cuenta → Mensajes». */
export function vistaDeClienta(p: PaginaClienta, numero: string | null): PaginaVista;
export function vistaDePanel(c: ConversacionPanel): PaginaVista;
```
- `vistaDeClienta`:
  - `mio` si `autor === "clienta"`; `firma` «Tú» o «Saskesita»;
  - `pedido.href`: con `numero` nulo (la cuenta), `/cuenta/pedidos/${encodeURIComponent(pedido_numero)}`; en el enlace, nulo;
  - `fotosUsadas`: `conversacion?.fotos_usadas ?? 0`.
- `vistaDePanel`:
  - `mio` si `autor === "tienda"`;
  - la tienda firma «Saskesita · contestó {personal_nombre}», o «Saskesita» sin nombre;
  - la clienta firma con `clienta.nombre`; sin nombre, «Invitada» si `clienta.invitada` y «Clienta» si no;
  - `pedido.href`: `/panel/pedidos/${pedido_id}`.

**`src/lib/chat/canal.ts`.** Sin `"use server"` ni `server-only`: lo importa `Conversacion`, que es de cliente. Importa las acciones de 5.8 y `vista.ts`. **No** importa `rutaPedido` (`src/lib/acceso/cookie.ts` es `server-only`): arma la ruta él mismo. P3·T5 lo crea así:
```ts
export type ClaveCanal = { lado: "clienta"; numero: string | null };
export type RespuestaCanal<T> = { ok: true; datos: T } | { ok: false; codigo: string; error: string };
export interface CanalChat {
  leer(e: { desdeId?: number; antesId?: number }): Promise<RespuestaCanal<PaginaVista>>;
  /** `pedido`: el número (clienta) o el id (panel) del pedido marcado; nulo, ninguno. */
  enviar(e: {
    pedido: string | null;
    texto: string;
    fotos: string[];
    vistoHasta: number;
  }): Promise<RespuestaCanal<{ mensajeId: number }>>;
  prepararFoto(e: { mime: string; tamano: number }): Promise<RespuestaCanal<{ ruta: string; token: string }>>;
  confirmarFoto(ruta: string): Promise<RespuestaCanal<{ fotoId: string }>>;
  /** Nunca falla a la vista: un error se ignora y la siguiente lectura lo vuelve a intentar. */
  marcarLeida(hastaId: number): Promise<void>;
  urlFoto(fotoId: string): string;
}
export function canalClienta(numero: string | null): CanalChat;
export function canalDe(clave: ClaveCanal): CanalChat {
  return canalClienta(clave.numero);
}
```
- `canalClienta(numero)` llama las cinco acciones de `acciones-chat.ts` con ese `numero`. `leer` convierte con `vistaDeClienta(pagina, numero)`.
- `urlFoto`: con `numero`, `/pedido/${encodeURIComponent(numero)}/mensajes/foto/${id}`; sin él, `/cuenta/mensajes/foto/${id}`.
- P4·T4 cambia dos líneas y suma `canalPanel` al final:
  - `export type ClaveCanal = { lado: "clienta"; numero: string | null };` pasa a `export type ClaveCanal = { lado: "clienta"; numero: string | null } | { lado: "panel"; conversacionId: string };`;
  - `  return canalClienta(clave.numero);` pasa a `  return clave.lado === "panel" ? canalPanel(clave.conversacionId) : canalClienta(clave.numero);`;
  - `export function canalPanel(conversacionId: string): CanalChat`: las acciones de `acciones-chat-panel.ts`, `leer` con `vistaDePanel`, y `urlFoto` `/panel/mensajes/foto/${id}`.

**`src/components/chat/Conversacion.tsx`** (`"use client"`). P3·T5 lo deja completo, con todo lo del panel (D18); P4 solo lo usa:
```ts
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
export function Conversacion(p: PropsConversacion): React.JSX.Element;
```
- Sin mensajes: «Todavía no hay mensajes. ¿En qué te ayudamos?» con `lado: "clienta"`; «Todavía no hay mensajes.» con `lado: "panel"`.
- Solo con `lado: "clienta"` pinta las dos líneas de la caja (comprobante y CLABE, diseño 4.3) y `<AvisoSimplificado contexto="mensajes" />`.
- Lee cada 10 s (`INTERVALO_MS`) con la pestaña visible y al volver a ella; marca leído hasta el último mensaje que mostró; «Ver mensajes anteriores» lee con `antesId`. Nunca recarga la página (G23).
- Sube las fotos con `reducir(archivo, { siempre: true })`, `canal.prepararFoto`, `import("@/lib/supabase/client")` dinámico, `uploadToSignedUrl(ruta, token, blob, { contentType: "image/jpeg" })` y `canal.confirmarFoto`. El `mime` y el `tamano` que manda son los del `blob` reducido.
- `Burbuja`, `CajaMensaje` y `VisorFoto` son de la parte 3: sus props las decide P3·T5 y solo las usa `Conversacion`.

**`src/components/chat/SeccionMensajesPedido.tsx`** (P3·T6):
```ts
/** La sección id="mensajes" «Mensajes con la tienda» de «Mi pedido» (enlace). */
export function SeccionMensajesPedido(p: {
  numero: string;
  chat: ChatDeMiPedido;
  borrador: string | null;
  horario: string | null;
}): React.JSX.Element;
/** «Saskesita te contestó · Leer» (o «Saskesita te escribió · Leer» si `clienta_escribio` es falso), a #mensajes. Nulo sin nada por leer. */
export function AvisoMensajesPedido(p: { pagina: PaginaClienta }): React.JSX.Element | null;
```
- Con `{ enCuenta: true }`, la sección dice «Este pedido es de una cuenta. Escríbenos desde Mi cuenta → Mensajes», con el enlace `/cuenta/mensajes?pedido=${encodeURIComponent(numero)}`.
- El aviso sale si `pagina.conversacion?.sin_leer` es mayor que 0.

**`VistaMiPedido`** (P3·T6) suma dos props opcionales, `chat?: ChatDeMiPedido | null` y `borrador?: string | null`. `ctx.chat` (la prop nueva de `ContextoMiPedido`, `chat?: { href: string } | null`) se arma así:
- con `config.pedidoConfiableActivo` falso: `null`;
- `contexto="cuenta"`: ``{ href: `/cuenta/mensajes?pedido=${encodeURIComponent(mi.numero)}` }``;
- `contexto="enlace"`: con `chat` nulo, `null` (la lectura falló: «Mi pedido» se queda con WhatsApp); con `{ enCuenta: true }`, el `href` de la cuenta; si no, ``{ href: `/pedido/${encodeURIComponent(mi.numero)}#mensajes` }``. El enlace se arma en línea, sin `rutaPedido`: `src/lib/acceso/cookie.ts` importa `server-only`, y las pruebas unitarias que pintan `VistaMiPedido` dejarían de cargar (corregido el 2026-12-29).

Dónde va cada cosa (anclas de la sección 6):
- `<AvisoMensajesPedido>`, solo en el enlace y con la página, inmediatamente después de la línea `    <div className={contexto === "enlace" ? "mx-auto max-w-[820px] px-4 py-10 sm:px-7" : ""}>`;
- `<SeccionMensajesPedido>` (enlace) o el enlace «Escríbenos sobre este pedido» a `ctx.chat.href` (cuenta), solo con `ctx.chat`, inmediatamente antes de la línea ``      <section className={`mb-[22px] ${SECCION}`}>``.

**`src/app/(tienda)/pedido/[numero]/page.tsx`** (P3·T6): recibe `searchParams: Promise<{ escribir?: string }>`; con `config.pedidoConfiableActivo`, `chat = await leerChatClienta(numero)` (si no, `null`); `borrador = esClaveBorrador(escribir) ? textoBorrador(escribir, mi.numero) : null`; y le pasa `chat` y `borrador` a `VistaMiPedido`.

**`src/app/(tienda)/cuenta/mensajes/page.tsx`** (P3·T7):
- `metadata.title`: «Mensajes · Saskesita». `searchParams: Promise<{ pedido?: string; escribir?: string }>`.
- Tienda apagada: «Muy pronto podrás escribirnos aquí. Mientras, escríbenos por WhatsApp.», con el enlace de `config.contacto?.whatsapp`.
- Encendida:
  - el título «Mensajes con Saskesita» y, con horario, «Contestamos {horario}»;
  - `leerChatClienta(null)`; si regresa `null` (o `{ enCuenta: true }`, que con `null` no pasa), la conversación vacía;
  - `pedido` se revisa con `leerMiPedido(pedido, { soloSesion: true })`: si regresa `mi`, va en `pedidoInicial`; si no, nada;
  - `borrador`: `textoBorrador(escribir, <el número revisado o null>)` si `esClaveBorrador(escribir)`;
  - `<Conversacion clave={{ lado: "clienta", numero: null }} inicial={vistaDeClienta(pagina, null)} … />`.

**`NavLateral`** (P3·T7): `export function NavLateral({ conMensajes = false }: { conMensajes?: boolean })`. Con `conMensajes`, el renglón `{ href: "/cuenta/mensajes", icono: "mensaje", texto: "Mensajes" }` va segundo, después de «Mis pedidos». El layout de la cuenta le pasa `conMensajes={config.pedidoConfiableActivo}`, con `obtenerConfigCheckout()`.

**Rutas de foto.** Las tres responden como `src/app/panel/comprobantes/[id]/archivo/route.ts`: `VIGENCIA_S = 120`, `Cache-Control: no-store` en toda respuesta y 302 a la URL firmada.
- `src/app/(tienda)/pedido/[numero]/mensajes/foto/[id]/route.ts` (P3·T4): `params: Promise<{ numero: string; id: string }>`. Con el service role: `rpc("foto_clienta", { p_numero, p_token: await leerTokenPedido(numero), p_auth_uid, p_foto_id })`; con `ok`, firma la `ruta` en el depósito `mensajes`.
- `src/app/(tienda)/cuenta/mensajes/foto/[id]/route.ts` (P3·T4): `params: Promise<{ id: string }>`. Sin sesión, 404 sin llamar a la base; con sesión, `foto_clienta` con `p_numero: null` y `p_token: null`.
- `src/app/panel/mensajes/foto/[id]/route.ts` (P4·T3): con la sesión. `id` sin forma de uuid, 404; `esPersonal` falso, 403; lee `ruta` de `mensajes_fotos` con la sesión y `.not("sha256", "is", null)` (sin fila, o una foto autorizada sin `sha256`, 404) y firma con la sesión (política `mensajes_select_personal`).
- En las dos de la clienta, cualquier otra cosa (id sin forma de uuid, sin service role, `ok` falso, error de la base o de la firma) da 404.

**Del panel** (P4; sus nombres los usan solo sus tareas): `src/lib/chat/bandeja.ts` (`filtroDe`, `nombreFila`, `textoUltimo`, `cuandoFila` y, en P4·T6, `textoResuelta`), `src/app/panel/mensajes/[id]/_componentes/resolver.tsx`, `src/app/panel/_componentes/escribirle-clienta.tsx` (`{ clienteId: string | null; pedidoId: string | null }`) y `src/app/panel/pedidos/[id]/_componentes/mensajes-pedido.tsx`. Las páginas `/panel/mensajes` y `/panel/mensajes/[id]` llevan `requiereRol(["administradora", "auxiliar"])`; la de la conversación pasa `apagada={!config.pedidoConfiableActivo}`.

### 5.10 Permisos, menú, layout del panel y «Hoy»

**`src/lib/auth/permisos.ts`** (P2·T4):
- la unión `Seccion` suma el renglón `  | "mensajes"` inmediatamente antes de `  | "seguridad";`;
- `PERMISOS_POR_SECCION` suma `  mensajes: ["administradora", "auxiliar"],` inmediatamente antes de `  seguridad: ["administradora"],`.

**`src/lib/panel/menu.ts`** (P4·T1):
- `  contador?: "porRevisar" | "porTransferir";` pasa a `  contador?: "porRevisar" | "porTransferir" | "sinLeer";`;
- inmediatamente antes de `  { seccion: "envios", etiqueta: "Envíos", href: "/panel/envios", icono: "🚚", grupo: "Ventas" },` va `  { seccion: "mensajes", etiqueta: "Mensajes", href: "/panel/mensajes", icono: "💬", grupo: "Ventas", contador: "sinLeer" },`;
- `const LEYENDA = { porRevisar: "por revisar", porTransferir: "por transferir" } as const;` pasa a `const LEYENDA = { porRevisar: "por revisar", porTransferir: "por transferir", sinLeer: "sin leer" } as const;`;
- `  contadores: { porRevisar: number; porTransferir: number },` pasa a `  contadores: { porRevisar: number; porTransferir: number; sinLeer: number },`;
- `BARRA` no cambia: «Mensajes» va en «Más» (diseño 5.2).

**`src/app/panel/layout.tsx`** (P4·T1):
- después de la función `contarPorTransferir` (su `}` de cierre), una gemela:
  ```ts
  /** Conversaciones con mensajes de la clienta sin leer: el contador «Mensajes» (diseño 5.2). */
  async function contarSinLeer(): Promise<number> {
    const supabase = await createClient();
    const { count, error } = await supabase
      .from("conversaciones")
      .select("id", { count: "exact", head: true })
      .not("tienda_sin_leer_desde", "is", null);
    return error ? 0 : (count ?? 0);
  }
  ```
- `  const [alertas, porTransferir] = await Promise.all([` pasa a `  const [alertas, porTransferir, sinLeer] = await Promise.all([`, y después de la línea `    admin.rol === "administradora" ? contarPorTransferir() : Promise.resolve(0),` va `    admin.rol === "almacen" ? Promise.resolve(0) : contarSinLeer(),`;
- `  const menu = menuPara(admin.rol, { porRevisar: alertas?.ok ? alertas.porRevisar : 0, porTransferir });` pasa a `  const menu = menuPara(admin.rol, { porRevisar: alertas?.ok ? alertas.porRevisar : 0, porTransferir, sinLeer });`.

**`src/lib/hoy/tareas.ts`.** P2·T4 (D8):
- `ClaveCola`: el renglón `  | "mensajes_sin_contestar"` inmediatamente después de `  | "comprobantes"`;
- `  caso: "pedido" | "producto";` pasa a `  caso: "pedido" | "producto" | "conversacion";`;
- `COLAS`: inmediatamente después de la entrada `comprobantes` (la que termina en `caso: "pedido",` y `},`), la entrada
  ```ts
  mensajes_sin_contestar: {
    seccion: "mensajes",
    parte: (n) => `${n} sin contestar`,
    href: "/panel/mensajes?filtro=sin_contestar",
    caso: "conversacion",
  },
  ```
- `TARJETAS`: inmediatamente después de `  { clave: "comprobantes", titulo: "Comprobantes por revisar", accion: "Revisar", colas: ["comprobantes"] },` va `  { clave: "mensajes", titulo: "Mensajes sin contestar", accion: "Ver", colas: ["mensajes_sin_contestar"] },`;
- `textoCaso` todavía no cambia: entre P2·T4 y P4·T8 el caso de la tarjeta nueva enlaza mal (a productos, solo para la administradora). Ninguna prueba de esas tareas abre ese enlace, y P4·T8 lo arregla antes del cierre de la parte 4.

P4·T8:
- `export function cuantoLleva(desdeIso: string, ahora: number = Date.now()): string`, gemela de `antiguedad`: «N min», «N h», «1 día» o «N días».
- `textoCaso` elige con `switch (def.caso)`: `"pedido"` → sección `pedidos` y `/panel/pedidos/<id>`; `"producto"` → `productos` y `/panel/productos/<id>/editar`; `"conversacion"` → `mensajes`, `/panel/mensajes/<id>` y el texto `el más viejo lleva ${cuantoLleva(caso.desde, ahora)}` (diseño 11). Los casos de pedido y de producto dicen lo mismo que hoy.

### 5.11 Correos y cron

**`src/lib/avisos/plantillas/componer.ts`** (P5·T1):
- `Render`: inmediatamente después de `  pedido: PedidoRender | null;`, el renglón `  con_cuenta?: boolean;`, con un comentario de una línea (0053: el pedido es de una cuenta; los renders de antes no lo traen).
- `Contenido`: inmediatamente después de `  boton?: string;`, el renglón `  botonChat?: string;`, con su comentario (con enlace privado, el botón dice esto y abre la conversación del pedido).
- `componer`: inmediatamente después de `  const numero = r.pedido?.numero ?? null;`, la constante `chat` del diseño 9, literal. En `destino`, inmediatamente antes de la línea `    : ctx.enlace ? { texto: "Ver mi pedido", href: ctx.enlace }`, la línea `    : c.botonChat && chat ? { texto: c.botonChat, href: chat }`.
- Para la tienda (`ctx.paraTienda`) y sin enlace, nada cambia.

**`src/lib/avisos/plantillas/mensajes.ts`** (P5·T2). Las llaves de `datos` son las de 5.5:
```ts
import { PlantillaIncompleta, type Plantilla } from "./componer";

/** Los dos correos del chat (0053, diseño 9): nunca llevan el texto ni las fotos. */
type DatosChat = {
  nombre?: string | null;
  pedido_numero?: string | null;
  ruta?: string | null;
  tienda_primero?: boolean;
};

export const tienda_mensaje_nuevo: Plantilla = (r) => {
  const d = r.datos as DatosChat;
  if (!d.ruta) throw new PlantillaIncompleta("tienda_mensaje_nuevo sin ruta");
  const numero = r.pedido?.numero ?? d.pedido_numero ?? null;
  return {
    asunto: `Tienes un mensaje nuevo de ${d.nombre ?? "una clienta"}${numero ? ` (pedido ${numero})` : ""}`,
    titulo: "Tienes un mensaje nuevo",
    parrafos: [
      `${d.nombre ?? "Una clienta"} te escribió en la tienda web y nadie lo ha leído desde hace 15 minutos. Por seguridad, el mensaje no viene en este correo.`,
    ],
    ruta: d.ruta,
  };
};

export const te_contestamos: Plantilla = (r) => {
  const d = r.datos as DatosChat;
  const primero = d.tienda_primero === true; // opción 1: la tienda escribió primero
  const numero = r.pedido?.numero ?? d.pedido_numero ?? null;
  const boton = primero ? "Leer el mensaje" : "Leer la respuesta";
  const donde = r.con_cuenta === true ? "léelo en Mi cuenta → Mensajes." : "léelo en «Mi pedido».";
  const titulo = primero ? "Saskesita te escribió" : "Saskesita te contestó";
  return {
    asunto: titulo,
    titulo,
    parrafos: [
      `${primero ? "Tienes un mensaje de Saskesita" : "Tienes una respuesta de Saskesita"}${numero ? ` sobre tu pedido ${numero}` : ""}. Por seguridad, el mensaje no viene en este correo: ${donde}`,
    ],
    botonChat: boton,
    ...(d.ruta ? { ruta: d.ruta, boton } : {}),
  };
};
```
- De invitada: el botón sale de `botonChat` y lleva a `<enlace>#mensajes`. De cuenta no hay pedido ni enlace: el botón sale de `ruta` (`/cuenta/mensajes`) con `boton`.
- `src/lib/avisos/plantillas/index.ts`:
  - `import * as mensajes from "./mensajes";` inmediatamente después de `import * as estado from "./estado";`;
  - en `TIPOS_AVISO`, entre `  "preventa_nueva_fecha",` y `] as const;`, las líneas `  // Chat (0053)` y `  "tienda_mensaje_nuevo", "te_contestamos",` (57 tipos);
  - en `PLANTILLAS`, `  ...mensajes,` inmediatamente después de `  ...avisame,`.
- `tests/unit/plantillas-avisos.test.ts`: en `MAPA`, inmediatamente después de `  "envio_corregido",`, las líneas `  // Chat (0053): los dos correos de los mensajes.` y `  "tienda_mensaje_nuevo", "te_contestamos",`. Los dos tipos ponen sus `datos` en `DATOS_DEL_TIPO` (la ruta, y un nombre con `<script>` para la prueba de escape).

**`src/app/api/cron/liberar-reservas/route.ts`** (P5·T6). Una función nueva, inmediatamente después de `limpiarHuerfanos` (su `}` de cierre):
```ts
// 0053 (diseño 12, paso 2): las fotos del depósito `mensajes` sin fila. Corre antes de liberar_reservas_vencidas.
async function borrarFotosMensajes(supabase: Admin): Promise<number | null> {
  try {
    const { data, error } = await supabase.rpc("fotos_mensajes_por_borrar", { p_tope: 1000 });
    if (error) {
      capturarError("cron.fotos_mensajes.fallo", error);
      return null;
    }
    const { rutas, alerta } = (data ?? {}) as { rutas?: string[]; alerta?: string | null };
    if (alerta) capturarError("cron.fotos_mensajes.alerta", new Error(alerta));
    if (!rutas?.length) return 0;
    for (let i = 0; i < rutas.length; i += 100) {
      const { error: e } = await supabase.storage.from("mensajes").remove(rutas.slice(i, i + 100));
      if (e) {
        capturarError("cron.fotos_mensajes.borrado_fallo", e);
        return null;
      }
    }
    return rutas.length;
  } catch (e) {
    capturarError("cron.fotos_mensajes.fallo", e);
    return null;
  }
}
```
- Se llama con `  const fotosMensajes = await borrarFotosMensajes(supabase);` inmediatamente antes de `  const { data, error } = await supabase.rpc("liberar_reservas_vencidas");`.
- La respuesta suma `fotos_mensajes: fotosMensajes,` inmediatamente después de `    huerfanos,`. La del 500 no cambia.
- Una tanda que falla detiene las que siguen: lo que quede se borra al día siguiente.

### 5.12 Ayudantes de prueba

**`tests/helpers/chat.ts`** (D23). Todo lo que siembra lo hace como `postgres` (con `c` si llega, como `consultaPg`); las fotos de verdad las sube con el service role y anota su ruta para `borrarFotosChatDePrueba`.
```ts
// P1·T1
export type MimeFoto = "image/jpeg" | "image/png" | "image/webp";
/** Bytes que pasan firmaCoincide para ese tipo, más 16 al azar: cada llamada da otro sha256. */
export function bytesFoto(mime?: MimeFoto): Buffer;
/** Sube `bytes` a `ruta` del depósito `mensajes` con el service role y la anota para borrarla. */
export async function subirAlDeposito(ruta: string, bytes: Buffer, mime: string): Promise<void>;
export async function sembrarConversacion(o: { clienteId?: string; pedidoId?: string; creadaEn?: Date }, c?: Client): Promise<string>;
/** Solo la fila (no mueve marcas ni encola avisos). */
export async function sembrarMensaje(
  o: {
    conversacionId: string;
    autor: "clienta" | "tienda";
    texto?: string;
    personalId?: string | null;
    pedidoId?: string | null;
    accesoId?: string | null;
    creadoEn?: Date;
  },
  c?: Client,
): Promise<number>;
/** Solo la fila, sin archivo en el depósito. `confirmada` pone un sha256 y un tamaño reales. */
export async function sembrarFoto(
  o: {
    conversacionId: string;
    mensajeId?: number | null;
    subidaPor?: "clienta" | "tienda";
    confirmada?: boolean;
    subidaEn?: Date;
    mime?: MimeFoto;
  },
  c?: Client,
): Promise<{ id: string; ruta: string }>;
export interface MarcasConversacion {
  estado?: "abierta" | "resuelta";
  esperando_desde?: Date | null;
  tienda_leyo_hasta?: number;
  clienta_leyo_hasta?: number;
  tienda_sin_leer_desde?: Date | null;
  clienta_sin_leer_desde?: Date | null;
  ultimo_mensaje_en?: Date | null;
  ultimo_autor?: "clienta" | "tienda" | null;
}
export async function fijarMarcas(id: string, marcas: MarcasConversacion, c?: Client): Promise<void>;
export async function conversacion(id: string, c?: Client): Promise<Database["public"]["Tables"]["conversaciones"]["Row"] | null>;
export async function mensajesDe(conversacionId: string, c?: Client): Promise<Database["public"]["Tables"]["mensajes"]["Row"][]>;
/** Borra con la API de Storage, en tandas de 100, lo subido por estos ayudantes y `otras`. */
export async function borrarFotosChatDePrueba(otras?: string[]): Promise<void>;
// P1·T2
export async function avisosChat(
  conversacionId: string,
  c?: Client,
): Promise<Database["public"]["Tables"]["avisos"]["Row"][]>;
/** Enciende la tienda dentro de la transacción `c`: se deshace con ella (G6). */
export async function encenderEn(c: Client): Promise<void>;
/** Quién llama en `rpcEn`: postgres, el service role (la tienda web) o una usuaria con sesión. */
export type QuienLlama = "postgres" | "servidor" | { userId: string };
/**
 * Llama `public.<fn>(arg => valor, …)` dentro de la transacción `c`, como `quien`, en un savepoint:
 * un error no tumba la transacción. Regresa el resultado o el mensaje del error.
 */
export async function rpcEn<T = unknown>(
  c: Client,
  quien: QuienLlama,
  fn: string,
  args: Record<string, unknown>,
): Promise<{ data: T | null; error: string | null }>;
// P1·T3
export function accesoChat(o: { numero: string | null; token?: string | null; authUid?: string | null }): {
  p_numero: string | null;
  p_token: string | null;
  p_auth_uid: string | null;
};
/**
 * autorizar_foto_clienta → sube con el service role → registrar_foto_clienta. Con `c`, las dos
 * funciones corren en esa transacción (la tienda encendida con `encenderEn`); sin `c`, por la API
 * del service role.
 */
export async function subirFotoClienta(
  o: {
    numero: string | null;
    token?: string | null;
    authUid?: string | null;
    mime?: MimeFoto;
    bytes?: Buffer;
  },
  c?: Client,
): Promise<{ fotoId: string; ruta: string; sha256: string }>;
// P1·T4
/**
 * autorizar_foto_panel y registrar_foto_panel con la sesión de `personal`; sube con el service
 * role. Con `c`, las dos corren en esa transacción como `personal` (la tienda encendida con
 * `encenderEn`); sin `c`, por la API con `personal.sb`.
 */
export async function subirFotoPanel(
  o: {
    personal: UsuarioPrueba;
    conversacionId: string;
    mime?: MimeFoto;
    bytes?: Buffer;
  },
  c?: Client,
): Promise<{ fotoId: string; ruta: string; sha256: string }>;
```
`avisosChat` regresa los avisos con `datos->>'conversacion_id'` igual a esa conversación, por `id`.
- `subirFotoClienta` y `subirFotoPanel` llevan el segundo argumento opcional `c?: Client`: sin `c` se comportan igual que antes; con `c` corren en la transacción de la prueba, con la tienda encendida dentro de ella (G6). En los dos casos el archivo queda fuera de la transacción y se anota para `borrarFotosChatDePrueba`.
- `encenderEn`, `QuienLlama` y `rpcEn` (P1·T2) son para las pruebas que encienden la tienda dentro de su transacción. Los `bigint` que regresa una función por `rpcEn` llegan como texto (pg); los de un `jsonb`, como número.

**`tests/helpers/limpieza.ts`** (P1·T1, D23). `limpiarPorMarca` borra con `session_replication_role = 'replica'`: no corren las cascadas ni los disparadores. Las conversaciones de prueba son las de `cliente_id in ${cl}` o `pedido_id in ${pe}`.
- Un bloque de Storage para el depósito `mensajes` (la carpeta es la conversación), como el de `devoluciones`, inmediatamente antes de la línea ``  // B4 T5: las fotos del daño de las devoluciones de prueba (bucket `devoluciones`, carpeta = la``.
- En `sentencias`, inmediatamente después de ``    `delete from public.avisos where pedido_id in ${pe}`,``, en este orden:
  1. los avisos del chat sin pedido: `tipo in ('tienda_mensaje_nuevo', 'te_contestamos')` y `datos->>'conversacion_id'` en las conversaciones de prueba;
  2. `mensajes_fotos` de esas conversaciones;
  3. `mensajes` de esas conversaciones;
  4. `conversaciones` de prueba.

**`tests/helpers/chat-e2e.ts`** (Playwright). P3·T6 lo crea; P4·T10 (Step 3) y P5·T7 agregan al final. Las firmas de P4·T10 son fijas: P5·T7 las usa tal cual.
```ts
// P3·T6
/** La región de la conversación: «Mensajes con la tienda» en «Mi pedido» o la de «Mi cuenta → Mensajes». */
export function seccionMensajes(page: Page): Locator;
export async function escribirYEnviar(page: Page, texto: string): Promise<void>;
export async function adjuntar(page: Page, archivos: { name: string; mimeType: string; buffer: Buffer }[]): Promise<void>;
/** _chat_registrar_mensaje como postgres, del lado de la tienda: el mismo efecto que contestar en el panel. */
export async function contestarDesdeLaBase(o: { conversacionId: string; texto: string; personalId?: string | null }): Promise<number>;
export async function conversacionDe(o: { clienteId?: string; pedidoId?: string }): Promise<string | null>;
// P4·T10
/** La lista de mensajes (role="log") dentro de #contenido. */
export function mensajesPanel(page: Page): Locator;
/** El renglón de la bandeja que enlaza a esa conversación. */
export function filaBandeja(page: Page, conversacionId: string): Locator;
/** Escribe en «Tu mensaje» (dentro de #contenido), pulsa «Enviar» y espera el mensaje en la lista. */
export async function contestarEnPanel(page: Page, texto: string): Promise<void>;
/** Agrega fotos con el input de «Agregar fotos» (dentro de #contenido) y espera a que «Enviar» se habilite. */
export async function adjuntarEnPanel(page: Page, archivos: { name: string; mimeType: string; buffer: Buffer }[]): Promise<void>;
/** _chat_registrar_mensaje como postgres, del lado de la clienta: el mismo efecto que escribir en la tienda web. */
export async function escribeLaClienta(o: { conversacionId: string; texto: string; pedidoId?: string | null }): Promise<number>;
// P5·T7
/**
 * Pone `enviar_desde` en el pasado a los avisos pendientes de esa conversación, quita la pausa de la bandeja
 * (como abrirBandejaDe), llama POST /api/avisos/procesar con `Bearer ${process.env.CRON_SECRET}` hasta que no
 * quede ninguno pendiente de ella (cinco vueltas como máximo) y vuelve a pausar (como cerrarBandeja).
 */
export async function adelantarAvisosChat(request: APIRequestContext, conversacionId: string): Promise<void>;
```

**`tests/helpers/invariantes.ts`** (P2·T3):
```ts
export const SQL_INVARIANTES_CHAT = readFileSync(resolve(process.cwd(), "supabase/snippets/invariantes_chat.sql"), "utf8");
/** C1 a C6 (diseño 15.3) en toda la base. `clave` es siempre el id de la conversación. */
export async function violacionesChat(c?: Client): Promise<Violacion[]>;
```
`supabase/snippets/invariantes_chat.sql` regresa las columnas `invariante` (`'C1'` a `'C6'`), `clave` (`conversacion_id::text`) y `detalle` (con el id del mensaje cuando aplica). Quien la usa en la base compartida filtra por sus conversaciones.

**`tests/helpers/simulacion-bd.ts`** (P7·T4): `invariantesDelDia` suma las de `violacionesChat()` cuya `clave` es una conversación de la corrida (de una clienta o un pedido con `email like o.patron`), con el texto `${v.invariante} ${v.clave}: ${v.detalle}`. Va inmediatamente antes de la línea `  return rotas;` de esa función.

**`tests/helpers/reversas.ts`** (P2·T5, D10 y D24):
```ts
/** Lo que va encima de la 0053. P6·T3 cambia este cuerpo por `await sin0054(c);`. */
async function antesDe0053(c: Client): Promise<void> {
  const { rows } = await c.query<{ con0054: boolean }>(
    `select to_regprocedure('public._constancia_chat(uuid,text)') is not null as con0054`,
  );
  if (rows[0].con0054) throw new Error("antesDe0053: la 0054 está aplicada y sin0054 todavía no existe");
}

/** Si la 0053 está aplicada (existe mensajes_clienta), la quita con reversa-0053.sql. Se deshace con la transacción. */
export async function sin0053(c: Client): Promise<void> {
  await antesDe0053(c); // la cadena se revierte de la más nueva hacia atrás
  const { rows } = await c.query<{ con0053: boolean }>(
    `select to_regprocedure('public.mensajes_clienta(text,text,uuid,bigint,bigint)') is not null as con0053`,
  );
  if (!rows[0].con0053) return;
  const error = await errorSql(c, sinTransaccion(leerSql("supabase/reversa/reversa-0053.sql")));
  if (error) throw new Error(`reversa-0053.sql falló: ${error}`);
}
```
- Las dos van inmediatamente antes del comentario de `sin0051` (el que empieza con `/**` y sigue con ` * Si la 0051 está aplicada`).
- `sin0051` suma como primera línea de su cuerpo `  await sin0053(c); // la cadena se revierte de la más nueva hacia atrás`.
- El comentario de arriba del archivo suma una frase: encima de la 0051 van la 0053 y la 0054 (sin0054 → sin0053 → sin0051).
- P6·T3: `export async function sin0054(c: Client)`, gemela de `sin0053` con `_constancia_chat(uuid,text)` y `reversa-0054.sql`; y el cuerpo de `antesDe0053` pasa a `  await sin0054(c);`. Antes de correr `reversa-0054.sql`, `sin0054` hace un solo paso de datos, dentro de la transacción de la prueba y con `session_replication_role = replica`, como `sinDatosDe0049`: pasa a `whatsapp` las devoluciones con `origen_aviso = 'chat'` (con `mensaje_id` nulo). No hace nada más (corregido el 2026-12-29; antes decía «sin nada antes»).

**`tests/helpers/imagenes.ts`** (P3·T9) suma:
```ts
/** Movida tal cual de tests/subida-celular.encendido-movil.spec.ts (que ahora la importa de aquí). */
export async function imagenDeRuido(page: Page, ancho: number, alto: number, mime: string, calidad: number): Promise<Buffer>;
/** El mismo JPEG con un segmento APP1 «Exif» con coordenadas GPS. */
export function conExifGps(jpeg: Buffer): Buffer;
/** Si el JPEG trae un segmento APP1 «Exif». */
export function tieneExif(bytes: Uint8Array): boolean;
/** Si el JPEG trae, antes de SOS, un APP1 «Exif» cuyo IFD0 lleva el puntero al IFD de GPS (0x8825). */
export function tieneGps(bytes: Uint8Array): boolean;
```

**`tests/unit/rpc-revocadas.test.ts`** (P3·T4): una prueba nueva, al final del `describe`, que compara listas ordenadas (`.sort()`) de rutas relativas a `src`:
- `mensajes_clienta`: `lib/chat/leer.ts` y `lib/datos/acciones-chat.ts`;
- `enviar_mensaje_clienta`, `autorizar_foto_clienta`, `registrar_foto_clienta` y `marcar_leida_clienta`: `lib/datos/acciones-chat.ts`;
- `foto_clienta`: `app/(tienda)/cuenta/mensajes/foto/[id]/route.ts` y `app/(tienda)/pedido/[numero]/mensajes/foto/[id]/route.ts`.

**E2E que crecen en varias partes.** La parte que crea un spec deja un solo `test.describe` principal. Las que siguen agregan sus `test(…)` al final de ese `describe`, inmediatamente antes de su `});` de cierre, sin tocar los que ya están.

**E2E con la tienda encendida y apagada.**
- Toda prueba que llame a `apagarTienda()` (`tests/helpers/encendido.ts`) para comprobar algo «apagado» lleva `test.skip(TIENDA_ENCENDIDA, …)` (`tests/helpers/entorno.ts`). Sin eso, la corrida nocturna (`TIENDA_ENCENDIDA=1`) la rompe, porque `apagarTienda` regresa a la configuración del globalSetup, que ya está encendida.
- Toda orden que corre los proyectos `encendido` o `encendido-movil` lleva `PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY=` (G11), y su «Esperado» pide «ninguna saltada». `CRON_SECRET=desechable-chat` es el único valor desechable de todos los planes: no dispara gitleaks.
- Toda orden con `TIENDA_ENCENDIDA=1` (la pasada encendida de cualquier proyecto, como `compra-topes.dinero.spec.ts` en P3·T8 y P3·T10) lleva también `--workers 1` y `PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY=`. Sin ellas, el globalSetup (`tests/global-encendida.ts`, que llama a `revisarOrdenEncendida` de `tests/helpers/guardas-encendida.ts`) se niega con «No se encendió nada.» y la orden falla.

**La simulación de 10,000 operaciones con el chat** (15.3; problema 3 de la sección 8 y D38) queda **fuera de este PR**: va en la simulación general de la tienda web, que el usuario pidió para después del chat. Ahí se revisan, además de C1 a C6, que una clienta nunca lea la conversación de otra, que cada ronda sin leer de más de 15 minutos tenga exactamente un aviso y que ninguna foto quede sin fila. En este PR, `simulacion-mes.test.ts` ya revisa C1 a C6 cada día por `invariantesDelDia` (P7·T4).

### 5.13 Runbook y lecturas de la cadena

**Dónde van** (`docs/runbooks/antes-de-encender.md`, D25):
- §0053 (P2·T7) se inserta inmediatamente antes de la línea `## Etapa B · lo que falta para encender`, y termina con una línea `---` y una línea en blanco. §0054 (P6·T5) va igual, después de §0053.
- Encabezados: `## §0053 · Chat entre clientas y la tienda` y `## §0054 · El mensaje como constancia`. Debajo, como §0052, la línea de «Archivos:» y «Diseño:», y las partes `### Qué hace`, `### Previas (solo lectura)`, `### Aplicar`, `### Verificación (solo lectura)`, `### Reversa`, `### Ensayo en local` y `### Textos nuevos para el abogado`.
- En `### Reversa`, antes de sus consultas, las líneas `**Previas de la reversa (solo lectura).**` y `**Verificación tras la reversa.**`, cada una antes de las suyas.
- La frase de §0051 (P2·T7): la línea que hoy es ``**3. Huella por función.** El md5 del cuerpo de cada función, el mismo que da el archivo de la 0051, y sus atributos (como en la §0045): las cinco nuevas y `tareas_hoy`. Esperado: **ninguna fila**.`` pasa a llevar, justo antes de «Esperado», la frase `Vale justo después de la 0051: una migración posterior que redefina alguna de estas funciones lo dice en su sección.` (con un espacio antes y otro después). Nada más de §0051 cambia.

**Las marcas.** Cada una es el principio de una línea en negritas, una sola vez en su sección, seguida de su bloque ```` ```sql ````. Los «Esperado» van en el formato de `psql -A -t -F '|'`:

| Sección | Carpeta y archivo | Marca | Esperado |
|---|---|---|---|
| §0053 | `previas/10-necesita` | `**a) Lo que la 0053 necesita.**` | ninguna fila |
| §0053 | `previas/11-sin-aplicar` | `**b) Todavía no se aplicó.**` | `t\|f\|0052\|20261003004736` |
| §0053 | `previas/12-funciones-de-antes` | `**c) Las cuatro funciones que la 0053 redefine, como las dejó la cadena.**` | ninguna fila |
| §0053 | `previas/13-sin-chat` | `**d) Nada del chat existe todavía.**` | ninguna fila |
| §0053 | `previas/14-avisos` | `**e) La tarea de avisos.**` | informativa |
| §0053 | `verificar/10-objetos` | `**1. Tablas, depósito, políticas y funciones.**` | ninguna fila |
| §0053 | `verificar/11-permisos` | `**2. Permisos de las funciones y de las tablas.**` | ninguna fila |
| §0053 | `verificar/12-huella` | `**3. Huella por función.**` | ninguna fila (27 renglones) |
| §0053 | `verificar/13-apagada` | `**4. Nada se encendió.**` | `36\|f` |
| §0053 | `reversa-previas/10-lo-que-hay` | `**i) Lo que hay en el chat.**` | informativa |
| §0053 | `reversa-verificar/10-lo-nuevo` | `**i) Las funciones nuevas ya no están.**` | ninguna fila |
| §0053 | `reversa-verificar/11-funciones` | `**ii) Las cuatro funciones, como antes de la 0053.**` | ninguna fila |
| §0053 | `reversa-verificar/12-se-quedo` | `**iii) Lo que se quedó porque tenía datos.**` | informativa |
| §0054 | `previas/10-necesita` | `**a) Lo que la 0054 necesita.**` | ninguna fila |
| §0054 | `previas/11-sin-aplicar` | `**b) Todavía no se aplicó.**` | `t\|f\|0053\|20261003004736` |
| §0054 | `previas/12-funciones-de-antes` | `**c) Las cinco, como las dejó la cadena.**` | ninguna fila |
| §0054 | `previas/13-checks` | ``**d) El CHECK de `devoluciones.origen_aviso`, como lo dejó la 0036.**`` | `CHECK ((origen_aviso = ANY (ARRAY['mi_pedido'::text, 'correo'::text, 'whatsapp'::text])))\|f` |
| §0054 | `verificar/10-objetos` | `**1. Lo nuevo.**` | ninguna fila |
| §0054 | `verificar/11-permisos` | `**2. Permisos.**` | ninguna fila |
| §0054 | `verificar/12-huella` | `**3. Huella por función.**` | ninguna fila (8 renglones) |
| §0054 | `verificar/13-apagada` | `**4. Nada se encendió.**` | `36\|f` |
| §0054 | `reversa-previas/10-por-chat` | `**i) Lo que quedó «por chat».**` | informativa |
| §0054 | `reversa-verificar/10-lo-nuevo` | `**i) Lo nuevo ya no está.**` | ninguna fila |
| §0054 | `reversa-verificar/11-funciones` | `**ii) Las cinco funciones, como antes de la 0054.**` | ninguna fila |
| §0054 | `reversa-verificar/12-devoluciones` | ``**iii) `devoluciones`.**`` | informativa |

- Lo que pide cada consulta es lo del diseño 16.6 y 16.7, con las reglas de 16.11 (comentarios, deriva de formato, historial, cron y Vault, Storage, datos y nombres de los CHECK).
- La huella (verificación 3) usa la forma de la verificación 3 de §0052: `md5(p.prosrc)` y los atributos con `concat_ws`, con los valores del archivo final (G27). La previa c compara el md5 sin espacios de 5.4 (§0053) y 5.6 (§0054).
- `runbook-0053.test.ts` y `runbook-0054.test.ts` buscan estas marcas con la forma de `runbook-0052.test.ts` (`seccion()` desde el encabezado hasta el siguiente `\n## `, y `consulta(marca)`, que falla si una marca sale dos veces).

**`.superpowers/scripts/cadena/lecturas.mjs`** (P7·T5 y P7·T6):
- En `MANIFIESTO`, inmediatamente antes de la línea del comentario `  // B7-bis T9: la limpieza de los pedidos de prueba (limpiar-pedidos.sh). …`, las entradas `"0053"` (P7·T5) y, debajo, `"0054"` (P7·T6), cada una con un comentario de una línea y un renglón por fila de la tabla de arriba: `["previas", "10-necesita", "**a) Lo que la 0053 necesita.**", NADA]`, …; informativa = `INFO`, ninguna fila = `NADA`.
- En `HUELLA`, inmediatamente después de `  "0052": "**3. Huella por función.**",`, los renglones `  "0053": "**3. Huella por función.**",` (P7·T5) y `  "0054": "**3. Huella por función.**",` (P7·T6).
- `DE_ANTES`, `CADENA` y `ENCABEZADO` no cambian.

### 5.14 Producción (fuera de git; P7·T5 a P7·T8, G13)

**Scripts nuevos**, copias con los valores del diseño 16.8, literal:
- `.superpowers/scripts/aplicar-0053.sh` (P7·T5), copia de `aplicar-0052.sh`: `ID="0053"`, `MIGRACION="0053_chat.sql"`, `NOMBRE="chat"`, `REVERSA="reversa-0053.sql"`, `ANTERIOR="0052"`, `SIGUIENTE="0054"`, `RAMA_CADENA="feat/chat"`, `PUBLICADA_CADENA="chat-publicada"`, y su `TITULO`, `RUNBOOK` («docs/runbooks/antes-de-encender.md §0053»), `QUE_HACE` y las `HUELLAS` que llena `fijar.mjs`.
- `.superpowers/scripts/aplicar-0054.sh` (P7·T6): `ID="0054"`, `MIGRACION="0054_constancia_chat.sql"`, `NOMBRE="constancia_chat"`, `REVERSA="reversa-0054.sql"`, `ANTERIOR="0053"`, `SIGUIENTE=""`, las mismas `RAMA_CADENA` y `PUBLICADA_CADENA`, y en su `QUE_HACE` la frase «Es la última de la cadena: después de su verificación, chat.sh fusiona el PR».
- `.superpowers/scripts/chat.sh` (P7·T7), copia de `mejoras-panel.sh` con los cinco renglones de valores del diseño 16.8 y los cambios de esa sección: `pr_de_la_rama` con `select(.headRefName == "feat/chat")`, `exige_marca mejoras-panel-publicada` al entrar, «5 depósitos» y «la 0053 y la 0054» en los textos, el ALTO de la última sin verificar con la 0054, la reversa con un solo LISTO (la 0054 y luego la 0053) y las marcas `chat-respaldo` y `chat-publicada`.
- Ensayos (diseño 16.9): `pruebas/probar-aplicar-0053.sh` (P7·T5), `pruebas/probar-aplicar-0054.sh` (P7·T6) y `pruebas/probar-chat.sh` (P7·T7), con sus casos 1 a 8, 1 a 7 y 1 a 8.

**Cambios en scripts que ya existen:**
- `aplicar-0052.sh` (P7·T5): la línea `SIGUIENTE=""` pasa a `SIGUIENTE="0053"   # la 0053 (cadena del chat) va encima: su reversa va antes que la de esta`.
- `mejoras-panel.sh` (P7·T5, porque lo necesita el caso 5 de `probar-aplicar-0053.sh`): inmediatamente después de las dos líneas `# ── reversa: primero el código, con un solo LISTO para las 2 ────────────────` y `if [ "$1" = reversa ]; then`, el freno del diseño 16.8, literal, con la forma de `antes-de-encender.sh:370-373`:
  ```bash
    # La 0053 (cadena del chat) va encima de la 0052: su reversa va antes que la de esta cadena.
    if tiene_marca 0053-aplicada || tiene_marca 0053-verificada; then
      alto "la 0053 sigue aplicada: primero bash ${S}/chat.sh reversa"
    fi
  ```
- `cadena/fijar.mjs`:
  - (P7·T5) `const RAMA_DE = (id) => (id >= "0051" ? "feat/panel-y-respaldo" : "fix/antes-de-encender");` pasa a `const RAMA_DE = (id) => (id >= "0053" ? "feat/chat" : id >= "0051" ? "feat/panel-y-respaldo" : "fix/antes-de-encender");`;
  - (P7·T5 suma `"0053"`, P7·T6 suma `"0054"`) `for (const id of ["0045", "0046", "0047", "0048", "0049", "0050", "0051", "0052"]) {` termina en `"0052", "0053", "0054"]) {`;
  - (P7·T7) inmediatamente antes de la línea `if (modo === "revisar") {`, un bloque como el de «Parte 2 (0052)» que copia `scripts/respaldar-comprobantes.mjs` a `prod/chat/`, escribe su `ORIGEN.txt` (`feat/chat@<commit>`) y llena las `HUELLAS` de `chat.sh`.
- `antes-de-encender.sh`, `aplicar-0036.sh` y `reversa-0052.sql` no cambian (diseño 16.8).

**Carpetas** (las arma `fijar.mjs fijar` después de `lecturas.mjs generar`): `prod/0053/`, `prod/0054/` y `prod/chat/`, con lo que lista el diseño 16.8.

**Lo que este plan no hace.** «Claude revisa la cabeza del PR» (diseño 16.2, paso 2: `fijar.mjs revisar` y la línea `<N>|feat/chat|<sha>` en `.superpowers/estado/cadena-revisada.txt`) se hace cuando el usuario va a correr `chat.sh`, con la cabeza final del PR. P7·T9 lo deja escrito en el cuerpo del PR. Los ensayos lo prueban con su propio estado.

## 6. Archivos que tocan varias partes

Las partes corren en serie (sección 3): cada una encuentra el archivo como lo dejó la anterior. Las anclas son texto exacto de esta rama o de lo que deja la parte anterior según este contrato (G26).

**Reglas generales:**
- **«Al final»** quiere decir después de lo último que haya en el archivo. En las pruebas, un `describe` nuevo al final; en los módulos, las funciones nuevas al final, y sus importaciones sumadas a las líneas `import` de arriba, sin repetir ninguna.
- **Nadie reordena, renombra ni reformatea** lo que escribió otra parte. Si `eslint` o `tsc` piden tocar algo ajeno, la tarea se detiene y lo reporta (sección 3, «Si algo se rompe», 2).
- **Un archivo que solo toca una parte** no está aquí: sus tareas lo ordenan en su plan.

| Archivo | Quién, en este orden | Ancla | Qué hace cada una |
|---|---|---|---|
| `supabase/migrations/0053_chat.sql` | P1·T1 (lo crea), P1·T2, P1·T3, P1·T4, P2·T1, P2·T2, P2·T3, P2·T4; P2·T6 solo si la guarda falla | `-- ── Cierre` | Su sección, con la marca de 5.1, inmediatamente antes del ancla. Nadie toca una sección ajena (G2). |
| `supabase/migrations/0054_constancia_chat.sql` | P6·T1 (lo crea), P6·T2 | `-- ── Cierre` | Igual, con las marcas de 5.6. |
| `src/types/supabase.ts` | P1·T1, P1·T2, P1·T3, P1·T4, P2·T1, P6·T1 | Las de la tabla de 5.8 | Cada entrada antes de su ancla; con la misma ancla, la segunda tarea debajo de la primera (G7). |
| `src/lib/errores/codigos.ts` | P1·T1, P1·T2, P1·T3, P3·T8, P6·T2 | `} as const satisfies Record<string, string>;` y las cuatro líneas de 5.7 | Los códigos nuevos, antes del ancla, bajo su comentario. P3·T8 solo cambia las cuatro líneas de texto. |
| `tests/unit/errores-codigos.test.ts` | P1·T1, P1·T2, P1·T3, P6·T2 | El `];` que cierra `DEL_CONTRATO` | Un renglón por tarea, antes del ancla. |
| `src/lib/chat/reglas.ts` | P1·T2 (lo crea), P3·T1, P6·T6 | Al final | 5.8. |
| `tests/unit/chat-reglas.test.ts` | P1·T2 (lo crea), P3·T1, P6·T6 | Al final | Un `describe` por tarea. |
| `src/lib/chat/tipos.ts` | P1·T2 (lo crea), P6·T6 | Al final | `MensajeConstancia`. |
| `src/lib/chat/leer.ts` | P3·T3 (lo crea), P4·T2, P6·T6 | Al final | 5.8. |
| `src/lib/chat/canal.ts` | P3·T5 (lo crea), P4·T4 | `export type ClaveCanal = { lado: "clienta"; numero: string \| null };` y `  return canalClienta(clave.numero);`; `canalPanel` al final | 5.9. |
| `src/lib/chat/vista.ts` | P3·T5 (lo crea), P4·T4 | Al final | `vistaDePanel`. |
| `tests/unit/chat-vista.test.ts` | P3·T5 (lo crea), P4·T4 | Al final; P4·T4 también el `}));` que cierra `vi.mock("@/lib/datos/acciones-chat", () => ({` | Un `describe` por tarea. P4·T4 pone el `vi.mock("@/lib/datos/acciones-chat-panel", …)` inmediatamente después del ancla: `canal.ts` lo importa y trae `server-only`. |
| `tests/unit/mi-pedido-vista.test.ts` | P3·T6, P4·T4 | P3·T6: `vi.mock("@/lib/datos/acciones-pedido", () => ({ iniciarPagoMercadoPagoAction: vi.fn() }));`. P4·T4: el `}));` que cierra `vi.mock("@/lib/datos/acciones-chat", () => ({` | P3·T6: el doble de `@/lib/datos/acciones-chat`, inmediatamente después de su ancla. P4·T4: el `vi.mock("@/lib/datos/acciones-chat-panel", …)`, inmediatamente después de la suya. |
| `tests/unit/mi-pedido-chat.test.ts`, `tests/unit/cuenta-mensajes.test.ts` y `tests/unit/whatsapp-mi-pedido.test.ts` | P3·T6, P3·T7 y P3·T8 (cada una crea la suya), P4·T4 | P4·T4: el `}));` que cierra `vi.mock("@/lib/datos/acciones-chat", () => ({` | P4·T4: el `vi.mock("@/lib/datos/acciones-chat-panel", …)`, inmediatamente después del ancla, en cada una. |
| `src/lib/datos/acciones-chat-panel.ts` | P4·T2 (lo crea), P6·T6 | Al final | `mensajesParaConstanciaAction`. |
| `tests/contract/acciones-chat-panel.test.ts` | P4·T2 (lo crea), P6·T6 | Al final | Un `describe` por tarea. |
| `tests/contract/chat-foto-ruta.test.ts` | P3·T4 (lo crea), P4·T3 | Al final | Un `describe` por ruta. |
| `tests/rls/chat.test.ts` | P1·T1 (lo crea), P1·T3, P1·T4, P2·T1 | Al final | Un `describe` por tarea. |
| `tests/integracion/chat-avisos.test.ts` | P2·T2 (lo crea), P5·T7 | Al final | El envío de punta a punta en un `describe` nuevo. |
| `tests/integracion/chat-conservacion.test.ts` | P2·T1 (lo crea), P2·T3, P7·T4 | P2·T3: su bloque de `import` y al final. P7·T4: `import type { Client } from "pg";`, `import { limpiarTodo } from "../helpers/siembra";`, la línea de `../helpers/pedido-confiable` y el `});` que cierra `describe.skipIf(!HAY_DB)("Invariantes del chat C1 a C6 (diseño 15.3)", () => {` (el último del archivo) | P2·T3: los `describe` de `mantenimiento_diario` y de las invariantes. P7·T4: `Client` como valor, `DB_URL`, `invariantesDelDia` y `consultaPg` en los `import`, y un caso nuevo dentro de «Invariantes del chat C1 a C6», inmediatamente antes de su cierre (no un `describe` nuevo). |
| `tests/helpers/chat-e2e.ts` | P3·T6 (lo crea), P4·T10, P5·T7 | Al final | 5.12. |
| `tests/chat-clienta.encendido.spec.ts` | P3·T7 (lo crea), P4·T10, P5·T7 | El `});` que cierra el `test.describe` principal | Sus `test(…)`, antes del ancla (5.12). |
| `tests/chat-invitada.encendido.spec.ts` | P3·T6 (lo crea), P5·T7 | Ídem | Ídem. |
| `tests/chat-panel.encendido.spec.ts` | P4·T10 (lo crea), P5·T7 | Ídem | Ídem. |
| `src/lib/hoy/tareas.ts` | P2·T4, P4·T8 | Las de 5.10 | P2·T4 no toca `textoCaso`; P4·T8 no toca `ClaveCola`, `COLAS` ni `TARJETAS`. |
| `tests/unit/hoy-tareas.test.ts` | P2·T4, P4·T8 | P2·T4: la lista que sigue a `    expect(colasVisibles("auxiliar")).toEqual([` (suma `"mensajes_sin_contestar",` después de `"comprobantes",`). P4·T8: al final | P2·T4 también lo que pida el orden de `COLAS` y `TARJETAS`. P4·T8, el caso y sus enlaces por rol. |
| `tests/helpers/reversas.ts` | P2·T5, P6·T3 | Las de 5.12 | `sin0053` y `antesDe0053`; después `sin0054`. |
| `docs/runbooks/antes-de-encender.md` | P2·T7, P6·T5, P7·T2 | `## Etapa B · lo que falta para encender`; la línea «3. Huella» de §0051 (5.13) | P2·T7 y P6·T5 insertan su sección antes del ancla. P7·T2 suma sus renglones dentro de la Etapa B. |
| `tests/integracion/reversa-0053.test.ts` | P2·T5 (lo crea), P6·T3 | P6·T3: `import { sin0053 } from "../helpers/reversas";`, las dos líneas `      await c.query("set local lock_timeout = '5s'");` y las dos últimas pruebas, desde `  it("se niega con la 0054 puesta: «Primero la reversa de la 0054»", async () => {` | P6·T3: con la 0054 puesta, `reversa-0053.sql` se niega, así que pasa por `sin0054` antes de ella, y las dos últimas pruebas usan la 0054 de verdad. |
| `tests/integracion/runbook-0053.test.ts` | P2·T7 (lo crea), P6·T3, P7·T2 | P6·T3: `import { consultaPg, enTransaccion, errorSql } from "../helpers/pedido-confiable";` y `const reversa = (c: Client) => errorSql(c, sinTransaccion(leerSql("supabase/reversa/reversa-0053.sql")));`. P7·T2: al final | P6·T3: su `reversa` pasa por `sin0054` (misma razón). P7·T2: un caso que exige los renglones nuevos de la Etapa B. |
| `src/app/panel/pedidos/[id]/page.tsx` | P4·T7, P6·T7 | `  const [extras, accesos] = await Promise.all([` y `    resumirAccesos(servidor, pedido.id),` (P4·T7); lo que deja P4·T7 (P6·T7); las dos líneas `          <section className={SECCION}>` y `            <h2 className={TITULO}>Acciones</h2>` | P4·T7: la primera línea pasa a `  const [extras, accesos, mensajesPedido, config] = await Promise.all([` y, después de `resumirAccesos`, `    mensajesDePedidoPanel(pedido.id),` y `    obtenerConfigCheckout(),`; el recuadro «Mensajes de este pedido» (con «Escribirle a la clienta» si la tienda está encendida) va inmediatamente antes de las dos líneas de «Acciones». P6·T7: `  const [extras, accesos, mensajesPedido, config, paraConstancia] = await Promise.all([` y `    mensajesParaConstancia(pedido.id),` después de `    obtenerConfigCheckout(),`; `paraConstancia` va a `<PreventaPedido` y a `<CancelarPedido`. |
| `tests/unit/panel-vistas.test.ts` | P4·T7, P6·T7, P6·T8 | Al final; P6·T7 también `const chatPanel = vi.hoisted(() => ({` (P4·T7) | Un `describe` por tarea. P6·T7 suma `mensajesParaConstanciaAction` al doble `chatPanel` de P4·T7, inmediatamente después de su ancla. |
| `src/lib/avisos/plantillas/pago.ts` | P3·T8, P5·T3 | Las líneas de 13.3 de cada fila | P3·T8: filas 1, 4 y 6. P5·T3: filas 2, 3, 5 y 7, `botonChat` en sus ramas, el comentario de `:289`, y `ESCRIBIR` y `antesDel` debajo de `intentos`. De la fila 1, solo la forma sin fecha (decidida el 2026-12-29): `tercerRechazo` (la línea que deja P3·T8) recibe la fecha ISO y usa `antesDel`, y sus llamadas de `:127` y `:250` le pasan `r.pago?.vence_en` y `vence`. En `comprobante_rechazado`, `subeElResto` (`:205-208`; la rama tardía de `:238` le pasa `antes del ${hasta}`) y «Sube otro» (`:252`) también usan `antesDel`, y `cuando` (`:243`) desaparece. El texto con fecha de P3·T8 no cambia, ni el de esas dos frases. |
| `tests/unit/plantillas-pago.test.ts` | P3·T8, P5·T3 | Las líneas que nombra 15.1 | Cada una, las de sus filas. P5·T3 además pone dos `describe` al final: el de `botonChat` y el de la forma sin fecha (el tercer rechazo, la fila 5 y el comprobante rechazado: «Sube otro» y «Sube el comprobante del resto»). |
| `tests/unit/plantillas-avisos.test.ts` | P3·T8, P5·T1, P5·T2, P5·T3 | P3·T8: `:470` y `:742`. P5·T2: `MAPA` (5.11). P5·T1: al final. P5·T3: `:773` y `:1284-1294` | Lo de cada una; nadie toca las líneas de otra. |

## 7. Decisiones del contrato

Lo que el diseño deja abierto y este contrato fija. Ninguna contradice el diseño: lo completa, o elige entre dos lecturas suyas (las de la sección 8). Los planes las citan así: «D8», «D17». Si a una parte le falta una decisión, la toma sin contradecir estas y la anota en sus «Notas para quien ejecuta».

### 7.1 La partición (D1 a D7)

Son los siete «Ajustes a la propuesta de siete partes» de la sección 1, en el mismo orden.
- **D1 · La 0053 en dos partes de base.** P1 escribe §1 a §5; P2, §6 a §9, la reversa, la guarda y el runbook. Por qué: son unas 2,000 líneas y 27 funciones, y la reversa, la guarda y el runbook se escriben cuando el SQL ya no cambia (G27).
- **D2 · `CancelarCompra` (diseño 17.7) en P3·T8**, no en la parte 6. Por qué: no depende de la 0054 (su prop `chat` sale de `ctx.chat`) y comparte `lo-que-sigue-acciones.test.ts` y `whatsapp-mi-pedido.test.ts` con lo demás de «Mi pedido».
- **D3 · La sección `mensajes` de `permisos.ts` en P2·T4**, no en la parte 4. Por qué: la `tareas_hoy` de P2·T4 ya devuelve la cola nueva, y `tareas-hoy-colas.test.ts` la compara con `colasVisibles()`, que necesita el permiso.
- **D4 · `con_cuenta` se prueba en `chat-avisos.test.ts` (P2·T2)**, no en `chat.test.ts` (diseño 15.1). Por qué: `_render_aviso` es de P2·T2.
- **D5 · Los textos de 13.3 van con su gemelo:** las filas 1, 4, 6 y 8 en P3·T8; las filas 2, 3, 5, 7 y 9 y `botonChat`, en P5·T3. Por qué: `lo-que-sigue-pago.test.ts` compara el correo con «Mi pedido», y cambiar uno sin el otro la rompe. Única excepción (2026-12-29): P5·T3 cambia la forma sin fecha de `tercerRechazo` (fila 1) con `antesDel`, sin tocar su texto con fecha; con la misma regla corrige dos frases de `comprobante_rechazado` que también salían «antes del la fecha…» sin fecha: «Sube otro antes del …» y «Sube el comprobante del resto antes del …» (`subeElResto`). `lo-que-sigue-pago.test.ts` solo compara con fecha.
- **D6 · La E2E de WhatsApp de punta a punta (15.2-5), las invariantes del día (15.3) y la matriz R15 en la parte 7.** Por qué: necesitan todo lo demás. La simulación de 10,000 operaciones va después de este PR (D38).
- **D7 · El texto de «Correos de la tienda» (diseño 9) en P4·T9.** Por qué: es una pantalla del panel.

### 7.2 La base (D8 a D16)

- **D8 · «Mensajes sin contestar» es la cola 2 de «Hoy».**
  - Qué: en `tareas_hoy`, `permisos` lleva `(2, 'mensajes_sin_contestar', '{administradora,auxiliar}')` y las de hoy del 2 al 23 pasan al 3 a 24 (5.4). En `tareas.ts`, la entrada de `COLAS` va después de `comprobantes` y la de `TARJETAS`, después de «Comprobantes por revisar» (5.10). Las tres las escribe P2·T4; `textoCaso` y `cuantoLleva` son de P4·T8.
  - Por qué: problema 1 de la sección 8.
- **D9 · `runbook-0051.test.ts` cambia en P2·T4.**
  - Qué: `redefinidasDespues` (diseño 16.10) se copia en la tarea que redefine `tareas_hoy`, no en P2·T5 ni en P2·T7. D9 también filtra (con `ajenas`) las dos subpruebas de `runbook-0051.test.ts` que esperaban una sola fila: la de `pedidos_de_clienta_panel` y la de `buscar_pedidos_panel` con `search_path = public`. La tercera, la de la `tareas_hoy` de la 0049, no cambia.
  - Por qué: la verificación 3 de esa prueba (`runbook-0051.test.ts:177-182`) falla en cuanto la 0053 redefine `tareas_hoy`, y la regla 1 de «Si algo se rompe» (sección 3) pide arreglarla en la misma tarea.
- **D10 · Las reversas, de la más nueva a la más vieja.**
  - Qué: `sin0051` llama primero a `sin0053` (5.12). P2·T5 corre con `PRUEBA_ENCENDIDO=1` las pruebas `reversa-0045` a `reversa-0052` y los bloques «tras la reversa» de `runbook-0051.test.ts` y `runbook-0052.test.ts`, y solo adapta las que fallen.
  - Por qué: las pruebas de las reversas viejas entran a la cadena por `sin0047` a `sin0051` (cada una llama primero a la siguiente, `tests/helpers/reversas.ts:69-70`) y comparan cuerpos que la 0053 redefine: `mantenimiento_diario` (0046), `tareas_hoy` (0051), `_premisa_aviso` y `_render_aviso` (0039). Con `sin0053` al principio de `sin0051` encuentran la base como la esperan (diseño 16.10). `reversa-0051.test.ts`, `reversa-0052.test.ts` y los dos runbooks no usan esos ayudantes: se corren para comprobar que siguen pasando con la 0053 encima.
- **D11 · Un archivo, diez marcas y un solo punto de inserción.**
  - Qué: P1·T1 escribe la cabecera completa (también lo de §6 a §9), la guarda completa, §1, §2 y el cierre. Cada tarea siguiente inserta su sección, con su marca de 5.1, inmediatamente antes de `-- ── Cierre`.
  - Por qué: ocho tareas de dos partes escriben el mismo archivo. Con las marcas fijas y un solo punto de inserción, ninguna necesita el plan de otra. La guarda va completa desde el principio porque cada tarea aplica el archivo dos veces (G9) y sus marcas siguen en las versiones de la 0053 (5.1).
- **D12 · Nombres que el diseño no da.**
  - Qué: las políticas de las tablas se llaman `conversaciones_lee_personal`, `mensajes_lee_personal` y `mensajes_fotos_lee_personal`; los índices son los diez de 5.1 (el diseño solo nombra `idx_mensajes_creado_en` e `idx_mensajes_acceso`).
  - Por qué: la política del depósito ya se llama `mensajes_select_personal` (diseño 6.3, en `storage.objects`). Otra igual en `public.mensajes` volvería ambigua cualquier búsqueda por nombre en `pg_policies`, como las de la verificación 1 y la reversa de §0053. La verificación y la reversa también necesitan el nombre de cada índice.
- **D13 · El orden de las revisiones de la clienta.**
  - Qué: las seis empiezan con `_solo_servidor`, después la tienda apagada (`CHAT_NO_DISPONIBLE`), después sus argumentos y al final el acceso (5.3).
  - Por qué: con la tienda apagada la respuesta es la misma para cualquiera, sin decir si un número o un código existen, y P1·T3 prueba las seis así. Que los errores se regresen en `jsonb` y no con `raise` ya lo dice el diseño (7.1).
- **D14 · `_chat_conversacion_clienta` regresa `ok` y `cliente_id`.**
  - Qué: `{"ok": true, "conversacion_id", "cliente_id", "pedido_id", "acceso_id"}` o `{"ok": false, "error"}` (5.3). El diseño (7.1) da `{conversacion_id, pedido_id, acceso_id}` «o el error».
  - Por qué: con `ok`, las seis regresan el error tal cual, con la misma forma que sus propios errores. `cliente_id` es lo que necesita `_chat_crear_conversacion` para crear la de una cuenta, y lo que `enviar_mensaje_clienta` compara con el pedido marcado, sin leer otra vez `clientes`.
- **D15 · Las páginas de mensajes.**
  - Qué: 50 por página (diseño 4.3), siempre en orden ascendente de `id`. Con `p_desde_id`, los que siguen y `hay_anteriores` falso; si llegan `p_desde_id` y `p_antes_id`, gana `p_desde_id` (5.3). Igual en `conversacion_panel`.
  - Por qué: el diseño nombra los dos argumentos, pero no el orden ni qué pasa si llegan los dos. La vista suma al final lo que trae la lectura de cada 10 s, y al principio lo de «Ver mensajes anteriores».
- **D16 · Las formas del panel.**
  - Qué: las llaves exactas de `bandeja_mensajes_panel`, `conversacion_panel` y `mensajes_de_pedido_panel` (5.3), con lo que el diseño deja en «…»: la `conversacion` completa, `clienta.invitada` y `hay_anteriores` en `conversacion_panel`, y `{conversacion_id, mensajes}` en `mensajes_de_pedido_panel`.
  - Por qué: el SQL (P1·T4) y los tipos (`tipos.ts`, P1·T2) los escriben tareas distintas y tienen que coincidir. `invitada` le dice a `vistaDePanel` cómo firmar a quien no tiene nombre; `hay_anteriores` da «Ver mensajes anteriores» también en el panel; `conversacion_id` es el «Abrir la conversación» del recuadro del pedido (diseño 5.5).

### 7.3 Acciones, tipos y componentes (D17 a D21)

- **D17 · `abrirConversacionAction` no redirige.**
  - Qué: regresa `{ ok: true, datos: { id } }`, y el botón «Escribirle a la clienta» lleva con `window.location.assign` a `/panel/mensajes/<id>`, con `?pedido=<pedido_id>` si lo hay (diseño 5.5). Ninguna acción del chat redirige (5.8).
  - Por qué: problema 2 de la sección 8.
- **D18 · Los componentes del chat se escriben una sola vez, completos, en P3·T5.**
  - Qué: `Conversacion`, `Burbuja`, `CajaMensaje` y `VisorFoto` salen de P3·T5 con lo del panel (la lista «Sobre el pedido», `pedidoInicial` y `apagada`). La parte 4 solo los usa; lo suyo va en `canal.ts` y `vista.ts` (P4·T4).
  - Por qué: así dos partes nunca tocan el mismo componente. El panel entra por datos (`ClaveCanal`, `PaginaVista` y las props de 5.9), no cambiando el componente.
- **D19 · `Conversacion` recibe una clave y datos, nunca funciones.**
  - Qué: `clave: ClaveCanal`, que se puede serializar, e `inicial: PaginaVista`, ya convertida en el servidor; el componente arma su canal con `canalDe(clave)`. `MensajeVista` y `PaginaVista` son la forma común de los dos lados (5.9).
  - Por qué: una página de servidor no le puede pasar a un componente de cliente un objeto con funciones. Con una sola forma, `Burbuja` no necesita saber de qué lado está: se lo dicen `mio` y `firma`.
- **D20 · Dónde se revisa una foto.**
  - Qué: `MimeFotoChat` y `esMimeFotoChat` van en `src/lib/archivos/firma-archivo.ts`, junto a `MimeComprobante`; `revisarFotoSubida`, en `src/lib/chat/fotos-servidor.ts`, con `server-only` (5.8).
  - Por qué: `firma-archivo.ts` lo usan el navegador y el servidor, y bajar los bytes con el service role solo puede pasar en el servidor. La clienta y el panel revisan con la misma función (diseño 8).
- **D21 · `ResultadoChat` y un solo archivo de tipos.**
  - Qué: las acciones de la clienta regresan `{ ok: true, … }` o `{ ok: false, codigo, error }`, y las del panel, `ResultadoPanel`. Las formas de la base viven en `src/lib/chat/tipos.ts`, en `snake_case`, como llegan. Un error sin código conocido va a Sentry (`chat.<función>`) y regresa `ERROR_DESCONOCIDO` (5.8). El `T` por omisión de `ResultadoChat` es `object` (corregido el 2026-12-29: con el `T` por omisión anterior, `{ ok: true }` no se podía asignar): `marcarLeidaAction` regresa `{ ok: true }` sin conversión.
  - Por qué: la vista necesita el código para decidir qué pintar (una foto que no sirvió no es lo mismo que un mensaje que no salió), y el `Resultado` de `acciones-mi-pedido.ts:44-46` solo trae el texto. Con un solo archivo de tipos, el SQL de la parte 1 y el TypeScript de las partes 3 y 4 no se separan.

### 7.4 Pruebas, reversas y runbook (D22 a D25)

- **D22 · Tres pruebas que el diseño no nombra.**
  - Qué: `tests/unit/chat-vista.test.ts` (P3·T5 y P4·T4), `tests/unit/chat-bandeja.test.ts` (P4·T5 y P4·T6) y `tests/unit/correos-tienda.test.ts` (P4·T9).
  - Por qué: `vista.ts` y `bandeja.ts` son módulos que agrega este contrato, y el texto nuevo de «Correos de la tienda» no lo fija ninguna prueba (diseño 9). Cada tarea empieza con una prueba que falla (sección 0).
- **D23 · Los ayudantes del chat y la limpieza.**
  - Qué: `tests/helpers/chat.ts` siembra como `postgres` y sube las fotos con el service role, anotando sus rutas para `borrarFotosChatDePrueba`. `limpiarPorMarca` borra lo del chat de forma explícita, y las fotos de su depósito con la API de Storage (5.12).
  - Por qué: problema 4 de la sección 8. Nadie escribe directo en las tablas del chat por la API (diseño 6.3), y un objeto de Storage no se borra con SQL: lo impide el disparador `protect_objects_delete` de `storage.objects`.
- **D24 · `antesDe0053` mientras no existe `sin0054`.**
  - Qué: P2·T5 deja `antesDe0053`, que falla con un mensaje claro si la 0054 está aplicada; P6·T3 cambia su cuerpo por `await sin0054(c);` (5.12).
  - Por qué: la parte 2 no puede llamar a una función que escribe la parte 6, y la 0053 no se quita con la 0054 encima: `_mensajes_constancia` regresa `setof public.mensajes` y las cinco funciones de dinero de la 0054 leen el chat (diseño 16.10: sin0054, luego sin0053).
- **D25 · Las marcas del runbook y de las lecturas.**
  - Qué: los encabezados, las marcas en negritas, las carpetas, los archivos y los «Esperado» de 5.13.
  - Por qué: el runbook lo escriben P2·T7 y P6·T5, y `lecturas.mjs` (P7·T5 y P7·T6) busca esas mismas marcas para armar `prod/0053/` y `prod/0054/`. Si no coinciden letra por letra, su `consulta()` falla, y también si una marca sale dos veces. El diseño (16.6 y 16.7) dice qué lee cada consulta, pero no cómo se llama.

### 7.5 Correos, cron, panel y archivos compartidos (D26 a D30)

- **D26 · El borrado de las fotos en el cron.**
  - Qué: `borrarFotosMensajes`, con las claves de Sentry `cron.fotos_mensajes.fallo`, `cron.fotos_mensajes.alerta` y `cron.fotos_mensajes.borrado_fallo`. Una tanda que falla detiene las que siguen y la función regresa `null` (5.11).
  - Por qué: es la gemela de `limpiarHuerfanos` (`src/app/api/cron/liberar-reservas/route.ts:22-38`), con sus mismas claves. Lo que no se borró hoy lo vuelve a encontrar `fotos_mensajes_por_borrar` mañana. Que corra antes de `liberar_reservas_vencidas` y en tandas de 100 ya lo dice el diseño (12).
- **D27 · Lo que lleva el render del chat y cómo lo usan las plantillas.**
  - Qué: las llaves de 5.5. `pedido` es solo `{id, numero}`; `datos` suma `nombre`, `pedido_numero`, `ruta` y `tienda_primero`; `ruta` es nula para la invitada. En las plantillas (5.11): sin nombre, «una clienta» o «Una clienta»; `tienda_mensaje_nuevo` sin `ruta` lanza `PlantillaIncompleta`; en `te_contestamos`, el título es el asunto.
  - Por qué: `componer` solo lee el número del pedido (`componer.ts:379`), y los ayudantes de `procesar.ts` solo miran `pedido` en sus propios tipos (`entrega-corregida.ts:13`, `faltante.ts:29`, `sin-pena.ts:19`): así el aviso no carga dirección, pagos ni montos. La invitada abre su chat con el enlace privado (`botonChat`), no con una ruta. Un correo a la tienda sin el enlace al panel no le sirve a nadie: mejor que falle y quede anotado en el aviso (`procesar.ts:128-132`).
- **D28 · El texto de la alerta de `fotos_mensajes_por_borrar`.**
  - Qué: «Hay %s fotos de mensajes sin fila en mensajes/ (tope %s): revísalas antes de borrar.» (5.3, función 23).
  - Por qué: es la de `subidas_huerfanas` (`0036_pedido_confiable.sql:4469`) con el depósito del chat; quien la lea en Sentry ya conoce la forma.
- **D29 · «Mensajes» en el menú del panel.**
  - Qué: el contador `sinLeer` cuenta, con la sesión, las conversaciones con `tienda_sin_leer_desde` no nulo (`contarSinLeer`, 5.10); para el almacén vale 0 sin consultar. El ícono es 💬. La entrada va antes de «Envíos», que es lo mismo que después de «Comprobantes» (diseño 5.2). En el celular va en «Más»: `BARRA` no cambia.
  - Por qué: el diseño fija qué se cuenta y dónde va, pero no el ícono ni el ancla. El almacén no tiene la sección y la RLS no le dejaría leer nada. 💬 es el emoji que la tienda web ya cambió por el ícono `mensaje` (`src/components/ui/Icono.tsx:4-5` y `:10`).
- **D30 · Cómo crecen los archivos compartidos.**
  - Qué: «al final» y sin reordenar (sección 6); cada spec E2E tiene un solo `test.describe` principal, y las partes que siguen agregan sus `test(…)` antes de su `});` (5.12); en el chat no hay `after()`, `updateTag` ni `revalidateTag` (G16).
  - Por qué: los siete planes se escriben sin verse; con estas reglas, cada ancla sigue siendo válida cuando llega la parte siguiente. El chat no tiene caché que invalidar: lee cada 10 s.

### 7.6 Detalles de las interfaces (D31 a D41)

- **D31 · `canal.ts` arma sus propias rutas.** No importa `rutaPedido`. Por qué: `src/lib/acceso/cookie.ts:1` es `import "server-only"`, y a `canal.ts` lo importa `Conversacion`, que es de cliente. La ruta que arma es la misma (`cookie.ts:37-39`).
- **D32 · `reducir` con dos firmas.** La de hoy para el comprobante, y `{ siempre: true }` para el chat, que regresa `null` si no puede (5.8). Por qué: el comprobante se queda como hoy (si no la puede leer, sube el original), pero el chat nunca sube el original, que trae sus metadatos con la ubicación (diseño 8). Con `null`, la caja muestra `CHAT_FOTO_INVALIDA`, como pide el diseño para el HEIC que el navegador no abre.
- **D33 · Si «Mi pedido» no puede leer el chat, se queda con WhatsApp.** En el enlace, con `chat` nulo, `ctx.chat` es nulo (5.9). Por qué: mandar a la clienta a un chat que no cargó la dejaría sin cómo escribirnos; con `ctx.chat` nulo, «Mi pedido» queda como hoy.
- **D34 · «Mensajes» es el segundo renglón de «Mi cuenta».** Va después de «Mis pedidos» (5.9). Por qué: el diseño (4.1) no dice dónde, y casi todos los mensajes son sobre un pedido.
- **D35 · `textoBorrador` sin número.** `cancelar` sin un número revisado da «Quiero cancelar mi pedido.» (5.8). Por qué: en «Mi cuenta → Mensajes» el `?pedido=` puede no ser de su cuenta, y la página nunca pone en la caja texto de la URL (diseño 4.2).
- **D36 · `te_contestamos` sin pedido.** Sin número, el cuerpo no dice «sobre tu pedido» (5.11). Por qué: problema 5 de la sección 8.
- **D37 · `RUTA_FOTO` y `UUID` en `reglas.ts`.** Las acciones revisan la forma de una ruta y de un id antes de llamar a la base (5.8). Por qué: `RUTA_FOTO` es el CHECK de `mensajes_fotos.ruta` (diseño 6.1), y un id que no es uuid haría fallar la conversión en PostgREST con un error sin código. Así sale el código de negocio de 5.8 y no `ERROR_DESCONOCIDO`.
- **D38 · La simulación del chat va en la simulación general.** En este PR, `invariantesDelDia` suma las `violacionesChat` de las conversaciones de la corrida (5.12); por eso `clave` es siempre el id de la conversación. La simulación de 10,000 operaciones con el chat va después, en la simulación general de la tienda web. Por qué: problema 3 de la sección 8; el usuario pidió esa simulación para después del chat, y hacer una solo del chat la duplicaría.
- **D39 · «Revisar la cabeza» se hace al correr la cadena.** Ninguna tarea escribe `.superpowers/estado/cadena-revisada.txt` (5.14). Por qué: esa línea lleva el sha de la cabeza del PR (diseño 16.2, paso 2), y la cabeza cambia hasta P7·T9 y después, con la revisión del usuario. Los ensayos de P7·T7 lo prueban con su propio estado.
- **D40 · «Mi cuenta → Mensajes» con una lectura fallida.** Si `leerChatClienta(null)` regresa `null`, la página pinta la conversación vacía (5.9). Por qué: no suma un texto nuevo para el abogado, y la lectura de cada 10 s trae los mensajes en cuanto la base responda.
- **D41 · Los nombres en `src/app/panel/pedidos/[id]/page.tsx`.** `mensajesPedido` y `config` (P4·T7) y `paraConstancia` (P6·T7), en el mismo `Promise.all` (sección 6). Por qué: dos partes cambian la misma línea, y con los nombres fijos P6·T7 encuentra su ancla en lo que dejó P4·T7. `config` decide si salen los botones del chat (diseño 5.5: con la tienda apagada no salen).

## 8. Problemas del diseño

Cinco contradicciones o huecos reales del diseño, comprobados en esta rama. Ninguno cambia una decisión aprobada; cada uno se resuelve con una decisión de la sección 7.

1. **«Hoy»: la cola nueva no puede ir en el orden 24 si su tarjeta va segunda.**
   - Evidencia: el diseño 11 suma a `permisos` la fila `(24, 'mensajes_sin_contestar', …)` y pone la tarjeta «en segundo lugar, después de «Comprobantes por revisar»». Pero el orden de la base tiene que ser el de `COLAS`: `tests/integracion/tareas-hoy.test.ts:112` compara `t.colas` con `colasVisibles(rol)`, que filtra `Object.keys(COLAS)` (`src/lib/hoy/tareas.ts:271-273`). Y el de `TARJETAS` también: `tests/unit/hoy-tareas.test.ts:34` exige que `TARJETAS.flatMap((t) => t.colas)` sea igual a `Object.keys(COLAS)`. Con la fila en 24 y la tarjeta segunda, una de las dos pruebas falla.
   - Resolución (D8): la cola va en el orden 2 y las de hoy del 2 al 23 pasan al 3 a 24; `COLAS` y `TARJETAS` la ponen segunda. Se queda lo que ve la dueña (la tarjeta segunda) y solo cambia un número interno. Lo confirma el usuario (sección 9).
2. **«`abrirConversacionAction` (redirige)» no cabe en el patrón de los botones del panel.**
   - Evidencia: el diseño 7.4 la marca «(redirige)». Los botones del panel corren sus acciones con `useAccionPanel().ejecutar` (`src/app/panel/_componentes/accion-panel.tsx:31-52`): espera que la acción regrese `{ ok }`, atrapa cualquier error con `conFallo` (`src/lib/errores/codigos.ts:270-278`) y termina con una recarga dura, porque `router.refresh()` dentro de la transición de una Server Action puede no terminar nunca (bug de Next #86055, `accion-panel.tsx:20-24`; G23). Un `redirect()` en la acción tampoco regresa `{ ok }`, y también es una navegación del router dentro de esa transición.
   - Resolución (D17): la acción regresa el `id` y el botón navega con `window.location.assign` al mismo destino del diseño 5.5, `/panel/mensajes/<id>?pedido=<pedido_id>`.
3. **La simulación de 10,000 operaciones todavía no existe.**
   - Evidencia: la decisión 13 dice «La futura simulación de 10,000 operaciones incluye mensajes», y 15.3 describe sus revisiones «(después del chat)». En esta rama no hay ninguna: `tests/integracion/simulacion-mes.test.ts` simula 30 días (`:1-5`) y `tests/integracion/carga-negocio.test.ts` corre 1,000 flujos (`:44`). Sin un archivo donde vivan, las revisiones de 15.3 no las correría nadie.
   - Resolución (D38): `invariantesDelDia` suma C1 a C6 (`violacionesChat`), así que `simulacion-mes.test.ts` las revisa cada día (P7·T4). La simulación de 10,000 operaciones con el chat y las demás revisiones de 15.3 van en la simulación general de la tienda web, después de este PR (sección 9).
4. **Las pruebas no se limpian solas con las cascadas.**
   - Evidencia: el diseño cuenta con las cascadas para que lo del chat se vaya con su clienta o su pedido (6.1: `on delete cascade` en `conversaciones.cliente_id`, `conversaciones.pedido_id`, `mensajes.conversacion_id`, `mensajes_fotos.conversacion_id` y `mensajes_fotos.mensaje_id`) y no dice nada de la limpieza de las pruebas. Pero `limpiarPorMarca` borra con `session_replication_role = 'replica'` (`tests/helpers/limpieza.ts:6-10` y `:157`): sin disparadores ni llaves foráneas, las cascadas no corren. Cada corrida dejaría en la base compartida conversaciones que apuntan a clientas y pedidos que ya no existen, con sus mensajes y sus fotos, y las pruebas de la bandeja (su `total` y su orden) los verían. Los archivos del depósito `mensajes` no se van con ninguna cascada.
   - Resolución (D23): `limpiarPorMarca` borra lo del chat de forma explícita, de hijos a padres (los avisos del chat sin pedido, `mensajes_fotos`, `mensajes` y `conversaciones`), y las fotos con la API de Storage (5.12).
5. **El correo `te_contestamos` de una cuenta habla de un pedido que el aviso no tiene.**
   - Evidencia: la tabla del diseño 9 da el cuerpo «Tienes una respuesta de Saskesita sobre tu pedido SK-01023. Por seguridad, el mensaje no viene en este correo: léelo en «Mi pedido».» y, para la cuenta, «… léelo en Mi cuenta → Mensajes.». En la misma fila, el `pedido_id` del aviso de una cuenta es nulo: no hay número que poner. Lo mismo pasa con la opción 1, «Tienes un mensaje de Saskesita sobre tu pedido…».
   - Resolución (D36): sin número, el cuerpo omite «sobre tu pedido …»: «Tienes una respuesta de Saskesita. Por seguridad, el mensaje no viene en este correo: léelo en Mi cuenta → Mensajes.» (5.11). Va a «Textos nuevos para el abogado» y lo confirma el usuario (sección 9).

## 9. Dudas para el usuario: resueltas

**El 2026-12-28 el usuario contestó «sí a todo»** a las preguntas del chat: se quedan las excepciones de la decisión 15 (contra entrega, pie, ticket y el error de Mercado Pago); cuando la tienda escribe primero va la opción 1 («Saskesita te escribió»); la CLABE nunca se registra por mensaje y `registrar_eleccion_compensacion` no cambia; el hueco de la cuota de MB de los comprobantes y una forma de borrar una cuenta desde el panel van en un PR aparte, después del chat y antes de encender.

**Las tres dudas técnicas de este contrato las resolvió Claude el 2026-12-29:**
1. **«Mensajes sin contestar» va segunda en «Hoy»** (D8), como pide el diseño 11: la cola va en el orden 2 y las de hoy del 2 al 23 pasan al 3 a 24. Lo que ve la dueña es lo aprobado; solo cambia un número interno.
2. **La simulación de 10,000 operaciones con el chat va en la simulación general** (D38), que el usuario pidió para después del chat. En este PR, C1 a C6 entran en `invariantesDelDia` (P7·T4).
3. **El correo `te_contestamos` de una cuenta** (D36) dice «Tienes una respuesta de Saskesita. Por seguridad, el mensaje no viene en este correo: léelo en Mi cuenta → Mensajes.», o «Tienes un mensaje de Saskesita. …» si la tienda escribió primero. Va a «Textos nuevos para el abogado».
