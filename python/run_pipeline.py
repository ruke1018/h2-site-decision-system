#!/usr/bin/env python3
"""Rebuild an isolated SQLite decision mart from repository CSV assets.

Run: python python/run_pipeline.py
The existing data/h2_decision.db is intentionally never overwritten.
"""
from __future__ import annotations
import argparse
import csv
import json
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RAW_TABLES = {
    "dim_h3_grid.csv": "dim_h3_grid",
    "dim_existing_stations.csv": "dim_existing_stations",
    "dim_candidate_sites.csv": "dim_candidate_sites",
    "fact_monthly_sales.csv": "fact_monthly_sales",
}
MART_TABLES = {
    "mart_h3_demand_gap.csv": "mart_h3_demand_gap",
    "mart_candidate_forecasts.csv": "mart_candidate_forecasts",
    "mart_regulatory_audit.csv": "mart_regulatory_audit",
    "mart_financial_feasibility.csv": "mart_financial_feasibility",
    "mart_site_decision.csv": "mart_site_decision",
}
EXPECTED_ROWS = {
    "dim_h3_grid": 168, "dim_existing_stations": 24,
    "fact_monthly_sales": 576, "dim_candidate_sites": 30,
    "mart_h3_demand_gap": 168, "mart_candidate_forecasts": 30,
    "mart_regulatory_audit": 30, "mart_financial_feasibility": 30,
    "mart_site_decision": 30,
}

def read_csv(path: Path):
    if not path.is_file():
        raise FileNotFoundError(f"Required dataset not found: {path}")
    with path.open("r", encoding="utf-8-sig", newline="") as stream:
        reader = csv.DictReader(stream)
        if not reader.fieldnames:
            raise ValueError(f"CSV has no header: {path}")
        rows = [{k: (v if v != "" else None) for k, v in row.items()} for row in reader]
        return list(reader.fieldnames), rows

def insert_csv(conn: sqlite3.Connection, table: str, path: Path) -> int:
    columns, rows = read_csv(path)
    quoted = ", ".join('"' + c.replace('"', '""') + '"' for c in columns)
    placeholders = ", ".join("?" for _ in columns)
    conn.executemany(f'INSERT INTO "{table}" ({quoted}) VALUES ({placeholders})',
                     [tuple(row[c] for c in columns) for row in rows])
    return len(rows)

def load_group(conn, mapping, folder):
    counts = {}
    for filename, table in mapping.items():
        counts[table] = insert_csv(conn, table, folder / filename)
    return counts

def validate(conn, counts):
    failures = []
    for table, expected in EXPECTED_ROWS.items():
        actual = counts.get(table, 0)
        if actual != expected:
            failures.append(f"{table}: expected {expected}, got {actual}")
    fk_errors = conn.execute("PRAGMA foreign_key_check").fetchall()
    if fk_errors:
        failures.append(f"foreign key violations: {len(fk_errors)}")
    top5 = conn.execute("SELECT COUNT(*) FROM vw_executive_top5").fetchone()[0]
    if top5 != 5:
        failures.append(f"vw_executive_top5 expected 5 rows, got {top5}")
    ranks = [r[0] for r in conn.execute(
        "SELECT final_rank FROM vw_executive_top5 ORDER BY final_rank")]
    if ranks != [1, 2, 3, 4, 5]:
        failures.append(f"Top 5 ranks are not continuous: {ranks}")
    return {
        "status": "failed" if failures else "passed",
        "row_counts": counts,
        "foreign_key_violations": len(fk_errors),
        "executive_top5_rows": top5,
        "failures": failures,
    }

def build(output: Path):
    output.parent.mkdir(parents=True, exist_ok=True)
    if output.exists():
        output.unlink()
    conn = sqlite3.connect(output)
    try:
        conn.execute("PRAGMA foreign_keys = ON")
        conn.executescript((ROOT / "sql/01_schema.sql").read_text(encoding="utf-8"))
        counts = load_group(conn, RAW_TABLES, ROOT / "data/raw")
        counts.update(load_group(conn, MART_TABLES, ROOT / "data/mart"))
        conn.execute(
            """INSERT INTO meta_pipeline_runs
            (run_id, executed_at, seed, data_version, model_version,
             detour_factor, wacc_rate, base_subsidy_rate, data_disclaimer)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            ("PYTHON-REBUILD-2027-01", datetime.now(timezone.utc).isoformat(),
             2026, "BENCHMARK-SYNTH-2026.12", "RIDGE-GKF5-v1.0",
             1.28, 0.075, 0.50,
             "Synthetic benchmark data; not observed commercial operating data."),
        )
        conn.executescript((ROOT / "sql/02_build_datamart.sql").read_text(encoding="utf-8"))
        conn.commit()
        report = validate(conn, counts)
        report["database"] = str(output.relative_to(ROOT))
        report["integrity_check"] = conn.execute("PRAGMA integrity_check").fetchone()[0]
        if report["integrity_check"] != "ok":
            report["status"] = "failed"
            report["failures"].append("SQLite integrity_check did not return ok")
        return report
    finally:
        conn.close()

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path,
        default=ROOT / "data/processed/h2_decision_python.db")
    args = parser.parse_args()
    output = args.output if args.output.is_absolute() else ROOT / args.output
    try:
        report = build(output)
    except Exception as exc:
        print(json.dumps({"status": "failed", "error": str(exc)}, ensure_ascii=False, indent=2))
        return 1
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0 if report["status"] == "passed" else 1

if __name__ == "__main__":
    raise SystemExit(main())
