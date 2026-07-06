import path from "path";
import os from "os";
import { createCanvas, DOMMatrix, Path2D } from "@napi-rs/canvas";
import { createWorker } from "tesseract.js";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

// pdfjs-dist (build "legacy", pensado para rodar em Node, sem DOM/worker de browser)
// precisa de alguns polyfills de Canvas 2D que o @napi-rs/canvas já fornece.
if (!globalThis.DOMMatrix) globalThis.DOMMatrix = DOMMatrix;
if (!globalThis.Path2D) globalThis.Path2D = Path2D;

// eslint-disable-next-line @typescript-eslint/no-var-requires
const pdfjsLib = require("pdfjs-dist/legacy/build/pdf.js");

const STANDARD_FONT_DATA_URL =
  path.join(process.cwd(), "node_modules", "pdfjs-dist", "standard_fonts") + "/";

const TESSDATA_PATH = path.join(process.cwd(), "tessdata");

// pdfjs-dist, em alguns casos (ex: páginas com imagens embutidas), cria
// canvases internamente para decodificar/compor imagens. Por padrão ele
// tenta usar o pacote nativo "canvas" (que exige compilação em C++ e não
// funciona bem em funções serverless). Aqui trocamos por @napi-rs/canvas,
// que já vem com binários pré-compilados.
class NapiCanvasFactory {
  create(width, height) {
    if (width <= 0 || height <= 0) {
      throw new Error("Tamanho de canvas inválido");
    }
    const canvas = createCanvas(width, height);
    return { canvas, context: canvas.getContext("2d") };
  }
  reset(canvasAndContext, width, height) {
    if (!canvasAndContext.canvas) throw new Error("Canvas não especificado");
    canvasAndContext.canvas.width = width;
    canvasAndContext.canvas.height = height;
  }
  destroy(canvasAndContext) {
    // @napi-rs/canvas não aceita redimensionar para 0x0 (skia lança erro),
    // então apenas soltamos as referências para o GC coletar.
    canvasAndContext.canvas = null;
    canvasAndContext.context = null;
  }
}

// Quantidade mínima de caracteres "reais" extraídos de uma página para
// considerá-la uma página de texto nativo (caso contrário, tratamos como
// página escaneada e mandamos pro OCR).
const TEXT_PAGE_MIN_CHARS = 12;

// Escala de renderização da página escaneada antes do OCR.
// Quanto maior, melhor a qualidade do reconhecimento (e mais lento).
const OCR_RENDER_SCALE = 2.4;

/**
 * Processa um PDF (buffer) que pode conter páginas de texto nativo
 * misturadas com páginas escaneadas (imagem). Retorna o texto completo
 * reconstruído, na ordem original das páginas.
 */
export async function processPdfBuffer(buffer, { onProgress } = {}) {
  const data = new Uint8Array(buffer);

  const loadingTask = pdfjsLib.getDocument({
    data,
    disableWorker: true,
    isEvalSupported: false,
    standardFontDataUrl: STANDARD_FONT_DATA_URL,
    useSystemFonts: true,
    canvasFactory: new NapiCanvasFactory(),
  });

  const pdfDoc = await loadingTask.promise;
  const totalPages = pdfDoc.numPages;

  let ocrWorker = null;
  const pageTexts = [];

  try {
    for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
      onProgress?.({ page: pageNum, totalPages, stage: "lendo" });

      const page = await pdfDoc.getPage(pageNum);
      const textContent = await page.getTextContent();

      const meaningfulChars = textContent.items
        .map((it) => it.str || "")
        .join("")
        .replace(/\s/g, "").length;

      if (meaningfulChars >= TEXT_PAGE_MIN_CHARS) {
        // Página de texto nativo: reconstrói layout (linhas, indentação, parágrafos)
        const viewport = page.getViewport({ scale: 1.0 });
        const text = reconstructTextLayout(textContent.items, viewport);
        pageTexts.push(text);
      } else {
        // Página provavelmente escaneada: renderiza como imagem e roda OCR
        onProgress?.({ page: pageNum, totalPages, stage: "ocr" });

        if (!ocrWorker) {
          ocrWorker = await createWorker("por", 1, {
            langPath: TESSDATA_PATH, // dados do idioma: só leitura, vêm empacotados no projeto
            cachePath: os.tmpdir(), // cache do worker: precisa ser gravável (em produção só /tmp é)
            gzip: true,
            logger: () => {},
          });
        }

        const pngBuffer = await renderPageToPng(page, OCR_RENDER_SCALE);
        const { data: ocrData } = await ocrWorker.recognize(pngBuffer);
        pageTexts.push((ocrData.text || "").trim());
      }
    }
  } finally {
    if (ocrWorker) {
      await ocrWorker.terminate();
    }
  }

  const fullText = pageTexts
    .map((text, idx) => {
      const cleaned = text.replace(/\u0000/g, "").trim();
      return cleaned;
    })
    .join("\n\n\f\n\n") // \f marca visualmente a quebra de página no texto puro
    .split("\f")
    .map((chunk) => chunk.trim())
    .join("\n\n— • —\n\n");

  return { fullText, totalPages };
}

/**
 * Renderiza uma página do pdfjs para um Buffer PNG usando @napi-rs/canvas
 * (binário pré-compilado, funciona bem em funções serverless da Vercel).
 */
async function renderPageToPng(page, scale) {
  const viewport = page.getViewport({ scale });
  const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
  const ctx = canvas.getContext("2d");

  // fundo branco (scans costumam ter transparência/serrilhado sem isso)
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  await page.render({ canvasContext: ctx, viewport }).promise;
  return canvas.toBuffer("image/png");
}

/**
 * Reconstrói parágrafos, quebras de linha e indentação a partir dos itens
 * de texto retornados pelo pdfjs (que só trazem posição x/y e string).
 */
function reconstructTextLayout(items, viewport) {
  if (!items.length) return "";

  const usable = items
    .filter((it) => it.str !== undefined)
    .map((it) => {
      const [a, , , , x, y] = it.transform;
      const fontSize = Math.abs(it.transform[3]) || Math.abs(a) || 10;
      return {
        str: it.str,
        x,
        y,
        width: it.width || fontSize * 0.5 * it.str.length,
        fontSize,
        hasEOL: it.hasEOL,
      };
    });

  // Agrupa itens em linhas por proximidade vertical
  const lineTolerance = 2.2;
  const lines = [];
  for (const item of usable) {
    let line = lines.find((l) => Math.abs(l.y - item.y) <= lineTolerance);
    if (!line) {
      line = { y: item.y, items: [] };
      lines.push(line);
    }
    line.items.push(item);
  }

  // Ordena linhas de cima para baixo (y maior = mais alto na página)
  lines.sort((a, b) => b.y - a.y);
  for (const line of lines) {
    line.items.sort((a, b) => a.x - b.x);
  }

  const leftMargin = Math.min(...usable.map((it) => it.x));
  const avgCharWidth =
    usable.reduce((sum, it) => sum + (it.width / Math.max(it.str.length, 1)), 0) /
    Math.max(usable.length, 1) || 5;

  // Espaçamento vertical típico entre linhas, pra detectar parágrafos/saltos maiores
  const gaps = [];
  for (let i = 1; i < lines.length; i++) {
    gaps.push(lines[i - 1].y - lines[i].y);
  }
  const medianGap = median(gaps) || 12;

  const outputLines = [];
  let prevY = null;

  for (const line of lines) {
    if (prevY !== null) {
      const gap = prevY - line.y;
      if (gap > medianGap * 1.6) {
        outputLines.push(""); // linha em branco = parágrafo/seção nova
      }
    }
    prevY = line.y;

    const indentSpaces = Math.max(0, Math.round((line.items[0].x - leftMargin) / avgCharWidth));
    let text = " ".repeat(Math.min(indentSpaces, 60));

    let prevItem = null;
    for (const item of line.items) {
      if (prevItem) {
        const gap = item.x - (prevItem.x + prevItem.width);
        const spaceWidth = avgCharWidth * 0.55;
        if (gap > spaceWidth) {
          const spacesCount = Math.max(1, Math.round(gap / avgCharWidth));
          text += " ".repeat(Math.min(spacesCount, 20));
        }
      }
      text += item.str;
      prevItem = item;
    }

    outputLines.push(text.replace(/\s+$/g, ""));
  }

  return outputLines.join("\n");
}

function median(arr) {
  if (!arr.length) return 0;
  const sorted = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Gera um novo PDF de texto (fonte monoespaçada, para preservar
 * indentação/alinhamento) a partir do texto completo já reconstruído.
 */
export async function buildOutputPdf(fullText) {
  const pdfDoc = await PDFDocument.create();
  const font = await pdfDoc.embedFont(StandardFonts.Courier);

  const pageWidth = 595.28; // A4
  const pageHeight = 841.89;
  const margin = 48;
  const fontSize = 9.5;
  const lineHeight = fontSize * 1.45;
  const maxWidth = pageWidth - margin * 2;
  const maxLinesPerPage = Math.floor((pageHeight - margin * 2) / lineHeight);

  const rawLines = fullText.split("\n");
  const wrapped = [];

  for (const rawLine of rawLines) {
    const safeLine = sanitizeForFont(rawLine, font);
    if (safeLine.length === 0) {
      wrapped.push("");
      continue;
    }
    wrapped.push(...wrapLine(safeLine, font, fontSize, maxWidth));
  }

  let page = pdfDoc.addPage([pageWidth, pageHeight]);
  let cursorY = pageHeight - margin;
  let lineCountOnPage = 0;

  for (const line of wrapped) {
    if (lineCountOnPage >= maxLinesPerPage) {
      page = pdfDoc.addPage([pageWidth, pageHeight]);
      cursorY = pageHeight - margin;
      lineCountOnPage = 0;
    }

    if (line.length > 0) {
      page.drawText(line, {
        x: margin,
        y: cursorY,
        size: fontSize,
        font,
        color: rgb(0.08, 0.08, 0.08),
      });
    }

    cursorY -= lineHeight;
    lineCountOnPage += 1;
  }

  return pdfDoc.save();
}

function wrapLine(line, font, fontSize, maxWidth) {
  if (font.widthOfTextAtSize(line, fontSize) <= maxWidth) {
    return [line];
  }

  const words = line.split(" ");
  const result = [];
  let current = "";

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
      current = candidate;
    } else {
      if (current) result.push(current);
      // palavra sozinha maior que a largura da página: quebra bruta
      if (font.widthOfTextAtSize(word, fontSize) > maxWidth) {
        let chunk = "";
        for (const ch of word) {
          const test = chunk + ch;
          if (font.widthOfTextAtSize(test, fontSize) > maxWidth) {
            result.push(chunk);
            chunk = ch;
          } else {
            chunk = test;
          }
        }
        current = chunk;
      } else {
        current = word;
      }
    }
  }
  if (current) result.push(current);
  return result;
}

// Fontes padrão do pdf-lib (Courier/Helvetica) usam WinAnsiEncoding.
// Substitui qualquer caractere fora desse conjunto por um equivalente simples,
// evitando que o PDF final quebre por causa de 1 símbolo exótico do OCR.
function sanitizeForFont(text, font) {
  let out = "";
  for (const ch of text) {
    try {
      font.widthOfTextAtSize(ch, 10);
      out += ch;
    } catch {
      out += "?";
    }
  }
  return out;
}
