/**
 * Centra cada página del PDF en hoja Carta, con la misma orientación que
 * muestra el visor del navegador (Stimulsoft).
 */
const { PDFDocument, degrees } = require("pdf-lib");

const LETTER_WIDTH_PT = 612;
const LETTER_HEIGHT_PT = 792;

/**
 * @param {import('pdf-lib').PDFPage} letterPage
 * @param {import('pdf-lib').PDFEmbeddedPage} embedded
 * @param {import('pdf-lib').PDFPage} srcPage
 */
function drawEmbeddedCentered(letterPage, embedded, srcPage) {
  if (!embedded) {
    throw new Error("No se pudo incrustar una página del PDF de etiquetas");
  }

  const rotation = srcPage.getRotation().angle;
  const w = embedded.width;
  const h = embedded.height;

  const base = { width: w, height: h };

  // /Rotate 90: el visor muestra horizontal; drawPage sin giro queda vertical.
  if (rotation === 90) {
    const boxW = h;
    const boxH = w;
    const x = (LETTER_WIDTH_PT - boxW) / 2;
    const y = (LETTER_HEIGHT_PT - boxH) / 2;
    letterPage.drawPage(embedded, {
      ...base,
      x: x + boxW,
      y,
      rotate: degrees(-90),
    });
    return;
  }

  if (rotation === 270) {
    const boxW = h;
    const boxH = w;
    const x = (LETTER_WIDTH_PT - boxW) / 2;
    const y = (LETTER_HEIGHT_PT - boxH) / 2;
    letterPage.drawPage(embedded, {
      ...base,
      x,
      y: y + boxH,
      rotate: degrees(90),
    });
    return;
  }

  if (rotation === 180) {
    const x = (LETTER_WIDTH_PT - w) / 2;
    const y = (LETTER_HEIGHT_PT - h) / 2;
    letterPage.drawPage(embedded, {
      ...base,
      x: x + w,
      y: y + h,
      rotate: degrees(180),
    });
    return;
  }

  // Sin /Rotate: caja portrait (alto > ancho) con diseño landscape en Stimulsoft.
  if (h > w) {
    const boxW = h;
    const boxH = w;
    const x = (LETTER_WIDTH_PT - boxW) / 2;
    const y = (LETTER_HEIGHT_PT - boxH) / 2;
    letterPage.drawPage(embedded, {
      ...base,
      x: x + boxW,
      y,
      rotate: degrees(-90),
    });
    return;
  }

  letterPage.drawPage(embedded, {
    ...base,
    x: (LETTER_WIDTH_PT - w) / 2,
    y: (LETTER_HEIGHT_PT - h) / 2,
  });
}

/**
 * @param {Buffer} pdfBytes
 * @returns {Promise<Buffer>}
 */
async function centerPdfPagesOnLetter(pdfBytes) {
  const src = await PDFDocument.load(pdfBytes);
  const out = await PDFDocument.create();
  const pageCount = src.getPageCount();

  if (pageCount === 0) {
    throw new Error("El PDF no tiene páginas");
  }

  // embedPdf sin índices solo trae la página 0; hay que pasar todas las páginas.
  const pageIndices = Array.from({ length: pageCount }, (_, i) => i);
  const embeddedPages = await out.embedPdf(src, pageIndices);

  for (let i = 0; i < pageCount; i++) {
    const letterPage = out.addPage([LETTER_WIDTH_PT, LETTER_HEIGHT_PT]);
    drawEmbeddedCentered(letterPage, embeddedPages[i], src.getPage(i));
  }

  return Buffer.from(await out.save());
}

module.exports = { centerPdfPagesOnLetter, LETTER_WIDTH_PT, LETTER_HEIGHT_PT };
