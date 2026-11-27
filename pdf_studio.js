/**
 * PIXORA – Complete Offline PDF Studio Engine (web/js/pdf_studio.js)
 * Phase 6 Complete:
 * 1. Images to PDF (with In-App Pixora Gallery Picker + Device Picker)
 * 2. PDF to JPG / PNG (High-Res Page Renderer)
 * 3. Merge PDFs (Multi-file combiner & reorder)
 * 4. Split & Extract Pages (Visual page selector + range input)
 * 5. Rotate, Reorder & Delete Pages (Interactive page organizer)
 * 6. Compress PDF & Text-to-PDF Generator
 */

const PixoraPDFStudio = (() => {
    // State across sub-tools
    let activeSubTab = 'img2pdf';
    let libsLoaded = { pdfLib: false, pdfJs: false };

    // 1. Images -> PDF state
    let imgQueue = []; // [{ id, name, dataUrl, width, height, sizeBytes }]

    // 2. PDF -> Images state
    let pdf2ImgFile = null;
    let renderedPageImages = []; // [{ pageNum, dataUrl, format, width, height }]

    // 3. Merge PDFs state
    let mergeQueue = []; // [{ id, name, sizeBytes, pageCount, arrayBuffer }]

    // 4. Split / Extract state
    let splitFile = null; // { name, sizeBytes, pageCount, arrayBuffer }
    let splitSelectedPages = new Set(); // 1-indexed page numbers

    // 5. Organize (Rotate / Reorder) state
    let orgFile = null; // { name, sizeBytes, pageCount, arrayBuffer }
    let orgPages = []; // [{ origPageIndex, displayNum, rotation, thumbUrl }]

    // 6. Compress PDF state
    let compressFile = null; // { name, sizeBytes, pageCount, arrayBuffer }

    /* ======================================================================
       1. DYNAMIC LIBRARY LOADER (Local Offline -> CDN Fallback)
       ====================================================================== */
    function loadScript(src) {
        return new Promise((resolve, reject) => {
            const s = document.createElement('script');
            s.src = src;
            s.onload = () => resolve(true);
            s.onerror = () => reject(new Error('Failed to load ' + src));
            document.head.appendChild(s);
        });
    }

    async function ensurePDFLibraries() {
        // Load pdf-lib
        if (window.PDFLib) {
            libsLoaded.pdfLib = true;
        } else {
            try {
                await loadScript('js/libs/pdf-lib.min.js');
                libsLoaded.pdfLib = Boolean(window.PDFLib);
            } catch {
                try {
                    await loadScript('https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js');
                    libsLoaded.pdfLib = Boolean(window.PDFLib);
                } catch (e) {
                    console.warn('pdf-lib unavailable, using built-in raw PDF encoder where possible.');
                }
            }
        }

        // Load PDF.js
        if (window.pdfjsLib) {
            libsLoaded.pdfJs = true;
        } else {
            try {
                await loadScript('js/libs/pdf.min.js');
                if (window.pdfjsLib) {
                    window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'js/libs/pdf.worker.min.js';
                    libsLoaded.pdfJs = true;
                }
            } catch {
                try {
                    await loadScript('https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js');
                    if (window.pdfjsLib) {
                        window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
                        libsLoaded.pdfJs = true;
                    }
                } catch (e) {
                    console.warn('PDF.js unavailable.');
                }
            }
        }
    }

    /* ======================================================================
       2. INJECT SCOPED STYLES & FULL-SCREEN STUDIO WORKSPACE MODAL
       ====================================================================== */
    function injectStudioUI() {
        if (document.getElementById('pixora-pdf-studio-modal')) return;

        // Remove any incomplete legacy pdf modal if present
        const oldModal = document.getElementById('pdf-studio-modal');
        if (oldModal) oldModal.remove();

        const styleEl = document.createElement('style');
        styleEl.id = 'pixora-pdf-studio-styles';
        styleEl.textContent = `
            .pdf-studio-modal {
                position: fixed;
                inset: 0;
                background: var(--bg-main, #0B1020);
                color: var(--text-main, #FFFFFF);
                z-index: 220;
                display: flex;
                flex-direction: column;
                overflow: hidden;
                animation: pdfStudioFade 0.2s ease;
            }
            @keyframes pdfStudioFade {
                from { opacity: 0; transform: translateY(10px); }
                to   { opacity: 1; transform: translateY(0); }
            }
            .pdf-studio-header {
                display: flex;
                align-items: center;
                justify-content: space-between;
                padding: 12px 16px;
                background: var(--bg-surface, #151C2E);
                border-bottom: 1px solid var(--border-subtle, rgba(255,255,255,0.08));
            }
            .pdf-studio-title-wrap {
                display: flex;
                align-items: center;
                gap: 10px;
            }
            .pdf-studio-title-wrap h3 {
                font-size: 1.05rem;
                font-weight: 800;
            }
            .pdf-nav-tabs {
                display: flex;
                gap: 8px;
                padding: 10px 14px;
                background: var(--bg-surface, #151C2E);
                border-bottom: 1px solid var(--border-subtle, rgba(255,255,255,0.08));
                overflow-x: auto;
                flex-shrink: 0;
            }
            .pdf-subtab-btn {
                padding: 8px 14px;
                border-radius: 999px;
                font-size: 0.78rem;
                font-weight: 700;
                background: var(--bg-elevated, #1E2740);
                color: var(--text-muted, #A6B0C3);
                border: 1px solid var(--border-subtle, rgba(255,255,255,0.08));
                white-space: nowrap;
                transition: all 0.18s ease;
            }
            .pdf-subtab-btn.active {
                background: var(--primary, #7C5CFF);
                color: #FFFFFF;
                border-color: var(--primary, #7C5CFF);
                box-shadow: 0 4px 12px rgba(124, 92, 255, 0.35);
            }
            .pdf-studio-body {
                flex: 1;
                overflow-y: auto;
                padding: 16px;
                max-width: 920px;
                width: 100%;
                margin: 0 auto;
            }
            .pdf-panel {
                display: none;
                flex-direction: column;
                gap: 16px;
            }
            .pdf-panel.active {
                display: flex;
            }
            .pdf-card {
                background: var(--bg-surface, #151C2E);
                border: 1px solid var(--border-subtle, rgba(255,255,255,0.08));
                border-radius: 18px;
                padding: 16px;
            }
            .pdf-card h4 {
                font-size: 0.96rem;
                margin-bottom: 4px;
            }
            .pdf-card p {
                font-size: 0.78rem;
                color: var(--text-muted, #A6B0C3);
                margin-bottom: 12px;
            }
            .pdf-btn-row {
                display: flex;
                flex-wrap: wrap;
                gap: 10px;
            }
            .pdf-controls-grid {
                display: grid;
                grid-template-columns: repeat(2, 1fr);
                gap: 10px;
                margin-top: 10px;
            }
            @media (min-width: 600px) {
                .pdf-controls-grid {
                    grid-template-columns: repeat(4, 1fr);
                }
            }
            .pdf-field {
                display: flex;
                flex-direction: column;
                gap: 4px;
            }
            .pdf-field label {
                font-size: 0.72rem;
                font-weight: 600;
                color: var(--text-muted, #A6B0C3);
            }
            .pdf-select, .pdf-input, .pdf-textarea {
                background: var(--bg-elevated, #1E2740);
                color: var(--text-main, #FFFFFF);
                border: 1px solid var(--border-subtle, rgba(255,255,255,0.1));
                border-radius: 10px;
                padding: 9px 11px;
                font-size: 0.82rem;
                font-family: inherit;
                outline: none;
            }
            .pdf-textarea {
                min-height: 150px;
                resize: vertical;
                line-height: 1.5;
            }
            .pdf-queue-list {
                display: flex;
                flex-direction: column;
                gap: 8px;
                margin-top: 10px;
            }
            .pdf-queue-item {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 10px;
                background: var(--bg-elevated, #1E2740);
                border: 1px solid var(--border-subtle, rgba(255,255,255,0.08));
                border-radius: 12px;
                padding: 8px 12px;
            }
            .pdf-queue-left {
                display: flex;
                align-items: center;
                gap: 10px;
                min-width: 0;
            }
            .pdf-queue-thumb {
                width: 42px;
                height: 42px;
                border-radius: 8px;
                object-fit: cover;
                background: #0B1020;
                flex-shrink: 0;
            }
            .pdf-queue-meta {
                min-width: 0;
            }
            .pdf-queue-meta strong {
                display: block;
                font-size: 0.82rem;
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
            }
            .pdf-queue-meta span {
                font-size: 0.7rem;
                color: var(--text-muted, #A6B0C3);
            }
            .pdf-queue-actions {
                display: flex;
                gap: 4px;
                flex-shrink: 0;
            }
            .pdf-mini-btn {
                width: 30px;
                height: 30px;
                border-radius: 8px;
                background: rgba(255,255,255,0.08);
                color: var(--text-main, #FFFFFF);
                font-size: 0.82rem;
                font-weight: 700;
                display: flex;
                align-items: center;
                justify-content: center;
            }
            .pdf-mini-btn.danger {
                color: #FB7185;
                background: rgba(244,63,94,0.15);
            }
            .pdf-pages-grid {
                display: grid;
                grid-template-columns: repeat(2, 1fr);
                gap: 12px;
                margin-top: 12px;
            }
            @media (min-width: 600px) {
                .pdf-pages-grid {
                    grid-template-columns: repeat(4, 1fr);
                }
            }
            .pdf-page-card {
                background: var(--bg-elevated, #1E2740);
                border: 2px solid var(--border-subtle, rgba(255,255,255,0.08));
                border-radius: 14px;
                padding: 10px;
                display: flex;
                flex-direction: column;
                align-items: center;
                gap: 8px;
                position: relative;
                transition: border-color 0.15s ease;
            }
            .pdf-page-card.selected {
                border-color: var(--secondary, #20D6C7);
                background: rgba(32, 214, 199, 0.08);
            }
            .pdf-page-preview {
                width: 100%;
                aspect-ratio: 1 / 1.35;
                background: #FFFFFF;
                border-radius: 8px;
                overflow: hidden;
                display: flex;
                align-items: center;
                justify-content: center;
                color: #0F172A;
                font-weight: 800;
                font-size: 0.9rem;
            }
            .pdf-page-preview img {
                width: 100%;
                height: 100%;
                object-fit: contain;
                transition: transform 0.2s ease;
            }
            .pdf-page-controls {
                display: flex;
                gap: 6px;
                width: 100%;
                justify-content: center;
            }
            .pdf-status-box {
                background: rgba(124, 92, 255, 0.14);
                border: 1px solid rgba(124, 92, 255, 0.35);
                border-radius: 12px;
                padding: 10px 14px;
                font-size: 0.8rem;
                font-weight: 600;
                color: var(--text-main, #FFFFFF);
            }
            .gallery-drawer-overlay {
                position: fixed;
                inset: 0;
                background: rgba(5, 8, 18, 0.84);
                backdrop-filter: blur(8px);
                z-index: 250;
                display: flex;
                align-items: center;
                justify-content: center;
                padding: 16px;
            }
            .gallery-drawer-box {
                background: var(--bg-surface, #151C2E);
                border: 1px solid var(--border-subtle, rgba(255,255,255,0.12));
                border-radius: 20px;
                padding: 18px;
                width: 100%;
                max-width: 640px;
                max-height: 82dvh;
                display: flex;
                flex-direction: column;
                gap: 12px;
            }
            .gallery-drawer-grid {
                display: grid;
                grid-template-columns: repeat(3, 1fr);
                gap: 8px;
                overflow-y: auto;
                max-height: 58dvh;
                padding-right: 4px;
            }
            @media (min-width: 600px) {
                .gallery-drawer-grid {
                    grid-template-columns: repeat(4, 1fr);
                }
            }
        `;
        document.head.appendChild(styleEl);

        const modalEl = document.createElement('div');
        modalEl.id = 'pixora-pdf-studio-modal';
        modalEl.className = 'pdf-studio-modal hidden';
        modalEl.innerHTML = `
            <!-- Hidden File Inputs -->
            <input type="file" id="pdf-input-images" class="hidden" multiple accept="image/*">
            <input type="file" id="pdf-input-single-pdf2img" class="hidden" accept="application/pdf,.pdf">
            <input type="file" id="pdf-input-merge-files" class="hidden" multiple accept="application/pdf,.pdf">
            <input type="file" id="pdf-input-split-file" class="hidden" accept="application/pdf,.pdf">
            <input type="file" id="pdf-input-org-file" class="hidden" accept="application/pdf,.pdf">
            <input type="file" id="pdf-input-compress-file" class="hidden" accept="application/pdf,.pdf">

            <!-- Header -->
            <header class="pdf-studio-header">
                <div class="pdf-studio-title-wrap">
                    <button class="icon-btn" id="btn-close-pdf-studio" title="Back">&larr;</button>
                    <div>
                        <h3>PDF Studio</h3>
                        <span style="font-size:0.72rem;color:var(--text-muted);">100% On-Device PDF Toolkit</span>
                    </div>
                </div>
                <span class="runtime-pill" id="pdf-engine-badge">Offline Ready</span>
            </header>

            <!-- 6 Sub-Tool Navigation Pills -->
            <nav class="pdf-nav-tabs" id="pdf-studio-subtabs">
                <button class="pdf-subtab-btn active" data-subtab="img2pdf">1. Images &rarr; PDF</button>
                <button class="pdf-subtab-btn" data-subtab="pdf2img">2. PDF &rarr; JPG/PNG</button>
                <button class="pdf-subtab-btn" data-subtab="merge">3. Merge PDF</button>
                <button class="pdf-subtab-btn" data-subtab="split">4. Split / Extract</button>
                <button class="pdf-subtab-btn" data-subtab="organize">5. Rotate & Reorder</button>
                <button class="pdf-subtab-btn" data-subtab="utilities">6. Compress & Text&rarr;PDF</button>
            </nav>

            <!-- Main Workspace Body -->
            <div class="pdf-studio-body">

                <!-- ==================== 1. IMAGES TO PDF ==================== -->
                <div class="pdf-panel active" id="pdf-panel-img2pdf">
                    <div class="pdf-card">
                        <h4>Images to PDF</h4>
                        <p>Select photos from your Pixora Gallery or device files, arrange their order, and export a clean PDF document.</p>
                        <div class="pdf-btn-row">
                            <button class="btn-primary btn-sm" id="btn-pdf-pick-gallery">+ From Pixora Gallery</button>
                            <button class="btn-secondary btn-sm" id="btn-pdf-pick-device">+ From Device Files</button>
                            <button class="btn-danger btn-sm" id="btn-pdf-clear-imgs">Clear List</button>
                        </div>

                        <div class="pdf-controls-grid">
                            <div class="pdf-field">
                                <label>Page Size</label>
                                <select id="img2pdf-page-size" class="pdf-select">
                                    <option value="A4">A4 Standard</option>
                                    <option value="LETTER">US Letter</option>
                                    <option value="FIT">Fit to Image Size</option>
                                </select>
                            </div>
                            <div class="pdf-field">
                                <label>Orientation</label>
                                <select id="img2pdf-orientation" class="pdf-select">
                                    <option value="portrait">Portrait (Vertical)</option>
                                    <option value="landscape">Landscape (Wide)</option>
                                </select>
                            </div>
                            <div class="pdf-field">
                                <label>Page Margin</label>
                                <select id="img2pdf-margin" class="pdf-select">
                                    <option value="20">Normal Margin</option>
                                    <option value="10">Small Margin</option>
                                    <option value="0">No Margin (Full Bleed)</option>
                                </select>
                            </div>
                            <div class="pdf-field">
                                <label>Output Filename</label>
                                <input type="text" id="img2pdf-filename" class="pdf-input" value="Pixora_Photos.pdf">
                            </div>
                        </div>
                    </div>

                    <div class="pdf-card">
                        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
                            <h4>Selected Images Queue (<span id="img2pdf-count">0</span>)</h4>
                            <button class="btn-primary btn-sm" id="btn-generate-img2pdf">Generate & Download PDF</button>
                        </div>
                        <div id="img2pdf-queue" class="pdf-queue-list">
                            <p style="margin:0;">No images selected yet. Tap "+ From Pixora Gallery" above to start.</p>
                        </div>
                    </div>
                </div>

                <!-- ==================== 2. PDF TO JPG / PNG ==================== -->
                <div class="pdf-panel" id="pdf-panel-pdf2img">
                    <div class="pdf-card">
                        <h4>PDF to JPG / PNG</h4>
                        <p>Convert every page of a PDF file into high-resolution JPG or PNG images.</p>
                        <div class="pdf-btn-row">
                            <button class="btn-primary btn-sm" id="btn-select-pdf2img">Select PDF File</button>
                            <button class="btn-secondary btn-sm hidden" id="btn-download-all-pdf2img">Download All Pages</button>
                        </div>

                        <div class="pdf-controls-grid">
                            <div class="pdf-field">
                                <label>Image Format</label>
                                <select id="pdf2img-format" class="pdf-select">
                                    <option value="jpeg">JPG (Compact)</option>
                                    <option value="png">PNG (Lossless)</option>
                                </select>
                            </div>
                            <div class="pdf-field">
                                <label>Render Quality / Scale</label>
                                <select id="pdf2img-scale" class="pdf-select">
                                    <option value="1.5">High Resolution (1.5x)</option>
                                    <option value="2.0">Ultra HD (2.0x)</option>
                                    <option value="1.0">Standard Fast (1.0x)</option>
                                </select>
                            </div>
                        </div>
                    </div>

                    <div id="pdf2img-status" class="pdf-status-box hidden"></div>
                    <div id="pdf2img-grid" class="pdf-pages-grid"></div>
                </div>

                <!-- ==================== 3. MERGE PDF ==================== -->
                <div class="pdf-panel" id="pdf-panel-merge">
                    <div class="pdf-card">
                        <h4>Merge Multiple PDFs</h4>
                        <p>Combine two or more PDF documents into a single file in your preferred order.</p>
                        <div class="pdf-btn-row">
                            <button class="btn-primary btn-sm" id="btn-add-merge-pdfs">+ Add PDF Files</button>
                            <button class="btn-secondary btn-sm" id="btn-clear-merge-pdfs">Clear All</button>
                            <button class="btn-primary btn-sm" id="btn-execute-merge">Merge & Download PDF</button>
                        </div>
                        <div id="merge-queue-list" class="pdf-queue-list" style="margin-top:14px;">
                            <p style="margin:0;">Add at least 2 PDF files to merge them together.</p>
                        </div>
                    </div>
                </div>

                <!-- ==================== 4. SPLIT / EXTRACT PAGES ==================== -->
                <div class="pdf-panel" id="pdf-panel-split">
                    <div class="pdf-card">
                        <h4>Split & Extract PDF Pages</h4>
                        <p>Select a PDF document, tap the pages you want (or enter a range like 1-3, 5), and extract them into a new PDF.</p>
                        <div class="pdf-btn-row">
                            <button class="btn-primary btn-sm" id="btn-select-split-pdf">Select PDF File</button>
                            <button class="btn-secondary btn-sm" id="btn-split-select-all">Select All</button>
                            <button class="btn-secondary btn-sm" id="btn-split-clear-sel">Clear Selection</button>
                        </div>

                        <div class="pdf-controls-grid" style="margin-top:12px;">
                            <div class="pdf-field" style="grid-column: span 2;">
                                <label>Page Range (e.g. 1-3, 5) or Tap Pages Below</label>
                                <input type="text" id="split-range-input" class="pdf-input" placeholder="e.g. 1-2, 4">
                            </div>
                            <div class="pdf-field" style="grid-column: span 2; justify-content:flex-end;">
                                <label>&nbsp;</label>
                                <button class="btn-primary btn-sm" id="btn-execute-split">Extract Selected Pages to PDF</button>
                            </div>
                        </div>
                    </div>

                    <div id="split-file-summary" class="pdf-status-box hidden"></div>
                    <div id="split-pages-grid" class="pdf-pages-grid"></div>
                </div>

                <!-- ==================== 5. ROTATE & REORDER PAGES ==================== -->
                <div class="pdf-panel" id="pdf-panel-organize">
                    <div class="pdf-card">
                        <h4>Rotate, Reorder & Delete PDF Pages</h4>
                        <p>Rotate individual pages by 90°, change page sequence (← / →), or remove unwanted pages.</p>
                        <div class="pdf-btn-row">
                            <button class="btn-primary btn-sm" id="btn-select-org-pdf">Select PDF File</button>
                            <button class="btn-secondary btn-sm" id="btn-org-rotate-all">↻ Rotate All 90°</button>
                            <button class="btn-primary btn-sm" id="btn-save-org-pdf">Save Organized PDF</button>
                        </div>
                    </div>

                    <div id="org-file-summary" class="pdf-status-box hidden"></div>
                    <div id="org-pages-grid" class="pdf-pages-grid"></div>
                </div>

                <!-- ==================== 6. COMPRESS & TEXT TO PDF ==================== -->
                <div class="pdf-panel" id="pdf-panel-utilities">
                    <!-- Section A: Compress PDF -->
                    <div class="pdf-card">
                        <h4>Compress & Optimize PDF</h4>
                        <p>Reduce PDF file size using object-stream optimization or page re-compression.</p>
                        <div class="pdf-btn-row">
                            <button class="btn-primary btn-sm" id="btn-select-compress-pdf">Select PDF to Compress</button>
                            <button class="btn-primary btn-sm hidden" id="btn-execute-compress">Compress & Download PDF</button>
                        </div>
                        <div class="pdf-controls-grid">
                            <div class="pdf-field" style="grid-column: span 2;">
                                <label>Compression Level</label>
                                <select id="compress-pdf-level" class="pdf-select">
                                    <option value="0.65">Balanced Compression (Recommended)</option>
                                    <option value="0.45">Maximum Compression (Smallest File Size)</option>
                                    <option value="0.85">High Quality (Lossless Structure Cleanup)</option>
                                </select>
                            </div>
                        </div>
                        <div id="compress-pdf-result" class="pdf-status-box hidden" style="margin-top:12px;"></div>
                    </div>

                    <!-- Section B: Text / Notes to PDF -->
                    <div class="pdf-card">
                        <h4>Text / Notes to PDF</h4>
                        <p>Write or paste text below to generate a clean, multi-page A4 PDF document.</p>
                        <div class="pdf-controls-grid" style="margin-bottom:10px;">
                            <div class="pdf-field" style="grid-column: span 2;">
                                <label>Document Heading / Title</label>
                                <input type="text" id="text2pdf-title" class="pdf-input" placeholder="e.g. Project Notes / Invoice / Assignment" value="Pixora Document">
                            </div>
                            <div class="pdf-field">
                                <label>Font Size</label>
                                <select id="text2pdf-fontsize" class="pdf-select">
                                    <option value="12">12 pt (Normal)</option>
                                    <option value="14">14 pt (Medium)</option>
                                    <option value="16">16 pt (Large)</option>
                                    <option value="10">10 pt (Compact)</option>
                                </select>
                            </div>
                            <div class="pdf-field">
                                <label>File Name</label>
                                <input type="text" id="text2pdf-filename" class="pdf-input" value="Pixora_Notes.pdf">
                            </div>
                        </div>
                        <textarea id="text2pdf-content" class="pdf-textarea" placeholder="Type or paste your text content here..."></textarea>
                        <div class="pdf-btn-row" style="margin-top:12px;">
                            <button class="btn-primary btn-sm" id="btn-generate-text2pdf">Create PDF from Text</button>
                        </div>
                    </div>
                </div>

            </div>

            <!-- In-App Pixora Gallery Picker Drawer for Images->PDF -->
            <div id="pdf-gallery-drawer" class="gallery-drawer-overlay hidden">
                <div class="gallery-drawer-box">
                    <div style="display:flex;justify-content:space-between;align-items:center;">
                        <div>
                            <h4>Pick Photos from Pixora Gallery</h4>
                            <span style="font-size:0.75rem;color:var(--text-muted);">Tap photos to add them to your PDF queue</span>
                        </div>
                        <button class="btn-primary btn-sm" id="btn-close-pdf-gallery-drawer">Done</button>
                    </div>
                    <div id="pdf-gallery-drawer-grid" class="gallery-drawer-grid"></div>
                </div>
            </div>
        `;
        document.body.appendChild(modalEl);

        bindStudioEvents();
    }

    /* ======================================================================
       3. OPEN / CLOSE & TAB NAVIGATION
       ====================================================================== */
    async function open(initialSubTab = 'img2pdf') {
        injectStudioUI();
        const modal = document.getElementById('pixora-pdf-studio-modal');
        if (modal) modal.classList.remove('hidden');
        switchSubTab(initialSubTab);
        await ensurePDFLibraries();
    }

    function close() {
        const modal = document.getElementById('pixora-pdf-studio-modal');
        if (modal) modal.classList.add('hidden');
    }

    function switchSubTab(subTabId) {
        activeSubTab = subTabId;
        document.querySelectorAll('#pdf-studio-subtabs .pdf-subtab-btn').forEach(btn => {
            btn.classList.toggle('active', btn.getAttribute('data-subtab') === subTabId);
        });
        document.querySelectorAll('.pdf-panel').forEach(panel => {
            panel.classList.toggle('active', panel.id === `pdf-panel-${subTabId}`);
        });
    }

    /* ======================================================================
       4. TOOL 1: IMAGES TO PDF (Gallery Drawer + Device Picker + PDF Builder)
       ====================================================================== */
    async function openGalleryPickerForPDF() {
        const drawer = document.getElementById('pdf-gallery-drawer');
        const grid = document.getElementById('pdf-gallery-drawer-grid');
        if (!drawer || !grid) return;

        drawer.classList.remove('hidden');
        grid.innerHTML = '<p style="grid-column:1/-1;">Loading gallery photos...</p>';

        let mediaItems = [];
        if (window.PixoraMediaBridge && window.PixoraMediaBridge.scanDeviceMedia) {
            const all = await window.PixoraMediaBridge.scanDeviceMedia(false);
            mediaItems = all.filter(m => m.type === 'image');
        }

        if (mediaItems.length === 0) {
            grid.innerHTML = '<p style="grid-column:1/-1;">No photos found in Gallery. Use "+ From Device Files" instead.</p>';
            return;
        }

        grid.innerHTML = '';
        mediaItems.forEach(item => {
            const tile = document.createElement('div');
            tile.className = 'media-tile';
            tile.innerHTML = `
                <img src="${item.thumbUrl}" alt="${item.name}" loading="lazy">
                <span class="tile-folder-tag">${item.name.slice(0, 14)}</span>
            `;
            tile.addEventListener('click', async () => {
                try {
                    const normalized = await urlToJpegDataUrl(item.fullUrl || item.thumbUrl);
                    imgQueue.push({
                        id: 'img_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
                        name: item.name,
                        dataUrl: normalized.dataUrl,
                        width: normalized.width,
                        height: normalized.height,
                        sizeBytes: item.sizeBytes || normalized.byteLength
                    });
                    renderImg2PdfQueue();
                    notify(`Added ${item.name} to PDF queue`);
                } catch (e) {
                    notify('Could not load image data');
                }
            });
            grid.appendChild(tile);
        });
    }

    async function handleDeviceImagesSelected(fileList) {
        if (!fileList || fileList.length === 0) return;
        for (const file of Array.from(fileList)) {
            if (!file.type.startsWith('image/')) continue;
            const objUrl = URL.createObjectURL(file);
            try {
                const normalized = await urlToJpegDataUrl(objUrl);
                imgQueue.push({
                    id: 'img_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
                    name: file.name,
                    dataUrl: normalized.dataUrl,
                    width: normalized.width,
                    height: normalized.height,
                    sizeBytes: file.size
                });
            } catch (e) {
                console.warn('Skipped image:', file.name);
            } finally {
                URL.revokeObjectURL(objUrl);
            }
        }
        renderImg2PdfQueue();
        notify(`Added ${fileList.length} image(s)`);
    }

    function renderImg2PdfQueue() {
        const container = document.getElementById('img2pdf-queue');
        const countEl = document.getElementById('img2pdf-count');
        if (countEl) countEl.textContent = imgQueue.length;
        if (!container) return;

        if (imgQueue.length === 0) {
            container.innerHTML = '<p style="margin:0;">No images selected yet. Tap "+ From Pixora Gallery" above to start.</p>';
            return;
        }

        container.innerHTML = '';
        imgQueue.forEach((item, idx) => {
            const row = document.createElement('div');
            row.className = 'pdf-queue-item';
            row.innerHTML = `
                <div class="pdf-queue-left">
                    <img src="${item.dataUrl}" class="pdf-queue-thumb" alt="${item.name}">
                    <div class="pdf-queue-meta">
                        <strong>Page ${idx + 1}: ${item.name}</strong>
                        <span>${item.width}×${item.height} px • ${formatBytes(item.sizeBytes)}</span>
                    </div>
                </div>
                <div class="pdf-queue-actions">
                    <button class="pdf-mini-btn" data-act="up" title="Move Up">&uarr;</button>
                    <button class="pdf-mini-btn" data-act="down" title="Move Down">&darr;</button>
                    <button class="pdf-mini-btn danger" data-act="del" title="Remove">&times;</button>
                </div>
            `;

            row.querySelector('[data-act="up"]').addEventListener('click', () => {
                if (idx > 0) {
                    [imgQueue[idx - 1], imgQueue[idx]] = [imgQueue[idx], imgQueue[idx - 1]];
                    renderImg2PdfQueue();
                }
            });
            row.querySelector('[data-act="down"]').addEventListener('click', () => {
                if (idx < imgQueue.length - 1) {
                    [imgQueue[idx + 1], imgQueue[idx]] = [imgQueue[idx], imgQueue[idx + 1]];
                    renderImg2PdfQueue();
                }
            });
            row.querySelector('[data-act="del"]').addEventListener('click', () => {
                imgQueue.splice(idx, 1);
                renderImg2PdfQueue();
            });

            container.appendChild(row);
        });
    }

    async function generateImagesToPDF() {
        if (imgQueue.length === 0) {
            notify('Please add at least 1 image first');
            return;
        }

        const pageSizeMode = document.getElementById('img2pdf-page-size')?.value || 'A4';
        const orientation = document.getElementById('img2pdf-orientation')?.value || 'portrait';
        const margin = Number(document.getElementById('img2pdf-margin')?.value || 20);
        let outName = (document.getElementById('img2pdf-filename')?.value || 'Pixora_Photos.pdf').trim();
        if (!outName.toLowerCase().endsWith('.pdf')) outName += '.pdf';

        notify('Generating PDF document...');
        await ensurePDFLibraries();

        if (window.PDFLib) {
            const pdfDoc = await window.PDFLib.PDFDocument.create();

            for (const item of imgQueue) {
                const jpgBytes = dataUrlToUint8Array(item.dataUrl);
                const embeddedImg = await pdfDoc.embedJpg(jpgBytes);

                let pageW = 595.28;
                let pageH = 841.89;

                if (pageSizeMode === 'LETTER') {
                    pageW = 612;
                    pageH = 792;
                } else if (pageSizeMode === 'FIT') {
                    pageW = item.width;
                    pageH = item.height;
                }

                if (pageSizeMode !== 'FIT' && orientation === 'landscape') {
                    [pageW, pageH] = [pageH, pageW];
                }

                const page = pdfDoc.addPage([pageW, pageH]);
                const availW = Math.max(10, pageW - margin * 2);
                const availH = Math.max(10, pageH - margin * 2);
                const scale = Math.min(availW / item.width, availH / item.height);
                const drawW = item.width * scale;
                const drawH = item.height * scale;
                const drawX = (pageW - drawW) / 2;
                const drawY = (pageH - drawH) / 2;

                page.drawImage(embeddedImg, {
                    x: drawX,
                    y: drawY,
                    width: drawW,
                    height: drawH
                });
            }

            const pdfBytes = await pdfDoc.save();
            downloadBlob(new Blob([pdfBytes], { type: 'application/pdf' }), outName);
            notify(`Saved ${outName} (${imgQueue.length} pages)!`);
        } else {
            // Built-in Zero-Dependency Offline PDF Encoder Fallback
            const fallbackBlob = buildRawJpegPdfBlob(imgQueue);
            downloadBlob(fallbackBlob, outName);
            notify(`Saved ${outName} via offline engine!`);
        }
    }

    /* ======================================================================
       5. TOOL 2: PDF TO JPG / PNG (Using PDF.js)
       ====================================================================== */
    async function handlePdf2ImgSelected(file) {
        if (!file) return;
        pdf2ImgFile = file;
        const statusBox = document.getElementById('pdf2img-status');
        const grid = document.getElementById('pdf2img-grid');
        const btnAll = document.getElementById('btn-download-all-pdf2img');

        if (statusBox) {
            statusBox.classList.remove('hidden');
            statusBox.textContent = `Rendering pages from "${file.name}"...`;
        }
        if (grid) grid.innerHTML = '';

        await ensurePDFLibraries();
        if (!window.pdfjsLib) {
            if (statusBox) statusBox.textContent = 'PDF.js library required. Please run the Step 1 PowerShell command to download pdf.min.js.';
            return;
        }

        try {
            const arrayBuf = await file.arrayBuffer();
            const pdf = await window.pdfjsLib.getDocument({ data: arrayBuf }).promise;
            const format = document.getElementById('pdf2img-format')?.value || 'jpeg';
            const scale = parseFloat(document.getElementById('pdf2img-scale')?.value || '1.5');
            const mime = format === 'png' ? 'image/png' : 'image/jpeg';
            const ext = format === 'png' ? 'png' : 'jpg';

            renderedPageImages = [];

            for (let p = 1; p <= pdf.numPages; p++) {
                if (statusBox) statusBox.textContent = `Rendering page ${p} of ${pdf.numPages}...`;
                const page = await pdf.getPage(p);
                const viewport = page.getViewport({ scale });
                const canvas = document.createElement('canvas');
                canvas.width = viewport.width;
                canvas.height = viewport.height;
                const ctx = canvas.getContext('2d');
                await page.render({ canvasContext: ctx, viewport }).promise;

                const dataUrl = canvas.toDataURL(mime, 0.92);
                const pageItem = {
                    pageNum: p,
                    dataUrl,
                    ext,
                    width: Math.round(viewport.width),
                    height: Math.round(viewport.height),
                    baseName: file.name.replace(/\.pdf$/i, '')
                };
                renderedPageImages.push(pageItem);

                const card = document.createElement('div');
                card.className = 'pdf-page-card';
                card.innerHTML = `
                    <div class="pdf-page-preview">
                        <img src="${dataUrl}" alt="Page ${p}">
                    </div>
                    <strong style="font-size:0.78rem;">Page ${p} (${pageItem.width}×${pageItem.height})</strong>
                    <button class="btn-primary btn-sm" style="width:100%;">Download .${ext.toUpperCase()}</button>
                `;
                card.querySelector('button').addEventListener('click', () => {
                    downloadDataUrl(dataUrl, `${pageItem.baseName}_Page_${p}.${ext}`);
                });
                grid.appendChild(card);
            }

            if (statusBox) {
                statusBox.textContent = `Converted ${pdf.numPages} page(s) from "${file.name}" to ${ext.toUpperCase()}.`;
            }
            if (btnAll) btnAll.classList.remove('hidden');
        } catch (err) {
            console.error(err);
            if (statusBox) statusBox.textContent = 'Could not read PDF file. Ensure it is not password-protected.';
        }
    }

    /* ======================================================================
       6. TOOL 3: MERGE PDFS
       ====================================================================== */
    async function handleMergeFilesAdded(fileList) {
        if (!fileList || fileList.length === 0) return;
        await ensurePDFLibraries();

        for (const file of Array.from(fileList)) {
            if (!file.name.toLowerCase().endsWith('.pdf')) continue;
            const buf = await file.arrayBuffer();
            let pageCount = '?';
            if (window.PDFLib) {
                try {
                    const doc = await window.PDFLib.PDFDocument.load(buf, { ignoreEncryption: true });
                    pageCount = doc.getPageCount();
                } catch {}
            }
            mergeQueue.push({
                id: 'm_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
                name: file.name,
                sizeBytes: file.size,
                pageCount,
                arrayBuffer: buf
            });
        }
        renderMergeQueue();
    }

    function renderMergeQueue() {
        const container = document.getElementById('merge-queue-list');
        if (!container) return;

        if (mergeQueue.length === 0) {
            container.innerHTML = '<p style="margin:0;">Add at least 2 PDF files to merge them together.</p>';
            return;
        }

        container.innerHTML = '';
        mergeQueue.forEach((item, idx) => {
            const row = document.createElement('div');
            row.className = 'pdf-queue-item';
            row.innerHTML = `
                <div class="pdf-queue-left">
                    <div class="pdf-mini-btn" style="background:var(--primary-soft);color:var(--primary);width:38px;height:38px;">PDF</div>
                    <div class="pdf-queue-meta">
                        <strong>${idx + 1}. ${item.name}</strong>
                        <span>${item.pageCount} pages • ${formatBytes(item.sizeBytes)}</span>
                    </div>
                </div>
                <div class="pdf-queue-actions">
                    <button class="pdf-mini-btn" data-act="up">&uarr;</button>
                    <button class="pdf-mini-btn" data-act="down">&darr;</button>
                    <button class="pdf-mini-btn danger" data-act="del">&times;</button>
                </div>
            `;
            row.querySelector('[data-act="up"]').addEventListener('click', () => {
                if (idx > 0) {
                    [mergeQueue[idx - 1], mergeQueue[idx]] = [mergeQueue[idx], mergeQueue[idx - 1]];
                    renderMergeQueue();
                }
            });
            row.querySelector('[data-act="down"]').addEventListener('click', () => {
                if (idx < mergeQueue.length - 1) {
                    [mergeQueue[idx + 1], mergeQueue[idx]] = [mergeQueue[idx], mergeQueue[idx + 1]];
                    renderMergeQueue();
                }
            });
            row.querySelector('[data-act="del"]').addEventListener('click', () => {
                mergeQueue.splice(idx, 1);
                renderMergeQueue();
            });
            container.appendChild(row);
        });
    }

    async function executeMergePDFs() {
        if (mergeQueue.length < 2) {
            notify('Please add at least 2 PDF files to merge');
            return;
        }
        await ensurePDFLibraries();
        if (!window.PDFLib) {
            notify('pdf-lib is required for merging PDFs');
            return;
        }

        try {
            notify('Merging PDF documents...');
            const mergedPdf = await window.PDFLib.PDFDocument.create();

            for (const item of mergeQueue) {
                const srcDoc = await window.PDFLib.PDFDocument.load(item.arrayBuffer);
                const copiedPages = await mergedPdf.copyPages(srcDoc, srcDoc.getPageIndices());
                copiedPages.forEach(p => mergedPdf.addPage(p));
            }

            const mergedBytes = await mergedPdf.save();
            downloadBlob(new Blob([mergedBytes], { type: 'application/pdf' }), 'Pixora_Merged.pdf');
            notify(`Merged ${mergeQueue.length} PDFs successfully!`);
        } catch (err) {
            console.error(err);
            notify('Error merging PDFs. Check if a file is password-protected.');
        }
    }

    /* ======================================================================
       7. TOOL 4: SPLIT & EXTRACT PAGES
       ====================================================================== */
    async function handleSplitPdfSelected(file) {
        if (!file) return;
        await ensurePDFLibraries();
        if (!window.PDFLib) {
            notify('pdf-lib is required for splitting PDFs');
            return;
        }

        try {
            const buf = await file.arrayBuffer();
            const doc = await window.PDFLib.PDFDocument.load(buf);
            const count = doc.getPageCount();

            splitFile = {
                name: file.name,
                sizeBytes: file.size,
                pageCount: count,
                arrayBuffer: buf
            };
            splitSelectedPages = new Set([1]);

            const summary = document.getElementById('split-file-summary');
            if (summary) {
                summary.classList.remove('hidden');
                summary.textContent = `Loaded "${file.name}" (${count} pages • ${formatBytes(file.size)}). Tap pages below to select/deselect.`;
            }
            syncSplitRangeInputFromSet();
            renderSplitPagesGrid();
        } catch (err) {
            notify('Failed to load PDF for splitting');
        }
    }

    function syncSplitRangeInputFromSet() {
        const input = document.getElementById('split-range-input');
        if (!input) return;
        const sorted = Array.from(splitSelectedPages).sort((a, b) => a - b);
        input.value = sorted.join(', ');
    }

    function parseRangeInputToSet(str, maxPage) {
        const result = new Set();
        const parts = str.split(',');
        for (const part of parts) {
            const trimmed = part.trim();
            if (!trimmed) continue;
            if (trimmed.includes('-')) {
                const [startStr, endStr] = trimmed.split('-');
                const s = parseInt(startStr, 10);
                const e = parseInt(endStr, 10);
                if (!isNaN(s) && !isNaN(e)) {
                    for (let i = Math.min(s, e); i <= Math.max(s, e); i++) {
                        if (i >= 1 && i <= maxPage) result.add(i);
                    }
                }
            } else {
                const num = parseInt(trimmed, 10);
                if (!isNaN(num) && num >= 1 && num <= maxPage) {
                    result.add(num);
                }
            }
        }
        return result;
    }

    function renderSplitPagesGrid() {
        const grid = document.getElementById('split-pages-grid');
        if (!grid || !splitFile) return;
        grid.innerHTML = '';

        for (let p = 1; p <= splitFile.pageCount; p++) {
            const isSel = splitSelectedPages.has(p);
            const card = document.createElement('div');
            card.className = `pdf-page-card ${isSel ? 'selected' : ''}`;
            card.style.cursor = 'pointer';
            card.innerHTML = `
                <div class="pdf-page-preview" style="height:110px;">
                    Page ${p}
                </div>
                <strong style="font-size:0.78rem;">${isSel ? '✓ Selected' : 'Tap to Select'}</strong>
            `;
            card.addEventListener('click', () => {
                if (splitSelectedPages.has(p)) splitSelectedPages.delete(p);
                else splitSelectedPages.add(p);
                syncSplitRangeInputFromSet();
                renderSplitPagesGrid();
            });
            grid.appendChild(card);
        }
    }

    async function executeSplitPDF() {
        if (!splitFile) {
            notify('Please select a PDF file first');
            return;
        }
        const rangeInput = document.getElementById('split-range-input');
        if (rangeInput && rangeInput.value.trim()) {
            splitSelectedPages = parseRangeInputToSet(rangeInput.value, splitFile.pageCount);
        }

        if (splitSelectedPages.size === 0) {
            notify('Select at least 1 valid page number to extract');
            return;
        }

        try {
            const srcDoc = await window.PDFLib.PDFDocument.load(splitFile.arrayBuffer);
            const newDoc = await window.PDFLib.PDFDocument.create();
            const indices = Array.from(splitSelectedPages)
                .sort((a, b) => a - b)
                .map(p => p - 1);

            const copied = await newDoc.copyPages(srcDoc, indices);
            copied.forEach(p => newDoc.addPage(p));

            const outBytes = await newDoc.save();
            const base = splitFile.name.replace(/\.pdf$/i, '');
            downloadBlob(new Blob([outBytes], { type: 'application/pdf' }), `${base}_Extracted.pdf`);
            notify(`Extracted ${indices.length} page(s) into new PDF!`);
        } catch (err) {
            notify('Error extracting pages from PDF');
        }
    }

    /* ======================================================================
       8. TOOL 5: ROTATE, REORDER & DELETE PAGES
       ====================================================================== */
    async function handleOrgPdfSelected(file) {
        if (!file) return;
        await ensurePDFLibraries();
        if (!window.PDFLib) {
            notify('pdf-lib is required for organizing PDF pages');
            return;
        }

        try {
            const buf = await file.arrayBuffer();
            const doc = await window.PDFLib.PDFDocument.load(buf);
            const count = doc.getPageCount();

            orgFile = {
                name: file.name,
                sizeBytes: file.size,
                pageCount: count,
                arrayBuffer: buf
            };

            orgPages = [];
            for (let i = 0; i < count; i++) {
                orgPages.push({
                    origPageIndex: i,
                    displayNum: i + 1,
                    rotation: 0
                });
            }

            const summary = document.getElementById('org-file-summary');
            if (summary) {
                summary.classList.remove('hidden');
                summary.textContent = `Organizing "${file.name}" (${count} pages). Use ↻ to rotate, ← / → to reorder, or × to delete a page.`;
            }
            renderOrgPagesGrid();
        } catch (err) {
            notify('Could not open PDF for page organization');
        }
    }

    function renderOrgPagesGrid() {
        const grid = document.getElementById('org-pages-grid');
        if (!grid || !orgFile) return;
        grid.innerHTML = '';

        orgPages.forEach((pObj, idx) => {
            const card = document.createElement('div');
            card.className = 'pdf-page-card';
            card.innerHTML = `
                <div class="pdf-page-preview" style="height:120px;">
                    <div style="transform: rotate(${pObj.rotation}deg); transition: transform 0.2s ease; text-align:center;">
                        <div style="font-size:1.1rem;">📄</div>
                        <div>Page ${pObj.displayNum}</div>
                        <small style="color:#64748B;">${pObj.rotation}°</small>
                    </div>
                </div>
                <strong style="font-size:0.75rem;">Position #${idx + 1} (Orig P.${pObj.displayNum})</strong>
                <div class="pdf-page-controls">
                    <button class="pdf-mini-btn" data-act="left" title="Move Left">&larr;</button>
                    <button class="pdf-mini-btn" data-act="rot" title="Rotate 90°">&#8635;</button>
                    <button class="pdf-mini-btn" data-act="right" title="Move Right">&rarr;</button>
                    <button class="pdf-mini-btn danger" data-act="del" title="Delete Page">&times;</button>
                </div>
            `;

            card.querySelector('[data-act="left"]').addEventListener('click', () => {
                if (idx > 0) {
                    [orgPages[idx - 1], orgPages[idx]] = [orgPages[idx], orgPages[idx - 1]];
                    renderOrgPagesGrid();
                }
            });
            card.querySelector('[data-act="right"]').addEventListener('click', () => {
                if (idx < orgPages.length - 1) {
                    [orgPages[idx + 1], orgPages[idx]] = [orgPages[idx], orgPages[idx + 1]];
                    renderOrgPagesGrid();
                }
            });
            card.querySelector('[data-act="rot"]').addEventListener('click', () => {
                pObj.rotation = (pObj.rotation + 90) % 360;
                renderOrgPagesGrid();
            });
            card.querySelector('[data-act="del"]').addEventListener('click', () => {
                if (orgPages.length <= 1) {
                    notify('A PDF must keep at least 1 page');
                    return;
                }
                orgPages.splice(idx, 1);
                renderOrgPagesGrid();
            });

            grid.appendChild(card);
        });
    }

    async function saveOrganizedPDF() {
        if (!orgFile || orgPages.length === 0) {
            notify('Select a PDF file first');
            return;
        }

        try {
            const srcDoc = await window.PDFLib.PDFDocument.load(orgFile.arrayBuffer);
            const outDoc = await window.PDFLib.PDFDocument.create();

            const indices = orgPages.map(p => p.origPageIndex);
            const copiedPages = await outDoc.copyPages(srcDoc, indices);

            copiedPages.forEach((page, idx) => {
                const extraRot = orgPages[idx].rotation;
                if (extraRot !== 0) {
                    const currentAngle = page.getRotation().angle || 0;
                    page.setRotation(window.PDFLib.degrees((currentAngle + extraRot) % 360));
                }
                outDoc.addPage(page);
            });

            const bytes = await outDoc.save();
            const base = orgFile.name.replace(/\.pdf$/i, '');
            downloadBlob(new Blob([bytes], { type: 'application/pdf' }), `${base}_Organized.pdf`);
            notify('Saved organized & rotated PDF!');
        } catch (err) {
            console.error(err);
            notify('Failed to save organized PDF');
        }
    }

    /* ======================================================================
       9. TOOL 6: COMPRESS PDF & TEXT TO PDF
       ====================================================================== */
    async function handleCompressPdfSelected(file) {
        if (!file) return;
        await ensurePDFLibraries();
        const buf = await file.arrayBuffer();
        compressFile = {
            name: file.name,
            sizeBytes: file.size,
            arrayBuffer: buf
        };

        const resBox = document.getElementById('compress-pdf-result');
        const btnExec = document.getElementById('btn-execute-compress');
        if (resBox) {
            resBox.classList.remove('hidden');
            resBox.textContent = `Ready to compress "${file.name}" (Original Size: ${formatBytes(file.size)})`;
        }
        if (btnExec) btnExec.classList.remove('hidden');
    }

    async function executeCompressPDF() {
        if (!compressFile) return;
        await ensurePDFLibraries();
        const resBox = document.getElementById('compress-pdf-result');
        const qualityLevel = parseFloat(document.getElementById('compress-pdf-level')?.value || '0.65');

        try {
            if (resBox) resBox.textContent = 'Optimizing & compressing PDF streams...';

            let finalBytes = null;

            // If PDF.js + pdf-lib are both available and user picked aggressive/balanced compression, re-compress page bitmaps
            if (window.pdfjsLib && window.PDFLib && qualityLevel < 0.8) {
                const pdf = await window.pdfjsLib.getDocument({ data: compressFile.arrayBuffer.slice(0) }).promise;
                const newDoc = await window.PDFLib.PDFDocument.create();
                const renderScale = qualityLevel < 0.5 ? 1.0 : 1.25;

                for (let p = 1; p <= pdf.numPages; p++) {
                    const page = await pdf.getPage(p);
                    const vp = page.getViewport({ scale: renderScale });
                    const canvas = document.createElement('canvas');
                    canvas.width = vp.width;
                    canvas.height = vp.height;
                    await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;

                    const jpgDataUrl = canvas.toDataURL('image/jpeg', qualityLevel);
                    const jpgBytes = dataUrlToUint8Array(jpgDataUrl);
                    const emb = await newDoc.embedJpg(jpgBytes);
                    const origVp = page.getViewport({ scale: 1.0 });
                    const pdfPage = newDoc.addPage([origVp.width, origVp.height]);
                    pdfPage.drawImage(emb, { x: 0, y: 0, width: origVp.width, height: origVp.height });
                }
                finalBytes = await newDoc.save({ useObjectStreams: true });
            } else if (window.PDFLib) {
                const doc = await window.PDFLib.PDFDocument.load(compressFile.arrayBuffer);
                finalBytes = await doc.save({ useObjectStreams: true });
            }

            if (finalBytes) {
                const newSize = finalBytes.byteLength;
                const savedPct = Math.max(0, Math.round((1 - newSize / compressFile.sizeBytes) * 100));
                if (resBox) {
                    resBox.textContent = `Compression complete! Original: ${formatBytes(compressFile.sizeBytes)} → Output: ${formatBytes(newSize)} (${savedPct}% smaller)`;
                }
                const base = compressFile.name.replace(/\.pdf$/i, '');
                downloadBlob(new Blob([finalBytes], { type: 'application/pdf' }), `${base}_Compressed.pdf`);
                notify('Compressed PDF downloaded!');
            }
        } catch (err) {
            console.error(err);
            notify('Could not compress this PDF');
        }
    }

    async function generateTextToPDF() {
        const title = (document.getElementById('text2pdf-title')?.value || 'Pixora Document').trim();
        const bodyText = (document.getElementById('text2pdf-content')?.value || '').trim();
        const fontSize = parseInt(document.getElementById('text2pdf-fontsize')?.value || '12', 10);
        let outName = (document.getElementById('text2pdf-filename')?.value || 'Pixora_Notes.pdf').trim();
        if (!outName.toLowerCase().endsWith('.pdf')) outName += '.pdf';

        if (!bodyText) {
            notify('Please enter or paste some text first');
            return;
        }

        await ensurePDFLibraries();

        if (window.PDFLib) {
            const pdfDoc = await window.PDFLib.PDFDocument.create();
            const font = await pdfDoc.embedFont(window.PDFLib.StandardFonts.Helvetica);
            const boldFont = await pdfDoc.embedFont(window.PDFLib.StandardFonts.HelveticaBold);

            const pageW = 595.28;
            const pageH = 841.89;
            const margin = 50;
            const maxW = pageW - margin * 2;
            const lineHeight = fontSize * 1.45;

            let page = pdfDoc.addPage([pageW, pageH]);
            let cursorY = pageH - margin;

            // Draw Title
            page.drawText(title, {
                x: margin,
                y: cursorY,
                size: fontSize + 5,
                font: boldFont
            });
            cursorY -= (lineHeight * 1.8);

            // Word wrap paragraphs
            const paragraphs = bodyText.split(/\r?\n/);
            for (const para of paragraphs) {
                if (!para.trim()) {
                    cursorY -= lineHeight * 0.7;
                    continue;
                }
                const words = para.split(/\s+/);
                let currentLine = '';

                for (const word of words) {
                    const testLine = currentLine ? `${currentLine} ${word}` : word;
                    const width = font.widthOfTextAtSize(testLine, fontSize);
                    if (width > maxW && currentLine) {
                        if (cursorY < margin + lineHeight) {
                            page = pdfDoc.addPage([pageW, pageH]);
                            cursorY = pageH - margin;
                        }
                        page.drawText(currentLine, { x: margin, y: cursorY, size: fontSize, font });
                        cursorY -= lineHeight;
                        currentLine = word;
                    } else {
                        currentLine = testLine;
                    }
                }

                if (currentLine) {
                    if (cursorY < margin + lineHeight) {
                        page = pdfDoc.addPage([pageW, pageH]);
                        cursorY = pageH - margin;
                    }
                    page.drawText(currentLine, { x: margin, y: cursorY, size: fontSize, font });
                    cursorY -= lineHeight;
                }
            }

            const pdfBytes = await pdfDoc.save();
            downloadBlob(new Blob([pdfBytes], { type: 'application/pdf' }), outName);
            notify(`Created ${outName}!`);
        } else {
            notify('pdf-lib required for Text-to-PDF');
        }
    }

    /* ======================================================================
       10. BIND ALL STUDIO EVENTS & GLOBAL TRIGGERS
       ====================================================================== */
    function bindStudioEvents() {
        document.getElementById('btn-close-pdf-studio')?.addEventListener('click', close);

        document.querySelectorAll('#pdf-studio-subtabs .pdf-subtab-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                switchSubTab(btn.getAttribute('data-subtab'));
            });
        });

        // 1. Images -> PDF
        document.getElementById('btn-pdf-pick-gallery')?.addEventListener('click', openGalleryPickerForPDF);
        document.getElementById('btn-close-pdf-gallery-drawer')?.addEventListener('click', () => {
            document.getElementById('pdf-gallery-drawer')?.classList.add('hidden');
        });
        document.getElementById('btn-pdf-pick-device')?.addEventListener('click', () => {
            const inp = document.getElementById('pdf-input-images');
            if (inp) { inp.value = ''; inp.click(); }
        });
        document.getElementById('pdf-input-images')?.addEventListener('change', (e) => {
            handleDeviceImagesSelected(e.target.files);
        });
        document.getElementById('btn-pdf-clear-imgs')?.addEventListener('click', () => {
            imgQueue = [];
            renderImg2PdfQueue();
        });
        document.getElementById('btn-generate-img2pdf')?.addEventListener('click', generateImagesToPDF);

        // 2. PDF -> Images
        document.getElementById('btn-select-pdf2img')?.addEventListener('click', () => {
            const inp = document.getElementById('pdf-input-single-pdf2img');
            if (inp) { inp.value = ''; inp.click(); }
        });
        document.getElementById('pdf-input-single-pdf2img')?.addEventListener('change', (e) => {
            if (e.target.files[0]) handlePdf2ImgSelected(e.target.files[0]);
        });
        document.getElementById('btn-download-all-pdf2img')?.addEventListener('click', () => {
            renderedPageImages.forEach((p, idx) => {
                setTimeout(() => {
                    downloadDataUrl(p.dataUrl, `${p.baseName}_Page_${p.pageNum}.${p.ext}`);
                }, idx * 250);
            });
            notify(`Downloading ${renderedPageImages.length} images...`);
        });

        // 3. Merge PDFs
        document.getElementById('btn-add-merge-pdfs')?.addEventListener('click', () => {
            const inp = document.getElementById('pdf-input-merge-files');
            if (inp) { inp.value = ''; inp.click(); }
        });
        document.getElementById('pdf-input-merge-files')?.addEventListener('change', (e) => {
            handleMergeFilesAdded(e.target.files);
        });
        document.getElementById('btn-clear-merge-pdfs')?.addEventListener('click', () => {
            mergeQueue = [];
            renderMergeQueue();
        });
        document.getElementById('btn-execute-merge')?.addEventListener('click', executeMergePDFs);

        // 4. Split PDF
        document.getElementById('btn-select-split-pdf')?.addEventListener('click', () => {
            const inp = document.getElementById('pdf-input-split-file');
            if (inp) { inp.value = ''; inp.click(); }
        });
        document.getElementById('pdf-input-split-file')?.addEventListener('change', (e) => {
            if (e.target.files[0]) handleSplitPdfSelected(e.target.files[0]);
        });
        document.getElementById('btn-split-select-all')?.addEventListener('click', () => {
            if (!splitFile) return;
            for (let i = 1; i <= splitFile.pageCount; i++) splitSelectedPages.add(i);
            syncSplitRangeInputFromSet();
            renderSplitPagesGrid();
        });
        document.getElementById('btn-split-clear-sel')?.addEventListener('click', () => {
            splitSelectedPages.clear();
            syncSplitRangeInputFromSet();
            renderSplitPagesGrid();
        });
        document.getElementById('btn-execute-split')?.addEventListener('click', executeSplitPDF);

        // 5. Organize (Rotate / Reorder)
        document.getElementById('btn-select-org-pdf')?.addEventListener('click', () => {
            const inp = document.getElementById('pdf-input-org-file');
            if (inp) { inp.value = ''; inp.click(); }
        });
        document.getElementById('pdf-input-org-file')?.addEventListener('change', (e) => {
            if (e.target.files[0]) handleOrgPdfSelected(e.target.files[0]);
        });
        document.getElementById('btn-org-rotate-all')?.addEventListener('click', () => {
            if (!orgFile) return;
            orgPages.forEach(p => { p.rotation = (p.rotation + 90) % 360; });
            renderOrgPagesGrid();
        });
        document.getElementById('btn-save-org-pdf')?.addEventListener('click', saveOrganizedPDF);

        // 6. Compress & Text->PDF
        document.getElementById('btn-select-compress-pdf')?.addEventListener('click', () => {
            const inp = document.getElementById('pdf-input-compress-file');
            if (inp) { inp.value = ''; inp.click(); }
        });
        document.getElementById('pdf-input-compress-file')?.addEventListener('change', (e) => {
            if (e.target.files[0]) handleCompressPdfSelected(e.target.files[0]);
        });
        document.getElementById('btn-execute-compress')?.addEventListener('click', executeCompressPDF);
        document.getElementById('btn-generate-text2pdf')?.addEventListener('click', generateTextToPDF);
    }

    /* ======================================================================
       11. UTILITY HELPERS (Canvas Normalization, Raw PDF Fallback, Downloads)
       ====================================================================== */
    function urlToJpegDataUrl(srcUrl) {
        return new Promise((resolve, reject) => {
            const img = new Image();
            img.crossOrigin = 'anonymous';
            img.onload = () => {
                const w = img.naturalWidth || img.width || 1200;
                const h = img.naturalHeight || img.height || 900;
                const canvas = document.createElement('canvas');
                canvas.width = w;
                canvas.height = h;
                const ctx = canvas.getContext('2d');
                ctx.fillStyle = '#FFFFFF';
                ctx.fillRect(0, 0, w, h);
                ctx.drawImage(img, 0, 0, w, h);
                const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
                resolve({ dataUrl, width: w, height: h, byteLength: Math.round(dataUrl.length * 0.75) });
            };
            img.onerror = (e) => reject(e);
            img.src = srcUrl;
        });
    }

    function dataUrlToUint8Array(dataUrl) {
        const base64 = dataUrl.split(',')[1];
        const binary = atob(base64);
        const len = binary.length;
        const bytes = new Uint8Array(len);
        for (let i = 0; i < len; i++) {
            bytes[i] = binary.charCodeAt(i);
        }
        return bytes;
    }

    // Zero-Dependency Raw Binary PDF Builder (Fallback if offline without pdf-lib)
    function buildRawJpegPdfBlob(imagesList) {
        const chunks = [];
        let offset = 0;
        const offsets = [];
        const encoder = new TextEncoder();

        function pushStr(str) {
            const b = encoder.encode(str);
            chunks.push(b);
            offset += b.byteLength;
        }
        function pushBytes(b) {
            chunks.push(b);
            offset += b.byteLength;
        }

        pushStr('%PDF-1.4\n');
        const pageObjIds = [];
        let nextObjId = 3;

        for (const item of imagesList) {
            const imgObjId = nextObjId++;
            const contentObjId = nextObjId++;
            const pageObjId = nextObjId++;
            pageObjIds.push(pageObjId);

            const jpegBytes = dataUrlToUint8Array(item.dataUrl);

            // Image XObject
            offsets[imgObjId] = offset;
            pushStr(`${imgObjId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${item.width} /Height ${item.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.byteLength} >>\nstream\n`);
            pushBytes(jpegBytes);
            pushStr(`\nendstream\nendobj\n`);

            // Page Content Stream
            const streamCmd = `q 595 0 0 842 0 0 cm /Im${imgObjId} Do Q`;
            offsets[contentObjId] = offset;
            pushStr(`${contentObjId} 0 obj\n<< /Length ${streamCmd.length} >>\nstream\n${streamCmd}\nendstream\nendobj\n`);

            // Page Object
            offsets[pageObjId] = offset;
            pushStr(`${pageObjId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Im${imgObjId} ${imgObjId} 0 R >> >> /Contents ${contentObjId} 0 R >>\nendobj\n`);
        }

        // Pages Root (2 0 obj)
        offsets[2] = offset;
        const kidsStr = pageObjIds.map(id => `${id} 0 R`).join(' ');
        pushStr(`2 0 obj\n<< /Type /Pages /Kids [${kidsStr}] /Count ${pageObjIds.length} >>\nendobj\n`);

        // Catalog (1 0 obj)
        offsets[1] = offset;
        pushStr(`1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`);

        const xrefStart = offset;
        pushStr(`xref\n0 ${nextObjId}\n0000000000 65535 f \n`);
        for (let i = 1; i < nextObjId; i++) {
            const offStr = String(offsets[i] || 0).padStart(10, '0');
            pushStr(`${offStr} 00000 n \n`);
        }
        pushStr(`trailer\n<< /Size ${nextObjId} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`);

        return new Blob(chunks, { type: 'application/pdf' });
    }

    function downloadBlob(blob, filename) {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 2500);
    }

    function downloadDataUrl(dataUrl, filename) {
        const a = document.createElement('a');
        a.href = dataUrl;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
    }

    function formatBytes(bytes) {
        if (!bytes) return '0 KB';
        const kb = bytes / 1024;
        if (kb < 1024) return `${kb.toFixed(0)} KB`;
        return `${(kb / 1024).toFixed(2)} MB`;
    }

    function notify(msg) {
        if (window.showToast) window.showToast(msg);
        else console.log('[PDF Studio]:', msg);
    }

    // Hook into Tools tab buttons automatically on page load
    document.addEventListener('DOMContentLoaded', () => {
        injectStudioUI();

        document.addEventListener('click', (e) => {
            const pdfTrigger = e.target.closest('[data-tool="pdf-studio"], [data-tool="image-to-pdf"], [data-tool="pdf-to-image"]');
            if (pdfTrigger) {
                e.preventDefault();
                e.stopPropagation();
                const toolAttr = pdfTrigger.getAttribute('data-tool');
                if (toolAttr === 'pdf-to-image') open('pdf2img');
                else open('img2pdf');
            }
        }, true);
    });

    return {
        open,
        close
    };
})();
window.PixoraPDFStudio = PixoraPDFStudio;
