import { useEffect, useMemo, useRef, useState } from "react";
import Quill, { Delta, type Range } from "quill";
import "quill/dist/quill.snow.css";
import "../styles/quill-editor.css";
import {
  buildDefaultAnswerTable,
  buildTableHtml,
  inferDefaultPartInputMode,
  quillHtmlToStudentAnswer,
  studentAnswerToQuillHtml,
} from "../lib/format.ts";

interface TableModule {
  getTable: (range?: Range | null) => [unknown, unknown, unknown, number];
  insertTable: (rows: number, columns: number) => void;
  insertRowBelow: () => void;
  deleteRow: () => void;
  insertColumnRight: () => void;
  deleteColumn: () => void;
  deleteTable: () => void;
}

export interface PartAnswerEditorProps {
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

const TOOLBAR_CONTAINER = [
  ["bold", "italic", "underline"],
  [{ list: "ordered" }, { list: "bullet" }],
  [{ script: "sub" }, { script: "super" }],
  ["code", "code-block"],
  ["table"],
  ["clean"],
];

const ALLOWED_FORMATS = [
  "bold",
  "italic",
  "underline",
  "strike",
  "script",
  "list",
  "indent",
  "code",
  "code-block",
  "table",
];

function hydrateQuillValue(quill: Quill, raw: string) {
  if (!raw) {
    quill.setText("", "silent");
    return;
  }
  const html = studentAnswerToQuillHtml(raw);
  if (!html) {
    quill.setText("", "silent");
    return;
  }
  const delta = quill.clipboard.convert({ html });
  quill.setContents(delta, "silent");
}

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
  const hostRef = useRef<HTMLDivElement | null>(null);
  const tableBarRef = useRef<HTMLDivElement | null>(null);
  const quillRef = useRef<Quill | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastEmittedRef = useRef<string>("");
  const lastRangeRef = useRef<Range | null>(null);
  const onChangeRef = useRef(onChange);
  const valueRef = useRef(value);
  onChangeRef.current = onChange;
  valueRef.current = value;

  const [inTable, setInTable] = useState(false);

  const isTablePrompt = useMemo(
    () => inferDefaultPartInputMode(stem, partText, isCs, subjectId) === "table",
    [stem, partText, isCs, subjectId],
  );

  const cancelPendingRaf = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  };

  const syncTableState = (quill: Quill, explicitRange?: Range | null) => {
    cancelPendingRaf();
    const tableModule = quill.getModule("table") as TableModule | undefined;
    if (!tableModule) {
      setInTable(false);
      return;
    }
    const range = explicitRange !== undefined ? explicitRange : quill.getSelection();
    if (range) {
      lastRangeRef.current = range;
      const [tableBlot] = tableModule.getTable(range) ?? [null];
      setInTable(Boolean(tableBlot));
      return;
    }
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      if (quillRef.current !== quill) return;
      if (tableBarRef.current?.contains(document.activeElement)) return;
      const currentRange = quill.getSelection();
      if (!currentRange) {
        setInTable(false);
        return;
      }
      const [tableBlot] = tableModule.getTable(currentRange) ?? [null];
      setInTable(Boolean(tableBlot));
    });
  };

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    host.innerHTML = "";
    const editorEl = document.createElement("div");
    host.appendChild(editorEl);

    const quill = new Quill(editorEl, {
      theme: "snow",
      placeholder: `Draft your response for ${partDisplay}...`,
      formats: ALLOWED_FORMATS,
      modules: {
        table: true,
        toolbar: {
          container: TOOLBAR_CONTAINER,
          handlers: {
            table(this: { quill: Quill }) {
              this.quill.getSelection(true);
              const tbl = this.quill.getModule("table") as TableModule | undefined;
              tbl?.insertTable(3, 3);
              syncTableState(this.quill);
            },
          },
        },
      },
    });

    quill.root.id = id;
    quill.root.setAttribute("data-name", name);
    quill.root.setAttribute("aria-label", `Answer editor for ${partDisplay}`);
    quill.root.setAttribute("role", "textbox");
    quill.root.setAttribute("aria-multiline", "true");
    quill.root.style.minHeight = `${minHeight ?? 110}px`;

    const initialValue = valueRef.current;
    lastEmittedRef.current = initialValue;
    if (initialValue) {
      hydrateQuillValue(quill, initialValue);
    }

    const handleTextChange = (_delta: unknown, _oldDelta: unknown, source: string) => {
      if (source !== "silent") {
        const nextAnswer = quillHtmlToStudentAnswer(quill.getSemanticHTML());
        lastEmittedRef.current = nextAnswer;
        onChangeRef.current(nextAnswer);
      }
      syncTableState(quill);
    };

    const handleSelectionChange = (range: Range | null) => {
      syncTableState(quill, range);
    };

    quill.on("text-change", handleTextChange);
    quill.on("selection-change", handleSelectionChange);
    quillRef.current = quill;

    return () => {
      cancelPendingRaf();
      quill.off("text-change", handleTextChange);
      quill.off("selection-change", handleSelectionChange);
      quillRef.current = null;
      lastRangeRef.current = null;
      lastEmittedRef.current = "";
      setInTable(false);
      host.innerHTML = "";
    };
  }, [id]);

  // Keep dynamic DOM attributes synced without remounting Quill
  useEffect(() => {
    const quill = quillRef.current;
    if (!quill) return;
    quill.root.setAttribute("data-name", name);
    quill.root.setAttribute("aria-label", `Answer editor for ${partDisplay}`);
    quill.root.setAttribute("data-placeholder", `Draft your response for ${partDisplay}...`);
    quill.root.style.minHeight = `${minHeight ?? 110}px`;
  }, [name, partDisplay, minHeight]);

  // Sync external value changes (e.g. reset or prefill) without disrupting typing
  useEffect(() => {
    const quill = quillRef.current;
    if (!quill) return;
    if (value === lastEmittedRef.current) return;
    lastEmittedRef.current = value;
    lastRangeRef.current = null;
    hydrateQuillValue(quill, value);
    syncTableState(quill);
  }, [value]);

  const runTableAction = (action: (tbl: TableModule) => void) => {
    const quill = quillRef.current;
    if (!quill) return;
    if (!quill.getSelection() && lastRangeRef.current) {
      quill.setSelection(lastRangeRef.current, "silent");
    }
    const tbl = quill.getModule("table") as TableModule | undefined;
    if (!tbl) return;
    action(tbl);
    quill.focus();
    syncTableState(quill);
  };

  const handleInsertStarterTable = () => {
    const quill = quillRef.current;
    if (!quill) return;
    const starter = buildDefaultAnswerTable(stem, partText);
    const tableHtml = buildTableHtml(starter.headers, starter.rows);
    if (!tableHtml) return;

    const tableDelta = quill.clipboard.convert({ html: tableHtml });

    if (quill.getLength() <= 1) {
      quill.setContents(tableDelta, "user");
      quill.setSelection(0, 0, "silent");
      syncTableState(quill, { index: 0, length: 0 });
      quill.focus();
      return;
    }

    const range = quill.getSelection();
    const tableModule = quill.getModule("table") as TableModule | undefined;
    let insertIndex = range ? range.index : Math.max(0, quill.getLength() - 1);
    const [activeTable] = tableModule?.getTable({ index: insertIndex, length: 0 }) ?? [null];
    if (activeTable) {
      const tableBlot = activeTable as Parameters<Quill["getIndex"]>[0] & { length: () => number };
      insertIndex = Math.min(
        Math.max(0, quill.getLength() - 1),
        quill.getIndex(tableBlot) + tableBlot.length(),
      );
    }

    const [line, offset] = quill.getLine(insertIndex);
    const needsLeadingNewline = Boolean(activeTable) || Boolean(line && line.length() > 1 && offset > 0);
    let change = new Delta().retain(insertIndex);
    if (needsLeadingNewline) {
      change = change.insert("\n");
    }
    change = change.concat(tableDelta);
    quill.updateContents(change, "user");

    const tableCellIndex = insertIndex + (needsLeadingNewline ? 1 : 0);
    quill.setSelection(tableCellIndex, 0, "silent");
    syncTableState(quill, { index: tableCellIndex, length: 0 });
    quill.focus();
  };

  return (
    <div className="answer-quill-stack" data-name={name}>
      {isTablePrompt && (
        <div className="answer-quill-assist-bar">
          <button
            type="button"
            className="answer-quill-starter-btn"
            onMouseDown={(e) => e.preventDefault()}
            onClick={handleInsertStarterTable}
          >
            Insert starter table
          </button>
        </div>
      )}

      <div className="answer-quill-wrap">
        <div ref={hostRef} />
        {inTable && (
          <div
            ref={tableBarRef}
            className="answer-quill-table-bar"
            role="toolbar"
            aria-label={`Table actions for ${partDisplay}`}
          >
            <div className="answer-quill-table-group">
              <button
                type="button"
                className="answer-quill-table-btn"
                aria-label="Add row below"
                title="Add row below"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => runTableAction((tbl) => tbl.insertRowBelow())}
              >
                + Row
              </button>
              <button
                type="button"
                className="answer-quill-table-btn"
                aria-label="Delete current row"
                title="Delete current row"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => runTableAction((tbl) => tbl.deleteRow())}
              >
                - Row
              </button>
              <button
                type="button"
                className="answer-quill-table-btn"
                aria-label="Add column right"
                title="Add column right"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => runTableAction((tbl) => tbl.insertColumnRight())}
              >
                + Col
              </button>
              <button
                type="button"
                className="answer-quill-table-btn"
                aria-label="Delete current column"
                title="Delete current column"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => runTableAction((tbl) => tbl.deleteColumn())}
              >
                - Col
              </button>
            </div>
            <button
              type="button"
              className="answer-quill-table-btn is-danger"
              aria-label="Remove table"
              title="Remove table"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => runTableAction((tbl) => tbl.deleteTable())}
            >
              Remove table
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
