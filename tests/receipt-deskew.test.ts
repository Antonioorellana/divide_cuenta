import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  estimateLineSlopes,
  estimateSkewAngle,
  straightenLines,
} from "../app/receipt-deskew.ts";

const WIDTH = 600;
const HEIGHT = 800;
const LINE_SPACING = 36;

/**
 * Dibuja renglones de "palabras" oscuras sobre papel claro. El ángulo de
 * cada renglón depende de su altura para simular una boleta curvada.
 */
function syntheticReceipt(angleAt: (y: number) => number) {
  const data = new Uint8Array(WIDTH * HEIGHT).fill(225);
  const centerX = WIDTH / 2;
  for (let baseline = 60; baseline < HEIGHT - 60; baseline += LINE_SPACING) {
    const tangent = Math.tan((angleAt(baseline / HEIGHT) * Math.PI) / 180);
    for (let x = 40; x < WIDTH - 40; x += 1) {
      if (x % 34 > 26) continue;
      const center = baseline + (x - centerX) * tangent;
      for (let offset = -5; offset <= 5; offset += 1) {
        const y = Math.round(center + offset);
        if (y >= 0 && y < HEIGHT) data[y * WIDTH + x] = 40;
      }
    }
  }
  return { data, width: WIDTH, height: HEIGHT };
}

/** Copia la imagen gris en RGBA para enderezarla como una foto. */
function toRgba({ data, width, height }: ReturnType<typeof syntheticReceipt>) {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let index = 0; index < data.length; index += 1) {
    rgba.fill(data[index], index * 4, index * 4 + 3);
    rgba[index * 4 + 3] = 255;
  }
  return { data: rgba, width, height };
}

function toGray(rgba: Uint8ClampedArray) {
  const data = new Uint8Array(rgba.length / 4);
  for (let index = 0; index < data.length; index += 1) data[index] = rgba[index * 4];
  return { data, width: WIDTH, height: HEIGHT };
}

describe("estimateSkewAngle", () => {
  it("mide la inclinación de renglones girados en ambos sentidos", () => {
    for (const angle of [-7, -3, 2.5, 6]) {
      const estimate = estimateSkewAngle(syntheticReceipt(() => angle));
      assert.ok(Math.abs(estimate - angle) <= 0.3, `esperaba ${angle}°, obtuvo ${estimate}°`);
    }
  });

  it("no corrige una hoja en blanco", () => {
    assert.equal(estimateSkewAngle({ data: new Uint8Array(WIDTH * HEIGHT).fill(225), width: WIDTH, height: HEIGHT }), 0);
  });
});

describe("estimateLineSlopes", () => {
  it("sigue la curvatura de una boleta cuyos renglones cambian de ángulo", () => {
    const angleAt = (y: number) => -3 + y * 9;
    const slopes = estimateLineSlopes(syntheticReceipt(angleAt));

    assert.ok(slopes.length >= 5);
    for (const { y, angle } of slopes) {
      assert.ok(Math.abs(angle - angleAt(y)) <= 1, `a ${y.toFixed(2)} esperaba ${angleAt(y).toFixed(1)}°, obtuvo ${angle}°`);
    }
  });

  it("no propone cambios si los renglones ya están derechos", () => {
    assert.deepEqual(estimateLineSlopes(syntheticReceipt(() => 0)), []);
  });
});

describe("straightenLines", () => {
  it("deja horizontales los renglones inclinados y curvados", () => {
    const receipt = syntheticReceipt((y) => 2 + y * 5);
    const slopes = estimateLineSlopes(receipt);
    const straightened = straightenLines(toRgba(receipt), slopes);

    assert.deepEqual(estimateLineSlopes(toGray(straightened)), []);
  });
});
