const assert = require('node:assert');

async function doh(name) {
  const res = await fetch('https://cloudflare-dns.com/dns-query?name=' + name + '&type=A', {
    headers: { 'accept': 'application/dns-json' }
  });
  const data = await res.json();
  return data.Answer[0].data;
}

async function runTests() {
  console.log('--- Testing RedGifs & JW Player Enhancements ---');

  // Test 1: RedGifs temporary auth token
  console.log('1. Testing RedGifs guest token retrieval...');
  const rgIp = await doh('api.redgifs.com');
  const tokRes = await fetch('https://api.redgifs.com/v2/auth/temporary', {
    headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }
  }).catch(async () => {
    // If ISP blocks directly, fetch via known Cloudflare IP
    const https = require('https');
    return new Promise((resolve) => {
      https.get({
        host: rgIp,
        servername: 'api.redgifs.com',
        path: '/v2/auth/temporary',
        headers: { Host: 'api.redgifs.com', 'User-Agent': 'Mozilla/5.0' }
      }, res => {
        let b = '';
        res.on('data', c => b += c);
        res.on('end', () => resolve({ ok: res.statusCode === 200, json: () => JSON.parse(b) }));
      });
    });
  });

  const tokJson = await tokRes.json();
  assert(tokJson && tokJson.token, 'Token must exist');
  console.log('✔ Guest token retrieved successfully.');

  // Test 2: RedGifs ID candidate resolution (anotherweeferretm & anotherweeferret)
  console.log('2. Testing clip candidate resolution for anotherweeferretm...');
  const testIds = ['anotherweeferretm'];
  let resolvedGif = null;

  for (const rawId of testIds) {
    const candidates = [rawId.toLowerCase()];
    if (rawId.length > 5) candidates.push(rawId.toLowerCase().slice(0, -1));

    for (const cid of candidates) {
      const gRes = await new Promise(resolve => {
        const https = require('https');
        https.get({
          host: rgIp,
          servername: 'api.redgifs.com',
          path: '/v2/gifs/' + encodeURIComponent(cid),
          headers: { Host: 'api.redgifs.com', 'User-Agent': 'Mozilla/5.0', Authorization: 'Bearer ' + tokJson.token }
        }, res => {
          let b = '';
          res.on('data', c => b += c);
          res.on('end', () => resolve({ ok: res.statusCode === 200, status: res.statusCode, body: b }));
        });
      });

      if (gRes.ok) {
        const parsed = JSON.parse(gRes.body);
        if (parsed && parsed.gif) {
          resolvedGif = parsed.gif;
          console.log(`✔ Found GIF with candidate "${cid}": user=@${resolvedGif.userName}, HD=${resolvedGif.urls.hd}`);
          break;
        }
      }
    }
  }

  assert(resolvedGif, 'Must resolve GIF from anotherweeferretm fallback');
  assert(resolvedGif.urls && resolvedGif.urls.hd, 'HD URL must exist');

  // Test 3: RedGifs Media Referer Verification
  console.log('3. Testing media.redgifs.com stream with correct Referer header...');
  const mediaIp = await doh('media.redgifs.com');
  const mediaHead = await new Promise(resolve => {
    const https = require('https');
    https.request({
      host: mediaIp,
      servername: 'media.redgifs.com',
      path: '/AnotherWeeFerret.mp4',
      method: 'HEAD',
      headers: {
        Host: 'media.redgifs.com',
        'User-Agent': 'Mozilla/5.0',
        'Referer': 'https://www.redgifs.com/'
      }
    }, res => resolve({ status: res.statusCode, len: res.headers['content-length'] })).end();
  });

  assert.strictEqual(mediaHead.status, 200, 'media.redgifs.com must return HTTP 200 with Referer: https://www.redgifs.com/');
  assert(Number(mediaHead.len) > 5000000, 'Media length should be > 5MB');
  console.log(`✔ media.redgifs.com validated: HTTP 200 (${mediaHead.len} bytes)`);

  console.log('\n--- ALL TEST CASES PASSED SUCCESSFULLY ---');
}

runTests().catch(err => {
  console.error('Test failed:', err);
  process.exit(1);
});
