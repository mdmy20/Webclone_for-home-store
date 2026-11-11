// ==========================================
// X.COM (TWITTER) DOWNLOADER HANDLER (EDGE)
// ==========================================

function extractXTweetId(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || '').trim());
    const m = parsed.pathname.match(/(?:status|statuses)\/(\d+)/i);
    return m ? m[1] : null;
  } catch (_) {
    return null;
  }
}

async function handleXAnalyze(rawUrl) {
  const tweetId = extractXTweetId(rawUrl);
  if (!tweetId) {
    return errorResponse(400, 'INVALID_URL', 'Invalid URL', 'Tautan X/Twitter tidak valid atau tidak memiliki status ID.');
  }

  let tweetData = null;

  // Strategy 1: FxTwitter API (handles sensitive/NSFW tweets & multi-resolutions)
  try {
    const fxRes = await fetch(`https://api.fxtwitter.com/status/${tweetId}`, {
      headers: {
        'User-Agent': BROWSER_UA,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(8000),
    });
    if (fxRes.ok) {
      const fxJson = await fxRes.json();
      if (fxJson && fxJson.code === 200 && fxJson.tweet) {
        tweetData = parseFxTweetEdge(fxJson.tweet, tweetId, rawUrl);
      }
    }
  } catch (_) {}

  // Strategy 2: Official Twitter syndication API
  if (!tweetData) {
    try {
      const synRes = await fetch(`https://cdn.syndication.twimg.com/tweet-result?id=${tweetId}&token=x`, {
        headers: {
          'User-Agent': BROWSER_UA,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(8000),
      });
      if (synRes.ok) {
        const synJson = await synRes.json();
        if (synJson && !synJson.__typename?.includes('Tombstone') && (synJson.text || synJson.user || synJson.photos || synJson.video)) {
          tweetData = parseSyndicationTweetEdge(synJson, tweetId, rawUrl);
        }
      }
    } catch (_) {}
  }

  // Strategy 3: VxTwitter API
  if (!tweetData) {
    try {
      const vxRes = await fetch(`https://api.vxtwitter.com/Twitter/status/${tweetId}`, {
        headers: {
          'User-Agent': BROWSER_UA,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(8000),
      });
      if (vxRes.ok) {
        const vxJson = await vxRes.json();
        if (vxJson && (vxJson.text || vxJson.media_extended || vxJson.mediaURLs)) {
          tweetData = parseVxTweetEdge(vxJson, tweetId, rawUrl);
        }
      }
    } catch (_) {}
  }

  if (!tweetData) {
    return errorResponse(404, 'MEDIA_NOT_FOUND', 'Not found', 'Tweet tidak ditemukan atau tidak memiliki media video/foto.');
  }

  return jsonResponse(200, tweetData);
}

function parseFxTweetEdge(tweet, tweetId, rawUrl) {
  const username = tweet.author?.screen_name ? `@${tweet.author.screen_name}` : '@x';
  const title = (tweet.text || 'X Post').replace(/\n+/g, ' ').slice(0, 140);
  const thumbnail =
    tweet.media?.videos?.[0]?.thumbnail_url ||
    tweet.media?.photos?.[0]?.url ||
    tweet.author?.avatar_url ||
    null;

  const items = [];
  const qualities = [];
  const downloads = {};
  const images = [];
  const videos = [];

  const mediaList = Array.isArray(tweet.media?.all) && tweet.media.all.length > 0
    ? tweet.media.all
    : [...(tweet.media?.photos || []), ...(tweet.media?.videos || [])];

  mediaList.forEach((m, idx) => {
    const isVid = m.type === 'video' || m.type === 'gif' || (m.url && m.url.includes('.mp4')) || Array.isArray(m.formats);

    if (isVid) {
      let mp4Formats = (m.formats || [])
        .filter(f => f.container === 'mp4' || (f.url && f.url.includes('.mp4')))
        .sort((a, b) => (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0));

      if (mp4Formats.length === 0 && m.url && m.url.includes('.mp4')) {
        mp4Formats = [{ url: m.url, bitrate: 2000000 }];
      }

      const bestUrl = mp4Formats[0]?.url || m.url;

      mp4Formats.forEach(f => {
        let height = 720;
        const hm = f.url.match(/\/(\d+)x(\d+)\//);
        if (hm) {
          height = parseInt(hm[2], 10);
        } else if (f.bitrate) {
          const br = Number(f.bitrate);
          if (br > 2000000) height = 1080;
          else if (br > 1000000) height = 720;
          else if (br > 500000) height = 480;
          else height = 360;
        }

        const qLabel = height >= 1080 ? '1080p' : height >= 720 ? '720p' : height >= 480 ? '480p' : '360p';
        if (!qualities.some(q => q.resolution === `${height}p`)) {
          const streamToken = encodeStreamToken({
            u: f.url,
            usr: username.replace(/^@/, ''),
            k: 'video',
            q: qLabel,
          });
          const proxyUrl = `/api/download/stream/${streamToken}`;
          qualities.push({
            id: `q_${height}p`,
            quality: qLabel,
            label: `${qLabel.toUpperCase()} (${height}p)`,
            resolution: `${height}p`,
            available: true,
            url: proxyUrl,
            type: 'video',
          });
          videos.push(proxyUrl);
        }
      });

      const primaryToken = encodeStreamToken({
        u: bestUrl,
        usr: username.replace(/^@/, ''),
        k: 'video',
        q: qualities[0]?.quality || 'hd',
      });
      const primaryProxy = `/api/download/stream/${primaryToken}`;

      if (!downloads.hd) {
        downloads.hd = primaryProxy;
        downloads.mp4 = primaryProxy;
        downloads.best = primaryProxy;
      }

      items.push({
        id: `video_${idx + 1}`,
        index: idx,
        type: 'video',
        url: bestUrl,
        downloadUrl: primaryProxy,
        thumbnail: m.thumbnail_url || thumbnail,
        width: m.width,
        height: m.height,
      });
    } else {
      const highResUrl = m.url ? `${m.url.split('?')[0]}?name=orig` : m.url;
      const token = encodeStreamToken({
        u: highResUrl,
        usr: username.replace(/^@/, ''),
        k: 'photo',
        q: 'original',
      });
      const proxyUrl = `/api/download/stream/${token}`;
      images.push(proxyUrl);
      items.push({
        id: `photo_${idx + 1}`,
        index: idx,
        type: 'photo',
        url: highResUrl,
        downloadUrl: proxyUrl,
        thumbnail: m.url,
        width: m.width,
        height: m.height,
      });
    }
  });

  if (items.length === 0) return null;

  let mediaType = 'video';
  if (videos.length > 0 && images.length === 0) {
    mediaType = 'video';
  } else if (images.length > 1 && videos.length === 0) {
    mediaType = 'carousel';
    downloads.zip = '/api/download/zip';
  } else if (images.length === 1 && videos.length === 0) {
    mediaType = 'photo';
    downloads.hd = images[0];
    downloads.normal = images[0];
    downloads.photo = images[0];
  } else if (items.length > 1) {
    mediaType = 'carousel';
    downloads.zip = '/api/download/zip';
  }

  const proxiedThumb = thumbnail
    ? `/api/download/thumb/${encodeStreamToken({ u: thumbnail })}`
    : null;

  const slides = items.map((it, idx) => ({
    index: idx + 1,
    type: it.type,
    isLivePhoto: false,
    photoUrl: it.downloadUrl,
    motionUrl: null,
    thumbnailUrl: it.thumbnail || it.downloadUrl,
  }));

  return {
    success: true,
    platform: 'x',
    provider: 'x',
    username,
    title,
    type: mediaType,
    thumbnail: proxiedThumb,
    defaultQuality: videos.length > 0 ? (qualities[0]?.quality || 'hd') : 'photo',
    qualities,
    downloads,
    images,
    videos,
    items,
    slides,
    sourceUrl: rawUrl,
  };
}

function parseSyndicationTweetEdge(tweet, tweetId, rawUrl) {
  const username = tweet.user ? `@${tweet.user.screen_name}` : '@x';
  const title = (tweet.text || 'X Post').replace(/\n+/g, ' ').slice(0, 140);
  const items = [];
  const qualities = [];
  const downloads = {};
  const images = [];
  const videos = [];

  if (tweet.video && Array.isArray(tweet.video.variants)) {
    const mp4Variants = tweet.video.variants
      .filter(v => v.type === 'video/mp4' || v.src?.includes('.mp4'))
      .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));

    if (mp4Variants.length > 0) {
      mp4Variants.forEach(v => {
        let height = 720;
        const hm = v.src.match(/\/(\d+)x(\d+)\//);
        if (hm) height = parseInt(hm[2], 10);
        else if (v.bitrate) {
          if (v.bitrate > 2000000) height = 1080;
          else if (v.bitrate > 1000000) height = 720;
          else if (v.bitrate > 500000) height = 480;
          else height = 360;
        }
        const qLabel = height >= 1080 ? '1080p' : height >= 720 ? '720p' : height >= 480 ? '480p' : '360p';
        if (!qualities.some(q => q.resolution === `${height}p`)) {
          const token = encodeStreamToken({
            u: v.src,
            usr: username.replace(/^@/, ''),
            k: 'video',
            q: qLabel,
          });
          const proxyUrl = `/api/download/stream/${token}`;
          qualities.push({
            id: `q_${height}p`,
            quality: qLabel,
            label: `${qLabel.toUpperCase()} (${height}p)`,
            resolution: `${height}p`,
            available: true,
            url: proxyUrl,
            type: 'video',
          });
          videos.push(proxyUrl);
        }
      });

      const best = mp4Variants[0];
      const primaryToken = encodeStreamToken({
        u: best.src,
        usr: username.replace(/^@/, ''),
        k: 'video',
        q: qualities[0]?.quality || 'hd',
      });
      const primaryProxy = `/api/download/stream/${primaryToken}`;
      downloads.hd = primaryProxy;
      downloads.mp4 = primaryProxy;
      downloads.best = primaryProxy;

      items.push({
        id: 'video_1',
        index: 0,
        type: 'video',
        url: best.src,
        downloadUrl: primaryProxy,
        thumbnail: tweet.video.poster,
      });
    }
  }

  if (Array.isArray(tweet.photos) && tweet.photos.length > 0) {
    tweet.photos.forEach((p, idx) => {
      const highRes = p.url ? `${p.url.split('?')[0]}?name=orig` : p.url;
      const token = encodeStreamToken({
        u: highRes,
        usr: username.replace(/^@/, ''),
        k: 'photo',
        q: 'original',
      });
      const proxyUrl = `/api/download/stream/${token}`;
      images.push(proxyUrl);
      items.push({
        id: `photo_${idx + 1}`,
        index: idx,
        type: 'photo',
        url: highRes,
        downloadUrl: proxyUrl,
        thumbnail: p.url,
        width: p.width,
        height: p.height,
      });
    });
  }

  if (items.length === 0) return null;

  let mediaType = 'video';
  if (videos.length > 0 && images.length === 0) {
    mediaType = 'video';
  } else if (images.length > 1 && videos.length === 0) {
    mediaType = 'carousel';
    downloads.zip = '/api/download/zip';
  } else if (images.length === 1 && videos.length === 0) {
    mediaType = 'photo';
    downloads.hd = images[0];
    downloads.normal = images[0];
    downloads.photo = images[0];
  } else if (items.length > 1) {
    mediaType = 'carousel';
    downloads.zip = '/api/download/zip';
  }

  const thumb = items[0]?.thumbnail || null;
  const proxiedThumb = thumb ? `/api/download/thumb/${encodeStreamToken({ u: thumb })}` : null;

  const slides = items.map((it, idx) => ({
    index: idx + 1,
    type: it.type,
    isLivePhoto: false,
    photoUrl: it.downloadUrl,
    motionUrl: null,
    thumbnailUrl: it.thumbnail || it.downloadUrl,
  }));

  return {
    success: true,
    platform: 'x',
    provider: 'x',
    username,
    title,
    type: mediaType,
    thumbnail: proxiedThumb,
    defaultQuality: videos.length > 0 ? (qualities[0]?.quality || 'hd') : 'photo',
    qualities,
    downloads,
    images,
    videos,
    items,
    slides,
    sourceUrl: rawUrl,
  };
}

function parseVxTweetEdge(tweet, tweetId, rawUrl) {
  const username = tweet.user_screen_name ? `@${tweet.user_screen_name}` : '@x';
  const title = (tweet.text || 'X Post').replace(/\n+/g, ' ').slice(0, 140);
  const items = [];
  const qualities = [];
  const downloads = {};
  const images = [];
  const videos = [];

  const mediaExt = Array.isArray(tweet.media_extended) ? tweet.media_extended : [];
  mediaExt.forEach((m, idx) => {
    if (m.type === 'video' || m.type === 'gif') {
      const token = encodeStreamToken({
        u: m.url,
        usr: username.replace(/^@/, ''),
        k: 'video',
        q: 'hd',
      });
      const proxyUrl = `/api/download/stream/${token}`;
      videos.push(proxyUrl);
      if (!downloads.hd) {
        downloads.hd = proxyUrl;
        downloads.mp4 = proxyUrl;
      }
      qualities.push({
        id: 'q_hd',
        quality: 'hd',
        label: 'HD Video',
        resolution: '720p',
        available: true,
        url: proxyUrl,
        type: 'video',
      });
      items.push({
        id: `video_${idx + 1}`,
        index: idx,
        type: 'video',
        url: m.url,
        downloadUrl: proxyUrl,
        thumbnail: m.thumbnail_url,
      });
    } else if (m.type === 'image') {
      const token = encodeStreamToken({
        u: m.url,
        usr: username.replace(/^@/, ''),
        k: 'photo',
        q: 'original',
      });
      const proxyUrl = `/api/download/stream/${token}`;
      images.push(proxyUrl);
      items.push({
        id: `photo_${idx + 1}`,
        index: idx,
        type: 'photo',
        url: m.url,
        downloadUrl: proxyUrl,
        thumbnail: m.url,
      });
    }
  });

  if (items.length === 0) return null;

  let mediaType = videos.length > 0 ? 'video' : items.length > 1 ? 'carousel' : 'photo';
  if (mediaType === 'carousel') downloads.zip = '/api/download/zip';

  const thumb = items[0]?.thumbnail || null;
  const proxiedThumb = thumb ? `/api/download/thumb/${encodeStreamToken({ u: thumb })}` : null;

  return {
    success: true,
    platform: 'x',
    provider: 'x',
    username,
    title,
    type: mediaType,
    thumbnail: proxiedThumb,
    defaultQuality: videos.length > 0 ? 'hd' : 'photo',
    qualities,
    downloads,
    images,
    videos,
    items,
    slides: items.map((it, idx) => ({
      index: idx + 1,
      type: it.type,
      isLivePhoto: false,
      photoUrl: it.downloadUrl,
      motionUrl: null,
      thumbnailUrl: it.thumbnail || it.downloadUrl,
    })),
    sourceUrl: rawUrl,
  };
}

async function handleXDownload(rawUrl, quality = 'video', itemIndex = 0) {
  const normQ = String(quality || '').toLowerCase();
  const analysis = await handleXAnalyze(rawUrl);
  const data = await analysis.json().catch(() => null);

  if (!data || !data.success || !Array.isArray(data.items) || data.items.length === 0) {
    return errorResponse(404, 'MEDIA_NOT_FOUND', 'Not found', 'Media X/Twitter tidak ditemukan.');
  }

  const username = (data.username || 'x').replace(/^@+/, '');

  if (normQ === 'zip') {
    const zipName = `mdy.web.id-${username}-${randomToken(8)}.zip`;
    const files = [];
    for (let i = 0; i < data.items.length; i += 1) {
      const it = data.items[i];
      const r = await fetch(it.url, {
        headers: { 'User-Agent': BROWSER_UA, Referer: 'https://x.com/' },
      }).catch(() => null);

      if (r && r.ok) {
        const buf = new Uint8Array(await r.arrayBuffer());
        const ext = it.type === 'video' ? 'mp4' : 'jpg';
        files.push({
          name: `${String(i + 1).padStart(3, '0')}.${ext}`,
          data: buf,
        });
      }
    }

    if (files.length === 0) {
      return errorResponse(502, 'PROVIDER_ERROR', 'Provider error', 'Gagal mengunduh file media X/Twitter.');
    }

    const zipBytes = buildFlatZipBuffer(files);
    return new Response(zipBytes, {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${zipName}"`,
        'Cache-Control': 'private, no-store',
      },
    });
  }

  const idx = Number.parseInt(itemIndex, 10);
  let item = Number.isFinite(idx) && idx >= 0 && idx < data.items.length ? data.items[idx] : null;
  if (!item) {
    if (normQ === 'photo' || normQ === 'image') {
      item = data.items.find(it => it.type === 'photo') || data.items[0];
    } else {
      item = data.items.find(it => it.type === 'video') || data.items[0];
    }
  }

  const isVideo = item.type === 'video';
  const ext = isVideo ? 'mp4' : 'jpg';
  const rnd = randomToken(8);
  const fname = `mdy.web.id-${username}-${rnd}.${ext}`;

  const up = await fetch(item.url, {
    headers: { 'User-Agent': BROWSER_UA, Referer: 'https://x.com/' },
  });

  if (!up.ok) {
    return errorResponse(502, 'PROVIDER_ERROR', 'Provider error', 'Gagal streaming media X/Twitter.');
  }

  return new Response(up.body, {
    status: 200,
    headers: {
      'Content-Type': up.headers.get('content-type') || (isVideo ? 'video/mp4' : 'image/jpeg'),
      'Content-Disposition': `attachment; filename="${fname}"`,
      'X-Display-Filename': `mdy.web.id/${username}/${rnd}.${ext}`,
      'Cache-Control': 'private, no-store',
    },
  });
}

// ==========================================
// THREADS DOWNLOADER HANDLER (EDGE)
// ==========================================

async function resolveThreadsRedirectEdge(rawUrl) {
  let targetUrl = String(rawUrl || '').trim();
  if (!/^https?:\/\//i.test(targetUrl)) targetUrl = `https://${targetUrl}`;

  if (targetUrl.includes('/share/')) {
    try {
      const res = await fetch(targetUrl, {
        method: 'GET',
        headers: {
          'User-Agent': 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
          Accept: 'text/html,*/*',
        },
        redirect: 'manual',
        signal: AbortSignal.timeout(10000),
      });

      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        if (loc) {
          targetUrl = loc.startsWith('http') ? loc : new URL(loc, targetUrl).href;
        }
      }
    } catch (_) {}
  }

  try {
    const parsed = new URL(targetUrl);
    if (parsed.hostname.includes('threads.com')) {
      parsed.hostname = 'www.threads.net';
    }
    return parsed.toString();
  } catch (_) {
    return targetUrl;
  }
}

async function handleThreadsAnalyze(rawUrl) {
  const canonicalUrl = await resolveThreadsRedirectEdge(rawUrl);

  let html = '';
  try {
    const res = await fetch(canonicalUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15',
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
        'Sec-Fetch-Mode': 'navigate',
      },
      signal: AbortSignal.timeout(15000),
      redirect: 'follow',
    });
    html = await res.text();
  } catch (err) {
    return errorResponse(502, 'PROVIDER_ERROR', 'Provider error', 'Gagal memuat halaman Threads.');
  }

  // Check audience / geo restriction
  if (html.includes('BarcelonaGeoBlockedErrorRoot') || html.includes("This content isn't available to everyone")) {
    return errorResponse(403, 'MEDIA_RESTRICTED', 'Restricted media', 'This media is unavailable (it may be age-restricted, region-blocked, or private).');
  }

  const shortcodeMatch = canonicalUrl.match(/\/(?:post|t|share)\/([a-zA-Z0-9_-]+)/i);
  const shortcode = shortcodeMatch ? shortcodeMatch[1] : null;

  // 1. Relay JSON parser
  const scriptRegex = /<script[^>]*>([\s\S]*?)<\/script>/gi;
  let match;
  let parsedPost = null;
  const mediaPool = [];

  while ((match = scriptRegex.exec(html)) !== null) {
    const s = match[1].trim();
    if (!s.startsWith('{"require":')) continue;
    try {
      const json = JSON.parse(s);
      const search = obj => {
        if (!obj || typeof obj !== 'object') return;
        if (obj.code && (obj.video_versions || obj.image_versions2 || obj.carousel_media)) {
          mediaPool.push(obj);
          if (shortcode && obj.code === shortcode) {
            parsedPost = obj;
          }
        }
        if (obj.media && obj.media.code) {
          mediaPool.push(obj.media);
          if (shortcode && obj.media.code === shortcode) {
            parsedPost = obj.media;
          }
        }
        for (const k of Object.keys(obj)) {
          search(obj[k]);
        }
      };
      search(json);
    } catch (_) {}
  }

  if (!parsedPost && mediaPool.length > 0) {
    parsedPost = mediaPool[0];
  }

  // Handle quote posts
  if (parsedPost) {
    if (!parsedPost.video_versions?.length && !parsedPost.carousel_media?.length && !parsedPost.image_versions2?.candidates?.length) {
      const quoted = parsedPost.text_post_app_info?.share_info?.quoted_attachment_post ||
                     parsedPost.text_post_app_info?.share_info?.quoted_post;
      if (quoted && (quoted.video_versions?.length || quoted.carousel_media?.length || quoted.image_versions2?.candidates?.length)) {
        parsedPost = quoted;
      }
    }
  }

  if (!parsedPost && mediaPool.length > 0) {
    parsedPost = mediaPool.find(p => p.video_versions?.length || p.carousel_media?.length || p.image_versions2?.candidates?.length);
  }

  if (parsedPost && (parsedPost.video_versions?.length || parsedPost.carousel_media?.length || parsedPost.image_versions2?.candidates?.length)) {
    return jsonResponse(200, formatThreadsPostEdge(parsedPost, canonicalUrl, html));
  }

  // Fallback to HTML OpenGraph
  const ogData = extractThreadsHtmlFallback(html, canonicalUrl);
  if (ogData) {
    return jsonResponse(200, ogData);
  }

  return errorResponse(404, 'MEDIA_NOT_FOUND', 'Not found', 'Media Threads tidak ditemukan.');
}

function formatThreadsPostEdge(post, canonicalUrl, html) {
  let username = post.user?.username ? `@${post.user.username}` : '@threads';
  if (username === '@threads') {
    const uMatch = canonicalUrl.match(/@([a-zA-Z0-9._]+)/);
    if (uMatch) username = `@${uMatch[1]}`;
  }

  let title = post.caption?.text || 'Threads Post';
  title = title.replace(/\n+/g, ' ').trim().slice(0, 140);

  const items = [];
  const qualities = [];
  const downloads = {};
  const images = [];
  const videos = [];

  if (Array.isArray(post.carousel_media) && post.carousel_media.length > 0) {
    post.carousel_media.forEach((cItem, idx) => {
      if (Array.isArray(cItem.video_versions) && cItem.video_versions.length > 0) {
        const sortedVids = [...cItem.video_versions].sort((a, b) => ((b.width || 0) * (b.height || 0)) - ((a.width || 0) * (a.height || 0)));
        const bestVid = sortedVids[0];
        const token = encodeStreamToken({
          u: bestVid.url,
          usr: username.replace(/^@/, ''),
          k: 'video',
          q: 'hd',
        });
        const proxyUrl = `/api/download/stream/${token}`;
        videos.push(proxyUrl);
        const thumb = cItem.image_versions2?.candidates?.[0]?.url || null;
        items.push({
          id: `video_${idx + 1}`,
          index: idx,
          type: 'video',
          url: bestVid.url,
          downloadUrl: proxyUrl,
          thumbnail: thumb,
          width: bestVid.width,
          height: bestVid.height,
        });
      } else if (Array.isArray(cItem.image_versions2?.candidates) && cItem.image_versions2.candidates.length > 0) {
        const bestImg = cItem.image_versions2.candidates[0];
        const token = encodeStreamToken({
          u: bestImg.url,
          usr: username.replace(/^@/, ''),
          k: 'photo',
          q: 'original',
        });
        const proxyUrl = `/api/download/stream/${token}`;
        images.push(proxyUrl);
        items.push({
          id: `photo_${idx + 1}`,
          index: idx,
          type: 'photo',
          url: bestImg.url,
          downloadUrl: proxyUrl,
          thumbnail: bestImg.url,
          width: bestImg.width,
          height: bestImg.height,
        });
      }
    });
  } else if (Array.isArray(post.video_versions) && post.video_versions.length > 0) {
    const sortedVids = [...post.video_versions].sort((a, b) => ((b.width || 0) * (b.height || 0)) - ((a.width || 0) * (a.height || 0)));
    const bestVid = sortedVids[0];
    const thumb = post.image_versions2?.candidates?.[0]?.url || null;

    sortedVids.forEach(v => {
      const height = v.height || 720;
      const qLabel = height >= 1080 ? '1080p' : height >= 720 ? '720p' : height >= 480 ? '480p' : '360p';
      if (!qualities.some(q => q.resolution === `${height}p`)) {
        const token = encodeStreamToken({
          u: v.url,
          usr: username.replace(/^@/, ''),
          k: 'video',
          q: qLabel,
        });
        const proxyUrl = `/api/download/stream/${token}`;
        qualities.push({
          id: `q_${height}p`,
          quality: qLabel,
          label: `${qLabel.toUpperCase()} (${height}p)`,
          resolution: `${height}p`,
          available: true,
          url: proxyUrl,
          type: 'video',
        });
        videos.push(proxyUrl);
      }
    });

    const primaryToken = encodeStreamToken({
      u: bestVid.url,
      usr: username.replace(/^@/, ''),
      k: 'video',
      q: qualities[0]?.quality || 'hd',
    });
    const primaryProxy = `/api/download/stream/${primaryToken}`;

    downloads.hd = primaryProxy;
    downloads.mp4 = primaryProxy;
    downloads.best = primaryProxy;

    items.push({
      id: 'video_1',
      index: 0,
      type: 'video',
      url: bestVid.url,
      downloadUrl: primaryProxy,
      thumbnail: thumb,
      width: bestVid.width,
      height: bestVid.height,
    });
  } else if (Array.isArray(post.image_versions2?.candidates) && post.image_versions2.candidates.length > 0) {
    const bestImg = post.image_versions2.candidates[0];
    const token = encodeStreamToken({
      u: bestImg.url,
      usr: username.replace(/^@/, ''),
      k: 'photo',
      q: 'original',
    });
    const proxyUrl = `/api/download/stream/${token}`;
    images.push(proxyUrl);
    downloads.hd = proxyUrl;
    downloads.photo = proxyUrl;
    items.push({
      id: 'photo_1',
      index: 0,
      type: 'photo',
      url: bestImg.url,
      downloadUrl: proxyUrl,
      thumbnail: bestImg.url,
      width: bestImg.width,
      height: bestImg.height,
    });
  }

  if (items.length === 0) return null;

  let mediaType = 'video';
  if (videos.length > 0 && images.length === 0) {
    mediaType = 'video';
  } else if (images.length > 1 && videos.length === 0) {
    mediaType = 'carousel';
    downloads.zip = '/api/download/zip';
  } else if (images.length === 1 && videos.length === 0) {
    mediaType = 'photo';
  } else if (items.length > 1) {
    mediaType = 'carousel';
    downloads.zip = '/api/download/zip';
  }

  const thumb = items[0]?.thumbnail || null;
  const proxiedThumb = thumb ? `/api/download/thumb/${encodeStreamToken({ u: thumb })}` : null;

  const slides = items.map((it, idx) => ({
    index: idx + 1,
    type: it.type,
    isLivePhoto: false,
    photoUrl: it.downloadUrl,
    motionUrl: null,
    thumbnailUrl: it.thumbnail || it.downloadUrl,
  }));

  return {
    success: true,
    platform: 'threads',
    provider: 'threads',
    username,
    title,
    type: mediaType,
    thumbnail: proxiedThumb,
    defaultQuality: videos.length > 0 ? (qualities[0]?.quality || 'hd') : 'photo',
    qualities,
    downloads,
    images,
    videos,
    items,
    slides,
    sourceUrl: canonicalUrl,
  };
}

function extractThreadsHtmlFallback(html, canonicalUrl) {
  let username = '@threads';
  const userMatch = canonicalUrl.match(/@([a-zA-Z0-9._]+)/);
  if (userMatch) username = `@${userMatch[1]}`;

  let title = 'Threads Post';
  const titleMatch = html.match(/<meta\s+property=["']og:title["']\s+content=["'](.*?)["']/i);
  if (titleMatch) title = titleMatch[1].replace(/on Threads:.*$/i, '').trim();

  const ogVideoMatch = html.match(/<meta\s+property=["']og:video["']\s+content=["'](.*?)["']/i);
  const ogImageMatch = html.match(/<meta\s+property=["']og:image["']\s+content=["'](.*?)["']/i);

  if (ogVideoMatch) {
    const vidUrl = ogVideoMatch[1].replace(/&amp;/g, '&');
    const token = encodeStreamToken({
      u: vidUrl,
      usr: username.replace(/^@/, ''),
      k: 'video',
      q: 'hd',
    });
    const proxyUrl = `/api/download/stream/${token}`;
    return {
      success: true,
      platform: 'threads',
      provider: 'threads',
      username,
      title,
      type: 'video',
      thumbnail: ogImageMatch ? `/api/download/thumb/${encodeStreamToken({ u: ogImageMatch[1].replace(/&amp;/g, '&') })}` : null,
      defaultQuality: 'hd',
      qualities: [{ id: 'q_hd', quality: 'hd', label: 'HD (720p)', resolution: '720p', available: true, url: proxyUrl, type: 'video' }],
      downloads: { hd: proxyUrl, mp4: proxyUrl },
      images: [],
      videos: [proxyUrl],
      items: [{ id: 'video_1', index: 0, type: 'video', url: vidUrl, downloadUrl: proxyUrl, thumbnail: ogImageMatch?.[1] }],
      slides: [{ index: 1, type: 'video', isLivePhoto: false, photoUrl: proxyUrl, motionUrl: null, thumbnailUrl: ogImageMatch?.[1] || proxyUrl }],
      sourceUrl: canonicalUrl,
    };
  }

  if (ogImageMatch) {
    const imgUrl = ogImageMatch[1].replace(/&amp;/g, '&');
    const token = encodeStreamToken({
      u: imgUrl,
      usr: username.replace(/^@/, ''),
      k: 'photo',
      q: 'original',
    });
    const proxyUrl = `/api/download/stream/${token}`;
    return {
      success: true,
      platform: 'threads',
      provider: 'threads',
      username,
      title,
      type: 'photo',
      thumbnail: `/api/download/thumb/${encodeStreamToken({ u: imgUrl })}`,
      defaultQuality: 'photo',
      qualities: [],
      downloads: { hd: proxyUrl, photo: proxyUrl },
      images: [proxyUrl],
      videos: [],
      items: [{ id: 'photo_1', index: 0, type: 'photo', url: imgUrl, downloadUrl: proxyUrl, thumbnail: imgUrl }],
      slides: [{ index: 1, type: 'photo', isLivePhoto: false, photoUrl: proxyUrl, motionUrl: null, thumbnailUrl: imgUrl }],
      sourceUrl: canonicalUrl,
    };
  }

  return null;
}

async function handleThreadsDownload(rawUrl, quality = 'video', itemIndex = 0) {
  const normQ = String(quality || '').toLowerCase();
  const analysis = await handleThreadsAnalyze(rawUrl);
  const data = await analysis.json().catch(() => null);

  if (!data || !data.success || !Array.isArray(data.items) || data.items.length === 0) {
    return errorResponse(404, 'MEDIA_NOT_FOUND', 'Not found', 'Media Threads tidak ditemukan.');
  }

  const username = (data.username || 'threads').replace(/^@+/, '');

  if (normQ === 'zip') {
    const zipName = `mdy.web.id-${username}-${randomToken(8)}.zip`;
    const files = [];
    for (let i = 0; i < data.items.length; i += 1) {
      const it = data.items[i];
      const r = await fetch(it.url, {
        headers: { 'User-Agent': BROWSER_UA, Referer: 'https://www.threads.com/' },
      }).catch(() => null);

      if (r && r.ok) {
        const buf = new Uint8Array(await r.arrayBuffer());
        const ext = it.type === 'video' ? 'mp4' : 'jpg';
        files.push({
          name: `${String(i + 1).padStart(3, '0')}.${ext}`,
          data: buf,
        });
      }
    }

    if (files.length === 0) {
      return errorResponse(502, 'PROVIDER_ERROR', 'Provider error', 'Gagal mengunduh file media Threads.');
    }

    const zipBytes = buildFlatZipBuffer(files);
    return new Response(zipBytes, {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${zipName}"`,
        'Cache-Control': 'private, no-store',
      },
    });
  }

  const idx = Number.parseInt(itemIndex, 10);
  let item = Number.isFinite(idx) && idx >= 0 && idx < data.items.length ? data.items[idx] : null;
  if (!item) {
    if (normQ === 'photo' || normQ === 'image') {
      item = data.items.find(it => it.type === 'photo') || data.items[0];
    } else {
      item = data.items.find(it => it.type === 'video') || data.items[0];
    }
  }

  const isVideo = item.type === 'video';
  const ext = isVideo ? 'mp4' : 'jpg';
  const rnd = randomToken(8);
  const fname = `mdy.web.id-${username}-${rnd}.${ext}`;

  const up = await fetch(item.url, {
    headers: { 'User-Agent': BROWSER_UA, Referer: 'https://www.threads.com/' },
  });

  if (!up.ok) {
    return errorResponse(502, 'PROVIDER_ERROR', 'Provider error', 'Gagal streaming media Threads.');
  }

  return new Response(up.body, {
    status: 200,
    headers: {
      'Content-Type': up.headers.get('content-type') || (isVideo ? 'video/mp4' : 'image/jpeg'),
      'Content-Disposition': `attachment; filename="${fname}"`,
      'X-Display-Filename': `mdy.web.id/${username}/${rnd}.${ext}`,
      'Cache-Control': 'private, no-store',
    },
  });
}

// ==========================================
// REDDIT & SNAPCHAT DOWNLOADER HANDLERS (EDGE)
// ==========================================

async function handleRedditAnalyze(rawUrl) {
  let cleanUrl = rawUrl.split('?')[0].replace(/\/+$/, '');
  const jsonUrl = `${cleanUrl}.json`;

  try {
    const res = await fetch(jsonUrl, {
      headers: { 'User-Agent': BROWSER_UA },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error('Reddit fetch failed');
    const json = await res.json();
    const post = json?.[0]?.data?.children?.[0]?.data;
    if (!post) throw new Error('No post data');

    const author = post.author ? `@${post.author}` : '@reddit';
    const title = (post.title || 'Reddit Post').slice(0, 140);
    const items = [];
    const qualities = [];
    const downloads = {};
    const images = [];
    const videos = [];

    const redditVideo = post.secure_media?.reddit_video || post.media?.reddit_video || post.crosspost_parent_list?.[0]?.secure_media?.reddit_video;

    if (redditVideo && redditVideo.fallback_url) {
      const vidUrl = redditVideo.fallback_url.split('?')[0];
      const h = redditVideo.height || 720;
      const qLabel = `${h}p`;
      const token = encodeStreamToken({ u: vidUrl, usr: author.replace(/^@/, ''), k: 'video', q: qLabel });
      const proxyUrl = `/api/download/stream/${token}`;
      videos.push(proxyUrl);
      downloads.hd = proxyUrl;
      downloads.mp4 = proxyUrl;
      qualities.push({ id: `q_${qLabel}`, quality: qLabel, label: `HD (${qLabel})`, resolution: qLabel, available: true, url: proxyUrl, type: 'video' });
      items.push({ id: 'video_1', index: 0, type: 'video', url: vidUrl, downloadUrl: proxyUrl, thumbnail: post.thumbnail });
    } else if (post.is_gallery && post.gallery_data && post.media_metadata) {
      post.gallery_data.items.forEach((gItem, idx) => {
        const meta = post.media_metadata[gItem.media_id];
        if (meta && meta.s) {
          const imgUrl = (meta.s.u || meta.s.gif || '').replace(/&amp;/g, '&');
          if (imgUrl) {
            const token = encodeStreamToken({ u: imgUrl, usr: author.replace(/^@/, ''), k: 'photo', q: 'original' });
            const proxyUrl = `/api/download/stream/${token}`;
            images.push(proxyUrl);
            items.push({ id: `photo_${idx + 1}`, index: idx, type: 'photo', url: imgUrl, downloadUrl: proxyUrl, thumbnail: imgUrl });
          }
        }
      });
      downloads.zip = '/api/download/zip';
    } else if (post.url && (post.url.endsWith('.jpg') || post.url.endsWith('.png') || post.url.endsWith('.webp') || post.post_hint === 'image')) {
      const imgUrl = post.url;
      const token = encodeStreamToken({ u: imgUrl, usr: author.replace(/^@/, ''), k: 'photo', q: 'original' });
      const proxyUrl = `/api/download/stream/${token}`;
      images.push(proxyUrl);
      downloads.hd = proxyUrl;
      downloads.photo = proxyUrl;
      items.push({ id: 'photo_1', index: 0, type: 'photo', url: imgUrl, downloadUrl: proxyUrl, thumbnail: imgUrl });
    }

    if (items.length === 0) {
      return errorResponse(404, 'MEDIA_NOT_FOUND', 'Not found', 'Media Reddit tidak ditemukan.');
    }

    const type = videos.length > 0 ? 'video' : items.length > 1 ? 'carousel' : 'photo';
    const thumb = items[0]?.thumbnail || null;
    const proxiedThumb = thumb && isSafeUrl(thumb) ? `/api/download/thumb/${encodeStreamToken({ u: thumb })}` : null;

    return jsonResponse(200, {
      success: true,
      platform: 'reddit',
      provider: 'reddit',
      username: author,
      title,
      type,
      thumbnail: proxiedThumb,
      defaultQuality: videos.length > 0 ? 'hd' : 'photo',
      qualities,
      downloads,
      images,
      videos,
      items,
      slides: items.map((it, idx) => ({ index: idx + 1, type: it.type, isLivePhoto: false, photoUrl: it.downloadUrl, motionUrl: null, thumbnailUrl: it.thumbnail || it.downloadUrl })),
      sourceUrl: rawUrl,
    });
  } catch (_) {
    return errorResponse(404, 'MEDIA_NOT_FOUND', 'Not found', 'Post Reddit tidak ditemukan atau bersifat privat.');
  }
}

async function handleRedditDownload(rawUrl, quality = 'video', itemIndex = 0) {
  const normQ = String(quality || '').toLowerCase();
  const analysis = await handleRedditAnalyze(rawUrl);
  const data = await analysis.json().catch(() => null);
  if (!data || !data.success || !Array.isArray(data.items) || data.items.length === 0) {
    return errorResponse(404, 'MEDIA_NOT_FOUND', 'Not found', 'Media Reddit tidak ditemukan.');
  }
  const username = (data.username || 'reddit').replace(/^@+/, '');
  if (normQ === 'zip') {
    const zipName = `mdy.web.id-${username}-${randomToken(8)}.zip`;
    const files = [];
    for (let i = 0; i < data.items.length; i += 1) {
      const it = data.items[i];
      const r = await fetch(it.url, { headers: { 'User-Agent': BROWSER_UA, Referer: 'https://www.reddit.com/' } }).catch(() => null);
      if (r && r.ok) {
        files.push({ name: `${String(i + 1).padStart(3, '0')}.${it.type === 'video' ? 'mp4' : 'jpg'}`, data: new Uint8Array(await r.arrayBuffer()) });
      }
    }
    return new Response(buildFlatZipBuffer(files), {
      status: 200,
      headers: { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="${zipName}"`, 'Cache-Control': 'private, no-store' },
    });
  }
  const idx = Number.parseInt(itemIndex, 10);
  const item = Number.isFinite(idx) && idx >= 0 && idx < data.items.length ? data.items[idx] : data.items[0];
  const isVideo = item.type === 'video';
  const ext = isVideo ? 'mp4' : 'jpg';
  const rnd = randomToken(8);
  const up = await fetch(item.url, { headers: { 'User-Agent': BROWSER_UA, Referer: 'https://www.reddit.com/' } });
  if (!up.ok) return errorResponse(502, 'PROVIDER_ERROR', 'Provider error', 'Gagal mengunduh media Reddit.');
  return new Response(up.body, {
    status: 200,
    headers: {
      'Content-Type': up.headers.get('content-type') || (isVideo ? 'video/mp4' : 'image/jpeg'),
      'Content-Disposition': `attachment; filename="mdy.web.id-${username}-${rnd}.${ext}"`,
      'X-Display-Filename': `mdy.web.id/${username}/${rnd}.${ext}`,
      'Cache-Control': 'private, no-store',
    },
  });
}

async function handleSnapchatAnalyze(rawUrl) {
  try {
    const res = await fetch(rawUrl, {
      headers: { 'User-Agent': BROWSER_UA, Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8' },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error('Snapchat page failed');
    const html = await res.text();
    const authorMatch = rawUrl.match(/snapchat\.com\/add\/([a-zA-Z0-9._-]+)/i) || html.match(/"creator":\{"@type":"Person","name":"([^"]+)"\}/i);
    const author = authorMatch ? `@${authorMatch[1]}` : '@snapchat';
    const titleMatch = html.match(/<meta\s+property=["']og:title["']\s+content=["'](.*?)["']/i);
    const title = titleMatch ? titleMatch[1] : 'Snapchat Media';

    const vidMatch = html.match(/<meta\s+property=["']og:video["']\s+content=["'](.*?)["']/i) ||
                     html.match(/"contentUrl":\s*"([^"]+)"/i) ||
                     html.match(/<video[^>]*src=["']([^"']+)["']/i);
    const imgMatch = html.match(/<meta\s+property=["']og:image["']\s+content=["'](.*?)["']/i);

    const items = [];
    const qualities = [];
    const downloads = {};
    const videos = [];
    const images = [];

    if (vidMatch) {
      const vidUrl = vidMatch[1].replace(/&amp;/g, '&');
      const token = encodeStreamToken({ u: vidUrl, usr: author.replace(/^@/, ''), k: 'video', q: 'hd' });
      const proxyUrl = `/api/download/stream/${token}`;
      videos.push(proxyUrl);
      downloads.hd = proxyUrl;
      downloads.mp4 = proxyUrl;
      qualities.push({ id: 'q_hd', quality: 'hd', label: 'HD Video', resolution: '720p', available: true, url: proxyUrl, type: 'video' });
      items.push({ id: 'video_1', index: 0, type: 'video', url: vidUrl, downloadUrl: proxyUrl, thumbnail: imgMatch?.[1] });
    } else if (imgMatch) {
      const imgUrl = imgMatch[1].replace(/&amp;/g, '&');
      const token = encodeStreamToken({ u: imgUrl, usr: author.replace(/^@/, ''), k: 'photo', q: 'original' });
      const proxyUrl = `/api/download/stream/${token}`;
      images.push(proxyUrl);
      downloads.hd = proxyUrl;
      downloads.photo = proxyUrl;
      items.push({ id: 'photo_1', index: 0, type: 'photo', url: imgUrl, downloadUrl: proxyUrl, thumbnail: imgUrl });
    }

    if (items.length === 0) {
      return errorResponse(404, 'MEDIA_NOT_FOUND', 'Not found', 'Media Snapchat tidak ditemukan.');
    }

    const type = videos.length > 0 ? 'video' : 'photo';
    const thumb = items[0]?.thumbnail || null;
    const proxiedThumb = thumb && isSafeUrl(thumb) ? `/api/download/thumb/${encodeStreamToken({ u: thumb })}` : null;

    return jsonResponse(200, {
      success: true,
      platform: 'snapchat',
      provider: 'snapchat',
      username: author,
      title,
      type,
      thumbnail: proxiedThumb,
      defaultQuality: videos.length > 0 ? 'hd' : 'photo',
      qualities,
      downloads,
      images,
      videos,
      items,
      slides: items.map((it, idx) => ({ index: idx + 1, type: it.type, isLivePhoto: false, photoUrl: it.downloadUrl, motionUrl: null, thumbnailUrl: it.thumbnail || it.downloadUrl })),
      sourceUrl: rawUrl,
    });
  } catch (_) {
    return errorResponse(404, 'MEDIA_NOT_FOUND', 'Not found', 'Konten Snapchat tidak ditemukan atau bersifat privat.');
  }
}

async function handleSnapchatDownload(rawUrl, quality = 'video', itemIndex = 0) {
  const analysis = await handleSnapchatAnalyze(rawUrl);
  const data = await analysis.json().catch(() => null);
  if (!data || !data.success || !Array.isArray(data.items) || data.items.length === 0) {
    return errorResponse(404, 'MEDIA_NOT_FOUND', 'Not found', 'Media Snapchat tidak ditemukan.');
  }
  const username = (data.username || 'snapchat').replace(/^@+/, '');
  const item = data.items[0];
  const isVideo = item.type === 'video';
  const ext = isVideo ? 'mp4' : 'jpg';
  const rnd = randomToken(8);
  const up = await fetch(item.url, { headers: { 'User-Agent': BROWSER_UA, Referer: 'https://www.snapchat.com/' } });
  if (!up.ok) return errorResponse(502, 'PROVIDER_ERROR', 'Provider error', 'Gagal mengunduh media Snapchat.');
  return new Response(up.body, {
    status: 200,
    headers: {
      'Content-Type': up.headers.get('content-type') || (isVideo ? 'video/mp4' : 'image/jpeg'),
      'Content-Disposition': `attachment; filename="mdy.web.id-${username}-${rnd}.${ext}"`,
      'X-Display-Filename': `mdy.web.id/${username}/${rnd}.${ext}`,
      'Cache-Control': 'private, no-store',
    },
  });
}
