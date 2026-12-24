// Collects findings for one axis. A rule scores once however often it fires; extra hits only add evidence.

import type { Rule, RuleId } from './rules';
import { SCORED_RULES } from './rules';
import type { Finding } from './types';

const MAX_WHERE = 5;

/** A finding with how often it fired. */
export type Row = Finding & { hits: number };

export class Tally {
  private readonly byRule: Map<string, Row>;

  /** Starts from the rows of an earlier tally, when given. */
  constructor(rows: Row[] = []) {
    this.byRule = new Map(rows.map((r) => [r.rule, { ...r, where: [...r.where] }]));
  }

  rows(): Row[] {
    return [...this.byRule.values()];
  }

  add(id: RuleId, where?: string): void;
  /** For permissions and libraries, whose points depend on which one it is. */
  add(id: string, where: string | undefined, rule: Pick<Rule, 'points' | 'label'>): void;
  add(id: string, where?: string, { points, label }: Pick<Rule, 'points' | 'label'> = SCORED_RULES[id as RuleId]): void {
    const row = this.byRule.get(id) ?? { rule: id, points, label, where: [], hits: 0 };
    row.hits++;
    if (where && row.where.length < MAX_WHERE && !row.where.includes(where)) row.where.push(where);
    this.byRule.set(id, row);
  }

  has(id: string): boolean {
    return this.byRule.has(id);
  }

  findings(): Finding[] {
    return this.rows()
      .map(({ hits, ...f }) => {
        const more = hits - f.where.length;
        return more > 0 && f.where.length > 0 ? { ...f, where: [...f.where, `and ${more} more`] } : f;
      })
      .sort((a, b) => b.points - a.points);
  }

  total(): number {
    return this.rows().reduce((sum, row) => sum + row.points, 0);
  }
}
