import type { ReactNode } from "react";
import katex from "katex";
import { sanitizeExtractedText, splitMathSegments } from "../lib/format.ts";

interface MathTextProps {
  text: string;
  hasAssets?: boolean;
  className?: string;
}

const INLINE_MD_RE = /\*\*([^*\n]+?)\*\*|\*([^*\s\n](?:[^*\n]*?[^*\s\n])?)\*/g;

function renderInlineMarkdown(text: string, keyPrefix: string): ReactNode {
  if (!text.includes("*")) return text;
  const nodes: ReactNode[] = [];
  let last = 0;
  let matchIdx = 0;
  INLINE_MD_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = INLINE_MD_RE.exec(text)) !== null) {
    if (m.index > last) {
      nodes.push(text.slice(last, m.index));
    }
    if (m[1] !== undefined) {
      nodes.push(<strong key={`${keyPrefix}-b-${matchIdx}`}>{m[1]}</strong>);
    } else if (m[2] !== undefined) {
      nodes.push(<em key={`${keyPrefix}-i-${matchIdx}`}>{m[2]}</em>);
    }
    last = m.index + m[0].length;
    matchIdx += 1;
  }
  if (nodes.length === 0) return text;
  if (last < text.length) {
    nodes.push(text.slice(last));
  }
  return nodes;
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
          return <span key={i}>{renderInlineMarkdown(seg.value, `t${i}`)}</span>;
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
