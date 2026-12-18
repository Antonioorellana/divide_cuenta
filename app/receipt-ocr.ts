import { parseReceiptText } from "../domain/receipt-parser";
import {
  reconcileReceiptReadings,
  selectReconciledReading,
} from "../domain/receipt-reconciliation";
import type { ReceiptDraft } from "../domain/receipt-reconciliation";
import { estimateLineSlopes, straightenLines } from "./receipt-deskew";
import { detectReceiptPaper, type PaperRegion } from "./receipt-paper";

const MAX_OCR_DIMENSION = 2400;
const MIN_OCR_DIMENSION = 1800;
const WIDE_OCR_DIMENSION = 1792;
const WIDE_CHARACTER_SCALE = 2.3;
const MAX_UPSCALE = 2;
const NORMALIZATION_LOW_PERCENTILE = 0.01;
const NORMALIZATION_HIGH_PERCENTILE = 0.99;
const LOCAL_CONTRAST_RADIUS_RATIO = 22 / 1600;
const LOCAL_CONTRAST_OFFSET = 22;
const SHADOW_CONTRAST_GAIN = 900;
const SHADOW_WHITE_POINT = 0.03;
const PAPER_SAMPLE_DIMENSION = 360;
const FOCUSED_OCR_DIMENSION = 2200;
const FOCUSED_CHARACTER_SCALE = 1.5;
const QUANTITY_BEHIND_NOISE = /^(?:[\p{L}]{1,2}[.:!]?\s+){1,3}[1-9]\d?\s+\p{L}/u;

const STRAIGHTEN_SAMPLE_DIMENSION = 1000;
const MAX_STRAIGHTENED_DIMENSION = 2800;

export type OcrProgress = {
  progress: number;
  status: string;
};

/** Foto lista para dibujar, ya sea la original o una copia enderezada. */
type ReceiptPhoto = {
  source: CanvasImageSource;
  width: number;
  height: number;
  release: () => void;
};

/**
 * Dibuja una copia reducida de la foto y devuelve sus píxeles.
 *
 * @param image Foto que se quiere medir.
 * @param dimension Lado mayor de la muestra.
 * @returns Píxeles RGBA o `null` si el navegador no permite leerlos.
 */
function samplePhoto(image: ReceiptPhoto, dimension: number): ImageData | null {
  const scale = Math.min(1, dimension / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  try {
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return null;
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image.source, 0, 0, canvas.width, canvas.height);
    return context.getImageData(0, 0, canvas.width, canvas.height);
  } catch {
    return null;
  } finally {
    canvas.width = 1;
    canvas.height = 1;
  }
}

/** Representa la foto original sin reservar un segundo canvas. */
function originalPhoto(image: HTMLImageElement): ReceiptPhoto {
  return {
    source: image,
    width: image.naturalWidth,
    height: image.naturalHeight,
    release: () => {},
  };
}

/**
 * Endereza las líneas de una boleta inclinada o curvada antes de leerla.
 * Tesseract une el nombre de una fila con el precio de la vecina cuando las
 * líneas no están horizontales. Si no se distingue el papel o las líneas ya
 * están derechas, devuelve la foto sin cambios.
 *
 * @param image Foto decodificada.
 * @returns Foto enderezada o la original.
 */
function straightenPhoto(image: HTMLImageElement): ReceiptPhoto {
  const original = originalPhoto(image);
  const paperSample = samplePhoto(original, PAPER_SAMPLE_DIMENSION);
  const paper = paperSample && detectReceiptPaper(paperSample);
  const sample = paper && samplePhoto(original, STRAIGHTEN_SAMPLE_DIMENSION);
  if (!paper || !sample) return original;

  const gray = new Uint8Array(sample.width * sample.height);
  for (let index = 0; index < gray.length; index += 1) {
    gray[index] = sample.data[index * 4] * 0.299 +
      sample.data[index * 4 + 1] * 0.587 +
      sample.data[index * 4 + 2] * 0.114;
  }
  const slopes = estimateLineSlopes({ data: gray, width: sample.width, height: sample.height }, paper);
  if (slopes.length === 0) return original;

  const scale = Math.min(1, MAX_STRAIGHTENED_DIMENSION / Math.max(original.width, original.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(original.width * scale));
  canvas.height = Math.max(1, Math.round(original.height * scale));
  try {
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return original;
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
    pixels.data.set(straightenLines(pixels, slopes));
    context.putImageData(pixels, 0, 0);
    return {
      source: canvas,
      width: canvas.width,
      height: canvas.height,
      release: () => {
        canvas.width = 1;
        canvas.height = 1;
      },
    };
  } catch {
    // Sin memoria para la copia, la lectura sigue con la foto original.
    canvas.width = 1;
    canvas.height = 1;
    return original;
  }
}

function loadImage(file: File): Promise<HTMLImageElement> {
  const imageUrl = URL.createObjectURL(file);

  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(imageUrl);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(imageUrl);
      reject(new Error("El navegador no pudo abrir esta imagen."));
    };
    image.src = imageUrl;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error("No fue posible preparar la imagen para lectura."));
        }
      },
      "image/jpeg",
      0.92,
    );
  });
}

/**
 * Dibuja una copia limitada en tamaño para el motor OCR.
 *
 * @param image Imagen original decodificada.
 * @param allowUpscale Si se permite ampliar una foto pequeña.
 * @param horizontalScale Factor para separar caracteres impresos muy estrechos.
 * @param paper Región confiable del papel detectada en la foto.
 * @returns Canvas listo para lectura o `null` si no hay contexto 2D.
 */
function drawReceiptImage(
  image: ReceiptPhoto,
  allowUpscale: boolean,
  horizontalScale = 1,
  paper?: PaperRegion,
) {
  const sourceX = (paper?.left ?? 0) * image.width;
  const sourceY = (paper?.top ?? 0) * image.height;
  const sourceWidth = (paper?.right ?? 1) * image.width - sourceX;
  const sourceHeight = (paper?.bottom ?? 1) * image.height - sourceY;
  const longestSide = Math.max(sourceWidth, sourceHeight);
  const targetDimension = paper ? FOCUSED_OCR_DIMENSION :
    horizontalScale > 1 ? WIDE_OCR_DIMENSION : MIN_OCR_DIMENSION;
  const baseScale =
    longestSide > MAX_OCR_DIMENSION
      ? MAX_OCR_DIMENSION / longestSide
      : allowUpscale && longestSide < targetDimension
        ? Math.min(MAX_UPSCALE, targetDimension / longestSide)
        : 1;
  const width = sourceWidth * horizontalScale;
  // Limita ambos ejes incluso al ensanchar la foto para la lectura alternativa.
  const scale = Math.min(baseScale, MAX_OCR_DIMENSION / width);

  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(sourceHeight * scale));
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) {
    return null;
  }

  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image.source, sourceX, sourceY, sourceWidth, sourceHeight, 0, 0, canvas.width, canvas.height);
  return { canvas, context };
}

/**
 * Blanquea el fondo después del contraste para que el filtro no oscurezca
 * el papel al promediar el borde con un margen blanco artificial.
 *
 * @param surface Copia recortada y con contraste normalizado.
 * @param paper Región del papel en la foto original.
 * @param inset Margen interior para una segunda pasada si quedan bordes visibles.
 */
function maskReceiptBackground(
  { canvas, context }: NonNullable<ReturnType<typeof drawReceiptImage>>,
  paper: PaperRegion,
  inset: number,
): void {
  const outside = new Path2D();
  outside.rect(0, 0, canvas.width, canvas.height);
  const half = paper.outline.length / 2;
  for (const [index, point] of paper.outline.entries()) {
    const margin = point.x === 0 || point.x === 1 ? 0 : inset;
    const croppedX = point.x + (index < half ? margin : -margin) - paper.left;
    const x = croppedX * canvas.width / (paper.right - paper.left);
    const y = (point.y - paper.top) * canvas.height / (paper.bottom - paper.top);
    if (index === 0) outside.moveTo(x, y);
    else outside.lineTo(x, y);
  }
  outside.closePath();
  context.fillStyle = "#fff";
  context.fill(outside, "evenodd");
}

/**
 * Estima el contorno en una muestra pequeña sin reducir el original para el OCR.
 *
 * @param image Fotografía decodificada.
 * @returns Papel detectado o `null` para continuar con la foto completa.
 */
function findReceiptPaper(image: ReceiptPhoto): PaperRegion | null {
  const scale = Math.min(1, PAPER_SAMPLE_DIMENSION / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  try {
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return null;
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image.source, 0, 0, canvas.width, canvas.height);
    return detectReceiptPaper(context.getImageData(0, 0, canvas.width, canvas.height));
  } catch {
    // Si el navegador no permite leer el canvas, se mantienen las pasadas completas.
    return null;
  } finally {
    canvas.width = 1;
    canvas.height = 1;
  }
}

/**
 * Reduce imágenes grandes y aumenta el contraste antes del OCR.
 *
 * Esta transformación disminuye el uso de memoria en iPhone sin modificar el
 * archivo original que luego se adjunta al resumen.
 *
 * @param image Fotografía decodificada, si el navegador reconoce su formato.
 * @param file Archivo original para el intento de lectura directo.
 * @param paper Papel detectado: se lee solo esa zona y se blanquea el fondo,
 * para que la mesa o la sombra del borde no aparezcan como letras.
 * @returns Copia optimizada para reconocimiento.
 */
async function prepareReceiptImage(
  image: ReceiptPhoto | null,
  file: File,
  paper: PaperRegion | null,
): Promise<Blob> {
  if (!image) {
    return file;
  }

  try {
    const surface = drawReceiptImage(image, true, 1, paper ?? undefined);
    if (!surface) {
      return file;
    }

    const { canvas, context } = surface;
    const imageData = context.getImageData(0, 0, canvas.width, canvas.height);
    const pixels = imageData.data;
    const histogram = new Uint32Array(256);
    const pixelCount = pixels.length / 4;

    for (let index = 0; index < pixels.length; index += 4) {
      const grey = Math.round(
        pixels[index] * 0.299 +
          pixels[index + 1] * 0.587 +
          pixels[index + 2] * 0.114,
      );
      histogram[grey] += 1;
      pixels[index] = grey;
      pixels[index + 1] = grey;
      pixels[index + 2] = grey;
    }

    const lowTarget = pixelCount * NORMALIZATION_LOW_PERCENTILE;
    const highTarget = pixelCount * NORMALIZATION_HIGH_PERCENTILE;
    let cumulative = 0;
    let low = 0;
    let high = 255;

    for (let value = 0; value < histogram.length; value += 1) {
      cumulative += histogram[value];
      if (cumulative >= lowTarget) {
        low = value;
        break;
      }
    }

    cumulative = 0;
    for (let value = 0; value < histogram.length; value += 1) {
      cumulative += histogram[value];
      if (cumulative >= highTarget) {
        high = value;
        break;
      }
    }

    const range = Math.max(1, high - low);
    for (let index = 0; index < pixels.length; index += 4) {
      const normalized = Math.max(
        0,
        Math.min(255, ((pixels[index] - low) * 255) / range),
      );
      pixels[index] = normalized;
      pixels[index + 1] = normalized;
      pixels[index + 2] = normalized;
    }

    context.putImageData(imageData, 0, 0);
    if (paper) maskReceiptBackground(surface, paper, 0);
    try {
      return await canvasToBlob(canvas);
    } finally {
      canvas.width = 1;
      canvas.height = 1;
    }
  } catch {
    // El motor OCR todavía puede intentar procesar directamente el archivo.
    return file;
  }
}

/**
 * Detecta un posible número de unidades precedido por marcas del fondo.
 *
 * @param draft Cargos del primer OCR.
 * @returns Si conviene volver a leer la columna de cantidades.
 */
function hasQuantityBehindNoise(draft: ReceiptDraft): boolean {
  return draft.items.some((item) => QUANTITY_BEHIND_NOISE.test(item.name));
}

/** Comprueba que los cargos coincidan con una referencia impresa antes de propina. */
function balancesWithPrintedSubtotal(draft: ReceiptDraft): boolean {
  return draft.declaredSubtotal !== null &&
    draft.items.length > 0 &&
    !hasQuantityBehindNoise(draft) &&
    draft.items.reduce((sum, item) => sum + item.total, 0) === draft.declaredSubtotal;
}

/**
 * Aumenta el contraste por vecindad para compensar sombras sin corregir
 * dígitos por heurísticas. La tabla de sumas evita promediar cada región a mano.
 *
 * @param surface Canvas y contexto donde se dibujó la foto original.
 * @param preserveGray Conserva niveles de gris para recuperar trazos débiles.
 */
function applyLocalContrast(
  surface: NonNullable<ReturnType<typeof drawReceiptImage>>,
  preserveGray = false,
): void {
  const { canvas: { width, height }, context } = surface;
  const imageData = context.getImageData(0, 0, width, height);
  const pixels = imageData.data;
  const stride = width + 1;
  const integral = new Uint32Array(stride * (height + 1));
  const radius = Math.max(
    1,
    Math.round(Math.max(width, height) * LOCAL_CONTRAST_RADIUS_RATIO),
  );

  for (let row = 0; row < height; row += 1) {
    let rowSum = 0;
    for (let column = 0; column < width; column += 1) {
      const pixel = (row * width + column) * 4;
      const gray = Math.trunc(
        pixels[pixel] * 0.299 + pixels[pixel + 1] * 0.587 + pixels[pixel + 2] * 0.114,
      );
      pixels[pixel] = gray;
      rowSum += gray;
      integral[(row + 1) * stride + column + 1] =
        rowSum + integral[row * stride + column + 1];
    }
  }

  for (let row = 0; row < height; row += 1) {
    const top = Math.max(0, row - radius) * stride;
    const bottom = Math.min(height, row + radius + 1) * stride;
    const windowHeight = (bottom - top) / stride;
    for (let column = 0; column < width; column += 1) {
      const left = Math.max(0, column - radius);
      const right = Math.min(width, column + radius + 1);
      const sum =
        integral[bottom + right] - integral[bottom + left] -
        integral[top + right] + integral[top + left];
      const average = sum / (windowHeight * (right - left));
      const pixel = (row * width + column) * 4;
      const deviation = pixels[pixel] - average;
      // La diferencia relativa conserva los trazos incluso si la zona está oscura.
      const color = preserveGray
        ? Math.max(0, Math.min(255, 255 +
          (deviation / Math.max(48, average) + SHADOW_WHITE_POINT) * SHADOW_CONTRAST_GAIN))
        : deviation < -LOCAL_CONTRAST_OFFSET ? 0 : 255;
      pixels[pixel] = color;
      pixels[pixel + 1] = color;
      pixels[pixel + 2] = color;
    }
  }

  context.putImageData(imageData, 0, 0);
}

/**
 * Reconoce una boleta dentro del navegador con recursos alojados por la app.
 *
 * @param file Imagen de la boleta.
 * @param onProgress Notificación de avance para la interfaz.
 * @param onReading Recibe el texto de cada pasada; sirve para medir el lector.
 * @returns Borrador para que la persona revise y confirme los consumos.
 */
export async function recognizeReceipt(
  file: File,
  onProgress: (progress: OcrProgress) => void,
  onReading?: (pass: string, text: string) => void,
): Promise<ReceiptDraft> {
  const loaded = await loadImage(file).catch(() => null);
  const photo = loaded && straightenPhoto(loaded);
  let worker: Awaited<ReturnType<typeof import("tesseract.js").createWorker>> | null = null;
  let retryProgress: number | null = null;

  try {
    const paper = photo && findReceiptPaper(photo);
    const image = await prepareReceiptImage(photo, file, paper);
    const { createWorker, OEM, PSM } = await import("tesseract.js");
    worker = await createWorker("spa", OEM.LSTM_ONLY, {
      workerPath: "/ocr/worker.min.js",
      corePath: "/ocr/core",
      langPath: "/ocr/lang",
      logger: (message) =>
        onProgress({
          progress: retryProgress ?? Math.max(0, Math.min(0.8, message.progress * 0.8)),
          status: retryProgress === null ? message.status : "checking prices",
        }),
    });
    await worker.setParameters({
      tessedit_pageseg_mode: PSM.SINGLE_BLOCK,
      preserve_interword_spaces: "1",
      user_defined_dpi: "300",
    });

    const result = await worker.recognize(image);
    onReading?.("inicial", result.data.text);
    const original = parseReceiptText(result.data.text);
    const itemsSubtotal = original.items.reduce((sum, item) => sum + item.total, 0);
    const originalBalances = original.items.length > 0 &&
      itemsSubtotal === (original.declaredSubtotal ?? original.declaredTotal);
    if (
      !photo || (
        originalBalances && (!paper ||
          (original.explicitQuantityCount > 0 && !hasQuantityBehindNoise(original)))
      )
    ) {
      return original;
    }

    const alternateReadings: ReceiptDraft[] = [];

    /**
     * Lee y libera una variante antes de reservar memoria para la siguiente.
     *
     * @param progress Avance de la segunda etapa de OCR.
     * @param options Tamaño, filtro y segmentación del intento.
     * @returns Borrador conciliado de esta pasada cuando el subtotal lo respalda.
     */
    async function readVariant(
      progress: number,
      options: {
        source?: ReceiptPhoto;
        upscale: boolean;
        horizontalScale?: number;
        contrast?: "binary" | "grayscale";
        pageMode?: typeof PSM.SINGLE_COLUMN | typeof PSM.SINGLE_BLOCK;
        paper?: PaperRegion;
        useGlobalThreshold?: boolean;
        inset?: number;
      },
    ): Promise<ReceiptDraft | null> {
      if (!photo || !worker) return null;

      retryProgress = progress;
      onProgress({ progress, status: "checking prices" });
      let surface: ReturnType<typeof drawReceiptImage> = null;
      try {
        surface = drawReceiptImage(
          options.source ?? photo, options.upscale, options.horizontalScale, options.paper,
        );
        if (!surface) return null;
        if (options.contrast) {
          applyLocalContrast(surface, options.contrast === "grayscale");
        }
        if (options.paper) maskReceiptBackground(surface, options.paper, options.inset ?? 0);
        await worker.setParameters({
          tessedit_pageseg_mode: options.pageMode ?? PSM.SINGLE_BLOCK,
          thresholding_method: options.pageMode && !options.useGlobalThreshold ? "2" : "0",
        });

        const detail = await worker.recognize(surface.canvas);
        onReading?.(`relectura ${progress}`, detail.data.text);
        const draft = parseReceiptText(detail.data.text);
        alternateReadings.push(draft);
        return hasQuantityBehindNoise(draft) || (originalBalances &&
          draft.explicitQuantityCount <= original.explicitQuantityCount)
          ? null : selectReconciledReading(original, draft);
      } catch {
        // Algunas superficies no caben en memoria en móvil. Las otras lecturas siguen disponibles.
        return null;
      } finally {
        if (surface) {
          surface.canvas.width = 1;
          surface.canvas.height = 1;
        }
      }
    }

    const wide = await readVariant(0.84, { upscale: true, horizontalScale: WIDE_CHARACTER_SCALE });
    if (wide) return wide;

    if (paper) {
      const focused = await readVariant(0.86, {
        upscale: true,
        paper,
        contrast: "grayscale",
        pageMode: PSM.SINGLE_BLOCK,
      });
      if (focused) return focused;
      const focusedWide = await readVariant(0.87, {
        upscale: true,
        paper,
        horizontalScale: FOCUSED_CHARACTER_SCALE,
        contrast: "grayscale",
        pageMode: PSM.SINGLE_BLOCK,
        useGlobalThreshold: true,
        inset: 0.008,
      });
      if (focusedWide) return focusedWide;
    }

    const contrast = await readVariant(0.88, { upscale: false, contrast: "binary" });
    if (contrast) return contrast;
    // Antes de cambiar la segmentación, comprueba si las lecturas por
    // bloques ya resuelven los importes con una única suma posible.
    const blockDraft = reconcileReceiptReadings(original, alternateReadings);
    if (balancesWithPrintedSubtotal(blockDraft)) return blockDraft;

    const column = await readVariant(0.92, { upscale: true, pageMode: PSM.SINGLE_COLUMN });
    if (column) return column;

    const reconciled = reconcileReceiptReadings(original, alternateReadings);
    if (balancesWithPrintedSubtotal(reconciled)) {
      return reconciled;
    }

    const shadow = await readVariant(0.96, {
      upscale: true,
      horizontalScale: WIDE_CHARACTER_SCALE,
      contrast: "grayscale",
      pageMode: PSM.SINGLE_BLOCK,
    });
    if (shadow) return shadow;

    const finalDraft = reconcileReceiptReadings(original, alternateReadings);
    // El remuestreo puede deformar el signo de pesos. Si la cuenta no cuadra,
    // contrasta importes con la imagen intacta sin descartar dígitos por su forma.
    if (loaded && photo.source !== loaded && !balancesWithPrintedSubtotal(finalDraft)) {
      const intact = await readVariant(0.98, {
        source: originalPhoto(loaded),
        upscale: true,
        horizontalScale: WIDE_CHARACTER_SCALE,
      });
      if (intact) return intact;
      // La foto original puede confirmar el subtotal de una lectura previa
      // aunque el primer intento haya confundido el signo de pesos.
      const confirmed = reconcileReceiptReadings(original, alternateReadings);
      if (balancesWithPrintedSubtotal(confirmed)) return confirmed;
    }

    return finalDraft.items.length > 0
      ? finalDraft
      : alternateReadings.find((reading) => reading.items.length > 0) ?? finalDraft;
  } finally {
    await worker?.terminate();
    photo?.release();
  }
}
