export type Metrics = {
  totals: {
    income: number;
    expenses: number;
    instalments: number;
  };
  disposableIncome: number;
  dtiRatio: number; // 0..1; 0 if income is 0
};

function num(v: unknown): number {
  if (typeof v === 'number') return v;
  if (typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Number(v))) return Number(v);
  return 0;
}

export function computeMetrics(data: {
  scalars: Record<string, unknown>;
  sections: Record<string, unknown>;
}): Metrics {
  // Example conventions (adjust as needed):
  // - income fields under employment.*: monthly_income, other_income
  // - expenses under expenses.*: rent, utilities, other
  // - instalments from debt_obligations repeater: item.installment

  const income = num(data.scalars['employment.monthly_income']) + num(data.scalars['employment.other_income']);

  const expenses = num(data.scalars['expenses.rent']) + num(data.scalars['expenses.utilities']) + num(data.scalars['expenses.other']);

  let instalments = 0;
  const debts = data.sections['debt_obligations'];
  if (Array.isArray(debts)) {
    for (const item of debts) {
      instalments += num((item as any)?.installment);
    }
  }

  const disposableIncome = income - expenses - instalments;
  const dtiRatio = income > 0 ? instalments / income : 0;

  return {
    totals: { income, expenses, instalments },
    disposableIncome,
    dtiRatio,
  };
}


