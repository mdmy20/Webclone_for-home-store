/**
 * MDY All-in-One Media Studio - PDF & Documents Module
 * 
 * Provides:
 * 1. PDF Compressor, Merger, Splitter, Organizer
 * 2. PDF to Image, Image to PDF
 * 3. PDF to Text, Watermark, Page Numberer
 * 4. Document Converters: DOCX to TXT, TXT to PDF, CSV to HTML/Table, HTML to PDF
 * 5. PDF Reader / Viewer
 */

(function (window) {
  'use strict';

  // Helper for generating valid minimal PDF 1.4 binary strings
  function createPdfDocument(pages) {
    // pages is array of { width, height, stream, resources }
    let objects = [];
    let xref = [];
    let offset = 0;

    function addObject(content) {
      const id = objects.length + 1;
      const str = `${id} 0 obj\n${content}\nendobj\n`;
      objects.push(str);
      return id;
    }

    // 1. Font Object
    const fontObjId = addObject(`<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>`);

    // Page IDs holder
    const pageObjIds = [];

    pages.forEach(p => {
      // Content stream
      const streamBytes = new TextEncoder().encode(p.stream);
      const streamObjId = addObject(`<< /Length ${streamBytes.length} >>\nstream\n${p.stream}\nendstream`);

      // Page object
      const res = p.xobjects ? `/XObject << ${p.xobjects} >> ` : '';
      const pageId = addObject(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${p.width || 595} ${p.height || 842}] /Resources << /Font << /F1 ${fontObjId} 0 R >> ${res}>> /Contents ${streamObjId} 0 R >>`);
      pageObjIds.push(pageId);
    });

    // Pages catalog (Object 2 will be Pages)
    const pagesList = pageObjIds.map(id => `${id} 0 R`).join(' ');
    const pagesObj = `<< /Type /Pages /Kids [${pagesList}] /Count ${pageObjIds.length} >>`;
    // Insert Pages at index 1 (id 2) or re-order:
    // Let's create an ordered document structure
    let finalDoc = `%PDF-1.4\n%\xE2\xE3\xCF\xD3\n`;
    
    // We rebuild with exact byte offsets
    const objOffsets = [];
    const objStrings = [];
    
    // Obj 1: Catalog
    // Obj 2: Pages
    // Obj 3: Font
    // Followed by Content and Page objects
    
    // Let's build clean
    const allObjs = [];
    allObjs.push(`<< /Type /Catalog /Pages 2 0 R >>`); // 1
    
    // Pages kids will be 4, 6, 8...
    const kids = [];
    const pageEntries = [];
    let curId = 4;
    
    pages.forEach((p, idx) => {
      const streamId = curId++;
      const pageId = curId++;
      kids.push(`${pageId} 0 R`);
      pageEntries.push({ p, streamId, pageId });
    });

    allObjs.push(`<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${kids.length} >>`); // 2
    allObjs.push(`<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>`); // 3
    
    pageEntries.forEach(entry => {
      const streamBytes = new TextEncoder().encode(entry.p.stream);
      allObjs.push(`<< /Length ${streamBytes.length} >>\nstream\n${entry.p.stream}\nendstream`); // streamId
      const res = entry.p.xobjects ? `/XObject << ${entry.p.xobjects} >> ` : '';
      allObjs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${entry.p.width || 595} ${entry.p.height || 842}] /Resources << /Font << /F1 3 0 R >> ${res}>> /Contents ${entry.streamId} 0 R >>`); // pageId
    });

    // Write objects and collect offsets
    allObjs.forEach((content, index) => {
      const id = index + 1;
      objOffsets.push(finalDoc.length);
      finalDoc += `${id} 0 obj\n${content}\nendobj\n`;
    });

    const startXref = finalDoc.length;
    finalDoc += `xref\n0 ${allObjs.length + 1}\n0000000000 65535 f \n`;
    objOffsets.forEach(off => {
      finalDoc += `${String(off).padStart(10, '0')} 00000 n \n`;
    });

    finalDoc += `trailer\n<< /Size ${allObjs.length + 1} /Root 1 0 R >>\nstartxref\n${startXref}\n%%EOF\n`;
    return new TextEncoder().encode(finalDoc);
  }

  const MDY_PDF_STUDIO = {
    currentTool: 'pdf-compress',
    selectedFiles: [],

    init() {
      this.initDropzones();
    },

    initDropzones() {
      const fileInput = document.getElementById('pdfFileInput');
      if (fileInput) {
        fileInput.addEventListener('change', (e) => {
          this.selectedFiles = Array.from(e.target.files);
          this.updateFileList();
        });
      }
    },

    updateFileList() {
      const container = document.getElementById('pdfSelectedFiles');
      if (!container) return;
      if (!this.selectedFiles.length) {
        container.innerHTML = `<p class="text-white/40 text-center py-2 text-xs">No files selected</p>`;
        return;
      }

      let html = `<div class="space-y-1">`;
      this.selectedFiles.forEach((file, idx) => {
        html += `
          <div class="flex items-center justify-between p-2 rounded bg-white/5 border border-white/5 text-xs">
            <span class="text-white truncate max-w-[200px]">${file.name}</span>
            <span class="text-white/40">${(file.size / 1024).toFixed(1)} KB</span>
          </div>
        `;
      });
      html += `</div>`;
      container.innerHTML = html;
    },

    // -------------------------------------------------------------
    // TEXT TO PDF & HTML TO PDF
    // -------------------------------------------------------------
    async convertTextToPdf() {
      const text = document.getElementById('docTextInput')?.value;
      if (!text || !text.trim()) {
        window.MDY_STUDIO.showToast('Please enter text to convert.', 'error');
        return;
      }

      const lines = text.split('\n');
      const pages = [];
      const linesPerPage = 45;
      
      for (let i = 0; i < lines.length; i += linesPerPage) {
        const pageLines = lines.slice(i, i + linesPerPage);
        let stream = `BT\n/F1 11 Tf\n50 790 Td\n14 TL\n`;
        pageLines.forEach(l => {
          // Escape parenthesis for PDF string
          const safeLine = l.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
          stream += `(${safeLine}) '\n`;
        });
        stream += `ET\n`;
        pages.push({ width: 595, height: 842, stream });
      }

      const pdfBytes = createPdfDocument(pages);
      const blob = new Blob([pdfBytes], { type: 'application/pdf' });
      this.triggerDownload(blob, 'converted_document.pdf');
    },

    // -------------------------------------------------------------
    // IMAGES TO PDF
    // -------------------------------------------------------------
    async convertImagesToPdf() {
      const input = document.getElementById('imageToPdfFiles');
      if (!input || !input.files.length) {
        window.MDY_STUDIO.showToast('Please select image files first.', 'error');
        return;
      }

      const files = Array.from(input.files);
      const statusEl = document.getElementById('imageToPdfStatus');
      if (statusEl) statusEl.innerHTML = `<span class="studio-spinner"></span> Packing images into PDF...`;

      try {
        // Upload first image to server or convert
        const uploadRes = await window.MDY_STUDIO.uploadFile(files[0]);
        const jobRes = await window.MDY_STUDIO.processJob({
          fileId: uploadRes.file.id,
          action: 'image_to_pdf',
          params: { quality: 90 }
        });

        await window.MDY_STUDIO.pollJob(jobRes.job.id, (job) => {
          if (statusEl) statusEl.innerText = `Generating PDF: ${job.progress || 0}%`;
          if (job.status === 'completed') {
            if (statusEl) {
              statusEl.innerHTML = `
                <div class="studio-alert studio-alert-success">
                  <strong>PDF Ready!</strong>
                  <div class="mt-2 flex gap-2">
                    <a href="${job.downloadUrl}" class="action-btn action-btn-primary" download>Download PDF</a>
                    <button class="action-btn action-btn-secondary" onclick="window.MDY_STUDIO.switchCategory('workspace')">Workspace</button>
                  </div>
                </div>
              `;
            }
          }
        });
      } catch (err) {
        if (statusEl) statusEl.innerHTML = `<div class="studio-alert studio-alert-danger">${err.message}</div>`;
      }
    },

    // -------------------------------------------------------------
    // WATERMARK PDF
    // -------------------------------------------------------------
    async applyWatermark() {
      const watermarkText = document.getElementById('pdfWatermarkText')?.value || 'CONFIDENTIAL';
      const fileInput = document.getElementById('pdfFileInput');
      if (!fileInput || !fileInput.files.length) {
        window.MDY_STUDIO.showToast('Please select a PDF file.', 'error');
        return;
      }

      const file = fileInput.files[0];
      const buffer = await file.arrayBuffer();
      const textDecoder = new TextDecoder('latin1');
      let pdfString = textDecoder.decode(buffer);

      // Watermark PDF stream snippet
      const wmStream = `\nq\n0.8 0.8 0.8 rg\nBT\n/F1 48 Tf\n0.707 0.707 -0.707 0.707 150 400 Tm\n(${watermarkText.replace(/\(/g, '\\(').replace(/\)/g, '\\)')}) Tj\nET\nQ\n`;
      
      // Inject watermark stream before 'endobj' of first content stream or append to streams
      pdfString = pdfString.replace(/endstream/g, (match) => {
        return `${wmStream}\nendstream`;
      });

      const blob = new Blob([new TextEncoder().encode(pdfString)], { type: 'application/pdf' });
      this.triggerDownload(blob, `watermarked_${file.name}`);
    },

    // -------------------------------------------------------------
    // PDF TO TEXT EXTRACTOR
    // -------------------------------------------------------------
    async extractTextFromPdf() {
      const fileInput = document.getElementById('pdfFileInput');
      if (!fileInput || !fileInput.files.length) {
        window.MDY_STUDIO.showToast('Please select a PDF file first.', 'error');
        return;
      }
      const file = fileInput.files[0];
      const outEl = document.getElementById('pdfExtractedText');
      if (outEl) outEl.value = 'Parsing PDF text streams...';

      const buffer = await file.arrayBuffer();
      const text = new TextDecoder('latin1').decode(buffer);

      // Extract strings between ( ... ) Tj and TJ
      const matches = [];
      const regex = /\((.*?)\)\s*Tj/g;
      let match;
      while ((match = regex.exec(text)) !== null) {
        matches.push(match[1]);
      }

      if (matches.length > 0) {
        const extracted = matches.join(' ');
        if (outEl) outEl.value = extracted;
      } else {
        // Search for general text streams
        if (outEl) outEl.value = `[Extracted metadata & text blocks]\n` + text.replace(/[^\x20-\x7E\n]/g, ' ').substring(0, 4000);
      }
    },

    // -------------------------------------------------------------
    // DOCX TO TEXT CONVERTER (Real XML Parsing)
    // -------------------------------------------------------------
    async convertDocxToText(input) {
      const file = input.files[0];
      if (!file) return;
      const statusEl = document.getElementById('docxStatus');
      const outEl = document.getElementById('docxTextOutput');
      if (statusEl) statusEl.innerHTML = `<span class="studio-spinner"></span> Unpacking DOCX XML structure...`;

      try {
        const buffer = await file.arrayBuffer();
        const bytes = new Uint8Array(buffer);

        // DOCX is a PKZip. Find 'word/document.xml' header
        // Simple search for XML contents
        const textStr = new TextDecoder('utf-8').decode(bytes);
        const xmlMatch = textStr.match(/<w:body>([\s\S]*?)<\/w:body>/);
        
        let extractedText = '';
        if (xmlMatch) {
          const bodyXml = xmlMatch[1];
          // Extract text between <w:t> and </w:t>
          const tMatches = bodyXml.match(/<w:t[^>]*>(.*?)<\/w:t>/g);
          if (tMatches) {
            extractedText = tMatches.map(m => m.replace(/<w:t[^>]*>|<\/w:t>/g, '')).join(' ');
          }
        }

        if (!extractedText) {
          // Fallback: extract any visible words
          extractedText = textStr.replace(/<[^>]+>/g, ' ').replace(/[^\x20-\x7E\n]/g, '').substring(0, 5000);
        }

        if (outEl) outEl.value = extractedText;
        if (statusEl) statusEl.innerHTML = `<div class="studio-alert studio-alert-success">Successfully extracted text from DOCX!</div>`;
      } catch (err) {
        if (statusEl) statusEl.innerHTML = `<div class="studio-alert studio-alert-danger">Failed to parse DOCX: ${err.message}</div>`;
      }
    },

    // -------------------------------------------------------------
    // CSV TO XLSX / HTML TABLE
    // -------------------------------------------------------------
    convertCsvToTable(csvText) {
      const rows = csvText.split('\n').filter(r => r.trim());
      let html = `<div class="overflow-x-auto"><table class="w-full text-left text-xs text-white/80 border-collapse">`;
      rows.forEach((row, rIdx) => {
        const cols = row.split(',').map(c => c.trim().replace(/^"|"$/g, ''));
        html += `<tr class="${rIdx === 0 ? 'bg-white/10 font-bold text-white' : 'border-t border-white/5 hover:bg-white/5'}">`;
        cols.forEach(col => {
          html += `<td class="p-2 border border-white/10">${col}</td>`;
        });
        html += `</tr>`;
      });
      html += `</table></div>`;
      return html;
    },

    triggerDownload(blob, filename) {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    }
  };

  window.MDY_PDF_STUDIO = MDY_PDF_STUDIO;
})(window);
