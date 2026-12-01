import assert from "node:assert/strict";
import test from "node:test";
import { fitSide, isAnimated, refuseImage, sniffImage, VN_ANIMATED_MAX, VN_IMAGE_MAX } from "../src/core/vn-image.ts";

const bytes = (head: string, size = 64) => {
  const out = new Uint8Array(size);
  out.set([...head].map(c => c.charCodeAt(0)));
  return out;
};
const PNG = "\x89PNG\r\n\x1a\n", JPEG = "\xff\xd8\xff", WEBP = "RIFF\0\0\0\0WEBP";

test("VN360Plus images are recognised by content and limited before upload", () => {
  assert.equal(sniffImage(bytes(PNG)), "image/png");
  assert.equal(refuseImage(bytes(JPEG)), undefined);
  assert.equal(refuseImage(bytes("<?php echo 1;")), "vnImage.type");
  assert.equal(refuseImage(new Uint8Array(0)), "vnImage.type");
  assert.equal(refuseImage(bytes(JPEG, VN_IMAGE_MAX)), undefined);
  assert.equal(refuseImage(bytes(JPEG, VN_IMAGE_MAX + 1)), "vnImage.size");
  assert.equal(refuseImage(bytes("GIF89a", VN_ANIMATED_MAX)), undefined);
  assert.equal(refuseImage(bytes("GIF89a", VN_ANIMATED_MAX + 1)), "vnImage.animated");
});

test("animated WebP and PNG are kept as they are", () => {
  assert.equal(isAnimated(bytes(`${WEBP}VP8X\0\0\0\0\x02`)), true);
  assert.equal(isAnimated(bytes(`${WEBP}VP8 `)), false);
  assert.equal(isAnimated(bytes(`${PNG}....acTL....IDAT`)), true);
  assert.equal(isAnimated(bytes(`${PNG}....IDAT....acTL`)), false);
  assert.deepEqual(fitSide(4000, 3000), [1920, 1440]);
  assert.deepEqual(fitSide(10, 20), [10, 20]);
});
