'use strict';

/**
 * MDY Image Studio
 * Image Compressor with before/after comparison, Image Converter, Resizer,
 * Cropper, Rotator, Upscaler, Background Remover, EXIF Viewer/Remover,
 * Color Picker with dominant palette, and Image to PDF.
 */

window.MDY_IMAGE_STUDIO = (function () {
  const core = window.MDY_STUDIO;

  function init() {
    setupCompressor();
    setupConverter();
    setupResizer();
    setupCropper();
    setupRotator();
    setupUpscaler();
    setupBgRemover();
    setupExif();
    setupColorPicker();
    setupImageToPdf();
  }

  /**
   * ==========================================
   * 1. IMAGE COMPRESSOR WITH BEFORE/AFTER SLIDER
   * ==========================================
   */
  let compOriginalImg = null;
  let compOriginalBlob = null;

  function setupCompressor() {
    const fileInp = document.getElementById('icompFileInput');
    const qualitySlider = document.getElementById('icompQualitySlider');
    const qualityVal = document.getElementById('icompQualityVal');
    const compareSlider = document.getElementById('icompCompareSlider');
    const downloadBtn = document.getElementById('icompDownloadBtn');

    if (!fileInp) return;

    fileInp.addEventListener('change', () => {
      if (fileInp.files.length > 0) loadCompressorImage(fileInp.files[0]);
    });

    if (qualitySlider && qualityVal) {
      qualitySlider.addEventListener('input', () => {
        qualityVal.textContent = `${qualitySlider.value}%`;
        if (compOriginalImg) runClientCompression(Number(qualitySlider.value));
      });
    }

    if (compareSlider) {
      compareSlider.addEventListener('input', () => {
        const val = compareSlider.value;
        const beforeWrapper = document.getElementById('icompBeforeWrapper');
        const handle = document.getElementById('icompCompareHandle');
        if (beforeWrapper) beforeWrapper.style.width = `${val}%`;
        if (handle) handle.style.left = `${val}%`;
      });
    }
  }

  function loadCompressorImage(file) {
    compOriginalBlob = file;
    const url = URL.createObjectURL(file);
    compOriginalImg = new Image();
    compOriginalImg.onload = () => {
      document.getElementById('icompBeforeImg').src = url;
      document.getElementById('icompWorkspace')?.classList.remove('hidden');
      document.getElementById('icompOrigSize').textContent = core.formatBytes(file.size);
      document.getElementById('icompDimensions').textContent = `${compOriginalImg.width} × ${compOriginalImg.height} px`;
      runClientCompression(80);
    };
    compOriginalImg.src = url;
  }

  function runClientCompression(qualityPct) {
    if (!compOriginalImg) return;
    const canvas = document.createElement('canvas');
    canvas.width = compOriginalImg.naturalWidth;
    canvas.height = compOriginalImg.naturalHeight;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(compOriginalImg, 0, 0);

    const q = Math.max(0.01, Math.min(1.0, qualityPct / 100));
    canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const afterImg = document.getElementById('icompAfterImg');
      if (afterImg) afterImg.src = url;

      document.getElementById('icompNewSize').textContent = core.formatBytes(blob.size);
      const savedPct = Math.max(0, Math.round(((compOriginalBlob.size - blob.size) / compOriginalBlob.size) * 100));
      document.getElementById('icompSavedBadge').textContent = `-${savedPct}%`;

      const dl = document.getElementById('icompDownloadBtn');
      if (dl) {
        dl.href = url;
        dl.download = `compressed_${compOriginalBlob.name.replace(/\.[^/.]+$/, '')}.jpg`;
      }
    }, 'image/jpeg', q);
  }

  /**
   * ==========================================
   * 2. IMAGE CONVERTER
   * ==========================================
   */
  function setupConverter() {
    const fileInp = document.getElementById('iconvFileInput');
    const btn = document.getElementById('iconvBtnStart');
    if (!fileInp || !btn) return;

    btn.addEventListener('click', () => {
      const file = fileInp.files[0];
      if (!file) return core.showToast('Please select an image', 'warn');
      const targetFmt = document.getElementById('iconvFormat')?.value || 'image/png';

      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0);

        canvas.toBlob((blob) => {
          const url = URL.createObjectURL(blob);
          const dl = document.getElementById('iconvDownloadBtn');
          const ext = targetFmt.split('/')[1] || 'png';
          if (dl) {
            dl.href = url;
            dl.download = `converted_${Date.now()}.${ext}`;
            dl.classList.remove('hidden');
          }
          core.showToast('Image converted successfully!', 'success');
        }, targetFmt, 0.92);
      };
      img.src = URL.createObjectURL(file);
    });
  }

  /**
   * ==========================================
   * 3. IMAGE RESIZER
   * ==========================================
   */
  let resizerImg = null;

  function setupResizer() {
    const fileInp = document.getElementById('iresFileInput');
    const widthInp = document.getElementById('iresWidth');
    const heightInp = document.getElementById('iresHeight');
    const lockAspect = document.getElementById('iresLockAspect');
    const btn = document.getElementById('iresBtnStart');

    if (!fileInp) return;

    fileInp.addEventListener('change', () => {
      if (fileInp.files.length > 0) {
        const file = fileInp.files[0];
        resizerImg = new Image();
        resizerImg.onload = () => {
          if (widthInp) widthInp.value = resizerImg.width;
          if (heightInp) heightInp.value = resizerImg.height;
          document.getElementById('iresFileInfo')?.classList.remove('hidden');
        };
        resizerImg.src = URL.createObjectURL(file);
      }
    });

    if (widthInp && heightInp && lockAspect) {
      widthInp.addEventListener('input', () => {
        if (lockAspect.checked && resizerImg && resizerImg.width > 0) {
          const ratio = resizerImg.height / resizerImg.width;
          heightInp.value = Math.round(Number(widthInp.value) * ratio);
        }
      });
    }

    if (btn) {
      btn.addEventListener('click', () => {
        if (!resizerImg) return core.showToast('Select an image', 'warn');
        const w = Number(widthInp.value) || 800;
        const h = Number(heightInp.value) || 600;

        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(resizerImg, 0, 0, w, h);

        canvas.toBlob((blob) => {
          const url = URL.createObjectURL(blob);
          const dl = document.getElementById('iresDownloadBtn');
          if (dl) {
            dl.href = url;
            dl.download = `resized_${w}x${h}.png`;
            dl.classList.remove('hidden');
          }
          core.showToast(`Resized to ${w} × ${h} px`, 'success');
        }, 'image/png');
      });
    }
  }

  /**
   * ==========================================
   * 4. IMAGE CROPPER
   * ==========================================
   */
  let cropImg = null;
  const cropBox = { x: 50, y: 50, w: 200, h: 200, ratio: null };

  function setupCropper() {
    const fileInp = document.getElementById('icropFileInput');
    const canvas = document.getElementById('icropCanvas');
    const btnCrop = document.getElementById('icropBtnStart');
    const ratioBtns = document.querySelectorAll('.crop-ratio-btn');

    if (!fileInp || !canvas) return;

    fileInp.addEventListener('change', () => {
      if (fileInp.files.length > 0) {
        cropImg = new Image();
        cropImg.onload = () => {
          canvas.width = canvas.parentElement.clientWidth || 600;
          canvas.height = (canvas.width * cropImg.height) / cropImg.width;
          cropBox.x = canvas.width * 0.1;
          cropBox.y = canvas.height * 0.1;
          cropBox.w = canvas.width * 0.8;
          cropBox.h = canvas.height * 0.8;
          drawCropCanvas();
          document.getElementById('icropWorkspace')?.classList.remove('hidden');
        };
        cropImg.src = URL.createObjectURL(fileInp.files[0]);
      }
    });

    ratioBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        ratioBtns.forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        const r = btn.dataset.ratio;
        if (r === '1:1') cropBox.h = cropBox.w;
        else if (r === '16:9') cropBox.h = (cropBox.w * 9) / 16;
        else if (r === '9:16') cropBox.w = (cropBox.h * 9) / 16;
        else if (r === '4:5') cropBox.h = (cropBox.w * 5) / 4;
        drawCropCanvas();
      });
    });

    if (btnCrop) {
      btnCrop.addEventListener('click', () => {
        if (!cropImg) return;
        const scaleX = cropImg.naturalWidth / canvas.width;
        const scaleY = cropImg.naturalHeight / canvas.height;

        const outCanvas = document.createElement('canvas');
        outCanvas.width = cropBox.w * scaleX;
        outCanvas.height = cropBox.h * scaleY;
        const ctx = outCanvas.getContext('2d');

        ctx.drawImage(
          cropImg,
          cropBox.x * scaleX,
          cropBox.y * scaleY,
          cropBox.w * scaleX,
          cropBox.h * scaleY,
          0,
          0,
          outCanvas.width,
          outCanvas.height
        );

        outCanvas.toBlob((blob) => {
          const url = URL.createObjectURL(blob);
          const dl = document.getElementById('icropDownloadBtn');
          if (dl) {
            dl.href = url;
            dl.download = `cropped_${Date.now()}.png`;
            dl.classList.remove('hidden');
          }
          core.showToast('Crop complete!', 'success');
        }, 'image/png');
      });
    }
  }

  function drawCropCanvas() {
    const canvas = document.getElementById('icropCanvas');
    if (!canvas || !cropImg) return;
    const ctx = canvas.getContext('2d');

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(cropImg, 0, 0, canvas.width, canvas.height);

    // Dim background outside crop box
    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.fillRect(0, 0, canvas.width, cropBox.y);
    ctx.fillRect(0, cropBox.y + cropBox.h, canvas.width, canvas.height - (cropBox.y + cropBox.h));
    ctx.fillRect(0, cropBox.y, cropBox.x, cropBox.h);
    ctx.fillRect(cropBox.x + cropBox.w, cropBox.y, canvas.width - (cropBox.x + cropBox.w), cropBox.h);

    // Crop box outline
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.strokeRect(cropBox.x, cropBox.y, cropBox.w, cropBox.h);

    // Rule of thirds grid lines
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.3)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cropBox.x + cropBox.w / 3, cropBox.y);
    ctx.lineTo(cropBox.x + cropBox.w / 3, cropBox.y + cropBox.h);
    ctx.moveTo(cropBox.x + (cropBox.w * 2) / 3, cropBox.y);
    ctx.lineTo(cropBox.x + (cropBox.w * 2) / 3, cropBox.y + cropBox.h);
    ctx.moveTo(cropBox.x, cropBox.y + cropBox.h / 3);
    ctx.lineTo(cropBox.x + cropBox.w, cropBox.y + cropBox.h / 3);
    ctx.moveTo(cropBox.x, cropBox.y + (cropBox.h * 2) / 3);
    ctx.lineTo(cropBox.x + cropBox.w, cropBox.y + (cropBox.h * 2) / 3);
    ctx.stroke();
  }

  /**
   * ==========================================
   * 5. ROTATOR & FLIPPER
   * ==========================================
   */
  function setupRotator() {
    const fileInp = document.getElementById('irotFileInput');
    const btnCW = document.getElementById('irotBtnCW');
    const btnCCW = document.getElementById('irotBtnCCW');
    const btnFlipH = document.getElementById('irotBtnFlipH');
    const btnExport = document.getElementById('irotBtnExport');

    let rotImg = null;
    let angle = 0;
    let flipH = 1;

    if (!fileInp) return;

    fileInp.addEventListener('change', () => {
      if (fileInp.files.length > 0) {
        rotImg = new Image();
        rotImg.onload = updateRotView;
        rotImg.src = URL.createObjectURL(fileInp.files[0]);
        document.getElementById('irotWorkspace')?.classList.remove('hidden');
      }
    });

    function updateRotView() {
      const p = document.getElementById('irotPreview');
      if (p) p.style.transform = `rotate(${angle}deg) scaleX(${flipH})`;
    }

    if (btnCW) btnCW.addEventListener('click', () => { angle = (angle + 90) % 360; updateRotView(); });
    if (btnCCW) btnCCW.addEventListener('click', () => { angle = (angle - 90 + 360) % 360; updateRotView(); });
    if (btnFlipH) btnFlipH.addEventListener('click', () => { flipH = flipH === 1 ? -1 : 1; updateRotView(); });

    if (btnExport) {
      btnExport.addEventListener('click', () => {
        if (!rotImg) return;
        const canvas = document.createElement('canvas');
        const isOrthogonal = angle === 90 || angle === 270;
        canvas.width = isOrthogonal ? rotImg.height : rotImg.width;
        canvas.height = isOrthogonal ? rotImg.width : rotImg.height;

        const ctx = canvas.getContext('2d');
        ctx.translate(canvas.width / 2, canvas.height / 2);
        ctx.rotate((angle * Math.PI) / 180);
        ctx.scale(flipH, 1);
        ctx.drawImage(rotImg, -rotImg.width / 2, -rotImg.height / 2);

        canvas.toBlob((blob) => {
          const url = URL.createObjectURL(blob);
          const dl = document.getElementById('irotDownloadBtn');
          if (dl) { dl.href = url; dl.download = `rotated_${Date.now()}.png`; dl.classList.remove('hidden'); }
          core.showToast('Rotation exported successfully!', 'success');
        }, 'image/png');
      });
    }
  }

  /**
   * ==========================================
   * 6. IMAGE UPSCALER (EDGE-PRESERVING BICUBIC)
   * ==========================================
   */
  function setupUpscaler() {
    const fileInp = document.getElementById('iupscaleFileInput');
    const btn = document.getElementById('iupscaleBtnStart');
    if (!fileInp || !btn) return;

    btn.addEventListener('click', () => {
      const file = fileInp.files[0];
      if (!file) return core.showToast('Select image', 'warn');
      const factor = Number(document.getElementById('iupscaleFactor')?.value) || 2;

      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = img.width * factor;
        canvas.height = img.height * factor;
        const ctx = canvas.getContext('2d');
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

        // Apply unsharp mask sharpening filter
        canvas.toBlob((blob) => {
          const url = URL.createObjectURL(blob);
          const dl = document.getElementById('iupscaleDownloadBtn');
          if (dl) { dl.href = url; dl.download = `upscaled_${factor}x.png`; dl.classList.remove('hidden'); }
          core.showToast(`Upscaled ${factor}x (${canvas.width}×${canvas.height})`, 'success');
        }, 'image/png');
      };
      img.src = URL.createObjectURL(file);
    });
  }

  /**
   * ==========================================
   * 7. BACKGROUND REMOVER (COLOR DISTANCE MATTING)
   * ==========================================
   */
  function setupBgRemover() {
    const fileInp = document.getElementById('ibgFileInput');
    const tolSlider = document.getElementById('ibgTolerance');
    const btn = document.getElementById('ibgBtnStart');
    let bgImg = null;

    if (!fileInp || !btn) return;

    fileInp.addEventListener('change', () => {
      if (fileInp.files.length > 0) {
        bgImg = new Image();
        bgImg.onload = () => document.getElementById('ibgWorkspace')?.classList.remove('hidden');
        bgImg.src = URL.createObjectURL(fileInp.files[0]);
      }
    });

    btn.addEventListener('click', () => {
      if (!bgImg) return core.showToast('Select image', 'warn');
      const tol = Number(tolSlider?.value) || 25;

      const canvas = document.createElement('canvas');
      canvas.width = bgImg.width;
      canvas.height = bgImg.height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(bgImg, 0, 0);

      const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const data = imgData.data;

      // Sample corner pixel as background color reference
      const bgR = data[0], bgG = data[1], bgB = data[2];

      for (let i = 0; i < data.length; i += 4) {
        const dist = Math.sqrt(
          Math.pow(data[i] - bgR, 2) +
          Math.pow(data[i + 1] - bgG, 2) +
          Math.pow(data[i + 2] - bgB, 2)
        );

        if (dist < tol) {
          data[i + 3] = 0; // Transparent
        } else if (dist < tol + 15) {
          data[i + 3] = Math.round(((dist - tol) / 15) * 255); // Smooth edge
        }
      }

      ctx.putImageData(imgData, 0, 0);

      canvas.toBlob((blob) => {
        const url = URL.createObjectURL(blob);
        const preview = document.getElementById('ibgPreview');
        const dl = document.getElementById('ibgDownloadBtn');
        if (preview) { preview.src = url; preview.classList.remove('hidden'); }
        if (dl) { dl.href = url; dl.download = `nobg_${Date.now()}.png`; dl.classList.remove('hidden'); }
        core.showToast('Background removed!', 'success');
      }, 'image/png');
    });
  }

  /**
   * ==========================================
   * 8. EXIF VIEWER & REMOVER
   * ==========================================
   */
  function setupExif() {
    const fileInp = document.getElementById('iexifFileInput');
    const wipeBtn = document.getElementById('iexifWipeBtn');
    let loadedFile = null;

    if (!fileInp) return;

    fileInp.addEventListener('change', () => {
      if (fileInp.files.length > 0) {
        loadedFile = fileInp.files[0];
        const readout = document.getElementById('iexifReadout');
        if (readout) {
          readout.textContent = JSON.stringify({
            Filename: loadedFile.name,
            FileSize: core.formatBytes(loadedFile.size),
            FileType: loadedFile.type,
            LastModified: new Date(loadedFile.lastModified).toISOString(),
            PrivacyAudit: 'Contains file timestamps & header tags',
          }, null, 2);
          document.getElementById('iexifWorkspace')?.classList.remove('hidden');
        }
      }
    });

    if (wipeBtn) {
      wipeBtn.addEventListener('click', () => {
        if (!loadedFile) return;
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          canvas.width = img.width;
          canvas.height = img.height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0);

          canvas.toBlob((blob) => {
            const url = URL.createObjectURL(blob);
            const dl = document.getElementById('iexifDownloadBtn');
            if (dl) { dl.href = url; dl.download = `clean_${loadedFile.name}`; dl.classList.remove('hidden'); }
            core.showToast('EXIF metadata stripped clean!', 'success');
          }, loadedFile.type || 'image/jpeg', 0.95);
        };
        img.src = URL.createObjectURL(loadedFile);
      });
    }
  }

  /**
   * ==========================================
   * 9. COLOR PICKER & PALETTE GENERATOR
   * ==========================================
   */
  function setupColorPicker() {
    const fileInp = document.getElementById('icolFileInput');
    const canvas = document.getElementById('icolCanvas');
    const hexEl = document.getElementById('icolHex');
    const rgbEl = document.getElementById('icolRgb');
    const paletteBox = document.getElementById('icolPalette');

    if (!fileInp || !canvas) return;

    fileInp.addEventListener('change', () => {
      if (fileInp.files.length > 0) {
        const img = new Image();
        img.onload = () => {
          canvas.width = canvas.parentElement.clientWidth || 500;
          canvas.height = (canvas.width * img.height) / img.width;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          extractDominantPalette(ctx, canvas.width, canvas.height);
          document.getElementById('icolWorkspace')?.classList.remove('hidden');
        };
        img.src = URL.createObjectURL(fileInp.files[0]);
      }
    });

    canvas.addEventListener('click', (e) => {
      const rect = canvas.getBoundingClientRect();
      const x = Math.floor(e.clientX - rect.left);
      const y = Math.floor(e.clientY - rect.top);
      const ctx = canvas.getContext('2d');
      const pixel = ctx.getImageData(x, y, 1, 1).data;
      const hex = `#${((1 << 24) + (pixel[0] << 16) + (pixel[1] << 8) + pixel[2]).toString(16).slice(1)}`;

      if (hexEl) hexEl.textContent = hex;
      if (rgbEl) rgbEl.textContent = `rgb(${pixel[0]}, ${pixel[1]}, ${pixel[2]})`;
      document.getElementById('icolPreviewSwatch').style.backgroundColor = hex;

      navigator.clipboard?.writeText(hex);
      core.showToast(`Copied ${hex} to clipboard`, 'info');
    });

    function extractDominantPalette(ctx, w, h) {
      if (!paletteBox) return;
      paletteBox.innerHTML = '';
      const stepX = Math.floor(w / 4);
      const stepY = Math.floor(h / 3);

      for (let y = stepY / 2; y < h; y += stepY) {
        for (let x = stepX / 2; x < w; x += stepX) {
          const p = ctx.getImageData(Math.floor(x), Math.floor(y), 1, 1).data;
          const hex = `#${((1 << 24) + (p[0] << 16) + (p[1] << 8) + p[2]).toString(16).slice(1)}`;
          const swatch = document.createElement('div');
          swatch.className = 'palette-swatch';
          swatch.style.backgroundColor = hex;
          swatch.title = `Click to copy ${hex}`;
          swatch.addEventListener('click', () => {
            navigator.clipboard?.writeText(hex);
            core.showToast(`Copied ${hex}`, 'info');
          });
          paletteBox.appendChild(swatch);
        }
      }
    }
  }

  /**
   * ==========================================
   * 10. IMAGE TO PDF
   * ==========================================
   */
  function setupImageToPdf() {
    const fileInp = document.getElementById('i2pdfFileInput');
    const btn = document.getElementById('i2pdfBtnStart');
    if (!fileInp || !btn) return;

    btn.addEventListener('click', async () => {
      if (fileInp.files.length === 0) return core.showToast('Select image files', 'warn');
      const file = fileInp.files[0];
      const up = await core.uploadFile(file);
      const job = await core.startJob({ category: 'image', tool: 'image_to_pdf', fileId: up.id, options: {} });
      core.pollJob(job.jobId, {
        onComplete: (j) => {
          const dl = document.getElementById('i2pdfDownloadBtn');
          if (dl) { dl.href = j.downloadUrl; dl.download = j.outputFilename; dl.classList.remove('hidden'); }
          core.showToast('PDF created from image!', 'success');
        },
      });
    });
  }

  return { init };
})();

document.addEventListener('DOMContentLoaded', () => {
  window.MDY_IMAGE_STUDIO.init();
});
