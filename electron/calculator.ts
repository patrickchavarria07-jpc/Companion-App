import { calculateExpression } from '../shared/expression';

/**
 * The one tool Agila offers: exact arithmetic, evaluated locally rather than trusted to the model.
 *
 * A small model can be loose with a percentage or a multi-step sum. Handing the arithmetic to a
 * closed, app-side evaluator means the number in the answer is the number that was computed.
 */
export const calculatorName = 'calculate';

export const calculatorSchema = {
  name: calculatorName,
  description:
    'Evaluate an arithmetic expression exactly. Use it for any calculation, especially percentages, fractions, and multi-step arithmetic. ' +
    'When calculations are independent, request multiple calculate calls in one round when supported; do not repeat a successful call. Write the expression with numbers and operators only: convert 15% of 340 to 0.15*340 and 12.5% of 880 to 0.125*880. ' +
    'Supports + - * / ^, parentheses, pi, e, and sin cos tan asin acos atan sqrt cbrt abs exp ln log log10 log2 floor ceil.',
  parameters: {
    type: 'object',
    properties: {
      expression: {
        type: 'string',
        description: 'The arithmetic expression to evaluate, for example 0.15*340 + 0.125*880.',
      },
    },
    required: ['expression'],
  },
} as const;

/** Reads the `expression` argument out of a tool call, or undefined when the call is malformed. */
export function toolExpression(args: string): string | undefined {
  try {
    const parsed: unknown = JSON.parse(args);
    if (parsed && typeof parsed === 'object' && 'expression' in parsed) {
      const value = (parsed as { expression?: unknown }).expression;
      if (typeof value === 'string') return value;
    }
  } catch {
    // A malformed argument is reported to the model as a tool result, never thrown.
  }
  return undefined;
}

/** Runs the calculator and returns a JSON tool result for the model. */
export function runCalculator(expression: string | undefined): string {
  if (expression === undefined) return JSON.stringify({ ok: false, error: 'Provide an "expression" argument.' });
  return JSON.stringify(calculateExpression(expression));
}
