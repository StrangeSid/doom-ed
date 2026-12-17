# Task: Extract Clean Case Study Text, Tables, and Content Figures (Skip Cover & Copyright Pages)

## Context & Observed Bug

Downstream (`doom-ed` consuming `site/data/manifest.json` + `site/data/subjects/*.json`) found a recurring issue with case-study / Paper 1 statement booklets (especially Business Management `bm-2024`, e.g. `bm__bm-2024__1.json` and `bm__bm-2024__3.json`, plus any Paper 1 / Paper 2 / Paper 3 stimulus booklets across `eco-bm-psych`):

1. **Empty `stem` (`""`) on 130 / 142 questions in `bm__bm-2024__1.json` (and 8 / 18 in `bm__bm-2024__3.json`)**:
   - Example: `BM-HLSL-2024-05-TZ1-P1-Q01` (`May 2024 · TZ1 · Paper 1 · Q1`, `"Define the term pressure group (line 33)."`) has `"stem": ""` and attaches only:
     ```json
     {
       "kind": "statement",
       "key": "eco-bm-psych:9f720d73742d",
       "ref": "data/corpus/eco-bm-psych/assets/2024-05_bm_p1_statement.pdf",
       "url": "../assets/2024-05_bm_p1_statement.pdf",
       "for_part": "all"
     }
     ```
2. **Page 1 Copyright Cover Shown Instead of Case Study Content**:
   - Because `kind: "statement"` points to the raw whole-booklet PDF (whose page 1 is always the IB copyright boilerplate / instructions page, e.g. `© International Baccalaureate Organization 2024`, `All rights reserved...`, `Instructions to candidates`, or mirror watermarks like `www.brilliantlearning.in`), Safari and PDF thumbnailers render **page 1 = copyright legal text** instead of the case study passages, tables, or exhibits referenced by the questions (e.g. `(line 33)`, `Table 1`, `Figure 2`).

## Goal

Update the extraction & build scripts in `ib-questionbank` (`pipeline/eco-bm-psych/`, `pipeline/topicfix/visual-econ-bm/`, and `site/tools/convert_slice.py` / `convert_master.py`) so every case-study / statement-backed question contains:
1. Clean, structured **case study prose & tables directly in `stem`** (Markdown headings `## Title`, paragraphs separated by `\n\n`, bullet/numbered lists, and Markdown pipe tables `| ... |`), with line numbers preserved where questions cite line references like `(line 33)`.
2. Only **content-bearing images/diagrams/charts** in `assets` — cropped/extracted strictly from the actual stimulus figures/exhibits/maps/photos inside the original PDF.
3. Zero cover pages, copyright notices, blank pages, or watermarked wrapper PDFs (`kind: "statement"`) left as rendered question assets.

## Specific Requirements

1. **Skip non-content PDF pages automatically during text & image extraction**:
   - Before extracting text or rendering/cropping images from any PDF page in `pipeline/eco-bm-psych/extract.py` and `pipeline/topicfix/visual-econ-bm/extract_econ_bm.py`:
     - Detect and skip cover/boilerplate/blank pages matching patterns such as:
       - `International Baccalaureate Organization` / `Organisation du Baccalauréat International` / `Organización del Bachillerato Internacional`
       - `All rights reserved` / `Tous droits réservés` / `Todos los derechos reservados`
       - `Instructions to candidates` / `Do not open this examination paper` / `Turn over` cover-only pages
       - Standalone blank pages or distributor watermark pages (`brilliantlearning`, `ibdocs`, etc.)
     - Also strip recurring page headers, footers, page numbers (`– 2 –`), and candidate/school footers from extracted text before building `stem`.

2. **Extract case study statement text into `stem`**:
   - For BM / Economics / Psychology questions that reference an external `*_statement.pdf` or pre-seen case study booklet (including `2024-05_bm_p1_statement.pdf`, `2026-05_bm_p1_statement.pdf`, etc.):
     - Extract the reading passages cleanly with `pipeline/structured_text.py` (paragraphs `\n\n`, headings `## ...`, pipe tables `| ... |`, preserved line numbers where questions cite `line N`).
     - Attach the cleaned case-study text (or the relevant Text/Section + shared introduction) to each dependent question's `stem` instead of leaving `stem: ""`.

3. **Extract only needed visual exhibits (never whole PDFs)**:
   - Replace raw whole-booklet `.pdf` `"statement"` assets with cropped PNG/WebP images (`kind: "figure"` or `"diagram"`) ONLY for real embedded figures, charts, diagrams, or non-extractable exhibits referenced in the passage/question (or inside the question region).
   - Never attach page 1 cover scans or text-only prose pages as image assets.
   - Upload any newly cropped PNG/WebP exhibits to R2 and update chunk asset keys/URLs cleanly.

4. **Audit & Regenerate**:
   - Run an audit script printing:
     - Remaining `empty_stem` counts per subject/era (especially `bm-2024` Paper 1 & Paper 3, `economics`, `psychology`)
     - Count of remaining `.pdf` or `kind: "statement"` assets across `site/data/subjects/*.json` (target: `0` cover/copyright assets in `assets`)
   - Spot-check `BM-HLSL-2024-05-TZ1-P1-Q01` and `BM-HLSL-2026-05-TZ1-P1-Q01` in `site/data/` and confirm both have full structured case study `stem` text and zero copyright cover images.
