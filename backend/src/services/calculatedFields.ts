import { upsertApplicationAnswer } from '../queries/applicationAnswers';

interface ScalingTier {
  upTo: number | null;
  rate: number;
}

interface CalculatedFieldDef {
  key: string;
  description?: string;
  inputs: string[];
  calculation: {
    type: string;
    tiers: ScalingTier[];
  };
}

interface FormDefWithCalculatedFields {
  calculatedFields?: CalculatedFieldDef[];
}

function applyIncomeScaling(value: number, tiers: ScalingTier[]): number {
  if (value <= 0) return 0;
  const tier = tiers.find(t => t.upTo === null || value <= t.upTo);
  if (!tier) return 0;
  return Math.round(value * tier.rate * 100) / 100;
}

/**
 * Runs all entries in a form's `calculatedFields` array and upserts each result
 * into application_answers. Silently skips unknown calculation types.
 */
export async function computeCalculatedFields(
  applicationId: number,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  formDef: FormDefWithCalculatedFields | any,
  scalars: Record<string, unknown>
): Promise<void> {
  const fields = formDef.calculatedFields;
  if (!fields || fields.length === 0) return;

  for (const field of fields) {
    try {
      const inputValue = field.inputs.reduce(
        (sum: number, key: string) => sum + Number(scalars[key] || 0),
        0
      );

      let result: number | null = null;

      if (field.calculation.type === 'income_scaling') {
        result = applyIncomeScaling(inputValue, field.calculation.tiers);
      }

      if (result !== null && result > 0) {
        await upsertApplicationAnswer(applicationId, field.key, JSON.stringify(result));
        console.log(
          `[CALC_FIELDS] app=${applicationId} key=${field.key} input=${inputValue} result=${result}`
        );
      }
    } catch (err) {
      console.warn(`[CALC_FIELDS] Failed to compute ${field.key} for app ${applicationId}:`, err);
    }
  }
}
