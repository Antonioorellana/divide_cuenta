import type { BillItem } from "./models.ts";

export type ReceiptParseResult = {
  items: BillItem[];
  /** Cantidad impresa de cada consumo, o `null` si se asumió 1. */
  explicitQuantities: Array<number | null>;
  explicitQuantityCount: number;
  ignoredLineCount: number;
  declaredSubtotal: number | null;
  declaredTotal: number | null;
  warnings: string[];
};

const SUMMARY_LABEL =
  /^(?:total|sub\s*total|propina|iva|impuesto|neto|exento|descuento|efectivo|tarjeta|debito|credito|vuelto|cambio|pago|monto|comensal(?:es)?)\b/;
const SUBTOTAL_LABEL =
  /^(?:sub\s*total\b|total\s*\(?\s*(?:impuestos?\s+incl(?:uidos?)?\b|sin\s+propina\b))/;
const ORDER_TOTAL_LABEL = /^total\s+comanda\b(?=\s*[:$＄.\-\d])/;
const AMOUNT_DUE_LABEL = /^total\s+a\s+pagar\b(?=\s*[:$＄.\-\d])/;
const TOTAL_LABEL = /^total\b(?!\s*(?:\/|por\b))/;
const TIP_LABEL = /^propina\b/;
const SUMMARY_NOISE = /^[\p{L}\d]{1,2}[ \t]{2,}(?=(?:(?:sub\s*)?tota[l1i\]]?|propina)(?=\W|$))/u;
const HEADER_LABEL = /^(?:mesa|personas?|[il1]d|fecha|garzon(?:a)?|cajer[oa]|folio|rut)\s*:/;
// Encabezado sin dos puntos: etiqueta seguida solo de un número, fecha u hora.
const HEADER_NUMBER_LINE =
  /^(?:mesa|personas?|[il1]d|fecha|hora|garzon(?:a)?|mesero|cajer[oa]|caja|folio|rut|boleta|factura|ticket|comanda|orden|pedido|n[°º]|nro|numero|fono|telefono|tel|terminal|transaccion|autorizacion|codigo|cod)(?!\p{L})[\s.:#°º-]*(?:n[°ºo.]?\s*)?[#:.\s-]*\d[\d\s/.:#-]*$/u;
const PER_PERSON_TOTAL = /\btotal\s*(?:\/\s*|por\s+)(?:comensal|persona)\b/;
const MODIFIER_LINE = /^c{1,2}[.,]\s+(.+)$/i;
const TRAILING_OCR_FRAGMENT = /(?<=\d)[ \t]{2,}[\p{L}]{1,2}\.?\s*$/u;

// Una S suelta del nombre solo cuenta como moneda si pertenece a la columna de precios.
const CURRENCY_MARKER =
  /(?:[$＄]\s*|(?<![^\s+-])S(?=\d)|(?<=^|[ \t]{2}|[+-][ \t]*)S[ \t]+)/i;
const MONEY_AT_END = new RegExp(
  String.raw`(?<![\d.,/])(?:[+-]\s*)?(?:${CURRENCY_MARKER.source})?(\d{1,3}(?:(?:[.,]\s*|\s)\d{3})+|\d{3,8})(?:\s*(?:clp|pesos?))?\s*$`,
  "i",
);
const MONEY_ONLY = new RegExp(`^${MONEY_AT_END.source}`, "i");
const QUANTITY_PREFIX =
  /^[^\p{L}\d]{0,3}([1-9]\d?)(?:[.,]0{1,2})?\s*(?:[xX*]\s*)?(.+)$/u;
// Restos del borde del papel o de la mesa delante de la columna de cantidades.
const MARGIN_NOISE = /^(?:[^\s\d]{1,3}\s+){1,2}(?=[1-9](?:[.,]0{1,2})?\s+\p{L})/u;
// Un 1 de la columna de cantidades leído como barra o como I mayúscula.
const ONE_AS_BAR = /^[|Il!\]](?=\s+\p{L}{2})/u;
const CLEAN_QUANTITY_ROW = /^[^\p{L}\d]{0,3}[1-9]\d?(?:[.,]0{1,2})?\s+\p{L}/u;
const QUANTITY_SUFFIX = /^(.*\p{L}.*?)\s+[xX×*]\s?([1-9]\d?)$/u;
// Columna de precio unitario, con o sin una columna de cantidad delante.
const UNIT_PRICE_TAIL =
  /^(.*?\p{L}.*?)\s+(?:(?:[xX×*]\s?)?([1-9]\d?)(?:[.,]0{1,2})?\s+)?(?:[$＄]\s*)?(\d{1,3}(?:[.,]\d{3})+|\d{3,8})$/u;

// Letras que el OCR suele leer en lugar de dígitos dentro de un monto.
const DIGIT_LOOKALIKES: Record<string, string> = {
  O: "0", o: "0", Q: "0", I: "1", l: "1", S: "5", s: "5", B: "8", Z: "2", z: "2",
};
const PRICE_WITH_LOOKALIKES = new RegExp(
  String.raw`(^|[\s$＄])([0-9OoQIlSsBZz]{1,3}(?:[.,][0-9OoQIlSsBZz]{3})+)(?=(?:[ \t]{2,}\p{L}{1,2}\.?)?\s*$)`,
  "u",
);

/**
 * Convierte un monto chileno reconocido por OCR a pesos enteros.
 *
 * @param token Texto que contiene el monto.
 * @returns Monto en CLP o `null` cuando el texto no representa un monto válido.
 */
export function parseChileanAmount(token: string): number | null {
  const trimmed = token.trim();
  const match = trimmed.match(MONEY_ONLY);
  if (!match || /^[+-]/.test(trimmed)) {
    return null;
  }

  const digits = match[1].replace(/\D/g, "");
  const value = Number(digits);
  return digits.length <= 8 && value > 0 ? value : null;
}

/**
 * Normaliza etiquetas de la boleta y descarta marcas impresas a su izquierda.
 *
 * @param value Línea leída por OCR.
 * @returns Texto comparable que conserva letras y números.
 */
function normalizeSummaryLabel(value: string): string {
  return value
    .replace(/^[^\p{L}\p{N}]+/u, "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("es-CL")
    .replace(SUMMARY_NOISE, "")
    .replace(/^((?:sub\s*)?tota)[\]1i]?(?=\W|$)/, "$1l");
}

function isSummaryLine(line: string): boolean {
  const normalized = normalizeSummaryLabel(line);
  // El margen puede dejar una o dos letras sueltas delante de un encabezado.
  const withoutMargin = normalized.replace(/^\S{1,2}\s+/, "");
  return (
    SUMMARY_LABEL.test(normalized) ||
    PER_PERSON_TOTAL.test(normalized) ||
    [normalized, withoutMargin].some(
      (label) => HEADER_LABEL.test(label) || HEADER_NUMBER_LINE.test(label),
    )
  );
}

/**
 * Corrige letras leídas en lugar de dígitos en el monto final de una línea,
 * como `S.900` o `12.5OO`. Solo actúa si el texto tiene la forma de un monto
 * con separador de miles y al menos dos dígitos reales, para no tocar nombres.
 * Una S pegada a los dígitos se conserva como signo de moneda.
 *
 * @param line Línea de OCR.
 * @returns Línea con el monto reparado, o sin cambios.
 */
function repairPriceDigits(line: string): string {
  return line.replace(PRICE_WITH_LOOKALIKES, (match, prefix: string, token: string) => {
    const currency = /^[Ss](?=\d)/.test(token) ? token[0] : "";
    const amount = token.slice(currency.length);
    const realDigits = amount.replace(/\D/g, "").length;
    if (!/[^\d.,]/.test(amount) || realDigits < 2) {
      return match;
    }
    return prefix + currency + amount.replace(/[OoQIlSsBZz]/g, (letter) => DIGIT_LOOKALIKES[letter]);
  });
}

/**
 * Separa la columna de precio unitario (y la de cantidad, si está entre el
 * nombre y el precio) cuando la multiplicación coincide con el total de la fila.
 *
 * @param itemText Texto de la fila sin el total.
 * @param total Total de la fila.
 * @param quantity Cantidad leída al inicio de la fila, si existe.
 * @returns Nombre y cantidad respaldados por el cálculo, o `null`.
 */
function splitUnitPrice(
  itemText: string,
  total: number,
  quantity: number | null,
): { name: string; quantity: number } | null {
  const match = itemText.match(UNIT_PRICE_TAIL);
  if (!match) return null;
  const middleQuantity = match[2] ? Number(match[2]) : null;
  if (middleQuantity !== null && quantity !== null) return null;
  const unitPrice = parseChileanAmount(match[3]);
  const units = middleQuantity ?? quantity ?? 1;
  return unitPrice !== null && unitPrice * units === total
    ? { name: match[1], quantity: units }
    : null;
}

function cleanItemName(value: string): string {
  return value
    .replace(/\b(?:cant(?:idad)?|precio|valor|unit(?:ario)?)\b/gi, " ")
    .replace(
      /(?:\$\s*)?\d{1,3}(?:(?:[.,]\s*|\s)\d{3})+(?=\s|$)/g,
      " ",
    )
    .replace(/^[#.:;,\-\s]+|[#.:;,\-\s]+$/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function normalizeOcrLine(value: string): string {
  const line = value
    .replace(/[|¦]/g, "I")
    .replace(/^[^\p{L}\d]{1,3}(?=\s*[1Il][.,]0{2}\s)/u, "")
    .replace(/^[Il](?=[.,]0{2}\s)/, "1");
  return repairPriceDigits(line)
    .replace(/(\d)\s*[.,]\s*(\d{3})(?=\D*$)/, "$1.$2")
    .trim();
}

/**
 * Encuentra el importe de una línea, incluso si el fondo dejó letras aisladas
 * después de la columna de precios en una fila con cantidad explícita.
 *
 * @param line Línea de OCR con la separación entre columnas intacta.
 * @returns Coincidencia del importe o `null`.
 */
function findLineAmount(line: string): RegExpMatchArray | null {
  const amount = line.match(MONEY_AT_END);
  if (amount || !QUANTITY_PREFIX.test(line)) {
    return amount;
  }

  return line.replace(TRAILING_OCR_FRAGMENT, "").match(MONEY_AT_END);
}

function mergeDetachedPrices(lines: string[]): string[] {
  const mergedLines: string[] = [];

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const nextLine = lines[index + 1];
    const label = normalizeSummaryLabel(line);
    const detachable = QUANTITY_PREFIX.test(line) ||
      SUBTOTAL_LABEL.test(label) || TOTAL_LABEL.test(label) || TIP_LABEL.test(label);

    if (
      detachable &&
      !MONEY_AT_END.test(line) &&
      nextLine &&
      MONEY_ONLY.test(nextLine)
    ) {
      mergedLines.push(`${line} ${nextLine}`);
      index += 1;
      continue;
    }

    mergedLines.push(line);
  }

  return mergedLines;
}

/**
 * Extrae el último monto legible para la etiqueta solicitada.
 *
 * @param lines Líneas de OCR normalizadas.
 * @param label Patrón para identificar el tipo de total.
 * @returns Monto leído o `null` si falta la etiqueta o el precio.
 */
function findDeclaredAmount(lines: string[], label: RegExp): number | null {
  const candidates = lines
    .filter((line) => label.test(normalizeSummaryLabel(line)))
    .map((line) => line.replace(TRAILING_OCR_FRAGMENT, "").match(MONEY_AT_END)?.[0] ?? "")
    .map(parseChileanAmount)
    .filter((amount): amount is number => amount !== null);

  return candidates.at(-1) ?? null;
}

/**
 * Busca el subtotal de consumos antes de que el comercio agregue la propina.
 *
 * @param lines Líneas reconocidas, en el orden de la precuenta.
 * @param tipIndex Posición de la primera propina o -1 si no se leyó.
 * @returns Último subtotal legible anterior a la propina, o `null`.
 */
function findDeclaredSubtotal(lines: string[], tipIndex: number): number | null {
  const beforeTip = tipIndex === -1 ? lines : lines.slice(0, tipIndex);
  // «Total a pagar» por sí solo puede incluir propina. Solo sirve como
  // referencia si viene antes de una propina explícita y sin otro subtotal.
  return findDeclaredAmount(beforeTip, SUBTOTAL_LABEL) ??
    findDeclaredAmount(beforeTip, ORDER_TOTAL_LABEL) ??
    (tipIndex === -1 ? null : findDeclaredAmount(beforeTip, AMOUNT_DUE_LABEL));
}

/**
 * Interpreta texto OCR de una comanda o preboleta chilena.
 *
 * El analizador es deliberadamente conservador: solo crea consumos cuando una
 * línea contiene un nombre legible y un monto al final. El resultado siempre
 * debe ser revisado por la persona antes de continuar.
 *
 * @param rawText Texto completo entregado por el motor OCR.
 * @returns Borrador de consumos, líneas omitidas y advertencias de conciliación.
 */
export function parseReceiptText(rawText: string): ReceiptParseResult {
  const lines = mergeDetachedPrices(
    rawText
      .replace(/\r/g, "")
      .split("\n")
      .map(normalizeOcrLine)
      .filter(Boolean),
  );

  const declaredTotal = findDeclaredAmount(lines, TOTAL_LABEL);
  // Después de la propina solo vienen totales; una etiqueta mal leída no es un consumo.
  const tipIndex = lines.findIndex((line) => TIP_LABEL.test(normalizeSummaryLabel(line)));
  const declaredSubtotal = findDeclaredSubtotal(lines, tipIndex);
  // Con una columna de cantidades legible, las letras sueltas antes de un
  // número de un dígito son restos del margen y no parte del nombre.
  const hasQuantityColumn = lines.some(
    (line) => CLEAN_QUANTITY_ROW.test(line) && MONEY_AT_END.test(line),
  );
  const items: BillItem[] = [];
  const explicitQuantities: Array<number | null> = [];
  let explicitQuantityCount = 0;
  let ignoredLineCount = 0;
  let previousItem: BillItem | null = null;

  for (const [lineIndex, line] of lines.entries()) {
    const moneyMatch = findLineAmount(line);
    const modifier = line.match(MODIFIER_LINE);
    const hasModifierPrice =
      moneyMatch && (CURRENCY_MARKER.test(moneyMatch[0]) || /[.,]\d{3}/.test(moneyMatch[0]));
    if (modifier && !hasModifierPrice) {
      if (previousItem) {
        const detail = modifier[1].replace(/[ \t]{3,}.*$/, "");
        previousItem.name += ` · ${detail}`;
      } else {
        ignoredLineCount += 1;
      }
      continue;
    }

    previousItem = null;
    if (!moneyMatch || isSummaryLine(line) || (tipIndex !== -1 && lineIndex > tipIndex)) {
      ignoredLineCount += 1;
      continue;
    }

    const total = parseChileanAmount(moneyMatch[0]);
    if (total === null) {
      ignoredLineCount += 1;
      continue;
    }

    let itemText = line.slice(0, moneyMatch.index).trim();
    let explicitQuantity: number | null = null;
    if (hasQuantityColumn && !CLEAN_QUANTITY_ROW.test(itemText)) {
      itemText = itemText.replace(MARGIN_NOISE, "").replace(ONE_AS_BAR, "1");
    }
    const quantityMatch = itemText.match(QUANTITY_PREFIX);

    if (quantityMatch) {
      const parsedQuantity = Number(quantityMatch[1]);
      const possibleName = quantityMatch[2].trim();
      if (
        Number.isInteger(parsedQuantity) &&
        parsedQuantity >= 1 &&
        parsedQuantity <= 99 &&
        /\p{L}/u.test(possibleName)
      ) {
        explicitQuantity = parsedQuantity;
        itemText = possibleName;
      }
    }

    const unitPriceSplit = splitUnitPrice(itemText, total, explicitQuantity);
    if (unitPriceSplit) {
      itemText = unitPriceSplit.name;
      if (explicitQuantity !== null || unitPriceSplit.quantity > 1) {
        explicitQuantity = unitPriceSplit.quantity;
      }
    }

    const quantitySuffix = explicitQuantity === null ? itemText.match(QUANTITY_SUFFIX) : null;
    if (quantitySuffix) {
      explicitQuantity = Number(quantitySuffix[2]);
      itemText = quantitySuffix[1];
    }

    const name = cleanItemName(itemText.replace(/\s+\/\s*$/, ""));
    if (name.length < 2 || !/\p{L}/u.test(name)) {
      ignoredLineCount += 1;
      continue;
    }

    previousItem = {
      id: `ocr-${items.length + 1}`,
      name,
      quantity: explicitQuantity ?? 1,
      total,
      shared: false,
      assignments: {},
    };
    items.push(previousItem);
    explicitQuantities.push(explicitQuantity);
    if (explicitQuantity !== null) explicitQuantityCount += 1;
  }

  const warnings: string[] = [];
  const detectedSubtotal = items.reduce((sum, item) => sum + item.total, 0);
  if (
    declaredSubtotal !== null &&
    items.length > 0 &&
    detectedSubtotal !== declaredSubtotal
  ) {
    warnings.push(
      `La suma detectada es ${detectedSubtotal.toLocaleString("es-CL")} y la boleta muestra un subtotal de ${declaredSubtotal.toLocaleString("es-CL")}. Revisa precios o líneas faltantes.`,
    );
  }

  if (items.length === 0) {
    warnings.push(
      "No se detectaron consumos confiables. Prueba con una foto más recta y luminosa, o agrégalos manualmente.",
    );
  }

  return {
    items,
    explicitQuantities,
    explicitQuantityCount,
    ignoredLineCount,
    declaredSubtotal,
    declaredTotal,
    warnings,
  };
}
