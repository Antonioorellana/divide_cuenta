/** Imagen en escala de grises con un byte por píxel. */
export type GrayImage = {
  data: Uint8Array | Uint8ClampedArray;
  width: number;
  height: number;
};

/** Rectángulo relativo (0 a 1) donde buscar las líneas de texto. */
export type SkewBounds = {
  left: number;
  top: number;
  right: number;
  bottom: number;
};

const MAX_SKEW_DEGREES = 15;
const COARSE_STEP = 0.5;
const FINE_STEP = 0.1;
const INK_RADIUS_RATIO = 0.015;
const INK_MIN_DIFFERENCE = 14;
const INK_RELATIVE_DIFFERENCE = 0.12;
const BOUNDS_INSET = 0.03;
const MIN_INK_PIXELS = 400;
const MIN_SCORE_GAIN = 1.03;

/**
 * Marca como tinta los píxeles claramente más oscuros que su vecindad. El
 * contraste local separa letras del papel aunque haya sombras, y deja fuera
 * las zonas oscuras uniformes, como una mesa.
 *
 * @param image Muestra reducida en escala de grises.
 * @param bounds Zona del papel, si se conoce.
 * @returns Coordenadas de los píxeles de tinta, intercaladas como x, y.
 */
function findInkPixels({ data, width, height }: GrayImage, bounds?: SkewBounds): Int32Array {
  const stride = width + 1;
  const integral = new Float64Array(stride * (height + 1));
  for (let row = 0; row < height; row += 1) {
    let rowSum = 0;
    for (let column = 0; column < width; column += 1) {
      rowSum += data[row * width + column];
      integral[(row + 1) * stride + column + 1] = rowSum + integral[row * stride + column + 1];
    }
  }

  const insetX = bounds ? BOUNDS_INSET * width : 0;
  const insetY = bounds ? BOUNDS_INSET * height : 0;
  const left = Math.max(0, Math.round((bounds?.left ?? 0) * width + insetX));
  const right = Math.min(width, Math.round((bounds?.right ?? 1) * width - insetX));
  const top = Math.max(0, Math.round((bounds?.top ?? 0) * height + insetY));
  const bottom = Math.min(height, Math.round((bounds?.bottom ?? 1) * height - insetY));
  const radius = Math.max(2, Math.round(Math.max(width, height) * INK_RADIUS_RATIO));
  const ink: number[] = [];

  for (let row = top; row < bottom; row += 1) {
    const y0 = Math.max(0, row - radius);
    const y1 = Math.min(height, row + radius + 1);
    for (let column = left; column < right; column += 1) {
      const x0 = Math.max(0, column - radius);
      const x1 = Math.min(width, column + radius + 1);
      const sum = integral[y1 * stride + x1] - integral[y1 * stride + x0] -
        integral[y0 * stride + x1] + integral[y0 * stride + x0];
      const average = sum / ((y1 - y0) * (x1 - x0));
      const difference = average - data[row * width + column];
      if (difference > INK_MIN_DIFFERENCE && difference > average * INK_RELATIVE_DIFFERENCE) {
        ink.push(column, row);
      }
    }
  }

  return Int32Array.from(ink);
}

/** Ángulo de las líneas de texto alrededor de una altura relativa de la foto. */
export type LineSlope = { y: number; angle: number };

const BAND_HEIGHT_RATIO = 0.14;
const BAND_STEP_RATIO = 0.07;
const MIN_BAND_INK_PIXELS = 150;
const MIN_CORRECTION_DEGREES = 0.8;

/**
 * Busca el ángulo con mayor concentración de tinta por filas entre los
 * píxeles indicados.
 *
 * @returns Ángulo en grados y su ventaja sobre la proyección horizontal.
 */
function bestProjectionAngle(ink: Int32Array, size: number, offset: number) {
  let bestAngle = 0;
  let bestScore = projectionScore(ink, 0, offset, size);
  const flatScore = bestScore;
  for (let angle = -MAX_SKEW_DEGREES; angle <= MAX_SKEW_DEGREES; angle += COARSE_STEP) {
    const score = projectionScore(ink, angle, offset, size);
    if (score > bestScore) {
      bestScore = score;
      bestAngle = angle;
    }
  }
  const coarseAngle = bestAngle;
  for (let angle = coarseAngle - COARSE_STEP; angle <= coarseAngle + COARSE_STEP; angle += FINE_STEP) {
    const score = projectionScore(ink, angle, offset, size);
    if (score > bestScore) {
      bestScore = score;
      bestAngle = angle;
    }
  }
  return { angle: Math.round(bestAngle * 10) / 10, gain: bestScore / Math.max(1, flatScore) };
}

/**
 * Estima la inclinación de las líneas por franjas horizontales. Una boleta
 * curvada o fotografiada en perspectiva tiene líneas que suben arriba y bajan
 * abajo, por lo que un solo ángulo no alcanza para enderezarla.
 *
 * @param image Muestra en escala de grises de unos 1000 px.
 * @param bounds Zona del papel, para ignorar el fondo y los bordes.
 * @returns Ángulos por altura, ordenados de arriba abajo, o una lista vacía
 * si no hay texto suficiente o las líneas ya están derechas.
 */
export function estimateLineSlopes(image: GrayImage, bounds?: SkewBounds): LineSlope[] {
  const ink = findInkPixels(image, bounds);
  if (ink.length / 2 < MIN_INK_PIXELS) return [];

  const offset = image.width;
  const size = image.width + image.height * 2;
  const top = (bounds?.top ?? 0) * image.height;
  const bottom = (bounds?.bottom ?? 1) * image.height;
  const bandHeight = Math.max(8, (bottom - top) * BAND_HEIGHT_RATIO);
  const step = Math.max(4, (bottom - top) * BAND_STEP_RATIO);
  const slopes: LineSlope[] = [];

  for (let bandTop = top; bandTop < bottom - step; bandTop += step) {
    const bandBottom = Math.min(bottom, bandTop + bandHeight);
    const band: number[] = [];
    for (let index = 0; index < ink.length; index += 2) {
      const row = ink[index + 1];
      if (row >= bandTop && row < bandBottom) band.push(ink[index], row);
    }
    if (band.length / 2 < MIN_BAND_INK_PIXELS) continue;
    const { angle, gain } = bestProjectionAngle(Int32Array.from(band), size, offset);
    if (gain >= MIN_SCORE_GAIN) {
      slopes.push({ y: (bandTop + bandBottom) / 2 / image.height, angle });
    }
  }

  const fitted = fitSmoothSlopes(slopes);
  return fitted.some(({ angle }) => Math.abs(angle) >= MIN_CORRECTION_DEGREES) ? fitted : [];
}

const MAX_FIT_RESIDUAL = 2;
const MIN_FIT_POINTS = 3;

/**
 * Ajusta una recta ángulo-altura y descarta las franjas que más se apartan.
 * La curvatura del papel cambia el ángulo de forma gradual; un salto brusco
 * suele venir de una franja que alineó el nombre de una fila con el precio de
 * la siguiente, o de un logo.
 *
 * @param slopes Ángulos medidos por franja.
 * @returns Ángulos de la recta ajustada en las alturas medidas.
 */
function fitSmoothSlopes(slopes: LineSlope[]): LineSlope[] {
  if (slopes.length < MIN_FIT_POINTS) {
    return slopes.length === 0 ? [] : [{ y: 0.5, angle: median(slopes.map(({ angle }) => angle)) }];
  }

  let points = slopes;
  let line = fitLine(points);
  while (points.length > MIN_FIT_POINTS) {
    const residuals = points.map(({ y, angle }) => Math.abs(angle - (line.intercept + line.slope * y)));
    const worst = residuals.indexOf(Math.max(...residuals));
    if (residuals[worst] <= MAX_FIT_RESIDUAL) break;
    points = points.filter((_, index) => index !== worst);
    line = fitLine(points);
  }

  return slopes.map(({ y }) => ({
    y,
    angle: Math.round((line.intercept + line.slope * y) * 10) / 10,
  }));
}

function fitLine(points: LineSlope[]) {
  const meanY = points.reduce((sum, { y }) => sum + y, 0) / points.length;
  const meanAngle = points.reduce((sum, { angle }) => sum + angle, 0) / points.length;
  let covariance = 0;
  let variance = 0;
  for (const { y, angle } of points) {
    covariance += (y - meanY) * (angle - meanAngle);
    variance += (y - meanY) ** 2;
  }
  const slope = variance > 0 ? covariance / variance : 0;
  return { slope, intercept: meanAngle - slope * meanY };
}

function median(values: number[]): number {
  const sorted = [...values].sort((first, second) => first - second);
  return sorted[Math.floor(sorted.length / 2)];
}

/**
 * Interpola el ángulo de las líneas para una altura relativa.
 */
function slopeAt(slopes: LineSlope[], y: number): number {
  if (y <= slopes[0].y) return slopes[0].angle;
  const last = slopes[slopes.length - 1];
  if (y >= last.y) return last.angle;
  const next = slopes.findIndex((slope) => slope.y >= y);
  const previous = slopes[next - 1];
  const ratio = (y - previous.y) / (slopes[next].y - previous.y);
  return previous.angle + (slopes[next].angle - previous.angle) * ratio;
}

/**
 * Endereza las líneas desplazando cada columna en vertical según el ángulo
 * de su franja. El centro horizontal queda fijo, así que la altura de cada
 * línea se conserva y solo se corrige su inclinación.
 *
 * @param image Píxeles RGBA de la foto.
 * @param slopes Ángulos estimados por franja.
 * @returns Nueva imagen con fondo blanco donde no hay datos de origen.
 */
export function straightenLines(
  image: { data: Uint8ClampedArray; width: number; height: number },
  slopes: LineSlope[],
): Uint8ClampedArray {
  const { data, width, height } = image;
  const output = new Uint8ClampedArray(data.length).fill(255);
  const centerX = width / 2;
  for (let row = 0; row < height; row += 1) {
    const tangent = Math.tan((slopeAt(slopes, row / height) * Math.PI) / 180);
    for (let column = 0; column < width; column += 1) {
      const sourceY = row + (column - centerX) * tangent;
      const upper = Math.floor(sourceY);
      if (upper < 0 || upper >= height - 1) continue;
      const weight = sourceY - upper;
      const target = (row * width + column) * 4;
      const first = (upper * width + column) * 4;
      const second = first + width * 4;
      for (let channel = 0; channel < 3; channel += 1) {
        output[target + channel] = data[first + channel] * (1 - weight) + data[second + channel] * weight;
      }
    }
  }
  return output;
}

/**
 * Mide cuán concentrada queda la tinta en filas al proyectarla con un ángulo.
 * Las líneas de texto alineadas con la proyección dan filas muy llenas y
 * espacios vacíos entre ellas, lo que eleva la suma de cuadrados.
 */
function projectionScore(ink: Int32Array, degrees: number, offset: number, size: number): number {
  const radians = (degrees * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const bins = new Uint32Array(size);
  for (let index = 0; index < ink.length; index += 2) {
    const bin = Math.round(ink[index + 1] * cos - ink[index] * sin) + offset;
    if (bin >= 0 && bin < size) bins[bin] += 1;
  }
  let score = 0;
  for (const count of bins) score += count * count;
  return score;
}

/**
 * Estima cuántos grados están giradas las líneas de texto de una foto.
 *
 * @param image Muestra en escala de grises, idealmente de unos 1000 px.
 * @param bounds Zona del papel, para ignorar el fondo y los bordes.
 * @returns Ángulo en grados en sentido horario (con el eje y hacia abajo), o
 * 0 si no hay texto suficiente o ningún ángulo mejora claramente la lectura.
 */
export function estimateSkewAngle(image: GrayImage, bounds?: SkewBounds): number {
  const ink = findInkPixels(image, bounds);
  if (ink.length / 2 < MIN_INK_PIXELS) return 0;

  const { angle, gain } = bestProjectionAngle(ink, image.width + image.height * 2, image.width);
  return gain >= MIN_SCORE_GAIN ? angle : 0;
}
