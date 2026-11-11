'use strict';

/**
 * Unified Extractor Hub
 *
 * Coordinates platform extractors for:
 *  - X.com / Twitter
 *  - Threads
 *  - Snapchat
 *  - Reddit
 */

const { BaseExtractor, ExtractorStreamRegistry, sharedStreamRegistry } = require('./base.extractor');
const { XExtractor } = require('./x.extractor');
const { ThreadsExtractor } = require('./threads.extractor');
const { SnapchatExtractor } = require('./snapchat.extractor');
const { RedditExtractor } = require('./reddit.extractor');

const extractors = [
  new XExtractor(),
  new ThreadsExtractor(),
  new SnapchatExtractor(),
  new RedditExtractor(),
];

/**
 * Locate matching extractor instance for given URL.
 * @param {string} url
 * @returns {BaseExtractor|null}
 */
function getExtractorForUrl(url) {
  if (!url || typeof url !== 'string') return null;
  for (const ext of extractors) {
    if (ext.detect(url)) {
      return ext;
    }
  }
  return null;
}

/**
 * Retrieve extractor by platform id ('x', 'threads', 'snapchat', 'reddit').
 * @param {string} platformId
 * @returns {BaseExtractor|null}
 */
function getExtractorByPlatform(platformId) {
  const norm = String(platformId || '').toLowerCase().trim();
  return extractors.find(e => e.platformId === norm) || null;
}

module.exports = {
  BaseExtractor,
  ExtractorStreamRegistry,
  sharedStreamRegistry,
  XExtractor,
  ThreadsExtractor,
  SnapchatExtractor,
  RedditExtractor,
  extractors,
  getExtractorForUrl,
  getExtractorByPlatform,
};
