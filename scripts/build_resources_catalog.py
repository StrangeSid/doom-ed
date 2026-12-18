#!/usr/bin/env python3
"""Build public/data/resources.json from the local index.sqlite database."""

from __future__ import annotations

import hashlib
import html
import json
import re
import sqlite3
from pathlib import Path
from typing import Any
from urllib.parse import unquote, urlparse

DB_PATH = Path("/Users/sid/ib-resource-scraping/store/index.sqlite")
REPO_ROOT = Path(__file__).resolve().parent.parent
OUT_PATH = REPO_ROOT / "public" / "data" / "resources.json"

TARGET_RTYPES = (
    "notes",
    "textbook",
    "syllabus",
    "report",
    "boundary",
    "specimen",
    "markscheme",
    "questionbank",
    "other",
)

RTYPE_RANK: dict[str, int] = {
    "syllabus": 100,
    "notes": 92,
    "textbook": 85,
    "report": 78,
    "specimen": 74,
    "boundary": 70,
    "questionbank": 64,
    "other": 58,
    "markscheme": 40,
}

SOURCE_PRIORITY: dict[str, int] = {
    "brilliantlearning": 50,
    "dufs:https://dl.pirateib.sh": 42,
    "tfm:https://repo.pirateib.sh": 38,
    "dufs:https://arrib.cc": 26,
    "dufs:https://dynamicrepo.sbs": 22,
    "ibdocs": 20,
    "xtreme": 12,
}

ALL_SUBJECT_IDS = [
    "economics",
    "maths-aa",
    "maths-ai",
    "biology",
    "chemistry",
    "physics",
    "bm",
    "psychology",
    "french-b",
    "french-ab",
    "cs",
    "dt",
    "digital-society",
    "english-a",
    "literature",
    "ess",
    "geography",
    "history",
    "sports",
]

MAX_PER_SUBJECT = 120

# Order matters: more specific subjects first (e.g. french-ab before french-b, literature before english-a).
SUBJECT_PATTERNS: list[tuple[str, list[re.Pattern[str]]]] = [
    (
        "french-ab",
        [
            re.compile(r"\bfrench\s+ab(?:\s+initio)?\b"),
        ],
    ),
    (
        "maths-aa",
        [
            re.compile(r"\bmath(?:s|ematics)?\s*(?:aa|analysis\s+(?:and|&)\s+approaches)\b"),
        ],
    ),
    (
        "maths-ai",
        [
            re.compile(r"\bmath(?:s|ematics)?\s*(?:ai|applications\s+(?:and|&)\s+interpretation)\b"),
        ],
    ),
    (
        "digital-society",
        [
            re.compile(r"\bdigital\s+society\b"),
        ],
    ),
    (
        "dt",
        [
            re.compile(r"\bdesign\s+(?:and|&)?\s*technology\b"),
        ],
    ),
    (
        "cs",
        [
            re.compile(r"\bcomputer\s+science\b"),
            re.compile(r"\bcomp(?:uter)?\s*sci\b"),
        ],
    ),
    (
        "bm",
        [
            re.compile(r"\bbusiness\s+(?:and\s+)?management\b"),
        ],
    ),
    (
        "ess",
        [
            re.compile(r"\benvironmental\s+systems(?:\s+(?:and|&)\s+societies)?\b"),
            re.compile(r"\bess\b"),
        ],
    ),
    (
        "sports",
        [
            re.compile(r"\bsports?\s*,?\s*exercise\s+(?:and|&)\s+health\s+science\b"),
            re.compile(r"\bsehs\b"),
            re.compile(r"\bsports\s+science\b"),
        ],
    ),
    (
        "literature",
        [
            re.compile(r"\benglish\s+a\s*:?\s*literature\b"),
            re.compile(r"\benglish\s+lit(?:erature)?\b"),
            re.compile(r"\b(?:litlearn|litcharts)\b"),
        ],
    ),
    (
        "english-a",
        [
            re.compile(r"\benglish\s+a\s*:?\s*(?:language\s+(?:and|&)\s+literature|lal|langlit)\b"),
            re.compile(r"\benglish\s+a\b(?!\s*:?\s*literature)"),
            re.compile(r"\benglish\s+lang(?:uage)?\s*(?:and|&)?\s*lit(?:erature)?\b"),
            re.compile(r"\bib\s+english\s+guys\b"),
        ],
    ),
    (
        "economics",
        [
            re.compile(r"\beconomics\b"),
        ],
    ),
    (
        "biology",
        [
            re.compile(r"\bbiology\b"),
        ],
    ),
    (
        "chemistry",
        [
            re.compile(r"\bchemistry\b"),
        ],
    ),
    (
        "physics",
        [
            re.compile(r"\bphysics\b"),
        ],
    ),
    (
        "psychology",
        [
            re.compile(r"\bpsychology\b"),
        ],
    ),
    (
        "geography",
        [
            re.compile(r"\bgeography\b"),
        ],
    ),
    (
        "history",
        [
            re.compile(r"\bhistory\b"),
        ],
    ),
    (
        "french-b",
        [
            re.compile(r"\bfrench\s+b\b"),
            re.compile(r"\bfrench\s+(?:sl|hl)\b"),
            re.compile(r"\bfrench\s+language\s+b\b"),
            re.compile(r"\bgroup\s+2.*?\bfrench\b"),
        ],
    ),
]

NON_DP_PATTERN = re.compile(r"\b(?:myp\d*|pyp\d*|igcse|gcse|a-?level)\b")
YEAR_PATTERN = re.compile(r"\b(19\d{2}|20\d{2})\b")
TOPIC_PATTERN = re.compile(r"\b(?:topic|unit|theme)\s*([A-Za-z]?\d+(?:\.\d+)?)\b", re.IGNORECASE)
BOOKLET_MISCLASS_PATTERN = re.compile(r"(?:text[_ -]?booklet|question[_ -]?booklet)")
CORE_TRANSLATION_PATTERN = re.compile(r"\b(?:extended essay|creativity,?\s+activity|ecoursework|theory of knowledge|tok guide)\b")
JUNK_EXTS = (".css", ".js", ".svg", ".woff", ".woff2", ".ico", ".png", ".jpg", ".jpeg")


def normalize_text(value: str) -> str:
    """Decode HTML entities/URL encoding and normalize separators to spaces for regex matching."""
    decoded = unquote(html.unescape(value or ""))
    return re.sub(r"[_\-/.,:+]+", " ", decoded).lower().strip()


def clean_title(raw_title: str, url: str) -> str:
    """Produce a readable display title."""
    title = html.unescape((raw_title or "").strip())
    if not title:
        title = unquote(Path(urlparse(url).path).name)
    title = re.sub(r"\.pdf$", "", title, flags=re.IGNORECASE)
    if "_" in title or ("-" in title and " " not in title):
        title = re.sub(r"[_]+", " ", title)
        if " " not in title:
            title = title.replace("-", " ")
    title = re.sub(r"\s+", " ", title).strip()
    return title


def infer_level(raw_level: str, norm_blob: str) -> str:
    lvl = (raw_level or "").strip().upper()
    if lvl in ("SL", "HL", "DP", "CORE"):
        return lvl
    has_sl = bool(re.search(r"\bsl\b", norm_blob))
    has_hl = bool(re.search(r"\bhl\b", norm_blob))
    if has_sl and has_hl:
        return "SL/HL"
    if has_hl:
        return "HL"
    if has_sl:
        return "SL"
    return "DP"


def infer_year(raw_year: str, session: str, title: str, url: str) -> str:
    yr = (raw_year or "").strip()
    if re.fullmatch(r"(19|20)\d{2}", yr):
        return yr
    for candidate in (session, title, unquote(url)):
        matches = YEAR_PATTERN.findall(candidate or "")
        if matches:
            return matches[-1]
    return ""


def clean_source(raw_source: str) -> str:
    src = (raw_source or "").strip()
    if src.startswith(("dufs:", "tfm:")):
        src = src.split(":", 1)[1]
        src = urlparse(src).netloc or src
    return src or "archive"


def match_subjects(norm_blob: str) -> list[str]:
    """Return matching manifest subject IDs for a normalized resource text blob."""
    for subj_id, patterns in SUBJECT_PATTERNS:
        for pat in patterns:
            if pat.search(norm_blob):
                return [subj_id]
    # Generic IBDP mathematics syllabus/guides (exclude further math / math studies)
    if re.search(r"\bmath(?:ematics|s)?\b", norm_blob) and not re.search(
        r"\b(?:further|studies|myp|pyp)\b", norm_blob
    ):
        return ["maths-aa", "maths-ai"]
    return []


def is_junk_row(rtype: str, url: str, source: str, level: str, norm_blob: str) -> bool:
    """Filter out crawl artifacts, non-DP curricula, and misclassified past-paper booklets."""
    lower_url = url.lower()
    if lower_url.endswith("/index.html") or lower_url.endswith(JUNK_EXTS):
        return True
    if rtype == "other" and not re.search(r"\b(?:tsm|teacher\s+support|guide|faq|syllabus|notes)\b", norm_blob):
        return True
    if "savemyexams/sme-assets-pdfs" in lower_url:
        return True
    if level.upper() in ("MYP", "PYP") or NON_DP_PATTERN.search(norm_blob):
        return True
    if rtype == "textbook" and source == "xtreme":
        return True
    if rtype == "textbook" and BOOKLET_MISCLASS_PATTERN.search(lower_url):
        return True
    if CORE_TRANSLATION_PATTERN.search(norm_blob):
        return True
    # Filter out directory-only URLs lacking a file extension unless from brilliantlearning
    path_name = urlparse(lower_url).path.rstrip("/").split("/")[-1]
    if source != "brilliantlearning" and "." not in path_name:
        return True
    return False


def mirror_dedupe_key(subj_id: str, rtype: str, title: str, url: str) -> tuple[str, str, str]:
    """Deduplicate identical resources mirrored across pirateib.sh / arrib.cc / dynamicrepo.sbs."""
    parsed = urlparse(unquote(url))
    path_norm = re.sub(r"\s+", " ", parsed.path.lower()).strip("/")
    if parsed.netloc in ("dl.pirateib.sh", "repo.pirateib.sh", "arrib.cc", "dynamicrepo.sbs"):
        return (subj_id, rtype, path_norm)
    return (subj_id, rtype, f"{title.lower()}::{parsed.netloc}/{path_norm}")


def rank_score(item: dict[str, Any], raw_source: str) -> tuple[int, int, int, str]:
    """Higher tuple sorts first."""
    rtype_score = RTYPE_RANK.get(item["rtype"], 10)
    if "litcharts" in item["url"].lower() or "litchart" in item["title"].lower():
        rtype_score -= 35
    try:
        year_num = int(item["year"]) if item["year"] else 0
    except ValueError:
        year_num = 0
    src_score = SOURCE_PRIORITY.get(raw_source, 10)
    # Prefer direct PDFs and concise titles
    pdf_bonus = 1 if item["url"].lower().endswith(".pdf") else 0
    return (rtype_score, year_num, src_score + pdf_bonus, item["title"])


def main() -> None:
    if not DB_PATH.exists():
        raise FileNotFoundError(f"Missing SQLite database: {DB_PATH}")

    conn = sqlite3.connect(str(DB_PATH))
    conn.row_factory = sqlite3.Row
    cur = conn.cursor()

    # Load known file sha256 map from `files` table for enrichment
    file_sha_by_url: dict[str, str] = {}
    for row in cur.execute("SELECT url, sha256 FROM files WHERE url IS NOT NULL AND sha256 IS NOT NULL"):
        file_sha_by_url[html.unescape(row["url"])] = row["sha256"]

    placeholders = ",".join("?" for _ in TARGET_RTYPES)
    query = f"""
        SELECT kind, title, url, source, subject, extra, rtype, level, sess, yr
        FROM fts
        WHERE rtype IN ({placeholders})
    """

    per_subject: dict[str, dict[tuple[str, str, str, str], tuple[tuple[int, int, int, str], dict[str, Any]]]] = {
        sid: {} for sid in ALL_SUBJECT_IDS
    }
    mirror_best: dict[tuple[str, str, str], tuple[tuple[int, int, int, str], tuple[str, str, str, str]]] = {}
    general_boundaries: list[tuple[tuple[int, int, int, str], dict[str, Any], str]] = []

    rows_scanned = 0
    for row in cur.execute(query, TARGET_RTYPES):
        rows_scanned += 1
        rtype = (row["rtype"] or "").strip().lower()
        raw_url = html.unescape((row["url"] or "").strip())
        if not raw_url.startswith("http"):
            continue

        raw_source = (row["source"] or "").strip()
        raw_level = (row["level"] or "").strip()
        raw_subject = html.unescape((row["subject"] or "").strip())
        raw_title = html.unescape((row["title"] or "").strip())
        raw_session = (row["sess"] or "").strip()
        raw_year = (row["yr"] or "").strip()

        norm_blob = " ".join(
            part
            for part in (
                normalize_text(raw_subject),
                normalize_text(raw_title),
                normalize_text(urlparse(raw_url).path),
            )
            if part
        )

        if is_junk_row(rtype, raw_url, raw_source, raw_level, norm_blob):
            continue

        title = clean_title(raw_title, raw_url)
        year = infer_year(raw_year, raw_session, title, raw_url)
        level = infer_level(raw_level, norm_blob)
        source = clean_source(raw_source)

        sha = ""
        if row["kind"] == "file" and row["extra"]:
            sha = str(row["extra"]).strip()
        elif raw_url in file_sha_by_url:
            sha = file_sha_by_url[raw_url]
        else:
            sha = hashlib.sha256(raw_url.encode("utf-8")).hexdigest()

        topics = sorted(set(TOPIC_PATTERN.findall(f"{raw_title} {raw_subject}")))

        matched_subjects = match_subjects(norm_blob)

        # General DP grade boundaries (apply across all DP subjects)
        if not matched_subjects and rtype == "boundary":
            if year and int(year) >= 2021:
                item = {
                    "sha256": sha,
                    "title": title,
                    "rtype": rtype,
                    "subject": "",
                    "level": level,
                    "year": year,
                    "session": raw_session,
                    "source": source,
                    "url": raw_url,
                    "topics": topics,
                }
                general_boundaries.append((rank_score(item, raw_source), item, raw_source))
            continue

        for subj_id in matched_subjects:
            if subj_id not in per_subject:
                continue
            item = {
                "sha256": sha,
                "title": title,
                "rtype": rtype,
                "subject": subj_id,
                "level": level,
                "year": year,
                "session": raw_session,
                "source": source,
                "url": raw_url,
                "topics": topics,
            }
            exact_key = (subj_id, rtype, title.lower(), raw_url)
            score = rank_score(item, raw_source)

            m_key = mirror_dedupe_key(subj_id, rtype, title, raw_url)
            prev_mirror = mirror_best.get(m_key)
            if prev_mirror is not None:
                prev_score, prev_exact = prev_mirror
                if score <= prev_score:
                    continue
                per_subject[subj_id].pop(prev_exact, None)

            mirror_best[m_key] = (score, exact_key)
            per_subject[subj_id][exact_key] = (score, item)

    # Deduplicate general boundaries and keep top 4 most recent DP grade boundary PDFs
    seen_bounds: dict[str, tuple[tuple[int, int, int, str], dict[str, Any]]] = {}
    for score, b_item, _src in general_boundaries:
        b_key = f"{b_item['year']}:{b_item['title'].lower()}"
        if b_key not in seen_bounds or score > seen_bounds[b_key][0]:
            seen_bounds[b_key] = (score, b_item)
    top_boundaries = sorted(seen_bounds.values(), key=lambda x: x[0], reverse=True)[:4]

    catalog: dict[str, list[dict[str, Any]]] = {}
    total_items = 0
    for subj_id in ALL_SUBJECT_IDS:
        entries = list(per_subject[subj_id].values())
        # Add recent DP grade boundaries if subject doesn't already exceed cap
        existing_urls = {entry[1]["url"] for entry in entries}
        for b_score, b_item in top_boundaries:
            if b_item["url"] not in existing_urls:
                bound_copy = dict(b_item)
                bound_copy["subject"] = subj_id
                entries.append((b_score, bound_copy))

        entries.sort(key=lambda x: x[0], reverse=True)
        capped = [item for _, item in entries[:MAX_PER_SUBJECT]]
        catalog[subj_id] = capped
        total_items += len(capped)

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    encoded = json.dumps(catalog, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    OUT_PATH.write_bytes(encoded)

    counts_summary = ", ".join(f"{sid}:{len(catalog[sid])}" for sid in ALL_SUBJECT_IDS)
    print(
        f"[build_resources_catalog] scanned={rows_scanned:,} total_items={total_items:,} "
        f"bytes={len(encoded):,} ({counts_summary})"
    )


if __name__ == "__main__":
    main()
