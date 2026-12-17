type PaperPoint = { x: number; y: number };

export type PaperRegion = {
  left: number;
  top: number;
  right: number;
  bottom: number;
  outline: PaperPoint[];
};

/**
 * Separa dos grupos de luminosidad por el umbral de máxima varianza entre grupos.
 *
 * @param histogram Frecuencia de cada nivel.
 * @param count Número de píxeles muestreados.
 * @returns Umbral y separación de los dos grupos.
 */
function paperThreshold(histogram: Uint32Array, count: number) {
  const total = histogram.reduce((sum, frequency, value) => sum + frequency * value, 0);
  let darkCount = 0;
  let darkSum = 0;
  let bestVariance = 0;
  let result = { threshold: 0, separation: 0 };

  for (let value = 0; value < 255; value += 1) {
    darkCount += histogram[value];
    darkSum += histogram[value] * value;
    const lightCount = count - darkCount;
    if (!darkCount || !lightCount) continue;
    const separation = (total - darkSum) / lightCount - darkSum / darkCount;
    const variance = darkCount * lightCount * separation ** 2;
    if (variance > bestVariance) {
      bestVariance = variance;
      result = { threshold: value, separation };
    }
  }

  return result;
}

/**
 * Busca una superficie clara y poco saturada en una muestra de baja resolución.
 * Devuelve coordenadas relativas para aplicar la máscara sobre la foto original.
 *
 * @param sample Imagen reducida con los márgenes alrededor del papel.
 * @returns Región del papel o `null` si no se distingue del fondo.
 */
export function detectReceiptPaper({ data, width, height }: ImageData): PaperRegion | null {
  const histogram = new Uint32Array(256);
  const levels = new Uint8Array(width * height);
  for (let index = 0; index < levels.length; index += 1) {
    const red = data[index * 4];
    const green = data[index * 4 + 1];
    const blue = data[index * 4 + 2];
    const chroma = Math.max(red, green, blue) - Math.min(red, green, blue);
    const score = Math.max(0, Math.round(red * 0.299 + green * 0.587 + blue * 0.114 - chroma * 0.65));
    levels[index] = score;
    histogram[score] += 1;
  }

  const { threshold, separation } = paperThreshold(histogram, levels.length);
  if (separation < 24) return null;

  const labels = new Uint32Array(levels.length);
  const queue = new Uint32Array(levels.length);
  let label = 0;
  let paperLabel = 0;
  let paperSize = 0;

  /** Encola un píxel claro de la región conectada que se está recorriendo. */
  function visit(index: number, tail: number) {
    if (levels[index] <= threshold || labels[index] !== 0) return tail;
    labels[index] = label;
    queue[tail] = index;
    return tail + 1;
  }

  for (let index = 0; index < levels.length; index += 1) {
    if (levels[index] <= threshold || labels[index] !== 0) continue;
    label += 1;
    let tail = visit(index, 0);
    for (let head = 0; head < tail; head += 1) {
      const pixel = queue[head];
      const column = pixel % width;
      if (column > 0) tail = visit(pixel - 1, tail);
      if (column < width - 1) tail = visit(pixel + 1, tail);
      if (pixel >= width) tail = visit(pixel - width, tail);
      if (pixel + width < levels.length) tail = visit(pixel + width, tail);
    }
    if (tail > paperSize) {
      paperSize = tail;
      paperLabel = label;
    }
  }
  if (paperSize < levels.length * 0.08) return null;

  const leftEdge = new Int32Array(height).fill(width);
  const rightEdge = new Int32Array(height).fill(-1);
  let left = width;
  let top = height;
  let right = 0;
  let bottom = 0;
  for (let row = 0; row < height; row += 1) {
    for (let column = 0; column < width; column += 1) {
      if (labels[row * width + column] !== paperLabel) continue;
      leftEdge[row] = Math.min(leftEdge[row], column);
      rightEdge[row] = column + 1;
    }
    if (rightEdge[row] - leftEdge[row] < width * 0.08) continue;
    left = Math.min(left, leftEdge[row]);
    right = Math.max(right, rightEdge[row]);
    top = Math.min(top, row);
    bottom = row + 1;
  }

  const area = (right - left) * (bottom - top);
  if (right <= left || bottom <= top || paperSize < area * 0.55) return null;

  // Conserva un margen pequeño para no recortar trazos cerca del borde.
  const padding = Math.max(2, Math.ceil(Math.min(width, height) * 0.015));
  left = Math.max(0, left - padding);
  top = Math.max(0, top - padding);
  right = Math.min(width, right + padding);
  bottom = Math.min(height, bottom + padding);
  if ((right - left) * (bottom - top) > levels.length * 0.96) return null;

  const leftOutline: PaperPoint[] = [];
  const rightOutline: PaperPoint[] = [];
  for (let row = top; row <= bottom; row += 4) {
    let start = width;
    let end = -1;
    for (let neighbor = Math.max(0, row - padding); neighbor < Math.min(height, row + padding + 1); neighbor += 1) {
      if (rightEdge[neighbor] - leftEdge[neighbor] < width * 0.08) continue;
      start = Math.min(start, leftEdge[neighbor]);
      end = Math.max(end, rightEdge[neighbor]);
    }
    leftOutline.push({ x: (end < 0 ? left : start) / width, y: row / height });
    rightOutline.push({ x: (end < 0 ? right : end) / width, y: row / height });
  }
  return { left: left / width, top: top / height, right: right / width, bottom: bottom / height,
    outline: [...leftOutline, ...rightOutline.reverse()] };
}
