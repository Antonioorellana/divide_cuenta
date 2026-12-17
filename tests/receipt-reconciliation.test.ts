import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseReceiptText } from "../domain/receipt-parser.ts";
import {
  reconcileReceiptReadings,
  selectReconciledReading,
} from "../domain/receipt-reconciliation.ts";

describe("selectReconciledReading", () => {
  it("recupera filas cuando ambas pasadas leen el mismo subtotal", () => {
    const original = parseReceiptText("1 CAFE $8.000\nSUBTOTAL $3.000");
    const alternate = parseReceiptText("1 CAFE $2.000\n1 AGUA $1.000\nSUBTOTAL $3.000");

    assert.equal(selectReconciledReading(original, alternate), alternate);
  });

  it("descarta una alternativa si pierde filas o discrepa del subtotal original", () => {
    const original = parseReceiptText("1 CAFE $8.000\n1 AGUA $1.000\nSUBTOTAL $3.000");
    const fewerItems = parseReceiptText("1 CAFE $3.000\nSUBTOTAL $3.000");
    const differentSubtotal = parseReceiptText("1 CAFE $2.000\n1 AGUA $2.000\nSUBTOTAL $4.000");
    const doesNotAddUp = parseReceiptText("1 CAFE $3.000\n1 AGUA $1.000\nSUBTOTAL $3.000");

    assert.equal(selectReconciledReading(original, fewerItems), null);
    assert.equal(selectReconciledReading(original, differentSubtotal), null);
    assert.equal(selectReconciledReading(original, doesNotAddUp), null);
  });
});

describe("reconcileReceiptReadings", () => {
  it("usa una lectura completa corroborada cuando otra pasada leyó mal el subtotal", () => {
    const original = parseReceiptText("1 CERVEZA 59.380\n1 AGUA 1.500\nSUBTOTAL 10.680");
    const first = parseReceiptText("1 CERVEZA 9.380\n1 AGUA 1.500\nSUBTOTAL 10.880");
    const second = parseReceiptText("1 CERVEZA 9.380\n1 AGUA 1.500\nSUBTOTAL 10.880");
    const differentQuantity = parseReceiptText("2 CERVEZA 9.380\n1 AGUA 1.500\nSUBTOTAL 10.880");

    assert.equal(reconcileReceiptReadings(original, [first, second]), first);
    assert.equal(reconcileReceiptReadings(original, [first, differentQuantity]), original);
  });

  it("cambia un dígito extra al principio solo si otra pasada lee el precio correcto", () => {
    const original = parseReceiptText("1 CERVEZA 49.380\n1 AGUA 1.500\nSUBTOTAL $10.880");
    const retry = parseReceiptText("1 CERVEZA S9.380\n1 AGUA $1.500\nSUBTOTAL $10.880");

    assert.equal(reconcileReceiptReadings(original, []).items[0].total, 49380);
    assert.equal(reconcileReceiptReadings(original, [retry]).items[0].total, 9380);
  });

  it("recupera un borrador vacío cuando dos pasadas coinciden en el subtotal", () => {
    const original = parseReceiptText("PRE-CUENTA");
    const recovered = parseReceiptText("1 CERVEZA S9.380\n1 AGUA $1.500\nSUBTOTAL $10.880");
    const reference = parseReceiptText("SUBTOTAL $10.880");
    const differentPrices = parseReceiptText("1 CERVEZA $9.880\n1 AGUA $1.000\nSUBTOTAL $10.880");

    assert.equal(reconcileReceiptReadings(original, [recovered, reference]), recovered);
    assert.deepEqual(reconcileReceiptReadings(original, [recovered]).items, []);
    assert.deepEqual(reconcileReceiptReadings(original, [recovered, differentPrices]).items, []);
  });

  it("acepta montos repetidos por dos pasadas aunque una no haya leído la cantidad", () => {
    const original = parseReceiptText("1 Tabla del asador 26.900");
    const first = parseReceiptText(
      "2 Mojitos frutales 15.000\n1 Kunstmann Torobayo 500c 5.700\n1 Tabla del asador 26.900\nSubtotal 47.600",
    );
    const second = parseReceiptText(
      "2 Mojitos frutales 15.000\n] Kunstmann Torobayo 500c 5.700\n1 Tabla del asador 26.900\nSubtotal 47.600",
    );
    const misreadQuantity = parseReceiptText(
      "aci 12 Mojitos frutales 15.000\n1 Kunstmann Torobayo 500c 5.700\n1 Tabla del asador 26.900\nSubtotal 47.600",
    );

    const conflictingQuantity = parseReceiptText(
      "3 Mojitos frutales 15.000\n1 Kunstmann Torobayo 500c 5.700\n1 Tabla del asador 26.900\nSubtotal 47.600",
    );

    assert.equal(reconcileReceiptReadings(original, [first, misreadQuantity, second]), first);
    assert.equal(reconcileReceiptReadings(original, [misreadQuantity, first]), first);
    assert.deepEqual(
      reconcileReceiptReadings(original, [first, conflictingQuantity]).items.map(({ total }) => total),
      [26900],
    );
  });

  it("acepta una lectura completa que cuadra con el subtotal de la mayoría", () => {
    const original = parseReceiptText("1 Tabla del asador 26.900");
    const complete = parseReceiptText(
      "2 Mojitos frutales 15.000\n1 Kunstmann Torobayo 500c 5.700\n1 Tabla del asador 26.900\nSubtotal 47.600",
    );
    const partial = parseReceiptText("1 Kunstmann Torobayo 500c 5.700\n1 Tabla del asador 26.900\nSubtotal 47.600");
    const misreadSubtotal = parseReceiptText("1 Tabla del asador 26.900\nSubtotal 47.500");

    assert.equal(reconcileReceiptReadings(original, [misreadSubtotal, complete, partial]), complete);
    assert.equal(reconcileReceiptReadings(original, [misreadSubtotal, complete]), original);
  });

  it("corrige dos importes leídos por separado si cuadran con el subtotal", () => {
    const original = parseReceiptText(`
      2 SCHOP AUSTRAL CALAF $49.380
      C. CAMARONCHELA
      1 TROPICAL GIN $65.490
    `);
    const withSubtotal = parseReceiptText(`
      2 SCHOP AUSTRAL CALAF $49.380
      C. CAMARONCHELA
      1 TROPICAL GIN $6.490
      Total (Impuestos Incl.) $15.870
    `);
    const withColumn = parseReceiptText(`
      2 CHOP AUSTRAL CALAF $9.380
      C. CAMARONCHELA
      1 TROPICAL GIN $65.490
    `);

    const result = reconcileReceiptReadings(original, [withSubtotal, withColumn]);

    assert.equal(result.declaredSubtotal, 15870);
    assert.deepEqual(result.items.map(({ total }) => total), [9380, 6490]);
    assert.deepEqual(
      result.items.map(({ id, name, quantity }) => ({ id, name, quantity })),
      original.items.map(({ id, name, quantity }) => ({ id, name, quantity })),
    );
  });

  it("conserva los importes si dos correcciones distintas cuadran", () => {
    const original = parseReceiptText("1 CAFE $3.000\n1 AGUA $3.000");
    const retry = parseReceiptText("1 CAFE $2.000\n1 AGUA $2.000\nSUBTOTAL $5.000");

    const result = reconcileReceiptReadings(original, [retry]);

    assert.equal(result.declaredSubtotal, 5000);
    assert.deepEqual(result.items, original.items);
  });

  it("conserva el borrador cuando las lecturas discrepan sobre el subtotal", () => {
    const original = parseReceiptText("1 CAFE $9.000\nSUBTOTAL $3.000");
    const retry = parseReceiptText("1 CAFE $2.000\nSUBTOTAL $2.000");

    assert.equal(reconcileReceiptReadings(original, [retry]), original);
  });

  it("evita inferir precios si hay líneas repetidas o falta el subtotal", () => {
    const repeated = parseReceiptText("1 CAFE $3.000\n1 CAFE $4.000");
    const retry = parseReceiptText("1 CAFE $2.000\nSUBTOTAL $6.000");
    const withoutSubtotal = parseReceiptText("1 CAFE $3.000");
    const totalOnly = parseReceiptText("1 CAFE $2.000\nTOTAL $2.000");

    assert.deepEqual(reconcileReceiptReadings(repeated, [retry]).items, repeated.items);
    assert.equal(reconcileReceiptReadings(withoutSubtotal, [totalOnly]), withoutSubtotal);
  });
});
