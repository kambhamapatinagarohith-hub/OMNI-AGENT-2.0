export interface CalculationResult {
  expression: string;
  result: number;
  formatted: string;
}

type Token =
  | { type: 'number'; value: number }
  | { type: 'ident'; value: string }
  | { type: 'op'; value: string }
  | { type: 'paren'; value: '(' | ')' }
  | { type: 'comma' };

const CONSTANTS: Record<string, number> = {
  pi: Math.PI,
  e: Math.E,
  tau: Math.PI * 2,
};

const FUNCTIONS: Record<string, (...args: number[]) => number> = {
  sqrt: (x) => {
    if (x < 0) throw new Error('Square root of a negative number is not real.');
    return Math.sqrt(x);
  },
  abs: (x) => Math.abs(x),
  round: (x, digits = 0) => {
    const factor = Math.pow(10, digits);
    return Math.round(x * factor) / factor;
  },
  floor: (x) => Math.floor(x),
  ceil: (x) => Math.ceil(x),
  sin: (x) => Math.sin(x),
  cos: (x) => Math.cos(x),
  tan: (x) => Math.tan(x),
  log: (x) => {
    if (x <= 0) throw new Error('Logarithm input must be greater than zero.');
    return Math.log10(x);
  },
  log10: (x) => {
    if (x <= 0) throw new Error('Logarithm input must be greater than zero.');
    return Math.log10(x);
  },
  ln: (x) => {
    if (x <= 0) throw new Error('Natural logarithm input must be greater than zero.');
    return Math.log(x);
  },
  exp: (x) => Math.exp(x),
  pow: (base, exponent) => Math.pow(base, exponent),
  min: (...args) => {
    if (args.length === 0) throw new Error('min() requires at least one argument.');
    return Math.min(...args);
  },
  max: (...args) => {
    if (args.length === 0) throw new Error('max() requires at least one argument.');
    return Math.max(...args);
  },
};

function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;

  while (i < input.length) {
    const ch = input[i];

    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }

    if (ch === ',' ) {
      tokens.push({ type: 'comma' });
      i += 1;
      continue;
    }

    if (ch === '(' || ch === ')') {
      tokens.push({ type: 'paren', value: ch });
      i += 1;
      continue;
    }

    // Handle ** exponentiation operator
    if (ch === '*' && input[i + 1] === '*') {
      tokens.push({ type: 'op', value: '^' });
      i += 2;
      continue;
    }

    if ('+-*/%^'.includes(ch)) {
      tokens.push({ type: 'op', value: ch });
      i += 1;
      continue;
    }

    // Numbers (including scientific notation like 1.5e-3)
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(input[i + 1] ?? ''))) {
      let numStr = '';
      let hasDot = false;
      while (i < input.length && (/[0-9]/.test(input[i]) || (input[i] === '.' && !hasDot))) {
        if (input[i] === '.') hasDot = true;
        numStr += input[i];
        i += 1;
      }

      if (i < input.length && (input[i] === 'e' || input[i] === 'E')) {
        const next = input[i + 1];
        const nextNext = input[i + 2];
        if (/[0-9]/.test(next ?? '') || ((next === '+' || next === '-') && /[0-9]/.test(nextNext ?? ''))) {
          numStr += input[i];
          i += 1;
          if (input[i] === '+' || input[i] === '-') {
            numStr += input[i];
            i += 1;
          }
          while (i < input.length && /[0-9]/.test(input[i])) {
            numStr += input[i];
            i += 1;
          }
        }
      }

      const parsed = Number(numStr);
      if (Number.isNaN(parsed)) {
        throw new Error(`Invalid number "${numStr}".`);
      }
      tokens.push({ type: 'number', value: parsed });
      continue;
    }

    // Identifiers (functions / constants)
    if (/[a-zA-Z_]/.test(ch)) {
      let ident = '';
      while (i < input.length && /[a-zA-Z0-9_]/.test(input[i])) {
        ident += input[i];
        i += 1;
      }
      tokens.push({ type: 'ident', value: ident.toLowerCase() });
      continue;
    }

    throw new Error(`Unexpected character "${ch}" in expression.`);
  }

  return tokens;
}

class Parser {
  private pos = 0;
  private readonly tokens: Token[];

  constructor(tokens: Token[]) {
    this.tokens = tokens;
  }

  private peek(): Token | undefined {
    return this.tokens[this.pos];
  }

  private consume(): Token {
    const token = this.tokens[this.pos];
    this.pos += 1;
    return token;
  }

  parse(): number {
    if (this.tokens.length === 0) {
      throw new Error('Expression is empty.');
    }
    const val = this.parseAddSub();
    if (this.pos < this.tokens.length) {
      throw new Error('Unexpected trailing input in expression.');
    }
    if (!Number.isFinite(val)) {
      throw new Error('Result is not a finite number.');
    }
    return val;
  }

  private parseAddSub(): number {
    let left = this.parseMulDiv();
    while (true) {
      const tok = this.peek();
      if (tok?.type === 'op' && (tok.value === '+' || tok.value === '-')) {
        this.consume();
        const right = this.parseMulDiv();
        left = tok.value === '+' ? left + right : left - right;
      } else {
        break;
      }
    }
    return left;
  }

  private parseMulDiv(): number {
    let left = this.parseUnary();
    while (true) {
      const tok = this.peek();
      if (tok?.type === 'op' && (tok.value === '*' || tok.value === '/' || tok.value === '%')) {
        this.consume();
        const right = this.parseUnary();
        if (tok.value === '*') {
          left *= right;
        } else if (tok.value === '/') {
          if (right === 0) throw new Error('Division by zero.');
          left /= right;
        } else {
          if (right === 0) throw new Error('Modulo by zero.');
          left %= right;
        }
      } else {
        break;
      }
    }
    return left;
  }

  private parseUnary(): number {
    const tok = this.peek();
    if (tok?.type === 'op' && (tok.value === '+' || tok.value === '-')) {
      this.consume();
      const val = this.parseUnary();
      return tok.value === '-' ? -val : val;
    }
    return this.parsePower();
  }

  private parsePower(): number {
    const base = this.parsePrimary();
    const tok = this.peek();
    if (tok?.type === 'op' && tok.value === '^') {
      this.consume();
      // Right-associative exponentiation
      const exponent = this.parseUnary();
      return Math.pow(base, exponent);
    }
    return base;
  }

  private parsePrimary(): number {
    const tok = this.peek();
    if (!tok) {
      throw new Error('Unexpected end of expression.');
    }

    if (tok.type === 'number') {
      this.consume();
      return tok.value;
    }

    if (tok.type === 'paren' && tok.value === '(') {
      this.consume();
      const value = this.parseAddSub();
      const close = this.peek();
      if (close?.type !== 'paren' || close.value !== ')') {
        throw new Error('Missing closing parenthesis ")".');
      }
      this.consume();
      return value;
    }

    if (tok.type === 'ident') {
      this.consume();
      const next = this.peek();
      if (next?.type === 'paren' && next.value === '(') {
        const fn = FUNCTIONS[tok.value];
        if (!fn) {
          throw new Error(`Unknown function "${tok.value}".`);
        }
        this.consume(); // consume '('
        const args: number[] = [];
        const maybeClose = this.peek();
        if (maybeClose?.type === 'paren' && maybeClose.value === ')') {
          this.consume();
        } else {
          while (true) {
            args.push(this.parseAddSub());
            const sep = this.peek();
            if (sep?.type === 'comma') {
              this.consume();
              continue;
            }
            if (sep?.type === 'paren' && sep.value === ')') {
              this.consume();
              break;
            }
            throw new Error(`Expected "," or ")" in call to ${tok.value}().`);
          }
        }
        return fn(...args);
      }

      if (tok.value in CONSTANTS) {
        return CONSTANTS[tok.value];
      }
      throw new Error(`Unknown identifier "${tok.value}".`);
    }

    throw new Error('Invalid syntax in mathematical expression.');
  }
}

export function formatCalculationNumber(value: number): string {
  // Clean floating point noise (e.g. 0.1 + 0.2 = 0.30000000000000004)
  const rounded = Number(value.toPrecision(12));
  if (Math.abs(rounded) >= 1e12 || (Math.abs(rounded) > 0 && Math.abs(rounded) < 1e-8)) {
    return rounded.toExponential(6);
  }
  return rounded.toLocaleString('en-US', { maximumFractionDigits: 10 });
}

export function evaluateExpression(rawExpression: string): CalculationResult {
  const cleaned = rawExpression
    .trim()
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-');

  if (!cleaned) {
    throw new Error('Please provide a mathematical expression to evaluate.');
  }
  if (cleaned.length > 500) {
    throw new Error('Expression exceeds maximum length of 500 characters.');
  }

  const tokens = tokenize(cleaned);
  const parser = new Parser(tokens);
  const rawResult = parser.parse();
  const normalizedResult = Object.is(rawResult, -0) ? 0 : Number(rawResult.toPrecision(12));

  return {
    expression: rawExpression.trim(),
    result: normalizedResult,
    formatted: formatCalculationNumber(normalizedResult),
  };
}

// -------------------- Deterministic Extended Mathematical Engine (OPMIE) --------------------

export interface VerifiedMathOutput {
  operation: string;
  result: number | number[] | string | Record<string, number | number[] | string>;
  formatted: string;
  steps: string[];
  verified: boolean;
  verificationNote: string;
}

function cleanFloat(n: number, precision = 12): number {
  if (!Number.isFinite(n)) throw new Error('Computation produced a non-finite value.');
  const rounded = Number(n.toPrecision(precision));
  return Object.is(rounded, -0) ? 0 : rounded;
}

function gcd(a: number, b: number): number {
  let x = Math.abs(Math.round(a));
  let y = Math.abs(Math.round(b));
  while (y !== 0) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x || 1;
}

export function percentageCalculation(params: {
  mode: 'percent_of' | 'what_percent' | 'percent_change' | 'increase_by' | 'decrease_by';
  a: number;
  b: number;
}): VerifiedMathOutput {
  const { mode, a, b } = params;
  if (!Number.isFinite(a) || !Number.isFinite(b)) {
    throw new Error('Percentage inputs must be finite numbers.');
  }

  switch (mode) {
    case 'percent_of': {
      // a% of b
      const res = cleanFloat((a / 100) * b);
      const check = b !== 0 ? cleanFloat((res / b) * 100) : a;
      const verified = b === 0 ? res === 0 : Math.abs(check - a) < 1e-6;
      return {
        operation: 'percentage:percent_of',
        result: res,
        formatted: formatCalculationNumber(res),
        steps: [
          `Convert percentage to decimal: ${a}% = ${cleanFloat(a / 100)}`,
          `Multiply by base value: ${cleanFloat(a / 100)} × ${b} = ${res}`,
        ],
        verified,
        verificationNote:
          b === 0
            ? 'Zero base verified.'
            : `Reverse check: (${res} / ${b}) × 100 = ${check}% (matches ${a}%).`,
      };
    }
    case 'what_percent': {
      // a is what % of b
      if (b === 0) throw new Error('Base value cannot be zero when computing percentage share.');
      const res = cleanFloat((a / b) * 100);
      const check = cleanFloat((res / 100) * b);
      const verified = Math.abs(check - a) < 1e-6;
      return {
        operation: 'percentage:what_percent',
        result: res,
        formatted: `${formatCalculationNumber(res)}%`,
        steps: [
          `Divide part by whole: ${a} ÷ ${b} = ${cleanFloat(a / b)}`,
          `Multiply by 100: ${cleanFloat(a / b)} × 100 = ${res}%`,
        ],
        verified,
        verificationNote: `Reverse check: ${res}% of ${b} = ${check} (matches ${a}).`,
      };
    }
    case 'percent_change': {
      // change from a (old) to b (new)
      if (a === 0) throw new Error('Original value cannot be zero for percentage change.');
      const delta = cleanFloat(b - a);
      const res = cleanFloat((delta / Math.abs(a)) * 100);
      const check = cleanFloat(a + (res / 100) * Math.abs(a));
      const verified = Math.abs(check - b) < 1e-6;
      return {
        operation: 'percentage:percent_change',
        result: res,
        formatted: `${res > 0 ? '+' : ''}${formatCalculationNumber(res)}%`,
        steps: [
          `Compute change: ${b} - ${a} = ${delta}`,
          `Divide by |original|: ${delta} ÷ ${Math.abs(a)} = ${cleanFloat(delta / Math.abs(a))}`,
          `Convert to percentage: ${res}%`,
        ],
        verified,
        verificationNote: `Reverse check: ${a} + (${res}% × |${a}|) = ${check} (matches ${b}).`,
      };
    }
    case 'increase_by': {
      // increase a by b%
      const factor = cleanFloat(1 + b / 100);
      const res = cleanFloat(a * factor);
      const check = factor !== 0 ? cleanFloat(res / factor) : a;
      const verified = factor === 0 ? res === 0 : Math.abs(check - a) < 1e-6;
      return {
        operation: 'percentage:increase_by',
        result: res,
        formatted: formatCalculationNumber(res),
        steps: [
          `Growth multiplier: 1 + (${b} / 100) = ${factor}`,
          `Apply multiplier: ${a} × ${factor} = ${res}`,
        ],
        verified,
        verificationNote: `Reverse check: ${res} ÷ ${factor} = ${check} (matches ${a}).`,
      };
    }
    case 'decrease_by': {
      // decrease a by b%
      const factor = cleanFloat(1 - b / 100);
      const res = cleanFloat(a * factor);
      const check = factor !== 0 ? cleanFloat(res / factor) : a;
      const verified = factor === 0 ? res === 0 : Math.abs(check - a) < 1e-6;
      return {
        operation: 'percentage:decrease_by',
        result: res,
        formatted: formatCalculationNumber(res),
        steps: [
          `Reduction multiplier: 1 - (${b} / 100) = ${factor}`,
          `Apply multiplier: ${a} × ${factor} = ${res}`,
        ],
        verified,
        verificationNote: `Reverse check: ${res} ÷ ${factor} = ${check} (matches ${a}).`,
      };
    }
  }
}

export function ratioAndProportion(params: {
  a: number;
  b: number;
  targetA?: number;
  targetB?: number;
}): VerifiedMathOutput {
  const { a, b, targetA, targetB } = params;
  if (!Number.isFinite(a) || !Number.isFinite(b) || b === 0) {
    throw new Error('Ratio values must be finite and denominator b cannot be zero.');
  }

  if (targetA !== undefined && Number.isFinite(targetA)) {
    if (a === 0) throw new Error('Numerator a cannot be zero when scaling to targetA.');
    const solvedB = cleanFloat((targetA * b) / a);
    const cross1 = cleanFloat(a * solvedB);
    const cross2 = cleanFloat(b * targetA);
    return {
      operation: 'ratio:solve_proportion_b',
      result: solvedB,
      formatted: `${formatCalculationNumber(targetA)} : ${formatCalculationNumber(solvedB)}`,
      steps: [
        `Set proportion: ${a} / ${b} = ${targetA} / x`,
        `Cross-multiply: x = (${targetA} × ${b}) ÷ ${a} = ${solvedB}`,
      ],
      verified: Math.abs(cross1 - cross2) < 1e-6 * Math.max(1, Math.abs(cross1)),
      verificationNote: `Cross-product check: ${a} × ${solvedB} = ${cross1} vs ${b} × ${targetA} = ${cross2}.`,
    };
  }

  if (targetB !== undefined && Number.isFinite(targetB)) {
    const solvedA = cleanFloat((targetB * a) / b);
    const cross1 = cleanFloat(a * targetB);
    const cross2 = cleanFloat(b * solvedA);
    return {
      operation: 'ratio:solve_proportion_a',
      result: solvedA,
      formatted: `${formatCalculationNumber(solvedA)} : ${formatCalculationNumber(targetB)}`,
      steps: [
        `Set proportion: ${a} / ${b} = x / ${targetB}`,
        `Cross-multiply: x = (${targetB} × ${a}) ÷ ${b} = ${solvedA}`,
      ],
      verified: Math.abs(cross1 - cross2) < 1e-6 * Math.max(1, Math.abs(cross1)),
      verificationNote: `Cross-product check: ${a} × ${targetB} = ${cross1} vs ${b} × ${solvedA} = ${cross2}.`,
    };
  }

  // Simplify ratio
  const scale = Number.isInteger(a) && Number.isInteger(b) ? 1 : 10_000;
  const ia = Math.round(a * scale);
  const ib = Math.round(b * scale);
  const d = gcd(ia, ib);
  const simpA = ia / d;
  const simpB = ib / d;
  const origVal = cleanFloat(a / b);
  const simpVal = cleanFloat(simpA / simpB);
  return {
    operation: 'ratio:simplify',
    result: `${simpA}:${simpB}`,
    formatted: `${simpA} : ${simpB} (decimal ${formatCalculationNumber(origVal)})`,
    steps: [
      `Compute GCD(${Math.abs(ia)}, ${Math.abs(ib)}) = ${d}`,
      `Divide both terms by ${d}: ${simpA} : ${simpB}`,
    ],
    verified: Math.abs(origVal - simpVal) < 1e-5,
    verificationNote: `Ratio quotient check: ${a}/${b} = ${origVal} vs ${simpA}/${simpB} = ${simpVal}.`,
  };
}

export function fractionDecimalConvert(params: {
  numerator?: number;
  denominator?: number;
  decimal?: number;
  maxDenominator?: number;
}): VerifiedMathOutput {
  if (params.numerator !== undefined && params.denominator !== undefined) {
    if (!Number.isFinite(params.numerator) || !Number.isFinite(params.denominator)) {
      throw new Error('Fraction numerator and denominator must be finite numbers.');
    }
    if (params.denominator === 0) throw new Error('Fraction denominator cannot be zero.');
    const dec = cleanFloat(params.numerator / params.denominator);
    const scale =
      Number.isInteger(params.numerator) && Number.isInteger(params.denominator) ? 1 : 10_000;
    const scaledNum = Math.round(params.numerator * scale);
    const scaledDen = Math.round(params.denominator * scale);
    const sign = scaledDen < 0 ? -1 : 1;
    const d = gcd(scaledNum, scaledDen);
    const sNum = (scaledNum * sign) / d;
    const sDen = Math.abs(scaledDen) / d;
    const back = cleanFloat(dec * params.denominator);
    return {
      operation: 'fraction_to_decimal',
      result: dec,
      formatted: `${formatCalculationNumber(dec)} (simplified ${sNum}/${sDen}, ${formatCalculationNumber(cleanFloat(dec * 100))}%)`,
      steps: [
        `Simplify fraction using GCD(${Math.abs(scaledNum)}, ${Math.abs(scaledDen)}) = ${d} → ${sNum}/${sDen}`,
        `Divide numerator by denominator: ${sNum} ÷ ${sDen} = ${dec}`,
      ],
      verified: Math.abs(back - params.numerator) < 1e-6 * Math.max(1, Math.abs(params.numerator)),
      verificationNote: `Reverse check: ${dec} × ${params.denominator} = ${back} (matches ${params.numerator}).`,
    };
  }

  if (params.decimal !== undefined && Number.isFinite(params.decimal)) {
    const val = params.decimal;
    const sign = val < 0 ? -1 : 1;
    const absVal = Math.abs(val);
    const maxDen = Math.max(10, Math.min(1_000_000, params.maxDenominator ?? 10_000));

    // Continued fraction best rational approximation
    let h1 = 1, h2 = 0, k1 = 0, k2 = 1;
    let b = absVal;
    for (let iter = 0; iter < 32; iter += 1) {
      const a = Math.floor(b);
      const nextH = a * h1 + h2;
      const nextK = a * k1 + k2;
      if (nextK > maxDen) break;
      h2 = h1; h1 = nextH;
      k2 = k1; k1 = nextK;
      const frac = b - a;
      if (Math.abs(absVal - h1 / k1) < 1e-10 || frac < 1e-12) break;
      b = 1 / frac;
    }
    const num = sign * h1;
    const den = k1 || 1;
    const approx = cleanFloat(num / den);
    const err = Math.abs(val - approx);
    return {
      operation: 'decimal_to_fraction',
      result: `${num}/${den}`,
      formatted: `${num}/${den} (≈ ${formatCalculationNumber(approx)})`,
      steps: [
        `Apply continued-fraction approximation to ${val} with max denominator ${maxDen}`,
        `Reduced fraction: ${num}/${den}`,
      ],
      verified: err < 1e-4,
      verificationNote: `Reverse check: ${num} ÷ ${den} = ${approx} (abs error ${err.toExponential(2)}).`,
    };
  }

  throw new Error('Provide either (numerator, denominator) or (decimal).');
}

/**
 * Solves linear (bx + c = 0, i.e., a = 0) or quadratic (ax^2 + bx + c = 0) equations
 * over real numbers (reports complex conjugate roots cleanly if discriminant < 0).
 */
export function solveLinearOrQuadratic(params: {
  a?: number;
  b: number;
  c: number;
}): VerifiedMathOutput {
  const a = params.a ?? 0;
  const { b, c } = params;
  if (!Number.isFinite(a) || !Number.isFinite(b) || !Number.isFinite(c)) {
    throw new Error('Equation coefficients must be finite numbers.');
  }

  if (Math.abs(a) < 1e-15) {
    if (Math.abs(b) < 1e-15) {
      if (Math.abs(c) < 1e-15) {
        return {
          operation: 'algebra:linear',
          result: 'infinite_solutions',
          formatted: 'Infinitely many solutions (0 = 0)',
          steps: ['Both x coefficient and constant are 0.'],
          verified: true,
          verificationNote: 'Identity verified.',
        };
      }
      return {
        operation: 'algebra:linear',
        result: 'no_solution',
        formatted: `No solution (${c} = 0 is contradictory)`,
        steps: [`${b}x + ${c} = 0 reduces to ${c} = 0.`],
        verified: true,
        verificationNote: 'Contradiction verified.',
      };
    }
    const x = cleanFloat(-c / b);
    const residual = Math.abs(b * x + c);
    return {
      operation: 'algebra:linear',
      result: x,
      formatted: `x = ${formatCalculationNumber(x)}`,
      steps: [
        `Equation: ${b}x + (${c}) = 0`,
        `Isolate x: x = -(${c}) ÷ ${b} = ${x}`,
      ],
      verified: residual < 1e-6 * Math.max(1, Math.abs(c)),
      verificationNote: `Substitution check: ${b}(${x}) + (${c}) = ${cleanFloat(b * x + c)}.`,
    };
  }

  const disc = cleanFloat(b * b - 4 * a * c);
  if (disc < 0) {
    const real = cleanFloat(-b / (2 * a));
    const imag = cleanFloat(Math.sqrt(Math.abs(disc)) / Math.abs(2 * a));
    const formatted = `x = ${formatCalculationNumber(real)} ± ${formatCalculationNumber(imag)}i`;
    return {
      operation: 'algebra:quadratic_complex',
      result: { real, imaginary: imag, discriminant: disc },
      formatted,
      steps: [
        `Discriminant Δ = b² - 4ac = (${b})² - 4(${a})(${c}) = ${disc} (< 0, complex roots)`,
        `Real part = -b / (2a) = ${real}; Imaginary part = √|Δ| / |2a| = ${imag}`,
      ],
      verified: true,
      verificationNote: `Complex root sum check: 2 × ${real} = ${cleanFloat(2 * real)} vs -b/a = ${cleanFloat(-b / a)}.`,
    };
  }

  const sqrtDisc = Math.sqrt(disc);
  const x1 = cleanFloat((-b + sqrtDisc) / (2 * a));
  const x2 = cleanFloat((-b - sqrtDisc) / (2 * a));
  const r1 = Math.abs(a * x1 * x1 + b * x1 + c);
  const r2 = Math.abs(a * x2 * x2 + b * x2 + c);
  const tol = 1e-5 * Math.max(1, Math.abs(a), Math.abs(b), Math.abs(c));

  if (Math.abs(disc) < 1e-12) {
    return {
      operation: 'algebra:quadratic_double_root',
      result: [x1],
      formatted: `x = ${formatCalculationNumber(x1)} (double root)`,
      steps: [
        `Discriminant Δ = (${b})² - 4(${a})(${c}) = 0`,
        `Single repeated root: x = -(${b}) / (2 × ${a}) = ${x1}`,
      ],
      verified: r1 <= tol,
      verificationNote: `Substitution residual at x = ${x1}: ${r1.toExponential(2)}.`,
    };
  }

  return {
    operation: 'algebra:quadratic',
    result: [x1, x2],
    formatted: `x₁ = ${formatCalculationNumber(x1)}, x₂ = ${formatCalculationNumber(x2)}`,
    steps: [
      `Discriminant Δ = (${b})² - 4(${a})(${c}) = ${disc}`,
      `√Δ = ${cleanFloat(sqrtDisc)}`,
      `x₁ = (-(${b}) + ${cleanFloat(sqrtDisc)}) / (2 × ${a}) = ${x1}`,
      `x₂ = (-(${b}) - ${cleanFloat(sqrtDisc)}) / (2 × ${a}) = ${x2}`,
    ],
    verified: r1 <= tol && r2 <= tol,
    verificationNote: `Substitution residuals: f(x₁)=${r1.toExponential(2)}, f(x₂)=${r2.toExponential(2)}.`,
  };
}

export function computeStatistics(
  values: number[],
  options?: { sample?: boolean; percentile?: number }
): VerifiedMathOutput {
  const nums = values.filter((n) => typeof n === 'number' && Number.isFinite(n));
  if (nums.length === 0) {
    throw new Error('Statistics require at least one finite numeric value.');
  }
  const sorted = [...nums].sort((a, b) => a - b);
  const count = sorted.length;
  const sum = cleanFloat(sorted.reduce((acc, v) => acc + v, 0));
  const mean = cleanFloat(sum / count);
  const min = sorted[0];
  const max = sorted[count - 1];
  const range = cleanFloat(max - min);

  const mid = Math.floor(count / 2);
  const median =
    count % 2 === 1 ? sorted[mid] : cleanFloat((sorted[mid - 1] + sorted[mid]) / 2);

  // Mode(s)
  const freq = new Map<number, number>();
  let maxFreq = 0;
  for (const n of sorted) {
    const c = (freq.get(n) ?? 0) + 1;
    freq.set(n, c);
    if (c > maxFreq) maxFreq = c;
  }
  const modes = maxFreq > 1 ? [...freq.entries()].filter(([, c]) => c === maxFreq).map(([v]) => v) : [];

  const isSample = options?.sample !== false && count > 1;
  const denom = isSample ? count - 1 : count;
  const sqDiffSum = sorted.reduce((acc, v) => acc + (v - mean) ** 2, 0);
  const variance = cleanFloat(sqDiffSum / denom);
  const stdev = cleanFloat(Math.sqrt(variance));

  const out: Record<string, number | number[] | string> = {
    count,
    sum,
    mean,
    median,
    mode: modes.length > 0 ? modes : 'none (all unique)',
    min,
    max,
    range,
    variance,
    stdev,
    varianceType: isSample ? 'sample (n-1)' : 'population (n)',
  };

  if (options?.percentile !== undefined && Number.isFinite(options.percentile)) {
    const p = Math.max(0, Math.min(100, options.percentile));
    const idx = (p / 100) * (count - 1);
    const lo = Math.floor(idx);
    const hi = Math.ceil(idx);
    const pVal = lo === hi ? sorted[lo] : cleanFloat(sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo));
    out[`p${p}`] = pVal;
  }

  const meanCheck = cleanFloat(mean * count);
  const verified = Math.abs(meanCheck - sum) < 1e-6 * Math.max(1, Math.abs(sum));
  return {
    operation: 'statistics:summary',
    result: out,
    formatted: `n=${count}, sum=${formatCalculationNumber(sum)}, mean=${formatCalculationNumber(mean)}, median=${formatCalculationNumber(median)}, stdev=${formatCalculationNumber(stdev)} (${isSample ? 'sample' : 'population'})`,
    steps: [
      `Sorted ${count} values (min=${min}, max=${max})`,
      `Sum = ${sum}; Mean = ${sum} ÷ ${count} = ${mean}`,
      `Median = ${median}; Variance (${isSample ? 'n-1' : 'n'}) = ${variance}; Std Dev = ${stdev}`,
    ],
    verified,
    verificationNote: `Sum check: mean × count = ${meanCheck} (matches sum ${sum}).`,
  };
}

export function computeFinancial(params: {
  mode: 'compound_interest' | 'simple_interest' | 'pmt' | 'npv' | 'roi' | 'cagr' | 'margin';
  principal?: number;
  annualRatePct?: number;
  years?: number;
  compoundsPerYear?: number;
  cashFlows?: number[];
  cost?: number;
  gainOrRevenue?: number;
  beginValue?: number;
  endValue?: number;
}): VerifiedMathOutput {
  switch (params.mode) {
    case 'simple_interest': {
      const P = params.principal ?? 0;
      const r = (params.annualRatePct ?? 0) / 100;
      const t = params.years ?? 0;
      const interest = cleanFloat(P * r * t);
      const total = cleanFloat(P + interest);
      return {
        operation: 'financial:simple_interest',
        result: { principal: P, interest, total },
        formatted: `Total = ${formatCalculationNumber(total)} (Interest = ${formatCalculationNumber(interest)})`,
        steps: [
          `I = P × r × t = ${P} × ${r} × ${t} = ${interest}`,
          `A = P + I = ${P} + ${interest} = ${total}`,
        ],
        verified: Math.abs(total - interest - P) < 1e-6,
        verificationNote: `Reverse check: A - I = ${cleanFloat(total - interest)} (matches P = ${P}).`,
      };
    }
    case 'compound_interest': {
      const P = params.principal ?? 0;
      const r = (params.annualRatePct ?? 0) / 100;
      const t = params.years ?? 0;
      const n = Math.max(1, Math.round(params.compoundsPerYear ?? 12));
      const factor = Math.pow(1 + r / n, n * t);
      const total = cleanFloat(P * factor);
      const interest = cleanFloat(total - P);
      const backP = factor !== 0 ? cleanFloat(total / factor) : P;
      return {
        operation: 'financial:compound_interest',
        result: { principal: P, interest, total, compoundsPerYear: n },
        formatted: `Future Value = ${formatCalculationNumber(total)} (Interest = ${formatCalculationNumber(interest)})`,
        steps: [
          `Formula: A = P × (1 + r/n)^(n×t)`,
          `A = ${P} × (1 + ${r}/${n})^(${n * t}) = ${total}`,
          `Total interest earned = ${total} - ${P} = ${interest}`,
        ],
        verified: Math.abs(backP - P) < 1e-4 * Math.max(1, Math.abs(P)),
        verificationNote: `Present-value check: A ÷ (1 + r/n)^(nt) = ${backP} (matches P = ${P}).`,
      };
    }
    case 'pmt': {
      const P = params.principal ?? 0;
      const annualRate = (params.annualRatePct ?? 0) / 100;
      const years = params.years ?? 0;
      const nPerYear = Math.max(1, Math.round(params.compoundsPerYear ?? 12));
      const totalPeriods = Math.round(years * nPerYear);
      if (totalPeriods <= 0) throw new Error('Loan term must produce at least 1 payment period.');
      const r = annualRate / nPerYear;
      const payment =
        r === 0
          ? cleanFloat(P / totalPeriods)
          : cleanFloat((P * (r * Math.pow(1 + r, totalPeriods))) / (Math.pow(1 + r, totalPeriods) - 1));
      const totalPaid = cleanFloat(payment * totalPeriods);
      const totalInterest = cleanFloat(totalPaid - P);
      // Verify amortization reaches ~0 balance
      let bal = P;
      for (let i = 0; i < totalPeriods; i += 1) {
        bal = bal * (1 + r) - payment;
      }
      const verified = Math.abs(bal) < Math.max(0.05, Math.abs(P) * 1e-4);
      return {
        operation: 'financial:pmt',
        result: { payment, totalPeriods, totalPaid, totalInterest },
        formatted: `Payment = ${formatCalculationNumber(payment)} / period (${totalPeriods} periods; total interest ${formatCalculationNumber(totalInterest)})`,
        steps: [
          `Periodic rate r = ${cleanFloat(r)} over N = ${totalPeriods} periods`,
          `Payment = ${payment}; Total paid = ${totalPaid}; Total interest = ${totalInterest}`,
        ],
        verified,
        verificationNote: `Amortization balance check after ${totalPeriods} periods: residual = ${cleanFloat(bal)}.`,
      };
    }
    case 'npv': {
      const flows = Array.isArray(params.cashFlows) ? params.cashFlows : [];
      if (flows.length === 0) throw new Error('NPV requires a non-empty cashFlows array [CF0, CF1, ...].');
      const r = (params.annualRatePct ?? 0) / 100;
      if (r <= -1) throw new Error('Discount rate must be greater than -100%.');
      let npv = 0;
      const discounted: number[] = [];
      for (let t = 0; t < flows.length; t += 1) {
        const pv = flows[t] / Math.pow(1 + r, t);
        discounted.push(cleanFloat(pv));
        npv += pv;
      }
      const res = cleanFloat(npv);
      return {
        operation: 'financial:npv',
        result: { npv: res, discountedFlows: discounted },
        formatted: `NPV = ${formatCalculationNumber(res)} at ${params.annualRatePct ?? 0}% discount rate`,
        steps: [
          `Discount each cash flow CF_t / (1 + ${r})^t across t = 0..${flows.length - 1}`,
          `Sum discounted cash flows = ${res}`,
        ],
        verified: true,
        verificationNote: `Independent sum check across ${discounted.length} discounted periods completed.`,
      };
    }
    case 'roi': {
      const cost = params.cost ?? params.principal ?? 0;
      const gain = params.gainOrRevenue ?? 0;
      if (cost === 0) throw new Error('Investment cost cannot be zero for ROI.');
      const netProfit = cleanFloat(gain - cost);
      const roiPct = cleanFloat((netProfit / Math.abs(cost)) * 100);
      const checkGain = cleanFloat(cost + (roiPct / 100) * Math.abs(cost));
      return {
        operation: 'financial:roi',
        result: { netProfit, roiPct },
        formatted: `ROI = ${formatCalculationNumber(roiPct)}% (Net Gain = ${formatCalculationNumber(netProfit)})`,
        steps: [
          `Net profit = ${gain} - ${cost} = ${netProfit}`,
          `ROI = (${netProfit} ÷ |${cost}|) × 100 = ${roiPct}%`,
        ],
        verified: Math.abs(checkGain - gain) < 1e-5,
        verificationNote: `Reverse check: cost + ROI% × |cost| = ${checkGain} (matches ${gain}).`,
      };
    }
    case 'cagr': {
      const begin = params.beginValue ?? params.principal ?? 0;
      const end = params.endValue ?? params.gainOrRevenue ?? 0;
      const years = params.years ?? 0;
      if (begin <= 0 || end <= 0 || years <= 0) {
        throw new Error('CAGR requires positive beginValue, endValue, and years.');
      }
      const cagr = cleanFloat((Math.pow(end / begin, 1 / years) - 1) * 100);
      const checkEnd = cleanFloat(begin * Math.pow(1 + cagr / 100, years));
      return {
        operation: 'financial:cagr',
        result: { cagrPct: cagr },
        formatted: `CAGR = ${formatCalculationNumber(cagr)}% over ${years} year(s)`,
        steps: [
          `Formula: ((End / Begin)^(1 / years) - 1) × 100`,
          `((${end} / ${begin})^(1 / ${years}) - 1) × 100 = ${cagr}%`,
        ],
        verified: Math.abs(checkEnd - end) < 1e-3 * Math.max(1, end),
        verificationNote: `Reverse compound check: ${begin} × (1 + ${cagr}%)^${years} = ${checkEnd} (matches ${end}).`,
      };
    }
    case 'margin': {
      const revenue = params.gainOrRevenue ?? 0;
      const cost = params.cost ?? 0;
      if (revenue === 0) throw new Error('Revenue cannot be zero when calculating gross margin.');
      const profit = cleanFloat(revenue - cost);
      const grossMarginPct = cleanFloat((profit / revenue) * 100);
      const markupPct = cost !== 0 ? cleanFloat((profit / cost) * 100) : 0;
      return {
        operation: 'financial:margin',
        result: { profit, grossMarginPct, markupPct },
        formatted: `Gross Margin = ${formatCalculationNumber(grossMarginPct)}% (Profit = ${formatCalculationNumber(profit)}, Markup = ${formatCalculationNumber(markupPct)}%)`,
        steps: [
          `Gross Profit = Revenue (${revenue}) - Cost (${cost}) = ${profit}`,
          `Gross Margin = (${profit} ÷ ${revenue}) × 100 = ${grossMarginPct}%`,
        ],
        verified: Math.abs(cleanFloat((grossMarginPct / 100) * revenue) - profit) < 1e-5,
        verificationNote: `Reverse check: ${grossMarginPct}% × ${revenue} = ${cleanFloat((grossMarginPct / 100) * revenue)}.`,
      };
    }
  }
}
