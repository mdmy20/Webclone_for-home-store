'use strict';

/**
 * Consistent application errors.
 * Every API error is returned as:
 *   { success: false, error: { code, title, message } }
 */

const ERROR_CATALOG = {
  INVALID_URL: { status: 400, title: 'Invalid URL', message: 'Please enter a valid media URL.' },
  URL_BLOCKED: {
    status: 400,
    title: 'Invalid URL',
    message: 'This address cannot be used. Private, local, and internal network addresses are not allowed.',
  },
  SOURCE_UNSUPPORTED: {
    status: 422,
    title: 'Source not supported',
    message: 'Tiksavegram cannot process this website yet.',
  },
  SOURCE_UNAVAILABLE: {
    status: 503,
    title: 'Source unavailable',
    message: 'This source is currently unavailable.',
  },
  PROVIDER_ERROR: {
    status: 502,
    title: 'Provider error',
    message: 'Unable to process this TikTok URL right now.',
  },
  TIKTOK_PROVIDER_ERROR: {
    status: 502,
    title: 'TikTok Provider Error',
    message: 'TikTok sementara tidak dapat diproses. Silakan coba lagi.',
  },
  TIKTOK_TIMEOUT: {
    status: 504,
    title: 'TikTok Timeout',
    message: 'Koneksi ke penyedia TikTok melebihi batas waktu. Silakan coba lagi.',
  },
  TIKTOK_RATE_LIMITED: {
    status: 429,
    title: 'TikTok Rate Limited',
    message: 'Terlalu banyak permintaan ke TikTok saat ini. Silakan tunggu sebentar.',
  },
  TIKTOK_NO_MEDIA: {
    status: 404,
    title: 'Media Tidak Ditemukan',
    message: 'Media TikTok tidak ditemukan atau akun bersifat privat.',
  },
  TIKTOK_PARSE_ERROR: {
    status: 502,
    title: 'TikTok Parse Error',
    message: 'Gagal membaca respons media TikTok. Silakan coba lagi.',
  },
  ACCOUNT_PROVIDER_UNAVAILABLE: {
    status: 503,
    title: 'Account pack unavailable',
    message: 'Account pack provider is not configured.',
  },
  TT_DLP_NOT_INSTALLED: {
    status: 503,
    title: 'Engine Not Installed',
    message: 'Engine tt-dlp belum terpasang atau tidak ditemukan di server.',
  },
  PYTHON_NOT_FOUND: {
    status: 503,
    title: 'Python Not Found',
    message: 'Runtime Python 3.10+ tidak ditemukan di server.',
  },
  INVALID_USERNAME: {
    status: 400,
    title: 'Invalid Username',
    message: 'Masukkan username TikTok yang valid (contoh: @username atau https://www.tiktok.com/@username).',
  },
  ACCOUNT_NOT_FOUND: {
    status: 404,
    title: 'Account Not Found',
    message: 'Akun TikTok tidak ditemukan. Periksa kembali ejaan username.',
  },
  ACCOUNT_PRIVATE: {
    status: 403,
    title: 'Private Account',
    message: 'Akun TikTok ini bersifat privat sehingga media tidak dapat diakses secara publik.',
  },
  NO_PUBLIC_POSTS: {
    status: 404,
    title: 'No Public Posts',
    message: 'Akun TikTok ini tidak memiliki postingan publik yang dapat diunduh.',
  },
  SCRAPER_TIMEOUT: {
    status: 504,
    title: 'Account Scan Timeout',
    message: 'Waktu pemindaian akun TikTok habis. Silakan coba lagi dengan jumlah postingan lebih kecil.',
  },
  SCRAPER_FAILED: {
    status: 502,
    title: 'Account Scan Failed',
    message: 'Gagal mengambil data akun dari TikTok. Silakan coba beberapa saat lagi.',
  },
  MEDIA_DOWNLOAD_FAILED: {
    status: 502,
    title: 'Media Download Failed',
    message: 'Gagal mengunduh file media dari akun TikTok ini.',
  },
  ZIP_CREATION_FAILED: {
    status: 500,
    title: 'ZIP Creation Failed',
    message: 'Gagal membuat arsip ZIP untuk media akun ini.',
  },
  STORAGE_LIMIT_EXCEEDED: {
    status: 413,
    title: 'Storage Limit Exceeded',
    message: 'Ukuran total paket media melebihi batas penyimpanan maksimum.',
  },
  MEDIA_NOT_FOUND: {
    status: 404,
    title: 'Media not found',
    message: 'No downloadable media was found.',
  },
  MEDIA_PRIVATE: { status: 403, title: 'Private media', message: 'This media cannot be accessed.' },
  MEDIA_RESTRICTED: {
    status: 403,
    title: 'Restricted media',
    message: 'This media is unavailable (it may be age-restricted, region-blocked, or private).',
  },
  AUTH_REQUIRED: {
    status: 403,
    title: 'Authentication required',
    message: 'This media requires access that Tiksavegram cannot use.',
  },
  DRM_PROTECTED: {
    status: 451,
    title: 'Protected media',
    message: 'This media uses protection that Tiksavegram does not bypass.',
  },
  LIVE_UNSUPPORTED: {
    status: 422,
    title: 'Live stream',
    message: 'Live streams cannot be downloaded. Try again after the broadcast has ended.',
  },
  PLAYLIST_UNSUPPORTED: {
    status: 422,
    title: 'Playlist not supported',
    message: 'Please submit the URL of a single video or audio item.',
  },
  MEDIA_TOO_LONG: {
    status: 413,
    title: 'Media too long',
    message: 'This media exceeds the maximum supported duration.',
  },
  FILE_TOO_LARGE: {
    status: 413,
    title: 'File too large',
    message: 'The requested file exceeds the maximum supported size.',
  },
  QUALITY_UNAVAILABLE: {
    status: 422,
    title: 'Quality unavailable',
    message: 'The selected quality is not provided by the source.',
  },
  FORMAT_UNAVAILABLE: {
    status: 422,
    title: 'Format unavailable',
    message: 'The selected format cannot be generated for this media.',
  },
  MEDIA_EXPIRED: {
    status: 410,
    title: 'Analysis expired',
    message: 'This analysis has expired. Please analyze the URL again.',
  },
  PROCESSING_FAILED: {
    status: 500,
    title: 'Processing failed',
    message: 'The media could not be processed.',
  },
  TIMEOUT: { status: 504, title: 'Request timed out', message: 'Please try again.' },
  RATE_LIMITED: { status: 429, title: 'Too many requests', message: 'Please wait before trying again.' },
  UPSTREAM_RATE_LIMITED: {
    status: 503,
    title: 'Source is busy',
    message: 'The source is temporarily limiting requests. Please try again later.',
  },
  TOO_MANY_ACTIVE_JOBS: {
    status: 429,
    title: 'Too many requests',
    message: 'You already have several downloads in progress. Please wait for them to finish.',
  },
  JOB_NOT_FOUND: { status: 404, title: 'Not found', message: 'This download job does not exist.' },
  DOWNLOAD_EXPIRED: {
    status: 410,
    title: 'Download expired',
    message: 'This download link has expired. Please process the media again.',
  },
  DOWNLOAD_NOT_READY: {
    status: 409,
    title: 'Not ready',
    message: 'This file is not ready yet.',
  },
  CANCELLED: { status: 409, title: 'Cancelled', message: 'This download was cancelled.' },
  BAD_REQUEST: { status: 400, title: 'Bad request', message: 'The request is invalid.' },
  PAYLOAD_TOO_LARGE: { status: 413, title: 'Bad request', message: 'The request body is too large.' },
  NOT_FOUND: { status: 404, title: 'Not found', message: 'The requested resource was not found.' },
  METHOD_NOT_ALLOWED: { status: 405, title: 'Not allowed', message: 'Method not allowed.' },
  TOOLING_UNAVAILABLE: {
    status: 503,
    title: 'Service unavailable',
    message: 'The media processing service is not available right now.',
  },
  INTERNAL_ERROR: { status: 500, title: 'Something went wrong', message: 'An unexpected error occurred.' },
};

class AppError extends Error {
  constructor(code, overrideMessage, details) {
    const entry = ERROR_CATALOG[code] || ERROR_CATALOG.INTERNAL_ERROR;
    super(overrideMessage || entry.message);
    this.name = 'AppError';
    this.code = ERROR_CATALOG[code] ? code : 'INTERNAL_ERROR';
    this.status = entry.status;
    this.title = entry.title;
    this.details = details;
  }

  toJSON() {
    return {
      success: false,
      code: this.code,
      message: this.message,
      error: { code: this.code, title: this.title, message: this.message },
    };
  }
}

function toAppError(err) {
  if (err instanceof AppError) return err;
  if (err && err.code && ERROR_CATALOG[err.code]) {
    return new AppError(err.code, err.message);
  }
  return new AppError('INTERNAL_ERROR');
}

module.exports = { AppError, ERROR_CATALOG, toAppError };
