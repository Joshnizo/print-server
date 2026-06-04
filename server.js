/**
 * ═══════════════════════════════════════════════════════════════════════════════
 * SERVIDOR LOCAL DE IMPRESIÓN (Windows)
 * ═══════════════════════════════════════════════════════════════════════════════
 *
 * ¿Qué hace este programa?
 *   Es un servidor pequeño que corre en cada PC con Windows. La aplicación web
 *   (por ejemplo bueso-login) le envía un PDF y este servidor lo manda a la
 *   impresora de esa PC. Así el usuario puede imprimir con un solo clic sin
 *   usar el diálogo del navegador.
 *
 * ¿Por qué "local"?
 *   Solo escucha en 127.0.0.1 (localhost), es decir, en la misma máquina.
 *   Cada PC tiene su propia copia del servidor; no hay un solo servidor para
 *   todas las PCs.
 *
 * ¿Qué pasa si hay varias PCs o dos peticiones a la vez?
 *   Varias PCs: cada una tiene su 127.0.0.1, así que no se molestan.
 *   Dos peticiones a la vez en la misma PC: cada una usa un archivo temporal
 *   con nombre distinto y Windows encola los trabajos en la impresora; es seguro.
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 */

// -----------------------------------------------------------------------------
// LIBRERÍAS (dependencias)
// -----------------------------------------------------------------------------
// express: crea el servidor HTTP y las rutas (GET /printers, POST /print, etc.)
const express = require("express");
// pdf-to-printer: en Windows, recibe la ruta de un PDF y lo envía a la impresora
const { print, getPrinters } = require("pdf-to-printer");
// fs: leer y escribir archivos (guardar el PDF en un temporal, luego borrarlo)
const fs = require("fs");
// path: construir rutas de archivos correctas en cualquier Windows (ej. C:\Temp\archivo.pdf)
const path = require("path");
// os: nos da la carpeta temporal del sistema (ej. C:\Users\...\AppData\Local\Temp)
const os = require("os");
// child_process: ejecutar PowerShell como fallback para listar impresoras
const { execFile } = require("child_process");
const { centerPdfPagesOnLetter } = require("./center-pdf-on-letter");

// -----------------------------------------------------------------------------
// CONFIGURACIÓN DEL SERVIDOR
// -----------------------------------------------------------------------------
// Puerto donde escuchamos. 3939 es el que usa la app web por defecto.
// Si quieres otro, puedes poner PORT=3940 npm start (variable de entorno).
const PORT = Number(process.env.PORT) || 3939;
// 127.0.0.1 = "esta misma máquina". Así nadie desde otra PC puede llamarnos (seguridad).
const HOST = "127.0.0.1";

// Creamos la "app" de Express; a partir de aquí añadimos rutas y reglas.
const app = express();

// -----------------------------------------------------------------------------
// FUNCIÓN DE LOG (para depurar)
// -----------------------------------------------------------------------------
// Escribe en la consola con la hora exacta. Así sabemos cuándo pasó cada cosa
// y podemos ver en la consola del servidor si llegó la petición, si hubo error, etc.
function log(...args) {
  const ts = new Date().toISOString();
  console.log(`[${ts}]`, ...args);
}

/**
 * Fallback para listar impresoras usando PowerShell cuando pdf-to-printer falla.
 * Devuelve un arreglo compatible con la respuesta del endpoint.
 */
function getPrintersWithPowerShell() {
  const psScript = [
    "$ErrorActionPreference = 'Stop'",
    "$printers = Get-CimInstance Win32_Printer | Select-Object Name, DeviceID",
    "$printers | ConvertTo-Json -Compress",
  ].join("; ");

  return new Promise((resolve, reject) => {
    execFile("powershell.exe", ["-NoProfile", "-Command", psScript], { windowsHide: true }, (err, stdout, stderr) => {
      if (err) {
        const detail = stderr?.toString()?.trim() || err.message;
        return reject(new Error(`PowerShell no pudo listar impresoras: ${detail}`));
      }

      const raw = stdout?.toString()?.trim();
      if (!raw) return resolve([]);

      try {
        const parsed = JSON.parse(raw);
        const rows = Array.isArray(parsed) ? parsed : [parsed];
        const normalized = rows
          .filter((p) => p && typeof p.Name === "string" && p.Name.trim())
          .map((p) => ({
            name: p.Name.trim(),
            deviceId: typeof p.DeviceID === "string" ? p.DeviceID : undefined,
            paperSizes: [],
          }));
        resolve(normalized);
      } catch (parseErr) {
        reject(new Error(`No se pudo parsear la salida de PowerShell: ${parseErr.message}`));
      }
    });
  });
}

// -----------------------------------------------------------------------------
// SEGURIDAD: solo aceptar peticiones desde esta misma PC (localhost)
// -----------------------------------------------------------------------------
// Si alguien desde otra computadora intenta llamar a nuestro servidor, le
// respondemos 403 (prohibido). Así evitamos que extraños nos envíen cosas
// a imprimir. req.ip nos dice desde qué IP viene la petición; si es 127.0.0.1
// o ::1 es esta máquina.
app.use((req, res, next) => {
  const remote = req.ip || req.connection?.remoteAddress || "";
  const isLocal =
    remote === "127.0.0.1" ||
    remote === "::1" ||
    remote === "::ffff:127.0.0.1" ||
    req.hostname === "localhost";
  if (!isLocal) {
    return res.status(403).json({ error: "Solo se aceptan peticiones desde localhost" });
  }
  next();
});

// -----------------------------------------------------------------------------
// CORS (permiso para que el navegador nos llame desde otra URL/puerto)
// -----------------------------------------------------------------------------
// La app web corre en otro puerto (ej. 3000). Por seguridad, el navegador
// solo deja que una página de un sitio llame a otro sitio si el servidor
// dice "está permitido" con unas cabeceras especiales (CORS). Aquí decimos:
// permitimos cualquier origen (*), métodos GET/POST/OPTIONS y la cabecera
// Content-Type. Sin esto, el fetch desde la web fallaría.
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Max-Age": "86400",
};

// Antes de un POST, el navegador a veces envía una petición OPTIONS (preflight).
// Respondemos 200 con las cabeceras CORS para que el navegador permita el POST.
app.options("*", (req, res) => {
  res.status(200).set(corsHeaders).end();
});

// En todas las respuestas ponemos las cabeceras CORS para que el navegador
// no bloquee la respuesta.
app.use((req, res, next) => {
  res.set(corsHeaders);
  next();
});

// -----------------------------------------------------------------------------
// LEER EL CUERPO DE LAS PETICIONES COMO JSON
// -----------------------------------------------------------------------------
// Cuando la web hace POST con body JSON { pdf: "...", printer: "..." },
// Express debe parsear ese JSON. limit: "50mb" permite PDFs grandes en base64.
app.use(express.json({ limit: "50mb" }));

// -----------------------------------------------------------------------------
// RUTA: GET /printers — Listar impresoras disponibles
// -----------------------------------------------------------------------------
// La app web llama a esta ruta para mostrar un desplegable de impresoras
// (para que el usuario elija la impresora por defecto). Usamos la librería
// pdf-to-printer que pregunta a Windows por la lista de impresoras.
app.get("/printers", async (req, res) => {
  log("[GET /printers] Petición recibida");
  try {
    let printers = [];
    try {
      printers = await getPrinters();
      log("[GET /printers] Impresoras encontradas con pdf-to-printer:", printers.length, printers.map((p) => p.name));
    } catch (primaryErr) {
      console.warn("[GET /printers] getPrinters() falló, intentando fallback con PowerShell:", primaryErr.message);
      printers = await getPrintersWithPowerShell();
      log("[GET /printers] Impresoras encontradas con PowerShell:", printers.length, printers.map((p) => p.name));
    }

    res.json({
      ok: true,
      printers: printers.map((p) => ({
        name: p.name,
        deviceId: p.deviceId,
        paperSizes: p.paperSizes || [],
      })),
    });
  } catch (err) {
    console.error("[GET /printers] Error listando impresoras:", err.message);
    console.error("[GET /printers] Stack:", err.stack);
    res.status(500).json({
      ok: false,
      error: err.message || "Error al obtener impresoras",
    });
  }
});

const VALID_PRINT_ORIENTATIONS = ["portrait", "landscape"];
const VALID_PRINT_SCALES = ["noscale", "shrink", "fit"];

/**
 * Aplica orientation/scale del body a las opciones de pdf-to-printer.
 */
function applyPrintJobOptionsFromBody(options, body) {
  const orientation =
    body?.orientation && typeof body.orientation === "string"
      ? body.orientation.trim().toLowerCase()
      : null;
  if (orientation) {
    if (VALID_PRINT_ORIENTATIONS.includes(orientation)) {
      options.orientation = orientation;
    } else {
      log(
        "[POST /print] ADVERTENCIA: orientation inválida (use portrait o landscape):",
        body.orientation,
      );
    }
  }

  const scale =
    body?.scale && typeof body.scale === "string"
      ? body.scale.trim().toLowerCase()
      : null;
  if (scale) {
    if (VALID_PRINT_SCALES.includes(scale)) {
      options.scale = scale;
    } else {
      log(
        "[POST /print] ADVERTENCIA: scale inválido (use noscale, shrink o fit):",
        body.scale,
      );
    }
  }

  const paperSize =
    body?.paperSize && typeof body.paperSize === "string"
      ? body.paperSize.trim()
      : null;
  if (paperSize) {
    options.paperSize = paperSize;
  }

  if (body?.monochrome === true || body?.monochrome === "true") {
    options.monochrome = true;
  }
}

// -----------------------------------------------------------------------------
// RUTA: POST /print — Recibir un PDF en base64 e imprimirlo
// -----------------------------------------------------------------------------
// La app web convierte el PDF a texto base64 y nos lo envía aquí. Nosotros:
// 1) Lo decodificamos a bytes, 2) Lo guardamos en un archivo temporal,
// 3) Le decimos a Windows que imprima ese archivo, 4) Borramos el temporal.
// Cada petición usa un nombre de archivo distinto (fecha + random), así que
// si llegan dos peticiones a la vez no se pisan.
app.post("/print", async (req, res) => {
  const { pdf: pdfBase64, printer } = req.body;

  log("[POST /print] Petición recibida. body keys:", Object.keys(req.body || {}));
  log("[POST /print] printer:", printer ?? "(no enviado, se usará impresora por defecto)");
  log(
    "[POST /print] orientation:",
    req.body?.orientation ?? "(no enviado)",
    "scale:",
    req.body?.scale ?? "(no enviado)",
    "paperSize:",
    req.body?.paperSize ?? "(no enviado)",
    "monochrome:",
    req.body?.monochrome ?? "(no enviado)",
    "centerOnLetter:",
    req.body?.centerOnLetter ?? "(no enviado)",
  );

  // Validar: tiene que venir el campo "pdf" y ser un string (el base64).
  if (!pdfBase64 || typeof pdfBase64 !== "string") {
    log("[POST /print] ERROR: falta campo 'pdf' o no es string");
    return res.status(400).json({
      ok: false,
      error: "Se requiere el campo 'pdf' en base64",
    });
  }

  log("[POST /print] Longitud del base64 recibido:", pdfBase64.length);

  let tmpPath = null;
  try {
    // Convertir el texto base64 a bytes (Buffer). Así tenemos el PDF en memoria.
    const buf = Buffer.from(pdfBase64, "base64");
    log("[POST /print] Buffer decodificado, tamaño (bytes):", buf.length);

    if (buf.length === 0) {
      log("[POST /print] ERROR: buffer vacío después de decodificar");
      return res.status(400).json({ ok: false, error: "El PDF en base64 está vacío" });
    }

    // Los PDFs válidos empiezan con "%PDF". Comprobamos por si acaso nos enviaron
    // algo que no es un PDF (así en la consola vemos advertencias).
    const header = buf.slice(0, 8).toString("utf8");
    log("[POST /print] Primeros bytes del archivo:", JSON.stringify(header));
    if (!header.startsWith("%PDF")) {
      log("[POST /print] ADVERTENCIA: el contenido no parece un PDF válido (no empieza con %PDF)");
    }

    let printBuf = buf;
    const centerOnLetter =
      req.body?.centerOnLetter === true || req.body?.centerOnLetter === "true";
    if (centerOnLetter) {
      log("[POST /print] Centrando cada página del PDF en hoja Carta...");
      printBuf = await centerPdfPagesOnLetter(buf);
      log("[POST /print] PDF recompuesto, tamaño (bytes):", printBuf.length);
    }

    // Guardar el PDF en un archivo temporal. La impresora de Windows necesita
    // un archivo en disco, no acepta los bytes directamente. Usamos la carpeta
    // temporal del sistema (ej. C:\Users\...\AppData\Local\Temp) y un nombre
    // único (fecha + número aleatorio) para no pisar otro archivo si hay dos
    // peticiones a la vez.
    const tmpDir = os.tmpdir();
    tmpPath = path.join(tmpDir, `print-${Date.now()}-${Math.random().toString(36).slice(2)}.pdf`);
    fs.writeFileSync(tmpPath, printBuf, { flag: "w" });
    log("[POST /print] PDF guardado en temporal:", tmpPath);

    // Opciones para la impresora: silent: true para no mostrar ventanas de error
    // de Windows. Si nos enviaron "printer", usamos esa impresora; si no, la
    // impresora por defecto del sistema.
    const options = { silent: true };
    if (printer && typeof printer === "string" && printer.trim()) {
      options.printer = printer.trim();
      log("[POST /print] Enviando a impresora:", options.printer);
    } else {
      log("[POST /print] Enviando a impresora por defecto del sistema");
    }
    applyPrintJobOptionsFromBody(options, req.body);
    if (options.orientation) {
      log("[POST /print] Orientación:", options.orientation);
    }
    if (options.scale) {
      log("[POST /print] Escala:", options.scale);
    }
    if (options.paperSize) {
      log("[POST /print] Tamaño papel:", options.paperSize);
    }
    if (options.monochrome) {
      log("[POST /print] Monocromo: sí");
    }

    // Enviar el archivo a la impresora. La librería pdf-to-printer usa
    // SumatraPDF u otra herramienta por debajo para mandar el PDF al spooler
    // de Windows. Cuando termina, el trabajo queda en la cola de la impresora.
    await print(tmpPath, options);
    log("[POST /print] print() completado sin lanzar error. Respuesta OK.");

    res.json({ ok: true, message: "Impresión enviada" });
  } catch (err) {
    // Si algo falla (archivo no se pudo escribir, impresora no responde, etc.),
    // lo escribimos en consola y respondemos 500 con el mensaje de error para
    // que la app web pueda mostrarlo al usuario.
    console.error("[POST /print] Error imprimiendo:", err.message);
    console.error("[POST /print] Stack:", err.stack);
    if (err.code) console.error("[POST /print] err.code:", err.code);
    res.status(500).json({
      ok: false,
      error: err.message || "Error al imprimir",
    });
  } finally {
    // Siempre intentamos borrar el archivo temporal, aunque haya habido error.
    // Así no dejamos PDFs olvidados en la carpeta Temp. Si falla el borrado,
    // solo lo advertimos en consola.
    if (tmpPath && fs.existsSync(tmpPath)) {
      try {
        fs.unlinkSync(tmpPath);
        log("[POST /print] Archivo temporal eliminado");
      } catch (e) {
        console.warn("[POST /print] No se pudo borrar temporal:", tmpPath, e.message);
      }
    }
  }
});

// -----------------------------------------------------------------------------
// RUTA: GET / — Información del servicio (health check)
// -----------------------------------------------------------------------------
// Si alguien abre http://127.0.0.1:3939/ en el navegador, recibe un JSON
// con el nombre del servicio y los endpoints. Sirve para comprobar que el
// servidor está vivo y para documentar rápido qué rutas hay.
app.get("/", (req, res) => {
  res.json({
    service: "local-print-server",
    version: "1.0.0",
    endpoints: { printers: "GET /printers", print: "POST /print" },
  });
});

// -----------------------------------------------------------------------------
// ARRANCAR EL SERVIDOR
// -----------------------------------------------------------------------------
// Decimos a Express que escuche en 127.0.0.1:3939. Cuando alguien hace una
// petición a esa dirección, Express la recibe y la envía a la ruta que toque
// (GET /, GET /printers o POST /print). El servidor queda corriendo hasta
// que lo cerremos (Ctrl+C).
app.listen(PORT, HOST, () => {
  console.log(`Servidor de impresión escuchando en http://${HOST}:${PORT}`);
  console.log("  GET  /printers  -> listar impresoras");
  console.log("  POST /print     -> imprimir PDF (body: { pdf, printer? })");
});
