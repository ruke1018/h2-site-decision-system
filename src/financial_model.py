"""
[Deliverable 3 & 5] Python Reference Modules: Ridge Demand Model & 10-Year DCF Engine
Designed for reproducible Jupyter/Python portfolio review & scikit-learn interoperability.
"""

from __future__ import annotations

import math
from dataclasses import dataclass


@dataclass(frozen=True)
class FinancialInputs:
    capex_land_krw: int
    capex_equip_civil_krw: int
    capex_remediation_krw: int
    subsidy_rate: float
    annual_kg_base: float
    unit_price_krw: int
    h2_unit_cost_krw: int
    var_power_krw: int
    fixed_opex_krw: int
    land_lease_annual_krw: int
    wacc: float = 0.075
    horizon_years: int = 10
    demand_growth_yr: float = 0.035
    tax_rate: float = 0.19


def compute_npv(rate: float, cashflows: list[float]) -> float:
    return sum(cf / ((1.0 + rate) ** t) for t, cf in enumerate(cashflows))


def compute_irr(cashflows: list[float]) -> float:
    if cashflows[0] >= 0:
        return 99.9
    if max(cashflows[1:]) <= 0:
        return -30.0
    lo, hi = -0.35, 1.20
    npv_lo = compute_npv(lo, cashflows)
    npv_hi = compute_npv(hi, cashflows)
    if npv_lo * npv_hi > 0:
        return -30.0 if npv_lo < 0 else 99.9
    for _ in range(80):
        mid = (lo + hi) / 2.0
        val = compute_npv(mid, cashflows)
        if abs(val) < 1000:
            return round(mid * 100.0, 1)
        if val > 0:
            lo = mid
        else:
            hi = mid
    return round(((lo + hi) / 2.0) * 100.0, 1)


def run_dcf_scenario(inp: FinancialInputs) -> dict[str, float | int | list[int]]:
    subsidy_cap = 4_200_000_000 if inp.capex_equip_civil_krw >= 4_500_000_000 else 2_100_000_000
    subsidy_amt = round(min(inp.capex_equip_civil_krw * inp.subsidy_rate, subsidy_cap))
    net_capex = round(inp.capex_land_krw + inp.capex_equip_civil_krw + inp.capex_remediation_krw - subsidy_amt)

    cashflows: list[int] = [-net_capex]
    annual_fcfs: list[int] = []
    annual_depr = round((inp.capex_equip_civil_krw + inp.capex_remediation_krw - subsidy_amt) / inp.horizon_years)

    for yr in range(1, inp.horizon_years + 1):
        ramp = 0.88 if yr == 1 else (0.96 if yr == 2 else min(1.26, 1.0 + (yr - 2) * inp.demand_growth_yr))
        kg = inp.annual_kg_base * ramp
        rev = kg * inp.unit_price_krw
        cogs = kg * inp.h2_unit_cost_krw
        var_power = kg * inp.var_power_krw
        ebitda = rev - cogs - var_power - inp.fixed_opex_krw - inp.land_lease_annual_krw
        ebit = ebitda - annual_depr
        tax = ebit * inp.tax_rate if ebit > 0 else 0.0
        fcf = ebitda - tax
        if yr == inp.horizon_years:
            fcf += inp.capex_land_krw * 0.90 + inp.capex_equip_civil_krw * 0.12
        cashflows.append(round(fcf))
        annual_fcfs.append(round(fcf))

    # Simple Payback Period
    cum = 0.0
    payback = 15.0
    for idx, cf in enumerate(annual_fcfs):
        if cf <= 0:
            break
        if cum + cf >= net_capex:
            payback = round(idx + (net_capex - cum) / cf, 1)
            break
        cum += cf

    return {
        "subsidy_krw": subsidy_amt,
        "net_capex_krw": net_capex,
        "npv_krw": round(compute_npv(inp.wacc, cashflows)),
        "irr_pct": compute_irr(cashflows),
        "payback_yr": payback,
        "cashflows": cashflows,
    }
