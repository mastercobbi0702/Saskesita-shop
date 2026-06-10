# Saskesita — Flujo de trabajo, ramas y despliegue seguro

_Objetivo: que **un cambio hecho en local NUNCA pueda tumbar producción**. Se logra con 3 candados: ramas + CI obligatorio + despliegue por Git con entornos separados._

---

## ⚠️ El riesgo que estamos eliminando
Hasta ahora: todo se commiteaba directo a `main` y producción se publicaba con `vercel --prod`, **que sube lo que haya en tu carpeta local en ese momento** (aunque esté a medias o roto). Eso es justo lo que NO queremos.

---

## 🌳 Ramas

| Rama | Para qué | Entorno |
|------|----------|---------|
| **`main`** | **Producción.** Protegida: solo entra código por PR con CI en verde. **Nunca se trabaja directo aquí.** | Vercel **Production** + Supabase **producción** |
| **`staging`** | Pre-producción / integración. Aquí se prueba todo junto antes de producción. | Vercel **Preview** (URL de staging) + Supabase **staging** |
| **`feat/*` / `fix/*`** | Una rama por cada cambio o arreglo. | Vercel **Preview** (URL temporal por rama/PR) |

## 🔁 Cómo hacer un cambio SIN miedo (paso a paso)
```bash
# 1) Partir de staging actualizado
git checkout staging && git pull

# 2) Rama de trabajo para el cambio
git checkout -b feat/mi-cambio

# 3) Programar, y validar EN LOCAL antes de subir
cd saskesita
npm run lint && npx tsc --noEmit && npm run build && npm run test:e2e

# 4) Commit + push de la rama
git add -A && git commit -m "feat: mi cambio"
git push -u origin feat/mi-cambio

# 5) Abrir PR  feat/mi-cambio -> staging  (CI valida solo)
#    Vercel crea una URL de Preview para revisarlo en vivo, aislado.

# 6) Si se ve bien, merge a staging  ->  se actualiza el Preview de staging
#    (que apunta a la BD de staging, NO a la real).

# 7) Cuando staging esté validado:  PR  staging -> main
#    Al fusionar, Vercel publica PRODUCCIÓN automáticamente.
```
**Regla de oro:** producción solo cambia al fusionar en `main` (con CI verde). Nada de `vercel --prod` desde local.

---

## 🔒 Los 3 candados (configuración — una sola vez)

### Candado 1 — Proteger `main` en GitHub
GitHub → repo **Saskesita-shop** → **Settings → Branches → Add branch ruleset/rule** para `main`:
- ✅ **Require a pull request before merging** (no se puede empujar directo a `main`).
- ✅ **Require status checks to pass** → selecciona el check **“Build, tipos y lint”** (el CI). Así, código que no compila/lint/tipos **no puede** entrar a producción.
- (Opcional) Require branches to be up to date before merging.

> Si me autorizas el `gh` (`! gh auth login`), puedo aplicar esta protección por API yo mismo.

### Candado 2 — Despliegue por Git en Vercel (en vez de `vercel --prod` manual)
Vercel → proyecto **saskesita-shop** → **Settings → Git**:
- **Connect** el repo de GitHub `mastercobbi0702/Saskesita-shop`.
- **Production Branch = `main`**. (Root Directory ya es `saskesita/`.)
- Resultado: push a `main` → **Producción**; cualquier otra rama/PR → **Preview** (URL aislada, sin tocar prod). El `vercel --prod` manual queda solo como respaldo de emergencia.

### Candado 3 — Entornos separados (datos)
- **Supabase**: crear un **2º proyecto** “saskesita-staging” (gratis) y correr ahí las migraciones `0001`–`0010` + seed. Así staging tiene su propia base y **nunca** tocas datos reales al probar. Pasos en **`AMBIENTES-Y-VARIABLES.md`**.
- **Vercel → Settings → Environment Variables**: define las variables por entorno — **Production** apunta al Supabase real; **Preview** apunta al Supabase de staging. Tabla completa en `AMBIENTES-Y-VARIABLES.md`.

---

## ✅ Estado de implementación
- [x] Rama **`staging`** creada (a partir de `main`).
- [x] CI corre en push/PR a **`main` y `staging`** (`.github/workflows/ci.yml`).
- [x] Guía de entornos y variables (`AMBIENTES-Y-VARIABLES.md`).
- [x] **Candado 2 ✅** — Vercel ↔ Git conectado: **Production = `main`**, **Root Directory = `saskesita`**, Previews por rama. Validado (push a `staging` → Preview READY). **Ya NO se usa `vercel --prod` manual; producción se publica SOLO desde `main`.**
- [x] **Candado 1 (parcial) ✅** — **hook local `pre-push`** instalado (`.githooks/pre-push`): corre lint + tipos antes de cada push y aborta si fallan. Actívalo en otro clon con `git config core.hooksPath .githooks` (salta una emergencia con `git push --no-verify`).
- [ ] **Candado 1 (server-side)** — proteger `main` en GitHub requiere **Pro** en repos privados (~$4/mes). Pendiente para enforcement duro.
- [ ] **Candado 3** — 2º proyecto Supabase (staging) + variables por entorno (`AMBIENTES-Y-VARIABLES.md`).

> Recordatorio del flujo: trabaja en `feat/*` → PR a `staging` (Preview) → PR `staging`→`main` → al fusionar, **Vercel publica producción solo**. Nada de `vercel --prod` desde local.
