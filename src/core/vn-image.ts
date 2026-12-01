// Kiểm tra và thu nhỏ ảnh trước khi gửi lên VN360Plus. Giới hạn phải khớp App\Support\Images và
// services/ImageShrink.ts của dự án vn360plus; máy chủ vẫn kiểm tra lại.
const MB = 1024 * 1024;
export const VN_IMAGE_MAX = 5 * MB;
export const VN_ANIMATED_MAX = 2 * MB; // ảnh động giữ nguyên, không nén
export const VN_IMAGE_PIXELS = 24_000_000;
const SIDE = 1920;
const SKIP_BELOW = 300 * 1024;

export type VnImageError = "vnImage.type" | "vnImage.size" | "vnImage.animated" | "vnImage.pixels" | "vnImage.broken";

const ascii = (bytes: Uint8Array, start: number, end: number) => String.fromCharCode(...bytes.subarray(start, end));

// Nhận loại ảnh theo nội dung, không tin tên tệp.
export function sniffImage(bytes: Uint8Array) {
  if (ascii(bytes, 1, 4) === "PNG" && bytes[0] === 0x89) return "image/png";
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (/^GIF8[79]a$/.test(ascii(bytes, 0, 6))) return "image/gif";
  if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 12) === "WEBP") return "image/webp";
}

export function isAnimated(bytes: Uint8Array) {
  switch (sniffImage(bytes)) {
    case "image/gif": return true;
    case "image/webp": return ascii(bytes, 12, 16) === "VP8X" && (bytes[20] & 2) !== 0;
    case "image/png": return new TextDecoder("latin1").decode(bytes.subarray(0, 64 * 1024)).split("IDAT")[0].includes("acTL");
    default: return false;
  }
}

// Lý do không được gửi; undefined là được. Số điểm ảnh do renderer kiểm tra vì cần giải mã.
export function refuseImage(bytes: Uint8Array): VnImageError | undefined {
  if (!sniffImage(bytes)) return "vnImage.type";
  if (bytes.length > VN_IMAGE_MAX) return "vnImage.size";
  if (bytes.length > VN_ANIMATED_MAX && isAnimated(bytes)) return "vnImage.animated";
}

export function fitSide(width: number, height: number, side = SIDE): [number, number] {
  const scale = Math.min(1, side / Math.max(width, height));
  return [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))];
}

// Chỉ chạy trong renderer: trả tệp sẵn sàng gửi hoặc mã lỗi.
export async function prepareVnImage(file: File): Promise<{ file: File } | { error: VnImageError }> {
  // Chặn tệp khổng lồ trước khi đọc vào bộ nhớ; ảnh chụp lớn vẫn được thu nhỏ.
  if (file.size > 10 * VN_IMAGE_MAX) return { error: "vnImage.size" };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const mime = sniffImage(bytes);
  if (!mime) return { error: "vnImage.type" };
  const animated = isAnimated(bytes);
  let bitmap: ImageBitmap;
  try { bitmap = await createImageBitmap(new Blob([bytes], { type: mime })); }
  catch { return { error: "vnImage.broken" }; }
  try {
    let out = file;
    if (!animated && mime !== "image/webp" && file.size >= SKIP_BELOW) {
      const canvas = document.createElement("canvas");
      [canvas.width, canvas.height] = fitSide(bitmap.width, bitmap.height);
      canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>(done => canvas.toBlob(done, "image/webp", 0.82));
      if (blob && blob.size < file.size) out = new File([blob], "image.webp", { type: blob.type });
    }
    if (out === file && bitmap.width * bitmap.height > VN_IMAGE_PIXELS) return { error: "vnImage.pixels" };
    if (animated && out.size > VN_ANIMATED_MAX) return { error: "vnImage.animated" };
    return out.size > VN_IMAGE_MAX ? { error: "vnImage.size" } : { file: out };
  } finally { bitmap.close(); }
}
