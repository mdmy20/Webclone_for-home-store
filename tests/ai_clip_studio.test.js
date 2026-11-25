'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const providers = require('../src/ai-clip-studio/providers');
const renderEngine = require('../src/ai-clip-studio/render-engine');
const subtitles = require('../public/js/ai-clip-studio/subtitles');
const aiEngine = require('../public/js/ai-clip-studio/ai-engine');
const { createAppServer } = require('../src/server');

const ROOT = path.resolve(__dirname, '..');

test('MDY.web.id — Global Watercolor Redesign & AI Clip Studio Verification Suite', async (t) => {
  await t.test('1. Global Abstract Watercolor Texture design tokens, light/dark themes & background system', () => {
    const wcCss = fs.readFileSync(path.join(ROOT, 'public/css/watercolor-theme.css'), 'utf8');
    const html = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');

    const requiredTokens = [
      '#F7F5F0',
      '#FFFFFF',
      '#292B32',
      '#85858D',
      '#C7B9E5',
      '#B9D5E9',
      '#EBC6AD',
      '#C5D2BC',
      '#E8E5DF',
    ];
    for (const hex of requiredTokens) {
      assert.ok(wcCss.includes(hex), `watercolor-theme.css must define required palette token ${hex}`);
    }
    assert.ok(wcCss.includes('html[data-theme="dark"]'), 'Must define consistent charcoal dark theme');
    assert.ok(html.includes('/css/watercolor-theme.css'), 'index.html must load global watercolor-theme.css');
    assert.ok(html.includes('wc-paper-bg') && html.includes('wc-wash-layer') && html.includes('wc-grain-layer') && html.includes('wc-sketch-svg'), 'index.html must include reusable watercolor background canvas');
  });

  await t.test('2. Global navigation order (Home -> Downloader -> Fetch Media -> AI Clip Studio) & routes', () => {
    const html = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
    const routerJs = fs.readFileSync(path.join(ROOT, 'public/js/router.js'), 'utf8');

    const idxHome = html.indexOf('id="navHome"');
    const idxDl = html.indexOf('id="navDownloader"');
    const idxFetch = html.indexOf('id="navFetch"');
    const idxAi = html.indexOf('id="navAiClipStudio"');

    assert.ok(idxHome > 0 && idxDl > idxHome && idxFetch > idxDl && idxAi > idxFetch,
      'Desktop navigation order must be Home -> Downloader -> Fetch Media -> AI Clip Studio');

    assert.ok(routerJs.includes("'/ai-clip-studio'"), 'router.js must define independent /ai-clip-studio route');
    assert.ok(routerJs.includes("'/settings/ai'"), 'router.js must define dedicated /settings/ai route');
    assert.ok(routerJs.includes("'/fetch-media'"), 'router.js must preserve /fetch-media route');
    assert.ok(routerJs.includes("'/downloader'"), 'router.js must preserve /downloader route');
    assert.ok(routerJs.includes("'/video/videostudio'"), 'router.js must preserve /video/videostudio route');
    assert.ok(html.includes('id="viewAiClipStudio"') && html.includes('id="viewAiSettings"'), 'index.html must mount AI Clip Studio and AI Settings view sections');
  });

  await t.test('3. BYOK AI providers, SSRF protection, secret redaction & AES-GCM browser vault', async () => {
    const list = providers.listPublicProviders();
    const ids = list.map((p) => p.id);
    assert.deepEqual(ids, ['gemini', 'openai', 'anthropic', 'deepseek', 'custom']);

    // SSRF & protocol blocking on custom endpoints
    await assert.rejects(() => providers.validateCustomEndpointUrl('http://api.example.com/v1', { skipDns: true }), /HTTPS/i);
    await assert.rejects(() => providers.validateCustomEndpointUrl('https://localhost:8080/v1', { skipDns: true }), /blocked/i);
    await assert.rejects(() => providers.validateCustomEndpointUrl('https://127.0.0.1/v1', { skipDns: true }), /blocked/i);
    await assert.rejects(() => providers.validateCustomEndpointUrl('https://169.254.169.254/latest', { skipDns: true }), /blocked/i);
    await assert.rejects(() => providers.validateCustomEndpointUrl('https://10.0.0.5/v1', { skipDns: true }), /blocked/i);
    await assert.rejects(() => providers.validateCustomEndpointUrl('https://user:pass@api.example.com/v1', { skipDns: true }), /credentials/i);

    const validCustom = await providers.validateCustomEndpointUrl('https://openrouter.ai/api/v1/', { skipDns: true });
    assert.equal(validCustom, 'https://openrouter.ai/api/v1');

    // Secret redaction & masking
    const fakeKey = 'sk-test-secret-998877665544';
    const redacted = providers.redactSecretFromText(`Upstream error with key ${fakeKey}`, fakeKey);
    assert.equal(redacted.includes(fakeKey), false, 'API key must never appear in error output');
    assert.equal(providers.maskApiKey(fakeKey), 'sk-t••••5544');

    // Browser AES-GCM encryption check
    const vaultJs = fs.readFileSync(path.join(ROOT, 'public/js/ai-clip-studio/vault.js'), 'utf8');
    assert.ok(vaultJs.includes("name: 'AES-GCM'") && vaultJs.includes('length: 256'), 'Browser vault must encrypt credentials with AES-GCM 256-bit');
  });

  await t.test('4. Auto Hook categories, Auto Clip timestamp validation & AI Assistant proposals', async () => {
    assert.equal(aiEngine.HOOK_CATEGORIES.length, 7);

    const segments = [
      { start: 0.0, end: 5.0, text: 'First complete sentence here.', speaker: 'Host' },
      { start: 5.0, end: 12.5, text: 'Second complete sentence with key insight!', speaker: 'Host' },
      { start: 12.5, end: 20.0, text: 'Third sentence wraps up the point cleanly.', speaker: 'Guest' },
    ];

    // Invented timestamps beyond mediaDuration (20s) must be rejected; mid-sentence cuts must snap cleanly
    const validated = aiEngine.validateAndSnapClips([
      { startTime: 35, endTime: 55, title: 'Invented Out-of-Bounds Clip', confidenceScore: 99 },
      { startTime: 6.2, endTime: 18.1, title: 'Mid-Sentence Cut Clip', confidenceScore: 88, rationale: 'Key insight' },
    ], 20, segments);

    assert.equal(validated.length, 1, 'Out-of-bounds invented clip must be rejected');
    assert.equal(validated[0].startTime, 5.0, 'Start time must snap to sentence start (5.0s)');
    assert.equal(validated[0].endTime, 20.0, 'End time must snap to sentence end (20.0s)');
    assert.equal(validated[0].duration, 15.0);
    assert.ok(validated[0].transcript.includes('Second complete sentence'));

    // Local assistant structured proposal
    const proposal = aiEngine.parseLocalAssistantCommand('Remove long pauses, zoom in on emphasis, and make pacing faster');
    assert.equal(proposal.destructive, true);
    assert.ok(proposal.operations.length >= 3);
  });

  await t.test('5. Auto Subtitles SRT/VTT round-trip & word-level timing', () => {
    const segs = [
      { start: 1.5, end: 4.5, speaker: 'Host', text: 'Welcome to MDY AI Clip Studio.' },
      { start: 5.0, end: 9.0, speaker: 'Host', text: 'Create vertical clips effortlessly.' },
    ];
    const srt = subtitles.toSrt(segs);
    assert.ok(srt.includes('00:00:01,500 --> 00:00:04,500'));
    const vtt = subtitles.toVtt(segs);
    assert.ok(vtt.startsWith('WEBVTT') && vtt.includes('00:00:05.000 --> 00:00:09.000'));

    const parsed = subtitles.parseSrtOrVtt(srt);
    assert.equal(parsed.length, 2);
    assert.ok(parsed[0].words.length >= 5, 'Word-level timestamps must be populated');

    // Relative offset slicing for clipped segment (starting at 5s)
    const clippedSrt = subtitles.toSrt(segs, 5.0, 9.0);
    assert.ok(clippedSrt.includes('00:00:00,000 --> 00:00:04,000'));
  });

  await t.test('6. .mdyclips project format never embeds raw video binaries', () => {
    const storeJs = fs.readFileSync(path.join(ROOT, 'public/js/ai-clip-studio/project-store.js'), 'utf8');
    assert.ok(storeJs.includes("format: 'mdyclips'"), 'Project store must use .mdyclips format');
    assert.ok(storeJs.includes("k === 'videoBlob'") && storeJs.includes("k === 'binaryData'"), 'Sanitizer must strip video binaries from .mdyclips files');
  });

  await t.test('7. Live Server API: /api/v1/ai/providers, key enforcement & real FFmpeg 9:16 clip render + ffprobe verify', async () => {
    const app = createAppServer({ startWorkers: false });
    await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
    const port = app.server.address().port;
    const base = `http://127.0.0.1:${port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mdy-clip-test-'));

    try {
      // 7a. Public provider catalog
      const provRes = await fetch(`${base}/api/v1/ai/providers`);
      assert.equal(provRes.status, 200);
      const provJson = await provRes.json();
      assert.equal(provJson.ok, true);
      assert.equal(provJson.providers.length, 5);

      // 7b. Missing BYOK key rejected cleanly
      const noKeyRes = await fetch(`${base}/api/v1/ai/test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider: 'openai' }),
      });
      assert.equal(noKeyRes.status, 400);

      // 7c. Real FFmpeg 16:9 -> 9:16 vertical clip render with SRT subtitles
      const srcMp4 = path.join(tmpDir, 'source_16x9.mp4');
      execFileSync('ffmpeg', [
        '-hide_banner', '-loglevel', 'error', '-y',
        '-f', 'lavfi', '-i', 'testsrc=duration=3:size=640x360:rate=24',
        '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3',
        '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
        '-c:a', 'aac', '-b:a', '96k', '-ar', '44100', '-ac', '2',
        srcMp4,
      ], { timeout: 30_000 });

      const videoBytes = fs.readFileSync(srcMp4);
      const opts = {
        title: 'Test_Vertical_Clip',
        startTime: 0.2,
        endTime: 2.2,
        aspectRatio: '9:16',
        resolution: '720p',
        cropFocusX: 0.5,
        cropFocusY: 0.45,
        zoomFactor: 1.1,
        color: { brightness: 0.02, contrast: 1.05, saturation: 1.1 },
        subtitlesSrt: '1\n00:00:00,000 --> 00:00:01,800\nMDY AI Clip Studio Test\n',
      };

      const startRes = await fetch(`${base}/api/v1/clips/render`, {
        method: 'POST',
        headers: {
          'Content-Type': 'video/mp4',
          'X-Clip-Options': Buffer.from(JSON.stringify(opts), 'utf8').toString('base64'),
        },
        body: videoBytes,
      });
      assert.equal(startRes.status, 202);
      const startJson = await startRes.json();
      assert.ok(startJson.ok && startJson.job.jobId);

      // Poll until READY
      let finalJob = startJson.job;
      for (let i = 0; i < 40; i++) {
        await new Promise((r) => setTimeout(r, 250));
        const stRes = await fetch(`${base}/api/v1/clips/render/${startJson.job.jobId}`);
        const stJson = await stRes.json();
        finalJob = stJson.job;
        if (['READY', 'FAILED', 'CANCELLED'].includes(finalJob.status)) break;
      }
      assert.equal(finalJob.status, 'READY', `Render job must complete cleanly (got ${finalJob.status}: ${finalJob.error || ''})`);
      assert.ok(finalJob.downloadUrl);

      // Download and probe rendered MP4
      const dlRes = await fetch(`${base}${finalJob.downloadUrl}`);
      assert.equal(dlRes.status, 200);
      const outBuf = Buffer.from(await dlRes.arrayBuffer());
      assert.ok(outBuf.length > 5000, 'Rendered MP4 must be a real playable file');

      const outMp4 = path.join(tmpDir, 'rendered_9x16.mp4');
      fs.writeFileSync(outMp4, outBuf);
      const probed = JSON.parse(execFileSync('ffprobe', [
        '-v', 'error', '-show_format', '-show_streams', '-of', 'json', outMp4,
      ], { encoding: 'utf8' }));

      const vStream = probed.streams.find((s) => s.codec_type === 'video');
      const aStream = probed.streams.find((s) => s.codec_type === 'audio');
      assert.equal(vStream.codec_name, 'h264');
      assert.equal(vStream.pix_fmt, 'yuv420p');
      assert.equal(vStream.width, 720);
      assert.equal(vStream.height, 1280);
      assert.equal(aStream.codec_name, 'aac');
    } finally {
      renderEngine.cleanupExpiredRenderJobs();
      await app.close();
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {}
    }
  });

  await t.test('8. tiksavegram Liquid Glass x Hand-Drawn Sketch branding across all 8 surfaces (strict lowercase)', () => {
    const html = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
    const brandCss = fs.readFileSync(path.join(ROOT, 'public/css/tiksavegram-brand.css'), 'utf8');
    const brandJs = fs.readFileSync(path.join(ROOT, 'public/js/tiksavegram-brand.js'), 'utf8');
    const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/manifest.webmanifest'), 'utf8'));

    // Zero legacy GIF/WebP logos or capitalized Tiksavegram/TikSaveGram in UI
    assert.equal(html.includes('tiksavegram-logo.gif'), false, 'Legacy gif logo must not remain in index.html');
    assert.equal(html.includes('tiksavegram-logo.webp'), false, 'Legacy webp logo must not remain in index.html');
    assert.equal(html.includes('TikSaveGram'), false, 'Brand must never use capitalized TikSaveGram');
    assert.equal(html.includes('Tiksavegram'), false, 'Brand must never use capitalized Tiksavegram');

    // All 8 surfaces present in index.html
    assert.ok(html.includes('/assets/tiksavegram-favicon.svg'), 'Browser SVG favicon must be linked');
    assert.ok(html.includes('/assets/tiksavegram-icon-192.png'), 'Apple/PNG icon must be linked');
    assert.ok(html.includes('/manifest.webmanifest'), 'PWA manifest must be linked');
    assert.ok(html.includes('id="tsgBootLoader"'), 'Loading screen must exist');
    assert.ok(html.includes('data-tsg-loader'), 'Downloader analyzing sketch-stroke loader must exist');
    assert.ok(html.includes('tsg-downloader-badge-row'), 'Downloader workspace must show tiksavegram brand header');

    const logoMounts = html.match(/data-tsg-logo/g) || [];
    assert.ok(logoMounts.length >= 6, `Expected >= 6 reusable [data-tsg-logo] mounts (boot, navbar, mobile drawer, hero, downloader, footer), got ${logoMounts.length}`);

    // CSS tokens, strict lowercase, liquid glass & sketch animations
    for (const token of ['--tsg-glass-bg', '--tsg-glass-blur', '--tsg-glass-radius', 'text-transform: lowercase', 'tsgGlassSweep', 'tsgSketchDraw', 'tsgLiquidShimmer']) {
      assert.ok(brandCss.includes(token), `tiksavegram-brand.css must define ${token}`);
    }
    assert.ok(brandJs.includes('tiksave</span><span class="tsg-word-gram">gram</span>'), 'Wordmark must split charcoal tiksave and gradient gram in strict lowercase');

    // PWA manifest & SVG/PNG asset integrity
    assert.equal(manifest.short_name, 'tiksavegram');
    assert.equal(manifest.background_color, '#F7F5F0');
    for (const asset of ['public/assets/tiksavegram-icon.svg', 'public/assets/tiksavegram-favicon.svg', 'public/assets/tiksavegram-icon-192.png', 'public/assets/tiksavegram-icon-512.png']) {
      assert.ok(fs.existsSync(path.join(ROOT, asset)) && fs.statSync(path.join(ROOT, asset)).size > 200, `Asset ${asset} must exist and be non-empty`);
    }
  });
});

