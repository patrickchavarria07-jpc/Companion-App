/**
 * Bounded arithmetic expressions for plotting.
 *
 * A model may ask for `sin(x) + x^2`, and the app has to draw it — accurately, from the expression
 * itself rather than from points the model sampled. That means evaluating arithmetic here, and the
 * one thing this must never be is `eval`: no globals, no property access, no exceptions thrown at a
 * caller that is in the middle of rendering a reply. Everything below is a small, closed grammar:
 * numbers, `x`, constants, the fixed function table, and the five arithmetic operators.
 */

/** Longest expression accepted, in characters. */
export const expressionLimit = 200;
/** Deepest nesting accepted, so a pathological expression can't exhaust the stack. */
const depthLimit = 40;
/** Most nodes an expression tree may contain. */
const nodeLimit = 400;

/** One-argument functions. Deliberately no variadic forms, so arity is never ambiguous. */
const functions: Record<string, (value: number) => number> = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan,
  asin: Math.asin, acos: Math.acos, atan: Math.atan,
  sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh,
  sqrt: Math.sqrt, cbrt: Math.cbrt, abs: Math.abs, exp: Math.exp,
  ln: Math.log, log: Math.log10, log10: Math.log10, log2: Math.log2,
  floor: Math.floor, ceil: Math.ceil,
};

/** Lookups are own-property only: `'constructor' in functions` is true via the prototype chain. */
const hasFunction = (name: string): boolean => Object.hasOwn(functions, name);
const hasConstant = (name: string): boolean => Object.hasOwn(constants, name);

const constants: Record<string, number> = { pi: Math.PI, e: Math.E, tau: Math.PI * 2 };

/** What a compiled expression is: the source, and a function that maps an x to a y. */
export type Expression = {
  source: string;
  /** Evaluates at `x`. Returns NaN where the expression is outside its domain (e.g. sqrt(-1)). */
  evaluate: (x: number) => number;
  /** Free variables the expression reads. Empty for a constant, which is what the calculator needs. */
  variables: string[];
};

type Node =
  | { kind: 'number'; value: number }
  | { kind: 'variable' }
  | { kind: 'negate'; operand: Node }
  | { kind: 'binary'; op: '+' | '-' | '*' | '/' | '^'; left: Node; right: Node }
  | { kind: 'call'; name: string; argument: Node };

type Token =
  | { kind: 'number'; value: number }
  | { kind: 'name'; value: string }
  | { kind: 'operator'; value: '+' | '-' | '*' | '/' | '^' | '(' | ')' | ',' };

/** A tokenizer failure is a plain rejection: the drawing stays code, and nothing throws. */
class Reject extends Error {}

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let index = 0;
  while (index < source.length) {
    const rest = source.slice(index);
    const space = /^\s+/.exec(rest);
    if (space) {
      index += space[0].length;
      continue;
    }
    const number = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(rest);
    if (number) {
      if (tokens.at(-1)?.kind === 'number') throw new Reject('missing operator between numbers');
      if (rest[number[0].length] === '.') throw new Reject('invalid number');
      const value = Number(number[0]);
      if (!Number.isFinite(value)) throw new Reject('number out of range');
      // `1e` is an incomplete literal, not `1 × e`. Without this the exponent is dropped and the
      // constant `e` is silently read into the plot.
      if (/^[eE]/.test(rest.slice(number[0].length))) throw new Reject('incomplete exponent');
      tokens.push({ kind: 'number', value });
      index += number[0].length;
      continue;
    }
    const name = /^[a-zA-Z][a-zA-Z0-9]*/.exec(rest);
    if (name) {
      tokens.push({ kind: 'name', value: name[0].toLowerCase() });
      index += name[0].length;
      continue;
    }
    const operator = /^[+\-*/^(),]/.exec(rest);
    if (operator) {
      tokens.push({ kind: 'operator', value: operator[0] as '+' });
      index += 1;
      continue;
    }
    throw new Reject('unexpected character');
  }
  return tokens;
}

/**
 * Recursive-descent parser.
 *
 * `sum := product (('+' | '-') product)*`, `product := unary (('*' | '/') unary | implicit)*`,
 * `unary := ('-' | '+') unary | power`, `power := primary ('^' unary)?` (right-associative, so
 * `2^3^2` is `2^(3^2)` as in ordinary mathematical notation), `primary := number | name | name ( expr ) | ( expr )`.
 *
 * Implicit multiplication is accepted (`2x`, `3sin(x)`, `2(x+1)`) because models write it constantly
 * and rejecting it would silently leave a perfectly reasonable request as raw JSON.
 */
class Parser {
  private index = 0;
  private nodes = 0;
  constructor(private readonly tokens: Token[]) {}

  parse(): Node {
    const node = this.sum(0);
    if (this.index < this.tokens.length) throw new Reject('trailing input');
    return node;
  }

  private bump(): Token | undefined {
    return this.tokens[this.index++];
  }

  private peek(): Token | undefined {
    return this.tokens[this.index];
  }

  private count(): void {
    if (++this.nodes > nodeLimit) throw new Reject('expression too large');
  }

  private sum(depth: number): Node {
    if (depth > depthLimit) throw new Reject('expression too deep');
    this.count();
    let left = this.product(depth + 1);
    for (;;) {
      const token = this.peek();
      if (token?.kind !== 'operator' || (token.value !== '+' && token.value !== '-')) return left;
      this.bump();
      left = { kind: 'binary', op: token.value, left, right: this.product(depth + 1) };
    }
  }

  private product(depth: number): Node {
    if (depth > depthLimit) throw new Reject('expression too deep');
    let left = this.unary(depth + 1);
    for (;;) {
      const token = this.peek();
      if (token?.kind === 'operator' && (token.value === '*' || token.value === '/')) {
        this.bump();
        left = { kind: 'binary', op: token.value, left, right: this.unary(depth + 1) };
        continue;
      }
      // Implicit multiplication: `2x`, `2(x+1)`, `3sin(x)`.
      if (token?.kind === 'number' || token?.kind === 'name' || (token?.kind === 'operator' && token.value === '(')) {
        left = { kind: 'binary', op: '*', left, right: this.unary(depth + 1) };
        continue;
      }
      return left;
    }
  }

  private unary(depth: number): Node {
    // Every level counts towards the budget, including a chain of signs: `---x` must not recurse
    // without bound, and neither must `x^x^x^...`.
    if (depth > depthLimit) throw new Reject('expression too deep');
    const token = this.peek();
    if (token?.kind === 'operator' && (token.value === '-' || token.value === '+')) {
      this.bump();
      this.count();
      const operand = this.unary(depth + 1);
      return token.value === '-' ? { kind: 'negate', operand } : operand;
    }
    return this.power(depth + 1);
  }

  private power(depth: number): Node {
    if (depth > depthLimit) throw new Reject('expression too deep');
    const base = this.primary(depth + 1);
    const token = this.peek();
    if (token?.kind === 'operator' && token.value === '^') {
      this.bump();
      return { kind: 'binary', op: '^', left: base, right: this.unary(depth + 1) };
    }
    return base;
  }

  private primary(depth: number): Node {
    if (depth > depthLimit) throw new Reject('expression too deep');
    this.count();
    const token = this.bump();
    if (!token) throw new Reject('unexpected end');
    if (token.kind === 'number') return { kind: 'number', value: token.value };
    if (token.kind === 'operator' && token.value === '(') {
      const inner = this.sum(depth + 1);
      const close = this.bump();
      if (!close || close.kind !== 'operator' || close.value !== ')') throw new Reject('missing )');
      return inner;
    }
    if (token.kind === 'name') {
      const name = token.value;
      const next = this.peek();
      if (next?.kind === 'operator' && next.value === '(' && hasFunction(name)) {
        this.bump();
        const argument = this.sum(depth + 1);
        const close = this.bump();
        if (!close || close.kind !== 'operator' || close.value !== ')') throw new Reject('missing )');
        return { kind: 'call', name, argument };
      }
      if (name === 'x') return { kind: 'variable' };
      if (hasConstant(name)) return { kind: 'number', value: constants[name] };
      throw new Reject('unknown name');
    }
    throw new Reject('unexpected token');
  }
}

/** Builds the evaluator. Separate from parsing so the hot path is a plain closure tree. */
function compile(node: Node, validate?: (value: number) => number): (x: number) => number {
  const evaluate = compileNode(node, validate);
  return validate ? x => validate(evaluate(x)) : evaluate;
}

function compileNode(node: Node, validate?: (value: number) => number): (x: number) => number {
  switch (node.kind) {
    case 'number': {
      const { value } = node;
      return () => value;
    }
    case 'variable':
      return x => x;
    case 'negate': {
      const operand = compile(node.operand, validate);
      return x => -operand(x);
    }
    case 'binary': {
      const left = compile(node.left, validate);
      const right = compile(node.right, validate);
      switch (node.op) {
        case '+': return x => left(x) + right(x);
        case '-': return x => left(x) - right(x);
        case '*': return x => left(x) * right(x);
        case '/': return x => left(x) / right(x);
        case '^': return x => left(x) ** right(x);
      }
      break;
    }
    case 'call': {
      const fn = functions[node.name];
      const argument = compile(node.argument, validate);
      return x => fn(argument(x));
    }
  }
  throw new Reject('unreachable');
}

/** Names the expression reads as free variables. Only `x` exists, but the walk stays general. */
function collectVariables(node: Node): string[] {
  switch (node.kind) {
    case 'variable': return ['x'];
    case 'negate': return collectVariables(node.operand);
    case 'binary': return [...collectVariables(node.left), ...collectVariables(node.right)];
    case 'call': return collectVariables(node.argument);
    default: return [];
  }
}

/**
 * Compiles `source` into an evaluable expression, or returns undefined if it isn't one.
 * Exported for tests and for the drawing parser, which must decide this before accepting a graph.
 */
export function compileExpression(source: string): Expression | undefined {
  return parseExpression(source);
}

function parseExpression(source: string, validate?: (value: number) => number): Expression | undefined {
  if (typeof source !== 'string' || !source.trim() || source.length > expressionLimit) return undefined;
  try {
    const node = new Parser(tokenize(source)).parse();
    const evaluate = compile(node, validate);
    return { source: source.trim(), evaluate, variables: collectVariables(node) };
  } catch {
    return undefined;
  }
}

/** True when `value` is a plottable coordinate: finite, and not absurdly large. */
export function plottable(value: number): boolean {
  return Number.isFinite(value) && Math.abs(value) <= 1e12;
}

/** A segment of a curve: consecutive plottable points. Gaps become separate segments. */
export type CurveSegment = { x: number; y: number }[];

/** Samples off-grid and refines bends and possible discontinuities before drawing lines. */
export function sampleCurve(
  expression: Expression,
  from: number,
  to: number,
  yRange: [number, number],
  samples = 480,
): CurveSegment[] {
  type Point = CurveSegment[number];
  const segments: CurveSegment[] = [];
  let current: CurveSegment = [];
  const span = Math.max(Number.EPSILON, yRange[1] - yRange[0]);
  const evaluate = (x: number): Point => ({ x, y: expression.evaluate(x) });
  const endSegment = () => {
    if (current.length > 1) segments.push(current);
    current = [];
  };
  const add = (point: Point) => {
    if (current.at(-1)?.x !== point.x) current.push(point);
  };
  const refine = (a: Point, b: Point, depth: number) => {
    // Off-grid probes help prevent phase alignment with a periodic curve.
    const ratio = 0.3819660112501051;
    const probe = evaluate(a.x + (b.x - a.x) * ratio);
    const aValid = plottable(a.y), probeValid = plottable(probe.y), bValid = plottable(b.y);
    if (!aValid && !probeValid && !bValid) { endSegment(); return; }
    const valid = aValid && probeValid && bValid;
    const error = Math.abs(probe.y - (a.y + (b.y - a.y) * ratio));
    if ((!valid || error > span / 256) && depth < 6 && probe.x > a.x && probe.x < b.x) {
      refine(a, probe, depth + 1);
      refine(probe, b, depth + 1);
    } else if (!valid || (error > span * 0.04 && Math.abs(b.y - a.y) > span * 0.6)) {
      if (aValid) add(a);
      endSegment();
      if (bValid) add(b);
    } else {
      add(a);
      add(probe);
      add(b);
    }
  };
  let left = evaluate(from);
  for (let index = 1; index <= samples; index++) {
    const right = evaluate(from + (to - from) * index / samples);
    refine(left, right, 0);
    left = right;
  }
  endSegment();
  return segments.flatMap(segment => clipCurveToYRange(segment, yRange));
}

function clipCurveToYRange(segment: CurveSegment, [low, high]: [number, number]): CurveSegment[] {
  const visible: CurveSegment[] = [];
  let current: CurveSegment = [];
  const end = () => {
    if (current.length > 1) visible.push(current);
    current = [];
  };
  const add = (point: CurveSegment[number]) => {
    if (current.at(-1)?.x !== point.x) current.push(point);
  };
  const inside = (y: number) => y >= low && y <= high;
  const project = (a: CurveSegment[number], b: CurveSegment[number]) => {
    if (inside(a.y)) return a;
    const y = a.y < low ? low : high;
    return { x: a.x + (b.x - a.x) * (y - a.y) / (b.y - a.y), y };
  };
  for (let index = 1; index < segment.length; index++) {
    const a = segment[index - 1], b = segment[index];
    if ((a.y < low && b.y < low) || (a.y > high && b.y > high)) {
      end();
      continue;
    }
    add(project(a, b));
    add(project(b, a));
    if (!inside(b.y)) end();
  }
  end();
  return visible;
}

/**
 * Chooses a y-range that shows the interesting part of a curve.
 *
 * Using the raw extremes fails on anything with an asymptote (`tan(x)` over `[-10, 10]` reaches the
 * thousands, which squashes the actual curve into a flat line). Trimming to the 2nd/98th percentile
 * and padding keeps the shape readable, and a function that is nearly constant still gets a sane box.
 */
export function autoYRange(expressions: Expression[], from: number, to: number, robust = false): [number, number] | undefined {
  const values: number[] = [];
  for (const expression of expressions) {
    for (let index = 0; index <= 200; index++) {
      const y = expression.evaluate(from + ((to - from) * index) / 200);
      if (plottable(y)) values.push(y);
      if (index < 200) {
        const probe = expression.evaluate(from + (to - from) * (index + 0.3819660112501051) / 200);
        if (plottable(probe)) values.push(probe);
      }
    }
  }
  if (!values.length) return undefined;
  values.sort((a, b) => a - b);
  const at = (quantile: number) => values[Math.min(values.length - 1, Math.max(0, Math.round((values.length - 1) * quantile)))];
  let low = at(robust ? 0.05 : 0.02);
  let high = at(robust ? 0.95 : 0.98);
  if (high - low < 1e-6) {
    // A constant function: give it a window rather than a zero-height axis range.
    const centre = values[Math.floor(values.length / 2)];
    const span = Math.max(1, Math.abs(centre) * 0.2);
    low = centre - span;
    high = centre + span;
  }
  // Keep the origin in view when the curve crosses it, so the axes stay where a reader expects.
  if (values[0] < 0 && values.at(-1)! > 0) {
    low = Math.min(low, 0);
    high = Math.max(high, 0);
  }
  /*
   * Padding. The percentile cut above ignores a lone spike (an asymptote, say), but it must never
   * cut a curve that is on screen throughout: with two curves present the 98th percentile can fall
   * below the top of the wider one, and the figure would be cropped. So also respect the true
   * extremes when they are within a sane multiple of the percentile window, and take the larger.
   */
  const pad = (high - low) * 0.12;
  low -= pad;
  high += pad;
  const window = high - low;
  const trueLow = values[0];
  const trueHigh = values[values.length - 1];
  // The curve's own extent, with the same proportion of padding as the percentile window got.
  if (!robust && trueHigh > high && trueHigh - high < window * 4) high = trueHigh + (trueHigh - trueLow) * 0.06;
  if (!robust && trueLow < low && low - trueLow < window * 4) low = trueLow - (trueHigh - trueLow) * 0.06;
  if (!Number.isFinite(low) || !Number.isFinite(high) || high - low < 1e-9) return undefined;
  return [low, high];
}

/**
 * A padded window covering raw samples, for plots whose y values are supplied rather than evaluated.
 *
 * Expression curves are fitted with percentiles so an asymptote does not flatten the picture; samples
 * are the data itself, so their true extremes are the window (with the same padding and the same
 * constant-data guard). A point-only plot used to fall back to `[-5, 5]`, which put ordinary data off
 * the top of the frame.
 */
export function samplesYRange(samples: [number, number][]): [number, number] | undefined {
  const values = samples.map(([, value]) => value).filter(plottable);
  if (!values.length) return undefined;
  let low = Math.min(...values);
  let high = Math.max(...values);
  if (high - low < 1e-6) {
    const centre = values[0];
    const span = Math.max(1, Math.abs(centre) * 0.2);
    low = centre - span;
    high = centre + span;
  }
  const pad = (high - low) * 0.12;
  low -= pad;
  high += pad;
  if (!Number.isFinite(low) || !Number.isFinite(high) || high - low < 1e-9) return undefined;
  return [low, high];
}

/** Renders a number without the usual floating-point noise (`0.1 + 0.2` is `0.3`, not `0.30000000000000004`). */
export function formatNumber(value: number): string {
  if (Number.isSafeInteger(value)) return String(value);
  return String(Number(value.toPrecision(12)));
}

/** The numeric result of a calculator request or a reason it could not be evaluated. */
export type Calculation =
  | { ok: true; value: number; text: string }
  | { ok: false; error: string };

/**
 * Evaluates a constant arithmetic expression for the calculator tool.
 *
 * This is the same closed grammar the plotter uses, so it is safe by construction: no `eval`, no
 * globals, no property access, and the same length/depth/node bounds. Two extra rules apply here:
 * the expression must be constant (a plot may read `x`; an answer may not), and the result must be
 * finite at every step, with integer values restricted to the safe integer range.
 */
export function calculateExpression(source: string): Calculation {
  const expression = parseExpression(source, value => {
    if (!Number.isFinite(value)) throw new Reject('An operation did not produce a finite number.');
    if (Number.isInteger(value) && !Number.isSafeInteger(value)) {
      throw new Reject('An integer exceeds the calculator precision limit.');
    }
    return value;
  });
  if (!expression) return { ok: false, error: 'That is not a valid arithmetic expression.' };
  if (expression.variables.length) return { ok: false, error: 'The expression must be a constant: it cannot contain a variable.' };
  try {
    const value = expression.evaluate(0);
    return { ok: true, value, text: formatNumber(value) };
  } catch (error) {
    if (error instanceof Reject) return { ok: false, error: error.message };
    throw error;
  }
}
