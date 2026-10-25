// ==========================================================================
// mdymusic — Unit & Integration Tests for YouTube Data API v3 + YouTubeMusicFilter
// Run with: node --test server/tests/test_youtube_music_api.js
// ==========================================================================

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  YouTubeMusicFilter,
  YouTubeDataApiService,
} = require('../youtube_music_filter');

test('YouTubeMusicFilter.parseIsoDuration parses ISO-8601 durations accurately', () => {
  assert.equal(YouTubeMusicFilter.parseIsoDuration('PT3M42S'), 222);
  assert.equal(YouTubeMusicFilter.parseIsoDuration('PT1H2M5S'), 3725);
  assert.equal(YouTubeMusicFilter.parseIsoDuration('PT45S'), 45);
  assert.equal(YouTubeMusicFilter.parseIsoDuration('PT5M'), 300);
  assert.equal(YouTubeMusicFilter.parseIsoDuration(''), 0);
  assert.equal(YouTubeMusicFilter.parseIsoDuration(null), 0);
});

test('YouTubeMusicFilter avoids false negatives on plain "Artist - Title" & Topic tracks', () => {
  // Plain "Artist - Song Title" without "Official Audio" or "Music Video" in title
  const plainSong = YouTubeMusicFilter.scoreVideo({
    title: 'Nils Frahm - Says',
    channelTitle: 'Erased Tapes',
    description: 'From the album Spaces.',
    categoryId: '10',
    durationSeconds: 498,
    embeddable: true,
    privacyStatus: 'public',
  });
  assert.equal(plainSong.isMusic, true, 'Plain Artist - Title song should pass filter');
  assert.ok(plainSong.score >= 70, `Expected high score for plain song, got ${plainSong.score}`);

  // Topic channel release
  const topicSong = YouTubeMusicFilter.scoreVideo({
    title: 'Veridis Quo',
    channelTitle: 'Daft Punk - Topic',
    description: 'Provided to YouTube by Parlophone France\n\nVeridis Quo · Daft Punk\n\nDiscovery',
    categoryId: '10',
    durationSeconds: 345,
    embeddable: true,
    privacyStatus: 'public',
  });
  assert.equal(topicSong.isMusic, true, 'Topic channel track must pass filter');
  assert.equal(topicSong.score, 100, 'Topic channel + distributor description should score 100');
  assert.equal(topicSong.contentType, 'official_audio');

  // Simple song title on an indie artist channel without hyphen
  const simpleIndie = YouTubeMusicFilter.scoreVideo({
    title: 'Holocene',
    channelTitle: 'Bon Iver',
    description: 'Bon Iver - Bon Iver (2011)',
    categoryId: '10',
    durationSeconds: 337,
    embeddable: true,
    privacyStatus: 'public',
  });
  assert.equal(simpleIndie.isMusic, true, 'Simple track title in Category 10 must not be a false negative');
});

test('YouTubeMusicFilter excludes false positives (gaming, podcasts, tutorials, reactions, vlogs, shorts)', () => {
  const gamingVideo = YouTubeMusicFilter.scoreVideo({
    title: "Minecraft Let's Play Walkthrough Part 9 - Epic Boss Music",
    channelTitle: 'ProGamerHD',
    description: 'Gameplay and stream highlights',
    categoryId: '20',
    durationSeconds: 1240,
  });
  assert.equal(gamingVideo.isMusic, false, 'Gaming walkthrough must be excluded');

  const podcastEpisode = YouTubeMusicFilter.scoreVideo({
    title: 'Full Episode Podcast #108: Interview with Record Producer on Streaming',
    channelTitle: 'Daily Talk Show',
    description: 'Podcast discussion',
    categoryId: '10',
    durationSeconds: 3200,
  });
  assert.equal(podcastEpisode.isMusic, false, 'Podcast / talk show must be excluded');

  const pianoTutorial = YouTubeMusicFilter.scoreVideo({
    title: 'How to Play Clair de Lune - Easy Piano Lesson & Chords Tutorial',
    channelTitle: 'PianoKeys',
    description: 'Step by step tutorial',
    categoryId: '10',
    durationSeconds: 480,
  });
  assert.equal(pianoTutorial.isMusic, false, 'Music tutorial / lesson must be excluded');

  const reactionVideo = YouTubeMusicFilter.scoreVideo({
    title: 'Vocal Coach Reacts to First Time Hearing Radiohead - Nude',
    channelTitle: 'ReactStudio',
    description: 'Reaction and review',
    categoryId: '10',
    durationSeconds: 610,
  });
  assert.equal(reactionVideo.isMusic, false, 'Reaction video must be excluded');

  const vlogVideo = YouTubeMusicFilter.scoreVideo({
    title: 'Day in the Life Vlog: My Morning Routine + Q&A Haul',
    channelTitle: 'LifestyleCreator',
    description: 'Daily vlog',
    categoryId: '10',
    durationSeconds: 540,
  });
  assert.equal(vlogVideo.isMusic, false, 'Vlog video must be excluded');

  const shortClip = YouTubeMusicFilter.scoreVideo({
    title: ' Insane Bass Drop #shorts',
    channelTitle: 'BeatClips',
    description: 'YouTube Shorts clip',
    categoryId: '10',
    durationSeconds: 14,
  });
  assert.equal(shortClip.isMusic, false, 'Short clip (< 25s / #shorts) must be excluded');

  const unembeddableVideo = YouTubeMusicFilter.scoreVideo({
    title: 'Official Song',
    channelTitle: 'Artist - Topic',
    categoryId: '10',
    durationSeconds: 210,
    embeddable: false,
  });
  assert.equal(unembeddableVideo.isMusic, false, 'Non-embeddable video must be excluded');
});

test('YouTubeMusicFilter respects configurable flags for live, lyric, and remix tracks', () => {
  const liveItem = {
    title: 'Ryuichi Sakamoto - Merry Christmas Mr. Lawrence (Live at Tokyo)',
    channelTitle: 'Ryuichi Sakamoto Official',
    description: 'Recorded live in concert',
    categoryId: '10',
    durationSeconds: 310,
  };
  assert.equal(YouTubeMusicFilter.scoreVideo(liveItem, { allowLivePerformances: true }).isMusic, true);
  assert.equal(
    YouTubeMusicFilter.scoreVideo(liveItem, { allowLivePerformances: false, minScore: 55 }).isMusic,
    false
  );

  const lyricItem = {
    title: 'Midnight City (Official Lyric Video)',
    channelTitle: 'M83',
    description: 'Lyrics on screen',
    categoryId: '10',
    durationSeconds: 244,
  };
  assert.equal(YouTubeMusicFilter.scoreVideo(lyricItem, { allowLyricVideos: true }).contentType, 'lyric_video');
  assert.equal(
    YouTubeMusicFilter.scoreVideo(lyricItem, { allowLyricVideos: false, minScore: 60 }).isMusic,
    false
  );
});

test('YouTubeMusicFilter.maskApiKey redacts secrets safely', () => {
  assert.equal(YouTubeMusicFilter.maskApiKey('AIzaSyD-EXAMPLE-KEY-1234567890'), 'AIza...7890');
  assert.equal(YouTubeMusicFilter.maskApiKey(''), null);
});

test('YouTubeDataApiService handles missing key, invalid key, quota exhaustion, pagination & caching', async () => {
  // 1. Missing API key
  const noKeyService = new YouTubeDataApiService({ apiKey: '' });
  // Ensure env fallback is temporarily cleared for this assertion
  const prevViteKey = process.env.VITE_YOUTUBE_API_KEY;
  const prevYtKey = process.env.YOUTUBE_API_KEY;
  delete process.env.VITE_YOUTUBE_API_KEY;
  delete process.env.YOUTUBE_API_KEY;

  try {
    const missingRes = await noKeyService.searchMusic({ query: 'Nils Frahm' });
    assert.equal(missingRes.ok, false);
    assert.equal(missingRes.error, 'missing_api_key');

    // 2. Quota Exhausted (403 quotaExceeded)
    const quotaService = new YouTubeDataApiService({
      apiKey: 'AIzaSyTESTKEY_QUOTA_123456',
      fetchImpl: async () => ({
        ok: false,
        status: 403,
        json: async () => ({
          error: {
            code: 403,
            message: 'The request cannot be completed because you have exceeded your quota.',
            errors: [{ reason: 'quotaExceeded' }],
          },
        }),
      }),
    });
    const quotaRes = await quotaService.searchMusic({ query: 'Daft Punk' });
    assert.equal(quotaRes.ok, false);
    assert.equal(quotaRes.error, 'quota_exceeded');
    assert.equal(quotaRes.httpStatus, 403);

    // 3. Invalid Key (400 keyInvalid)
    const invalidKeyService = new YouTubeDataApiService({
      apiKey: 'AIzaSyTESTKEY_INVALID_12345',
      fetchImpl: async () => ({
        ok: false,
        status: 400,
        json: async () => ({
          error: {
            code: 400,
            message: 'API key not valid. Please pass a valid API key.',
            errors: [{ reason: 'keyInvalid' }],
          },
        }),
      }),
    });
    const invalidRes = await invalidKeyService.searchMusic({ query: 'Bonobo' });
    assert.equal(invalidRes.ok, false);
    assert.equal(invalidRes.error, 'invalid_api_key');

    // 4. Successful Search + Video Details Enrichment + Music-Only Filter + Caching + Pagination
    let fetchCalls = 0;
    const mockSuccessService = new YouTubeDataApiService({
      apiKey: 'AIzaSyTESTKEY_VALID_1234567',
      fetchImpl: async url => {
        fetchCalls += 1;
        const parsed = new URL(url);
        if (parsed.pathname.endsWith('/search')) {
          assert.equal(parsed.searchParams.get('videoCategoryId'), '10');
          assert.equal(parsed.searchParams.get('type'), 'video');
          assert.equal(parsed.searchParams.get('part'), 'snippet');
          return {
            ok: true,
            status: 200,
            json: async () => ({
              nextPageToken: 'CAUQAA_NEXT_PAGE',
              items: [
                {
                  id: { videoId: 'jfKfPfyJRdk' },
                  snippet: {
                    title: 'Nils Frahm - Says (Official Audio)',
                    channelTitle: 'Erased Tapes - Topic',
                    description: 'Provided to YouTube by Erased Tapes Records',
                    publishedAt: '2023-05-01T00:00:00Z',
                    thumbnails: { high: { url: 'https://i.ytimg.com/vi/jfKfPfyJRdk/hqdefault.jpg' } },
                  },
                },
                {
                  id: { videoId: 'nonMusic123' },
                  snippet: {
                    title: "Minecraft Let's Play Walkthrough Part 1",
                    channelTitle: 'GamerChannel',
                    description: 'Gaming walkthrough',
                    publishedAt: '2023-05-02T00:00:00Z',
                  },
                },
              ],
            }),
          };
        }
        // /youtube/v3/videos enrichment call
        return {
          ok: true,
          status: 200,
          json: async () => ({
            items: [
              {
                id: 'jfKfPfyJRdk',
                snippet: {
                  title: 'Nils Frahm - Says (Official Audio)',
                  channelTitle: 'Erased Tapes - Topic',
                  description: 'Provided to YouTube by Erased Tapes Records',
                  categoryId: '10',
                },
                contentDetails: { duration: 'PT8M18S' },
                status: { embeddable: true, privacyStatus: 'public' },
              },
              {
                id: 'nonMusic123',
                snippet: {
                  title: "Minecraft Let's Play Walkthrough Part 1",
                  channelTitle: 'GamerChannel',
                  description: 'Gaming walkthrough',
                  categoryId: '20',
                },
                contentDetails: { duration: 'PT22M10S' },
                status: { embeddable: true, privacyStatus: 'public' },
              },
            ],
          }),
        };
      },
    });

    const firstCall = await mockSuccessService.searchMusic({ query: 'Nils Frahm' });
    assert.equal(firstCall.ok, true);
    assert.equal(firstCall.nextPageToken, 'CAUQAA_NEXT_PAGE');
    assert.equal(firstCall.results.length, 1, 'Only the legitimate music track should remain');
    assert.equal(firstCall.results[0].youtubeVideoId, 'jfKfPfyJRdk');
    assert.equal(firstCall.results[0].duration, 498);
    assert.equal(firstCall.stats.filteredOut, 1);
    assert.equal(fetchCalls, 2); // 1 /search + 1 /videos

    // Second identical call should hit TTL cache without triggering new HTTP requests
    const cachedCall = await mockSuccessService.searchMusic({ query: 'Nils Frahm' });
    assert.equal(cachedCall.ok, true);
    assert.equal(cachedCall.cached, true);
    assert.equal(fetchCalls, 2, 'Second call must be served from cache');
  } finally {
    if (prevViteKey !== undefined) process.env.VITE_YOUTUBE_API_KEY = prevViteKey;
    if (prevYtKey !== undefined) process.env.YOUTUBE_API_KEY = prevYtKey;
  }
});
