import type { FormJson } from '../validation/formSchema';
import type { CollectedData } from './validation';
import { computeMetrics } from './metrics';

export type ApplicationSummary = {
  productKey: string;
  version: number;
  highlights?: Record<string, unknown>;
  answers: Record<string, unknown>;
  sections: Record<string, unknown>;
  metrics?: ReturnType<typeof computeMetrics>;
};

export function buildApplicationSummary(form: FormJson, data: CollectedData): ApplicationSummary {
  const productKey = form.productKey;
  const summary: ApplicationSummary = {
    productKey,
    version: 1,
    answers: data.scalars,
    sections: data.sections,
  };

  // Optional: compute metrics when relevant inputs exist; otherwise omit
  try {
    const m = computeMetrics({ scalars: data.scalars as any, sections: data.sections as any });
    const anyValue = (m.totals.income || m.totals.expenses || m.totals.instalments);
    if (anyValue) summary.metrics = m;
  } catch {
    // ignore metrics if not computable
  }

  // Optional: derive simple highlights (best-effort, safe defaults)
  const firstName = (data.scalars['personal.first_name'] as string) || (data.scalars['personal.firstNames'] as string) || undefined;
  const lastName = (data.scalars['personal.surname'] as string) || (data.scalars['personal.last_name'] as string) || undefined;
  if (firstName || lastName) {
    summary.highlights = { fullName: [firstName, lastName].filter(Boolean).join(' ').trim() };
  }

  return summary;
}


