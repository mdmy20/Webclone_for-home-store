'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const provider = require('../src/providers/terapikpakProvider');

test('TerapikPak Provider: URL Detection & Share Parser Suite', async (t) => {
  await t.test('PikPak URL detection', () => {
    assert.equal(provider.isPikPakUrl('https://mypikpak.com/s/VOCrc2y4aoxV42Fv5FU3a-Yto1/VO9ongNMumsbuzvdmXNcZWD1o1/AB3FHQfWtbUK3odJZfysQUN9o2_VP1'), true);
    assert.equal(provider.isPikPakUrl('https://www.mypikpak.com/s/12345'), true);
    assert.equal(provider.isPikPakUrl('https://mypikpak.net/s/abc'), true);
    assert.equal(provider.isPikPakUrl('https://pikpak.me/s/xyz'), true);
    assert.equal(provider.isPikPakUrl('https://google.com'), false);
    assert.equal(provider.isPikPakUrl('https://1024tera.com/wap/share/filelist?surl=123'), false);
  });

  await t.test('TeraBox URL detection', () => {
    assert.equal(provider.isTeraBoxUrl('https://www.1024tera.com/wap/share/filelist?surl=hTxgQRAswioeGdZuZc18Rw'), true);
    assert.equal(provider.isTeraBoxUrl('https://terabox.com/s/1abc'), true);
    assert.equal(provider.isTeraBoxUrl('https://terabox.app/s/1xyz'), true);
    assert.equal(provider.isTeraBoxUrl('https://terasharelink.com/s/123'), true);
    assert.equal(provider.isTeraBoxUrl('https://dubox.com/s/123'), true);
    assert.equal(provider.isTeraBoxUrl('https://mypikpak.com/s/123'), false);
  });

  await t.test('PikPak share link parsing', () => {
    const parsed = provider.parsePikPakShare(
      'https://mypikpak.com/s/VOCrc2y4aoxV42Fv5FU3a-Yto1/VO9ongNMumsbuzvdmXNcZWD1o1/AB3FHQfWtbUK3odJZfysQUN9o2_VP1?pwd=test'
    );
    assert.equal(parsed.shareId, 'VOCrc2y4aoxV42Fv5FU3a-Yto1');
    assert.equal(parsed.initialParentId, 'VO9ongNMumsbuzvdmXNcZWD1o1');
    assert.equal(parsed.fileId, 'AB3FHQfWtbUK3odJZfysQUN9o2_VP1');
    assert.equal(parsed.pwd, 'test');
  });

  await t.test('TeraBox share link parsing', () => {
    const parsed1 = provider.parseTeraBoxShare(
      'https://www.1024tera.com/wap/share/filelist?surl=hTxgQRAswioeGdZuZc18Rw&path=%2F0b%2FKINORA'
    );
    assert.equal(parsed1.surl, 'hTxgQRAswioeGdZuZc18Rw');
    assert.equal(parsed1.dir, '/0b/KINORA');

    const parsed2 = provider.parseTeraBoxShare('https://terabox.com/s/1hTxgQRAswioeGdZuZc18Rw');
    assert.equal(parsed2.surl, 'hTxgQRAswioeGdZuZc18Rw');
  });

  await t.test('formatBytes utility', () => {
    assert.equal(provider.formatBytes(0), '0 B');
    assert.equal(provider.formatBytes(1024), '1.00 KB');
    assert.equal(provider.formatBytes(1048576), '1.00 MB');
    assert.equal(provider.formatBytes(1073741824), '1.00 GB');
  });

  await t.test('Navigation & Route integrity in index.html and router.js', () => {
    const indexHtml = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
    const routerJs = fs.readFileSync(path.join(__dirname, '../public/js/router.js'), 'utf8');
    const appJs = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');

    // Route registered
    assert.match(routerJs, /\/terapikpak-downloader/);

    // Desktop top navigation position: Downloader -> TerapikPak Downloader -> Fetch Media
    const dlIdx = indexHtml.indexOf('id="navDownloader"');
    const tpIdx = indexHtml.indexOf('id="navTerapikPak"');
    const fmIdx = indexHtml.indexOf('id="navFetch"');
    assert.ok(dlIdx !== -1, 'Downloader nav link must exist');
    assert.ok(tpIdx !== -1, 'TerapikPak Downloader nav link must exist');
    assert.ok(fmIdx !== -1, 'Fetch Media nav link must exist');
    assert.ok(dlIdx < tpIdx, 'TerapikPak Downloader must be after Downloader');
    assert.ok(tpIdx < fmIdx, 'TerapikPak Downloader must be before Fetch Media');

    // Clean plain text without extra decorative icons or logo
    assert.match(indexHtml, />TerapikPak Downloader<\/span>/);

    // View container exists
    assert.ok(indexHtml.includes('id="viewTerapikpak"'), 'viewTerapikpak container must exist');

    // iOS Photos saving logic present
    assert.ok(appJs.includes('Save to Photos') || appJs.includes('saveToPhotos'), 'Save to Photos logic must be present');
  });

  await t.test('Client-side JavaScript syntax & form submit integrity', () => {
    const vm = require('node:vm');
    const appJs = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');
    assert.doesNotThrow(() => {
      new vm.Script(appJs);
    }, 'public/app.js must compile cleanly with 0 syntax errors');
    assert.match(appJs, /handleTpSubmit/);
    assert.match(appJs, /initTerapikPakEvents/);
  });

  await t.test('Live PikPak browse integration test', async () => {
    const testUrl = 'https://mypikpak.com/s/VOCrc2y4aoxV42Fv5FU3a-Yto1/VO9ongNMumsbuzvdmXNcZWD1o1/AB3FHQfWtbUK3odJZfysQUN9o2_VP1';
    const result = await provider.browsePikPak({ url: testUrl });
    assert.equal(result.success, true);
    assert.equal(result.provider, 'pikpak');
    assert.ok(result.folders.length > 0 || result.files.length > 0);
  });

  await t.test('Live PikPak browse with stale parentId fallback test', async () => {
    const testUrl = 'https://mypikpak.com/s/VOCrc2y4aoxV42Fv5FU3a-Yto1/AA_D7W_00OdOWFqyfSZrDobYo1_VO9/AB3FHQfWtbUK3odJZfysQUN9o2_VP1';
    const result = await provider.browsePikPak({ url: testUrl });
    assert.equal(result.success, true);
    assert.equal(result.provider, 'pikpak');
    assert.ok(result.folders.length > 0 || result.files.length > 0);
  });

  await t.test('Live TeraBox browse integration test', async () => {
    const testUrl = 'https://www.1024tera.com/wap/share/filelist?surl=hTxgQRAswioeGdZuZc18Rw&path=%2F0b%2FKINORA%20EXCLUSIVE%20-%2FKINORA%2016.04%20-%20TG%20%40homepascolV1&isSelected=true';
    const result = await provider.browseTeraBox({ url: testUrl });
    assert.equal(result.success, true);
    assert.equal(result.provider, 'terabox');
    assert.equal(result.currentDir, '/0b/KINORA EXCLUSIVE -/KINORA 16.04 - TG @homepascolV1');
    assert.ok(result.files.length > 0);
    assert.ok(result.breadcrumbs.length > 1);
  });
});
