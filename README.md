# reclutalia-aws-branch-creator

Script de Node.js que automatiza la creación de ramas en repositorios de AWS CodeCommit usando browser automation (Playwright).

## Flujo

1. Lee la lista de repositorios desde `repos.txt`
2. Filtra repos ya procesados (`completed.txt`) y no encontrados (`not-found.txt`)
3. Login automático en AWS Console (con MFA manual en el browser)
4. Cross-account switch al rol `devops/Manager`
5. Para cada repo: navega a la página de branches, crea la rama configurada desde la rama origen
6. Registra resultados en los archivos de control
7. Al terminar, el browser queda abierto hasta Ctrl+C

## Setup

```bash
npm install
cp .env.example .env
# Editar .env con tus credenciales
```

## Estructura

```
src/
├── main.ts              # Entry point — orquesta el flujo completo
├── config.ts            # Configuración desde .env con validación
├── types.ts             # Interfaces (BranchResult)
├── logger.ts            # Logger con Winston (consola + archivo por ejecución)
├── aws/
│   └── browser.ts       # Clase AWSBrowser — login, switch role, crear rama
└── data/
    ├── repos.txt        # Lista de repos a procesar (uno por línea)
    ├── completed.txt    # Repos donde se creó la rama exitosamente (auto-generado)
    └── not-found.txt    # Repos que no existen en CodeCommit (auto-generado)

logs/                    # Logs de cada ejecución (auto-generado, en .gitignore)
```

## Archivos de datos

En `src/data/`:

- **`repos.txt`** — Lista de repositorios a procesar (uno por línea). Las líneas vacías y con `#` se ignoran.
- **`completed.txt`** — Auto-generado. Repos donde la rama se creó exitosamente. Se omiten en re-ejecuciones.
- **`not-found.txt`** — Auto-generado. Repos que no existen en CodeCommit. Se omiten en re-ejecuciones.

```
# src/data/repos.txt
reclutalia-ws-us-file-uploader
reclutalia-ws-us-another-lambda
```

Para reprocesar todo, vacía `completed.txt` y `not-found.txt`.

## Uso

```bash
# Desarrollo (usa tsx, no requiere build)
npm run dev

# Producción
npm run build
npm start

# Validar TypeScript (sin generar archivos)
npm run validate
```

## Logs

Cada ejecución genera un archivo de log en `logs/` con el formato:

```
logs/execution_2026-05-26_19-02-17.txt
```

Contiene la misma salida que la consola. La carpeta está en `.gitignore`.

## Variables de entorno

| Variable | Requerida | Default | Descripción |
|---|---|---|---|
| `AWS_LOGIN_URL` | ✅ | — | URL de login de AWS |
| `AWS_USERNAME` | ✅ | — | Usuario de AWS |
| `AWS_PASSWORD` | ✅ | — | Contraseña de AWS |
| `AWS_ACCOUNT_ID` | No | `""` | Account ID/alias |
| `ROLE_MANAGER_URL` | ✅ | — | URL de switch role a Manager |
| `BRANCH_NAME` | No | `feature/dsi-2026` | Nombre de la rama a crear |
| `BRANCH_FROM` | No | `dev` | Rama origen |
| `AWS_REGION` | No | `us-east-1` | Región de AWS |
| `REPOS_FILE` | No | `src/data/repos.txt` | Archivo con lista de repos |
| `COMPLETED_FILE` | No | `src/data/completed.txt` | Archivo de repos ya procesados |
| `NOT_FOUND_FILE` | No | `src/data/not-found.txt` | Archivo de repos no encontrados |
| `HEADLESS` | No | `false` | Ejecutar browser sin UI |

## Notas

- El script es idempotente: se puede re-ejecutar sin duplicar trabajo gracias a los archivos de control.
- El MFA se ingresa manualmente en el browser (hay 30 segundos de espera).
- Si un repo no existe en CodeCommit, se registra en `not-found.txt` y se continúa con el siguiente.
- Se toman screenshots automáticos en caso de error (`error_*.png`).
