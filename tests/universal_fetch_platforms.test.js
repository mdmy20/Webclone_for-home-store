'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const http = require('node:http');

const {
  isSafeUrl,
  isTikTokUrl,
  isInstagramUrl,
  isThreadsUrl,
  isFacebookUrl,
  isTwitterUrl,
  isRedditUrl,
  isPinterestUrl,
  isYouTubeUrl,
  isVimeoUrl,
  isDailymotionUrl,
  isTwitchUrl,
  isStreamableUrl,
  isEpornerUrl,
  isRedgifsUrl,
  isXhamsterUrl,
  isXvideosUrl,
  isPeachrUrl,
  isJwplyrUrl,
  isSpankbangUrl,
  isPornhubUrl,
  isPimpbunnyUrl,
  isPinayflixUrl,
  isVkUrl,
  isCamwhoresUrl,
  isSimpbunUrl,
  isNotfansUrl,
  isSlicedriveUrl,
  isUscinemaUrl,
  isTeraboxUrl,
  isMegaUrl,
  analyzeUniversalFetch,
  parseHtml5Video,
  parseSpankbangHtml,
  buildStandardResult,
  convertYtDlpInfoToSources,
} = require('../src/providers/universalFetchProvider');

const { createAppServer } = require('../src/server');

test('Universal Fetch: Multi-Platform Website Recognition Suite', async (t) => {
  await t.test('Platform URL Auto-Recognition: Social Media', () => {
    // TikTok
    assert.equal(isTikTokUrl('https://www.tiktok.com/@user/video/1234567890'), true);
    assert.equal(isTikTokUrl('https://vm.tiktok.com/ZM8XXXXXX/'), true);
    assert.equal(isTikTokUrl('https://vt.tiktok.com/ZS8XXXXXX/'), true);
    assert.equal(isTikTokUrl('https://example.com/tiktok'), false);

    // Instagram & Threads
    assert.equal(isInstagramUrl('https://www.instagram.com/reel/C3b1234567/'), true);
    assert.equal(isInstagramUrl('https://instagram.com/p/C3b1234567/'), true);
    assert.equal(isInstagramUrl('https://ddinstagram.com/p/C3b1234567/'), true);
    assert.equal(isThreadsUrl('https://www.threads.net/@user/post/C3b1234567'), true);
    assert.equal(isThreadsUrl('https://threads.com/@user/post/C3b1234567'), true);
    assert.equal(isInstagramUrl('https://example.com/instagram'), false);

    // Facebook
    assert.equal(isFacebookUrl('https://www.facebook.com/watch/?v=1234567890'), true);
    assert.equal(isFacebookUrl('https://fb.watch/abcdef123/'), true);
    assert.equal(isFacebookUrl('https://m.facebook.com/story.php?story_fbid=123'), true);
    assert.equal(isFacebookUrl('https://example.com/facebook'), false);

    // X / Twitter
    assert.equal(isTwitterUrl('https://twitter.com/user/status/1234567890123456789'), true);
    assert.equal(isTwitterUrl('https://x.com/user/status/1234567890123456789'), true);
    assert.equal(isTwitterUrl('https://fxtwitter.com/user/status/1234567890123456789'), true);
    assert.equal(isTwitterUrl('https://vxtwitter.com/user/status/1234567890123456789'), true);
    assert.equal(isTwitterUrl('https://example.com/twitter'), false);

    // Reddit
    assert.equal(isRedditUrl('https://www.reddit.com/r/videos/comments/12345/awesome_video/'), true);
    assert.equal(isRedditUrl('https://redd.it/12345'), true);
    assert.equal(isRedditUrl('https://v.redd.it/abcdef123456'), true);
    assert.equal(isRedditUrl('https://example.com/reddit'), false);

    // Pinterest
    assert.equal(isPinterestUrl('https://www.pinterest.com/pin/123456789012345/'), true);
    assert.equal(isPinterestUrl('https://pin.it/7abcdef'), true);
    assert.equal(isPinterestUrl('https://example.com/pinterest'), false);
  });

  await t.test('Platform URL Auto-Recognition: Video Platforms', () => {
    // YouTube
    assert.equal(isYouTubeUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), true);
    assert.equal(isYouTubeUrl('https://youtu.be/dQw4w9WgXcQ'), true);
    assert.equal(isYouTubeUrl('https://m.youtube.com/watch?v=dQw4w9WgXcQ'), true);
    assert.equal(isYouTubeUrl('https://example.com/youtube'), false);

    // Vimeo
    assert.equal(isVimeoUrl('https://vimeo.com/76979871'), true);
    assert.equal(isVimeoUrl('https://player.vimeo.com/video/76979871'), true);
    assert.equal(isVimeoUrl('https://example.com/vimeo'), false);

    // Dailymotion
    assert.equal(isDailymotionUrl('https://www.dailymotion.com/video/x8abcdef'), true);
    assert.equal(isDailymotionUrl('https://dai.ly/x8abcdef'), true);
    assert.equal(isDailymotionUrl('https://example.com/dailymotion'), false);

    // Twitch
    assert.equal(isTwitchUrl('https://www.twitch.tv/videos/1234567890'), true);
    assert.equal(isTwitchUrl('https://clips.twitch.tv/AwesomeClipName-12345'), true);
    assert.equal(isTwitchUrl('https://example.com/twitch'), false);

    // Streamable
    assert.equal(isStreamableUrl('https://streamable.com/moo83'), true);
    assert.equal(isStreamableUrl('https://example.com/streamable'), false);
  });

  await t.test('Platform URL Auto-Recognition: Adult & Video Hosting Websites', () => {
    // ePorner
    assert.equal(isEpornerUrl('https://www.eporner.com/video-AbCdEf123/sample-title/'), true);
    assert.equal(isEpornerUrl('https://eporner.com/hd-porn/12345/'), true);
    assert.equal(isEpornerUrl('https://example.com/eporner'), false);

    // RedGIFs
    assert.equal(isRedgifsUrl('https://www.redgifs.com/watch/anotherweeferret'), true);
    assert.equal(isRedgifsUrl('https://redgifs.com/watch/cleverwildtiger'), true);
    assert.equal(isRedgifsUrl('https://example.com/redgifs'), false);

    // XHamster & XVideos
    assert.equal(isXhamsterUrl('https://xhamster.com/videos/sample-video-123'), true);
    assert.equal(isXvideosUrl('https://www.xvideos.com/video12345/sample_clip'), true);
    assert.equal(isXvideosUrl('https://www.xnxx.com/video-12345/sample_clip'), true);

    // Peachr, JW Player, Slicedrive, USCinema, TeraBox, MEGA
    assert.equal(isPeachrUrl('https://peachr.tv/s/1d31443'), true);
    assert.equal(isJwplyrUrl('https://jwplyr.com/e/idzqg0uqcttz'), true);
    assert.equal(isSlicedriveUrl('https://cdn.slicedrive.my.id/#/J172Hi.mp4'), true);
    assert.equal(isUscinemaUrl('https://play.uscinema.space/embed/U7XOEQ1v1.mp4'), true);
    assert.equal(isTeraboxUrl('https://www.terabox.com/s/1abcdefg123'), true);
    assert.equal(isMegaUrl('https://mega.nz/file/sample#key123'), true);
  });
});

test('Universal Fetch: Quality Mapping & No Upscaling Validation', async (t) => {
  await t.test('buildStandardResult: accurately exposes available resolutions without fake upscaling', async () => {
    const mockSources = [
      { url: 'https://cdn.example.com/master_4k.mp4', quality: '2160p', label: '2160p 4K UHD', format: 'mp4', height: 2160 },
      { url: 'https://cdn.example.com/1080p.mp4', quality: '1080p', label: '1080p FHD', format: 'mp4', height: 1080 },
      { url: 'https://cdn.example.com/720p.mp4', quality: '720p', label: '720p HD', format: 'mp4', height: 720 },
      { url: 'https://cdn.example.com/480p.mp4', quality: '480p', label: '480p SD', format: 'mp4', height: 480 },
      { url: 'https://cdn.example.com/audio.mp3', quality: 'Audio', label: 'Audio Track', format: 'mp3', height: 0 },
    ];

    const result = await buildStandardResult({
      title: 'Real 4K Nature Video',
      author: 'Nature Channel',
      duration: '5:00',
      thumbnail: 'https://cdn.example.com/thumb.jpg',
      platform: 'universal',
      sourceUrl: 'https://example.com/watch?v=nature4k',
      sources: mockSources,
    });

    assert.equal(result.status, 'success');
    assert.equal(result.success, true);
    assert.equal(result.pageTitle, 'Real 4K Nature Video');
    assert.ok(Array.isArray(result.detectedMedia));
    assert.ok(Array.isArray(result.data.variants));

    // Verify 4K variant exists
    const q4k = result.data.variants.find(v => v.id === '2160p');
    assert.ok(q4k, '2160p variant must exist for real 4K source');
    assert.equal(q4k.quality, '2160p');
    assert.equal(q4k.displayTag, '4K 2160P');

    // Verify 1080p variant exists
    const q1080 = result.data.variants.find(v => v.id === '1080p');
    assert.ok(q1080, '1080p variant must exist');

    // Verify 720p variant exists
    const q720 = result.data.variants.find(v => v.id === '720p');
    assert.ok(q720, '720p variant must exist');

    // Verify 480p variant exists
    const q480 = result.data.variants.find(v => v.id === '480p');
    assert.ok(q480, '480p variant must exist');

    // Verify Audio variant exists
    const qAudio = result.data.variants.find(v => v.id === 'audio');
    assert.ok(qAudio, 'Audio variant must exist');
    assert.equal(qAudio.format, 'mp3');

    // Verify detectedMedia contains identical items for frontend rendering
    assert.equal(result.detectedMedia.length, result.data.variants.length);
    assert.ok(result.detectedMedia.some(m => m.format === 'MP4'));
    assert.ok(result.detectedMedia.some(m => m.format === 'MP3'));
  });

  await t.test('buildStandardResult: 720p only source does NOT fabricate 4K or 1080p', async () => {
    const mock720pSources = [
      { url: 'https://cdn.example.com/video_720p.mp4', quality: '720p', label: '720p HD', format: 'mp4', height: 720 },
      { url: 'https://cdn.example.com/video_360p.mp4', quality: '360p', label: '360p SD', format: 'mp4', height: 360 },
    ];

    const result = await buildStandardResult({
      title: '720p Clip',
      author: 'Creator',
      duration: '1:00',
      thumbnail: '',
      platform: 'html5',
      sourceUrl: 'https://example.com/clip720',
      sources: mock720pSources,
    });

    assert.equal(result.data.variants.some(v => v.id === '2160p'), false, '4K must NOT be advertised');
    assert.equal(result.data.variants.some(v => v.id === '1440p'), false, '1440p must NOT be advertised');
    assert.equal(result.data.variants.some(v => v.id === '1080p'), false, '1080p must NOT be advertised');
    assert.equal(result.data.variants.some(v => v.id === '720p'), true, '720p must be available');
    assert.equal(result.data.variants.some(v => v.id === '360p'), true, '360p must be available');
  });

  await t.test('convertYtDlpInfoToSources: maps resolutions faithfully', () => {
    const mockYtDlp = {
      title: 'Test Stream Video',
      url: null,
      formats: [
        { format_id: '1', url: 'https://cdn.test/audio.m4a', acodec: 'aac', vcodec: 'none', abr: 128 },
        { format_id: '2', url: 'https://cdn.test/1080p.mp4', acodec: 'aac', vcodec: 'h264', height: 1080, width: 1920, ext: 'mp4' },
        { format_id: '3', url: 'https://cdn.test/720p.mp4', acodec: 'aac', vcodec: 'h264', height: 720, width: 1280, ext: 'mp4' },
        { format_id: '4', url: 'https://cdn.test/480p.mp4', acodec: 'aac', vcodec: 'h264', height: 480, width: 854, ext: 'mp4' },
      ],
    };

    const sources = convertYtDlpInfoToSources(mockYtDlp, 'https://example.com/');
    assert.ok(sources.some(s => s.quality === '1080p'));
    assert.ok(sources.some(s => s.quality === '720p'));
    assert.ok(sources.some(s => s.quality === '480p'));
    assert.ok(sources.some(s => s.quality === 'Audio'));
    assert.equal(sources.some(s => s.quality === '2160p'), false, 'No fake 4K');
  });
});

test('Universal Fetch: DASH (.mpd), HLS (.m3u8), and HTML5 Stream Support', async (t) => {
  await t.test('HTML5 Parser: detects DASH (.mpd) stream correctly', () => {
    const html = `
      <html>
        <head><title>DASH Streaming Player</title></head>
        <body>
          <video controls>
            <source src="https://cdn.example.com/manifest.mpd" type="application/dash+xml" />
          </video>
        </body>
      </html>
    `;

    const parsed = parseHtml5Video(html, 'https://example.com/dash-player');
    assert.ok(parsed, 'DASH HTML must be parsed');
    assert.equal(parsed.title, 'DASH Streaming Player');
    assert.equal(parsed.sources.length, 1);
    assert.equal(parsed.sources[0].format, 'mpd');
    assert.equal(parsed.sources[0].url, 'https://cdn.example.com/manifest.mpd');
  });

  await t.test('HTML5 Parser: detects JSON-LD VideoObject with contentUrl', () => {
    const html = `
      <html>
        <head>
          <script type="application/ld+json">
          {
            "@context": "https://schema.org",
            "@type": "VideoObject",
            "name": "Educational Animation",
            "thumbnailUrl": "https://cdn.example.com/thumb.jpg",
            "contentUrl": "https://cdn.example.com/animation_1080p.mp4"
          }
          </script>
        </head>
        <body></body>
      </html>
    `;

    const parsed = parseHtml5Video(html, 'https://example.com/lesson');
    assert.ok(parsed);
    assert.equal(parsed.sources.some(s => s.url === 'https://cdn.example.com/animation_1080p.mp4'), true);
  });
});

test('Universal Fetch: Server Integration /api/fetch-media/scan', async (t) => {
  let appInstance;
  let baseUrl;

  t.before(async () => {
    appInstance = createAppServer({ startWorkers: false });
    await new Promise((resolve) => appInstance.server.listen(0, '127.0.0.1', resolve));
    const port = appInstance.server.address().port;
    baseUrl = `http://127.0.0.1:${port}`;
  });

  t.after(async () => {
    if (appInstance?.server) {
      await new Promise((resolve) => appInstance.server.close(resolve));
    }
  });

  await t.test('Direct MP4 Stream URL: Returns 200 with both status=success and success=true', async () => {
    const testUrl = 'https://cdn.example.com/videos/sample_presentation.mp4';
    const res = await fetch(`${baseUrl}/api/fetch-media/scan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: testUrl }),
    });

    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.status, 'success');
    assert.equal(data.success, true);
    assert.equal(data.pageTitle, 'sample_presentation');
    assert.ok(Array.isArray(data.detectedMedia));
    assert.ok(data.detectedMedia.length >= 1);
    assert.equal(data.detectedMedia[0].format, 'MP4');
  });

  await t.test('SSRF Protection: Rejects internal/localhost URLs', async () => {
    const res = await fetch(`${baseUrl}/api/fetch-media/scan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'http://169.254.169.254/latest/meta-data' }),
    });

    assert.equal(res.status, 400);
    const data = await res.json();
    assert.equal(data.error.code, 'INVALID_URL');
  });
});

test('Pinayflix Support & 4K/2K Quality Options Verification Suite', async (t) => {
  await t.test('Pinayflix Domain Variants Auto-Recognition', () => {
    assert.equal(isPinayflixUrl('https://pinayflix.com/video/12345'), true);
    assert.equal(isPinayflixUrl('https://pinayflix.sa/video/sample-clip/'), true);
    assert.equal(isPinayflixUrl('https://pinayflix.ac/watch/test-video/'), true);
    assert.equal(isPinayflixUrl('https://pinayflix.biz/video/abc/'), true);
    assert.equal(isPinayflixUrl('https://watchpinayflix.com/videoid=141421/'), true);
    assert.equal(isPinayflixUrl('https://pinayflix.vip/v/999'), true);
    assert.equal(isPinayflixUrl('https://example.com/not-pinay'), false);
  });

  await t.test('SpankBang: Exposes 4K, 2K, 1080p, 720p without collapsing', async () => {
    const spankHtml = `
      <html>
      <head><title>Awesome Video - SpankBang</title></head>
      <body>
        <script>
          var stream_data = {
            "4k": ["https://sb-cd.com/stream/4k/video.mp4"],
            "2k": ["https://sb-cd.com/stream/2k/video.mp4"],
            "1080p": ["https://sb-cd.com/stream/1080p/video.mp4"],
            "720p": ["https://sb-cd.com/stream/720p/video.mp4"],
            "480p": ["https://sb-cd.com/stream/480p/video.mp4"]
          };
        </script>
      </body>
      </html>
    `;
    const parsed = parseSpankbangHtml(spankHtml, 'https://spankbang.com/test-vid');
    assert.ok(parsed);
    assert.ok(parsed.sources.length >= 4);

    const standard = await buildStandardResult({
      title: parsed.title,
      author: 'SpankBang',
      duration: '10:00',
      thumbnail: 'https://example.com/thumb.jpg',
      platform: 'spankbang',
      sourceUrl: 'https://spankbang.com/test-vid',
      sources: parsed.sources,
      referer: 'https://spankbang.com/',
      customVariants: true,
    });

    const variantsList = standard.data.variants || standard.detectedMedia;
    const qualities = variantsList.map(v => v.quality);
    assert.ok(qualities.includes('2160p') || qualities.includes('4k'));
    assert.ok(qualities.includes('1440p') || qualities.includes('2k'));
    assert.ok(qualities.includes('1080p'));
    assert.ok(qualities.includes('720p'));

    const displayTags = variantsList.map(v => v.displayTag);
    assert.ok(displayTags.includes('4K 2160P'));
    assert.ok(displayTags.includes('2K 1440P'));
  });

  await t.test('PimpBunny & Eporner: 4K (2160p) and 2K (1440p) are prominently preserved', async () => {
    const sources = [
      { url: 'https://cdn.example.com/4k.mp4', quality: '2160p', displayTag: '4K 2160P', label: 'MP4 2160p (4K Ultra HD)', format: 'mp4' },
      { url: 'https://cdn.example.com/2k.mp4', quality: '1440p', displayTag: '2K 1440P', label: 'MP4 1440p (2K Quad HD)', format: 'mp4' },
      { url: 'https://cdn.example.com/1080p.mp4', quality: '1080p', displayTag: 'HD 1080P', label: 'MP4 1080p (Full HD)', format: 'mp4' },
      { url: 'https://cdn.example.com/720p.mp4', quality: '720p', displayTag: 'HD 720P', label: 'MP4 720p (High Definition)', format: 'mp4' },
    ];

    const res = await buildStandardResult({
      title: 'High Resolution Media',
      author: 'Creator',
      duration: '5:00',
      thumbnail: 'https://example.com/thumb.jpg',
      platform: 'pimpbunny',
      sourceUrl: 'https://pimpbunny.com/videos/123/sample/',
      sources,
      referer: 'https://pimpbunny.com/',
      customVariants: true,
    });

    const resVariants = res.data.variants || res.detectedMedia;
    assert.equal(resVariants.length, 4);
    assert.equal(resVariants[0].displayTag, '4K 2160P');
    assert.equal(resVariants[1].displayTag, '2K 1440P');
    assert.equal(resVariants[2].displayTag, 'HD 1080P');
    assert.equal(resVariants[3].displayTag, 'HD 720P');
  });
});

test('Universal Fetch: VK Multi-Video Wall, Camwhores, Inwporn, Lumierecore, Cyberlumina, Naiwrap, Kantotin Verification Suite', async (t) => {
  await t.test('Platform Recognition: VK (vk.com, vk.ru, vkvideo.ru) and Camwhores', () => {
    // VK Wall & Videos
    assert.equal(isVkUrl('https://m.vk.ru/wall609932243_538'), true);
    assert.equal(isVkUrl('https://vk.com/wall609932243_538'), true);
    assert.equal(isVkUrl('https://m.vkvideo.ru/video648740229_456239126'), true);
    assert.equal(isVkUrl('https://vkvideo.ru/video648740229_456239126'), true);
    assert.equal(isVkUrl('https://vk.ru/video648740229_456239126'), true);
    assert.equal(isVkUrl('https://vk.com/video648740229_456239126'), true);
    assert.equal(isVkUrl('https://example.com/not-vk'), false);

    // Camwhores
    assert.equal(isCamwhoresUrl('https://www.camwhores.tv/videos/12211781/juniijune69-thai-asian-onlyfan-dildo-in-pussy-pvt-show/'), true);
    assert.equal(isCamwhoresUrl('https://camwhores.tv/videos/14719742/jezzi-xo-dildo-riding/'), true);
    assert.equal(isCamwhoresUrl('https://example.com/not-camwhores'), false);
  });

  await t.test('HTML5 Parser: Schema.org Microdata (<meta itemprop="contentURL">) Detection (Kantotin / WP style)', () => {
    const html = `
      <!DOCTYPE html>
      <html>
        <head>
          <title>Kantotin Video Post</title>
          <meta itemprop="name" content="Hot Model Clip" />
          <meta itemprop="contentURL" content="https://abplayer.xyz/v/embed-123.mp4" />
          <meta itemprop="thumbnailUrl" content="https://abplayer.xyz/thumb.jpg" />
        </head>
        <body>
          <div class="content">Sample post</div>
        </body>
      </html>
    `;
    const parsed = parseHtml5Video(html, 'https://kantotin.cam/video-post/');
    assert.ok(parsed, 'Microdata HTML must be parsed');
    assert.equal(parsed.sources.some(s => s.url === 'https://abplayer.xyz/v/embed-123.mp4'), true);
    assert.equal(parsed.thumbnail, 'https://abplayer.xyz/thumb.jpg');
  });

  await t.test('HTML5 Parser: Direct Video Tag Source Detection (Naiwrap style)', () => {
    const html = `
      <!DOCTYPE html>
      <html>
        <head>
          <title>Naiwrap Video - NaiWrap</title>
        </head>
        <body>
          <div class="video-container">
            <video controls preload="metadata">
              <source src="https://naiwrap.com/wp-content/uploads/2024/05/sample-video.mp4" type="video/mp4">
            </video>
          </div>
        </body>
      </html>
    `;
    const parsed = parseHtml5Video(html, 'https://naiwrap.com/sample-post/');
    assert.ok(parsed, 'Naiwrap video HTML must be parsed');
    assert.equal(parsed.sources.some(s => s.url.includes('sample-video.mp4')), true);
    assert.equal(parsed.sources[0].format, 'mp4');
  });

  await t.test('HTML5 Parser: PLAYER_MASTER_URL Detection (Cyberlumina / Olf-thai style)', () => {
    const html = `
      <!DOCTYPE html>
      <html>
        <head><title>Olf-thai Video Player</title></head>
        <body>
          <script>
            const PLAYER_MASTER_URL = "https://cyberlumina.com/master/6b68a8dc-sample-uuid";
          </script>
        </body>
      </html>
    `;
    const parsed = parseHtml5Video(html, 'https://cyberlumina.com/player?id=123');
    assert.ok(parsed, 'Cyberlumina PLAYER_MASTER_URL must be detected');
    assert.equal(parsed.sources.some(s => s.url === 'https://cyberlumina.com/master/6b68a8dc-sample-uuid'), true);
    assert.equal(parsed.sources[0].format, 'm3u8');
  });

  await t.test('VK Multi-Video Wall: buildStandardResult creates multi-video variants', async () => {
    const multiSources = [
      { url: 'https://vk.com/video_1_720.mp4', quality: '720p', displayTag: 'VIDEO 1/2 • 720P', label: 'Video 1/2: Clip One (720p)', format: 'mp4', height: 720 },
      { url: 'https://vk.com/video_1_480.mp4', quality: '480p', displayTag: 'VIDEO 1/2 • 480P', label: 'Video 1/2: Clip One (480p)', format: 'mp4', height: 480 },
      { url: 'https://vk.com/video_2_720.mp4', quality: '720p', displayTag: 'VIDEO 2/2 • 720P', label: 'Video 2/2: Clip Two (720p)', format: 'mp4', height: 720 },
      { url: 'https://vk.com/video_2_360.mp4', quality: '360p', displayTag: 'VIDEO 2/2 • 360P', label: 'Video 2/2: Clip Two (360p)', format: 'mp4', height: 360 },
    ];

    const result = await buildStandardResult({
      title: 'VK Wall Post (2 Videos)',
      author: 'VK Community',
      duration: '',
      thumbnail: 'https://vk.com/thumb.jpg',
      platform: 'vk',
      sourceUrl: 'https://m.vk.ru/wall609932243_538',
      sources: multiSources,
      referer: 'https://vk.com/',
      customVariants: true,
    });

    assert.equal(result.status, 'success');
    assert.equal(result.data.variants.length, 4);
    assert.equal(result.data.variants[0].displayTag, 'VIDEO 1/2 • 720P');
    assert.equal(result.data.variants[2].displayTag, 'VIDEO 2/2 • 720P');
  });

  await t.test('SimpBun & NotFans: URL Detection and Live Extraction', async () => {
    // 1. Detection
    assert.equal(isSimpbunUrl('https://simpbun.com/videos/3qmgie81tpu/mingdekza-merryxming-mingsoraxx'), true);
    assert.equal(isSimpbunUrl('https://simpbun.com/videos/xyz'), true);
    assert.equal(isSimpbunUrl('https://example.com/simpbun'), false);

    assert.equal(isNotfansUrl('https://notfans.com/videos/133436/babyjey-jezzi-xo-gets-naked-onlyfans/'), true);
    assert.equal(isNotfansUrl('https://notfans.com/videos/999/test'), true);
    assert.equal(isNotfansUrl('https://example.com/notfans'), false);

    // 2. Live SimpBun Extraction
    const simpbunUrl = 'https://simpbun.com/videos/3qmgie81tpu/mingdekza-merryxming-mingsoraxx';
    const sResult = await analyzeUniversalFetch(simpbunUrl);
    assert.equal(sResult.success, true);
    assert.equal(sResult.platform, 'simpbun');
    assert.ok(sResult.data.variants.length >= 1, 'SimpBun must have at least 1 video stream');
    assert.ok(sResult.data.variants.some(v => v.url.includes('.mp4')), 'SimpBun stream must be MP4');

    // 3. Live NotFans Extraction
    const notfansUrl = 'https://notfans.com/videos/133436/babyjey-jezzi-xo-gets-naked-onlyfans/';
    const nResult = await analyzeUniversalFetch(notfansUrl);
    assert.equal(nResult.success, true);
    assert.equal(nResult.platform, 'notfans');
    assert.ok(nResult.data.variants.length >= 1, 'NotFans must have at least 1 video stream');
    assert.ok(nResult.data.variants.some(v => v.url.includes('.mp4') || v.url.includes('remote_control.php')), 'NotFans stream must be MP4 CDN URL');
  });
});


