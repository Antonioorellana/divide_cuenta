import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  parseChileanAmount,
  parseReceiptText,
} from "../domain/receipt-parser.ts";

describe("parseChileanAmount", () => {
  it("interpreta separadores habituales en pesos chilenos", () => {
    assert.equal(parseChileanAmount("$12.000"), 12000);
    assert.equal(parseChileanAmount("8 500"), 8500);
    assert.equal(parseChileanAmount("4500"), 4500);
  });

  it("rechaza fragmentos demasiado cortos o inválidos", () => {
    assert.equal(parseChileanAmount("10"), null);
    assert.equal(parseChileanAmount("sin precio"), null);
    assert.equal(parseChileanAmount("-$3.000"), null);
    assert.equal(parseChileanAmount("12.50"), null);
    assert.equal(parseChileanAmount("123456789"), null);
  });
});

describe("parseReceiptText", () => {
  it("une el importe de una etiqueta leída en otra línea y excluye el resumen de los cargos", () => {
    const draft = parseReceiptText([
      "2 Mojitos frutales       15.000",
      "1 Kunstmann Torobayo 500c       5.700",
      "1 Tabla del asador       26.900",
      "i    Subtota]",
      "47.600",
      "== Propina sugerida 10    4.760",
      "Subtota1    52.360",
      "Tota]",
      "52.360",
    ].join("\n"));

    assert.deepEqual(draft.items.map(({ name, quantity, total }) => [name, quantity, total]), [
      ["Mojitos frutales", 2, 15000],
      ["Kunstmann Torobayo 500c", 1, 5700],
      ["Tabla del asador", 1, 26900],
    ]);
    assert.equal(draft.declaredSubtotal, 47600);
    assert.equal(draft.declaredTotal, 52360);
  });

  it("extrae cantidades, nombres y totales sin convertir resúmenes en consumos", () => {
    const result = parseReceiptText(`
      RESTAURANT LA ESQUINA
      2 CERVEZA ARTESANAL       $8.000
      1X HAMBURGUESA ITALIANA   12.500
      TABLA PARA COMPARTIR      15.000
      SUBTOTAL                  35.500
      PROPINA SUGERIDA 10%       3.550
      TOTAL                     39.050
    `);

    assert.deepEqual(
      result.items.map(({ name, quantity, total }) => ({
        name,
        quantity,
        total,
      })),
      [
        { name: "CERVEZA ARTESANAL", quantity: 2, total: 8000 },
        { name: "HAMBURGUESA ITALIANA", quantity: 1, total: 12500 },
        { name: "TABLA PARA COMPARTIR", quantity: 1, total: 15000 },
      ],
    );
    assert.equal(result.declaredSubtotal, 35500);
    assert.equal(result.declaredTotal, 39050);
    assert.equal(result.warnings.length, 0);
  });

  it("preserva líneas repetidas como consumos independientes", () => {
    const result = parseReceiptText(`
      CERVEZA 4.000
      CERVEZA 4.000
      TOTAL 8.000
    `);

    assert.equal(result.items.length, 2);
    assert.notEqual(result.items[0].id, result.items[1].id);
    assert.equal(result.warnings.length, 0);
  });

  it("distingue etiquetas de resumen de palabras dentro del nombre", () => {
    const result = parseReceiptText(`
      ACEITE DE OLIVA 3.000
      PAN INTEGRAL 1.500
      IVA 19% 855
      SUB TOTAL 4.500
      TOTAL CON PROPINA 4.950
    `);

    assert.deepEqual(
      result.items.map(({ name, total }) => ({ name, total })),
      [
        { name: "ACEITE DE OLIVA", total: 3000 },
        { name: "PAN INTEGRAL", total: 1500 },
      ],
    );
    assert.equal(result.declaredSubtotal, 4500);
    assert.equal(result.declaredTotal, 4950);
    assert.deepEqual(result.warnings, []);
  });

  it("evita convertir un ajuste negativo o un monto largo en un consumo", () => {
    const result = parseReceiptText("AJUSTE -$1.500\nCODIGO 123456789");

    assert.deepEqual(result.items, []);
  });

  it("mantiene separados el total y el subtotal cuando la boleta solo muestra el total", () => {
    const result = parseReceiptText("AGUA $1.000\nTOTAL CON PROPINA $1.100");

    assert.equal(result.declaredSubtotal, null);
    assert.equal(result.declaredTotal, 1100);
    assert.deepEqual(result.warnings, []);
  });

  it("distingue el total de comanda de Bar La Torre del total con propina", () => {
    const result = parseReceiptText(`
      1.00 JACK N7             6.000
      1.00 TRAGO DE LA CASA    5.000
      1.00 JACK HONEY          6.000
      1.00 MOJITO FRUTAL       4.000
      3.00 SHOT TEQUILA        6.000
      1.00 CHORRILLANA CLASICA 21.500
      1.00 SHOT TEQUILA        2.000
      1.00 TOM COLLINS         6.000
      TOTAL COMANDA           56.500
      TOTAL A PAGAR           56.500
      Propina sugerida (10%) : 5.650
      Total a Pagar con Propina :
      62.150
    `);

    assert.deepEqual(result.items.map(({ quantity, total }) => [quantity, total]), [
      [1, 6000], [1, 5000], [1, 6000], [1, 4000],
      [3, 6000], [1, 21500], [1, 2000], [1, 6000],
    ]);
    assert.equal(result.declaredSubtotal, 56500);
    assert.equal(result.declaredTotal, 62150);
    assert.deepEqual(result.warnings, []);
  });

  it("usa el total a pagar anterior a la propina si no se leyó la comanda", () => {
    const result = parseReceiptText(
      "1 Agua 2.000\nTOTAL A PAGAR:\n2.000\nPropina sugerida 200\nTOTAL A PAGAR 2.200",
    );
    assert.equal(result.declaredSubtotal, 2000);
    assert.equal(result.declaredTotal, 2200);
  });

  it("prioriza el total de comanda y conserva la diferencia con los consumos", () => {
    const result = parseReceiptText(
      "1 Agua 2.000\nTOTAL COMANDA 2.500\nTOTAL A PAGAR 2.000\nPropina sugerida 250",
    );
    assert.equal(result.declaredSubtotal, 2500);
    assert.equal(result.warnings.length, 1);
  });

  it("no confunde la suma calculada o el total con propina con un subtotal impreso", () => {
    for (const end of ["", "TOTAL A PAGAR CON PROPINA 2.200", "Propina 200\nTOTAL COMANDA 2.200"]) {
      const result = parseReceiptText(`1 Agua 2.000\n${end}`);
      assert.equal(result.declaredSubtotal, null);
      assert.equal(result.items[0].total, 2000);
    }
  });

  it("informa si la suma se aparta del subtotal explícito", () => {
    const result = parseReceiptText("AGUA $1.000\nSUBTOTAL $1.500");

    assert.equal(result.warnings.length, 1);
    assert.match(result.warnings[0], /subtotal de 1[.\s]?500/);
  });

  it("usa el subtotal anterior a la propina cuando la precuenta imprime dos subtotales", () => {
    const result = parseReceiptText(`
      PRE-CUENTA
      MESA: 123
      PERSONAS: 5
      ID: #1356
      GARZÓN: TURNO 100
      1 PARRILLAS PARA 4 PERSON $95,900
      1 Tropical gin $7,900
      2 Tom Collins $11,800
      1 Jack Daniels 7 $8,600
      1 Sour sabores tradicional $5,900
      1 Coca Cola sin azúcar $2,800
      1 Ensalada de palta $4,900
      1 Chilena $4,500
      Subtotal $142,300
      Propina sugerida 10 $14,230
      Subtotal $156,530
      Total $156,530
    `);

    assert.deepEqual(result.items.map(({ quantity, total }) => [quantity, total]), [
      [1, 95900], [1, 7900], [2, 11800], [1, 8600],
      [1, 5900], [1, 2800], [1, 4900], [1, 4500],
    ]);
    assert.equal(result.declaredSubtotal, 142300);
    assert.equal(result.declaredTotal, 156530);
    assert.deepEqual(result.warnings, []);
  });

  it("deja el subtotal pendiente si solo aparece uno después de la propina", () => {
    const result = parseReceiptText(
      "1 CAFE $2.000\nPropina sugerida $200\nSubtotal $2.200\nTotal $2.200",
    );

    assert.equal(result.declaredSubtotal, null);
    assert.equal(result.declaredTotal, 2200);
  });

  it("recupera el subtotal antes de propina si el OCR añade marcas a los márgenes", () => {
    const result = parseReceiptText(
      "1 CERVEZA $9.380\n== Subtotal $9.380     E\n== Propina $938\n== Subtotal $10.318",
    );

    assert.deepEqual(result.items.map(({ total }) => total), [9380]);
    assert.equal(result.declaredSubtotal, 9380);
  });

  it("distingue las variantes de platos y los totales de una cuenta con propina", () => {
    const result = parseReceiptText(`
      2 SCHOP AUSTRAL CALAF       $09.380
      C. CAMARONCHELA
      2 SCHOP AUSTRAL CALAF       $9.380
      C. GOMICHELA
      1 PAPAS TRADICIONAL        $4 .990
      1 TROPICAL GIN             $6.490       L
      2 SCHOP AUSTRAL CALAF      $9.380       o
      C. CHELADA                 FS
      2 SCHOP AUSTRAL CALAF      $9.380
      C. MARACUCHELA
      1 CORTO HAVANA ESPECI      $5.490       LY
      Cc. GINGER 220 CC
      2 PISCO SOUR       /       $7.980       h
      1 MO XL RON MITJANS        $5.290
      C. FRUTILLA XL
      2 RON COCO CON BEBIDA      $10.980
      C. GINGER 220 CC
      Total (Impuestos Incl.)    $78.740
      Propina sugerida 10,00 %   $7.874
      Total (Propina Incl.)      $86.614
      Comensales: 3 Total/Comensal: $26.247
      Total/Comensal: $26.247
      OLI Total/Comensal: $26.247
    `);

    assert.deepEqual(
      result.items.map(({ name, quantity, total }) => [name, quantity, total]),
      [
        ["SCHOP AUSTRAL CALAF · CAMARONCHELA", 2, 9380],
        ["SCHOP AUSTRAL CALAF · GOMICHELA", 2, 9380],
        ["PAPAS TRADICIONAL", 1, 4990],
        ["TROPICAL GIN", 1, 6490],
        ["SCHOP AUSTRAL CALAF · CHELADA", 2, 9380],
        ["SCHOP AUSTRAL CALAF · MARACUCHELA", 2, 9380],
        ["CORTO HAVANA ESPECI · GINGER 220 CC", 1, 5490],
        ["PISCO SOUR", 2, 7980],
        ["MO XL RON MITJANS · FRUTILLA XL", 1, 5290],
        ["RON COCO CON BEBIDA · GINGER 220 CC", 2, 10980],
      ],
    );
    assert.equal(result.declaredSubtotal, 78740);
    assert.equal(result.declaredTotal, 86614);
    assert.deepEqual(result.warnings, []);
  });

  it("conserva el cargo de un complemento que trae su propio precio", () => {
    const result = parseReceiptText("1 CAFE $2.000\nC. LECHE VEGETAL $500");

    assert.deepEqual(result.items.map(({ total }) => total), [2000, 500]);
  });

  it("reconoce una S como moneda al inicio de la columna de precios", () => {
    const result = parseReceiptText(
      "1 CERVEZA S9.380\n1 AGUA  S 1.500\n1 POLO S 8.000\nSUBTOTAL ＄18.880",
    );
    assert.deepEqual(result.items.map(({ name, total }) => [name, total]), [
      ["CERVEZA", 9380], ["AGUA", 1500], ["POLO S", 8000],
    ]);
    assert.equal(result.declaredSubtotal, 18880);
    assert.deepEqual(parseReceiptText("AJUSTE - S 2.000").items, []);
  });

  it("conserva un importe válido aunque la moneda falte", () => {
    const result = parseReceiptText("1 PARRILLADA 95.900\nSUBTOTAL 95.900");

    assert.equal(result.items[0].total, 95900);
    assert.equal(result.declaredSubtotal, 95900);
  });

  it("evita asignar una variante al consumo anterior si falta el precio de su línea", () => {
    const result = parseReceiptText("1 BEBIDA $2.000\n1 CAFE\nC. DOBLE");

    assert.deepEqual(result.items.map(({ name }) => name), ["BEBIDA"]);
  });

  it("interpreta una comanda real con cantidades decimales y luz baja", () => {
    const result = parseReceiptText(`
      cant. Detalle                valor
      1.00 JACK DANIELS HONEY       8.000
      1.00 MISTRAL 35           5. 500
      1.00 MOJITO MALIBU            6.000
      1.00 TABLA LATORRE           29.000
      1.00 CUSQUENA                   3.500
      1.00 VASO MICHELADO             1.000
      1.00 JACK DANIELS HONEY
      8.000
      1,00 SQUIRT                   6.500
      TOTAL COMANDA        67.500
      TOTAL A PAGAR     67.500
    `);

    assert.deepEqual(
      result.items.map(({ name, quantity, total }) => ({
        name,
        quantity,
        total,
      })),
      [
        { name: "JACK DANIELS HONEY", quantity: 1, total: 8000 },
        { name: "MISTRAL 35", quantity: 1, total: 5500 },
        { name: "MOJITO MALIBU", quantity: 1, total: 6000 },
        { name: "TABLA LATORRE", quantity: 1, total: 29000 },
        { name: "CUSQUENA", quantity: 1, total: 3500 },
        { name: "VASO MICHELADO", quantity: 1, total: 1000 },
        { name: "JACK DANIELS HONEY", quantity: 1, total: 8000 },
        { name: "SQUIRT", quantity: 1, total: 6500 },
      ],
    );
    assert.equal(result.declaredSubtotal, 67500);
    assert.equal(result.declaredTotal, 67500);
    assert.equal(result.warnings.length, 0);
  });

  it("repara letras leídas como dígitos en el monto sin tocar los nombres", () => {
    const result = parseReceiptText([
      "1 PISCO SOUR       S.900",
      "1 PAPAS FRITAS     6.5OO",
      "1 CHORRILLANA     12.5OO   L",
      "1 SOLO BOLSO       3.000",
      "1 CERVEZA          S9.38O",
      "SUBTOTAL          37.2BO",
    ].join("\n"));

    assert.deepEqual(result.items.map(({ name, total }) => [name, total]), [
      ["PISCO SOUR", 5900],
      ["PAPAS FRITAS", 6500],
      ["CHORRILLANA", 12500],
      ["SOLO BOLSO", 3000],
      ["CERVEZA", 9380],
    ]);
    assert.equal(result.declaredSubtotal, 37280);
    assert.deepEqual(result.warnings, []);
  });

  it("no repara montos con menos de dos dígitos reales", () => {
    assert.deepEqual(parseReceiptText("1 CAFE  S.OOO").items, []);
  });

  it("descarta encabezados sin dos puntos, fechas y folios", () => {
    const result = parseReceiptText(`
      RESTOBAR EL PATIO
      Fecha 16/12/2026
      Boleta N° 123456
      Boleta N 123456
      Folio 0045678
      Mesa 123
      Fono 22345678
      2 SCHOP KUNSTMANN    9.000
      HORA FELIZ PISCO     4.000
      1 CAFE 16/12/2026
      SUBTOTAL            13.000
    `);

    assert.deepEqual(result.items.map(({ name, total }) => [name, total]), [
      ["SCHOP KUNSTMANN", 9000],
      ["HORA FELIZ PISCO", 4000],
    ]);
    assert.deepEqual(result.warnings, []);
  });

  it("lee cantidades al final y separa el precio unitario cuando la multiplicación cuadra", () => {
    const result = parseReceiptText(`
      PISCO SOUR x2        11.800
      CERVEZA   2   3.500   7.000
      2 COCA COLA 2500 5000
      GIN x2 6.000 12.000
      1 SCHOP 500          4.000
      Mix 2                3.000
    `);

    assert.deepEqual(
      result.items.map(({ name, quantity, total }) => [name, quantity, total]),
      [
        ["PISCO SOUR", 2, 11800],
        ["CERVEZA", 2, 7000],
        ["COCA COLA", 2, 5000],
        ["GIN", 2, 12000],
        ["SCHOP 500", 1, 4000],
        ["Mix 2", 1, 3000],
      ],
    );
  });

  it("limpia restos del margen y descarta lo que sigue a la propina en una precuenta enderezada", () => {
    // Lectura real de Tesseract sobre una foto enderezada y recortada al papel.
    const result = parseReceiptText([
      "PRE-CUENTA",
      "Mesa: 24",
      "Personas: 3",
      "1D: 48561",
      "Fecha: 15/12/26 20:16:28",
      "Garzón: Sherley",
      "TN 2 Mojitos frutales              15.000",
      "AUN Kunstmann Torobayo 500c         5,700",
      "1 Tabla del asador             26.900",
      "Subtotal                    47.600",
      "PROPINA SUGERIDA 10            4,760",
      "Subtotal                     52,380",
      "ntl                       52,061",
      "SABORES DE CALETA               |",
      "L ATENTOD SÓN DEL MR Y TU VES",
    ].join("\n"));

    // Sin un dígito que rescatar, «AUN» queda en el nombre: quitar la primera
    // palabra corta también borraría nombres reales como «Gin Tonic».
    assert.deepEqual(
      result.items.map(({ name, quantity, total }) => [name, quantity, total]),
      [
        ["Mojitos frutales", 2, 15000],
        ["AUN Kunstmann Torobayo 500c", 1, 5700],
        ["Tabla del asador", 1, 26900],
      ],
    );
    assert.equal(result.declaredSubtotal, 47600);
    assert.deepEqual(result.warnings, []);
  });

  it("descarta el ID de la mesa aunque el OCR lo lea como 1D o con restos del margen", () => {
    const result = parseReceiptText([
      "1D: AB561",
      "N ID: 48561",
      "ID 8561",
      "2 Mojitos frutales           15.000",
      "Subtotal                     15.000",
    ].join("\n"));

    assert.deepEqual(result.items.map(({ name, total }) => [name, total]), [["Mojitos frutales", 15000]]);
  });

  it("lee como 1 una barra en la columna de cantidades", () => {
    const result = parseReceiptText([
      "2 Mojitos frutales           15.000",
      "| Kunstmann Torobayo 500c       5.700",
      "1 Tabla del asador             26.900",
      "|    Subtotal                 47.600",
    ].join("\n"));

    assert.deepEqual(result.items.map(({ name, quantity }) => [name, quantity]), [
      ["Mojitos frutales", 2],
      ["Kunstmann Torobayo 500c", 1],
      ["Tabla del asador", 1],
    ]);
    assert.equal(result.declaredSubtotal, 47600);
  });

  it("no toma letras sueltas como margen si la boleta no tiene columna de cantidades", () => {
    const result = parseReceiptText("RON 2 PISCOS 7.000\nAGUA 1.500");

    assert.deepEqual(result.items.map(({ name, quantity }) => [name, quantity]), [
      ["RON 2 PISCOS", 1],
      ["AGUA", 1],
    ]);
  });

  it("informa cuando no encuentra líneas suficientemente confiables", () => {
    const result = parseReceiptText("MESA 12\nGRACIAS POR SU VISITA");

    assert.deepEqual(result.items, []);
    assert.match(result.warnings[0], /No se detectaron/);
  });
});
