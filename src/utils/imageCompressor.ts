/**
 * Universal Client-Side WebP Image Compressor & Optimizer
 * Converts uploaded photos (JPEG/PNG/HEIC/4K) into lightweight WebP (with JPEG fallback)
 * to shrink network payloads, accelerate mobile load speed, and avoid redundant duplicates.
 */

export interface CompressImageOptions {
  maxWidth?: number;
  maxHeight?: number;
  quality?: number;
  preferWebp?: boolean;
}

const processedImageCache = new Map<string, string>();

let webpSupportedCache: boolean | null = null;
function supportsWebpEncoding(): boolean {
  if (webpSupportedCache !== null) return webpSupportedCache;
  try {
    const testCanvas = document.createElement('canvas');
    testCanvas.width = 2;
    testCanvas.height = 2;
    const dataUrl = testCanvas.toDataURL('image/webp');
    webpSupportedCache = dataUrl.startsWith('data:image/webp');
  } catch {
    webpSupportedCache = false;
  }
  return webpSupportedCache;
}

export async function compressImage(
  file: File | Blob,
  maxWidthOrOptions?: number | CompressImageOptions,
  maxHeight?: number,
  quality?: number
): Promise<string> {
  let finalMaxWidth = 900;
  let finalMaxHeight = 900;
  let finalQuality = 0.82;
  let preferWebp = true;

  if (typeof maxWidthOrOptions === 'object' && maxWidthOrOptions !== null) {
    if (maxWidthOrOptions.maxWidth !== undefined) finalMaxWidth = maxWidthOrOptions.maxWidth;
    if (maxWidthOrOptions.maxHeight !== undefined) finalMaxHeight = maxWidthOrOptions.maxHeight;
    if (maxWidthOrOptions.quality !== undefined) finalQuality = maxWidthOrOptions.quality;
    if (maxWidthOrOptions.preferWebp !== undefined) preferWebp = maxWidthOrOptions.preferWebp;
  } else if (typeof maxWidthOrOptions === 'number') {
    finalMaxWidth = maxWidthOrOptions;
    if (maxHeight !== undefined) finalMaxHeight = maxHeight;
    if (quality !== undefined) finalQuality = quality;
  }

  // Deduplicate identical File objects in memory for the current session
  const cacheKey =
    file instanceof File
      ? `${file.name}:${file.size}:${file.lastModified}:${finalMaxWidth}x${finalMaxHeight}:${finalQuality}:${preferWebp}`
      : '';
  if (cacheKey && processedImageCache.has(cacheKey)) {
    return processedImageCache.get(cacheKey)!;
  }

  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = (e) => reject(e);
      reader.readAsDataURL(file);
      return;
    }

    const reader = new FileReader();
    reader.onload = (e) => {
      const rawDataUrl = (e.target?.result as string) || '';
      const img = new Image();
      img.onload = () => {
        let { width, height } = img;

        if (width > height) {
          if (width > finalMaxWidth) {
            height = Math.round((height * finalMaxWidth) / width);
            width = finalMaxWidth;
          }
        } else {
          if (height > finalMaxHeight) {
            width = Math.round((width * finalMaxHeight) / height);
            height = finalMaxHeight;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, width);
        canvas.height = Math.max(1, height);

        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(rawDataUrl);
          return;
        }

        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

        const mime = preferWebp && supportsWebpEncoding() ? 'image/webp' : 'image/jpeg';
        const compressed = canvas.toDataURL(mime, finalQuality);
        const result = compressed.length < rawDataUrl.length || mime === 'image/webp' ? compressed : rawDataUrl;

        if (cacheKey) {
          processedImageCache.set(cacheKey, result);
        }
        resolve(result);
      };

      img.onerror = () => resolve(rawDataUrl);
      img.src = rawDataUrl;
    };

    reader.onerror = (err) => reject(err);
    reader.readAsDataURL(file);
  });
}

export async function createProductThumbnail(file: File | Blob): Promise<string> {
  return compressImage(file, { maxWidth: 420, maxHeight: 420, quality: 0.78, preferWebp: true });
}
