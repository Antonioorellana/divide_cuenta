import assert from "node:assert/strict";
import { it } from "node:test";
import { detectReceiptPaper } from "../app/receipt-paper.ts";

it("localiza papel pequeño e iluminado de manera desigual sobre un fondo cálido", () => {
  const width = 120;
  const height = 160;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let row = 0; row < height; row += 1) {
    for (let column = 0; column < width; column += 1) {
      const pixel = (row * width + column) * 4;
      const paper = row >= 30 && row < 135 && column >= 34 && column < 92;
      const shade = Math.round((column - 34) * 0.52);
      data.set(paper ? [194 - shade, 182 - shade, 171 - shade, 255] : [87, 59, 38, 255], pixel);
    }
  }

  const region = detectReceiptPaper({ width, height, data, colorSpace: "srgb" });
  assert.ok(region);
  assert.ok(region.left < 34 / width && region.left > 0.2);
  assert.ok(region.right > 92 / width && region.right < 0.85);
  assert.ok(region.top < 30 / height && region.bottom > 135 / height);
});

it("conserva el encuadre completo cuando la muestra no separa papel y fondo", () => {
  const width = 100;
  const height = 100;
  const data = new Uint8ClampedArray(width * height * 4).fill(255);

  assert.equal(detectReceiptPaper({ width, height, data, colorSpace: "srgb" }), null);
});
