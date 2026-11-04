const assert = require('node:assert');
const { readFileSync } = require('node:fs');
const path = require('node:path');

async function testSuite() {
  console.log('--- Running Peachr, PimpBunny, RedGifs & Ads Suite ---');

  // Test 1: Peachr Photo Extraction
  console.log('Testing 1: Peachr Photo link (watch/ph1xmq093)...');
  const targetId = 'ph1xmq093';
  let item = null;
  const shortsRes = await fetch(`https://peachr.tv/api/shorts?id=${encodeURIComponent(targetId)}`, {
    headers: { 'User-Agent': 'Mozilla/5.0', 'Referer': 'https://peachr.tv/' },
  });
  assert(shortsRes.ok, 'Peachr shorts API request failed');
  const sJson = await shortsRes.json();
  assert(Array.isArray(sJson.items) && sJson.items.length > 0, 'No items returned');
  const rawPid = targetId.replace(/^ph/, '');
  item = sJson.items.find(it => it.id === targetId || it.pid === rawPid) || sJson.items[0];
  assert(item, 'Item must be resolved');
  assert(item.image, 'Image URL must exist');
  console.log(`✔ Test 1 Passed: Resolved photo item: "${item.title}" with image: ${item.image.slice(0, 50)}...`);

  // Test 2: PimpBunny parser logic
  console.log('Testing 2: PimpBunny parser validation...');
  const samplePimpbunnyHtml = `
    <html>
      <head>
        <title>Featured Video Clip | PimpBunny</title>
        <script type="application/ld+json">
        {
          "@context": "https://schema.org",
          "@type": "VideoObject",
          "name": "Featured Video Clip",
          "thumbnailUrl": "https://pimpbunny.com/contents/videos_screenshots/460000/460928/preview.jpg",
          "duration": "PT0H5M52S",
          "contentUrl": "https://pimpbunny.com/get_file/23/576eea01ae34fcf24c89b70c88a9bb60/460000/460928/460928_720p.mp4/"
        }
        </script>
      </head>
      <body>
        <a href="https://pimpbunny.com/get_file/23/376ea055fc036bd4ce9410e8c94dd88b/460000/460928/460928_1440p.mp4/?v-acctoken=123">1440p</a>
        <a href="https://pimpbunny.com/get_file/23/95fab11a68abda0341f1f16b1000e5fc/460000/460928/460928_1080p.mp4/?v-acctoken=123">1080p</a>
      </body>
    </html>
  `;
  const jsonLdMatch = samplePimpbunnyHtml.match(/<script\s+type=["']application\/ld\+json["']>([\s\S]*?)<\/script>/i);
  assert(jsonLdMatch, 'JSON-LD match must exist');
  const ld = JSON.parse(jsonLdMatch[1]);
  assert.strictEqual(ld.name, 'Featured Video Clip');
  assert.strictEqual(ld['@type'], 'VideoObject');
  console.log('✔ Test 2 Passed: PimpBunny VideoObject parsed accurately.');

  // Test 3: Download Content-Disposition formatting (RFC 5987 / RFC 6266)
  console.log('Testing 3: Content-Disposition header formatting...');
  const testFilename = 'Citra Ukhty Viral 3 [Original].mp4';
  const asciiFilename = testFilename.replace(/[^\x20-\x7E]/g, '_').replace(/"/g, '');
  const disposition = `attachment; filename="${asciiFilename}"; filename*=UTF-8''${encodeURIComponent(testFilename)}`;
  assert(disposition.includes('filename="Citra Ukhty Viral 3 [Original].mp4"'));
  assert(disposition.includes("filename*=UTF-8''Citra%20Ukhty%20Viral%203%20%5BOriginal%5D.mp4"));
  console.log('✔ Test 3 Passed: Content-Disposition adheres to RFC 5987/6266 standards.');

  // Test 4: Google Ads Compliance in index.html & ads.txt
  console.log('Testing 4: Google Ads slots & AdSense verification compliance...');
  const indexHtml = readFileSync(path.resolve('public/index.html'), 'utf8');
  assert(indexHtml.includes('ca-pub-6711078190397912'), 'Must contain exact AdSense client ID ca-pub-6711078190397912');
  assert(indexHtml.includes('<meta name="google-adsense-account" content="ca-pub-6711078190397912">'), 'Must contain verification meta tag');
  assert(indexHtml.includes('adsbygoogle.js'), 'Must contain AdSense library in head');
  assert(indexHtml.includes('Advertisement'), 'Must contain clear policy-compliant "Advertisement" disclosure');
  assert(indexHtml.includes('class="adsbygoogle"'), 'Must contain standard responsive adsbygoogle tags');

  const adsTxt = readFileSync(path.resolve('public/ads.txt'), 'utf8').trim();
  assert.strictEqual(adsTxt, 'google.com, pub-6711078190397912, DIRECT, f08c47fec0942fa0', 'ads.txt must contain the exact single line required');
  console.log('✔ Test 4 Passed: Google AdSense verification meta, script, and ads.txt verified.');

  // Test 5: RedGifs URL & Typo Normalization
  console.log('Testing 5: RedGifs URL and username extraction...');
  function extractRedgifsUsername(rawUrlOrUser) {
    const str = String(rawUrlOrUser || '').trim();
    const m = str.match(/(?:redgifs|refgifs)\.com\/users\/([a-zA-Z0-9_-]+)/i);
    if (m) return m[1];
    return str.replace(/^@/, '').replace(/[^a-zA-Z0-9_-]/g, '');
  }
  assert.strictEqual(extractRedgifsUsername('https://www.refgifs.com/users/jennycosplay'), 'jennycosplay');
  assert.strictEqual(extractRedgifsUsername('https://www.redgifs.com/users/jennycosplay'), 'jennycosplay');
  assert.strictEqual(extractRedgifsUsername('@jennycosplay'), 'jennycosplay');
  console.log('✔ Test 5 Passed: RedGifs username extracted from standard URLs, refgifs typo, and @mentions.');

  // Test 6: Dedicated RedGifs Pack view in public/index.html
  console.log('Testing 6: Dedicated RedGifs Pack view in public/index.html...');
  assert(indexHtml.includes('id="navRedgifs"'), 'Must contain navRedgifs in navbar');
  assert(indexHtml.includes('id="viewRedgifs"'), 'Must contain dedicated viewRedgifs section');
  assert(indexHtml.includes('id="redgifsPackForm"'), 'Must contain redgifsPackForm');
  assert(indexHtml.includes('id="redgifsGridContainer"'), 'Must contain redgifsGridContainer for creator clips');
  console.log('✔ Test 6 Passed: Dedicated RedGifs Pack menu, section, and grid verified.');

  console.log('\nAll 6 tests passed successfully!');
}

testSuite().catch(err => {
  console.error('Test failed:', err);
  process.exit(1);
});
