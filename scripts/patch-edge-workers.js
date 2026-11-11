'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const NEW_HANDLERS = fs.readFileSync(path.join(ROOT, 'scripts', 'edge-handlers.js'), 'utf8');

function patchFile(filePath) {
  console.log('Patching:', filePath);
  let content = fs.readFileSync(filePath, 'utf8');

  // 1. Insert NEW_HANDLERS after buildFlatZipBuffer
  if (!content.includes('handleXAnalyze')) {
    const zipAnchor = 'out.set(eocd, pos);\n  return out;\n}';
    if (!content.includes(zipAnchor)) {
      throw new Error('Could not find buildFlatZipBuffer end anchor in ' + filePath);
    }
    content = content.replace(zipAnchor, zipAnchor + '\n\n' + NEW_HANDLERS);
  }

  // 2. Update router to route X, Threads, Reddit, Snapchat
  const oldRouter = `          if (host.includes('instagram.com') || host.includes('instagr.am')) {
            if (pathname === '/api/download' && body.quality) {
              return await handleInstagramDownload(rawUrl, body.quality, body.index);
            }
            return await handleInstagramAnalyze(rawUrl);
          }
          if (!/(^|\\.)tiktok\\.com$/.test(host)) {
            return errorResponse(422, 'UNSUPPORTED_SOURCE', 'Sumber belum didukung', 'Platform ini belum didukung.');
          }`;

  const newRouter = `          if (host.includes('instagram.com') || host.includes('instagr.am')) {
            if (pathname === '/api/download' && body.quality) {
              return await handleInstagramDownload(rawUrl, body.quality, body.index);
            }
            return await handleInstagramAnalyze(rawUrl);
          }
          if (/(^|\\.)(twitter\\.com|x\\.com|t\\.co)$/.test(host)) {
            if (pathname === '/api/download' && body.quality) {
              return await handleXDownload(rawUrl, body.quality, body.index);
            }
            return await handleXAnalyze(rawUrl);
          }
          if (/(^|\\.)(threads\\.com|threads\\.net)$/.test(host)) {
            if (pathname === '/api/download' && body.quality) {
              return await handleThreadsDownload(rawUrl, body.quality, body.index);
            }
            return await handleThreadsAnalyze(rawUrl);
          }
          if (/(^|\\.)(reddit\\.com|redd\\.it)$/.test(host)) {
            if (pathname === '/api/download' && body.quality) {
              return await handleRedditDownload(rawUrl, body.quality, body.index);
            }
            return await handleRedditAnalyze(rawUrl);
          }
          if (/(^|\\.)snapchat\\.com$/.test(host)) {
            if (pathname === '/api/download' && body.quality) {
              return await handleSnapchatDownload(rawUrl, body.quality, body.index);
            }
            return await handleSnapchatAnalyze(rawUrl);
          }
          if (!/(^|\\.)tiktok\\.com$/.test(host)) {
            return errorResponse(422, 'UNSUPPORTED_SOURCE', 'Sumber belum didukung', 'Platform ini belum didukung.');
          }`;

  if (content.includes(oldRouter)) {
    content = content.replace(oldRouter, newRouter);
  } else {
    console.log('Router anchor not found in ' + filePath);
  }

  // 3. Update thumbMatch and streamMatch referers simultaneously
  const oldHostReferer = `} else if (upHost.includes('instagram.com') || upHost.includes('cdninstagram.com') || upHost.includes('fbcdn.net')) {
            referer = 'https://www.instagram.com/';
          }`;
  const newHostReferer = `} else if (upHost.includes('instagram.com') || upHost.includes('cdninstagram.com') || upHost.includes('fbcdn.net')) {
            referer = 'https://www.instagram.com/';
          } else if (upHost.includes('twimg.com') || upHost.includes('twitter.com') || upHost.includes('x.com')) {
            referer = 'https://x.com/';
          } else if (upHost.includes('threads.net') || upHost.includes('threads.com')) {
            referer = 'https://www.threads.com/';
          } else if (upHost.includes('reddit.com') || upHost.includes('redd.it') || upHost.includes('redditmedia.com')) {
            referer = 'https://www.reddit.com/';
          } else if (upHost.includes('snapchat.com') || upHost.includes('sc-cdn.net')) {
            referer = 'https://www.snapchat.com/';
          }`;

  content = content.replaceAll(oldHostReferer, newHostReferer);

  // 4. Update /api/download/zip
  const oldZip = `if (h.includes('instagram.com') || h.includes('instagr.am')) {
            return await handleInstagramDownload(rawUrl, 'zip', 0);
          }`;
  const newZip = `if (h.includes('instagram.com') || h.includes('instagr.am')) {
            return await handleInstagramDownload(rawUrl, 'zip', 0);
          }
          if (/(^|\\.)(twitter\\.com|x\\.com|t\\.co)$/.test(h)) {
            return await handleXDownload(rawUrl, 'zip', 0);
          }
          if (/(^|\\.)(threads\\.com|threads\\.net)$/.test(h)) {
            return await handleThreadsDownload(rawUrl, 'zip', 0);
          }
          if (/(^|\\.)(reddit\\.com|redd\\.it)$/.test(h)) {
            return await handleRedditDownload(rawUrl, 'zip', 0);
          }`;

  if (content.includes(oldZip)) {
    content = content.replace(oldZip, newZip);
  }

  fs.writeFileSync(filePath, content, 'utf8');
  console.log('Successfully patched:', filePath);
}

patchFile(path.join(ROOT, 'cf-worker.mjs'));
patchFile(path.join(ROOT, 'src', 'cf-worker.mjs'));
