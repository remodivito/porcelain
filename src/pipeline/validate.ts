import type { PorcelainLead } from "../../lib/porcelain/types.ts";
import { validatePorcelainLeadResult } from "../../lib/porcelain/validation.ts";

export function validatePorcelainLead(row: Record<string, unknown>): PorcelainLead {
  return validatePorcelainLeadResult(row);
}

export function validatePorcelainLeads(rows: Record<string, unknown>[]): PorcelainLead[] {
  return rows.map((row) => validatePorcelainLead(row));
}
