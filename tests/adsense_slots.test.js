'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');

test('Google AdSense Compact & Responsive Slot Verification Suite', async (t) => {
  const indexHtml = fs.readFileSync(path.resolve('public/index.html'), 'utf8');
  const stylesCss = fs.readFileSync(path.resolve('public/styles.css'), 'utf8');
  const adsTxt = fs.readFileSync(path.resolve('public/ads.txt'), 'utf8').trim();

  await t.test('1. Core AdSense Verification, Script & ads.txt Integrity', () => {
    // 1. Script tag in <head> loaded exactly once
    const allAdsenseScripts = indexHtml.match(/pagead2\.googlesyndication\.com\/pagead\/js\/adsbygoogle\.js/g);
    assert.ok(allAdsenseScripts && allAdsenseScripts.length === 1, 'AdSense script must be loaded exactly once globally');
    const scriptMatches = indexHtml.match(/https:\/\/pagead2\.googlesyndication\.com\/pagead\/js\/adsbygoogle\.js\?client=ca-pub-4173955114890278/g);
    assert.ok(scriptMatches && scriptMatches.length === 1, 'AdSense script must use client=ca-pub-4173955114890278');

    // 2. Verification meta tag
    assert.ok(
      indexHtml.includes('<meta name="google-adsense-account" content="ca-pub-4173955114890278">'),
      'Must contain the required verification meta tag with ca-pub-4173955114890278'
    );

    // 3. ads.txt intact & no legacy publisher ID
    assert.equal(adsTxt, 'google.com, pub-4173955114890278, DIRECT, f08c47fec0942fa0');
    assert.equal(indexHtml.includes('6711078190397912'), false, 'Legacy AdSense publisher ID must not remain in index.html');
  });

  await t.test('2. Ad Slot Layout & Horizontal Format Configuration', () => {
    // Top Banner
    assert.ok(
      indexHtml.includes('data-slot-location="top-banner"'),
      'Top Banner slot must exist'
    );
    // In-Content Home
    assert.ok(
      indexHtml.includes('data-slot-location="in-content-home"'),
      'In-Content Home slot must exist'
    );
    // In-Content Fetch
    assert.ok(
      indexHtml.includes('data-slot-location="in-content-fetch"'),
      'In-Content Fetch slot must exist'
    );
    // Bottom Content
    assert.ok(
      indexHtml.includes('data-slot-location="bottom-content"'),
      'Bottom Content slot must exist'
    );
    // Desktop Rail
    assert.ok(
      indexHtml.includes('data-slot-location="sidebar-desktop"'),
      'Desktop Sidebar Rail must exist'
    );

    // Check all banner slots use horizontal format to prevent large 300x250/336x280 squares on mobile
    const horizontalMatches = indexHtml.match(/data-ad-format="horizontal"/g);
    assert.ok(horizontalMatches && horizontalMatches.length >= 4, 'Must have at least 4 horizontal banner ad slots');

    // Check full-width-responsive is disabled so ads stay compactly within page container
    const nonFullWidthMatches = indexHtml.match(/data-full-width-responsive="false"/g);
    assert.ok(nonFullWidthMatches && nonFullWidthMatches.length >= 4, 'Banner slots must set data-full-width-responsive="false"');
  });

  await t.test('3. CSS: No Excessive Min-Heights or Box Placeholders', () => {
    const containerBlockMatch = stylesCss.match(/\.ads-slot-container\s*\{([^}]+)\}/);
    assert.ok(containerBlockMatch, '.ads-slot-container rule must exist in CSS');
    const containerBlock = containerBlockMatch[1];
    assert.ok(containerBlock.includes('background: transparent'), 'Container must have transparent background');
    assert.ok(containerBlock.includes('border: none'), 'Container must have no placeholder border');
    assert.ok(containerBlock.includes('min-height: 0'), 'Container must have min-height 0 to avoid large boxes');

    // Check that unfilled ads collapse cleanly
    assert.ok(
      stylesCss.includes('ins.adsbygoogle[data-ad-status="unfilled"]') &&
      stylesCss.includes('display: none !important'),
      'Must collapse unfilled AdSense slots'
    );

    // Check label styling is compact and neat
    assert.ok(
      stylesCss.includes('.ad-label') &&
      stylesCss.includes('letter-spacing'),
      'Must contain neat .ad-label styling'
    );
  });
});
