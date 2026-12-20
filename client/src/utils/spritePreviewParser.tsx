import { type ReactElement, type ReactNode } from "react";
import {
  BlurMask,
  Circle,
  CornerPathEffect,
  DashPathEffect,
  DiscretePathEffect,
  Group,
  Line,
  LinearGradient,
  Oval,
  Paint,
  Path,
  RadialGradient,
  Rect,
  RoundedRect,
  Shadow,
  Skia,
  SweepGradient,
  TwoPointConicalGradient,
  vec,
  type Color,
  type SkPoint,
  type SkRect,
  type Transforms3d,
} from "@shopify/react-native-skia";

import { SPRITE_META, SPRITE_SIZE } from "@constants/particleSprites";
import type { SeasonalParticleConfig } from "@constants/seasonalParticles";

export interface SpriteCellDraft {
  id: string;
  name: string;
  enabled: boolean;
  code: string;
  weight?: number;
  scaleMult?: number;
  rotateMult?: number;
}

export interface SpriteCellTemplate {
  id: string;
  label: string;
  name: string;
  code: string;
}

export interface ParsedSpriteCell {
  id: string;
  name: string;
  enabled: boolean;
  element: ReactElement | null;
  error: string | null;
}

export interface SpriteSheetParseResult {
  cells: ParsedSpriteCell[];
  sheet: ReactElement;
  activeCount: number;
  hasErrors: boolean;
}

export const DEFAULT_SPRITE_CELLS: SpriteCellDraft[] = [
  {
    id: "bokeh-orb",
    name: SPRITE_META[0]?.name ?? "Bokeh Orb",
    enabled: true,
    weight: SPRITE_META[0]?.weight ?? 1,
    scaleMult: SPRITE_META[0]?.scaleMult ?? 1,
    rotateMult: SPRITE_META[0]?.rotateMult ?? 0.3,
    code: `<Circle cx={SPRITE_HALF} cy={SPRITE_HALF} r={26}>
  <RadialGradient
    c={vec(SPRITE_HALF, SPRITE_HALF)}
    r={26}
    colors={[
      "rgba(255,255,255,0.45)",
      "rgba(255,255,255,0.18)",
      "rgba(255,255,255,0.0)",
    ]}
    positions={[0, 0.55, 1]}
  />
  {haloBlur > 0 && <BlurMask blur={haloBlur} style="normal" />}
</Circle>
<Circle
  cx={SPRITE_HALF}
  cy={SPRITE_HALF}
  r={14}
  style="stroke"
  strokeWidth={1.6}
  color="rgba(255,255,255,0.55)"
>
  <BlurMask blur={1.5} style="normal" />
</Circle>
<Circle cx={SPRITE_HALF} cy={SPRITE_HALF} r={5} color="#FFFFFF">
  <BlurMask blur={1.2} style="normal" />
</Circle>`,
  },
  {
    id: "snowflake",
    name: SPRITE_META[1]?.name ?? "Snowflake",
    enabled: true,
    weight: SPRITE_META[1]?.weight ?? 1,
    scaleMult: SPRITE_META[1]?.scaleMult ?? 1,
    rotateMult: SPRITE_META[1]?.rotateMult ?? 1,
    code: `<Group origin={vec(SPRITE_HALF, SPRITE_HALF)}>
  <Path
    path="M32 7 L32 57 M10.35 19.5 L53.65 44.5 M53.65 19.5 L10.35 44.5"
    style="stroke"
    strokeWidth={1.9}
    strokeCap="round"
    color="rgba(255,255,255,0.95)"
  >
    {crystalBlur > 0 && <BlurMask blur={crystalBlur} style="normal" />}
  </Path>
  <Path
    path={[
      "M32 15 L26 10 M32 15 L38 10 M32 22 L27 18 M32 22 L37 18",
      "M32 49 L26 54 M32 49 L38 54 M32 42 L27 46 M32 42 L37 46",
      "M17.3 23.5 L11.5 22 M17.3 23.5 L16 17.5",
      "M46.7 40.5 L52.5 42 M46.7 40.5 L48 46.5",
      "M46.7 23.5 L52.5 22 M46.7 23.5 L48 17.5",
      "M17.3 40.5 L11.5 42 M17.3 40.5 L16 46.5",
    ].join(" ")}
    style="stroke"
    strokeWidth={1.45}
    strokeCap="round"
    color="rgba(255,255,255,0.9)"
  >
    {crystalBlur > 0 && <BlurMask blur={crystalBlur} style="normal" />}
  </Path>
  <Path
    path="M32 25 L38 28.5 L38 35.5 L32 39 L26 35.5 L26 28.5 Z"
    style="stroke"
    strokeWidth={1.3}
    strokeJoin="round"
    color="rgba(255,255,255,0.85)"
  >
    {crystalBlur > 0 && <BlurMask blur={crystalBlur} style="normal" />}
  </Path>
  <Circle cx={SPRITE_HALF} cy={SPRITE_HALF} r={2.8} color="#FFFFFF">
    {crystalBlur > 0 && <BlurMask blur={crystalBlur} style="normal" />}
  </Circle>
</Group>`,
  },
  {
    id: "micro-frost",
    name: SPRITE_META[2]?.name ?? "Frost Dust",
    enabled: true,
    weight: SPRITE_META[2]?.weight ?? 1,
    scaleMult: SPRITE_META[2]?.scaleMult ?? 0.9,
    rotateMult: SPRITE_META[2]?.rotateMult ?? 0,
    code: `<Circle cx={SPRITE_HALF} cy={SPRITE_HALF} r={18}>
  <RadialGradient
    c={vec(SPRITE_HALF, SPRITE_HALF)}
    r={18}
    colors={[
      "rgba(255,255,255,0.95)",
      "rgba(255,255,255,0.35)",
      "rgba(255,255,255,0.0)",
    ]}
    positions={[0, 0.42, 1]}
  />
  {haloBlur > 0 && <BlurMask blur={haloBlur} style="normal" />}
</Circle>`,
  },
];

export const SPRITE_TEMPLATES: SpriteCellTemplate[] = [
  {
    id: "sparkle",
    label: "+ Sparkle",
    name: "Sparkle",
    code: `<Path
  path="M32 8 Q34 30 56 32 Q34 34 32 56 Q30 34 8 32 Q30 30 32 8 Z"
  color="rgba(255,255,255,0.95)"
>
  {crystalBlur > 0 && <BlurMask blur={crystalBlur} style="normal" />}
</Path>
<Circle cx={SPRITE_HALF} cy={SPRITE_HALF} r={4} color="#FFFFFF" />`,
  },
  {
    id: "ring",
    label: "+ Ring",
    name: "Soft Ring",
    code: `<Circle
  cx={SPRITE_HALF}
  cy={SPRITE_HALF}
  r={18}
  style="stroke"
  strokeWidth={2.4}
  color="rgba(255,255,255,0.85)"
>
  {haloBlur > 0 && <BlurMask blur={haloBlur} style="normal" />}
</Circle>`,
  },
  {
    id: "diamond",
    label: "+ Diamond",
    name: "Diamond",
    code: `<Path
  path="M32 10 L50 32 L32 54 L14 32 Z"
  color="rgba(255,255,255,0.9)"
>
  {crystalBlur > 0 && <BlurMask blur={crystalBlur} style="normal" />}
</Path>`,
  },
  {
    id: "ember",
    label: "+ Ember",
    name: "Ember Dot",
    code: `<Circle cx={SPRITE_HALF} cy={SPRITE_HALF} r={14}>
  <RadialGradient
    c={vec(SPRITE_HALF, SPRITE_HALF)}
    r={14}
    colors={["rgba(255,255,255,1)", "rgba(255,255,255,0.45)", "rgba(255,255,255,0)"]}
    positions={[0, 0.35, 1]}
  />
  {haloBlur > 0 && <BlurMask blur={haloBlur} style="normal" />}
</Circle>`,
  },
];

const ALLOWED_TAGS = new Set([
  "Group",
  "Paint",
  "Circle",
  "Oval",
  "Path",
  "Rect",
  "RoundedRect",
  "Line",
  "RadialGradient",
  "LinearGradient",
  "SweepGradient",
  "TwoPointConicalGradient",
  "BlurMask",
  "Shadow",
  "DashPathEffect",
  "CornerPathEffect",
  "DiscretePathEffect",
]);

const ALLOWED_MATH_CONSTANTS: Record<string, number> = {
  PI: Math.PI,
  E: Math.E,
  SQRT2: Math.SQRT2,
};

const ALLOWED_MATH_FUNCTIONS: Record<string, (...args: number[]) => number> = {
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  asin: Math.asin,
  acos: Math.acos,
  atan: Math.atan,
  atan2: Math.atan2,
  sqrt: Math.sqrt,
  abs: Math.abs,
  min: Math.min,
  max: Math.max,
  round: Math.round,
  floor: Math.floor,
  ceil: Math.ceil,
  pow: Math.pow,
};

const ALLOWED_BLEND_MODES = new Set([
  "clear",
  "src",
  "dst",
  "srcOver",
  "dstOver",
  "srcIn",
  "dstIn",
  "srcOut",
  "dstOut",
  "srcATop",
  "dstATop",
  "xor",
  "plus",
  "modulate",
  "screen",
  "overlay",
  "darken",
  "lighten",
  "colorDodge",
  "colorBurn",
  "hardLight",
  "softLight",
  "difference",
  "exclusion",
  "multiply",
]);

const ALLOWED_TILE_MODES = new Set(["clamp", "repeat", "mirror", "decal"]);

interface EvalEnv {
  haloBlur: number;
  crystalBlur: number;
  spriteSize: number;
  spriteHalf: number;
  spriteClipRect: SkRect;
}

interface KeyState {
  counter: number;
}

class ParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ParseError";
  }
}

class ExprParser {
  private readonly src: string;
  private readonly env: EvalEnv;
  private pos = 0;

  constructor(src: string, env: EvalEnv) {
    this.src = src;
    this.env = env;
  }

  parse(): unknown {
    this.skipTrivia();
    if (this.pos >= this.src.length) {
      return undefined;
    }
    const val = this.parseTernary();
    this.skipTrivia();
    if (this.pos < this.src.length) {
      throw new ParseError(
        `Unexpected token near "${this.src.slice(this.pos, this.pos + 18)}"`,
      );
    }
    return val;
  }

  private skipTrivia(): void {
    while (this.pos < this.src.length) {
      const ch = this.src[this.pos];
      if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r") {
        this.pos += 1;
        continue;
      }
      if (this.src.startsWith("//", this.pos)) {
        const nl = this.src.indexOf("\n", this.pos + 2);
        this.pos = nl === -1 ? this.src.length : nl + 1;
        continue;
      }
      if (this.src.startsWith("/*", this.pos)) {
        const end = this.src.indexOf("*/", this.pos + 2);
        if (end === -1) {
          throw new ParseError("Unclosed block comment in expression.");
        }
        this.pos = end + 2;
        continue;
      }
      break;
    }
  }

  private parseTernary(): unknown {
    const cond = this.parseLogicalOr();
    this.skipTrivia();
    if (this.src[this.pos] === "?") {
      this.pos += 1;
      const whenTrue = this.parseTernary();
      this.skipTrivia();
      if (this.src[this.pos] !== ":") {
        throw new ParseError('Expected ":" in ternary expression.');
      }
      this.pos += 1;
      const whenFalse = this.parseTernary();
      return cond ? whenTrue : whenFalse;
    }
    return cond;
  }

  private parseLogicalOr(): unknown {
    let left = this.parseLogicalAnd();
    while (true) {
      this.skipTrivia();
      if (this.src.startsWith("||", this.pos)) {
        this.pos += 2;
        const right = this.parseLogicalAnd();
        left = left || right;
        continue;
      }
      break;
    }
    return left;
  }

  private parseLogicalAnd(): unknown {
    let left = this.parseComparison();
    while (true) {
      this.skipTrivia();
      if (this.src.startsWith("&&", this.pos)) {
        this.pos += 2;
        const right = this.parseComparison();
        left = left && right;
        continue;
      }
      break;
    }
    return left;
  }

  private parseComparison(): unknown {
    let left = this.parseAdditive();
    while (true) {
      this.skipTrivia();
      if (this.src.startsWith("===", this.pos)) {
        this.pos += 3;
        left = left === this.parseAdditive();
      } else if (this.src.startsWith("!==", this.pos)) {
        this.pos += 3;
        left = left !== this.parseAdditive();
      } else if (this.src.startsWith("==", this.pos)) {
        this.pos += 2;
        left = left == this.parseAdditive();
      } else if (this.src.startsWith("!=", this.pos)) {
        this.pos += 2;
        left = left != this.parseAdditive();
      } else if (this.src.startsWith(">=", this.pos)) {
        this.pos += 2;
        left = Number(left) >= Number(this.parseAdditive());
      } else if (this.src.startsWith("<=", this.pos)) {
        this.pos += 2;
        left = Number(left) <= Number(this.parseAdditive());
      } else if (this.src[this.pos] === ">") {
        this.pos += 1;
        left = Number(left) > Number(this.parseAdditive());
      } else if (this.src[this.pos] === "<") {
        this.pos += 1;
        left = Number(left) < Number(this.parseAdditive());
      } else {
        break;
      }
    }
    return left;
  }

  private parseAdditive(): unknown {
    let left = this.parseMultiplicative();
    while (true) {
      this.skipTrivia();
      const ch = this.src[this.pos];
      if (ch === "+" && this.src[this.pos + 1] !== "+") {
        this.pos += 1;
        const right = this.parseMultiplicative();
        left =
          typeof left === "string" || typeof right === "string"
            ? `${String(left)}${String(right)}`
            : Number(left) + Number(right);
      } else if (ch === "-" && this.src[this.pos + 1] !== "-") {
        this.pos += 1;
        left = Number(left) - Number(this.parseMultiplicative());
      } else {
        break;
      }
    }
    return left;
  }

  private parseMultiplicative(): unknown {
    let left = this.parseUnary();
    while (true) {
      this.skipTrivia();
      const ch = this.src[this.pos];
      if (ch === "*") {
        this.pos += 1;
        left = Number(left) * Number(this.parseUnary());
      } else if (ch === "/") {
        this.pos += 1;
        const denom = Number(this.parseUnary());
        left = denom === 0 ? 0 : Number(left) / denom;
      } else {
        break;
      }
    }
    return left;
  }

  private parseUnary(): unknown {
    this.skipTrivia();
    const ch = this.src[this.pos];
    if (ch === "!") {
      this.pos += 1;
      return !this.parseUnary();
    }
    if (ch === "-") {
      this.pos += 1;
      return -Number(this.parseUnary());
    }
    if (ch === "+") {
      this.pos += 1;
      return +Number(this.parseUnary());
    }
    return this.parsePostfix();
  }

  private parsePostfix(): unknown {
    let value = this.parsePrimary();
    while (true) {
      this.skipTrivia();
      if (this.src[this.pos] === ".") {
        this.pos += 1;
        const prop = this.readIdent();
        this.skipTrivia();
        if (this.src[this.pos] === "(") {
          const args = this.readArgs();
          if (prop === "join" && Array.isArray(value)) {
            const sep = typeof args[0] === "string" ? args[0] : ",";
            value = value.map((item) => String(item)).join(sep);
            continue;
          }
          if (value === MATH_NAMESPACE && prop in ALLOWED_MATH_FUNCTIONS) {
            const numArgs = args.map((item) =>
              typeof item === "number" && Number.isFinite(item) ? item : 0,
            );
            const result = ALLOWED_MATH_FUNCTIONS[prop](...numArgs);
            value = Number.isFinite(result) ? result : 0;
            continue;
          }
          throw new ParseError(`Unsupported method ".${prop}()" in expression.`);
        }
        if (value === MATH_NAMESPACE && prop in ALLOWED_MATH_CONSTANTS) {
          value = ALLOWED_MATH_CONSTANTS[prop];
          continue;
        }
        throw new ParseError(`Unsupported property ".${prop}" in expression.`);
      }
      break;
    }
    return value;
  }

  private parsePrimary(): unknown {
    this.skipTrivia();
    const ch = this.src[this.pos];
    if (ch === "(") {
      this.pos += 1;
      const inner = this.parseTernary();
      this.skipTrivia();
      if (this.src[this.pos] !== ")") {
        throw new ParseError('Expected ")".');
      }
      this.pos += 1;
      return inner;
    }
    if (ch === '"' || ch === "'") {
      return this.readString(ch);
    }
    if (ch === "[") {
      return this.readArray();
    }
    if (ch === "{") {
      return this.readObject();
    }
    if ((ch >= "0" && ch <= "9") || (ch === "." && isDigit(this.src[this.pos + 1]))) {
      return this.readNumber();
    }
    if (isIdentStart(ch)) {
      const ident = this.readIdent();
      this.skipTrivia();
      if (this.src[this.pos] === "(") {
        const args = this.readArgs();
        if (ident === "vec") {
          const x = typeof args[0] === "number" ? args[0] : 0;
          const y = typeof args[1] === "number" ? args[1] : 0;
          return vec(x, y);
        }
        if (ident === "polar") {
          const cx = typeof args[0] === "number" ? args[0] : this.env.spriteHalf;
          const cy = typeof args[1] === "number" ? args[1] : this.env.spriteHalf;
          const r = typeof args[2] === "number" ? args[2] : 0;
          const deg = typeof args[3] === "number" ? args[3] : 0;
          const rad = (deg * Math.PI) / 180;
          return vec(cx + Math.cos(rad) * r, cy + Math.sin(rad) * r);
        }
        throw new ParseError(`Unsupported function "${ident}()" in sprite code.`);
      }
      switch (ident) {
        case "true":
          return true;
        case "false":
          return false;
        case "null":
          return null;
        case "undefined":
          return undefined;
        case "Math":
          return MATH_NAMESPACE;
        case "TAU":
          return Math.PI * 2;
        case "SPRITE_SIZE":
          return this.env.spriteSize;
        case "SPRITE_HALF":
          return this.env.spriteHalf;
        case "SPRITE_CLIP_RECT":
          return this.env.spriteClipRect;
        case "haloBlur":
        case "safeHaloBlur":
          return this.env.haloBlur;
        case "crystalBlur":
        case "safeCrystalBlur":
          return this.env.crystalBlur;
        default:
          throw new ParseError(`Unknown identifier "${ident}".`);
      }
    }
    throw new ParseError(
      `Unexpected character "${ch ?? "EOF"}" in expression.`,
    );
  }

  private readString(quote: string): string {
    this.pos += 1;
    let out = "";
    while (this.pos < this.src.length) {
      const ch = this.src[this.pos];
      if (ch === "\\") {
        const next = this.src[this.pos + 1];
        if (next === "n") out += "\n";
        else if (next === "t") out += "\t";
        else if (next !== undefined) out += next;
        this.pos += 2;
        continue;
      }
      if (ch === quote) {
        this.pos += 1;
        return out;
      }
      out += ch;
      this.pos += 1;
    }
    throw new ParseError("Unterminated string literal.");
  }

  private readNumber(): number {
    const start = this.pos;
    while (this.pos < this.src.length && isDigit(this.src[this.pos])) {
      this.pos += 1;
    }
    if (this.src[this.pos] === ".") {
      this.pos += 1;
      while (this.pos < this.src.length && isDigit(this.src[this.pos])) {
        this.pos += 1;
      }
    }
    const parsed = Number(this.src.slice(start, this.pos));
    if (!Number.isFinite(parsed)) {
      throw new ParseError("Invalid number literal.");
    }
    return parsed;
  }

  private readIdent(): string {
    const start = this.pos;
    while (this.pos < this.src.length && isIdentChar(this.src[this.pos])) {
      this.pos += 1;
    }
    const ident = this.src.slice(start, this.pos);
    if (!ident) {
      throw new ParseError("Expected identifier.");
    }
    return ident;
  }

  private readArgs(): unknown[] {
    this.pos += 1; // '('
    const args: unknown[] = [];
    this.skipTrivia();
    if (this.src[this.pos] === ")") {
      this.pos += 1;
      return args;
    }
    while (this.pos < this.src.length) {
      args.push(this.parseTernary());
      this.skipTrivia();
      if (this.src[this.pos] === ",") {
        this.pos += 1;
        this.skipTrivia();
        if (this.src[this.pos] === ")") {
          this.pos += 1;
          return args;
        }
        continue;
      }
      if (this.src[this.pos] === ")") {
        this.pos += 1;
        return args;
      }
      throw new ParseError('Expected "," or ")" in argument list.');
    }
    throw new ParseError('Unclosed "(".');
  }

  private readArray(): unknown[] {
    this.pos += 1; // '['
    const items: unknown[] = [];
    this.skipTrivia();
    if (this.src[this.pos] === "]") {
      this.pos += 1;
      return items;
    }
    while (this.pos < this.src.length) {
      items.push(this.parseTernary());
      this.skipTrivia();
      if (this.src[this.pos] === ",") {
        this.pos += 1;
        this.skipTrivia();
        if (this.src[this.pos] === "]") {
          this.pos += 1;
          return items;
        }
        continue;
      }
      if (this.src[this.pos] === "]") {
        this.pos += 1;
        return items;
      }
      throw new ParseError('Expected "," or "]" in array literal.');
    }
    throw new ParseError('Unclosed "[".');
  }

  private readObject(): Record<string, unknown> {
    this.pos += 1; // '{'
    const obj: Record<string, unknown> = {};
    this.skipTrivia();
    if (this.src[this.pos] === "}") {
      this.pos += 1;
      return obj;
    }
    while (this.pos < this.src.length) {
      const ch = this.src[this.pos];
      let key: string;
      if (ch === '"' || ch === "'") {
        key = this.readString(ch);
      } else {
        key = this.readIdent();
      }
      this.skipTrivia();
      if (this.src[this.pos] !== ":") {
        throw new ParseError(`Expected ":" after key "${key}".`);
      }
      this.pos += 1;
      obj[key] = this.parseTernary();
      this.skipTrivia();
      if (this.src[this.pos] === ",") {
        this.pos += 1;
        this.skipTrivia();
        if (this.src[this.pos] === "}") {
          this.pos += 1;
          return obj;
        }
        continue;
      }
      if (this.src[this.pos] === "}") {
        this.pos += 1;
        return obj;
      }
      throw new ParseError('Expected "," or "}" in object literal.');
    }
    throw new ParseError('Unclosed "{".');
  }
}

const isDigit = (ch: string | undefined): boolean =>
  ch !== undefined && ch >= "0" && ch <= "9";

const isIdentStart = (ch: string | undefined): boolean =>
  ch !== undefined &&
  ((ch >= "a" && ch <= "z") ||
    (ch >= "A" && ch <= "Z") ||
    ch === "_" ||
    ch === "$");

const isIdentChar = (ch: string | undefined): boolean =>
  isIdentStart(ch) || isDigit(ch);

const toNumber = (val: unknown, fallback = 0): number =>
  typeof val === "number" && Number.isFinite(val) ? val : fallback;

const toOptionalNumber = (val: unknown): number | undefined =>
  typeof val === "number" && Number.isFinite(val) ? val : undefined;

const toOptionalString = (val: unknown): string | undefined =>
  typeof val === "string" ? val : undefined;

const toPoint = (val: unknown, fallbackX = 0, fallbackY = 0): SkPoint => {
  if (
    val !== null &&
    typeof val === "object" &&
    "x" in val &&
    "y" in val &&
    typeof (val as { x: unknown }).x === "number" &&
    typeof (val as { y: unknown }).y === "number"
  ) {
    return vec(
      (val as { x: number }).x,
      (val as { y: number }).y,
    );
  }
  return vec(fallbackX, fallbackY);
};

const toColorArray = (val: unknown): Color[] => {
  if (!Array.isArray(val) || val.length < 2) {
    throw new ParseError('Gradient "colors" must be an array of at least 2 colors.');
  }
  return val.map((item) => {
    if (typeof item !== "string") {
      throw new ParseError('Gradient "colors" entries must be strings.');
    }
    return item;
  });
};

const toNumberArray = (val: unknown): number[] | undefined => {
  if (!Array.isArray(val)) return undefined;
  if (val.every((item) => typeof item === "number" && Number.isFinite(item))) {
    return val as number[];
  }
  return undefined;
};

const toPaintStyle = (val: unknown): "fill" | "stroke" | undefined =>
  val === "fill" || val === "stroke" ? val : undefined;

const MATH_NAMESPACE = Symbol("Math");

type SkiaBlendModeName =
  | "clear"
  | "src"
  | "dst"
  | "srcOver"
  | "dstOver"
  | "srcIn"
  | "dstIn"
  | "srcOut"
  | "dstOut"
  | "srcATop"
  | "dstATop"
  | "xor"
  | "plus"
  | "modulate"
  | "screen"
  | "overlay"
  | "darken"
  | "lighten"
  | "colorDodge"
  | "colorBurn"
  | "hardLight"
  | "softLight"
  | "difference"
  | "exclusion"
  | "multiply";

type SkiaTileModeName = "clamp" | "repeat" | "mirror" | "decal";

const toBlendMode = (val: unknown): SkiaBlendModeName | undefined =>
  typeof val === "string" && ALLOWED_BLEND_MODES.has(val)
    ? (val as SkiaBlendModeName)
    : undefined;

const toTileMode = (val: unknown): SkiaTileModeName | undefined =>
  typeof val === "string" && ALLOWED_TILE_MODES.has(val)
    ? (val as SkiaTileModeName)
    : undefined;

const toFillType = (val: unknown): "winding" | "evenOdd" | undefined =>
  val === "winding" || val === "evenOdd" ? val : undefined;

const toClipRect = (val: unknown, fallback: SkRect): SkRect | undefined => {
  if (val === true) return fallback;
  if (
    val !== null &&
    typeof val === "object" &&
    "x" in val &&
    "y" in val &&
    "width" in val &&
    "height" in val
  ) {
    return val as SkRect;
  }
  return undefined;
};

const toStrokeCap = (val: unknown): "round" | "butt" | "square" | undefined =>
  val === "round" || val === "butt" || val === "square" ? val : undefined;

const toStrokeJoin = (val: unknown): "round" | "miter" | "bevel" | undefined =>
  val === "round" || val === "miter" || val === "bevel" ? val : undefined;

const isTranslateXOnlyTransform = (val: unknown): boolean => {
  if (!Array.isArray(val) || val.length !== 1) return false;
  const item = val[0];
  if (item === null || typeof item !== "object") return false;
  const keys = Object.keys(item);
  return keys.length === 1 && keys[0] === "translateX";
};

function renderSkiaElement(
  tag: string,
  props: Record<string, unknown>,
  children: ReactNode[],
  key: string,
  isTopLevel: boolean,
  env: EvalEnv,
): ReactElement | null {
  switch (tag) {
    case "Group": {
      // If a user pasted a whole cell wrapper `<Group transform={[{ translateX: ... }]}>`
      // from particleSprites.tsx, drop the outer translateX so it stays inside its preview cell.
      const rawTransform = props.transform;
      const transform =
        isTopLevel && isTranslateXOnlyTransform(rawTransform)
          ? undefined
          : Array.isArray(rawTransform)
            ? (rawTransform as Transforms3d)
            : undefined;
      const origin =
        props.origin !== undefined ? toPoint(props.origin) : undefined;
      const clip = toClipRect(props.clip, env.spriteClipRect);
      return (
        <Group
          key={key}
          transform={transform}
          origin={origin}
          opacity={toOptionalNumber(props.opacity)}
          blendMode={toBlendMode(props.blendMode)}
          clip={clip}
          invertClip={props.invertClip === true ? true : undefined}
          layer={props.layer === true ? true : undefined}
        >
          {children}
        </Group>
      );
    }

    case "Paint":
      return (
        <Paint
          key={key}
          color={toOptionalString(props.color)}
          style={toPaintStyle(props.style)}
          strokeWidth={toOptionalNumber(props.strokeWidth)}
          strokeCap={toStrokeCap(props.strokeCap)}
          strokeJoin={toStrokeJoin(props.strokeJoin)}
          opacity={toOptionalNumber(props.opacity)}
          blendMode={toBlendMode(props.blendMode)}
        >
          {children}
        </Paint>
      );

    case "Circle":
      return (
        <Circle
          key={key}
          cx={toNumber(props.cx, env.spriteHalf)}
          cy={toNumber(props.cy, env.spriteHalf)}
          r={Math.max(0, toNumber(props.r, 8))}
          style={toPaintStyle(props.style)}
          strokeWidth={toOptionalNumber(props.strokeWidth)}
          color={toOptionalString(props.color)}
          opacity={toOptionalNumber(props.opacity)}
          blendMode={toBlendMode(props.blendMode)}
        >
          {children}
        </Circle>
      );

    case "Oval":
      return (
        <Oval
          key={key}
          x={toNumber(props.x, 0)}
          y={toNumber(props.y, 0)}
          width={Math.max(0, toNumber(props.width, env.spriteHalf))}
          height={Math.max(0, toNumber(props.height, env.spriteHalf))}
          style={toPaintStyle(props.style)}
          strokeWidth={toOptionalNumber(props.strokeWidth)}
          color={toOptionalString(props.color)}
          opacity={toOptionalNumber(props.opacity)}
          blendMode={toBlendMode(props.blendMode)}
        >
          {children}
        </Oval>
      );

    case "Path": {
      const pathStr = props.path;
      if (typeof pathStr !== "string" || !pathStr.trim()) {
        throw new ParseError('<Path> requires a non-empty string "path" prop.');
      }
      if (!Skia.Path.MakeFromSVGString(pathStr)) {
        throw new ParseError("Invalid SVG path data in <Path>.");
      }
      return (
        <Path
          key={key}
          path={pathStr}
          start={toOptionalNumber(props.start)}
          end={toOptionalNumber(props.end)}
          fillType={toFillType(props.fillType)}
          style={toPaintStyle(props.style)}
          strokeWidth={toOptionalNumber(props.strokeWidth)}
          strokeCap={toStrokeCap(props.strokeCap)}
          strokeJoin={toStrokeJoin(props.strokeJoin)}
          color={toOptionalString(props.color)}
          opacity={toOptionalNumber(props.opacity)}
          blendMode={toBlendMode(props.blendMode)}
        >
          {children}
        </Path>
      );
    }

    case "Rect":
      return (
        <Rect
          key={key}
          x={toNumber(props.x, 0)}
          y={toNumber(props.y, 0)}
          width={Math.max(0, toNumber(props.width, 0))}
          height={Math.max(0, toNumber(props.height, 0))}
          style={toPaintStyle(props.style)}
          strokeWidth={toOptionalNumber(props.strokeWidth)}
          color={toOptionalString(props.color)}
          opacity={toOptionalNumber(props.opacity)}
          blendMode={toBlendMode(props.blendMode)}
        >
          {children}
        </Rect>
      );

    case "RoundedRect":
      return (
        <RoundedRect
          key={key}
          x={toNumber(props.x, 0)}
          y={toNumber(props.y, 0)}
          width={Math.max(0, toNumber(props.width, 0))}
          height={Math.max(0, toNumber(props.height, 0))}
          r={Math.max(0, toNumber(props.r, 4))}
          style={toPaintStyle(props.style)}
          strokeWidth={toOptionalNumber(props.strokeWidth)}
          color={toOptionalString(props.color)}
          opacity={toOptionalNumber(props.opacity)}
          blendMode={toBlendMode(props.blendMode)}
        >
          {children}
        </RoundedRect>
      );

    case "Line":
      return (
        <Line
          key={key}
          p1={toPoint(props.p1, 0, 0)}
          p2={toPoint(props.p2, env.spriteSize, env.spriteSize)}
          strokeWidth={toNumber(props.strokeWidth, 1.5)}
          strokeCap={toStrokeCap(props.strokeCap)}
          color={toOptionalString(props.color) ?? "#FFFFFF"}
          opacity={toOptionalNumber(props.opacity)}
          blendMode={toBlendMode(props.blendMode)}
        >
          {children}
        </Line>
      );

    case "RadialGradient":
      return (
        <RadialGradient
          key={key}
          c={toPoint(props.c, env.spriteHalf, env.spriteHalf)}
          r={Math.max(0.01, toNumber(props.r, env.spriteHalf))}
          colors={toColorArray(props.colors)}
          positions={toNumberArray(props.positions)}
          mode={toTileMode(props.mode)}
          transform={
            Array.isArray(props.transform)
              ? (props.transform as Transforms3d)
              : undefined
          }
          origin={
            props.origin !== undefined ? toPoint(props.origin) : undefined
          }
        />
      );

    case "LinearGradient":
      return (
        <LinearGradient
          key={key}
          start={toPoint(props.start, 0, 0)}
          end={toPoint(props.end, env.spriteSize, env.spriteSize)}
          colors={toColorArray(props.colors)}
          positions={toNumberArray(props.positions)}
          mode={toTileMode(props.mode)}
          transform={
            Array.isArray(props.transform)
              ? (props.transform as Transforms3d)
              : undefined
          }
          origin={
            props.origin !== undefined ? toPoint(props.origin) : undefined
          }
        />
      );

    case "SweepGradient":
      return (
        <SweepGradient
          key={key}
          c={toPoint(props.c, env.spriteHalf, env.spriteHalf)}
          start={toOptionalNumber(props.start)}
          end={toOptionalNumber(props.end)}
          colors={toColorArray(props.colors)}
          positions={toNumberArray(props.positions)}
          mode={toTileMode(props.mode)}
          transform={
            Array.isArray(props.transform)
              ? (props.transform as Transforms3d)
              : undefined
          }
          origin={
            props.origin !== undefined ? toPoint(props.origin) : undefined
          }
        />
      );

    case "TwoPointConicalGradient":
      return (
        <TwoPointConicalGradient
          key={key}
          start={toPoint(props.start, env.spriteHalf, env.spriteHalf)}
          startR={Math.max(0, toNumber(props.startR, 0))}
          end={toPoint(props.end, env.spriteHalf, env.spriteHalf)}
          endR={Math.max(0.01, toNumber(props.endR, env.spriteHalf))}
          colors={toColorArray(props.colors)}
          positions={toNumberArray(props.positions)}
          mode={toTileMode(props.mode)}
          transform={
            Array.isArray(props.transform)
              ? (props.transform as Transforms3d)
              : undefined
          }
          origin={
            props.origin !== undefined ? toPoint(props.origin) : undefined
          }
        />
      );

    case "BlurMask": {
      const blur = toNumber(props.blur, 0);
      if (blur <= 0) return null;
      const style = (toOptionalString(props.style) ?? "normal") as
        | "normal"
        | "solid"
        | "outer"
        | "inner";
      return <BlurMask key={key} blur={blur} style={style} />;
    }

    case "Shadow":
      return (
        <Shadow
          key={key}
          dx={toNumber(props.dx, 0)}
          dy={toNumber(props.dy, 0)}
          blur={Math.max(0, toNumber(props.blur, 2))}
          color={toOptionalString(props.color) ?? "rgba(255,255,255,0.65)"}
          inner={props.inner === true ? true : undefined}
          shadowOnly={props.shadowOnly === true ? true : undefined}
        />
      );

    case "DashPathEffect": {
      const intervals = toNumberArray(props.intervals);
      if (!intervals || intervals.length < 2) {
        throw new ParseError(
          '<DashPathEffect> requires an "intervals" array of at least 2 numbers.',
        );
      }
      return (
        <DashPathEffect
          key={key}
          intervals={intervals}
          phase={toOptionalNumber(props.phase)}
        />
      );
    }

    case "CornerPathEffect":
      return (
        <CornerPathEffect
          key={key}
          r={Math.max(0, toNumber(props.r, 2))}
        />
      );

    case "DiscretePathEffect":
      return (
        <DiscretePathEffect
          key={key}
          length={Math.max(0.5, toNumber(props.length, 4))}
          deviation={toNumber(props.deviation, 1)}
          seed={toNumber(props.seed, 0)}
        />
      );

    default:
      throw new ParseError(
        `Unsupported tag <${tag}>. Allowed: ${Array.from(ALLOWED_TAGS).join(", ")}`,
      );
  }
}

class SpriteJsxParser {
  private readonly src: string;
  private readonly env: EvalEnv;
  private readonly keyState: KeyState;
  private readonly keyPrefix: string;
  private pos = 0;

  constructor(
    src: string,
    env: EvalEnv,
    keyState: KeyState = { counter: 0 },
    keyPrefix = "sp",
  ) {
    this.src = src;
    this.env = env;
    this.keyState = keyState;
    this.keyPrefix = keyPrefix;
  }

  parseRoot(): ReactNode[] {
    const nodes = this.parseChildren(null, true);
    this.skipWhitespace();
    if (this.pos < this.src.length) {
      throw new ParseError(
        `Unexpected content near "${this.src.slice(this.pos, this.pos + 24)}"`,
      );
    }
    return nodes;
  }

  private nextKey(): string {
    this.keyState.counter += 1;
    return `${this.keyPrefix}-${this.keyState.counter}`;
  }

  private skipWhitespace(): void {
    while (this.pos < this.src.length) {
      const ch = this.src[this.pos];
      if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r") {
        this.pos += 1;
        continue;
      }
      break;
    }
  }

  private readBalancedBraces(): string {
    if (this.src[this.pos] !== "{") {
      throw new ParseError('Expected "{".');
    }
    const start = this.pos + 1;
    this.pos += 1;
    let depth = 1;
    while (this.pos < this.src.length && depth > 0) {
      const ch = this.src[this.pos];
      if (ch === '"' || ch === "'") {
        this.skipQuotedString(ch);
        continue;
      }
      if (this.src.startsWith("//", this.pos)) {
        const nl = this.src.indexOf("\n", this.pos + 2);
        this.pos = nl === -1 ? this.src.length : nl + 1;
        continue;
      }
      if (this.src.startsWith("/*", this.pos)) {
        const end = this.src.indexOf("*/", this.pos + 2);
        if (end === -1) {
          throw new ParseError("Unclosed block comment.");
        }
        this.pos = end + 2;
        continue;
      }
      if (ch === "{") depth += 1;
      else if (ch === "}") depth -= 1;
      this.pos += 1;
    }
    if (depth !== 0) {
      throw new ParseError('Unclosed "{".');
    }
    return this.src.slice(start, this.pos - 1);
  }

  private skipQuotedString(quote: string): void {
    this.pos += 1;
    while (this.pos < this.src.length) {
      const ch = this.src[this.pos];
      if (ch === "\\") {
        this.pos += 2;
        continue;
      }
      this.pos += 1;
      if (ch === quote) return;
    }
    throw new ParseError("Unterminated string literal.");
  }

  private parseChildren(closingTag: string | null, isTopLevel: boolean): ReactNode[] {
    const out: ReactNode[] = [];
    while (this.pos < this.src.length) {
      this.skipWhitespace();
      if (this.pos >= this.src.length) break;

      if (this.src.startsWith("</", this.pos)) {
        if (!closingTag) {
          throw new ParseError("Unexpected closing tag.");
        }
        break;
      }

      if (this.src[this.pos] === "<") {
        const el = this.parseElement(isTopLevel);
        if (el !== null) out.push(el);
        continue;
      }

      if (this.src[this.pos] === "{") {
        const inner = this.readBalancedBraces().trim();
        if (!inner || (inner.startsWith("/*") && inner.endsWith("*/"))) {
          continue;
        }
        const rendered = this.parseChildExpression(inner, isTopLevel);
        if (rendered !== null) out.push(rendered);
        continue;
      }

      throw new ParseError(
        `Unexpected token near "${this.src.slice(this.pos, this.pos + 24)}"`,
      );
    }
    return out;
  }

  private parseChildExpression(expr: string, isTopLevel: boolean): ReactNode {
    // Support `{cond && <Tag ... />}`
    const andIdx = findTopLevelOperator(expr, "&&");
    if (andIdx !== -1) {
      const condExpr = expr.slice(0, andIdx).trim();
      const rhsExpr = expr.slice(andIdx + 2).trim();
      const cond = new ExprParser(condExpr, this.env).parse();
      if (!cond) return null;
      if (rhsExpr.startsWith("<")) {
        const sub = new SpriteJsxParser(
          rhsExpr,
          this.env,
          this.keyState,
          this.keyPrefix,
        );
        const nodes = sub.parseRoot();
        return nodes.length === 1 ? nodes[0] : nodes;
      }
      return null;
    }

    // Support `{cond ? <A /> : <B />}`
    const qIdx = findTopLevelChar(expr, "?");
    if (qIdx !== -1) {
      const colonIdx = findTopLevelChar(expr.slice(qIdx + 1), ":");
      if (colonIdx !== -1) {
        const condExpr = expr.slice(0, qIdx).trim();
        const trueExpr = expr.slice(qIdx + 1, qIdx + 1 + colonIdx).trim();
        const falseExpr = expr.slice(qIdx + 1 + colonIdx + 1).trim();
        const branch = new ExprParser(condExpr, this.env).parse()
          ? trueExpr
          : falseExpr;
        if (branch.startsWith("<")) {
          const sub = new SpriteJsxParser(
            branch,
            this.env,
            this.keyState,
            this.keyPrefix,
          );
          const nodes = sub.parseRoot();
          return nodes.length === 1 ? nodes[0] : nodes;
        }
        return null;
      }
    }

    // Allow nested `<Tag />` wrapped in `{...}`
    if (expr.startsWith("<")) {
      const sub = new SpriteJsxParser(
        expr,
        this.env,
        this.keyState,
        this.keyPrefix,
      );
      const nodes = sub.parseChildren(null, isTopLevel);
      return nodes.length === 1 ? nodes[0] : nodes;
    }

    const val = new ExprParser(expr, this.env).parse();
    if (val === null || val === undefined || val === false || val === true) {
      return null;
    }
    throw new ParseError(`Unsupported JSX child expression: {${expr.slice(0, 24)}}`);
  }

  private parseElement(isTopLevel: boolean): ReactElement | null {
    this.pos += 1; // '<'
    const tag = this.readTagName();
    if (!ALLOWED_TAGS.has(tag)) {
      throw new ParseError(
        `Unsupported tag <${tag}>. Allowed: ${Array.from(ALLOWED_TAGS).join(", ")}`,
      );
    }

    const props: Record<string, unknown> = {};
    while (this.pos < this.src.length) {
      this.skipWhitespace();
      if (this.src.startsWith("/>", this.pos)) {
        this.pos += 2;
        return renderSkiaElement(
          tag,
          props,
          [],
          this.nextKey(),
          isTopLevel,
          this.env,
        );
      }
      if (this.src[this.pos] === ">") {
        this.pos += 1;
        break;
      }

      const attrName = this.readAttrName();
      this.skipWhitespace();
      if (this.src[this.pos] !== "=") {
        props[attrName] = true;
        continue;
      }
      this.pos += 1; // '='
      this.skipWhitespace();

      const ch = this.src[this.pos];
      if (ch === '"' || ch === "'") {
        props[attrName] = this.readAttrString(ch);
      } else if (ch === "{") {
        const expr = this.readBalancedBraces();
        props[attrName] = new ExprParser(expr, this.env).parse();
      } else {
        throw new ParseError(`Expected string or "{...}" for prop "${attrName}".`);
      }
    }

    const children = this.parseChildren(tag, false);
    this.skipWhitespace();
    if (!this.src.startsWith("</", this.pos)) {
      throw new ParseError(`Missing closing tag </${tag}>.`);
    }
    this.pos += 2;
    const closeName = this.readTagName();
    this.skipWhitespace();
    if (this.src[this.pos] !== ">") {
      throw new ParseError(`Expected ">" in closing tag </${closeName}>.`);
    }
    this.pos += 1;
    if (closeName !== tag) {
      throw new ParseError(`Mismatched closing tag: expected </${tag}>, got </${closeName}>.`);
    }

    return renderSkiaElement(
      tag,
      props,
      children,
      this.nextKey(),
      isTopLevel,
      this.env,
    );
  }

  private readTagName(): string {
    const start = this.pos;
    while (this.pos < this.src.length && isIdentChar(this.src[this.pos])) {
      this.pos += 1;
    }
    const name = this.src.slice(start, this.pos);
    if (!name) {
      throw new ParseError("Expected tag name.");
    }
    return name;
  }

  private readAttrName(): string {
    const start = this.pos;
    while (
      this.pos < this.src.length &&
      (isIdentChar(this.src[this.pos]) || this.src[this.pos] === "-")
    ) {
      this.pos += 1;
    }
    const name = this.src.slice(start, this.pos);
    if (!name) {
      throw new ParseError("Expected attribute name.");
    }
    return name;
  }

  private readAttrString(quote: string): string {
    this.pos += 1;
    let out = "";
    while (this.pos < this.src.length) {
      const ch = this.src[this.pos];
      if (ch === "\\") {
        const next = this.src[this.pos + 1];
        if (next !== undefined) out += next;
        this.pos += 2;
        continue;
      }
      if (ch === quote) {
        this.pos += 1;
        return out;
      }
      out += ch;
      this.pos += 1;
    }
    throw new ParseError("Unterminated attribute string.");
  }
}

function findTopLevelOperator(src: string, op: string): number {
  let depthParen = 0;
  let depthBrace = 0;
  let depthBracket = 0;
  let depthTag = 0;
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (ch === '"' || ch === "'") {
      const q = ch;
      i += 1;
      while (i < src.length) {
        if (src[i] === "\\") {
          i += 2;
          continue;
        }
        if (src[i] === q) break;
        i += 1;
      }
      continue;
    }
    if (ch === "(") depthParen += 1;
    else if (ch === ")") depthParen -= 1;
    else if (ch === "{") depthBrace += 1;
    else if (ch === "}") depthBrace -= 1;
    else if (ch === "[") depthBracket += 1;
    else if (ch === "]") depthBracket -= 1;
    else if (
      ch === "<" &&
      (isIdentStart(src[i + 1]) || src[i + 1] === "/")
    ) {
      depthTag += 1;
    } else if (ch === ">" && depthTag > 0) {
      depthTag -= 1;
    } else if (
      depthParen === 0 &&
      depthBrace === 0 &&
      depthBracket === 0 &&
      depthTag === 0 &&
      src.startsWith(op, i)
    ) {
      return i;
    }
  }
  return -1;
}

function findTopLevelChar(src: string, target: string): number {
  let depthParen = 0;
  let depthBrace = 0;
  let depthBracket = 0;
  let depthTag = 0;
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (ch === '"' || ch === "'") {
      const q = ch;
      i += 1;
      while (i < src.length) {
        if (src[i] === "\\") {
          i += 2;
          continue;
        }
        if (src[i] === q) break;
        i += 1;
      }
      continue;
    }
    if (ch === "(") depthParen += 1;
    else if (ch === ")") depthParen -= 1;
    else if (ch === "{") depthBrace += 1;
    else if (ch === "}") depthBrace -= 1;
    else if (ch === "[") depthBracket += 1;
    else if (ch === "]") depthBracket -= 1;
    else if (
      ch === "<" &&
      (isIdentStart(src[i + 1]) || src[i + 1] === "/")
    ) {
      depthTag += 1;
    } else if (ch === ">" && depthTag > 0) {
      depthTag -= 1;
    } else if (
      depthParen === 0 &&
      depthBrace === 0 &&
      depthBracket === 0 &&
      depthTag === 0 &&
      ch === target
    ) {
      return i;
    }
  }
  return -1;
}

export function buildPreviewSpriteSheet(
  drafts: SpriteCellDraft[],
  haloBlur: number,
  crystalBlur: number,
  spriteSize: number = SPRITE_SIZE,
): SpriteSheetParseResult {
  const safeHaloBlur = Number.isFinite(haloBlur) ? Math.max(0, haloBlur) : 0;
  const safeCrystalBlur = Number.isFinite(crystalBlur)
    ? Math.max(0, crystalBlur)
    : 0;
  const safeSpriteSize =
    Number.isFinite(spriteSize) && spriteSize > 0 ? spriteSize : SPRITE_SIZE;
  const spriteClipRect = Skia.XYWHRect(0, 0, safeSpriteSize, safeSpriteSize);
  const env: EvalEnv = {
    haloBlur: safeHaloBlur,
    crystalBlur: safeCrystalBlur,
    spriteSize: safeSpriteSize,
    spriteHalf: safeSpriteSize / 2,
    spriteClipRect,
  };

  let hasErrors = false;
  const parsedCells: ParsedSpriteCell[] = drafts.map((draft, index) => {
    try {
      const parser = new SpriteJsxParser(
        draft.code,
        env,
        { counter: 0 },
        `c${index}`,
      );
      const nodes = parser.parseRoot();
      if (nodes.length === 0) {
        if (draft.enabled) {
          hasErrors = true;
        }
        return {
          id: draft.id,
          name: draft.name,
          enabled: draft.enabled,
          element: null,
          error: "Cell is empty. Add at least one Skia shape tag.",
        };
      }
      return {
        id: draft.id,
        name: draft.name,
        enabled: draft.enabled,
        element: <Group clip={spriteClipRect}>{nodes}</Group>,
        error: null,
      };
    } catch (error) {
      if (draft.enabled) {
        hasErrors = true;
      }
      return {
        id: draft.id,
        name: draft.name,
        enabled: draft.enabled,
        element: null,
        error:
          error instanceof Error ? error.message : "Failed to parse sprite code.",
      };
    }
  });

  const activeCells = parsedCells.filter(
    (cell) => cell.enabled && cell.element !== null,
  );

  const sheet = (
    <Group>
      {activeCells.map((cell, index) => (
        <Group
          key={cell.id}
          transform={[{ translateX: index * safeSpriteSize }]}
          clip={spriteClipRect}
        >
          {cell.element}
        </Group>
      ))}
    </Group>
  );

  return {
    cells: parsedCells,
    sheet,
    activeCount: activeCells.length,
    hasErrors,
  };
}

export function formatParticleSpritesTsx(
  drafts: SpriteCellDraft[],
  spriteSize: number = SPRITE_SIZE,
): string {
  const safeSize =
    Number.isFinite(spriteSize) && spriteSize > 0 ? Math.round(spriteSize) : 64;
  const active = drafts.filter((d) => d.enabled);
  const indent = (text: string, spaces: number) =>
    text
      .trim()
      .split("\n")
      .map((line) => (line.trim() ? `${" ".repeat(spaces)}${line}` : ""))
      .join("\n");

  const cellBlocks = active
    .map((cell, idx) => {
      const translateExpr =
        idx === 0 ? "0" : idx === 1 ? "SPRITE_SIZE" : `SPRITE_SIZE * ${idx}`;
      const body = indent(
        cell.code
          .replace(/\bhaloBlur\b/g, "safeHaloBlur")
          .replace(/\bcrystalBlur\b/g, "safeCrystalBlur"),
        8,
      );
      return `      {/* Cell ${idx}: ${cell.name.trim() || `Sprite ${idx + 1}`} */}
      <Group transform={[{ translateX: ${translateExpr} }]} clip={SPRITE_CLIP_RECT}>
${body}
      </Group>`;
    })
    .join("\n\n");

  const summary = active
    .map((cell, idx) => ` *  - Cell ${idx}: ${cell.name.trim() || `Sprite ${idx + 1}`}`)
    .join("\n");

  const metaLines = active
    .map((cell) => {
      const safeName = (cell.name.trim() || "Sprite")
        .replace(/\\/g, "\\\\")
        .replace(/"/g, '\\"');
      const w =
        typeof cell.weight === "number" && Number.isFinite(cell.weight) && cell.weight > 0
          ? Number(cell.weight.toFixed(2))
          : 1;
      const sm =
        typeof cell.scaleMult === "number" && Number.isFinite(cell.scaleMult) && cell.scaleMult > 0
          ? Number(cell.scaleMult.toFixed(2))
          : 1;
      const rm =
        typeof cell.rotateMult === "number" && Number.isFinite(cell.rotateMult)
          ? Number(cell.rotateMult.toFixed(2))
          : 1;
      return `  { name: "${safeName}", weight: ${w}, scaleMult: ${sm}, rotateMult: ${rm} },`;
    })
    .join("\n");

  return `import {
  BlurMask,
  Circle,
  CornerPathEffect,
  DashPathEffect,
  DiscretePathEffect,
  Group,
  Line,
  LinearGradient,
  Oval,
  Paint,
  Path,
  RadialGradient,
  Rect,
  RoundedRect,
  Shadow,
  Skia,
  SweepGradient,
  TwoPointConicalGradient,
  vec,
} from "@shopify/react-native-skia";

import { SEASONAL_PARTICLES } from "@constants/seasonalParticles";

export interface SpriteMeta {
  name: string;
  weight?: number;
  scaleMult?: number;
  rotateMult?: number;
}

export const SPRITE_SIZE = ${safeSize};
export const SPRITE_HALF = SPRITE_SIZE / 2;
export const SPRITE_VARIANTS = ${Math.max(1, active.length)};

export const SPRITE_META: readonly SpriteMeta[] = [
${metaLines}
];

const SPRITE_CLIP_RECT = Skia.XYWHRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);

const clampNonNegative = (value: number): number =>
  Number.isFinite(value) ? Math.max(0, value) : 0;

const polar = (cx: number, cy: number, r: number, angleDeg: number) => {
  const rad = (angleDeg * Math.PI) / 180;
  return vec(cx + Math.cos(rad) * r, cy + Math.sin(rad) * r);
};

/**
 * Builds the ${active.length}-cell (${Math.max(1, active.length) * safeSize}x${safeSize}) sprite sheet:
${summary}
 *
 * When tintMode is "modulate", draw shapes in white — tint colors come from
 * \`SEASONAL_PARTICLES\`. Set \`tintMode: "preserveColor"\` for multi-color sprites.
 */
export function buildParticleSpriteSheet(
  haloBlur: number = SEASONAL_PARTICLES.haloBlur,
  crystalBlur: number = SEASONAL_PARTICLES.crystalBlur,
) {
  const safeHaloBlur = clampNonNegative(haloBlur);
  const safeCrystalBlur = clampNonNegative(crystalBlur);
  void polar;

  return (
    <Group>
${cellBlocks}
    </Group>
  );
}

export const PARTICLE_SPRITE_SHEET = buildParticleSpriteSheet();
`;
}

export interface RawFileValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

const FORBIDDEN_RAW_PATTERNS: Array<{ re: RegExp; reason: string }> = [
  { re: /\brequire\s*\(/, reason: "Calls to require() are not allowed." },
  { re: /\beval\s*\(/, reason: "Calls to eval() are not allowed." },
  { re: /\bnew\s+Function\b/, reason: "new Function() is not allowed." },
  { re: /\bfetch\s*\(/, reason: "Network calls (fetch) are not allowed." },
  { re: /\bXMLHttpRequest\b/, reason: "XMLHttpRequest is not allowed." },
  { re: /\bglobalThis\b/, reason: "globalThis access is not allowed." },
  { re: /\bprocess\s*\./, reason: "process access is not allowed." },
  { re: /\bchild_process\b/, reason: "child_process is not allowed." },
  { re: /\bimport\s*\(/, reason: "Dynamic import() is not allowed." },
];

const ALLOWED_RAW_IMPORTS = new Set([
  "@shopify/react-native-skia",
  "@constants/seasonalParticles",
  "@constants/particleSchema",
]);

function checkBalancedDelimiters(code: string): string | null {
  const stack: string[] = [];
  let i = 0;
  while (i < code.length) {
    const ch = code[i];
    if (ch === '"' || ch === "'" || ch === "`") {
      const q = ch;
      i += 1;
      while (i < code.length) {
        if (code[i] === "\\") {
          i += 2;
          continue;
        }
        if (code[i] === q) {
          i += 1;
          break;
        }
        i += 1;
      }
      continue;
    }
    if (code.startsWith("//", i)) {
      const nl = code.indexOf("\n", i + 2);
      i = nl === -1 ? code.length : nl + 1;
      continue;
    }
    if (code.startsWith("/*", i)) {
      const end = code.indexOf("*/", i + 2);
      if (end === -1) return "Unclosed block comment /* ... */.";
      i = end + 2;
      continue;
    }
    if (ch === "{" || ch === "(" || ch === "[") {
      stack.push(ch);
    } else if (ch === "}" || ch === ")" || ch === "]") {
      const expected = ch === "}" ? "{" : ch === ")" ? "(" : "[";
      if (stack.pop() !== expected) {
        return `Mismatched closing delimiter "${ch}".`;
      }
    }
    i += 1;
  }
  if (stack.length > 0) {
    return `Unclosed delimiter "${stack[stack.length - 1]}".`;
  }
  return null;
}

function validateCommonRawFile(
  code: string,
  requiredExports: string[],
  allowedImports: Set<string>,
): RawFileValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const trimmed = code.trim();

  if (!trimmed) {
    return { valid: false, errors: ["Code is empty."], warnings };
  }

  for (const { re, reason } of FORBIDDEN_RAW_PATTERNS) {
    if (re.test(trimmed)) errors.push(reason);
  }

  const importRe = /\bfrom\s+["']([^"']+)["']/g;
  let match: RegExpExecArray | null = importRe.exec(trimmed);
  while (match !== null) {
    const spec = match[1];
    if (!allowedImports.has(spec)) {
      errors.push(`Disallowed import "${spec}".`);
    }
    match = importRe.exec(trimmed);
  }

  for (const exp of requiredExports) {
    const exportRe = new RegExp(
      `\\bexport\\s+(?:const|let|function|interface|type)\\s+${exp}\\b`,
    );
    if (!exportRe.test(trimmed)) {
      errors.push(`Missing required export "${exp}".`);
    }
  }

  const balanceErr = checkBalancedDelimiters(trimmed);
  if (balanceErr) errors.push(balanceErr);

  return { valid: errors.length === 0, errors, warnings };
}

export function validateRawSeasonalParticlesTs(
  code: string,
): RawFileValidationResult {
  return validateCommonRawFile(
    code,
    ["RGBTuple", "SeasonalParticleConfig", "SEASONAL_PARTICLES", "SEASONAL_THEMES"],
    new Set(["@constants/particleSchema"]),
  );
}

export function validateRawParticleSpritesTsx(
  code: string,
): RawFileValidationResult {
  const res = validateCommonRawFile(
    code,
    [
      "SPRITE_SIZE",
      "SPRITE_HALF",
      "SPRITE_VARIANTS",
      "buildParticleSpriteSheet",
      "PARTICLE_SPRITE_SHEET",
      "SPRITE_META",
    ],
    ALLOWED_RAW_IMPORTS,
  );
  if (res.valid && !/\bSpriteMeta\b/.test(code)) {
    res.warnings.push("Consider exporting `export interface SpriteMeta` for full type clarity.");
  }
  return res;
}

export interface BuildAiPromptParams {
  mode: "sandbox" | "full_files";
  label?: string;
  spriteSize: number;
  config: SeasonalParticleConfig;
  headerGradient: readonly string[];
  activeCellCount: number;
}

export function buildThemeAiPrompt({
  mode,
  label = "Custom Seasonal Theme",
  spriteSize,
  config,
  headerGradient,
  activeCellCount,
}: BuildAiPromptParams): string {
  const tint = config.tintMode ?? "modulate";
  const blend = config.blendMode ?? "srcOver";
  const motionMode = config.motion?.mode ?? "drift";

  if (mode === "sandbox") {
    return `You are designing Skia particle sprite cells for a React Native / Expo Theme Studio sandbox.

Generate 3 to 6 rich, layered sprite cells compatible with our sandbox JSX parser.
Canvas cell size: ${spriteSize}x${spriteSize} (center is ${spriteSize / 2}, ${spriteSize / 2}).

ALLOWED TAGS ONLY:
Group, Paint, Circle, Oval, Path, Rect, RoundedRect, Line, RadialGradient, LinearGradient, SweepGradient, TwoPointConicalGradient, BlurMask, Shadow, DashPathEffect, CornerPathEffect, DiscretePathEffect

ALLOWED VARIABLES & HELPERS:
- SPRITE_SIZE (${spriteSize}), SPRITE_HALF (${spriteSize / 2}), SPRITE_CLIP_RECT
- haloBlur, crystalBlur (always guard BlurMask: {haloBlur > 0 && <BlurMask blur={haloBlur} style="normal" />})
- vec(x, y), polar(cx, cy, r, angleDeg), TAU, Math.PI, Math.sin, Math.cos, Math.sqrt, Math.abs, Math.min, Math.max, Math.round, Math.floor, Math.ceil, Math.pow, Math.atan2

RULES:
- Do NOT use import, export, loops (.map / for), const, or arrow functions.
- Leave at least 4px padding inside 0..${spriteSize} so blur halos never clip into hard squares.
- ${tint === "preserveColor" ? "Use vibrant multi-color fills/gradients (tintMode is preserveColor)." : "Draw in pure white luminance (#FFFFFF / rgba(255,255,255,a)) so theme colors modulate cleanly."}
- Layer soft outer halo + crisp silhouette + inner highlight rim + bright core.

Output each cell as:
### Cell 0: <Name> (weight: 1, scaleMult: 1, rotateMult: 1)
\`\`\`jsx
<Group ...>
  ...
</Group>
\`\`\`

Theme brief: ${label}`;
  }

  return `You are designing a complete seasonal Skia particle theme for a React Native / Expo app using \`@shopify/react-native-skia\`.

Generate TWO complete, drop-in TypeScript files matching these exact contracts.

### File 1: \`client/src/constants/seasonalParticles.ts\`
- Allowed import ONLY: \`@constants/particleSchema\` (types: AllowedSpriteSize, AtlasBlendMode, AtlasTintMode, MotionMode, TwinkleCurve)
- Must export:
  - \`export type RGBTuple = readonly [number, number, number];\` (normalized 0..1)
  - \`export interface ParticleMotionConfig { mode: MotionMode; swayAmpRange: readonly [number, number]; swayFreqRange: readonly [number, number]; secondarySwayFreqRatio: number; secondarySwayAmpRatio: number; depthRange: readonly [number, number]; sizeFactorRange: readonly [number, number]; rotSpeedRange: readonly [number, number]; scalePulseAmp: number; scalePulseFreq: number; verticalBobAmp: number; windGustAmp: number; windGustFreq: number; }\`
  - \`export interface ParticleFadeConfig { top: readonly [number, number]; bottom: readonly [number, number]; horizontal?: readonly [number, number]; twinkleCurve: TwinkleCurve; twinkleBase: number; twinkleAmp: number; twinkleFreq: number; }\`
  - \`export interface SeasonalParticleConfig { ... }\`
  - \`export const SEASONAL_PARTICLES: SeasonalParticleConfig = { ... };\`
  - \`export const SEASONAL_THEMES = { gradient: ["#RRGGBB", ...] };\` (2 to 8 hex stops)
- Motion modes: "drift" | "flutter" | "swirl" | "pendulum" | "rise" | "rain"
- Twinkle curves: "none" | "sine" | "pulse" | "flicker" | "sparkle"
- Tint modes: "modulate" (white sprites tinted by RGB) | "whiteTint" (solid silhouette tint) | "preserveColor" (multi-color sprites with animated alpha)
- Blend modes: "srcOver" | "plus" | "screen" | "softLight"

### File 2: \`client/src/constants/particleSprites.tsx\`
- Allowed imports ONLY: \`@shopify/react-native-skia\`, \`@constants/seasonalParticles\`
- Must export:
  - \`export interface SpriteMeta { name: string; weight?: number; scaleMult?: number; rotateMult?: number; }\`
  - \`export const SPRITE_SIZE = ${spriteSize};\` (allowed: 64 | 96 | 128)
  - \`export const SPRITE_HALF = SPRITE_SIZE / 2;\`
  - \`export const SPRITE_VARIANTS = <exact cell count>;\`
  - \`export const SPRITE_META: readonly SpriteMeta[] = [ ... ];\` (weight controls spawn probability; rotateMult: 0 keeps lanterns/icons upright)
  - \`export function buildParticleSpriteSheet(haloBlur: number = SEASONAL_PARTICLES.haloBlur, crystalBlur: number = SEASONAL_PARTICLES.crystalBlur)\`
  - \`export const PARTICLE_SPRITE_SHEET = buildParticleSpriteSheet();\`
- Rules:
  - You MAY use \`Math.*\`, \`Array.from\`, helper functions, SVG paths, \`Skia.Path.Make()\`, \`SweepGradient\`, \`TwoPointConicalGradient\`, \`Shadow\`, \`DashPathEffect\`, \`CornerPathEffect\`, \`DiscretePathEffect\`, \`Oval\`, \`Paint\`, etc.
  - Arrange cells horizontally: \`transform={[{ translateX: idx * SPRITE_SIZE }]}\` clipped with \`Skia.XYWHRect(0, 0, SPRITE_SIZE, SPRITE_SIZE)\`.
  - Keep >= 4px margin inside each cell so blurs never clip flat at edges.
  - Guard every dynamic \`<BlurMask blur={...} />\` with \`> 0\`.
  - Do NOT use \`require\`, \`eval\`, \`new Function\`, \`fetch\`, \`process\`, \`globalThis\`, or React hooks inside \`buildParticleSpriteSheet\`.

### Current Baseline
- Label: ${label}
- Active cells: ${activeCellCount} | Sprite size: ${spriteSize}px
- Current motion: ${motionMode} | tintMode: ${tint} | blendMode: ${blend}
- Current speed: ${config.speed}, baseSpeedPx: ${config.baseSpeedPx}, driftXPx: ${config.driftXPx}, count: ${config.count}
- Current header gradient: ${JSON.stringify(headerGradient)}

### My Theme Request
Describe mood, colors, shapes, motion, and hero vs ambient cells here.

Output each complete file in its own fenced code block labeled with its exact path.`;
}
