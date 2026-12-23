import csv,json,sys,tempfile,unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
from harness import run, domain
FIX=ROOT/'fixtures'
class HarnessTest(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.root=Path(self.tmp.name)
    def tearDown(self): self.tmp.cleanup()
    def launch(self,name,candidates='candidates_a.csv',features=None):
        return run(FIX/'sales.csv',features or FIX/'features.csv',FIX/candidates,FIX/'config.json',self.root/name)
    def test_changed_input(self):
        a=self.launch('a');b=self.launch('b','candidates_b.csv')
        self.assertEqual(a['status'],'COMPLETE');self.assertEqual(b['status'],'COMPLETE')
        self.assertNotEqual(a['run_id'],b['run_id'])
        self.assertNotEqual(a['inputs']['candidates']['sha256'],b['inputs']['candidates']['sha256'])
        da={d['site_id']:d for d in a['decisions']};db={d['site_id']:d for d in b['decisions']}
        for k,x,y in [('CAND-01','FIELD_REVIEW','HOLD'),('CAND-02','FIELD_REVIEW','HOLD'),('CAND-03','HOLD','FIELD_REVIEW')]:
            self.assertEqual(da[k]['decision'],x);self.assertEqual(db[k]['decision'],y)
        self.assertEqual(da['CAND-05']['decision'],'EXCLUDE')
        self.assertEqual(db['CAND-05']['decision'],'EXCLUDE')
        self.assertLess(a['model']['test_wmape_pct'],a['model']['test_baseline_wmape_pct'])
        self.assertTrue((self.root/'a'/'report.html').is_file())
    def test_duplicate_and_leakage(self):
        with (FIX/'features.csv').open() as f: rows=list(csv.DictReader(f))
        for name,items in [('duplicate',rows+[rows[0]]),('future',[dict(rows[0],feature_as_of='2027-01-01')]+rows[1:]),('missing',rows[1:])]:
            path=self.root/(name+'.csv')
            with path.open('w',newline='') as f:
                w=csv.DictWriter(f,fieldnames=rows[0]);w.writeheader();w.writerows(items)
            result=self.launch(name,features=path)
            self.assertEqual(result['status'],'BLOCKED');self.assertFalse(result['decisions'])
    def test_missing_evidence(self):
        self.assertEqual(domain({'land_use':'PASS'})[0],'UNKNOWN')
        self.assertEqual(domain({'land_use':'FAIL'})[0],'FAIL')
if __name__=='__main__': unittest.main()
