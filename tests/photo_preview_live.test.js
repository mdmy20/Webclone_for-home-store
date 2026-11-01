'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { SavetikProvider, SavetikStreamRegistry } = require('../src/providers/savetik');
const { createZipArchive } = require('../src/zip');

test('TikTok Photo / Slideshow & True Live Photo Suite', async t => {
  const registry = new SavetikStreamRegistry();
  const provider = new SavetikProvider({ registry });

  await t.test('Unit: parsePhoto accurately separates still images and genuine Live Photo motion assets', () => {
    // Sample HTML with 2 slides: Slide 1 is still photo, Slide 2 is Live Photo with motion video
    const sampleHtml = `
      <div class="photo-list">
        <ul class="download-box">
          <li>
            <div class="download-items">
              <div class="download-items__thumb">
                <img src="https://p16-common-sign.tiktokcdn-us.com/photo1_thumb.jpg" alt="thumb1" />
              </div>
              <div class="download-items__btn">
                <a href="https://dl.snapcdn.app/get?token=token_photo1.jpeg" class="abutton" title="Download Photo">Download Photo</a>
              </div>
            </div>
          </li>
          <li>
            <div class="download-items">
              <div class="download-items__thumb">
                <img src="https://p16-common-sign.tiktokcdn-us.com/photo2_thumb.jpg" alt="thumb2" />
              </div>
              <div class="download-items__btn">
                <a href="https://dl.snapcdn.app/get?token=token_photo2.jpeg" class="abutton" title="Download Photo">Download Photo</a>
                <a href="https://dl.snapcdn.app/get?token=token_motion2.mp4" class="abutton btn-live" title="Download Live Photo">Download Live Photo</a>
              </div>
            </div>
          </li>
        </ul>
      </div>
    `;

    const parsed = provider.parsePhoto(sampleHtml);
    assert.equal(parsed.slides.length, 2);

    // Slide 1: STILL PHOTO
    assert.equal(parsed.slides[0].index, 1);
    assert.equal(parsed.slides[0].isLivePhoto, false);
    assert.equal(parsed.slides[0].type, 'photo');
    assert.equal(parsed.slides[0].photoUrl, 'https://dl.snapcdn.app/get?token=token_photo1.jpeg');
    assert.equal(parsed.slides[0].motionUrl, null);

    // Slide 2: GENUINE LIVE PHOTO (Photo + Motion)
    assert.equal(parsed.slides[1].index, 2);
    assert.equal(parsed.slides[1].isLivePhoto, true);
    assert.equal(parsed.slides[1].type, 'live_photo');
    assert.equal(parsed.slides[1].photoUrl, 'https://dl.snapcdn.app/get?token=token_photo2.jpeg');
    assert.equal(parsed.slides[1].motionUrl, 'https://dl.snapcdn.app/get?token=token_motion2.mp4');
  });

  await t.test('Unit: getDownloadLinks builds normalized slides and stream tokens for both still and motion assets', () => {
    const parsedData = {
      type: 'photo',
      username: 'test_creator',
      title: 'Summer Vacation',
      slides: [
        {
          index: 1,
          thumbnailUrl: 'https://p16-common-sign.tiktokcdn-us.com/photo1_thumb.jpg',
          photoUrl: 'https://dl.snapcdn.app/get?token=token_photo1.jpeg',
          motionUrl: null,
          isLivePhoto: false,
        },
        {
          index: 2,
          thumbnailUrl: 'https://p16-common-sign.tiktokcdn-us.com/photo2_thumb.jpg',
          photoUrl: 'https://dl.snapcdn.app/get?token=token_photo2.jpeg',
          motionUrl: 'https://dl.snapcdn.app/get?token=token_motion2.mp4',
          isLivePhoto: true,
        },
      ],
      mp3Url: 'https://dl.snapcdn.app/get?token=token_audio.mp3',
      slideshowUrl: null,
    };

    const links = provider.getDownloadLinks(parsedData);
    assert.equal(links.success, true);
    assert.equal(links.type, 'photo');
    assert.equal(links.totalSlides, 2);
    assert.equal(links.slides.length, 2);

    // Slide 1
    assert.equal(links.slides[0].isLivePhoto, false);
    assert.match(links.slides[0].photoUrl, /^\/api\/download\/stream\//);
    assert.equal(links.slides[0].motionUrl, null);

    // Slide 2
    assert.equal(links.slides[1].isLivePhoto, true);
    assert.match(links.slides[1].photoUrl, /^\/api\/download\/stream\//);
    assert.match(links.slides[1].motionUrl, /^\/api\/download\/stream\//);

    // Stream token resolution
    const photo1Token = provider.resolveStreamTokenForRequest(links, 'photo', 0);
    const photo2Token = provider.resolveStreamTokenForRequest(links, 'photo', 1);
    const live1Token = provider.resolveStreamTokenForRequest(links, 'live_photo', 0);
    const live2Token = provider.resolveStreamTokenForRequest(links, 'live_photo', 1);

    assert.ok(photo1Token, 'Slide 1 photo token must exist');
    assert.ok(photo2Token, 'Slide 2 photo token must exist');
    assert.equal(live1Token, null, 'Slide 1 is not a Live Photo, token must be null');
    assert.ok(live2Token, 'Slide 2 Live Photo motion token must exist');
  });

  await t.test('Unit: Flat ZIP generation produces 001.jpg, 002.jpg, 002-live.mp4 with NO subfolders and NO profile.json', () => {
    // Construct dummy JPEG and MP4 buffers
    const dummyJpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
    const dummyMp4 = Buffer.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32]);

    const entries = [
      { name: '001.jpg', data: dummyJpg },
      { name: '002.jpg', data: dummyJpg },
      { name: '002-live.mp4', data: dummyMp4 },
      { name: '003.jpg', data: dummyJpg },
    ];

    const zipBuffer = createZipArchive(entries);
    assert.ok(zipBuffer.length > 0);

    // Parse filenames from ZIP buffer
    let offset = 0;
    const foundNames = [];
    while (offset < zipBuffer.length - 30) {
      if (zipBuffer.readUInt32LE(offset) === 0x04034b50) {
        const fnLen = zipBuffer.readUInt16LE(offset + 26);
        const extraLen = zipBuffer.readUInt16LE(offset + 28);
        const name = zipBuffer.toString('utf8', offset + 30, offset + 30 + fnLen);
        foundNames.push(name);
        offset += 30 + fnLen + extraLen;
      } else {
        offset += 1;
      }
    }

    assert.deepEqual(foundNames, ['001.jpg', '002.jpg', '002-live.mp4', '003.jpg']);
    for (const name of foundNames) {
      assert.ok(!name.includes('/'), `Entry "${name}" must NOT be inside a subfolder`);
      assert.notEqual(name, 'profile.json', 'ZIP must NOT contain profile.json');
    }
  });

  await t.test('Integration: HTML file contains gallery grid, lightbox modal, and Apple styling hooks', () => {
    const html = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
    assert.ok(html.includes('id="ttPhotoMediaGrid"'), 'HTML must contain #ttPhotoMediaGrid');
    assert.ok(html.includes('id="ttPhotoDownloadZipBtn"'), 'HTML must contain #ttPhotoDownloadZipBtn');
    assert.ok(html.includes('id="ttPhotoDownloadMp3Btn"'), 'HTML must contain #ttPhotoDownloadMp3Btn');
    assert.ok(html.includes('id="photoLightboxModal"'), 'HTML must contain #photoLightboxModal');
    assert.ok(html.includes('id="lightboxImg"'), 'HTML must contain #lightboxImg');
    assert.ok(html.includes('id="lightboxVideo"'), 'HTML must contain #lightboxVideo');

    const css = fs.readFileSync(path.join(__dirname, '../public/styles.css'), 'utf8');
    assert.ok(css.includes('.photo-media-grid'), 'CSS must define .photo-media-grid');
    assert.ok(css.includes('.live-photo-badge'), 'CSS must define .live-photo-badge');
    assert.ok(css.includes('.photo-lightbox-modal'), 'CSS must define .photo-lightbox-modal');
  });
});
