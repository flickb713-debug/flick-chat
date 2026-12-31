export type ImageProcessingMode = 'server_icon' | 'emoji' | 'sticker';

export interface ProcessedImageResult {
  originalDataUrl: string;
  processedDataUrl: string;
  thumbnailDataUrl: string;
  mimeType: string;
  width: number;
  height: number;
  trimmed: boolean;
}

const ALLOWED_IMAGE_MIME = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif']);

export function validateImageFileForProcessing(
  file: { type: string; size: number },
  maxBytes = 4 * 1024 * 1024
): { ok: true } | { ok: false; error: string } {
  const mime = (file.type || '').toLowerCase();
  if (!ALLOWED_IMAGE_MIME.has(mime)) {
    return { ok: false, error: 'Only PNG, JPG, WebP, or GIF images are supported.' };
  }
  if (file.size <= 0) {
    return { ok: false, error: 'Selected image file is empty.' };
  }
  if (file.size > maxBytes) {
    const mb = (maxBytes / (1024 * 1024)).toFixed(0);
    return { ok: false, error: `Image must be ${mb} MB or smaller.` };
  }
  return { ok: true };
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });
}

/**
 * Pure bounding-box scanner for RGBA pixel buffers (unit-testable without DOM Canvas).
 * Trims near-transparent outer pixels while leaving a tiny safe padding margin.
 */
export function detectVisibleBoundingBox(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  alphaThreshold = 16
): { x: number; y: number; w: number; h: number; trimmed: boolean } {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y++) {
    const rowOffset = y * width * 4;
    for (let x = 0; x < width; x++) {
      const alpha = pixels[rowOffset + x * 4 + 3];
      if (alpha > alphaThreshold) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    return { x: 0, y: 0, w: width, h: height, trimmed: false };
  }

  const w = maxX - minX + 1;
  const h = maxY - minY + 1;
  const trimmed = w < width || h < height;
  return { x: minX, y: minY, w, h, trimmed };
}

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Unable to decode image for cropping.'));
    img.src = src;
  });
}

/**
 * Non-destructively processes an image file:
 * - Preserves animated GIFs untouched (returns original as processed).
 * - For server_icon & emoji: trims excess transparent padding, centers visible subject on square transparent canvas.
 * - For sticker: trims excess empty margins, preserves aspect ratio inside max 512px canvas + 128px thumbnail.
 * - Always keeps originalDataUrl separate from processedDataUrl.
 */
export async function processImageAsset(
  file: File,
  mode: ImageProcessingMode
): Promise<ProcessedImageResult> {
  const originalDataUrl = await readFileAsDataUrl(file);
  const mime = (file.type || 'image/png').toLowerCase();

  // Preserve animated GIF frames untouched
  if (mime === 'image/gif' || typeof document === 'undefined') {
    return {
      originalDataUrl,
      processedDataUrl: originalDataUrl,
      thumbnailDataUrl: originalDataUrl,
      mimeType: mime,
      width: 0,
      height: 0,
      trimmed: false,
    };
  }

  try {
    const img = await loadHtmlImage(originalDataUrl);
    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    if (!srcW || !srcH) {
      return {
        originalDataUrl,
        processedDataUrl: originalDataUrl,
        thumbnailDataUrl: originalDataUrl,
        mimeType: mime,
        width: 0,
        height: 0,
        trimmed: false,
      };
    }

    // Draw original to inspection canvas to locate visible subject bounds
    const sampleCanvas = document.createElement('canvas');
    sampleCanvas.width = srcW;
    sampleCanvas.height = srcH;
    const sCtx = sampleCanvas.getContext('2d');
    if (!sCtx) {
      throw new Error('Canvas context unavailable');
    }
    sCtx.drawImage(img, 0, 0);
    const imageData = sCtx.getImageData(0, 0, srcW, srcH);
    const bounds = detectVisibleBoundingBox(imageData.data, srcW, srcH);

    // Output dimensions per mode
    let outW = 128;
    let outH = 128;
    let drawW = 128;
    let drawH = 128;
    let drawX = 0;
    let drawY = 0;

    if (mode === 'server_icon' || mode === 'emoji') {
      const target = mode === 'server_icon' ? 256 : 128;
      const padding = Math.round(target * (mode === 'server_icon' ? 0.04 : 0.06));
      const maxInner = target - padding * 2;
      const scale = Math.min(maxInner / bounds.w, maxInner / bounds.h);
      outW = target;
      outH = target;
      drawW = Math.max(1, Math.round(bounds.w * scale));
      drawH = Math.max(1, Math.round(bounds.h * scale));
      drawX = Math.round((target - drawW) / 2);
      drawY = Math.round((target - drawH) / 2);
    } else {
      // Sticker preserves aspect ratio inside 512px max box
      const maxSide = 512;
      const scale = Math.min(1, maxSide / Math.max(bounds.w, bounds.h));
      outW = Math.max(1, Math.round(bounds.w * scale));
      outH = Math.max(1, Math.round(bounds.h * scale));
      drawW = outW;
      drawH = outH;
      drawX = 0;
      drawY = 0;
    }

    const outCanvas = document.createElement('canvas');
    outCanvas.width = outW;
    outCanvas.height = outH;
    const oCtx = outCanvas.getContext('2d');
    if (!oCtx) throw new Error('Output canvas unavailable');
    oCtx.imageSmoothingEnabled = true;
    oCtx.imageSmoothingQuality = 'high';
    oCtx.clearRect(0, 0, outW, outH);
    oCtx.drawImage(
      img,
      bounds.x,
      bounds.y,
      bounds.w,
      bounds.h,
      drawX,
      drawY,
      drawW,
      drawH
    );

    // Always export transparent PNG for icons/emojis/stickers to preserve alpha cleanly
    const processedDataUrl = outCanvas.toDataURL('image/png');

    // Generate compact thumbnail (max 128px)
    const thumbScale = Math.min(1, 128 / Math.max(outW, outH));
    const thumbW = Math.max(1, Math.round(outW * thumbScale));
    const thumbH = Math.max(1, Math.round(outH * thumbScale));
    const thumbCanvas = document.createElement('canvas');
    thumbCanvas.width = thumbW;
    thumbCanvas.height = thumbH;
    const tCtx = thumbCanvas.getContext('2d');
    let thumbnailDataUrl = processedDataUrl;
    if (tCtx) {
      tCtx.imageSmoothingEnabled = true;
      tCtx.imageSmoothingQuality = 'high';
      tCtx.drawImage(outCanvas, 0, 0, thumbW, thumbH);
      thumbnailDataUrl = thumbCanvas.toDataURL('image/png');
    }

    return {
      originalDataUrl,
      processedDataUrl,
      thumbnailDataUrl,
      mimeType: 'image/png',
      width: outW,
      height: outH,
      trimmed: bounds.trimmed,
    };
  } catch {
    // Graceful fallback: never lose the user's selected image if canvas fails in a restricted WebView
    return {
      originalDataUrl,
      processedDataUrl: originalDataUrl,
      thumbnailDataUrl: originalDataUrl,
      mimeType: mime,
      width: 0,
      height: 0,
      trimmed: false,
    };
  }
}
