/**
 * PIXORA v5.3 – Complete Offline PDF Studio (web/js/pdf_studio.js)
 * - Saves all generated PDFs directly to Android device storage in "Documents/PIXORA/PDF"
 * - Saves PDF-to-Image extracted pages directly to "Pictures/PIXORA/PDF"
 * - Shows saving progress bar, confirmation card, exact file path, Open PDF & Share PDF
 * - Includes built-in offline PDF binary generator fallback so it never fails without internet
 */

const PixoraPDFStudio = (() => {
    let activeMode = 'img2pdf'; // 'img2pdf' | 'pdf2img' | 'merge' | 'split' | 'organize' | 'utilities'
    let selectedImages = [];    // [{ id, name, srcUrl, width, height }]
    let mergePdfFiles = [];     // [File]
    let activeSinglePdf = null; // File
    let lastSavedPdfRecord = null; // { contentUri, fileName, displayPath, sizeBytes, blob }

    function loadScript(src) {
        return new Promise((resolve, reject) => {
            const s = document.createElement('script');
            s.src = src;
            s.onload = () => resolve(true);
            s.onerror = () => reject(new Error('Failed: ' + src));
            document.head.appendChild(s);
        });
    }

    async function ensurePDFLibraries() {
        if (!window.PDFLib) {
            try {
                await loadScript('js/libs/pdf-lib.min.js');
            } catch {}
        }
        if (!window.pdfjsLib) {
            try {
                await loadScript('js/libs/pdf.min.js');
                if (window.pdfjsLib) {
                    window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'js/libs/pdf.worker.min.js';
                }
            } catch {}
        }
    }

    function uint8ArrayToBase64(uint8) {
        const CHUNK_SIZE = 0x8000;
        let binary = '';
        for (let i = 0; i < uint8.length; i += CHUNK_SIZE) {
            const slice = uint8.subarray(i, i + CHUNK_SIZE);
            binary += String.fromCharCode.apply(null, slice);
        }
        return btoa(binary);
    }

    /* ======================================================================
       ZERO-DEPENDENCY OFFLINE PDF BINARY ENCODER FALLBACK
       Guarantees Image-to-PDF works 100% offline even if pdf-lib is missing
       ====================================================================== */
    function buildMinimalOfflinePdfFromJpegs(jpegPages) {
        // jpegPages = [{ bytes: Uint8Array, width, height, pageW, pageH }]
        const encoder = new TextEncoder();
        const chunks = [];
        const offsets = [0];
        let byteLength = 0;

        function pushStr(str) {
            const b = encoder.encode(str);
            chunks.push(b);
            byteLength += b.length;
        }
        function pushBytes(b) {
            chunks.push(b);
            byteLength += b.length;
        }
        function startObj(id) {
            offsets[id] = byteLength;
            pushStr(`${id} 0 obj\n`);
        }
        function endObj() {
            pushStr('\nendobj\n');
        }

        pushStr('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');

        const pageCount = jpegPages.length;
        const pageObjIds = [];
        let nextObjId = 3;

        for (let i = 0; i < pageCount; i++) {
            const p = jpegPages[i];
            const imgObjId = nextObjId++;
            const contentObjId = nextObjId++;
            const pageObjId = nextObjId++;
            pageObjIds.push(pageObjId);

            // Image XObject
            startObj(imgObjId);
            pushStr(`<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.bytes.length} >>\nstream\n`);
            pushBytes(p.bytes);
            pushStr('\nendstream');
            endObj();

            // Page Content Stream
            const drawCmd = `q ${p.pageW} 0 0 ${p.pageH} 0 0 cm /Im0 Do Q`;
            const cmdBytes = encoder.encode(drawCmd);
            startObj(contentObjId);
            pushStr(`<< /Length ${cmdBytes.length} >>\nstream\n${drawCmd}\nendstream`);
            endObj();

            // Page Object
            startObj(pageObjId);
            pushStr(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${p.pageW} ${p.pageH}] /Resources << /XObject << /Im0 ${imgObjId} 0 R >> >> /Contents ${contentObjId} 0 R >>`);
            endObj();
        }

        // Pages Root (Object 2)
        startObj(2);
        pushStr(`<< /Type /Pages /Kids [${pageObjIds.map(id => `${id} 0 R`).join(' ')}] /Count ${pageCount} >>`);
        endObj();

        // Catalog (Object 1)
        startObj(1);
        pushStr('<< /Type /Catalog /Pages 2 0 R >>');
        endObj();

        const xrefStart = byteLength;
        const totalObjs = nextObjId;
        pushStr(`xref\n0 ${totalObjs}\n0000000000 65535 f \n`);
        for (let i = 1; i < totalObjs; i++) {
            const off = String(offsets[i] || 0).padStart(10, '0');
            pushStr(`${off} 00000 n \n`);
        }
        pushStr(`trailer\n<< /Size ${totalObjs} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`);

        const out = new Uint8Array(byteLength);
        let pos = 0;
        for (const c of chunks) {
            out.set(c, pos);
            pos += c.length;
        }
        return out;
    }

    function injectPDFStudioUI() {
        if (document.getElementById('pixora-pdf-studio-modal')) return;

        const styleEl = document.createElement('style');
        styleEl.id = 'pixora-pdf-studio-styles';
        styleEl.textContent = `
            .pdf-studio-modal {
                position: fixed;
                inset: 0;
                background: var(--bg-main, #070A12);
                color: var(--text-main, #F8FAFC);
                z-index: 234;
                display: flex;
                flex-direction: column;
                overflow: hidden;
                animation: bouncyTabEnter 0.22s cubic-bezier(0.34, 1.56, 0.64, 1);
            }
            .pdf-header {
                display: flex;
                align-items: center;
                justify-content: space-between;
                margin: 6px 8px;
                padding: 8px 12px;
                border-radius: 18px;
            }
            .pdf-body {
                flex: 1;
                overflow-y: auto;
                padding: 10px 12px 34px 12px;
                max-width: 860px;
                width: 100%;
                margin: 0 auto;
                display: flex;
                flex-direction: column;
                gap: 12px;
            }
            .pdf-mode-tabs {
                display: flex;
                gap: 6px;
                overflow-x: auto;
                padding: 2px 0;
            }
            .pdf-tab-btn {
                padding: 8px 13px;
                border-radius: 12px;
                font-size: 0.76rem;
                font-weight: 800;
                background: var(--bg-surface);
                color: var(--text-muted);
                border: 1px solid var(--border-subtle);
                white-space: nowrap;
            }
            .pdf-tab-btn.active {
                background: linear-gradient(135deg, var(--primary), var(--secondary));
                color: #FFFFFF;
                border-color: rgba(255, 255, 255, 0.35);
                box-shadow: 0 5px 14px var(--primary-glow);
            }
            .pdf-card {
                background: var(--glass-reflection), var(--bg-surface);
                border: 1px solid var(--border-subtle);
                border-top: 1px solid var(--border-shine);
                border-radius: 18px;
                padding: 14px;
                display: flex;
                flex-direction: column;
                gap: 12px;
                box-shadow: var(--shadow-card);
            }
            .pdf-input, .pdf-select {
                width: 100%;
                background: var(--bg-elevated);
                color: var(--text-main);
                border: 1px solid var(--border-subtle);
                border-radius: 11px;
                padding: 9px 11px;
                font-size: 0.81rem;
                font-family: inherit;
                outline: none;
            }
            .pdf-img-grid {
                display: grid;
                grid-template-columns: repeat(3, 1fr);
                gap: 8px;
            }
            @media (min-width: 600px) {
                .pdf-img-grid {
                    grid-template-columns: repeat(5, 1fr);
                }
            }
            .pdf-img-item {
                position: relative;
                aspect-ratio: 1 / 1;
                border-radius: 12px;
                overflow: hidden;
                background: var(--bg-secondary);
                border: 1px solid var(--border-subtle);
            }
            .pdf-img-item img {
                width: 100%;
                height: 100%;
                object-fit: cover;
            }
            .pdf-img-remove {
                position: absolute;
                top: 4px;
                right: 4px;
                width: 24px;
                height: 24px;
                border-radius: 50%;
                background: rgba(8, 11, 20, 0.78);
                color: #F472B6;
                font-weight: 800;
                display: flex;
                align-items: center;
                justify-content: center;
            }
            .pdf-page-num {
                position: absolute;
                bottom: 4px;
                left: 4px;
                background: rgba(8, 11, 20, 0.78);
                color: #22D3EE;
                font-size: 0.62rem;
                font-weight: 800;
                padding: 2px 6px;
                border-radius: 6px;
            }
            .pdf-saved-card {
                background: rgba(16, 185, 129, 0.14);
                border: 1px solid rgba(16, 185, 129, 0.45);
                border-radius: 16px;
                padding: 13px 14px;
                display: flex;
                flex-direction: column;
                gap: 9px;
            }
        `;
        document.head.appendChild(styleEl);

        const modalEl = document.createElement('div');
        modalEl.id = 'pixora-pdf-studio-modal';
        modalEl.className = 'pdf-studio-modal hidden';
        modalEl.innerHTML = `
            <input type="file" id="pdf-input-images" class="hidden" multiple accept="image/*">
            <input type="file" id="pdf-input-multiple-pdfs" class="hidden" multiple accept="application/pdf,.pdf">
            <input type="file" id="pdf-input-single-pdf" class="hidden" accept="application/pdf,.pdf">

            <header class="pdf-header glass-panel-4d">
                <div style="display:flex;align-items:center;gap:10px;">
                    <button class="icon-btn bouncy-press" id="btn-close-pdf-studio" title="Back">&larr;</button>
                    <div>
                        <h3 style="font-size:1rem;font-weight:800;">PDF Studio</h3>
                        <span style="font-size:0.7rem;color:var(--text-muted);">Saves directly to Documents/PIXORA/PDF</span>
                    </div>
                </div>
                <span class="runtime-pill">100% Offline</span>
            </header>

            <div class="pdf-body">
                <!-- Mode Switcher -->
                <div class="pdf-mode-tabs" id="pdf-mode-tabs">
                    <button class="pdf-tab-btn bouncy-press active" data-pdfmode="img2pdf">🖼️ Images &rarr; PDF</button>
                    <button class="pdf-tab-btn bouncy-press" data-pdfmode="pdf2img">📸 PDF &rarr; Images</button>
                    <button class="pdf-tab-btn bouncy-press" data-pdfmode="merge">📑 Merge PDFs</button>
                    <button class="pdf-tab-btn bouncy-press" data-pdfmode="split">✂️ Split / Extract</button>
                    <button class="pdf-tab-btn bouncy-press" data-pdfmode="organize">🔄 Rotate / Compress</button>
                </div>

                <!-- Live Progress Bar -->
                <div id="pdf-progress-card" class="pdf-card hidden">
                    <div style="display:flex;justify-content:space-between;font-size:0.76rem;font-weight:700;">
                        <span id="pdf-progress-label">Saving PDF to Documents/PIXORA/PDF...</span>
                        <span id="pdf-progress-pct">0%</span>
                    </div>
                    <div class="glass-progress-track">
                        <div id="pdf-progress-bar" class="glass-progress-fill" style="width:0%;"></div>
                    </div>
                </div>

                <!-- Persistent Saved File Confirmation Card -->
                <div id="pdf-saved-card" class="pdf-saved-card hidden">
                    <div>
                        <strong style="font-size:0.84rem;color:#34D399;display:block;" id="pdf-saved-title">✓ PDF Saved to Device Storage</strong>
                        <span id="pdf-saved-location" style="font-size:0.74rem;color:var(--text-main);word-break:break-all;display:block;margin-top:2px;">Documents/PIXORA/PDF/Document.pdf</span>
                    </div>
                    <div style="display:flex;gap:8px;flex-wrap:wrap;">
                        <button class="btn-primary btn-sm bouncy-press" id="btn-open-saved-pdf">📄 Open File</button>
                        <button class="btn-secondary btn-sm bouncy-press" id="btn-share-saved-pdf">⤴️ Share File</button>
                    </div>
                </div>

                <!-- ==================== 1. IMAGES TO PDF PANEL ==================== -->
                <div id="pdf-panel-img2pdf" class="pdf-card">
                    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
                        <div>
                            <h4 style="font-size:0.93rem;">Convert Photos to PDF</h4>
                            <p style="font-size:0.73rem;color:var(--text-muted);">Saves offline to <strong>Documents/PIXORA/PDF</strong></p>
                        </div>
                        <div style="display:flex;gap:7px;flex-wrap:wrap;">
                            <button class="btn-primary btn-sm bouncy-press" id="btn-pdf-pick-gallery">+ From Gallery</button>
                            <button class="btn-secondary btn-sm bouncy-press" id="btn-pdf-pick-device">+ Device Photos</button>
                            <button class="btn-danger btn-sm bouncy-press" id="btn-pdf-clear-imgs">Clear</button>
                        </div>
                    </div>

                    <div style="display:grid;grid-template-columns:repeat(3, 1fr);gap:8px;">
                        <div>
                            <label style="font-size:0.7rem;color:var(--text-muted);font-weight:700;">PDF File Name</label>
                            <input type="text" id="pdf-out-filename" class="pdf-input" value="PIXORA_Document" placeholder="File name">
                        </div>
                        <div>
                            <label style="font-size:0.7rem;color:var(--text-muted);font-weight:700;">Page Size</label>
                            <select id="pdf-page-size" class="pdf-select">
                                <option value="a4">A4 Standard</option>
                                <option value="fit">Fit Image Dimensions</option>
                                <option value="letter">US Letter</option>
                            </select>
                        </div>
                        <div>
                            <label style="font-size:0.7rem;color:var(--text-muted);font-weight:700;">Image Quality</label>
                            <select id="pdf-img-quality" class="pdf-select">
                                <option value="0.9">High (90%)</option>
                                <option value="0.75">Balanced (75%)</option>
                                <option value="0.55">Compact (55%)</option>
                            </select>
                        </div>
                    </div>

                    <div id="pdf-selected-imgs-grid" class="pdf-img-grid"></div>

                    <button class="btn-primary bouncy-press" id="btn-generate-save-pdf" style="justify-content:center;padding:12px;">
                        💾 Generate & Save PDF to PIXORA/PDF
                    </button>
                </div>

                <!-- ==================== 2. PDF TO IMAGES PANEL ==================== -->
                <div id="pdf-panel-pdf2img" class="pdf-card hidden">
                    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
                        <div>
                            <h4 style="font-size:0.93rem;">Export PDF Pages to JPG / PNG</h4>
                            <p style="font-size:0.73rem;color:var(--text-muted);">Saves extracted pages directly into <strong>Pictures/PIXORA/PDF</strong></p>
                        </div>
                        <button class="btn-primary btn-sm bouncy-press" id="btn-pick-pdf-for-img">Select PDF File</button>
                    </div>

                    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
                        <div>
                            <label style="font-size:0.7rem;color:var(--text-muted);font-weight:700;">Image Format</label>
                            <select id="pdf2img-format" class="pdf-select">
                                <option value="jpeg">JPG (High Compatibility)</option>
                                <option value="png">PNG (Lossless Sharp)</option>
                            </select>
                        </div>
                        <div>
                            <label style="font-size:0.7rem;color:var(--text-muted);font-weight:700;">Selected PDF</label>
                            <div id="pdf2img-file-label" class="pdf-input" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">No PDF selected</div>
                        </div>
                    </div>

                    <button class="btn-primary bouncy-press" id="btn-run-pdf2img" style="justify-content:center;">
                        📸 Extract & Save Pages to Gallery
                    </button>
                </div>

                <!-- ==================== 3. MERGE PDFs PANEL ==================== -->
                <div id="pdf-panel-merge" class="pdf-card hidden">
                    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
                        <div>
                            <h4 style="font-size:0.93rem;">Merge Multiple PDFs</h4>
                            <p style="font-size:0.73rem;color:var(--text-muted);">Combine 2 or more PDF files and save to <strong>Documents/PIXORA/PDF</strong></p>
                        </div>
                        <div style="display:flex;gap:7px;">
                            <button class="btn-primary btn-sm bouncy-press" id="btn-add-merge-pdfs">+ Add PDF Files</button>
                            <button class="btn-danger btn-sm bouncy-press" id="btn-clear-merge-pdfs">Clear</button>
                        </div>
                    </div>

                    <div id="pdf-merge-list" style="display:flex;flex-direction:column;gap:6px;font-size:0.78rem;color:var(--text-muted);">
                        No PDF files queued for merging.
                    </div>

                    <button class="btn-primary bouncy-press" id="btn-run-merge-pdf" style="justify-content:center;">
                        📑 Merge & Save to PIXORA/PDF
                    </button>
                </div>

                <!-- ==================== 4. SPLIT / EXTRACT PDF PANEL ==================== -->
                <div id="pdf-panel-split" class="pdf-card hidden">
                    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
                        <div>
                            <h4 style="font-size:0.93rem;">Split or Extract PDF Pages</h4>
                            <p style="font-size:0.73rem;color:var(--text-muted);">Extract specific pages into a new PDF in <strong>Documents/PIXORA/PDF</strong></p>
                        </div>
                        <button class="btn-primary btn-sm bouncy-press" id="btn-pick-split-pdf">Select PDF File</button>
                    </div>

                    <div id="pdf-split-file-label" style="font-size:0.78rem;color:var(--secondary);font-weight:700;">No PDF selected</div>

                    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
                        <div>
                            <label style="font-size:0.7rem;color:var(--text-muted);font-weight:700;">From Page</label>
                            <input type="number" id="pdf-split-start" class="pdf-input" min="1" value="1">
                        </div>
                        <div>
                            <label style="font-size:0.7rem;color:var(--text-muted);font-weight:700;">To Page</label>
                            <input type="number" id="pdf-split-end" class="pdf-input" min="1" value="1">
                        </div>
                    </div>

                    <button class="btn-primary bouncy-press" id="btn-run-split-pdf" style="justify-content:center;">
                        ✂️ Extract & Save to PIXORA/PDF
                    </button>
                </div>

                <!-- ==================== 5. ROTATE / COMPRESS PDF PANEL ==================== -->
                <div id="pdf-panel-organize" class="pdf-card hidden">
                    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
                        <div>
                            <h4 style="font-size:0.93rem;">Rotate or Optimize PDF</h4>
                            <p style="font-size:0.73rem;color:var(--text-muted);">Rotate all pages and save optimized copy to <strong>Documents/PIXORA/PDF</strong></p>
                        </div>
                        <button class="btn-primary btn-sm bouncy-press" id="btn-pick-org-pdf">Select PDF File</button>
                    </div>

                    <div id="pdf-org-file-label" style="font-size:0.78rem;color:var(--secondary);font-weight:700;">No PDF selected</div>

                    <div>
                        <label style="font-size:0.7rem;color:var(--text-muted);font-weight:700;">Rotation Angle</label>
                        <select id="pdf-org-angle" class="pdf-select">
                            <option value="90">Rotate +90° Clockwise</option>
                            <option value="180">Rotate 180° Upside Down</option>
                            <option value="270">Rotate 270° Counter-Clockwise</option>
                            <option value="0">0° (Optimize / Re-save Structure Only)</option>
                        </select>
                    </div>

                    <button class="btn-primary bouncy-press" id="btn-run-org-pdf" style="justify-content:center;">
                        💾 Process & Save to PIXORA/PDF
                    </button>
                </div>
            </div>

            <!-- In-App Gallery Picker Drawer -->
            <div id="pdf-gallery-drawer" class="modal-overlay hidden">
                <div class="modal-dialog modal-large glass-panel-4d">
                    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
                        <div>
                            <h3>Select Photos for PDF</h3>
                            <p style="margin:0;">Tap photos to add them as PDF pages</p>
                        </div>
                        <button class="btn-primary btn-sm bouncy-press" id="btn-close-pdf-drawer">Done</button>
                    </div>
                    <div id="pdf-gallery-drawer-grid" class="photo-grid" style="max-height:55dvh;overflow-y:auto;"></div>
                </div>
            </div>
        `;
        document.body.appendChild(modalEl);

        bindPDFStudioEvents();
    }

    async function open(initialMode = 'img2pdf') {
        injectPDFStudioUI();
        document.getElementById('pixora-pdf-studio-modal')?.classList.remove('hidden');
        await ensurePDFLibraries();

        const modeMap = {
            img2pdf: 'img2pdf',
            pdf2img: 'pdf2img',
            merge: 'merge',
            split: 'split',
            organize: 'organize',
            utilities: 'organize'
        };
        switchMode(modeMap[initialMode] || 'img2pdf');

        if (selectedImages.length === 0 && window.PixoraMediaBridge) {
            const list = await window.PixoraMediaBridge.scanDeviceMedia(false);
            const firstImg = list.find(m => m.type === 'image');
            if (firstImg) {
                await addImageToPdfQueue(firstImg.fullUrl || firstImg.thumbUrl, firstImg.name);
                renderSelectedImagesGrid();
            }
        }
    }

    function close() {
        document.getElementById('pixora-pdf-studio-modal')?.classList.add('hidden');
        document.getElementById('pdf-gallery-drawer')?.classList.add('hidden');
    }

    function switchMode(mode) {
        activeMode = mode;
        document.querySelectorAll('#pdf-mode-tabs .pdf-tab-btn').forEach(btn => {
            btn.classList.toggle('active', btn.getAttribute('data-pdfmode') === mode);
        });
        ['img2pdf', 'pdf2img', 'merge', 'split', 'organize'].forEach(m => {
            document.getElementById(`pdf-panel-${m}`)?.classList.toggle('hidden', m !== mode);
        });
    }

    function updateProgress(visible, text = 'Processing...', pct = 0) {
        const card = document.getElementById('pdf-progress-card');
        const lbl = document.getElementById('pdf-progress-label');
        const pctEl = document.getElementById('pdf-progress-pct');
        const bar = document.getElementById('pdf-progress-bar');

        if (!card) return;
        card.classList.toggle('hidden', !visible);
        if (lbl) lbl.textContent = text;
        if (pctEl) pctEl.textContent = `${Math.round(pct)}%`;
        if (bar) bar.style.width = `${Math.round(pct)}%`;
    }

    function showSavedConfirmation({ title, displayPath, contentUri, fileName, mimeType = 'application/pdf', blob = null }) {
        lastSavedPdfRecord = { contentUri, fileName, displayPath, mimeType, blob };
        const card = document.getElementById('pdf-saved-card');
        const titleEl = document.getElementById('pdf-saved-title');
        const locEl = document.getElementById('pdf-saved-location');

        if (titleEl) titleEl.textContent = title || '✓ File Saved to Device Storage';
        if (locEl) locEl.textContent = `Saved Location: ${displayPath}`;
        card?.classList.remove('hidden');
    }

    async function addImageToPdfQueue(url, name = 'Photo.jpg') {
        return new Promise((resolve) => {
            const img = new Image();
            img.crossOrigin = 'anonymous';
            img.onload = () => {
                selectedImages.push({
                    id: 'pdfimg_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
                    name: name,
                    srcUrl: url,
                    width: img.naturalWidth || img.width || 1200,
                    height: img.naturalHeight || img.height || 900
                });
                resolve(true);
            };
            img.onerror = () => resolve(false);
            img.src = url;
        });
    }

    function renderSelectedImagesGrid() {
        const grid = document.getElementById('pdf-selected-imgs-grid');
        if (!grid) return;

        if (selectedImages.length === 0) {
            grid.innerHTML = `<p style="grid-column:1/-1;font-size:0.78rem;color:var(--text-muted);">No photos selected. Tap "+ From Gallery" or "+ Device Photos" above.</p>`;
            return;
        }

        grid.innerHTML = '';
        selectedImages.forEach((item, index) => {
            const box = document.createElement('div');
            box.className = 'pdf-img-item';
            box.innerHTML = `
                <img src="${item.srcUrl}" alt="${item.name}">
                <span class="pdf-page-num">Page ${index + 1}</span>
                <button class="pdf-img-remove" title="Remove">&times;</button>
            `;
            box.querySelector('.pdf-img-remove').addEventListener('click', () => {
                selectedImages.splice(index, 1);
                renderSelectedImagesGrid();
            });
            grid.appendChild(box);
        });
    }

    /* ======================================================================
       1. GENERATE & SAVE IMAGES TO PDF -> Documents/PIXORA/PDF
       ====================================================================== */
    async function generateAndSaveImagesToPdf() {
        if (selectedImages.length === 0) {
            window.showToast?.('Please add at least 1 photo first');
            return;
        }

        await ensurePDFLibraries();

        const rawName = (document.getElementById('pdf-out-filename')?.value || 'PIXORA_Document').trim();
        const fileName = `${rawName.replace(/\.pdf$/i, '')}_${Date.now()}.pdf`;
        const pageSizeMode = document.getElementById('pdf-page-size')?.value || 'a4';
        const quality = parseFloat(document.getElementById('pdf-img-quality')?.value || '0.9');

        updateProgress(true, 'Rendering images into PDF pages...', 10);

        try {
            const jpegPages = [];

            for (let i = 0; i < selectedImages.length; i++) {
                const item = selectedImages[i];
                updateProgress(true, `Encoding page ${i + 1} of ${selectedImages.length}...`, 15 + ((i / selectedImages.length) * 55));

                const encodedPage = await renderImageToJpegBytes(item.srcUrl, quality, pageSizeMode);
                if (encodedPage) {
                    jpegPages.push(encodedPage);
                }
            }

            if (jpegPages.length === 0) {
                throw new Error('Could not encode selected images.');
            }

            updateProgress(true, 'Building offline PDF document...', 78);

            let pdfBytes = null;
            if (window.PDFLib) {
                const pdfDoc = await window.PDFLib.PDFDocument.create();
                for (const p of jpegPages) {
                    const embeddedJpg = await pdfDoc.embedJpg(p.bytes);
                    const page = pdfDoc.addPage([p.pageW, p.pageH]);
                    page.drawImage(embeddedJpg, {
                        x: p.drawX,
                        y: p.drawY,
                        width: p.drawW,
                        height: p.drawH
                    });
                }
                pdfBytes = await pdfDoc.save();
            } else {
                // Offline fallback binary PDF generator
                pdfBytes = buildMinimalOfflinePdfFromJpegs(jpegPages);
            }

            updateProgress(true, 'Saving PDF to Documents/PIXORA/PDF...', 92);

            const base64Pdf = uint8ArrayToBase64(pdfBytes);
            const saveRes = await window.PixoraMediaBridge.savePdfToPixoraFolder({
                base64Data: base64Pdf,
                fileName: fileName,
                subFolder: 'PIXORA/PDF'
            });

            updateProgress(true, 'Saved!', 100);
            setTimeout(() => updateProgress(false), 600);

            const pdfBlob = new Blob([pdfBytes], { type: 'application/pdf' });
            showSavedConfirmation({
                title: `✓ Saved PDF (${jpegPages.length} ${jpegPages.length === 1 ? 'page' : 'pages'})`,
                displayPath: saveRes.displayPath,
                contentUri: saveRes.contentUri,
                fileName: saveRes.fileName,
                mimeType: 'application/pdf',
                blob: pdfBlob
            });

            window.showToast?.(`Saved to ${saveRes.displayPath}`);
        } catch (err) {
            updateProgress(false);
            window.showToast?.(`PDF Save Error: ${err.message || 'Failed to save PDF'}`);
        }
    }

    function renderImageToJpegBytes(srcUrl, quality, pageSizeMode) {
        return new Promise((resolve) => {
            const img = new Image();
            img.crossOrigin = 'anonymous';
            img.onload = () => {
                const iw = img.naturalWidth || img.width || 1200;
                const ih = img.naturalHeight || img.height || 900;

                const canvas = document.createElement('canvas');
                canvas.width = iw;
                canvas.height = ih;
                const ctx = canvas.getContext('2d');
                ctx.fillStyle = '#FFFFFF';
                ctx.fillRect(0, 0, iw, ih);
                ctx.drawImage(img, 0, 0, iw, ih);

                const dataUrl = canvas.toDataURL('image/jpeg', quality);
                const b64 = dataUrl.split(',')[1];
                const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));

                let pageW = iw;
                let pageH = ih;
                let drawX = 0;
                let drawY = 0;
                let drawW = iw;
                let drawH = ih;

                if (pageSizeMode === 'a4' || pageSizeMode === 'letter') {
                    const isLandscape = iw > ih;
                    if (pageSizeMode === 'a4') {
                        pageW = isLandscape ? 842 : 595;
                        pageH = isLandscape ? 595 : 842;
                    } else {
                        pageW = isLandscape ? 792 : 612;
                        pageH = isLandscape ? 612 : 792;
                    }
                    const margin = 24;
                    const availW = pageW - margin * 2;
                    const availH = pageH - margin * 2;
                    const scale = Math.min(availW / iw, availH / ih);
                    drawW = Math.round(iw * scale);
                    drawH = Math.round(ih * scale);
                    drawX = Math.round((pageW - drawW) / 2);
                    drawY = Math.round((pageH - drawH) / 2);
                }

                resolve({ bytes, width: iw, height: ih, pageW, pageH, drawX, drawY, drawW, drawH });
            };
            img.onerror = () => resolve(null);
            img.src = srcUrl;
        });
    }

    /* ======================================================================
       2. PDF TO IMAGES -> Saves Each Page Directly to Pictures/PIXORA/PDF
       ====================================================================== */
    async function extractPdfPagesToImages() {
        if (!activeSinglePdf) {
            window.showToast?.('Please select a PDF file first');
            return;
        }
        await ensurePDFLibraries();
        if (!window.pdfjsLib) {
            window.showToast?.('PDF renderer loading...');
            return;
        }

        const fmt = document.getElementById('pdf2img-format')?.value || 'jpeg';
        const mime = fmt === 'png' ? 'image/png' : 'image/jpeg';
        const ext = fmt === 'png' ? 'png' : 'jpg';

        updateProgress(true, 'Reading PDF pages...', 10);

        try {
            const arrayBuf = await activeSinglePdf.arrayBuffer();
            const pdf = await window.pdfjsLib.getDocument({ data: arrayBuf }).promise;
            const totalPages = pdf.numPages;
            const baseName = activeSinglePdf.name.replace(/\.pdf$/i, '');
            let lastSavedImg = null;

            for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
                updateProgress(true, `Saving page ${pageNum} of ${totalPages} to Pictures/PIXORA/PDF...`, Math.round((pageNum / totalPages) * 90));
                const page = await pdf.getPage(pageNum);
                const viewport = page.getViewport({ scale: 2.0 });

                const canvas = document.createElement('canvas');
                canvas.width = viewport.width;
                canvas.height = viewport.height;
                const ctx = canvas.getContext('2d');
                ctx.fillStyle = '#FFFFFF';
                ctx.fillRect(0, 0, canvas.width, canvas.height);

                await page.render({ canvasContext: ctx, viewport }).promise;
                const dataUrl = canvas.toDataURL(mime, 0.94);
                const pageFileName = `${baseName}_Page_${pageNum}.${ext}`;

                lastSavedImg = await window.PixoraMediaBridge.saveImageToPixoraFolder({
                    base64Data: dataUrl,
                    fileName: pageFileName,
                    mimeType: mime,
                    subFolder: 'PIXORA/PDF',
                    width: canvas.width,
                    height: canvas.height
                });
            }

            updateProgress(false);
            if (lastSavedImg) {
                showSavedConfirmation({
                    title: `✓ Saved ${totalPages} Page Image(s) to Gallery`,
                    displayPath: `Pictures/PIXORA/PDF/${baseName}_Page_1.${ext}`,
                    contentUri: lastSavedImg.contentUri,
                    fileName: `${baseName}_Page_1.${ext}`,
                    mimeType: mime
                });
            }
            window.showToast?.(`Saved ${totalPages} page(s) to Pictures/PIXORA/PDF`);
        } catch (err) {
            updateProgress(false);
            window.showToast?.(`PDF to Image Error: ${err.message}`);
        }
    }

    /* ======================================================================
       3. MERGE, SPLIT & ROTATE PDF -> Saves Directly to Documents/PIXORA/PDF
       ====================================================================== */
    async function mergeAndSavePdfs() {
        if (mergePdfFiles.length < 2) {
            window.showToast?.('Select at least 2 PDF files to merge');
            return;
        }
        await ensurePDFLibraries();
        if (!window.PDFLib) {
            window.showToast?.('PDF Engine offline library unavailable');
            return;
        }

        updateProgress(true, 'Merging PDF files...', 15);
        try {
            const mergedPdf = await window.PDFLib.PDFDocument.create();
            for (let i = 0; i < mergePdfFiles.length; i++) {
                updateProgress(true, `Merging file ${i + 1} of ${mergePdfFiles.length}...`, 20 + ((i / mergePdfFiles.length) * 65));
                const bytes = await mergePdfFiles[i].arrayBuffer();
                const srcDoc = await window.PDFLib.PDFDocument.load(bytes);
                const copiedPages = await mergedPdf.copyPages(srcDoc, srcDoc.getPageIndices());
                copiedPages.forEach(p => mergedPdf.addPage(p));
            }

            const outBytes = await mergedPdf.save();
            const fileName = `PIXORA_Merged_${Date.now()}.pdf`;
            const saveRes = await window.PixoraMediaBridge.savePdfToPixoraFolder({
                base64Data: uint8ArrayToBase64(outBytes),
                fileName: fileName,
                subFolder: 'PIXORA/PDF'
            });

            updateProgress(false);
            showSavedConfirmation({
                title: `✓ Merged ${mergePdfFiles.length} PDFs`,
                displayPath: saveRes.displayPath,
                contentUri: saveRes.contentUri,
                fileName: saveRes.fileName,
                mimeType: 'application/pdf',
                blob: new Blob([outBytes], { type: 'application/pdf' })
            });
            window.showToast?.(`Saved to ${saveRes.displayPath}`);
        } catch (err) {
            updateProgress(false);
            window.showToast?.(`Merge Error: ${err.message}`);
        }
    }

    async function splitAndSavePdf() {
        if (!activeSinglePdf) {
            window.showToast?.('Select a PDF file first');
            return;
        }
        await ensurePDFLibraries();
        if (!window.PDFLib) return;

        updateProgress(true, 'Extracting PDF pages...', 25);
        try {
            const bytes = await activeSinglePdf.arrayBuffer();
            const srcDoc = await window.PDFLib.PDFDocument.load(bytes);
            const total = srcDoc.getPageCount();

            let startP = Math.max(1, Math.min(total, parseInt(document.getElementById('pdf-split-start')?.value || '1', 10)));
            let endP = Math.max(startP, Math.min(total, parseInt(document.getElementById('pdf-split-end')?.value || String(total), 10)));

            const newDoc = await window.PDFLib.PDFDocument.create();
            const indices = [];
            for (let p = startP - 1; p < endP; p++) indices.push(p);

            const copied = await newDoc.copyPages(srcDoc, indices);
            copied.forEach(page => newDoc.addPage(page));

            const outBytes = await newDoc.save();
            const base = activeSinglePdf.name.replace(/\.pdf$/i, '');
            const fileName = `${base}_Pages_${startP}-${endP}.pdf`;

            const saveRes = await window.PixoraMediaBridge.savePdfToPixoraFolder({
                base64Data: uint8ArrayToBase64(outBytes),
                fileName: fileName,
                subFolder: 'PIXORA/PDF'
            });

            updateProgress(false);
            showSavedConfirmation({
                title: `✓ Extracted Pages ${startP}–${endP}`,
                displayPath: saveRes.displayPath,
                contentUri: saveRes.contentUri,
                fileName: saveRes.fileName,
                mimeType: 'application/pdf',
                blob: new Blob([outBytes], { type: 'application/pdf' })
            });
            window.showToast?.(`Saved to ${saveRes.displayPath}`);
        } catch (err) {
            updateProgress(false);
            window.showToast?.(`Split Error: ${err.message}`);
        }
    }

    async function rotateAndSavePdf() {
        if (!activeSinglePdf) {
            window.showToast?.('Select a PDF file first');
            return;
        }
        await ensurePDFLibraries();
        if (!window.PDFLib) return;

        updateProgress(true, 'Processing PDF...', 30);
        try {
            const angle = parseInt(document.getElementById('pdf-org-angle')?.value || '90', 10);
            const bytes = await activeSinglePdf.arrayBuffer();
            const pdfDoc = await window.PDFLib.PDFDocument.load(bytes);

            if (angle !== 0) {
                pdfDoc.getPages().forEach(page => {
                    const curr = page.getRotation().angle || 0;
                    page.setRotation(window.PDFLib.degrees((curr + angle) % 360));
                });
            }

            const outBytes = await pdfDoc.save({ useObjectStreams: true });
            const base = activeSinglePdf.name.replace(/\.pdf$/i, '');
            const fileName = `${base}_PIXORA_${Date.now()}.pdf`;

            const saveRes = await window.PixoraMediaBridge.savePdfToPixoraFolder({
                base64Data: uint8ArrayToBase64(outBytes),
                fileName: fileName,
                subFolder: 'PIXORA/PDF'
            });

            updateProgress(false);
            showSavedConfirmation({
                title: '✓ Saved Processed PDF',
                displayPath: saveRes.displayPath,
                contentUri: saveRes.contentUri,
                fileName: saveRes.fileName,
                mimeType: 'application/pdf',
                blob: new Blob([outBytes], { type: 'application/pdf' })
            });
            window.showToast?.(`Saved to ${saveRes.displayPath}`);
        } catch (err) {
            updateProgress(false);
            window.showToast?.(`PDF Error: ${err.message}`);
        }
    }

    async function openInAppGalleryDrawer() {
        const drawer = document.getElementById('pdf-gallery-drawer');
        const grid = document.getElementById('pdf-gallery-drawer-grid');
        if (!drawer || !grid) return;

        drawer.classList.remove('hidden');
        grid.innerHTML = '<p style="grid-column:1/-1;padding:12px;">Loading gallery photos...</p>';

        let photos = [];
        if (window.PixoraMediaBridge) {
            const all = await window.PixoraMediaBridge.scanDeviceMedia(false);
            photos = all.filter(m => m.type === 'image');
        }

        if (photos.length === 0) {
            grid.innerHTML = '<p style="grid-column:1/-1;padding:12px;">No photos found.</p>';
            return;
        }

        grid.innerHTML = '';
        photos.forEach(item => {
            const tile = document.createElement('div');
            tile.className = 'media-tile';
            tile.innerHTML = `<img src="${item.thumbUrl}" alt="${item.name}" loading="lazy">`;
            tile.addEventListener('click', async () => {
                await addImageToPdfQueue(item.fullUrl || item.thumbUrl, item.name);
                renderSelectedImagesGrid();
                window.showToast?.(`Added Page ${selectedImages.length}: "${item.name}"`);
            });
            grid.appendChild(tile);
        });
    }

    function bindPDFStudioEvents() {
        document.getElementById('btn-close-pdf-studio')?.addEventListener('click', close);

        document.querySelectorAll('#pdf-mode-tabs .pdf-tab-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                switchMode(btn.getAttribute('data-pdfmode'));
            });
        });

        // Open & Share Saved PDF Buttons
        document.getElementById('btn-open-saved-pdf')?.addEventListener('click', () => {
            if (!lastSavedPdfRecord) return;
            window.PixoraMediaBridge.openSavedFile({
                contentUri: lastSavedPdfRecord.contentUri,
                mimeType: lastSavedPdfRecord.mimeType
            });
        });

        document.getElementById('btn-share-saved-pdf')?.addEventListener('click', () => {
            if (!lastSavedPdfRecord) return;
            window.PixoraMediaBridge.shareSavedFile({
                contentUri: lastSavedPdfRecord.contentUri,
                fileName: lastSavedPdfRecord.fileName,
                mimeType: lastSavedPdfRecord.mimeType,
                blob: lastSavedPdfRecord.blob
            });
        });

        // 1. Images to PDF
        document.getElementById('btn-pdf-pick-gallery')?.addEventListener('click', openInAppGalleryDrawer);
        document.getElementById('btn-close-pdf-drawer')?.addEventListener('click', () => {
            document.getElementById('pdf-gallery-drawer')?.classList.add('hidden');
        });
        document.getElementById('btn-pdf-pick-device')?.addEventListener('click', () => {
            const inp = document.getElementById('pdf-input-images');
            if (inp) { inp.value = ''; inp.click(); }
        });
        document.getElementById('pdf-input-images')?.addEventListener('change', async (e) => {
            for (const f of Array.from(e.target.files || [])) {
                const u = URL.createObjectURL(f);
                await addImageToPdfQueue(u, f.name);
            }
            renderSelectedImagesGrid();
        });
        document.getElementById('btn-pdf-clear-imgs')?.addEventListener('click', () => {
            selectedImages = [];
            renderSelectedImagesGrid();
        });
        document.getElementById('btn-generate-save-pdf')?.addEventListener('click', generateAndSaveImagesToPdf);

        // 2. Single PDF Picker for PDF->Img, Split, and Rotate
        let singlePdfTargetMode = 'pdf2img';
        const triggerSinglePdfPicker = (mode) => {
            singlePdfTargetMode = mode;
            const inp = document.getElementById('pdf-input-single-pdf');
            if (inp) { inp.value = ''; inp.click(); }
        };

        document.getElementById('btn-pick-pdf-for-img')?.addEventListener('click', () => triggerSinglePdfPicker('pdf2img'));
        document.getElementById('btn-pick-split-pdf')?.addEventListener('click', () => triggerSinglePdfPicker('split'));
        document.getElementById('btn-pick-org-pdf')?.addEventListener('click', () => triggerSinglePdfPicker('organize'));

        document.getElementById('pdf-input-single-pdf')?.addEventListener('change', async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            activeSinglePdf = file;
            document.getElementById('pdf2img-file-label').textContent = file.name;
            document.getElementById('pdf-split-file-label').textContent = `Selected: ${file.name}`;
            document.getElementById('pdf-org-file-label').textContent = `Selected: ${file.name}`;

            await ensurePDFLibraries();
            if (window.PDFLib) {
                try {
                    const bytes = await file.arrayBuffer();
                    const doc = await window.PDFLib.PDFDocument.load(bytes);
                    const count = doc.getPageCount();
                    const endInp = document.getElementById('pdf-split-end');
                    if (endInp) {
                        endInp.max = String(count);
                        endInp.value = String(count);
                    }
                } catch {}
            }
            window.showToast?.(`Loaded "${file.name}"`);
        });

        document.getElementById('btn-run-pdf2img')?.addEventListener('click', extractPdfPagesToImages);
        document.getElementById('btn-run-split-pdf')?.addEventListener('click', splitAndSavePdf);
        document.getElementById('btn-run-org-pdf')?.addEventListener('click', rotateAndSavePdf);

        // 3. Merge PDFs
        document.getElementById('btn-add-merge-pdfs')?.addEventListener('click', () => {
            const inp = document.getElementById('pdf-input-multiple-pdfs');
            if (inp) { inp.value = ''; inp.click(); }
        });
        document.getElementById('pdf-input-multiple-pdfs')?.addEventListener('change', (e) => {
            const files = Array.from(e.target.files || []);
            mergePdfFiles.push(...files);
            renderMergeList();
        });
        document.getElementById('btn-clear-merge-pdfs')?.addEventListener('click', () => {
            mergePdfFiles = [];
            renderMergeList();
        });
        document.getElementById('btn-run-merge-pdf')?.addEventListener('click', mergeAndSavePdfs);
    }

    function renderMergeList() {
        const el = document.getElementById('pdf-merge-list');
        if (!el) return;
        if (mergePdfFiles.length === 0) {
            el.textContent = 'No PDF files queued for merging.';
            return;
        }
        el.innerHTML = mergePdfFiles.map((f, i) => `
            <div style="display:flex;justify-content:space-between;background:var(--bg-elevated);padding:7px 10px;border-radius:10px;">
                <span><strong>#${i + 1}</strong> ${f.name}</span>
                <span>${window.PixoraMediaBridge ? PixoraMediaBridge.formatFileSize(f.size) : ''}</span>
            </div>
        `).join('');
    }

    document.addEventListener('DOMContentLoaded', () => {
        injectPDFStudioUI();
        document.addEventListener('click', (e) => {
            const trigger = e.target.closest('[data-tool="pdf-studio"]');
            if (trigger) {
                e.preventDefault();
                e.stopPropagation();
                open('img2pdf');
            }
        }, true);
    });

    const api = { open, close };
    window.PixoraPDFStudio = api;
    return api;
})();
