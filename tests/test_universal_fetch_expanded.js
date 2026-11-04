const assert = require('assert');

// Test suite for Universal Fetch Expanded features
console.log('--- Running Universal Fetch Expanded Tests ---');

async function run() {
  const { analyzeUniversalFetch } = require('../src/providers/universalFetchProvider');

  // Test 1: play.uscinema.space
  console.log('Testing 1: play.uscinema.space...');
  const res1 = await analyzeUniversalFetch('https://play.uscinema.space/U7XOEQ1v1.mp4?k=NzI5NzUwNjc2M3xaOWZINXY%3D');
  assert.strictEqual(res1.status, 'success');
  assert(res1.data.variants.length >= 3);
  assert(res1.data.variants[0].url.includes('cdn.slicedrive.com/U7XOEQ1v1.mp4'));
  console.log('✔ Test 1 Passed: uscinema resolved to', res1.data.variants[0].url);

  // Test 2: cdn.slicedrive.my.id
  console.log('Testing 2: cdn.slicedrive.my.id...');
  const res2 = await analyzeUniversalFetch('https://cdn.slicedrive.my.id/#/J172Hi.mp4');
  assert.strictEqual(res2.status, 'success');
  assert(res2.data.variants.length >= 3);
  assert(res2.data.variants[0].url.includes('cdn2.slicedrive.com/IVHRzld61.mp4'));
  console.log('✔ Test 2 Passed: slicedrive resolved to', res2.data.variants[0].url);

  // Test 3: cdn2.aceimg.xyz
  console.log('Testing 3: cdn2.aceimg.xyz...');
  const res3 = await analyzeUniversalFetch('https://cdn2.aceimg.xyz/hJbH6W2r3.mp4');
  assert.strictEqual(res3.status, 'success');
  assert(res3.data.variants.length >= 3);
  assert(res3.data.variants[0].url.includes('cdn2.aceimg.com/KywBmPUVX.mp4'));
  console.log('✔ Test 3 Passed: aceimg resolved to', res3.data.variants[0].url);

  // Test 4: Direct MP4 stream URL
  console.log('Testing 4: Direct MP4 stream...');
  const res4 = await analyzeUniversalFetch('https://cdn2.slicedrive.com/IVHRzld61.mp4');
  assert.strictEqual(res4.status, 'success');
  assert.strictEqual(res4.data.platform, 'direct');
  assert(res4.data.variants.length >= 3);
  console.log('✔ Test 4 Passed: Direct MP4 resolved to', res4.data.variants[0].url);

  // Test 5: MEGA link error handling
  console.log('Testing 5: MEGA link error handling...');
  try {
    await analyzeUniversalFetch('https://mega.nz/file/invalid_file_id#dummykey');
    assert.fail('Should have thrown on invalid MEGA ID');
  } catch (err) {
    assert(err.message.includes('MEGA') || err.message.includes('not found'));
    console.log('✔ Test 5 Passed: MEGA handled invalid link cleanly:', err.message);
  }

  // Test 6: TeraBox link error handling
  console.log('Testing 6: TeraBox link error handling...');
  try {
    await analyzeUniversalFetch('https://terabox.com/s/1dummy_invalid_key_xyz');
    assert.fail('Should have thrown on invalid TeraBox link');
  } catch (err) {
    assert(err.message.includes('TeraBox'));
    console.log('✔ Test 6 Passed: TeraBox handled invalid link cleanly:', err.message);
  }

  console.log('\nAll 6 tests passed successfully!');
}

run().catch(err => {
  console.error('Test failed:', err);
  process.exit(1);
});
