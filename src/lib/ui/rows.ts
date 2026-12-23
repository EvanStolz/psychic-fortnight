// The findings table: every hard fail and finding in one list, each with the code behind it.

import type { Excerpt } from '@/lib/engine/excerpt';
import type { Finding, Report } from '@/lib/engine/types';
import { explain } from './explain';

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
export function rowsOf(report: Report): Row[] {
  const { reach, code, reputation } = report.axes;
  const fails = report.hardFails.map((f): Row => {
    const excerpts = report.code[f.rule] ?? [];
    return { rule: f.rule, points: null, label: f.label, where: place(excerpts, f.rule, []), why: explain(f.rule), excerpts, more: [f.detail], source: f.source };
  });
  const found = [...reach.findings, ...code.findings, ...reputation.findings].sort((a, b) => b.points - a.points);
  return [...fails, ...found.map((f) => rowOf(f, report.code[f.rule] ?? []))];
}

function rowOf(f: Finding, excerpts: Excerpt[]): Row {
  const shown = excerpts.map((e) => `${e.path}:${e.hit}`);
  return { ...f, where: place(excerpts, f.rule, f.where), why: explain(f.rule), excerpts, more: f.where.filter((w) => !shown.some((s) => w.endsWith(s))) };
}

const LISTING = new Set(['gone', 'no-privacy-policy', 'not-trader', 'free-email', 'no-website']);

function place(excerpts: Excerpt[], rule: string, where: string[]): string {
  const first = excerpts[0];
  if (first) return `${fileName(first.path)}:${first.hit}`;
  if (LISTING.has(rule)) return 'Store listing';
  if (rule === 'malware' || rule.startsWith('listed-')) return 'Malware list';
  return fileName(where.find((w) => /^\S+\.\w+$/.test(w)) ?? '');
}

const fileName = (path: string): string => path.slice(path.lastIndexOf('/') + 1);

/** Checks that could not run, on any part of the report. */
export function gapsOf(report: Report): string[] {
  const { reach, code, reputation } = report.axes;
  return [...new Set([...reach.gaps, ...code.gaps, ...reputation.gaps])];
}
