/**
 * Preprocesses a parlay bill image in the browser using an offscreen Canvas:
 * - Upscales small mobile screenshots (target width ~1400px, capped at 3x)
 * - Converts to high-contrast grayscale so colored odds text (@2.95, red lines)
 *   becomes crisp dark ink for Tesseract OCR.
 */
export async function preprocessImageForOcr(file: Blob): Promise<string> {
  const dataUrl = await blobToDataUrl(file);
  const img = await loadImage(dataUrl);

  const scale = Math.min(3, Math.max(1.5, 1400 / Math.max(1, img.width)));
  const width = Math.round(img.width * scale);
  const height = Math.round(img.height * scale);

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return dataUrl;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, width, height);

  const imageData = ctx.getImageData(0, 0, width, height);
  const d = imageData.data;
  const contrast = 2.1; // Strong contrast boost for small mobile UI fonts

  for (let i = 0; i < d.length; i += 4) {
    // Weighted luminance emphasizing green & red channels (odds & picks are teal/red)
    const lum = 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2];
    const adjusted = Math.min(255, Math.max(0, (lum - 128) * contrast + 128));
    d[i] = adjusted;
    d[i + 1] = adjusted;
    d[i + 2] = adjusted;
  }

  ctx.putImageData(imageData, 0, 0, 0, 0, width, height);
  return canvas.toDataURL("image/png");
}

export function blobToDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Gagal membaca file gambar"));
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Gagal memuat gambar"));
    img.src = src;
  });
}
