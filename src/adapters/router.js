'use strict';

/**
 * Source-to-Worker Router
 * Enforces strict isolation:
 *  - TikTok & TikTok Account -> tiktok worker (savetik only, NO yt-dlp, NO argon2, NO instagram logic)
 *  - Instagram & Threads -> instagram worker (instagramProvider only, NO yt-dlp, NO argon2)
 *  - YouTube, X, Reddit, Facebook, Other -> youtube worker (yt-dlp allowed + ffmpeg OR AHM7Provider)
 */

function getWorkerForSource(source) {
  if (source === 'tiktok' || source === 'tiktok-account') return 'tiktok'; // savetik only
  if (source === 'instagram' || source === 'threads') return 'instagram'; // instagramProvider only
  if (source === 'peachr' || source === 'fetch') return 'fetch'; // peachrProvider only (NO yt-dlp)
  return 'youtube'; // yt-dlp allowed (youtube, x, reddit, fb, other)
}

function isYtDlpAllowed(source) {
  return !['tiktok', 'tiktok-account', 'instagram', 'threads', 'peachr', 'fetch'].includes(source);
}

module.exports = {
  getWorkerForSource,
  isYtDlpAllowed,
};
