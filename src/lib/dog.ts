// The header dog as an SVG image, for the tab icon and link previews. Drawn from the same characters as the header.

import { classic } from '@/components/LabArt';

/** How solid each block character looks. */
const INK: Record<string, number> = { '░': 0.25, '▒': 0.5, '▓': 0.78, '█': 1 };
/** Monospace characters are about this much narrower than they are tall. */
const CELL = 0.55;

/** A data URL. The art is centered on a square with `margin` of its width left free on each side. */
export function dogImage({ background, margin }: { background: string; margin: number }): string {
  const rows = classic.split('\n');
  const width = Math.max(...rows.map((r) => r.length)) * CELL;
  const side = Math.max(width, rows.length) / (1 - 2 * margin);
  const left = (side - width) / 2;
  const top = (side - rows.length) / 2;
  const cells: string[] = [];
  rows.forEach((row, y) => {
    // Runs of one character become one rectangle, slightly oversized so no seams show.
    for (const m of row.matchAll(/([░▒▓█])\1*/g)) {
      cells.push(`<rect x="${(left + m.index * CELL).toFixed(2)}" y="${(top + y).toFixed(2)}" width="${(m[0].length * CELL + 0.04).toFixed(2)}" height="1.04" opacity="${INK[m[1] ?? ''] ?? 1}"/>`);
    }
  });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${side.toFixed(2)} ${side.toFixed(2)}"><rect width="100%" height="100%" fill="${background}"/><g fill="#f4f3ee" shape-rendering="crispEdges">${cells.join('')}</g></svg>`;
  return `data:image/svg+xml;base64,${btoa(svg)}`;
}
