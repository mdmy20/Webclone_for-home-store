'use strict';

/**
 * MDY TerapikPak Provider
 * 
 * High-performance, production-grade integration for:
 * 1. PikPak Cloud Storage (mypikpak.com / mypikpak.net)
 *    - Captcha token generation via MD5 hashing chain
 *    - Share info & metadata extraction
 *    - Nested folder & subfolder navigation
 *    - High-speed direct CDN streaming & download URLs
 * 2. TeraBox Cloud Storage (terabox.com / 1024tera.com / terabox.app)
 *    - Share URL normalization & surl extraction
 *    - jsToken & dp-logid extraction
 *    - Recursive directory listing & pagination
 *    - Media previews & file metadata
 */

const crypto = require('node:crypto');
const logger = require('../logger');
const { AppError } = require('../errors');

// PikPak API Constants
const PIKPAK_CLIENT_ID = 'YUMx5nI8ZU8Ap8pm';
const PIKPAK_CLIENT_VERSION = '2.0.0';
const PIKPAK_PACKAGE_NAME = 'mypikpak.com';
const PIKPAK_ALGORITHMS = [
  'C9qPpZLN8ucRTaTiUMWYS9cQvWOE',
  '+r6CQVxjzJV6LCV',
  'F',
  'pFJRC',
  '9WXYIDGrwTCz2OiVlgZa90qpECPD6olt',
  '/750aCr4lm/Sly/c',
  'RB+DT/gZCrbV',
  '',
  'CyLsf7hdkIRxRm215hl',
  '7xHvLi2tOYP0Y92b',
  'ZGTXXxu8E/MIWaEDB+Sm/',
  '1UI3',
  'E7fP5Pfijd+7K+t6Tg/NhuLq0eEUVChpJSkrKxpO',
  'ihtqpG6FMt65+Xk+tWUH2',
  'NhXXU9rg4XXdzo7u5o',
];

const DEFAULT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

// In-memory captcha token cache with TTL
let cachedPikPakToken = null;
let cachedPikPakTokenExpiresAt = 0;
let cachedDeviceId = null;

function md5(str) {
  return crypto.createHash('md5').update(str).digest('hex');
}

function getPikPakDeviceId() {
  if (!cachedDeviceId) {
    cachedDeviceId = crypto.randomBytes(16).toString('hex');
  }
  return cachedDeviceId;
}

function signPikPakCaptcha(deviceId, ts) {
  let s = PIKPAK_CLIENT_ID + PIKPAK_CLIENT_VERSION + PIKPAK_PACKAGE_NAME + deviceId + ts;
  for (let i = 0; i < PIKPAK_ALGORITHMS.length; i++) {
    s = md5(s + PIKPAK_ALGORITHMS[i]);
  }
  return '1.' + s;
}

async function getPikPakCaptchaToken(forceFresh = false) {
  const now = Date.now();
  if (!forceFresh && cachedPikPakToken && cachedPikPakTokenExpiresAt > now + 30_000) {
    return cachedPikPakToken;
  }

  const deviceId = getPikPakDeviceId();
  const ts = String(now);
  const sign = signPikPakCaptcha(deviceId, ts);

  const initUrl = `https://user.mypikpak.net/v1/shield/captcha/init?client_id=${PIKPAK_CLIENT_ID}`;
  const resp = await fetch(initUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': DEFAULT_UA,
      'X-Client-ID': PIKPAK_CLIENT_ID,
      'X-Device-ID': deviceId,
    },
    body: JSON.stringify({
      action: 'GET:/drive/v1/share',
      captcha_token: '',
      client_id: PIKPAK_CLIENT_ID,
      device_id: deviceId,
      meta: {
        captcha_sign: sign,
        client_version: PIKPAK_CLIENT_VERSION,
        package_name: PIKPAK_PACKAGE_NAME,
        timestamp: ts,
      },
      redirect_uri: 'xlaccsdk01://xbase.cloud/callback?state=harbor',
    }),
  });

  if (!resp.ok) {
    const errText = await resp.text();
    logger.warn('PikPak captcha/init HTTP error', { status: resp.status, body: errText.slice(0, 200) });
    throw new AppError('EXTERNAL_ERROR', `PikPak service response: HTTP ${resp.status}`);
  }

  const data = await resp.json();
  if (!data || !data.captcha_token) {
    throw new AppError('EXTERNAL_ERROR', data?.error_description || 'Failed to initialize PikPak session.');
  }

  cachedPikPakToken = data.captcha_token;
  const ttlSec = Number(data.expires_in) || 300;
  cachedPikPakTokenExpiresAt = now + ttlSec * 1000;
  return cachedPikPakToken;
}

function formatBytes(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(n) / Math.log(1024));
  return `${(n / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 2)} ${units[i] || 'TB'}`;
}

function isPikPakUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    const host = u.hostname.toLowerCase();
    return host.includes('mypikpak.com') || host.includes('mypikpak.net') || host.includes('pikpak.me');
  } catch (_) {
    return false;
  }
}

function isTeraBoxUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    const host = u.hostname.toLowerCase();
    return (
      host.includes('terabox') ||
      host.includes('1024tera') ||
      host.includes('terashare') ||
      host.includes('dubox') ||
      host.includes('nephobox') ||
      host.includes('4funbox') ||
      host.includes('mirrobox') ||
      host.includes('tibibox') ||
      host.includes('momerybox')
    );
  } catch (_) {
    return false;
  }
}

function parsePikPakShare(rawUrl) {
  try {
    const u = new URL(rawUrl);
    const parts = u.pathname.split('/').filter(Boolean);
    const sIdx = parts.indexOf('s');
    if (sIdx === -1 || sIdx + 1 >= parts.length) {
      throw new Error('Invalid PikPak share link format');
    }
    const shareId = parts[sIdx + 1];
    const initialParentId = parts.length > sIdx + 2 ? parts[sIdx + 2] : '';
    const fileId = parts.length > sIdx + 3 ? parts[sIdx + 3] : '';
    const pwd = u.searchParams.get('pwd') || u.searchParams.get('pass_code') || '';
    return { shareId, initialParentId, fileId, pwd };
  } catch (err) {
    throw new AppError('INVALID_URL', 'Invalid PikPak share URL: ' + err.message);
  }
}

function parseTeraBoxShare(rawUrl) {
  try {
    const u = new URL(rawUrl);
    let surl = u.searchParams.get('surl') || '';
    if (!surl) {
      const match = u.pathname.match(/\/s\/([a-zA-Z0-9_\-]+)/);
      if (match) {
        surl = match[1];
        if (surl.startsWith('1')) surl = surl.slice(1);
      }
    }
    const dir = u.searchParams.get('path') || u.searchParams.get('dir') || '';
    const pwd = u.searchParams.get('pwd') || '';
    return { surl, dir, pwd };
  } catch (err) {
    throw new AppError('INVALID_URL', 'Invalid TeraBox share URL: ' + err.message);
  }
}

/**
 * Fetch PikPak share root and folder contents
 */
async function browsePikPak({ url, shareId, parentId = '', pageToken = '', pwd = '', limit = 100 }) {
  if (!shareId && url) {
    const parsed = parsePikPakShare(url);
    shareId = parsed.shareId;
    if (!parentId) parentId = parsed.initialParentId;
    if (!pwd) pwd = parsed.pwd;
  }

  if (!shareId) {
    throw new AppError('INVALID_URL', 'PikPak Share ID is required.');
  }

  const deviceId = getPikPakDeviceId();
  let token = await getPikPakCaptchaToken();

  const headers = {
    'User-Agent': DEFAULT_UA,
    'X-Client-ID': PIKPAK_CLIENT_ID,
    'X-Device-ID': deviceId,
    'X-Captcha-Token': token,
  };

  let shareTitle = '';
  let passCodeToken = '';
  let files = [];
  let rootFiles = [];
  let nextPageToken = '';

  // 1. Always fetch share root to obtain passCodeToken, share title, and validate access
  const shareUrl = `https://api-drive.mypikpak.net/drive/v1/share?share_id=${encodeURIComponent(shareId)}${pwd ? `&pass_code=${encodeURIComponent(pwd)}` : ''}`;
  let shareResp = await fetch(shareUrl, { headers });

  // Handle token expiration retry
  if (shareResp.status === 400 || shareResp.status === 401) {
    token = await getPikPakCaptchaToken(true);
    headers['X-Captcha-Token'] = token;
    shareResp = await fetch(shareUrl, { headers });
  }

  if (!shareResp.ok) {
    const errData = await shareResp.json().catch(() => ({}));
    if (errData.error_code === 10 || errData.error === 'need_pass_code') {
      return {
        success: false,
        requirePassword: true,
        provider: 'pikpak',
        shareId,
        error: 'This PikPak share is password protected.',
      };
    }
    throw new AppError('EXTERNAL_ERROR', errData.error_description || `PikPak HTTP ${shareResp.status}`);
  }

  const shareData = await shareResp.json();
  shareTitle = shareData.share_title || 'PikPak Shared Folder';
  passCodeToken = shareData.pass_code_token || '';

  const allRootFiles = shareData.files || [];
  const defaultFolderId = (allRootFiles.length === 1 && allRootFiles[0].kind === 'drive#folder')
    ? allRootFiles[0].id
    : '';

  // If root contains a single folder and no subfolder requested, open it
  if (defaultFolderId && !parentId) {
    parentId = defaultFolderId;
    shareTitle = allRootFiles[0].name || shareTitle;
  } else {
    rootFiles = allRootFiles;
  }

  // 2. If parentId specified, fetch folder detail with passCodeToken
  if (parentId) {
    const detailUrl = `https://api-drive.mypikpak.net/drive/v1/share/detail?share_id=${encodeURIComponent(shareId)}&parent_id=${encodeURIComponent(parentId)}&limit=${limit}${pageToken ? `&page_token=${encodeURIComponent(pageToken)}` : ''}${passCodeToken ? `&pass_code_token=${encodeURIComponent(passCodeToken)}` : ''}`;
    let detailResp = await fetch(detailUrl, { headers });

    if (detailResp.status === 400 || detailResp.status === 401) {
      token = await getPikPakCaptchaToken(true);
      headers['X-Captcha-Token'] = token;
      detailResp = await fetch(detailUrl, { headers });
    }

    if (detailResp.ok) {
      const detailData = await detailResp.json();
      files = detailData.files || [];
      nextPageToken = detailData.next_page_token || '';
    } else {
      // If detail failed (e.g. parentId was invalid/deleted or pointed to a file), try fallback to root folder
      let fallbackSuccess = false;
      if (defaultFolderId && defaultFolderId !== parentId) {
        const fallbackUrl = `https://api-drive.mypikpak.net/drive/v1/share/detail?share_id=${encodeURIComponent(shareId)}&parent_id=${encodeURIComponent(defaultFolderId)}&limit=${limit}${passCodeToken ? `&pass_code_token=${encodeURIComponent(passCodeToken)}` : ''}`;
        let fallbackResp = await fetch(fallbackUrl, { headers });
        if (fallbackResp.status === 400 || fallbackResp.status === 401) {
          token = await getPikPakCaptchaToken(true);
          headers['X-Captcha-Token'] = token;
          fallbackResp = await fetch(fallbackUrl, { headers });
        }
        if (fallbackResp.ok) {
          const fallbackData = await fallbackResp.json();
          files = fallbackData.files || [];
          nextPageToken = fallbackData.next_page_token || '';
          parentId = defaultFolderId;
          shareTitle = allRootFiles[0]?.name || shareTitle;
          fallbackSuccess = true;
        }
      }

      if (!fallbackSuccess) {
        if (allRootFiles.length > 0) {
          files = allRootFiles;
          parentId = '';
        } else {
          const errData = await detailResp.json().catch(() => ({}));
          throw new AppError('EXTERNAL_ERROR', errData.error_description || `PikPak HTTP ${detailResp.status}`);
        }
      }
    }
  } else {
    files = allRootFiles;
  }

  // Separate folders and files
  const folderList = [];
  const fileList = [];

  for (const f of files) {
    const isFolder = f.kind === 'drive#folder';
    if (isFolder) {
      folderList.push({
        id: f.id,
        name: f.name,
        kind: 'folder',
        size: 0,
        sizeFormatted: '--',
        modifiedTime: f.modified_time,
      });
    } else {
      const sizeNum = Number(f.size) || 0;
      fileList.push({
        id: f.id,
        name: f.name,
        kind: 'file',
        size: sizeNum,
        sizeFormatted: formatBytes(sizeNum),
        extension: f.file_extension || (f.name.includes('.') ? '.' + f.name.split('.').pop() : ''),
        mimeType: f.mime_type || 'application/octet-stream',
        thumbnail: f.thumbnail_link || f.icon_link || '',
        modifiedTime: f.modified_time,
      });
    }
  }

  return {
    success: true,
    provider: 'pikpak',
    shareId,
    shareTitle,
    parentId,
    passCodeToken,
    folders: folderList,
    files: fileList,
    totalItems: folderList.length + fileList.length,
    nextPageToken,
    hasMore: !!nextPageToken,
  };
}

/**
 * Fetch direct CDN stream & download links for a PikPak file
 */
async function getPikPakFileInfo({ shareId, fileId, passCodeToken = '' }) {
  if (!shareId || !fileId) {
    throw new AppError('INVALID_INPUT', 'Share ID and File ID are required.');
  }

  const deviceId = getPikPakDeviceId();
  let token = await getPikPakCaptchaToken();

  const headers = {
    'User-Agent': DEFAULT_UA,
    'X-Client-ID': PIKPAK_CLIENT_ID,
    'X-Device-ID': deviceId,
    'X-Captcha-Token': token,
  };

  const fiUrl = `https://api-drive.mypikpak.net/drive/v1/share/file_info?share_id=${encodeURIComponent(shareId)}&file_id=${encodeURIComponent(fileId)}${passCodeToken ? `&pass_code_token=${encodeURIComponent(passCodeToken)}` : ''}`;
  let fiResp = await fetch(fiUrl, { headers });

  if (fiResp.status === 400 || fiResp.status === 401) {
    token = await getPikPakCaptchaToken(true);
    headers['X-Captcha-Token'] = token;
    fiResp = await fetch(fiUrl, { headers });
  }

  if (!fiResp.ok) {
    const errData = await fiResp.json().catch(() => ({}));
    throw new AppError('EXTERNAL_ERROR', errData.error_description || `PikPak HTTP ${fiResp.status}`);
  }

  const fiData = await fiResp.json();
  const info = fiData.file_info || fiData.file || {};

  const medias = [];
  if (Array.isArray(info.medias)) {
    for (const m of info.medias) {
      const url = m.link?.url || m.media_url?.url || '';
      if (url) {
        medias.push({
          quality: m.media_name || m.resolution_name || 'Original',
          resolution: m.resolution_name || `${m.resolution_width}x${m.resolution_height}`,
          width: m.resolution_width,
          height: m.resolution_height,
          url,
        });
      }
    }
  }

  const primaryDownloadUrl = medias.length > 0 ? medias[0].url : (info.web_content_link || '');
  const sizeNum = Number(info.size) || 0;

  return {
    success: true,
    provider: 'pikpak',
    fileId: info.id || fileId,
    name: info.name || 'download',
    size: sizeNum,
    sizeFormatted: formatBytes(sizeNum),
    mimeType: info.mime_type || 'application/octet-stream',
    thumbnail: info.thumbnail_link || info.icon_link || '',
    downloadUrl: primaryDownloadUrl,
    streamUrl: primaryDownloadUrl,
    webContentLink: info.web_content_link || '',
    medias,
  };
}

/**
 * Fetch TeraBox share directory listing & files
 */
async function browseTeraBox({ url, surl, dir = '', page = 1, pwd = '' }) {
  if (!surl && url) {
    const parsed = parseTeraBoxShare(url);
    surl = parsed.surl;
    if (!dir) dir = parsed.dir;
    if (!pwd) pwd = parsed.pwd;
  }

  if (!surl) {
    throw new AppError('INVALID_URL', 'TeraBox surl is required.');
  }

  let data = null;

  // 1. Primary Attempt: Direct clean request across TeraBox mirrors without premature 400141 exit
  const cleanQueryParams = [
    'app_id=250528',
    `shorturl=${encodeURIComponent(surl)}`,
    dir ? `dir=${encodeURIComponent(dir)}` : 'root=1',
    `page=${page}`,
    'num=100',
  ];
  if (pwd) cleanQueryParams.push(`pwd=${encodeURIComponent(pwd)}`);

  let lastErrno = null;
  const teraHosts = ['www.1024tera.com', 'dm.1024tera.com', 'terabox.app', 'www.1024terabox.com'];
  for (const host of teraHosts.slice(0, 3)) {
    try {
      const cleanUrl = `https://${host}/share/list?${cleanQueryParams.join('&')}`;
      const cleanResp = await fetch(cleanUrl, {
        headers: {
          'User-Agent': DEFAULT_UA,
          'Accept': 'application/json, text/plain, */*',
        },
      });
      if (cleanResp.ok) {
        const json = await cleanResp.json();
        if (json && json.errno === 0 && (Array.isArray(json.list) || json.share_id || json.shareid)) {
          data = json;
          break;
        }
        if (json && json.errno !== undefined) {
          lastErrno = json.errno;
        }
      }
    } catch (_) {}
  }

  // 3. Always enrich shareid/uk/sign/timestamp (and cookies/jsToken/randsk/ssrFiles if needed)
  let shareid = data?.shareid || data?.share_id || '';
  let uk = data?.uk || '';
  let sign = data?.sign || '';
  let timestamp = data?.timestamp || '';
  let randsk = '';
  let jsToken = '';
  let cookieHeader = '';
  let ssrFiles = [];
  let activeShareHost = 'www.1024tera.com';
  const sharePathQuery = `surl=${encodeURIComponent(surl)}${dir ? `&path=${encodeURIComponent(dir)}` : ''}`;
  let sharePageUrl = `https://${activeShareHost}/wap/share/filelist?${sharePathQuery}`;

  if (!data || !(shareid && uk && sign && timestamp)) {
    for (const host of teraHosts) {
      const candidatePageUrl = `https://${host}/wap/share/filelist?${sharePathQuery}`;
      try {
        const pageResp = await fetch(candidatePageUrl, {
          headers: {
            'User-Agent': DEFAULT_UA,
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'Accept-Language': 'en-US,en;q=0.9',
          },
        });
        if (!pageResp.ok) continue;
        const rawSetCookie = pageResp.headers.get('set-cookie') || '';
        const parsedCookie = rawSetCookie
          .split(/,(?=[a-zA-Z0-9_\-]+=[^;]+)/)
          .map(c => c.split(';')[0].trim())
          .filter(c => c && !c.toLowerCase().startsWith('path=') && !c.toLowerCase().startsWith('domain='))
          .join('; ');
        if (parsedCookie) cookieHeader = parsedCookie;

        const html = await pageResp.text();
        const m = html.match(/fn%28%22([^%]+)%22%29/) || html.match(/"jsToken"[:=]\s*"([^"]+)"/) || html.match(/jsToken\s*=\s*['"]([^'"]+)['"]/);
        if (m && m[1]) jsToken = m[1];

        const stateMatch = html.match(/window\.__INITIAL_STATE__\s*=\s*(\{[\s\S]*?\});/);
        if (stateMatch) {
          try {
            const st = JSON.parse(stateMatch[1]);
            const sh = st.pinia?.share || st.share;
            const si = sh?.shareInfo || st.shareInfo || sh;
            shareid = shareid || si?.shareid || '';
            uk = uk || si?.uk || '';
            sign = sign || si?.sign || '';
            timestamp = timestamp || si?.timestamp || '';
            randsk = randsk || si?.randsk || '';
            if (Array.isArray(sh?.shareFiles) && sh.shareFiles.length > 0) {
              ssrFiles = sh.shareFiles;
            } else if (Array.isArray(sh?.initialFiles) && sh.initialFiles.length > 0) {
              ssrFiles = sh.initialFiles;
            }
          } catch (_) {}
        }
        if (jsToken || shareid || ssrFiles.length > 0) {
          activeShareHost = host;
          sharePageUrl = candidatePageUrl;
          break;
        }
      } catch (_) {}
    }

    // Fallback to /api/shorturlinfo for shareid/uk/sign/timestamp if still incomplete
    if (!shareid || !sign || !timestamp) {
      try {
        const shortUrlSurl = surl.startsWith('1') ? surl : `1${surl}`;
        const infoUrl = `https://${activeShareHost}/api/shorturlinfo?app_id=250528&web=1&channel=dubox&clienttype=0&shorturl=${encodeURIComponent(shortUrlSurl)}&root=1`;
        const infoResp = await fetch(infoUrl, { headers: { 'User-Agent': DEFAULT_UA, Referer: sharePageUrl } });
        if (infoResp.ok) {
          const infoJson = await infoResp.json();
          if (infoJson && infoJson.errno === 0) {
            shareid = shareid || infoJson.shareid || '';
            uk = uk || infoJson.uk || '';
            sign = sign || infoJson.sign || '';
            timestamp = timestamp || infoJson.timestamp || '';
            if (!data && !dir && Array.isArray(infoJson.list) && infoJson.list.length > 0) {
              data = infoJson;
            }
          }
        }
      } catch (_) {}
    }
  }

  if (!data) {
    const queryParams = [
      'app_id=250528',
      'web=1',
      'channel=dubox',
      'clienttype=0',
      `shorturl=${encodeURIComponent(surl)}`,
      dir ? `dir=${encodeURIComponent(dir)}` : 'root=1',
      `page=${page}`,
      'num=100',
    ];
    if (jsToken) queryParams.push(`jsToken=${encodeURIComponent(jsToken)}`);
    if (randsk) queryParams.push(`randsk=${encodeURIComponent(randsk)}`);
    if (pwd) queryParams.push(`pwd=${encodeURIComponent(pwd)}`);

    for (const host of [activeShareHost, ...teraHosts.filter(h => h !== activeShareHost)]) {
      try {
        const apiUrl = `https://${host}/share/list?${queryParams.join('&')}`;
        const reqHeaders = {
          'User-Agent': DEFAULT_UA,
          'Referer': sharePageUrl,
          'Accept': 'application/json, text/plain, */*',
        };
        if (cookieHeader) reqHeaders['Cookie'] = cookieHeader;

        const resp = await fetch(apiUrl, { headers: reqHeaders });
        if (resp.ok) {
          const json = await resp.json();
          if (json && json.errno === 0) {
            data = json;
            shareid = shareid || json.share_id || json.shareid || '';
            uk = uk || json.uk || '';
            break;
          } else if (json && json.errno !== undefined) {
            lastErrno = json.errno;
          }
        }
      } catch (_) {}
    }

    if (!data && ssrFiles.length > 0) {
      data = { errno: 0, list: ssrFiles, shareid, uk };
    }

    if (!data) {
      if (lastErrno === -9 || lastErrno === -12 || lastErrno === 2 || lastErrno === 460030) {
        return {
          success: false,
          requirePassword: true,
          provider: 'terabox',
          surl,
          error: 'This TeraBox share requires a password or verification.',
        };
      }
      throw new AppError('EXTERNAL_ERROR', `TeraBox error: ${lastErrno || 'UNAVAILABLE'}`);
    }
  }

  const folderList = [];
  const fileList = [];
  const items = Array.isArray(data.list) ? data.list : [];

  for (const item of items) {
    const isDir = String(item.isdir) === '1' || item.isdir === 1;
    const sizeNum = Number(item.size) || 0;
    const name = item.server_filename || item.filename || 'item';
    const thumbs = item.thumbs || {};
    const thumbUrl = thumbs.url3 || thumbs.url2 || thumbs.url1 || thumbs.icon || '';
    const isVideoFile = String(item.category) === '1' || /\.(mp4|mkv|mov|webm|avi|flv|m4v|3gp|ts)$/i.test(name);

    if (isDir) {
      folderList.push({
        id: String(item.fs_id),
        name,
        path: item.path || (dir ? `${dir}/${name}` : `/${name}`),
        kind: 'folder',
        size: 0,
        sizeFormatted: '--',
        modifiedTime: item.server_mtime,
      });
    } else {
      let resolvedUrl = item.dlink || item.download_url || item.direct_link || '';
      if (!resolvedUrl && isVideoFile && shareid && uk && sign && timestamp && item.fs_id) {
        resolvedUrl = `https://www.1024tera.com/share/streaming?app_id=250528&web=1&channel=dubox&clienttype=0&type=M3U8_AUTO_480&shareid=${encodeURIComponent(shareid)}&uk=${encodeURIComponent(uk)}&sign=${encodeURIComponent(sign)}&timestamp=${encodeURIComponent(timestamp)}&fid=${encodeURIComponent(item.fs_id)}`;
      }
      const proxyDlUrl = resolvedUrl
        ? `/api/v1/terapikpak/download?url=${encodeURIComponent(resolvedUrl)}&filename=${encodeURIComponent(isVideoFile ? name.replace(/\.[^.]+$/, '.mp4') : name)}`
        : '';
      fileList.push({
        id: String(item.fs_id),
        name,
        path: item.path || (dir ? `${dir}/${name}` : `/${name}`),
        kind: 'file',
        size: sizeNum,
        sizeFormatted: formatBytes(sizeNum),
        extension: name.includes('.') ? '.' + name.split('.').pop() : '',
        mimeType: isVideoFile ? 'video/mp4' : 'application/octet-stream',
        thumbnail: thumbUrl,
        downloadUrl: proxyDlUrl || resolvedUrl,
        streamUrl: resolvedUrl,
        modifiedTime: item.server_mtime,
      });
    }
  }

  // Generate breadcrumb list from path
  const breadcrumbs = [{ name: 'Root', dir: '' }];
  if (dir) {
    const parts = dir.split('/').filter(Boolean);
    let accum = '';
    for (const part of parts) {
      accum += '/' + part;
      breadcrumbs.push({ name: part, dir: accum });
    }
  }

  return {
    success: true,
    provider: 'terabox',
    surl,
    shareid,
    uk,
    sign,
    timestamp,
    currentDir: dir,
    breadcrumbs,
    folders: folderList,
    files: fileList,
    totalItems: folderList.length + fileList.length,
    page: Number(page) || 1,
    hasMore: items.length >= 100,
  };
}

module.exports = {
  isPikPakUrl,
  isTeraBoxUrl,
  parsePikPakShare,
  parseTeraBoxShare,
  browsePikPak,
  getPikPakFileInfo,
  browseTeraBox,
  formatBytes,
};
