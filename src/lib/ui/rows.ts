// The findings table: every hard fail and finding in one list, each with the code behind it.

import type { Excerpt } from '@/lib/engine/excerpt';
import { fileName, unique } from '@/lib/engine/helpers';
import { explain, LISTING_RULES } from '@/lib/engine/rules';
import type { Report } from '@/lib/engine/types';

export interface Row {
  rule: string;
  /** Null for a hard fail, which counts whatever the points say. */
  points: number | null;
  label: string;
  /** Short place for the table, such as "manifest.json:108". */
  where: string;
  why: string | null;
  excerpts: Excerpt[];
  /** Places and details the excerpts do not already show. */
  more: string[];
  source?: string;
}

/** Hard fails first, then every finding by points. */
export function rowsOf({ hardFails, axes: { reach, code, reputation }, code: lines }: Report): Row[] {
  const rowOf = (rule: string, points: number | null, label: string, where: string[]) => {
    const excerpts = lines[rule] ?? [];
    return { rule, points, label, where: place(excerpts, rule, where), why: explain(rule), excerpts };
  };
  const fails = hardFails.map((f): Row => ({ ...rowOf(f.rule, null, f.label, []), more: [f.detail], source: f.source }));
  const found = [...reach.findings, ...code.findings, ...reputation.findings].sort((a, b) => b.points - a.points);
  return [
    ...fails,
    ...found.map(({ rule, points, label, where }): Row => {
      const row = rowOf(rule, points, label, where);
      return { ...row, more: where.filter((w) => !row.excerpts.some((e) => w.endsWith(`${e.path}:${e.hit}`))) };
    }),
  ];
}

function place([first]: Excerpt[], rule: string, where: string[]): string {
  if (first) return `${fileName(first.path)}:${first.hit}`;
  if (rule === 'gone' || LISTING_RULES.has(rule)) return 'Store listing';
  if (rule === 'malware' || rule.startsWith('listed-')) return 'Malware list';
  return fileName(where.find((w) => /^\S+\.\w+$/.test(w)) ?? '');
}

/** Checks that could not run, on any part of the report. */
export const gapsOf = ({ axes }: Report): string[] => unique([axes.reach, axes.code, axes.reputation].flatMap((axis) => axis.gaps));
