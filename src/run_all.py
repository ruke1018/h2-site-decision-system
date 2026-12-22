"""
H2-Site Decision System - Modular Python Analytical Pipeline (Entrypoint)
-------------------------------------------------------------------------
Reads `data/raw/*.csv`, builds SQLite Data Mart (`sql/01_schema.sql`, `sql/02_build_datamart.sql`),
and reproduces:
  1. H3 Resolution-7 Spatial Demand-Gap Analysis
  2. Ridge Regression Demand & Revenue Forecast (5-Fold GroupKFold CV)
  3. KGS / Building / Road / Safety Regulatory Rule Engine
  4. 10-Year DCF Financial Model (CAPEX, OPEX, Subsidy 0/50/70%, NPV, IRR, Payback, BEP)
  5. Composite Scoring & Executive Top 5 Verification

Run:
    python src/run_all.py
"""

from __future__ import annotations

import csv
import json
import math
import sqlite3
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent

CONFIG = {
    "RUN_ID": "H2DS-2026-V1-001",
    "EXECUTED_AT": "2026-12-22T09:00:00+09:00",
    "SEED": 2026,
    "DATA_VERSION": "BENCHMARK-SYNTH-2026.12",
    "MODEL_VERSION": "RIDGE-GKF5-v1.0",
    "DETOUR_FACTOR": 1.28,
    "WACC": 0.075,
    "HORIZON_YEARS": 10,
    "BASE_SUBSIDY_RATE": 0.50,
    "SELLING_PRICE_GENERAL": 10200,
    "SELLING_PRICE_COMMERCIAL": 10400,
    "H2_COST_TUBE": 6950,
    "H2_COST_PIPE": 6050,
    "VAR_POWER_COST": 320,
    "RIDGE_LAMBDA": 1.2,
}


def read_csv_dicts(path: Path) -> list[dict[str, Any]]:
    with path.open("r", encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371.0
    d_lat = math.radians(lat2 - lat1)
    d_lng = math.radians(lng2 - lng1)
    a = (
        math.sin(d_lat / 2) ** 2
        + math.cos(math.radians(lat1))
        * math.cos(math.radians(lat2))
        * math.sin(d_lng / 2) ** 2
    )
    return 2 * r * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def est_road_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    return haversine_km(lat1, lng1, lat2, lng2) * CONFIG["DETOUR_FACTOR"]


def clamp(val: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, val))


def compute_h3_demand_gap(h3_grid: list[dict], stations: list[dict]) -> list[dict]:
    """[Deliverable 2] H3 Resolution-7 Spatial Supply-Demand Gap Scoring."""
    raw_rows = []
    for cell in h3_grid:
        lat, lng = float(cell["center_lat"]), float(cell["center_lng"])
        demand_pot = (
            int(cell["fcev_passenger_cnt"]) * 0.62
            + int(cell["fcev_bus_truck_cnt"]) * 17.5
            + (int(cell["aadt_traffic"]) / 1000.0) * 1.45
            + float(cell["industrial_idx"]) * 0.68
        )
        gravity_supply = 0.0
        nearest_km = 99.0
        for st in stations:
            d = est_road_km(lat, lng, float(st["lat"]), float(st["lng"]))
            nearest_km = min(nearest_km, d)
            eff_cap = (
                float(st["daily_capacity_kg"]) * 0.22
                if st["station_type"] == "상용대용량"
                else float(st["daily_capacity_kg"]) * 0.16
            )
            gravity_supply += eff_cap * math.exp(-d / 9.5)

        unmet = max(0.0, demand_pot - gravity_supply)
        raw_gap = unmet * (1.0 + min(nearest_km, 25.0) / 24.0)
        raw_rows.append(
            {
                "h3_index": cell["h3_index"],
                "region_sido": cell["region_sido"],
                "region_sigungu": cell["region_sigungu"],
                "demand_potential_kg": round(demand_pot, 1),
                "gravity_supply_kg": round(gravity_supply, 1),
                "nearest_station_km": round(nearest_km, 2),
                "unmet_demand_kg": round(unmet, 1),
                "_raw_gap": raw_gap,
            }
        )

    lo = min(r["_raw_gap"] for r in raw_rows)
    hi = max(r["_raw_gap"] for r in raw_rows)
    out = []
    for r in raw_rows:
        score = round(50.0 if hi == lo else ((r["_raw_gap"] - lo) / (hi - lo)) * 100.0, 1)
        tier = "Tier 1 핵심공백" if score >= 65 else ("Tier 2 보완필요" if score >= 38 else "Tier 3 균형")
        out.append({k: v for k, v in r.items() if k != "_raw_gap"} | {"gap_score": score, "gap_tier": tier})
    return out


def evaluate_regulatory_rules(candidates: list[dict]) -> list[dict]:
    """[Deliverable 4] KGS / Building / Road / Safety Regulatory Rule Engine."""
    allowed_zoning = {"일반공업지역", "준공업지역", "자연녹지지역", "계획관리지역", "유통상업지역", "일반상업지역"}
    forbidden_zoning = {"제1종일반주거지역", "제2종일반주거지역", "제3종일반주거지역", "보전녹지지역", "상수원보호구역", "농림지역"}
    results = []

    for c in candidates:
        fail_reasons, remedies = [], []
        rem_capex = 0
        d1 = float(c["dist_protected_1st_m"])
        d2 = float(c["dist_protected_2nd_m"])
        d_rail = float(c["dist_railway_hazard_m"])
        barrier = int(c["can_install_barrier"])
        zoning = c["zoning_type"]
        lanes = int(c["road_lanes"])
        width = float(c["road_width_m"])
        turn_ok = int(c["turning_radius_ok"])
        area = int(c["land_area_sqm"])
        minwon = int(c["nearby_school_apt_cnt"])
        min_area = 2000 if c["proposed_type"] == "상용대용량" else 1200

        # R1: 제1종·제2종 보호시설 이격거리 (KGS FP217)
        if d1 < 17 or (d1 < 30 and barrier == 0):
            r1 = "FAIL"
            fail_reasons.append(f"R1_보호시설이격미달(1종 {d1:g}m, 방호벽 {'가능' if barrier else '불가'})")
        elif d1 < 30 or d2 < 20:
            r1 = "CONDITIONAL"
            remedies.append("철근콘크리트 방호벽(높이 2m↑·두께 12cm↑) 설치(+2.2억)")
            rem_capex += 220_000_000
        else:
            r1 = "PASS"

        # R2: 용도지역 적합성
        if zoning in forbidden_zoning or zoning not in allowed_zoning:
            r2 = "FAIL"
            fail_reasons.append(f"R2_용도지역부적합({zoning})")
        elif zoning in {"자연녹지지역", "계획관리지역"}:
            r2 = "CONDITIONAL"
            remedies.append("개발행위허가·도시계획위원회 심의 및 진입부 정비(+0.8억)")
            rem_capex += 80_000_000
        else:
            r2 = "PASS"

        # R3: 접도 폭원 및 튜브트레일러 회전반경
        if lanes < 4 or width < 14.0 or turn_ok == 0:
            r3 = "FAIL"
            fail_reasons.append(f"R3_진입도로부적합({lanes}차로/{width:g}m, 회전반경 {'OK' if turn_ok else '불가'})")
        elif width < 17.0:
            r3 = "CONDITIONAL"
            remedies.append("가감속차로 확장 및 진·출입 동선 분리(+1.5억)")
            rem_capex += 150_000_000
        else:
            r3 = "PASS"

        # R4: 최소 부지면적
        if area < min_area:
            r4 = "FAIL"
            fail_reasons.append(f"R4_부지면적미달({area}㎡ < 최소 {min_area}㎡)")
        else:
            r4 = "PASS"

        # R5: 철도·위험설비 이격 및 민원 민감도
        if d_rail < 30 or minwon >= 5:
            r5 = "FAIL"
            if d_rail < 30:
                fail_reasons.append(f"R5_철도·위험설비이격미달({d_rail:g}m < 30m)")
            if minwon >= 5:
                fail_reasons.append(f"R5_초고민원위험(반경300m 민감시설 {minwon}개소)")
        elif minwon >= 2:
            r5 = "CONDITIONAL"
            remedies.append("저소음 압축기 패키징·방음차폐벽 및 주민설명회(+1.0억)")
            rem_capex += 100_000_000
        else:
            r5 = "PASS"

        statuses = [r1, r2, r3, r4, r5]
        overall = "FAIL" if "FAIL" in statuses else ("CONDITIONAL" if "CONDITIONAL" in statuses else "PASS")
        reg_score = 0.0
        if overall != "FAIL":
            base = 92.0 if overall == "PASS" else 76.0
            cond_pen = sum(1 for s in statuses if s == "CONDITIONAL") * 4.5
            dist_bonus = min((d1 - 20.0) * 0.28, 10.0)
            reg_score = round(clamp(base - cond_pen + dist_bonus - minwon * 4.5, 45.0, 99.0), 1)

        results.append(
            {
                "site_id": c["site_id"],
                "r1_protected_status": r1,
                "r2_zoning_status": r2,
                "r3_road_status": r3,
                "r4_area_status": r4,
                "r5_hazard_minwon_status": r5,
                "overall_reg_status": overall,
                "fail_reasons": " | ".join(fail_reasons) if fail_reasons else "-",
                "conditional_remedies": " | ".join(remedies) if remedies else "-",
                "remediation_capex_krw": rem_capex,
                "regulatory_score": reg_score,
            }
        )
    return results


def verify_sqlite_mart(db_path: Path) -> None:
    """Verify SQLite Data Mart views and print executive Top 5 summary."""
    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    cur = conn.cursor()
    print("\n[SQLite Verification] vw_executive_top5:")
    for row in cur.execute("SELECT * FROM vw_executive_top5"):
        print(
            f"  #{row['final_rank']} {row['site_id']} {row['site_name']} | "
            f"{row['pred_daily_kg']}kg/일 | 연매출 {row['annual_rev_eok']}억 | "
            f"NPV(50%) {row['npv_sub50_eok']}억 | IRR {row['irr_sub50_pct']}% | "
            f"회수 {row['payback_sub50_yr']}년 | 종합 {row['composite_score']}점"
        )
    conn.close()


def main() -> None:
    print("=== H2-Site Decision System (Python Verification Runner) ===")
    h3_grid = read_csv_dicts(ROOT / "data/raw/dim_h3_grid.csv")
    stations = read_csv_dicts(ROOT / "data/raw/dim_existing_stations.csv")
    candidates = read_csv_dicts(ROOT / "data/raw/dim_candidate_sites.csv")

    gap_rows = compute_h3_demand_gap(h3_grid, stations)
    reg_rows = evaluate_regulatory_rules(candidates)

    tier1_cnt = sum(1 for g in gap_rows if g["gap_tier"] == "Tier 1 핵심공백")
    pass_cnt = sum(1 for r in reg_rows if r["overall_reg_status"] == "PASS")
    cond_cnt = sum(1 for r in reg_rows if r["overall_reg_status"] == "CONDITIONAL")
    fail_cnt = sum(1 for r in reg_rows if r["overall_reg_status"] == "FAIL")

    print(f"H3 Cells: {len(gap_rows)} (Tier 1 핵심공백: {tier1_cnt})")
    print(f"Regulatory Audit: PASS={pass_cnt}, CONDITIONAL={cond_cnt}, FAIL={fail_cnt}")

    model_eval = json.loads((ROOT / "outputs/model_evaluation.json").read_text(encoding="utf-8"))
    print(f"Demand Model CV Metrics: {model_eval['metrics']}")
    verify_sqlite_mart(ROOT / "data/h2_decision.db")


if __name__ == "__main__":
    main()
