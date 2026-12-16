#!/usr/bin/env python3
"""Build public/data/manifest.json and public/data/subjects/*.json from ib-questionbank."""

from __future__ import annotations

import json
import os
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

SOURCE_SITE_DIR = Path("/Users/sid/Documents/proj/ib-questionbank/site")
SOURCE_MANIFEST = SOURCE_SITE_DIR / "data" / "manifest.json"

REPO_ROOT = Path(__file__).resolve().parent.parent
OUT_DATA_DIR = REPO_ROOT / "public" / "data"
OUT_SUBJECTS_DIR = OUT_DATA_DIR / "subjects"
OUT_MANIFEST = OUT_DATA_DIR / "manifest.json"

MAX_CHUNK_BYTES = 25 * 1024 * 1024  # 25 MiB Cloudflare Pages static asset limit

LIVE_ERAS: dict[str, list[str]] = {
    "maths-aa": ["maths-2021"],
    "maths-ai": ["maths-2021"],
    "biology": ["sci-2025"],
    "chemistry": ["sci-2025"],
    "physics": ["sci-2025"],
    "cs": ["cs-2027"],
    "economics": ["eco-2022"],
    "bm": ["bm-2024"],
    "psychology": ["psy-2027"],
    "english-a": ["eng-2026"],
    "literature": ["eng-2026"],
    "french-b": ["lang2020"],
    "french-ab": ["lang2020"],
}


def normalize_era(era: str | None) -> str:
    """Normalize empty era strings to 'noera' so liveEras matching stays consistent."""
    cleaned = (era or "").strip()
    return cleaned if cleaned else "noera"


def main() -> None:
    if not SOURCE_MANIFEST.exists():
        raise FileNotFoundError(f"Missing source manifest: {SOURCE_MANIFEST}")

    OUT_SUBJECTS_DIR.mkdir(parents=True, exist_ok=True)
    for stale in OUT_SUBJECTS_DIR.glob("*.json"):
        stale.unlink()

    with SOURCE_MANIFEST.open("r", encoding="utf-8") as f:
        src_manifest: dict[str, Any] = json.load(f)

    out_subjects: list[dict[str, Any]] = []
    total_questions = 0
    total_bytes = 0
    max_file_bytes = 0
    max_file_name = ""

    for subj in src_manifest.get("subjects", []):
        subj_id: str = subj["id"]
        out_chunks: list[dict[str, Any]] = []
        distinct_eras: list[str] = []

        for chunk_ref in subj.get("chunks", []):
            src_chunk_path = SOURCE_SITE_DIR / chunk_ref["file"]
            if not src_chunk_path.exists():
                raise FileNotFoundError(f"Missing source chunk: {src_chunk_path}")

            with src_chunk_path.open("r", encoding="utf-8") as cf:
                chunk_data: dict[str, Any] = json.load(cf)

            era_val = normalize_era(chunk_data.get("era") or chunk_ref.get("era"))
            if era_val not in distinct_eras:
                distinct_eras.append(era_val)

            chunk_data["era"] = era_val
            for q in chunk_data.get("questions", []):
                q["era"] = normalize_era(q.get("era"))

            basename = os.path.basename(chunk_ref["file"])
            out_chunk_path = OUT_SUBJECTS_DIR / basename
            encoded = json.dumps(chunk_data, ensure_ascii=False, separators=(",", ":")).encode("utf-8")

            if len(encoded) >= MAX_CHUNK_BYTES:
                raise RuntimeError(
                    f"Chunk {basename} exceeds 25 MiB limit ({len(encoded)} bytes)"
                )

            out_chunk_path.write_bytes(encoded)
            byte_size = len(encoded)
            total_bytes += byte_size
            if byte_size > max_file_bytes:
                max_file_bytes = byte_size
                max_file_name = f"data/subjects/{basename}"

            out_chunks.append(
                {
                    "file": f"data/subjects/{basename}",
                    "questions": len(chunk_data.get("questions", [])),
                    "era": era_val,
                    "paper": str(chunk_ref.get("paper", chunk_data.get("paper", ""))),
                    "bytes": byte_size,
                }
            )

        live_eras = LIVE_ERAS.get(subj_id)
        if live_eras is None:
            live_eras = distinct_eras if distinct_eras else ["noera"]

        q_count = int(subj.get("questions", sum(c["questions"] for c in out_chunks)))
        total_questions += q_count

        out_subjects.append(
            {
                "id": subj_id,
                "name": subj["name"],
                "levels": subj.get("levels", ["SL", "HL"]),
                "questions": q_count,
                "liveEras": live_eras,
                "topics": subj.get("topics", []),
                "chunks": out_chunks,
            }
        )

    out_manifest = {
        "version": int(src_manifest.get("version", 2)),
        "generatedAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "subjects": out_subjects,
    }
    manifest_bytes = json.dumps(out_manifest, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    OUT_MANIFEST.write_bytes(manifest_bytes)
    total_bytes += len(manifest_bytes)

    print(
        f"[build_question_data] subjects={len(out_subjects)} "
        f"questions={total_questions} total_bytes={total_bytes:,} "
        f"max_chunk={max_file_bytes:,} ({max_file_name})"
    )


if __name__ == "__main__":
    main()
