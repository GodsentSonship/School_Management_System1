/**
 * Client-side square PNG icon generator for per-school PWA installation.
 * Produces crisp, properly padded square PNGs so Android WebAPK, Desktop Chrome/Edge,
 * and iOS Safari save the installed app with the actual school logo without clipping
 * or turning transparent logos black.
 */

export interface SchoolPwaIconSet {
  version: string;
  icon180: string;
  icon192: string;
  icon512: string;
  maskable512: string;
}

/**
 * Deterministic short hex hash derived from the logo string so updating a school's logo
 * automatically busts browser, Android, and iOS icon caches.
 */
export function computeLogoVersion(logoUrl: string): string {
  const str = String(logoUrl || '');
  if (!str) return '';
  let hash = 5381;
  for (let i = 0; i < str.length; i += 1) {
    hash = ((hash << 5) + hash + str.charCodeAt(i)) >>> 0;
  }
  return `${str.length.toString(36)}_${hash.toString(16)}`;
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (/^https?:\/\//i.test(src)) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not load school logo image.'));
    img.src = src;
  });
}

/**
 * Draws the school logo centered inside a square canvas of `size` × `size` pixels
 * using `contain` framing with `paddingRatio` margin on every side.
 */
export async function renderSquareIconDataUrl(
  logoUrl: string,
  size: number,
  paddingRatio = 0.08,
  bgColor = '#ffffff'
): Promise<string | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined' || !logoUrl) {
    return null;
  }
  try {
    const img = await loadImageElement(logoUrl);
    const natW = img.naturalWidth || img.width || size;
    const natH = img.naturalHeight || img.height || size;
    if (natW <= 0 || natH <= 0) return null;

    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, size, size);

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    const pad = Math.round(size * Math.max(0, Math.min(0.3, paddingRatio)));
    const maxBox = size - pad * 2;
    const scale = Math.min(maxBox / natW, maxBox / natH);
    const drawW = Math.max(1, Math.round(natW * scale));
    const drawH = Math.max(1, Math.round(natH * scale));
    const drawX = Math.round((size - drawW) / 2);
    const drawY = Math.round((size - drawH) / 2);

    ctx.drawImage(img, drawX, drawY, drawW, drawH);
    return canvas.toDataURL('image/png');
  } catch {
    return null;
  }
}

/**
 * Generates the full set of compliant PWA PNG icons for a school:
 * - 180×180 (iOS Safari apple-touch-icon, opaque white background, 10% padding)
 * - 192×192 (Android/Chrome any, 8% padding)
 * - 512×512 (Android/Chrome any, 8% padding)
 * - 512×512 (Android maskable, 14% padding so circles/squircles never clip the crest)
 */
export async function generateSchoolPwaIconSet(logoUrl: string): Promise<SchoolPwaIconSet | null> {
  if (!logoUrl) return null;
  const [icon180, icon192, icon512, maskable512] = await Promise.all([
    renderSquareIconDataUrl(logoUrl, 180, 0.10, '#ffffff'),
    renderSquareIconDataUrl(logoUrl, 192, 0.08, '#ffffff'),
    renderSquareIconDataUrl(logoUrl, 512, 0.08, '#ffffff'),
    renderSquareIconDataUrl(logoUrl, 512, 0.14, '#ffffff'),
  ]);
  if (!icon180 || !icon192 || !icon512 || !maskable512) {
    return null;
  }
  return {
    version: computeLogoVersion(logoUrl),
    icon180,
    icon192,
    icon512,
    maskable512,
  };
}
