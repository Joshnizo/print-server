# Servidor local de impresión (Windows)


## Para qué sirve

Las apps web no pueden imprimir directamente al spooler de Windows. Este servidor:

- expone `GET /printers` para listar impresoras;
- expone `POST /print` para imprimir un PDF (cuerpo JSON: `{ "pdf": "<base64>", "printer": "Nombre opcional" }`).

Por defecto escucha en **`127.0.0.1:3939`** (solo esta máquina). Cada usuario o puesto de trabajo debe tener **su propia** instancia en marcha si imprime desde el navegador en esa PC.

## Requisitos

- Windows (usa `pdf-to-printer`).
- [Node.js](https://nodejs.org/) **18 o superior**.

## Uso rápido

```bash
npm install
npm start
```

Variables opcionales:

| Variable | Descripción |
|----------|-------------|
| `PORT`   | Puerto (por defecto **3939**). |

En la aplicación web, la URL del servidor se configura con:

`NEXT_PUBLIC_PRINT_SERVER_URL` (por defecto `http://127.0.0.1:3939`).

## Publicar como repositorio aparte en GitHub

Así no mezclas nada con el repo principal de MSW:

1. En GitHub: **New repository** → nombre sugerido, por ejemplo `bueso-print-server` o `local-print-server` → **sin** README ni .gitignore (ya existen aquí).
2. En tu máquina, dentro de esta carpeta `print-server` (solo los archivos fuente: `server.js`, `package.json`, `README.md`, `scripts/`, `.gitignore`, etc. — **no** hace falta subir `node_modules/` ni `dist/`):

   ```bash
   cd print-server
   git init
   git add .
   git commit -m "Initial commit: local print server for Windows"
   git branch -M main
   git remote add origin https://github.com/TU_ORG/TU_REPO.git
   git push -u origin main
   ```

3. Comparte la URL del repo con quien deba instalarlo; cada quien clona, `npm install`, `npm start` en su PC.

### Qué **no** subas al repo

- `node_modules/` (ya está en `.gitignore`)
- `dist/` si solo usas distribución local (está ignorado)
- credenciales o `.env` con datos sensibles

## Actualizar el servidor

Los cambios de API o dependencias se versionan **solo** en este repo: bump de versión en `package.json`, changelog si lo usan, y quienes tengan el servidor hacen `git pull` + `npm install` cuando ustedes publiquen un release.

## Contrato HTTP (para integradores)

- **GET /** — JSON de estado y rutas.
- **GET /printers** — `{ "ok": true, "printers": [ { "name", "deviceId", "paperSizes" }, ... ] }`
- **POST /print** — body `{ "pdf": "<base64>", "printer": "<nombre exacto opcional>" }` → `{ "ok": true }` o error.

## Licencia

Defínala su organización en este repo si hace falta (este README no impone una).
