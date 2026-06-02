# AWS CodeCommit Branch Creator

> Automatiza la creación masiva de ramas en múltiples repositorios de AWS CodeCommit vía browser automation — resuelve la ausencia de API pública para esta operación en la consola web de AWS.

---

## Problem / Goal

AWS CodeCommit no expone una forma nativa de crear ramas en lote desde CLI o API sin configurar credenciales Git por repo. En equipos con decenas de microservicios, crear una rama de release en todos los repositorios manualmente en la consola web consume tiempo y es propenso a errores.

**Este script resuelve eso:** recibe una lista de repos, hace login una sola vez en AWS Console (con MFA), y crea la rama configurada en cada uno de forma secuencial y desatendida — registrando el progreso para poder re-ejecutar sin duplicar trabajo.

---

## Architecture

```
┌─────────────────────────────────────────────────────────┐
│                        main.ts                          │
│  - Lee repos.txt                                        │
│  - Filtra completed.txt + not-found.txt (idempotencia)  │
│  - Orquesta el flujo y persiste resultados              │
└───────────────────┬─────────────────────────────────────┘
                    │
                    ▼
┌─────────────────────────────────────────────────────────┐
│                   AWSBrowser (browser.ts)                │
│                                                         │
│  start()          → Lanza Chromium, restaura sesión     │
│  isLoggedIn()     → Verifica sesión activa              │
│  login()          → Llena usuario/contraseña + MFA      │
│  switchRole()     → Cross-account a devops/Manager      │
│  createBranch()   → Navega al repo, abre modal,         │
│                     selecciona rama origen, confirma    │
└─────────────────────────────────────────────────────────┘
                    │
                    ▼
┌─────────────────────────────────────────────────────────┐
│              Control de estado (src/data/)               │
│                                                         │
│  repos.txt        → Input: repos a procesar             │
│  completed.txt    → Output: ramas creadas exitosamente  │
│  not-found.txt    → Output: repos inexistentes en CC    │
└─────────────────────────────────────────────────────────┘
```

**Decisiones de diseño relevantes:**

- **Sesión persistida en `aws_session.json`** — Playwright guarda cookies/localStorage entre ejecuciones, evitando re-login y re-MFA en runs consecutivos.
- **Idempotencia por archivos de control** — `completed.txt` y `not-found.txt` actúan como checkpoints. Una ejecución interrumpida retoma desde donde quedó.
- **`getByRole("dialog", { name: "Create branch" })`** — AWS Console renderiza múltiples `div[role="dialog"]` simultáneamente (cookies, modales ocultos, etc.). Identificar el dialog correcto por nombre semántico evita conflictos de selectors.
- **Fallback de 4 estrategias para el dropdown de Cloudscape** — El componente Select de AWS Cloudscape renderiza su listbox en un portal fuera del dialog; se necesita coordinar búsqueda DOM + click por coordenadas para interactuar con él correctamente.
- **MutationObserver inyectado en `addInitScript`** — Auto-cierra el modal de feedback de AWS que aparece aleatoriamente durante el login, sin depender de timing.

---

## Tech Stack

| Capa | Tecnología |
|---|---|
| Runtime | Node.js 22 + TypeScript 5 (ESM, Node16 modules) |
| Browser automation | Playwright 1.59 (Chromium) |
| Logging | Winston — consola + archivo por ejecución |
| Config | dotenv con validación de variables requeridas en startup |
| Build | `tsc` → `dist/` |
| Dev runner | `tsx` (sin build para desarrollo) |

---

## Local Setup

```bash
# 1. Instalar dependencias
npm install

# 2. Configurar entorno
cp .env.example .env
# Editar .env con tus credenciales de AWS

# 3. Agregar repos a procesar
# Editar src/data/repos.txt — un repo por línea, # para comentarios
```

**.env requerido:**

```env
AWS_LOGIN_URL=https://your-account.signin.aws.amazon.com/console
AWS_USERNAME=your_username
AWS_PASSWORD=your_password
ROLE_MANAGER_URL=https://signin.aws.amazon.com/switchrole?roleName=devops/Manager&account=your-account
```

---

## Usage

```bash
# Con hot-reload (desarrollo)
npm run dev

# Build + ejecución (producción)
npm run build
npm start
```

**Flujo en ejecución:**

1. El browser se abre en modo visible
2. Si no hay sesión guardada, hace login automático
3. Cuando aparece la pantalla de MFA → **ingresar el código manualmente** (30 segundos de espera)
4. El script procesa cada repo secuencialmente y loguea el progreso
5. Al terminar, el browser queda abierto — `Ctrl+C` para cerrar

**Re-ejecución parcial:** los repos en `completed.txt` y `not-found.txt` se omiten automáticamente. Para reprocesar todo, vaciar esos archivos.

---

## Project Structure

```
src/
├── main.ts           # Entry point y orquestación
├── config.ts         # Validación de env vars en startup (fail-fast)
├── types.ts          # BranchResult interface
├── logger.ts         # Winston — console + file transport por ejecución
└── aws/
    └── browser.ts    # AWSBrowser — toda la interacción con el browser

src/data/
├── repos.txt         # Input: repos a procesar
├── completed.txt     # Auto-generado: repos procesados exitosamente
└── not-found.txt     # Auto-generado: repos inexistentes en CodeCommit

logs/                 # Auto-generado: execution_YYYY-MM-DD_HH-mm-ss.txt
```

---

## Environment Variables

| Variable | Required | Default | Description |
|---|---|---|---|
| `AWS_LOGIN_URL` | ✅ | — | URL de login de AWS SSO o IAM |
| `AWS_USERNAME` | ✅ | — | Usuario |
| `AWS_PASSWORD` | ✅ | — | Contraseña |
| `AWS_ACCOUNT_ID` | No | `""` | Account ID o alias (si el login lo pide) |
| `ROLE_MANAGER_URL` | ✅ | — | URL de switch role (incluye account + role name) |
| `BRANCH_NAME` | No | `feature/dsi-2026` | Nombre de la rama a crear |
| `BRANCH_FROM` | No | `dev` | Rama origen |
| `AWS_REGION` | No | `us-east-1` | Región de CodeCommit |
| `REPOS_FILE` | No | `src/data/repos.txt` | Path al archivo de repos |
| `COMPLETED_FILE` | No | `src/data/completed.txt` | Path al checkpoint de completados |
| `NOT_FOUND_FILE` | No | `src/data/not-found.txt` | Path al checkpoint de no encontrados |
| `HEADLESS` | No | `false` | `true` para correr sin UI (requiere MFA pre-autenticado) |

---

## Engineering Practices

**Type safety:**
- Validación de env vars requeridas en startup con `required()` — el proceso falla inmediatamente con mensaje claro si falta alguna, no en tiempo de ejecución.
- `config` exportado como `const` para inferencia completa de tipos.

**Idempotencia:**
- Los archivos `completed.txt` y `not-found.txt` son la fuente de verdad del estado. El script puede interrumpirse y retomarse sin efectos secundarios.

**Observability:**
- Cada ejecución genera `logs/execution_YYYY-MM-DD_HH-mm-ss.txt` con la traza completa.
- Screenshots automáticos en caso de error de interacción (`error_*.png`).
- Logs de diagnóstico del estado del dropdown antes de cada intento de selección.

**Validar TypeScript sin build:**
```bash
npm run validate   # npx tsc --noEmit
```

**Sin credenciales en código:**
- `.env` en `.gitignore`
- `aws_session.json` en `.gitignore`
- `config.ts` no tiene valores sensibles hardcodeados

---

## Roadmap

- [ ] **Paralelización por batches** — actualmente secuencial; con múltiples páginas del browser se podría procesar N repos en paralelo.
- [ ] **Integración con CodeCommit API** — cuando la operación sea expuesta vía SDK, reemplazar browser automation por llamadas directas con `@aws-sdk/client-codecommit`.
- [ ] **Modo dry-run** — simular el flujo sin hacer cambios reales, útil para validar la lista de repos antes de ejecutar en producción.
- [ ] **Notificación al finalizar** — enviar resumen de ejecución por Slack o Telegram.
- [ ] **CI/CD con GitHub Actions** — ejecutar el script en un runner con acceso a red interna + sesión AWS pre-configurada.
- [ ] **Soporte multi-cuenta** — actualmente asume un solo rol Manager; generalizar para operar sobre múltiples cuentas en una sola ejecución.
