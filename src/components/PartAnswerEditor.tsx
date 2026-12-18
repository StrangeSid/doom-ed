import { useEffect, useMemo, useState, type KeyboardEvent } from "react";
import {
  buildDefaultAnswerTable,
  getAllowedPartInputModes,
  inferDefaultPartInputMode,
  parseMarkdownTable,
  serializeMarkdownTable,
  type ParsedAnswerTable,
  type PartInputMode,
} from "../lib/format.ts";

interface PartAnswerEditorProps {
  id: string;
  name: string;
  partDisplay: string;
  subjectId: string;
  stem: string;
  partText: string;
  isCs: boolean;
  value: string;
  minHeight?: number;
  onChange: (nextValue: string) => void;
}

const MODES: Array<{ value: PartInputMode; label: string }> = [
  { value: "text", label: "Text" },
  { value: "code", label: "Code" },
  { value: "table", label: "Table" },
];

export function PartAnswerEditor({
  id,
  name,
  partDisplay,
  subjectId,
  stem,
  partText,
  isCs,
  value,
  minHeight,
  onChange,
}: PartAnswerEditorProps) {
  const allowedModes = useMemo(
    () => getAllowedPartInputModes(subjectId, stem, partText),
    [subjectId, stem, partText],
  );
  const defaultMode = useMemo(
    () => inferDefaultPartInputMode(stem, partText, isCs, subjectId),
    [stem, partText, isCs, subjectId],
  );

  const [mode, setMode] = useState<PartInputMode>(() =>
    parseMarkdownTable(value) ? "table" : defaultMode,
  );
  const [tableDraft, setTableDraft] = useState<ParsedAnswerTable>(
    () => parseMarkdownTable(value) ?? buildDefaultAnswerTable(stem, partText),
  );

  // Reset mode and starter table cleanly whenever question/part changes OR parent clears value
  useEffect(() => {
    const parsed = parseMarkdownTable(value);
    setMode(parsed ? "table" : defaultMode);
    setTableDraft(parsed ?? buildDefaultAnswerTable(stem, partText));
  }, [id, defaultMode, stem, partText]);

  useEffect(() => {
    if (!value) {
      setTableDraft(buildDefaultAnswerTable(stem, partText));
    } else {
      const parsed = parseMarkdownTable(value);
      if (parsed && mode !== "table") {
        setTableDraft(parsed);
      }
    }
  }, [value, stem, partText, mode]);

  const parsedValueTable = useMemo(() => parseMarkdownTable(value), [value]);
  // Keep tableDraft authoritative while editing in table mode so typing spaces or "---" never gets trimmed mid-keystroke
  const activeTable = tableDraft;
  const hasNonTableNotes = mode === "table" && Boolean(value.trim()) && !parsedValueTable;

  const commitTable = (next: ParsedAnswerTable) => {
    setTableDraft(next);
    onChange(serializeMarkdownTable(next.headers, next.rows));
  };

  const handleModeSwitch = (nextMode: PartInputMode) => {
    if (nextMode === "table") {
      const parsed = parseMarkdownTable(value);
      setTableDraft(parsed ?? buildDefaultAnswerTable(stem, partText));
    }
    setMode(nextMode);
  };

  const handleCodeKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    const ta = e.currentTarget;
    const start = ta.selectionStart ?? 0;
    const end = ta.selectionEnd ?? 0;

    if (e.key === "Tab") {
      e.preventDefault();
      const lineStart = start === 0 ? 0 : value.lastIndexOf("\n", start - 1) + 1;
      if (e.shiftKey) {
        const lineRest = value.slice(lineStart);
        const removeCount = Math.min(4, lineRest.match(/^ +/)?.[0].length ?? 0);
        if (removeCount > 0) {
          const updated = value.slice(0, lineStart) + value.slice(lineStart + removeCount);
          onChange(updated);
          requestAnimationFrame(() => {
            ta.selectionStart = ta.selectionEnd = Math.max(lineStart, start - removeCount);
          });
        }
      } else {
        const updated = value.slice(0, start) + "    " + value.slice(end);
        onChange(updated);
        requestAnimationFrame(() => {
          ta.selectionStart = ta.selectionEnd = start + 4;
        });
      }
      return;
    }

    if (e.key === "Enter") {
      const lineStart = start === 0 ? 0 : value.lastIndexOf("\n", start - 1) + 1;
      const lineBeforeCursor = value.slice(lineStart, start);
      const indent = lineBeforeCursor.match(/^([ \t]+)/)?.[1] ?? "";
      if (indent.length > 0) {
        e.preventDefault();
        const updated = value.slice(0, start) + "\n" + indent + value.slice(end);
        onChange(updated);
        requestAnimationFrame(() => {
          ta.selectionStart = ta.selectionEnd = start + 1 + indent.length;
        });
      }
    }
  };

  const updateHeader = (colIdx: number, text: string) => {
    const headers = activeTable.headers.map((h, i) => (i === colIdx ? text : h));
    commitTable({ headers, rows: activeTable.rows });
  };

  const updateCell = (rowIdx: number, colIdx: number, text: string) => {
    const rows = activeTable.rows.map((row, r) =>
      r === rowIdx ? row.map((cell, c) => (c === colIdx ? text : cell)) : row,
    );
    commitTable({ headers: activeTable.headers, rows });
  };

  const addRow = () => {
    const blank = activeTable.headers.map(() => "");
    commitTable({ headers: activeTable.headers, rows: [...activeTable.rows, blank] });
  };

  const removeRow = () => {
    if (activeTable.rows.length <= 1) return;
    commitTable({ headers: activeTable.headers, rows: activeTable.rows.slice(0, -1) });
  };

  const addCol = () => {
    const nextHeaders = [...activeTable.headers, `Col ${activeTable.headers.length + 1}`];
    const nextRows = activeTable.rows.map((row) => [...row, ""]);
    commitTable({ headers: nextHeaders, rows: nextRows });
  };

  const removeCol = () => {
    if (activeTable.headers.length <= 1) return;
    const nextHeaders = activeTable.headers.slice(0, -1);
    const nextRows = activeTable.rows.map((row) => row.slice(0, -1));
    commitTable({ headers: nextHeaders, rows: nextRows });
  };

  const visibleModes = useMemo(
    () => MODES.filter((m) => allowedModes.includes(m.value) || m.value === mode),
    [allowedModes, mode],
  );

  return (
    <div className="stack-sm" style={{ gap: 6 }}>
      {(visibleModes.length > 1 || hasNonTableNotes) && (
        <div className="answer-mode-bar">
          {visibleModes.length > 1 && (
            <div
              className="answer-mode-pills"
              role="tablist"
              aria-label={`Answer mode for ${partDisplay}`}
            >
              {visibleModes.map((m) => (
                <button
                  key={m.value}
                  type="button"
                  role="tab"
                  aria-selected={mode === m.value}
                  className={`answer-mode-pill ${mode === m.value ? "active" : ""}`}
                  onClick={() => handleModeSwitch(m.value)}
                >
                  {m.label}
                </button>
              ))}
            </div>
          )}
          {hasNonTableNotes && (
            <div className="row" style={{ gap: 6 }}>
              <span className="muted" style={{ fontSize: "0.75rem" }}>
                Text notes preserved until table is applied
              </span>
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                onClick={() => commitTable(activeTable)}
              >
                Replace with table
              </button>
            </div>
          )}
        </div>
      )}

      {mode === "table" ? (
        <div className="answer-table-wrap">
          <div className="answer-table-scroll">
            <table className="answer-table" aria-label={`Answer table for ${partDisplay}`}>
              <thead>
                <tr>
                  {activeTable.headers.map((header, colIdx) => (
                    <th key={colIdx}>
                      <input
                        type="text"
                        className="answer-table-input is-header"
                        aria-label={`Column ${colIdx + 1} header`}
                        value={header}
                        placeholder={`Col ${colIdx + 1}`}
                        onChange={(e) => updateHeader(colIdx, e.target.value)}
                      />
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {activeTable.rows.map((row, rowIdx) => (
                  <tr key={rowIdx}>
                    {activeTable.headers.map((_, colIdx) => (
                      <td key={colIdx}>
                        <input
                          type="text"
                          className="answer-table-input"
                          aria-label={`Row ${rowIdx + 1} column ${colIdx + 1}`}
                          value={row[colIdx] ?? ""}
                          onChange={(e) => updateCell(rowIdx, colIdx, e.target.value)}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="answer-table-actions">
            <div className="row" style={{ gap: 4 }}>
              <button type="button" className="btn btn-ghost btn-xs" onClick={addRow}>
                + Row
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                disabled={activeTable.rows.length <= 1}
                onClick={removeRow}
              >
                - Row
              </button>
            </div>
            <div className="row" style={{ gap: 4 }}>
              <button type="button" className="btn btn-ghost btn-xs" onClick={addCol}>
                + Col
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                disabled={activeTable.headers.length <= 1}
                onClick={removeCol}
              >
                - Col
              </button>
            </div>
          </div>
        </div>
      ) : (
        <textarea
          id={id}
          name={name}
          className={`textarea ${mode === "code" ? "codeans" : ""}`}
          style={minHeight ? { minHeight } : undefined}
          placeholder={
            mode === "code"
              ? `Write code / pseudocode for ${partDisplay} (Tab indents)...`
              : `Draft your response for ${partDisplay}...`
          }
          value={value}
          onKeyDown={mode === "code" ? handleCodeKeyDown : undefined}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </div>
  );
}
