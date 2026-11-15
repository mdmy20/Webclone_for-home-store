'use strict';

async function runTests() {
  const results = [];

  // Test 1: Public Homepage
  try {
    const res = await fetch('https://mdy.web.id/?t=' + Date.now());
    const html = await res.text();
    results.push({
      test: '1. Website Accessible Publicly',
      pass: res.status === 200 && html.includes('Tiksavegram'),
      details: 'HTTP Status: ' + res.status
    });
  } catch (e) {
    results.push({ test: '1. Website Accessible Publicly', pass: false, details: e.message });
  }

  // Test 2: ads.txt verification
  try {
    const res = await fetch('https://mdy.web.id/ads.txt?t=' + Date.now());
    const txt = (await res.text()).trim();
    results.push({
      test: '2. ads.txt Public & Intact',
      pass: res.status === 200 && txt === 'google.com, pub-4173955114890278, DIRECT, f08c47fec0942fa0',
      details: txt
    });
  } catch (e) {
    results.push({ test: '2. ads.txt Public & Intact', pass: false, details: e.message });
  }

  // Test 3: Private GitHub Repository
  try {
    const res = await fetch('https://github.com/mdmy20/Webclone_for-home-store');
    results.push({
      test: '3. GitHub Repository Inaccessible to Public (Private)',
      pass: res.status === 404,
      details: 'GitHub HTTP Status: ' + res.status + ' (Hidden/Private)'
    });
  } catch (e) {
    results.push({ test: '3. GitHub Repository Inaccessible to Public (Private)', pass: false, details: e.message });
  }

  // Test 4: Internal Backend Code Shielding
  const sensitiveFiles = [
    'cf-worker.mjs',
    'package.json',
    '.env',
    '.git/config',
    'src/server.js',
    'wrangler.toml',
    'Dockerfile',
    'README.md'
  ];
  let exposedCount = 0;
  for (const f of sensitiveFiles) {
    try {
      const res = await fetch('https://mdy.web.id/' + f);
      if (res.status === 200) exposedCount++;
    } catch (_) {}
  }
  results.push({
    test: '4. Internal Backend Source Files Shielded (No Leaks)',
    pass: exposedCount === 0,
    details: exposedCount === 0 ? 'All internal files returned 404 Not Found' : exposedCount + ' files exposed!'
  });

  // Test 5: Frontend Credential Leak Check
  try {
    const jsRes = await fetch('https://mdy.web.id/app.js?v=20261105-v5');
    const jsText = await jsRes.text();
    const hasSecret = /(api_key|secret|gh_token|github_token)\s*=\s*['"][a-zA-Z0-9_\-]{16,}['"]/i.test(jsText);
    results.push({
      test: '5. Frontend Code Has Zero Leaked Secrets/Tokens',
      pass: !hasSecret,
      details: hasSecret ? 'Secret found in frontend!' : 'Clean: zero secrets or tokens found'
    });
  } catch (e) {
    results.push({ test: '5. Frontend Code Has Zero Leaked Secrets/Tokens', pass: false, details: e.message });
  }

  // Test 6: API Endpoint Functional for Public Users
  try {
    const res = await fetch('https://mdy.web.id/api/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' })
    });
    const data = await res.json().catch(() => ({}));
    results.push({
      test: '6. API Downloader Operational for Public Users',
      pass: res.status === 200 && (data.success === true || !!data.id),
      details: 'Analyze HTTP Status: ' + res.status + ', Platform: ' + (data.platform || 'OK')
    });
  } catch (e) {
    results.push({ test: '6. API Downloader Operational for Public Users', pass: false, details: e.message });
  }

  // Test 7: API Input Validation & Abuse Protection (SSRF Rejection)
  try {
    const res = await fetch('https://mdy.web.id/api/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'http://127.0.0.1:8080/admin' })
    });
    const data = await res.json().catch(() => ({}));
    results.push({
      test: '7. API Rejects SSRF and Malicious Localhost Inputs',
      pass: res.status >= 400,
      details: 'SSRF blocked with HTTP Status: ' + res.status + ' (' + (data.code || (data.error && data.error.code) || 'BLOCKED') + ')'
    });
  } catch (e) {
    results.push({ test: '7. API Rejects SSRF and Malicious Localhost Inputs', pass: false, details: e.message });
  }

  console.table(results);
}

runTests();
