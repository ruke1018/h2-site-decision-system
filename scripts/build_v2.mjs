/**
 * H2-Site Decision System v2.0 - Build & Package dist_v2/
 * Shares the verified analytical data bundle from v1 (100% parity) + v2 Naver Maps UI.
 */

import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const distV2 = path.join(ROOT, 'dist_v2');
if (fs.existsSync(distV2)) fs.rmSync(distV2, { recursive: true, force: true });
fs.mkdirSync(path.join(distV2, 'data'), { recursive: true });

// Copy v2 web files
for (const f of ['index.html', 'styles.css', 'app_v2.js', 'naver_config.js']) {
  fs.copyFileSync(path.join(ROOT, 'web_v2', f), path.join(distV2, f));
}
// Reuse base styles & verified data bundle from v1
fs.copyFileSync(path.join(ROOT, 'web', 'styles.css'), path.join(distV2, 'styles_base.css'));
fs.copyFileSync(path.join(ROOT, 'web', 'data', 'dashboard_data.js'), path.join(distV2, 'data', 'dashboard_data.js'));
fs.copyFileSync(path.join(ROOT, 'web', 'data', 'dashboard_data.json'), path.join(distV2, 'data', 'dashboard_data.json'));
fs.writeFileSync(path.join(distV2, '.nojekyll'), '', 'utf8');

// Verify all required v2 files exist
for (const rel of ['index.html', 'styles.css', 'styles_base.css', 'app_v2.js', 'naver_config.js', 'data/dashboard_data.js', 'data/dashboard_data.json']) {
  const full = path.join(distV2, rel);
  assert.ok(fs.existsSync(full), `Missing v2 artifact: ${rel}`);
  assert.ok(fs.statSync(full).size > 100, `v2 artifact too small: ${rel}`);
}

console.log(`[PASS] H2-Site Decision System v2.0 packaged cleanly to: ${distV2}`);
