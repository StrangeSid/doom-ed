import katex from "katex";
import { sanitizeExtractedText } from "../lib/format.ts";

interface MathTextProps {
  text: string;
  hasAssets?: boolean;
  className?: string;
}

type Segment =
  | { kind: "text"; value: string }
  | { kind: "math"; value: string; display: boolean };

const MATH_PATTERN =
  /(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\$[^$\n]+?\$)/g;

function unwrapNestedDelimiters(expr: string): string {
  let out = expr.trim();
  while (
    (out.startsWith("\\(") && out.endsWith("\\)")) ||
    (out.startsWith("\\[") && out.endsWith("\\]"))
  ) {
    out = out.slice(2, -2).trim();
  }
  return out;
}

function splitMathSegments(input: string): Segment[] {
  const out: Segment[] = [];
  let lastIndex = 0;

  for (const match of input.matchAll(MATH_PATTERN)) {
    const idx = match.index ?? 0;
    if (idx > lastIndex) {
      out.push({ kind: "text", value: input.slice(lastIndex, idx) });
    }
    const raw = match[0];
    if (raw.startsWith("$$") && raw.endsWith("$$")) {
      out.push({
        kind: "math",
        value: unwrapNestedDelimiters(raw.slice(2, -2)),
        display: true,
      });
    } else if (raw.startsWith("\\[") && raw.endsWith("\\]")) {
      out.push({
        kind: "math",
        value: unwrapNestedDelimiters(raw.slice(2, -2)),
        display: true,
      });
    } else if (raw.startsWith("\\(") && raw.endsWith("\\)")) {
      out.push({
        kind: "math",
        value: unwrapNestedDelimiters(raw.slice(2, -2)),
        display: false,
      });
    } else if (raw.startsWith("$") && raw.endsWith("$")) {
      const inner = unwrapNestedDelimiters(raw.slice(1, -1));
      if (inner) {
        out.push({ kind: "math", value: inner, display: false });
      }
    }
    lastIndex = idx + raw.length;
  }

  if (lastIndex < input.length) {
    out.push({ kind: "text", value: input.slice(lastIndex) });
  }
  return out;
}

export function MathText({
  text,
  hasAssets = false,
  className,
}: MathTextProps) {
  const cleaned = sanitizeExtractedText(
    hasAssets
      ? text.replace(/\s*\[image\]\s*/g, " [see figure] ")
      : text.replace(/\s*\[image\]\s*/g, " "),
  );

  const segments = splitMathSegments(cleaned);

  return (
    <span className={className}>
      {segments.map((seg, i) => {
        if (seg.kind === "text") {
          return <span key={i}>{seg.value}</span>;
        }
        try {
          const html = katex.renderToString(seg.value, {
            displayMode: seg.display,
            throwOnError: false,
            strict: false,
          });
          return <span key={i} dangerouslySetInnerHTML={{ __html: html }} />;
        } catch {
          return <code key={i}>{seg.value}</code>;
        }
      })}
    </span>
  );
}
