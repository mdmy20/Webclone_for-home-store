'use strict';

/**
 * YouTube Provider Compatibility Layer (AHM7Provider -> YouTubeProvider)
 * Seamlessly routes all legacy AHM7 references to the upgraded multi-fallback YouTubeProvider.
 */

const {
  YouTubeProvider,
  youtubeProvider,
  sanitizeYouTubeChannel,
  buildYouTubeCustomFilename,
  ALLOWED_YOUTUBE_HOSTS,
} = require('../youtube');

class AHM7Provider extends YouTubeProvider {
  constructor(options = {}) {
    super(options);
  }
}

const ahm7Provider = new AHM7Provider();

module.exports = {
  AHM7Provider,
  ahm7Provider,
  YouTubeProvider,
  youtubeProvider,
  sanitizeYouTubeChannel,
  buildYouTubeCustomFilename,
  ALLOWED_YOUTUBE_HOSTS,
};
