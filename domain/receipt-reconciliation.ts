import type { BillItem } from "./models.ts";
import type { ReceiptParseResult } from "./receipt-parser.ts";

export type ReceiptDraft = Pick<
  ReceiptParseResult,
  "items" | "ignoredLineCount" | "declaredSubtotal"
> & Partial<Pick<ReceiptParseResult, "explicitQuantities">>;

type PriceChange = { itemIndex: number; amount: number; difference: number };

/**
 * Acepta una lectura alternativa completa cuando el subtotal impreso se
 * reconoce igual en ambas pasadas y la alternativa cuadra sin perder filas.
 *
 * @param original Lectura que aporta la primera referencia del subtotal.
 * @param alternate Lectura completa obtenida con otro preprocesamiento.
 * @returns Borrador alternativo si coincide con la referencia, o `null`.
 */
export function selectReconciledReading(
  original: ReceiptDraft,
  alternate: ReceiptDraft,
): ReceiptDraft | null {
  if (
    original.declaredSubtotal === null ||
    alternate.declaredSubtotal !== original.declaredSubtotal ||
    alternate.items.length === 0 ||
    alternate.items.length < original.items.length
  ) {
    return null;
  }

  const subtotal = alternate.items.reduce((sum, item) => sum + item.total, 0);
  return subtotal === original.declaredSubtotal ? alternate : null;
}

/**
 * Compara dos filas sin confundir líneas repetidas o variantes de un producto.
 *
 * @param original Fila del borrador inicial.
 * @param alternate Fila de una segunda lectura.
 * @returns Si coinciden la cantidad y el nombre, con tolerancia a una letra
 * inicial perdida cuando también coincide el detalle de la variante.
 */
function sameReceiptItem(original: BillItem, alternate: BillItem): boolean {
  if (original.quantity !== alternate.quantity) {
    return false;
  }

  const firstName = original.name.toLocaleLowerCase("es-CL");
  const secondName = alternate.name.toLocaleLowerCase("es-CL");
  if (firstName === secondName) {
    return true;
  }

  return (
    firstName.includes(" · ") &&
    ((/^\p{L}{2}/u.test(firstName) && firstName.slice(1) === secondName) ||
      (/^\p{L}{2}/u.test(secondName) && secondName.slice(1) === firstName))
  );
}

/**
 * Busca una solución única usando como máximo dos importes alternativos.
 *
 * @param changes Importes realmente leídos en otra pasada y asociados a su fila.
 * @param difference Variación necesaria para cuadrar el subtotal impreso.
 * @returns Cambios únicos, o `null` si no hay solución o hay más de una.
 */
function findUniqueChanges(
  changes: PriceChange[],
  difference: number,
): PriceChange[] | null {
  let solution: PriceChange[] | null = null;
  const byDifference = new Map<number, PriceChange[]>();

  for (const change of changes) {
    if (change.difference === difference) {
      if (solution) {
        return null;
      }
      solution = [change];
    }

    for (const complement of byDifference.get(difference - change.difference) ?? []) {
      if (complement.itemIndex === change.itemIndex) {
        continue;
      }
      if (solution) {
        return null;
      }
      solution = [complement, change];
    }

    const group = byDifference.get(change.difference) ?? [];
    group.push(change);
    byDifference.set(change.difference, group);
  }

  return solution;
}

/**
 * Usa solo importes leídos para la misma fila y respaldados por el subtotal.
 *
 * @param original Borrador inicial, que conserva el orden y los nombres.
 * @param alternateReadings Lecturas independientes de la misma fotografía.
 * @returns Borrador con el subtotal detectado y los precios conciliados cuando
 * existe una única solución. Ante ambigüedad, conserva los importes iniciales.
 */
export function reconcileReceiptReadings(
  original: ReceiptDraft,
  alternateReadings: ReceiptDraft[],
): ReceiptDraft {
  const readings = [original, ...alternateReadings];
  const subtotalsDisagree = new Set(
    readings.map(({ declaredSubtotal }) => declaredSubtotal).filter((subtotal) => subtotal !== null),
  ).size > 1;
  if (subtotalsDisagree) {
    const corroborated = findCorroboratedReading(original, alternateReadings);
    if (corroborated) {
      return corroborated;
    }
    // Con subtotales en conflicto no se corrigen precios sueltos: solo se
    // acepta una lectura completa que cuadre con el subtotal de la mayoría.
    const majority = majoritySubtotal(readings);
    const reference = { ...original, declaredSubtotal: majority };
    const balanced = majority === null ? [] : alternateReadings.filter(
      (reading) => selectReconciledReading(reference, reading),
    );
    return mostSupportedReading(balanced, true) ?? original;
  }

  const declaredSubtotal = majoritySubtotal(readings);
  if (declaredSubtotal === null) {
    return original;
  }

  const draft = { ...original, declaredSubtotal };
  const currentSubtotal = original.items.reduce((sum, item) => sum + item.total, 0);
  const difference = declaredSubtotal - currentSubtotal;
  if (difference === 0) {
    return draft;
  }

  if (
    original.declaredSubtotal === null &&
    alternateReadings.filter((reading) => reading.declaredSubtotal === declaredSubtotal).length >= 2
  ) {
    const balanced = alternateReadings.filter((reading) => selectReconciledReading(draft, reading));
    // Dos pasadas que cuadran con el mismo reparto confirman la lectura antes
    // de reemplazar filas completas. Otra pasada que también cuadra pero leyó
    // mal una cantidad no la invalida, salvo que tenga el mismo respaldo.
    const corroborated = mostSupportedReading(balanced, true);
    if (corroborated) {
      return corroborated;
    }
  }

  const changes = original.items.flatMap((item, itemIndex) => {
    const possibleAmounts = new Set<number>();
    for (const reading of alternateReadings) {
      const matches = reading.items.filter((candidate) => sameReceiptItem(item, candidate));
      if (matches.length !== 1) {
        continue;
      }
      const [match] = matches;
      const unambiguous = original.items.filter(
        (candidate) => sameReceiptItem(candidate, match),
      ).length === 1;
      if (unambiguous && match.total !== item.total) {
        possibleAmounts.add(match.total);
      }
    }
    return Array.from(possibleAmounts, (amount) => ({
      itemIndex,
      amount,
      difference: amount - item.total,
    }));
  });

  const solution = findUniqueChanges(changes, difference);
  if (!solution) {
    return draft;
  }

  return {
    ...draft,
    items: draft.items.map((item, index) => {
      const change = solution.find(({ itemIndex }) => itemIndex === index);
      return change ? { ...item, total: change.amount } : item;
    }),
  };
}

/**
 * Elige el subtotal impreso que leyeron las pasadas. Si discrepan, gana el que
 * repiten al menos dos pasadas, siempre que ningún otro tenga el mismo apoyo:
 * una lectura aislada de 47.500 no debe anular cuatro de 47.600.
 *
 * @param readings Todas las pasadas de la foto.
 * @returns Subtotal respaldado o `null` si no hay ninguno o empatan.
 */
function majoritySubtotal(readings: ReceiptDraft[]): number | null {
  const votes = new Map<number, number>();
  for (const { declaredSubtotal } of readings) {
    if (declaredSubtotal !== null) {
      votes.set(declaredSubtotal, (votes.get(declaredSubtotal) ?? 0) + 1);
    }
  }
  const ranked = [...votes].sort((first, second) => second[1] - first[1]);
  if (ranked.length === 0) return null;
  if (ranked.length === 1) return ranked[0][0];
  return ranked[0][1] >= 2 && ranked[0][1] > ranked[1][1] ? ranked[0][0] : null;
}

/**
 * Cuenta las cantidades leídas en la boleta y no asumidas.
 */
function explicitCount(reading: ReceiptDraft): number {
  return (reading.explicitQuantities ?? []).filter((quantity) => quantity !== null).length;
}

/**
 * Agrupa lecturas que cuadran con el subtotal por sus importes y elige la del
 * grupo con más respaldo. Una cantidad que el OCR no leyó (y se asumió 1) no
 * cuenta como desacuerdo; dos cantidades leídas distintas para la misma fila,
 * sí. Dentro del grupo gana la lectura con más cantidades leídas.
 *
 * @param readings Lecturas que ya cuadran con el subtotal.
 * @param acceptSingle Acepta un único grupo aunque tenga una sola pasada,
 * cuando otra pasada ya confirmó el subtotal.
 * @returns Lectura respaldada o `null` si no hay acuerdo claro.
 */
function mostSupportedReading(readings: ReceiptDraft[], acceptSingle: boolean): ReceiptDraft | null {
  const groups = new Map<string, ReceiptDraft[]>();
  for (const reading of readings) {
    const key = JSON.stringify(reading.items.map(({ total }) => total));
    const group = groups.get(key) ?? [];
    group.push(reading);
    groups.set(key, group);
  }

  const ranked = [...groups.values()].sort((first, second) => second.length - first.length);
  const [best, runnerUp] = ranked;
  if (!best || (!(acceptSingle && ranked.length === 1) &&
    (best.length < 2 || best.length === runnerUp?.length))) {
    return null;
  }

  const readQuantities = best[0].items.map((_, index) => new Set(
    best.flatMap(({ explicitQuantities }) => explicitQuantities?.[index] ?? []),
  ));
  if (readQuantities.some((quantities) => quantities.size > 1)) {
    return null;
  }
  return best.reduce((chosen, reading) => explicitCount(reading) > explicitCount(chosen) ? reading : chosen);
}

/**
 * Recupera una lectura completa si dos pasadas coinciden en todos los
 * importes y el subtotal, aun cuando otra haya leído mal la etiqueta.
 *
 * @param original Borrador inicial que fija la cobertura mínima de filas.
 * @param alternates Pasadas independientes de la foto.
 * @returns Única lectura respaldada por dos pasadas o `null` si hay conflicto.
 */
function findCorroboratedReading(original: ReceiptDraft, alternates: ReceiptDraft[]): ReceiptDraft | null {
  const balanced = [original, ...alternates].filter((draft) =>
    selectReconciledReading({ ...original, declaredSubtotal: draft.declaredSubtotal }, draft),
  );
  return mostSupportedReading(balanced, false);
}
