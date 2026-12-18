import katex from "katex";
import { sanitizeExtractedText, splitMathSegments } from "../lib/format.ts";

interface MathTextProps {
  text: string;
  hasAssets?: boolean;
  className?: string;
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
