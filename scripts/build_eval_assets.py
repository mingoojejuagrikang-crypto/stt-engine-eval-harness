#!/usr/bin/env python3
from __future__ import annotations

import hashlib
import json
import math
import re
import statistics
import zipfile
from collections import Counter, defaultdict
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from openpyxl import load_workbook


ROOT = Path(__file__).resolve().parents[1]
GENERATED_DIR = ROOT / "src" / "generated"

WORKBOOK_PATH = Path(
    "/Users/kangmingoo/Downloads/2025_노지감귤 생육데이터.xlsx"
)
LEGACY_ZIPS = [
    Path("/Users/kangmingoo/Downloads/voice-logs-2026-04-17 2.zip"),
    Path("/Users/kangmingoo/Downloads/voice-logs-2026-04-17 4.zip"),
    Path("/Users/kangmingoo/Downloads/voice-logs-2026-04-20 2.zip"),
    Path("/Users/kangmingoo/Downloads/voice-logs-2026-04-20.zip"),
    Path("/Users/kangmingoo/Downloads/voice-logs-2026-04-21 2.zip"),
    Path("/Users/kangmingoo/Downloads/voice-logs-2026-04-21.zip"),
]

LEGACY_FIELD_TO_CANONICAL = {
    "treeNo": "treeNo",
    "fruitNo": "fruitNo",
    "width": "width",
    "height": "height",
    "remark": "remark",
    "acidContent": "acidContentLegacy",
}

DIRECT_FIELDS = [
    {
        "key": "treeNo",
        "label": "조사나무",
        "sheets": ["비대조사", "품질조사"],
        "kind": "integer",
        "direct": True,
    },
    {
        "key": "fruitNo",
        "label": "조사과실",
        "sheets": ["비대조사", "품질조사"],
        "kind": "integer",
        "direct": True,
    },
    {
        "key": "width",
        "label": "횡경",
        "sheets": ["비대조사", "품질조사"],
        "kind": "decimal",
        "direct": True,
    },
    {
        "key": "height",
        "label": "종경",
        "sheets": ["비대조사", "품질조사"],
        "kind": "decimal",
        "direct": True,
    },
    {
        "key": "fruitWeight",
        "label": "과중",
        "sheets": ["품질조사"],
        "kind": "decimal",
        "direct": True,
    },
    {
        "key": "peelWeight",
        "label": "과피중",
        "sheets": ["품질조사"],
        "kind": "decimal",
        "direct": True,
    },
    {
        "key": "peelThicknessX4",
        "label": "과피두께x4",
        "sheets": ["품질조사"],
        "kind": "decimal",
        "direct": True,
    },
    {
        "key": "brix",
        "label": "당도",
        "sheets": ["품질조사"],
        "kind": "decimal",
        "direct": True,
    },
    {
        "key": "titration",
        "label": "적정",
        "sheets": ["품질조사"],
        "kind": "decimal",
        "direct": True,
    },
    {
        "key": "coloration",
        "label": "착색",
        "sheets": ["품질조사"],
        "kind": "decimal",
        "direct": True,
    },
    {
        "key": "nondestructive",
        "label": "비파괴",
        "sheets": ["품질조사"],
        "kind": "decimal",
        "direct": True,
    },
    {
        "key": "remark",
        "label": "비고",
        "sheets": ["비대조사", "품질조사"],
        "kind": "text",
        "direct": True,
    },
]

REFERENCE_FIELDS = [
    {"key": "peelThickness", "label": "과피두께", "kind": "decimal"},
    {"key": "acidContent", "label": "산함량", "kind": "decimal"},
    {"key": "sugarAcidRatio", "label": "당산도", "kind": "decimal"},
]

MANUAL_FIELD_ALIASES = {
    "treeNo": ["조사 나무", "나무 위", "나무 이", "나무 일", "나무 삼"],
    "fruitNo": ["조사 과실", "거실", "과실 오", "과실 일", "과실 사"],
    "width": ["횡 경", "변경", "변경이", "형경", "행경"],
    "height": ["종 경", "존경", "존경이", "동경", "정경"],
    "fruitWeight": ["과 중"],
    "peelWeight": ["과피 중"],
    "peelThicknessX4": ["과피 두께 엑스포", "과피 두께 사배", "과피 두께 네 배"],
    "brix": ["당 도"],
    "titration": ["적 정"],
    "coloration": ["착 색"],
    "nondestructive": ["비 파괴"],
    "remark": ["비 고"],
}

MANUAL_REMARK_CASES = [
    "비고 조기 착색",
    "비고 수확 전 낙과 있음",
    "비고 열과 한 개",
]

VALUE_ALIAS_SPEC = {
    "digitWords": {
        "0": ["공", "영", "빵"],
        "1": ["일", "한", "하나"],
        "2": ["이", "두", "둘"],
        "3": ["삼", "세", "셋"],
        "4": ["사", "네", "넷"],
        "5": ["오", "다섯"],
        "6": ["육", "유", "여섯"],
        "7": ["칠", "일곱"],
        "8": ["팔", "여덟"],
        "9": ["구", "아홉"],
    },
    "pointWords": ["점", "쩜", "소수점"],
    "signWords": {
        "positive": ["플러스"],
        "negative": ["마이너스", "음수"],
    },
    "unitWords": {
        "10": ["십"],
        "100": ["백"],
        "1000": ["천"],
    },
}


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def ensure_generated_dir() -> None:
    GENERATED_DIR.mkdir(parents=True, exist_ok=True)


def read_workbook_rows() -> tuple[dict[str, list[dict[str, Any]]], dict[str, Any]]:
    workbook = load_workbook(WORKBOOK_PATH, data_only=True)
    rows_by_sheet: dict[str, list[dict[str, Any]]] = {}
    workbook_summary: dict[str, Any] = {
        "path": str(WORKBOOK_PATH),
        "sheets": [],
    }

    for sheet in workbook.worksheets:
        headers = [cell.value for cell in next(sheet.iter_rows(min_row=1, max_row=1))]
        clean_headers = [header for header in headers if header is not None]
        row_dicts: list[dict[str, Any]] = []
        for row in sheet.iter_rows(min_row=2, values_only=True):
            row_dict = {}
            for index, header in enumerate(headers):
                if header is None:
                    continue
                row_dict[str(header)] = row[index]
            row_dicts.append(row_dict)

        rows_by_sheet[sheet.title] = row_dicts
        workbook_summary["sheets"].append(
            {
                "title": sheet.title,
                "rowCount": max(sheet.max_row - 1, 0),
                "headers": clean_headers,
            }
        )

    return rows_by_sheet, workbook_summary


def numeric_series(rows_by_sheet: dict[str, list[dict[str, Any]]], label: str, sheets: list[str]) -> list[float]:
    values: list[float] = []
    for sheet_name in sheets:
        for row in rows_by_sheet.get(sheet_name, []):
            value = row.get(label)
            if isinstance(value, (int, float)) and not math.isnan(value):
                values.append(float(value))
    return sorted(values)


def text_series(rows_by_sheet: dict[str, list[dict[str, Any]]], label: str, sheets: list[str]) -> list[str]:
    values: list[str] = []
    for sheet_name in sheets:
        for row in rows_by_sheet.get(sheet_name, []):
            value = row.get(label)
            if isinstance(value, str) and value.strip():
                values.append(value.strip())
    return values


def quantile(values: list[float], ratio: float) -> float:
    if not values:
        raise ValueError("quantile called with empty list")
    if len(values) == 1:
        return values[0]
    position = (len(values) - 1) * ratio
    lower = math.floor(position)
    upper = math.ceil(position)
    if lower == upper:
        return values[lower]
    weight = position - lower
    return values[lower] * (1 - weight) + values[upper] * weight


def format_numeric(value: float, kind: str) -> int | float:
    if kind == "integer":
        return int(round(value))
    return round(value, 2)


def format_numeric_text(value: int | float, kind: str) -> str:
    if kind == "integer":
        return str(int(value))
    text = f"{float(value):.2f}".rstrip("0").rstrip(".")
    return text


def canonical_message(field_name: str, expected_value: Any) -> str:
    if expected_value in (None, ""):
        return field_name
    return f"{field_name} {expected_value}"


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def normalize_spaces(text: str) -> str:
    return re.sub(r"\s+", " ", text.strip())


def load_legacy_logs() -> tuple[list[dict[str, Any]], dict[str, Any]]:
    archive_hashes: set[str] = set()
    unique_logs: dict[str, dict[str, Any]] = {}
    duplicate_archives = 0
    duplicate_logs = 0
    archive_details: list[dict[str, Any]] = []

    for archive_path in LEGACY_ZIPS:
        digest = sha256(archive_path)
        if digest in archive_hashes:
            duplicate_archives += 1
            continue
        archive_hashes.add(digest)

        with zipfile.ZipFile(archive_path) as zf:
            payload = json.loads(zf.read("voice-logs.json").decode("utf-8"))
            logs = payload.get("logs", [])
            archive_details.append(
                {
                    "archive": archive_path.name,
                    "digest": digest,
                    "logCount": len(logs),
                    "exportedAt": payload.get("exportedAt"),
                }
            )
            for log in logs:
                log_id = log.get("id")
                if not log_id:
                    continue
                if log_id in unique_logs:
                    duplicate_logs += 1
                    continue
                unique_logs[log_id] = log

    logs = list(unique_logs.values())
    logs.sort(key=lambda item: item.get("ts", ""))
    summary = {
        "archivesProvided": len(LEGACY_ZIPS),
        "duplicateArchivesRemoved": duplicate_archives,
        "duplicateLogsRemoved": duplicate_logs,
        "uniqueLogCount": len(logs),
        "archiveDetails": archive_details,
    }
    return logs, summary


def to_canonical_field(field: str | None) -> str | None:
    if not field:
        return None
    return LEGACY_FIELD_TO_CANONICAL.get(field, field)


def parse_value_to_text(value: Any) -> str:
    if value is None:
        return ""
    text = str(value).strip()
    if text.endswith(".0"):
        text = text[:-2]
    return text


def phrase_key(text: str) -> str:
    return normalize_spaces(text).replace(",", "")


def phrase_contains_digit(text: str) -> bool:
    return bool(re.search(r"[\d공영빵일이삼사오육유칠팔구백천점쩜]", text))


def build_legacy_bootstrap(logs: list[dict[str, Any]]) -> tuple[dict[str, list[str]], list[dict[str, Any]], dict[str, Any]]:
    alias_counter: dict[str, Counter[str]] = defaultdict(Counter)
    phrase_counter: dict[tuple[str, str, str], int] = defaultdict(int)
    field_counts: Counter[str] = Counter()
    corrected_counts: Counter[str] = Counter()

    for log in logs:
        raw_text = normalize_spaces(str(log.get("rawText", "")))
        parse = log.get("parse") or {}
        field_key = to_canonical_field(parse.get("field"))
        value_text = parse_value_to_text(parse.get("value"))
        status = log.get("status", "unknown")
        if field_key:
            field_counts[field_key] += 1
        if not raw_text or not field_key:
            continue

        canonical_label = next((field["label"] for field in DIRECT_FIELDS if field["key"] == field_key), field_key)
        alias_counter[field_key][raw_text] += 1

        if status in {"accepted", "corrected"}:
            phrase_counter[(field_key, raw_text, value_text)] += 1
        if status == "corrected":
            corrected_counts[field_key] += 1

        if raw_text != canonical_label and not raw_text.startswith(canonical_label):
            alias_counter[field_key][raw_text] += 1

    field_aliases: dict[str, list[str]] = {}
    for field in DIRECT_FIELDS:
        field_key = field["key"]
        candidates: list[str] = []
        manual_aliases = MANUAL_FIELD_ALIASES.get(field_key, [])
        for alias in manual_aliases:
            if alias not in candidates and alias != field["label"]:
                candidates.append(alias)

        for alias, _count in alias_counter[field_key].most_common(50):
            if alias == field["label"]:
                continue
            if alias not in candidates:
                candidates.append(alias)
            if len(candidates) >= 20:
                break
        field_aliases[field_key] = candidates[:20]

    phrase_entries: list[dict[str, Any]] = []
    for (field_key, phrase, value_text), count in sorted(
        phrase_counter.items(),
        key=lambda item: (-item[1], item[0][0], item[0][1]),
    ):
        field_label = next((field["label"] for field in DIRECT_FIELDS if field["key"] == field_key), field_key)
        canonical = canonical_message(field_label, value_text)
        if phrase_key(phrase) == phrase_key(canonical):
            continue
        if field_key == "remark":
            continue
        phrase_entries.append(
            {
                "fieldKey": field_key,
                "fieldName": field_label,
                "phrase": phrase,
                "expectedValue": value_text,
                "canonicalUtterance": canonical,
                "source": "legacy_log",
                "count": count,
            }
        )

    deduped_phrase_entries: list[dict[str, Any]] = []
    seen_phrases: set[tuple[str, str]] = set()
    for entry in phrase_entries:
        key = (entry["fieldKey"], phrase_key(entry["phrase"]))
        if key in seen_phrases:
            continue
        seen_phrases.add(key)
        deduped_phrase_entries.append(entry)

    summary = {
        "fieldCounts": dict(field_counts),
        "correctedCounts": dict(corrected_counts),
    }
    return field_aliases, deduped_phrase_entries, summary


def build_field_catalog(rows_by_sheet: dict[str, list[dict[str, Any]]]) -> list[dict[str, Any]]:
    catalog: list[dict[str, Any]] = []
    for field in DIRECT_FIELDS:
        values: list[float] | list[str]
        if field["kind"] == "text":
            values = text_series(rows_by_sheet, field["label"], field["sheets"])
            summary = {
                "count": len(values),
                "examples": values[:5],
            }
        else:
            values = numeric_series(rows_by_sheet, field["label"], field["sheets"])
            summary = {
                "count": len(values),
                "min": round(min(values), 2) if values else None,
                "p25": round(quantile(values, 0.25), 2) if values else None,
                "median": round(statistics.median(values), 2) if values else None,
                "p75": round(quantile(values, 0.75), 2) if values else None,
                "max": round(max(values), 2) if values else None,
            }

        catalog.append(
            {
                **field,
                "summary": summary,
                "legacyFieldKeys": [
                    legacy_key
                    for legacy_key, canonical_key in LEGACY_FIELD_TO_CANONICAL.items()
                    if canonical_key == field["key"]
                ],
            }
        )

    for field in REFERENCE_FIELDS:
        catalog.append(
            {
                **field,
                "direct": False,
                "sheets": ["품질조사"],
                "summary": {
                    "computed": True,
                },
                "legacyFieldKeys": [],
            }
        )

    return catalog


def build_core_numeric_suite(rows_by_sheet: dict[str, list[dict[str, Any]]]) -> list[dict[str, Any]]:
    cases: list[dict[str, Any]] = []
    for field in DIRECT_FIELDS:
        if field["kind"] == "text":
            continue
        values = numeric_series(rows_by_sheet, field["label"], field["sheets"])
        if not values:
            continue

        points = [
            ("low", quantile(values, 0.25)),
            ("median", statistics.median(values)),
            ("high", quantile(values, 0.75)),
        ]

        for bucket, raw_value in points:
            normalized_value = format_numeric(raw_value, field["kind"])
            text_value = format_numeric_text(normalized_value, field["kind"])
            cases.append(
                {
                    "id": f"core_{field['key']}_{bucket}",
                    "category": "core_numeric",
                    "fieldKey": field["key"],
                    "fieldName": field["label"],
                    "canonicalUtterance": canonical_message(field["label"], text_value),
                    "expectedFieldName": field["label"],
                    "expectedValue": normalized_value,
                    "expectedValueText": text_value,
                    "source": "workbook",
                    "meta": {
                        "bucket": bucket,
                        "sheetScope": field["sheets"],
                    },
                }
            )
    return cases


def build_alias_stress_suite(phrase_entries: list[dict[str, Any]]) -> list[dict[str, Any]]:
    chosen: list[dict[str, Any]] = []
    seen_fields: Counter[str] = Counter()
    preferred_patterns = ["width", "height", "fruitNo", "treeNo"]
    sorted_entries = sorted(
        phrase_entries,
        key=lambda item: (
            preferred_patterns.index(item["fieldKey"]) if item["fieldKey"] in preferred_patterns else 99,
            -item["count"],
            item["phrase"],
        ),
    )

    for entry in sorted_entries:
        field_key = entry["fieldKey"]
        if seen_fields[field_key] >= 3:
            continue
        expected_value_text = entry["expectedValue"]
        if not expected_value_text and field_key != "remark":
            continue
        chosen.append(
            {
                "id": f"alias_{len(chosen) + 1}",
                "category": "alias_stress",
                "fieldKey": field_key,
                "fieldName": entry["fieldName"],
                "canonicalUtterance": entry["phrase"],
                "expectedFieldName": entry["fieldName"],
                "expectedValue": float(expected_value_text)
                if re.fullmatch(r"-?\d+(?:\.\d+)?", expected_value_text)
                else expected_value_text,
                "expectedValueText": expected_value_text,
                "source": entry["source"],
                "meta": {
                    "count": entry["count"],
                    "canonicalUtterance": entry["canonicalUtterance"],
                },
            }
        )
        seen_fields[field_key] += 1
        if len(chosen) >= 10:
            break

    return chosen[:10]


def build_remark_suite() -> list[dict[str, Any]]:
    return [
        {
            "id": f"remark_{index + 1}",
            "category": "remark",
            "fieldKey": "remark",
            "fieldName": "비고",
            "canonicalUtterance": utterance,
            "expectedFieldName": "비고",
            "expectedValue": utterance.replace("비고", "", 1).strip(),
            "expectedValueText": utterance.replace("비고", "", 1).strip(),
            "source": "manual_seed",
            "meta": {},
        }
        for index, utterance in enumerate(MANUAL_REMARK_CASES)
    ]


def build_presets(test_cases: list[dict[str, Any]]) -> list[dict[str, Any]]:
    ids_by_key = {case["id"]: case for case in test_cases}
    all_ids = [case["id"] for case in test_cases]

    smoke_ids = [
        "core_treeNo_low",
        "core_fruitNo_median",
        "core_width_median",
        "core_height_median",
        "core_fruitWeight_median",
        "core_titration_median",
        "core_coloration_median",
        "alias_1",
        "alias_4",
        "remark_1",
    ]
    smoke_ids = [case_id for case_id in smoke_ids if case_id in ids_by_key]

    secondary_ids = [
        case["id"]
        for case in test_cases
        if case["category"] == "core_numeric"
        and case["fieldKey"] in {"treeNo", "fruitNo", "width", "height", "fruitWeight", "brix"}
    ][:12]
    secondary_ids += [case["id"] for case in test_cases if case["category"] == "alias_stress"][:6]
    secondary_ids += [case["id"] for case in test_cases if case["category"] == "remark"][:2]

    return [
        {
            "id": "primary_46",
            "label": "Primary Benchmark (46)",
            "description": "iPhone 전체 벤치마크용 46개 케이스",
            "caseIds": all_ids,
        },
        {
            "id": "smoke_10",
            "label": "Compatibility Smoke (10)",
            "description": "설치/마이크/기본 인식 확인용 10개 케이스",
            "caseIds": smoke_ids,
        },
        {
            "id": "secondary_20",
            "label": "Secondary Validation (20)",
            "description": "Android/노트북 축약 검증용 20개 케이스",
            "caseIds": secondary_ids[:20],
        },
    ]


def write_json(name: str, payload: Any) -> None:
    path = GENERATED_DIR / name
    path.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )


def main() -> None:
    ensure_generated_dir()
    rows_by_sheet, workbook_summary = read_workbook_rows()
    legacy_logs, legacy_archive_summary = load_legacy_logs()
    field_aliases, phrase_fallback_entries, legacy_summary = build_legacy_bootstrap(legacy_logs)
    field_catalog = build_field_catalog(rows_by_sheet)

    core_numeric_suite = build_core_numeric_suite(rows_by_sheet)
    alias_stress_suite = build_alias_stress_suite(phrase_fallback_entries)
    remark_suite = build_remark_suite()
    test_cases = core_numeric_suite + alias_stress_suite + remark_suite
    presets = build_presets(test_cases)

    metadata = {
        "generatedAt": now_iso(),
        "workbookPath": str(WORKBOOK_PATH),
        "legacyZipPaths": [str(path) for path in LEGACY_ZIPS],
    }

    write_json(
        "fieldCatalog.json",
        {
            **metadata,
            "fields": field_catalog,
            "workbookSummary": workbook_summary,
        },
    )
    write_json(
        "field_aliases.json",
        {
            **metadata,
            "entries": [
                {
                    "fieldKey": field["key"],
                    "fieldName": field["label"],
                    "aliases": field_aliases.get(field["key"], []),
                }
                for field in DIRECT_FIELDS
            ],
        },
    )
    write_json(
        "value_aliases.json",
        {
            **metadata,
            **VALUE_ALIAS_SPEC,
        },
    )
    write_json(
        "phrase_fallbacks.json",
        {
            **metadata,
            "entries": phrase_fallback_entries[:60],
        },
    )
    write_json(
        "testCases.json",
        {
            **metadata,
            "cases": test_cases,
            "presets": presets,
        },
    )
    write_json(
        "legacyBootstrapSummary.json",
        {
            **metadata,
            "archiveSummary": legacy_archive_summary,
            "logSummary": legacy_summary,
            "samplePhraseFallbacks": phrase_fallback_entries[:20],
        },
    )

    print("Generated evaluation assets:")
    for file_name in [
        "fieldCatalog.json",
        "field_aliases.json",
        "value_aliases.json",
        "phrase_fallbacks.json",
        "testCases.json",
        "legacyBootstrapSummary.json",
    ]:
        print(f" - {GENERATED_DIR / file_name}")


if __name__ == "__main__":
    main()
