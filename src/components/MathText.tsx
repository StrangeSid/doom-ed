import katex from "katex";

interface MathTextProps {
  text: string;
  hasAssets?: boolean;
  className?: string;
}

type Segment =
  | { kind: "text"; value: string }
  | { kind: "math"; value: string; display: boolean };

const MATH_PATTERN = /(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\$[^$\n]+?\$)/g;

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
      out.push({ kind: "math", value: raw.slice(2, -2).trim(), display: true });
    } else if (raw.startsWith("\\[") && raw.endsWith("\\]")) {
      out.push({ kind: "math", value: raw.slice(2, -2).trim(), display: true });
    } else if (raw.startsWith("\\(") && raw.endsWith("\\)")) {
      out.push({ kind: "math", value: raw.slice(2, -2).trim(), display: false });
    } else if (raw.startsWith("$") && raw.endsWith("$")) {
      let inner = raw.slice(1, -1).trim();
      if (inner.startsWith("\\(") && inner.endsWith("\\)")) {
        inner = inner.slice(2, -2).trim();
      }
      out.push({ kind: "math", value: inner, display: false });
    }
    lastIndex = idx + raw.length;
  }

  if (lastIndex < input.length) {
    out.push({ kind: "text", value: input.slice(lastIndex) });
  }
  return out;
}

export function MathText({ text, hasAssets = false, className }: MathTextProps) {
  const cleaned = hasAssets
    ? text.replace(/\s*\[image\]\s*/g, " [see figure] ")
    : text.replace(/\s*\[image\]\s*/g, " ");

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
          return (
            <span
              key={i}
              dangerouslySetInnerHTML={{ __html: html }}
            />
          );
        } catch {
          return <code key={i}>{seg.value}</code>;
        }
      })}
    </span>
  );
}
