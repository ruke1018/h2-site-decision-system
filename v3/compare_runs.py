"""Create shareable side-by-side comparison with embedded run evidence."""
import argparse, html, json
from pathlib import Path
def page(a,b):
    esc=lambda v:html.escape(str(v),quote=True)
    ma={d['site_id']:d for d in a['decisions']}; mb={d['site_id']:d for d in b['decisions']}
    rows=''
    for key in sorted(ma.keys()|mb.keys()):
        da=ma.get(key); db=mb.get(key)
        def cell(d):
            if not d:return '<td>없음</td>'
            return f'<td><span class="{esc(d["decision"])}">{esc(d["decision"])}</span><br>{d["npv_krw"]/1e8:,.2f}억원<br><small>{esc(d["reason"])}</small></td>'
        rows+=f'<tr><th>{esc(key)}<br><small>{esc((da or db)["site_name"])}</small></th>{cell(da)}{cell(db)}</tr>'
    cards=''
    for label,d in [('A',a),('B',b)]:
        model=d.get('model',{})
        events=''.join(f'<li><strong>{esc(t["stage"])} · {esc(t["status"])}</strong><br>{esc(t["summary"])}<details><summary>검증 근거</summary><pre>{esc(json.dumps(t["details"],ensure_ascii=False,indent=2))}</pre></details></li>' for t in d['trace'])
        cards+=f'<article><h2>실행 {label} · {esc(d["status"])}</h2><small>Run {esc(d["run_id"])}<br>{esc(d["executed_at"])}</small><h3>선택 모델: {esc(model.get("chosen","-"))}</h3><pre>{esc(json.dumps(model.get("validation_wmape_pct",{}),ensure_ascii=False,indent=2))}</pre><p>독립 테스트 WMAPE: {model.get("test_wmape_pct",0):.2f}% / 기준선 {model.get("test_baseline_wmape_pct",0):.2f}%</p><ol>{events}</ol><details><summary>입력 파일 SHA-256</summary><pre>{esc(json.dumps(d["inputs"],ensure_ascii=False,indent=2))}</pre></details></article>'
    return f'''<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>H2 v3 · A/B 검증</title><style>body{{font:15px system-ui;background:#091627;color:#f0f6ff;max-width:1100px;margin:auto;padding:20px}}h1{{font-size:clamp(21px,4vw,34px);color:#85dfff}}article,section{{background:#14263f;padding:18px;border-radius:16px;margin:16px 0}}.grid{{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(340px,100%),1fr));gap:16px}}table{{width:100%;border-collapse:collapse;min-width:650px}}th,td{{text-align:left;padding:12px;border-bottom:1px solid #3a526e}}small{{color:#b5c7db}}span{{font-weight:800}}.FIELD_REVIEW{{color:#67e8b5}}.HOLD{{color:#ffd476}}.EXCLUDE{{color:#ff91a2}}li{{padding:10px 0}}pre{{white-space:pre-wrap;overflow-wrap:anywhere;color:#d3ecff}}summary{{cursor:pointer;color:#8bdeff}}.scroll{{overflow:auto}}.warn{{border-left:5px solid #ffd476;color:#ffdca0}}</style><h1>H2 v3 | 입력 변화에 따라 달라지는 의사결정</h1><section class="warn">합성 데이터 데모. 실제 설치·법률 판단·투자 권유 아님. 외부 BigValue 인증 미완료.</section><section><h2>동일 자료, 변경된 후보 증빙·투자비</h2><p>모델 및 수요는 동일하지만 입력 증빙과 비용을 바꾸면 판단이 바뀝니다.</p><div class="scroll"><table><thead><tr><th>후보지</th><th>입력 A</th><th>입력 B</th></tr></thead><tbody>{rows}</tbody></table></div><p>FIELD_REVIEW=현장 실사 검토 / HOLD=보류 / EXCLUDE=제외. 모두 사람 확인 필요.</p></section><div class="grid">{cards}</div></html>'''
def main():
    p=argparse.ArgumentParser();p.add_argument('a',type=Path);p.add_argument('b',type=Path);p.add_argument('output',type=Path);x=p.parse_args()
    x.output.write_text(page(json.loads(x.a.read_text(encoding='utf-8')),json.loads(x.b.read_text(encoding='utf-8'))),encoding='utf-8')
if __name__=='__main__':main()
