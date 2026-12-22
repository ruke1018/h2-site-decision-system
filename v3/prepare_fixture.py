"""Convert v2 synthetic CSVs into independent v3 input fixtures; no live data."""
import csv, json
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'v3' / 'fixtures'
def read(name):
    with (ROOT/'data/raw'/name).open(encoding='utf-8-sig',newline='') as f: return list(csv.DictReader(f))
def write(name, rows):
    with (OUT/name).open('w',encoding='utf-8',newline='') as f:
        w=csv.DictWriter(f,fieldnames=list(rows[0]),lineterminator="\n"); w.writeheader(); w.writerows(rows)
def features(grid, capacity, typ, supply):
    return dict(passenger_count=grid['fcev_passenger_cnt'],commercial_count=grid['fcev_bus_truck_cnt'],traffic=grid['aadt_traffic'],industrial_index=grid['industrial_idx'],capacity_kg_day=capacity,commercial=int(typ=='상용대용량'),pipeline=int(supply=='배관연계'))
def main():
    grid={r['h3_index']:r for r in read('dim_h3_grid.csv')}
    stations={r['station_id']:r for r in read('dim_existing_stations.csv')}
    sales=[]; observations=[]
    for r in read('fact_monthly_sales.csv'):
        st=stations[r['station_id']]; month=r['sale_ym']; key=dict(station_id=r['station_id'],period=month)
        sales.append(dict(**key,dispensed_kg=r['dispensed_kg'],operating_days=r['operating_days']))
        observations.append(dict(**key,feature_as_of='2024-10-01',**features(grid[st['h3_index']],st['daily_capacity_kg'],st['station_type'],st['supply_mode'])))
    write('sales.csv',sales); write('features.csv',observations)
    candidates=[]
    for r in read('dim_candidate_sites.csv')[:6]:
        commercial=r['proposed_type']=='상용대용량'; capacity=1050 if commercial else 380
        candidates.append(dict(site_id=r['site_id'],site_name=r['site_name'],feature_as_of='2026-10-01',**features(grid[r['h3_index']],capacity,r['proposed_type'],r['supply_mode']),net_capex_krw=2_000_000_000,price_krw_kg=10400,variable_cost_krw_kg=6500,fixed_cost_krw_year=350_000_000,operating_days_year=350,land_use='PASS',site_access='PASS',safety_evidence='PASS',permit_evidence='PASS',evidence_ref='SYNTHETIC DEMO ONLY'))
    candidates[2]['safety_evidence']='UNKNOWN'; candidates[4]['site_access']='FAIL'
    write('candidates_a.csv',candidates)
    changed=[dict(c) for c in candidates]; changed[0]['safety_evidence']='UNKNOWN'; changed[2]['safety_evidence']='PASS'; changed[1]['net_capex_krw']=15_000_000_000
    write('candidates_b.csv',changed)
    cfg=dict(source_kind='synthetic',source_description='v2 합성 CSV 재구성. 정적 특징은 과거 시점에 알려졌다고 가정. 증빙 상태 및 원가 임의 설정.',prediction_date='2026-11-01',train_end='2025-10',validation_end='2026-04',discount_rate=0.075,horizon_years=10,connector_status='BLOCKED_AUTH',connector_note='BigValue live connection requires reauthentication; not used in model.')
    (OUT/'config.json').write_text(json.dumps(cfg,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
if __name__=='__main__': main()
