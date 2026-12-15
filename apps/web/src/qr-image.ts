import jsQR from 'jsqr';
import { extractMaimaiQrPayload } from './maimai-save.js';

/**
 * Decode a maimai player QR from an image picked from the gallery.
 * Webview file input + canvas pixels + jsQR — no native dependency.
 */

export async function decodeQrFromImageFile(file: File): Promise<string> {
  const bitmapUrl = URL.createObjectURL(file);
  try {
    const image = await loadImage(bitmapUrl);
    const data = extractQrPixels(image);
    const code = jsQR(data.data, data.width, data.height, {
      inversionAttempts: 'dontInvert',
    });
    const text = code?.data?.trim() ?? '';
    const payload = extractMaimaiQrPayload(text);
    if (!payload) {
      throw new Error('未能从图片中识别出玩家二维码，请确认照片包含完整的二维码');
    }
    return payload;
  } finally {
    URL.revokeObjectURL(bitmapUrl);
  }
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('图片加载失败'));
    image.src = url;
  });
}

/** Decode pixels at a capped size; large photos are downscaled for jsQR speed. */
function extractQrPixels(image: HTMLImageElement): { data: Uint8ClampedArray; width: number; height: number } {
  const maxSide = 1600;
  const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight));
  const width = Math.max(1, Math.round(image.naturalWidth * scale));
  const height = Math.max(1, Math.round(image.naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('无法创建画布上下文');
  ctx.drawImage(image, 0, 0, width, height);
  return ctx.getImageData(0, 0, width, height);
}
