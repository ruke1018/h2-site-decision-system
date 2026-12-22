"""H2 v3: auditable, fail-closed analytical workflow; no permit/investment determination."""
from __future__ import annotations
import argparse, csv, hashlib, html, json, math, sqlite3, sys, uuid
from datetime import datetime, date, timezone
from pathlib import Path
import numpy as np
from sklearn.dummy import DummyRegressor
from sklearn.ensemble import RandomForestRegressor
from sklearn.linear_model import Ridge
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

FEATURES=['passenger_count','commercial_count','traffic','industrial_index','capacity_kg_day','commercial','pipeline']
EVIDENCE=['land_use','site_access','safety_evidence','permit_evidence']
FIN=['net_capex_krw','price_krw_kg','variable_cost_krw_kg','fixed_cost_krw_year','operating_days_year']
def require(condition, message):
    if not condition: raise ValueError(message)
def load_csv(path):
    with path.open(encoding='utf-8-sig',newline='') as f:
        rows=list(csv.DictReader(f))
    require(bool(rows), f'Empty input: {path.name}')
    return rows
def number(value, name):
    try: n=float(value)
    except (TypeError,ValueError): raise ValueError(f'Missing/non-numeric {name}') from None
    require(math.isfinite(n) and n>=0,f'Invalid {name}')
    return n
def month(value):
    return datetime.strptime(value,'%Y-%m').date().replace(day=1)
def day(value):
    return date.fromisoformat(value)
def hash_file(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()
def make_record(r, cols):
    return [number(r.get(col),col) for col in cols]
def feat(r):
    x=make_record(r,FEATURES)
    require(x[4]>0 and x[5] in (0,1) and x[6] in (0,1),'Invalid capacity/type flags')
    return x
def sql_mart(sales, features, db_path, trace):
    with sqlite3.connect(db_path) as db:
        db.execute('CREATE TABLE sales(station_id TEXT, period TEXT, kg REAL, operating_days REAL, PRIMARY KEY(station_id,period))')
        db.execute('CREATE TABLE features(station_id TEXT, period TEXT, feature_as_of TEXT,'+','.join(c+' REAL' for c in FEATURES)+',PRIMARY KEY(station_id,period))')
        for r in sales:
            kg,days=make_record(r,['dispensed_kg','operating_days'])
            m=month(r['period'])
            import calendar
            require(r['station_id'].strip() and 0<days<=calendar.monthrange(m.year,m.month)[1], 'Invalid station/days')
            db.execute('INSERT INTO sales VALUES(?,?,?,?)',(r['station_id'],r['period'],kg,days))
        for r in features:
            require(day(r['feature_as_of'])<month(r['period']), f'Future feature: {r["station_id"]} {r["period"]}')
            db.execute('INSERT INTO features VALUES('+','.join('?' for _ in range(3+len(FEATURES)))+')',(r['station_id'],r['period'],r['feature_as_of'],*feat(r)))
        db.execute('CREATE TABLE mart AS SELECT s.*,s.kg/s.operating_days AS target,'+','.join('f.'+c for c in FEATURES)+' FROM sales s JOIN features f USING(station_id,period)')
        n,total=db.execute('SELECT COUNT(*),SUM(kg) FROM mart').fetchone()
        require(n==len(sales)==len(features),'Join mismatch: sales/features keys must match 1:1')
        require(math.isclose(total,sum(float(r['dispensed_kg']) for r in sales),rel_tol=1e-10),'Sales total mismatch')
        db.row_factory=sqlite3.Row
        rows=[dict(x) for x in db.execute('SELECT * FROM mart ORDER BY station_id,period')]
    trace('SQL Agent','PASS',f'{n} station-month rows; unique keys, 1:1 joins, kg total and feature timestamps verified',{'rows':n,'total_kg':round(total,2)})
    return rows

def modeling(rows, cfg, candidates, trace):
    stations=sorted({r['station_id'] for r in rows})
    require(len(stations)>=9,'At least nine stations needed for group/time split')
    # Stable groups (on station IDs, independent of observed targets)
    groups={s:int(hashlib.sha256(s.encode()).hexdigest(),16)%3 for s in stations}
    require(set(groups.values())=={0,1,2},'Station groups empty; add stations')
    train_end, val_end=map(month,[cfg['train_end'],cfg['validation_end']])
    pred=day(cfg['prediction_date'])
    require(train_end<val_end<pred,'Invalid chronological split')
    require(all(month(r['period'])<pred.replace(day=1) for r in rows),'Training data contains prediction-month or later outcomes')
    train=[r for r in rows if groups[r['station_id']]==0 and month(r['period'])<=train_end]
    val=[r for r in rows if groups[r['station_id']]==1 and train_end<month(r['period'])<=val_end]
    test=[r for r in rows if groups[r['station_id']]==2 and val_end<month(r['period'])<pred.replace(day=1)]
    require(all(len(g)>=3 for g in [train,val,test]),'Insufficient split rows; check dates and groups')
    def xy(rs): return np.array([[r[c] for c in FEATURES] for r in rs]),np.array([r['target'] for r in rs])
    def metric(y,p):
        require(float(np.sum(abs(y)))>0,'Cannot compute WMAPE for all-zero targets')
        return float(np.sum(abs(y-p))/np.sum(abs(y))*100)
    def clipped(prediction,x): return np.clip(prediction,0,x[:,4])
    def factories():
        return {'mean':DummyRegressor(strategy='mean'),'ridge':make_pipeline(StandardScaler(),Ridge(alpha=1.2)), 'random_forest':RandomForestRegressor(n_estimators=100,min_samples_leaf=4,random_state=2026,n_jobs=1)}
    xt,yt=xy(train); xv,yv=xy(val); xe,ye=xy(test)
    validation={}
    for name, mdl in factories().items():
        mdl.fit(xt,yt)
        validation[name]=metric(yv,clipped(mdl.predict(xv),xv))
    chosen=min(validation,key=validation.get)
    # Lock selection before final test; refit using only original training and validation groups.
    xfit,yfit=xy(train+val)
    model=factories()[chosen]; model.fit(xfit,yfit)
    base=factories()['mean']; base.fit(xfit,yfit)
    test_wmape=metric(ye,clipped(model.predict(xe),xe)); test_base=metric(ye,clipped(base.predict(xe),xe))
    gate=chosen!='mean' and validation[chosen]<validation['mean'] and test_wmape<test_base
    result={'chosen':chosen,'validation_wmape_pct':validation,'test_wmape_pct':test_wmape,'test_baseline_wmape_pct':test_base,'gate_pass':gate,'splits':{name:{'rows':len(g),'stations':len({r['station_id'] for r in g}),'min_period':min(r['period'] for r in g),'max_period':max(r['period'] for r in g)} for name,g in [('train',train),('validation',val),('test',test)]},'note':'Station & time holdout; feature availability is asserted by input metadata. Synthetic data cannot prove real-world validity.'}
    trace('Modeling Agent','PASS' if gate else 'HOLD','Compare mean, Ridge (regularized linear), RF (nonlinear); choose on validation, locked future/new-station test; require baseline improvement',result)
    xc=np.array([feat(c) for c in candidates])
    return clipped(model.predict(xc),xc), result

def domain(c):
    rules={k:(str(c.get(k,'')).strip().upper() or 'UNKNOWN') for k in EVIDENCE}
    require(all(v in ['PASS','FAIL','UNKNOWN'] for v in rules.values()),'Invalid evidence status')
    # PASS is a claimed human screening status; not a legal inference.
    if not c.get('evidence_ref','').strip(): rules={k:('UNKNOWN' if v=='PASS' else v) for k,v in rules.items()}
    status='FAIL' if 'FAIL' in rules.values() else ('UNKNOWN' if 'UNKNOWN' in rules.values() else 'PASS')
    return status,rules
def financial(c, kg, cfg):
    capex,price,unitcost,fixed,days=make_record(c,FIN)
    require(0<days<=366 and capex>0,'Invalid economic assumptions')
    rate=number(cfg['discount_rate'],'discount_rate'); years=cfg['horizon_years']
    require(isinstance(years,int) and 1<=years<=50 and rate<=1,'Invalid DCF assumptions')
    annual=float(kg)*days*(price-unitcost)-fixed
    npv=-capex+sum(annual/(1+rate)**y for y in range(1,years+1))
    return round(npv),round(annual)
def render(data):
    e=lambda x:html.escape(str(x),quote=True)
    rows=''.join(f'<tr><td>{e(r["site_id"])}<br>{e(r["site_name"])}</td><td>{r["forecast_kg_day"]:.1f}</td><td>{r["npv_krw"]/1e8:,.2f}</td><td>{e(r["screening_status"])}</td><td><strong>{e(r["decision"])}</strong><br>{e(r["reason"])}</td></tr>' for r in data.get('decisions',[]))
    events=''.join(f'<li><b>{e(t["stage"])} · {e(t["status"])}</b><br>{e(t["summary"])}<details><summary>근거 데이터</summary><pre>{e(json.dumps(t["details"],ensure_ascii=False,indent=2))}</pre></details></li>' for t in data['trace'])
    return f'''<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>H2 v3 실행 기록</title><style>body{{font:16px system-ui;background:#0d1729;color:#edf3ff;max-width:1050px;margin:24px auto;padding:16px}}h1{{color:#76dffe}}section{{background:#172944;padding:20px;border-radius:14px;margin:16px 0}}table{{width:100%;border-collapse:collapse}}th,td{{padding:12px;border-bottom:1px solid #41516b;text-align:left}}li{{padding:12px}}pre{{white-space:pre-wrap;overflow-wrap:anywhere;font-size:13px}}summary{{color:#83dffd;cursor:pointer}}.scroll{{overflow:auto}}.warn{{color:#ffd783}}</style><h1>H2 Site Decision Agent v3</h1><p>Run {e(data['run_id'])} · {e(data['status'])} · {e(data.get('source_kind','unknown'))}</p><section class="warn">실사 우선순위 검토용 PoC. 법적 적합성·투자 권유가 아니며, 합성 데이터는 실제 사업성의 증거가 아닙니다. 최종 판단은 사람의 승인 필요.</section><section><h2>후보별 판단</h2><div class="scroll"><table><thead><tr><th>후보</th><th>예측 kg/일</th><th>NPV (억원)</th><th>증빙 상태</th><th>판단 및 사유</th></tr></thead><tbody>{rows}</tbody></table></div></section><section><h2>Agent 실행 증적</h2><ol>{events}</ol></section><section><h2>입력 출처 및 SHA-256</h2><pre>{e(json.dumps(data['inputs'],ensure_ascii=False,indent=2))}</pre><p>{e(data.get('source_description',''))}</p></section></html>'''
def run(sales_path, features_path, candidates_path, config_path, output):
    output=Path(output); output.mkdir(parents=True,exist_ok=False)
    data={'run_id':str(uuid.uuid4()),'executed_at':datetime.now(timezone.utc).isoformat(),'status':'RUNNING','inputs':{},'trace':[],'decisions':[]}
    def trace(stage,status,summary,details=None):
        data['trace'].append(dict(stage=stage,status=status,summary=summary,details=details or {},at=datetime.now(timezone.utc).isoformat()))
    try:
        paths={k:Path(v) for k,v in [('sales',sales_path),('features',features_path),('candidates',candidates_path),('config',config_path)]}
        for k,p in paths.items(): data['inputs'][k]={'name':p.name,'sha256':hash_file(p)}
        cfg=json.loads(paths['config'].read_text(encoding='utf-8'))
        require(cfg['source_kind'] in ['synthetic','observed'],'Declare synthetic or observed source_kind')
        require(bool(cfg['source_description'].strip()),'Source description required')
        data.update(source_kind=cfg['source_kind'],source_description=cfg['source_description'])
        trace('Orchestrator','PASS','Goal: prioritize candidates for human field-review; no automatic investment or permission decision')
        trace('MCP / Data Agent',cfg.get('connector_status','NOT_CONFIGURED'),'CSV inputs received; external residential data not a hydrogen-demand feature',{'connector_note':cfg.get('connector_note','No external connector used')})
        candidates=load_csv(paths['candidates'])
        require(all(c['site_id'].strip() and c['site_name'].strip() for c in candidates),'Candidate identity missing')
        require(len({c['site_id'] for c in candidates})==len(candidates),'Duplicate candidate ID')
        for c in candidates:
            require(day(c['feature_as_of'])<day(cfg['prediction_date']),'Candidate future leakage')
        trace('Data Agent','PASS','Input hashes, candidate keys and availability cutoff verified',{'candidates':len(candidates),'prediction_date':cfg['prediction_date']})
        rows=sql_mart(load_csv(paths['sales']),load_csv(paths['features']),output/'mart.sqlite',trace)
        forecasts, metrics=modeling(rows,cfg,candidates,trace)
        data['model']=metrics
        for c,kg in zip(candidates,forecasts):
            status,rules=domain(c); npv,annual=financial(c,kg,cfg)
            if status=='FAIL': decision,reason='EXCLUDE','Required evidence failed'
            elif status=='UNKNOWN': decision,reason='HOLD','Required evidence missing or unknown'
            elif not metrics['gate_pass']: decision,reason='HOLD','Model did not beat baseline on independent test'
            elif npv<=0: decision,reason='HOLD','NPV not positive under stated assumptions'
            else: decision,reason='FIELD_REVIEW','Positive scenario NPV and screening supplied; human verification required'
            data['decisions'].append(dict(site_id=c['site_id'],site_name=c['site_name'],forecast_kg_day=round(float(kg),2),npv_krw=npv,annual_cashflow_krw=annual,screening_status=status,evidence=rules,evidence_ref=c.get('evidence_ref',''),decision=decision,reason=reason))
        trace('Domain & Finance Agents','PASS','Evidence gate always precedes ranking; 10-year or configured simplified DCF, no tax/debt/growth/residual value',{'rate':cfg['discount_rate'],'years':cfg['horizon_years'],'candidate_evidence':{d['site_id']:d['evidence'] for d in data['decisions']}})
        data['decisions'].sort(key=lambda d:(d['decision']!='FIELD_REVIEW',-d['npv_krw'],d['site_id']))
        require(all(d['screening_status']=='PASS' and d['npv_krw']>0 and metrics['gate_pass'] for d in data['decisions'] if d['decision']=='FIELD_REVIEW'),'Unsafe decision gate')
        trace('Reviewer Agent','PASS','No FAIL/UNKNOWN or model failure promoted to field review')
        trace('Report Agent','PASS','Generate JSON, HTML and Markdown with human-review handoff')
        data['status']='COMPLETE'
    except (ValueError,KeyError,TypeError,sqlite3.Error,OSError) as exc:
        data['status']='BLOCKED'; trace('Reviewer Agent','BLOCKED',str(exc)); data['decisions']=[]
    (output/'run.json').write_text(json.dumps(data,ensure_ascii=False,indent=2,allow_nan=False)+'\n',encoding='utf-8')
    (output/'report.html').write_text(render(data),encoding='utf-8')
    md=['# H2 v3 의사결정 보고서',f'Run: {data["run_id"]} | {data["status"]}', '합성 데이터는 실제 투자·허가 판단 근거가 아닙니다. 사람 승인 필요.', '', '| 후보 | kg/일 | NPV(원) | 판단 | 사유 |','|---|---:|---:|---|---|']
    for d in data['decisions']: md.append(f'| {d["site_id"]} | {d["forecast_kg_day"]} | {d["npv_krw"]} | {d["decision"]} | {d["reason"]} |')
    md.extend(['','## 실행 증적',*[f'- {x["stage"]}: {x["status"]} — {x["summary"]}' for x in data['trace']]])
    (output/'report.md').write_text('\n'.join(md)+'\n',encoding='utf-8')
    return data
def main():
    p=argparse.ArgumentParser(description=__doc__)
    for key in ['sales','features','candidates','config','output']: p.add_argument('--'+key,required=True,type=Path)
    a=p.parse_args(); result=run(a.sales,a.features,a.candidates,a.config,a.output)
    print(json.dumps({'run_id':result['run_id'],'status':result['status'],'decisions':len(result['decisions'])},ensure_ascii=False))
    return 0 if result['status']=='COMPLETE' else 2
if __name__=='__main__': sys.exit(main())
