'use client';

// Icons are most of what a library stores, and the list shows them at 36px. 72px keeps them sharp on phone screens.

const SIZE = 72;

/** A smaller copy of an icon, or the same one when it cannot be drawn or would not get smaller. */
export async function shrinkIcon(icon: string | null): Promise<string | null> {
  if (!icon) return null;
  try {
    const img = new Image();
    img.src = icon;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = SIZE;
    const ctx = canvas.getContext('2d');
    if (!ctx || !img.naturalWidth || !img.naturalHeight) return icon;
    const scale = SIZE / Math.max(img.naturalWidth, img.naturalHeight);
    const [w, h] = [img.naturalWidth * scale, img.naturalHeight * scale];
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, (SIZE - w) / 2, (SIZE - h) / 2, w, h);
    const small = canvas.toDataURL('image/webp', 0.85);
    return small.startsWith('data:image/') && small.length < icon.length ? small : icon;
  } catch {
    return icon;
  }
}
