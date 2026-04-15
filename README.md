# reclutalia-aws-branch-creator

Script de Node que automatiza la creación de ramas en repositorios de AWS CodeCommit.

## Flujo

1. Lee la lista de repositorios desde `repos.txt`
2. Login automático en AWS (con MFA manual en el browser)
3. Cross-account switch al rol Manager
4. Para cada repo: navega a la página de branches, crea la rama `feature/dsi-2026` desde `dev`
5. Al terminar, el browser queda abierto hasta que se cierre con Ctrl+C

## Setup

```bash
npm install
cp .env.example .env
# Editar .env con tus credenciales
```

## Archivos de datos

En `src/data/` hay dos archivos:

- `repos.txt` — Lista de repositorios a procesar (uno por línea). Las líneas vacías y con `#` se ignoran.
- `completed.txt` — Se genera automáticamente. Cada repo donde se creó la rama exitosamente se agrega aquí. Al re-ejecutar el script, estos repos se omiten.

```
# src/data/repos.txt
reclutalia-ws-us-file-uploader
reclutalia-ws-us-another-lambda
```

Si quieres reprocesar todo, simplemente vacía `completed.txt`.

## Uso

```bash
# Desarrollo
npm run dev

# Producción
npm run build
npm start
```

## Variables de entorno

| Variable | Requerida | Default | Descripción |
|---|---|---|---|
| `AWS_LOGIN_URL` | ✅ | — | URL de login de AWS |
| `AWS_USERNAME` | ✅ | — | Usuario de AWS |
| `AWS_PASSWORD` | ✅ | — | Contraseña de AWS |
| `AWS_ACCOUNT_ID` | No | `""` | Account ID/alias |
| `ROLE_MANAGER_URL` | No | URL default | URL de switch role a Manager |
| `BRANCH_NAME` | No | `feature/dsi-2026` | Nombre de la rama a crear |
| `BRANCH_FROM` | No | `dev` | Rama origen |
| `AWS_REGION` | No | `us-east-1` | Región de AWS |
| `REPOS_FILE` | No | `src/data/repos.txt` | Archivo con lista de repos |
| `COMPLETED_FILE` | No | `src/data/completed.txt` | Archivo de repos ya procesados |
| `HEADLESS` | No | `false` | Ejecutar browser sin UI |
