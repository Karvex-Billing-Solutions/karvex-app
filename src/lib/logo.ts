// Shop logo: shrunk in the browser to a small image before it is saved with the business.
// The database accepts only PNG, JPEG or WebP data URLs of up to 300 000 characters (migration 20261216000002).

export const LOGO_MAX_CHARS = 300_000;
const MAX_W = 600;
const MAX_H = 240;
const LOGO_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/;

/** True for a logo the database would accept; anything else is never put into a printed bill. */
export const isLogo = (s: string) => s.length <= LOGO_MAX_CHARS && LOGO_RE.test(s);

/** Reads a picture and returns it as a small data URL, keeping transparency where it fits. */
export async function logoFromFile(file: File): Promise<string> {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error('Choose a PNG, JPG or WebP picture.');
  if (file.size > 10 * 1024 * 1024) throw new Error('This picture is too large (10 MB at most).');
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('This picture could not be opened.'));
      i.src = url;
    });
    const scale = Math.min(1, MAX_W / img.naturalWidth, MAX_H / img.naturalHeight);
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('This browser cannot prepare the picture.');
    ctx.drawImage(img, 0, 0, w, h);
    let out = canvas.toDataURL('image/png');
    if (out.length > LOGO_MAX_CHARS) {
      // A photo-like logo: JPEG on white is much smaller.
      ctx.globalCompositeOperation = 'destination-over';
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      for (const q of [0.85, 0.7, 0.5]) {
        out = canvas.toDataURL('image/jpeg', q);
        if (out.length <= LOGO_MAX_CHARS) break;
      }
    }
    if (!isLogo(out)) throw new Error('This picture cannot be used as a logo. Try a simpler PNG or JPG.');
    return out;
  } finally {
    URL.revokeObjectURL(url);
  }
}
