# Upstream Prompt: Fix Case-Study & Stimulus Paragraph Formatting in `ib-questionbank`

Copy and paste everything inside the `markdown` block below into a coding session inside `/Users/sid/Documents/proj/ib-questionbank`.

```markdown
You are working in `/Users/sid/Documents/proj/ib-questionbank`.

## Problem Statement

Long case-study and data-response stems (`len(stem) > 1000`) in Business Management (`bm`) and Economics (`economics`) currently render in `site/data/` as single unbroken walls of text (`newlines == 0` on 100% of long stems):

- `site/data/bm__bm-2016__1.json` (125/125 stems > 1000 chars have 0 `\n`)
- `site/data/bm__bm-2016__2.json` (165/165)
- `site/data/bm__bm-2024__1.json` (12/12)
- `site/data/bm__bm-2024__2.json` (45/45)
- `site/data/bm__bm-2024__3.json` (1/1)
- `site/data/economics__eco-2013__2.json` (272/272)
- `site/data/economics__eco-2022__2.json` (166/166)
- `site/data/economics__eco-2022__3.json` (45/45)

There are two root causes across the pipeline and site exporter:
1. **Upstream extraction & segmentation collapse newlines to single spaces** before `data/master/questions.jsonl` is built (affecting `economics`, `economics-old`, `predicted-economics`, and `eco-bm-psych` PDF lanes, plus multi-paragraph parts in `revisionhub`).
2. **Site chunk conversion strips existing `\n` / `\n\n` formatting** for every non-CS subject: `revisionhub`, `qb6`, and `pestle` records already carry `\n`, `\n\n`, `## ` headings, numbered paragraphs, and markdown lists in `data/master/questions.jsonl`, but `site/tools/convert_master.py` calls `cs.convert(rec, sid, family)` in `site/tools/convert_slice.py`, where `txt_clean = clean_preserve if is_cs else clean` flattens all whitespace with `re.sub(r"\s+", " ", text).strip()`.

Your task is to preserve clean paragraph, heading, extract, list, and table formatting from PDF extraction through master JSONL and into `site/data/*.json`, without breaking existing validation invariants.

---

## Files & Functions to Inspect and Fix

1. **`pipeline/eco-bm-psych/extract.py`**
   - `pymupdf_text(pdf)` currently calls `page.get_text("text")`. When PyMuPDF fallback runs (or if block extraction is used), extract via `page.get_text("blocks")` sorted top-to-bottom / left-to-right (handling multi-column layouts carefully) and detect vertical gaps (`y0 - prev_y1`) between blocks to emit `\n\n` between paragraphs and headings instead of gluing blocks together.
   - Ensure `pdftotext -layout` output preserves blank lines between paragraphs and table rows so downstream segmenters can distinguish paragraph breaks from soft line wraps.

2. **`pipeline/eco-bm-psych/segment.py`** (and **`pipeline/eco-bm-psych/build.py`**)
   - `join_lines(lines)` currently runs `" ".join(l.strip() for l in lines if l.strip())`, discarding all blank lines, headings, numbered paragraphs, and tables.
   - `mkpart(label, text, marks=None)` currently runs `raw = " ".join(text.split())` and `re.sub(r"\s+", " ", raw).strip()`, destroying any preserved line/paragraph breaks.
   - Update `join_lines` and `mkpart` (and `eco_p1`, `eco_p2`, `eco_p3`, `bm_p1`, `bm_p2`, `bm_p3`) to join soft-wrapped lines *within* a paragraph with a single space while preserving `\n\n` paragraph boundaries, headings, numbered extract paragraphs, list items, and tables.
   - In `pipeline/eco-bm-psych/build.py`, `norm(s)` (`re.sub(r"\s+", " ", s or "").strip()`) is applied to `stem_text` (line 358) and `parse_specimen()` (line 109). Replace `norm()` on `stem_text` and multi-paragraph text with a structure-preserving normalizer (keep `norm()` only for short single-line matching/dedup keys if needed).

3. **Sibling Economics PDF lanes (same flattening pattern)**
   - `pipeline/economics/extract_segment.py`: `clean()` and `join()` (`re.sub(r"\s+", " ", ...)` and `" ".join(l.strip() ...)`).
   - `pipeline/economics-old/extract_old.py`: `clean()` and `join()`.
   - `pipeline/predicted-economics/build_questions.py`: `clean()` / `re.sub(r"\s+", " ", ...)`.
   - Apply the same paragraph/heading/extract/table preservation rules so newly regenerated `economics`, `economics-old`, and `predicted-economics` records in `data/master/questions.jsonl` retain `\n\n` structure rather than 0-newline blobs.

4. **`pipeline/revisionhub/map.py`**
   - `clean_part_text(chunk)` currently ends with `re.sub(r"\s+", " ", t)`, collapsing newlines inside structured parts/markschemes. Preserve `\n\n` paragraph breaks, list items, and table rows in `clean_part_text()`.
   - In `map_question()` where `sharedContextMap` (`![[shared-context:...]]`) is resolved into `stem_text`, normalize `[Title]\n\n{markdownContent}` with clean `\n\n` separation (collapsing `\n{3,}` to `\n\n`) while keeping `norm_stem()` single-line purely for dedup hashing/containment.

5. **`site/tools/convert_master.py` & `site/tools/convert_slice.py`**
   - `convert_master.py` calls `cs.convert(rec, sid, family)` from `site/tools/convert_slice.py`, and `convert_master.py:scheme_lines()` calls `cs.clean(line)`.
   - In `site/tools/convert_slice.py`: `txt_clean = clean_preserve if is_cs else clean` restricts newline preservation to `subject_id == "cs"`.
   - Generalize `clean_preserve` (or add `clean_structured`) for `stem_text`, `parts[*][1]`, and multi-line markschemes across `bm`, `economics`, and other prose/case-study subjects (preserving `\n\n`, headings, lists, and tables while still stripping `\uf000-\uf8ff` PUA glyphs and `....` dotted leaders).
   - Note: `site/tools/build_search_index.py` can continue flattening whitespace for 110-char search snippets; do NOT flatten `site/data/*.json` payloads.
   - If the frontend renderer in `site/` renders `stem` / `parts` / `scheme` without handling `\n\n`, `## `, or markdown tables cleanly, verify and update the renderer (or confirm `white-space: pre-line` / paragraph & table rendering works cleanly).

---

## Exact Preservation Rules

Implement a shared paragraph-aware cleaner/joiner that obeys all of the following rules:

1. **Paragraph breaks (`\n\n`)**:
   - Preserve blank lines and PDF vertical block gaps as `\n\n`.
   - Collapse 3+ consecutive newlines to `\n\n`.
   - Collapse horizontal runs of spaces/tabs inside normal prose lines to single spaces, while merging *soft* single-line PDF wraps inside the same paragraph into one flowing line (e.g. only merge consecutive non-empty prose lines when neither line is a heading, list item, extract header, or table row, and no blank line / block gap separates them).
2. **Markdown & section headings (`## `, `### `)**:
   - Keep `## ...` and `### ...` headings on their own line, surrounded by `\n\n` before and after.
3. **Extract / Resource / Case-study markers**:
   - Insert/preserve `\n\n` around markers such as:
     - `Text A:`, `Text A — ...`, `Text B:`, `Text C:`, etc.
     - `Resource 1:`, `Resource A:`, `Extract 1:`, `Source 1:`, `Figure 1:`, `Table 1:`
     - `[Case Study]`, `[Shared context]`, `Case study:`
   - Ensure numbered stimulus paragraphs (`1. `, `2. `, `3. ` at start of paragraph, or `1 ...` / `2 ...` extract paragraph numbering after a sentence boundary in IB Eco P2 texts) break cleanly onto new paragraphs (`\n\n`) rather than running mid-line.
   - Preserve bullet (`- `, `* `) and numbered list items (`1. `, `2. `) on separate lines (`\n` between adjacent items, `\n\n` before/after the list block).
4. **Tables & structured financial/economic data**:
   - Keep Markdown pipe tables (`| ... |`) and `| --- |` separator rows intact on separate lines with `\n\n` before and after the table block.
   - For PDF-extracted aligned tables (e.g., BM financial statements, balance sheets, cash-flow tables, Economics data tables with multiple numeric columns), detect multi-column/tabular lines (e.g., 2+ spaces separating columns or numeric rows) and preserve their line breaks (or normalize into clean Markdown tables / pre-formatted blocks) — NEVER collapse table rows onto a single space-separated line.
5. **PyMuPDF & PDF block spacing (`extract.py`)**:
   - When extracting via PyMuPDF, use `page.get_text("blocks")` (filtering non-text blocks and headers/footers) and compare vertical distance `gap = curr_y0 - prev_y1` against median line height: emit `\n\n` when `gap > 0.45 * line_height` (or when `prev_line` ends with terminal punctuation and `curr_line` is shorter/indented/starts a new marker), and `\n` between lines inside the same block so downstream segmenters have accurate layout cues.
6. **Cleanliness**:
   - Still strip PDF private-use glyphs (`[\uf000-\uf8ff]`), control chars, and dotted leaders (`(\.\s*){4,}` -> `… `).
   - Keep `norm_stem()` / dedup keys single-line only inside internal deduplication maps—never mutate `stem_text` with them.

---

## Verification Commands

After updating the pipeline scripts, regenerating the affected lanes / master (if applicable), and re-running site chunk generation, run all of the following checks from `/Users/sid/Documents/proj/ib-questionbank`:

1. **Rebuild master / affected lanes (if you modified upstream extraction/mapping)** and **rebuild `site/data/`**:
   ```bash
   python3 pipeline/eco-bm-psych/segment.py
   python3 pipeline/eco-bm-psych/build.py
   python3 pipeline/revisionhub/map.py
   # (plus any rebuilt economics master merge step if economics lanes were regenerated)
   python3 site/tools/convert_master.py
   ```

2. **Run official site validation**:
   ```bash
   python3 site/tools/validate_site.py
   ```
   Expected: `RESULT OK` (exit code 0).

3. **Verify `bm__*.json` and `economics__*.json` case-study `\n\n` paragraph counts > 0**:
   ```bash
   python3 -c '
   import glob, json, os
   files = sorted(glob.glob("site/data/bm__*.json") + glob.glob("site/data/economics__*.json"))
   assert files, "no bm/economics chunk files found"
   failed = []
   for p in files:
       qs = json.load(open(p, encoding="utf-8"))["questions"]
       long_stems = [q for q in qs if len(q.get("stem", "")) > 1000]
       zero_para = [q["id"] for q in long_stems if q.get("stem", "").count("\n\n") == 0]
       print(f"{os.path.basename(p):32s} total={len(qs):4d} stem>1000={len(long_stems):4d} zero_para={len(zero_para):4d}")
       if zero_para:
           failed.append((os.path.basename(p), zero_para[:5]))
   assert not failed, f"Case studies missing \\n\\n paragraph breaks: {failed}"
   print("PASS: all bm & economics case studies (len > 1000) have >= 1 \\n\\n paragraph break")
   '
   ```

4. **Spot-check actual formatted stems (headings, `Text A:`, numbered paragraphs, tables)**:
   ```bash
   python3 -c '
   import glob, json
   for pat in ["site/data/bm__bm-2024__*.json", "site/data/economics__eco-2022__2.json"]:
       for p in sorted(glob.glob(pat))[:1]:
           for q in json.load(open(p, encoding="utf-8"))["questions"]:
               if len(q.get("stem", "")) > 1000:
                   print("===", p, q["id"], "paras=", q["stem"].count("\n\n") + 1, "===")
                   print(q["stem"][:700])
                   break
   '
   ```
```
