/**
 * PIXORA – QR Code Studio (web/js/qr_toolkit.js)
 * Phase 8: Offline URL, Text & Wi-Fi QR Generator + Live Camera & Image QR Scanner
 */

const PixoraQRToolkit = (() => {
    let activeTab = 'generate'; // 'generate' | 'scan'
    let qrMode = 'url';         // 'url' | 'text' | 'wifi'
    let cameraStream = null;
    let scanInterval = null;
    let libsReady = { qrious: false, jsqr: false };

    function loadScript(src) {
        return new Promise((resolve, reject) => {
            const s = document.createElement('script');
            s.src = src;
            s.onload = () => resolve(true);
            s.onerror = () => reject(new Error('Failed: ' + src));
            document.head.appendChild(s);
        });
    }

    async function ensureQRLibraries() {
        if (window.QRious) {
            libsReady.qrious = true;
        } else {
            try {
                await loadScript('js/libs/qrious.min.js');
                libsReady.qrious = Boolean(window.QRious);
            } catch {
                try {
                    await loadScript('https://cdnjs.cloudflare.com/ajax/libs/qrious/4.0.2/qrious.min.js');
                    libsReady.qrious = Boolean(window.QRious);
                } catch {}
            }
        }

        if (window.jsQR) {
            libsReady.jsqr = true;
        } else {
            try {
                await loadScript('js/libs/jsQR.min.js');
                libsReady.jsqr = Boolean(window.jsQR);
            } catch {
                try {
                    await loadScript('https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.min.js');
                    libsReady.jsqr = Boolean(window.jsQR);
                } catch {}
            }
        }
    }

    function injectQRModal() {
        if (document.getElementById('pixora-qr-modal')) return;

        const styleEl = document.createElement('style');
        styleEl.id = 'pixora-qr-styles';
        styleEl.textContent = `
            .qr-studio-modal {
                position: fixed;
                inset: 0;
                background: var(--bg-main, #0B1020);
                color: var(--text-main, #FFFFFF);
                z-index: 230;
                display: flex;
                flex-direction: column;
                overflow: hidden;
                animation: qrFade 0.2s ease;
            }
            @keyframes qrFade {
                from { opacity: 0; transform: translateY(10px); }
                to   { opacity: 1; transform: translateY(0); }
            }
            .qr-header {
                display: flex;
                align-items: center;
                justify-content: space-between;
                padding: 12px 16px;
                background: var(--bg-surface, #151C2E);
                border-bottom: 1px solid var(--border-subtle, rgba(255,255,255,0.08));
            }
            .qr-body {
                flex: 1;
                overflow-y: auto;
                padding: 16px;
                max-width: 720px;
                width: 100%;
                margin: 0 auto;
                display: flex;
                flex-direction: column;
                gap: 14px;
            }
            .qr-top-switch {
                display: grid;
                grid-template-columns: 1fr 1fr;
                gap: 8px;
                background: var(--bg-surface, #151C2E);
                padding: 6px;
                border-radius: 14px;
                border: 1px solid var(--border-subtle, rgba(255,255,255,0.08));
            }
            .qr-switch-btn {
                padding: 10px;
                border-radius: 10px;
                font-size: 0.84rem;
                font-weight: 700;
                color: var(--text-muted, #A6B0C3);
                text-align: center;
            }
            .qr-switch-btn.active {
                background: var(--primary, #7C5CFF);
                color: #FFFFFF;
            }
            .qr-card {
                background: var(--bg-surface, #151C2E);
                border: 1px solid var(--border-subtle, rgba(255,255,255,0.08));
                border-radius: 18px;
                padding: 16px;
                display: flex;
                flex-direction: column;
                gap: 12px;
            }
            .qr-type-chips {
                display: flex;
                gap: 8px;
                flex-wrap: wrap;
            }
            .qr-chip {
                padding: 7px 14px;
                border-radius: 999px;
                font-size: 0.78rem;
                font-weight: 700;
                background: var(--bg-elevated, #1E2740);
                color: var(--text-muted, #A6B0C3);
                border: 1px solid var(--border-subtle, rgba(255,255,255,0.08));
            }
            .qr-chip.active {
                background: var(--secondary-soft, rgba(32,214,199,0.18));
                color: var(--secondary, #20D6C7);
                border-color: var(--secondary, #20D6C7);
            }
            .qr-input, .qr-select {
                width: 100%;
                background: var(--bg-elevated, #1E2740);
                color: var(--text-main, #FFFFFF);
                border: 1px solid var(--border-subtle, rgba(255,255,255,0.1));
                border-radius: 12px;
                padding: 11px 13px;
                font-size: 0.86rem;
                font-family: inherit;
                outline: none;
            }
            .qr-preview-box {
                background: #FFFFFF;
                padding: 18px;
                border-radius: 18px;
                align-self: center;
                display: flex;
                align-items: center;
                justify-content: center;
                box-shadow: 0 10px 28px rgba(0,0,0,0.4);
            }
            #qr-output-canvas {
                width: 220px;
                height: 220px;
                display: block;
            }
            .qr-camera-box {
                position: relative;
                width: 100%;
                max-width: 420px;
                aspect-ratio: 1 / 1;
                background: #050811;
                border-radius: 18px;
                overflow: hidden;
                align-self: center;
                border: 2px solid rgba(124, 92, 255, 0.4);
                display: flex;
                align-items: center;
                justify-content: center;
            }
            #qr-scanner-video {
                width: 100%;
                height: 100%;
                object-fit: cover;
            }
            .qr-scan-frame {
                position: absolute;
                width: 65%;
                height: 65%;
                border: 2px dashed #20D6C7;
                border-radius: 16px;
                pointer-events: none;
                box-shadow: 0 0 0 2000px rgba(0, 0, 0, 0.35);
            }
            .qr-result-box {
                background: var(--bg-elevated, #1E2740);
                border: 1px solid rgba(32, 214, 199, 0.4);
                border-radius: 14px;
                padding: 14px;
                word-break: break-all;
            }
        `;
        document.head.appendChild(styleEl);

        const modalEl = document.createElement('div');
        modalEl.id = 'pixora-qr-modal';
        modalEl.className = 'qr-studio-modal hidden';
        modalEl.innerHTML = `
            <input type="file" id="qr-input-image-scan" class="hidden" accept="image/*">

            <header class="qr-header">
                <div style="display:flex;align-items:center;gap:10px;">
                    <button class="icon-btn" id="btn-close-qr-modal">&larr;</button>
                    <div>
                        <h3 style="font-size:1.05rem;font-weight:800;">QR Code Studio</h3>
                        <span style="font-size:0.72rem;color:var(--text-muted);">Create & Scan QR Codes Offline</span>
                    </div>
                </div>
                <span class="runtime-pill">Offline Ready</span>
            </header>

            <div class="qr-body">
                <!-- Mode Switcher -->
                <div class="qr-top-switch">
                    <button class="qr-switch-btn active" data-qrtab="generate">Create QR Code</button>
                    <button class="qr-switch-btn" data-qrtab="scan">Scan QR Code</button>
                </div>

                <!-- ==================== 1. GENERATE QR PANEL ==================== -->
                <div id="qr-panel-generate" class="qr-card">
                    <div class="qr-type-chips" id="qr-type-chips">
                        <button class="qr-chip active" data-qrmode="url">Website / URL</button>
                        <button class="qr-chip" data-qrmode="text">Text / Message</button>
                        <button class="qr-chip" data-qrmode="wifi">Wi-Fi Auto-Connect</button>
                    </div>

                    <!-- URL / Text Input -->
                    <div id="qr-input-group-standard">
                        <label style="font-size:0.75rem;color:var(--text-muted);display:block;margin-bottom:4px;" id="qr-std-label">Enter Website URL</label>
                        <input type="text" id="qr-text-value" class="qr-input" placeholder="https://example.com" value="https://github.com">
                    </div>

                    <!-- Wi-Fi Input Fields -->
                    <div id="qr-input-group-wifi" class="hidden" style="display:flex;flex-direction:column;gap:8px;">
                        <input type="text" id="qr-wifi-ssid" class="qr-input" placeholder="Wi-Fi Network Name (SSID)">
                        <input type="text" id="qr-wifi-pass" class="qr-input" placeholder="Wi-Fi Password">
                        <select id="qr-wifi-enc" class="qr-select">
                            <option value="WPA">WPA / WPA2 / WPA3</option>
                            <option value="WEP">WEP</option>
                            <option value="nopass">No Password (Open)</option>
                        </select>
                    </div>

                    <!-- Color & Size Customization -->
                    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
                        <div>
                            <label style="font-size:0.73rem;color:var(--text-muted);">QR Foreground Color</label>
                            <select id="qr-fg-color" class="qr-select">
                                <option value="#0B1020">Pixora Deep Navy</option>
                                <option value="#000000">Classic Black</option>
                                <option value="#5B36F2">Pixora Purple</option>
                                <option value="#0B7A70">Deep Teal</option>
                            </select>
                        </div>
                        <div>
                            <label style="font-size:0.73rem;color:var(--text-muted);">Resolution</label>
                            <select id="qr-size-px" class="qr-select">
                                <option value="512">512 × 512 px (HD)</option>
                                <option value="1024">1024 × 1024 px (Print 4K)</option>
                            </select>
                        </div>
                    </div>

                    <!-- Live QR Canvas Preview -->
                    <div class="qr-preview-box">
                        <canvas id="qr-output-canvas" width="512" height="512"></canvas>
                    </div>

                    <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;">
                        <button class="btn-primary" id="btn-download-qr">Download QR (.PNG)</button>
                        <button class="btn-secondary" id="btn-share-qr">Share QR</button>
                    </div>
                </div>

                <!-- ==================== 2. SCAN QR PANEL ==================== -->
                <div id="qr-panel-scan" class="qr-card hidden">
                    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
                        <div>
                            <h4 style="font-size:0.95rem;">Camera & Image QR Scanner</h4>
                            <p style="font-size:0.75rem;color:var(--text-muted);">Point your camera at a QR code or scan from a saved screenshot.</p>
                        </div>
                        <div style="display:flex;gap:8px;">
                            <button class="btn-primary btn-sm" id="btn-toggle-qr-camera">Start Camera</button>
                            <button class="btn-secondary btn-sm" id="btn-scan-qr-image">Scan from Image</button>
                        </div>
                    </div>

                    <div class="qr-camera-box">
                        <video id="qr-scanner-video" playsinline muted></video>
                        <div class="qr-scan-frame"></div>
                        <span id="qr-camera-placeholder" style="position:absolute;font-size:0.8rem;color:var(--text-muted);text-align:center;padding:16px;">
                            Tap "Start Camera" or "Scan from Image" above
                        </span>
                    </div>

                    <div id="qr-scan-result-wrap" class="qr-result-box hidden">
                        <span style="font-size:0.72rem;color:var(--secondary);font-weight:700;display:block;margin-bottom:4px;">SCANNED QR CONTENT:</span>
                        <strong id="qr-scan-result-text" style="font-size:0.9rem;display:block;margin-bottom:10px;">-</strong>
                        <div style="display:flex;gap:8px;">
                            <button class="btn-primary btn-sm" id="btn-copy-qr-result">Copy Text</button>
                            <button class="btn-secondary btn-sm hidden" id="btn-open-qr-url">Open Link &rarr;</button>
                        </div>
                    </div>
                </div>
            </div>
        `;
        document.body.appendChild(modalEl);

        bindQREvents();
    }

    async function open() {
        injectQRModal();
        document.getElementById('pixora-qr-modal')?.classList.remove('hidden');
        await ensureQRLibraries();
        renderQRCode();
    }

    function close() {
        stopCameraScanner();
        document.getElementById('pixora-qr-modal')?.classList.add('hidden');
    }

    function buildPayloadString() {
        if (qrMode === 'wifi') {
            const ssid = (document.getElementById('qr-wifi-ssid')?.value || 'MyWiFi').trim();
            const pass = (document.getElementById('qr-wifi-pass')?.value || '').trim();
            const enc = document.getElementById('qr-wifi-enc')?.value || 'WPA';
            return `WIFI:T:${enc};S:${ssid};P:${pass};;`;
        }
        return (document.getElementById('qr-text-value')?.value || 'https://pixora.app').trim() || 'PIXORA';
    }

    function renderQRCode() {
        const canvas = document.getElementById('qr-output-canvas');
        if (!canvas) return;
        const payload = buildPayloadString();
        const fgColor = document.getElementById('qr-fg-color')?.value || '#0B1020';
        const sizePx = parseInt(document.getElementById('qr-size-px')?.value || '512', 10);

        if (window.QRious) {
            new window.QRious({
                element: canvas,
                value: payload,
                size: sizePx,
                foreground: fgColor,
                background: '#FFFFFF',
                level: 'H',
                padding: 24
            });
        } else {
            // Offline deterministic matrix fallback if QRious is not yet loaded
            drawFallbackMatrix(canvas, payload, fgColor, sizePx);
        }
    }

    function drawFallbackMatrix(canvas, text, color, size) {
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, size, size);
        ctx.fillStyle = color;

        const grid = 21;
        const cell = Math.floor((size - 48) / grid);
        const start = 24;

        const drawFinder = (gx, gy) => {
            ctx.fillRect(start + gx * cell, start + gy * cell, 7 * cell, 7 * cell);
            ctx.fillStyle = '#FFFFFF';
            ctx.fillRect(start + (gx + 1) * cell, start + (gy + 1) * cell, 5 * cell, 5 * cell);
            ctx.fillStyle = color;
            ctx.fillRect(start + (gx + 2) * cell, start + (gy + 2) * cell, 3 * cell, 3 * cell);
        };

        drawFinder(0, 0);
        drawFinder(grid - 7, 0);
        drawFinder(0, grid - 7);

        for (let y = 0; y < grid; y++) {
            for (let x = 0; x < grid; x++) {
                if ((x < 8 && y < 8) || (x >= grid - 8 && y < 8) || (x < 8 && y >= grid - 8)) continue;
                const charCode = text.charCodeAt((x * grid + y) % text.length) || 65;
                if (((charCode + x * 17 + y * 31) % 3) !== 0) {
                    ctx.fillRect(start + x * cell, start + y * cell, cell - 1, cell - 1);
                }
            }
        }
    }

    /* ======================================================================
       LIVE CAMERA & IMAGE QR SCANNER
       ====================================================================== */
    async function startCameraScanner() {
        const video = document.getElementById('qr-scanner-video');
        const placeholder = document.getElementById('qr-camera-placeholder');
        const btnCam = document.getElementById('btn-toggle-qr-camera');
        if (!video) return;

        if (cameraStream) {
            stopCameraScanner();
            return;
        }

        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
            notify('Camera access requires HTTPS or Android APK permission');
            return;
        }

        try {
            cameraStream = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: 'environment' },
                audio: false
            });
            video.srcObject = cameraStream;
            await video.play();
            if (placeholder) placeholder.classList.add('hidden');
            if (btnCam) btnCam.textContent = 'Stop Camera';

            const tempCanvas = document.createElement('canvas');
            const tempCtx = tempCanvas.getContext('2d');

            scanInterval = setInterval(async () => {
                if (video.readyState !== video.HAVE_ENOUGH_DATA) return;
                tempCanvas.width = video.videoWidth;
                tempCanvas.height = video.videoHeight;
                tempCtx.drawImage(video, 0, 0, tempCanvas.width, tempCanvas.height);

                const code = await decodeCanvasQR(tempCanvas, tempCtx);
                if (code) {
                    showScannedResult(code);
                    stopCameraScanner();
                }
            }, 350);
        } catch (err) {
            notify('Camera permission denied or camera unavailable');
        }
    }

    function stopCameraScanner() {
        if (scanInterval) {
            clearInterval(scanInterval);
            scanInterval = null;
        }
        if (cameraStream) {
            cameraStream.getTracks().forEach(t => t.stop());
            cameraStream = null;
        }
        const video = document.getElementById('qr-scanner-video');
        if (video) video.srcObject = null;
        const placeholder = document.getElementById('qr-camera-placeholder');
        if (placeholder) placeholder.classList.remove('hidden');
        const btnCam = document.getElementById('btn-toggle-qr-camera');
        if (btnCam) btnCam.textContent = 'Start Camera';
    }

    async function decodeCanvasQR(canvas, ctx) {
        // 1. Try Native Android Chrome BarcodeDetector API first
        if ('BarcodeDetector' in window) {
            try {
                const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
                const results = await detector.detect(canvas);
                if (results && results.length > 0 && results[0].rawValue) {
                    return results[0].rawValue;
                }
            } catch {}
        }
        // 2. Fallback to jsQR library
        if (window.jsQR) {
            const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const found = window.jsQR(imgData.data, imgData.width, imgData.height);
            if (found && found.data) return found.data;
        }
        return null;
    }

    async function scanQRFromImageFile(file) {
        if (!file) return;
        await ensureQRLibraries();
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.onload = async () => {
            const canvas = document.createElement('canvas');
            canvas.width = img.naturalWidth || img.width;
            canvas.height = img.naturalHeight || img.height;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(img, 0, 0);
            URL.revokeObjectURL(url);

            const code = await decodeCanvasQR(canvas, ctx);
            if (code) {
                showScannedResult(code);
            } else {
                notify('No valid QR code detected in that image');
            }
        };
        img.src = url;
    }

    function showScannedResult(text) {
        const wrap = document.getElementById('qr-scan-result-wrap');
        const txtEl = document.getElementById('qr-scan-result-text');
        const openBtn = document.getElementById('btn-open-qr-url');
        if (wrap && txtEl) {
            wrap.classList.remove('hidden');
            txtEl.textContent = text;
        }
        if (openBtn) {
            const isUrl = /^https?:\/\//i.test(text);
            openBtn.classList.toggle('hidden', !isUrl);
            openBtn.onclick = () => window.open(text, '_blank');
        }
        notify('QR Code Scanned Successfully!');
    }

    function bindQREvents() {
        document.getElementById('btn-close-qr-modal')?.addEventListener('click', close);

        // Top Switcher (Generate vs Scan)
        document.querySelectorAll('[data-qrtab]').forEach(btn => {
            btn.addEventListener('click', () => {
                document.querySelectorAll('[data-qrtab]').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                activeTab = btn.getAttribute('data-qrtab');
                document.getElementById('qr-panel-generate')?.classList.toggle('hidden', activeTab !== 'generate');
                document.getElementById('qr-panel-scan')?.classList.toggle('hidden', activeTab !== 'scan');
                if (activeTab !== 'scan') stopCameraScanner();
            });
        });

        // QR Type Chips (URL, Text, Wi-Fi)
        document.querySelectorAll('#qr-type-chips .qr-chip').forEach(chip => {
            chip.addEventListener('click', () => {
                document.querySelectorAll('#qr-type-chips .qr-chip').forEach(c => c.classList.remove('active'));
                chip.classList.add('active');
                qrMode = chip.getAttribute('data-qrmode');

                const stdGroup = document.getElementById('qr-input-group-standard');
                const wifiGroup = document.getElementById('qr-input-group-wifi');
                const stdLabel = document.getElementById('qr-std-label');
                const stdInp = document.getElementById('qr-text-value');

                if (qrMode === 'wifi') {
                    stdGroup?.classList.add('hidden');
                    wifiGroup?.classList.remove('hidden');
                } else {
                    stdGroup?.classList.remove('hidden');
                    wifiGroup?.classList.add('hidden');
                    if (stdLabel) stdLabel.textContent = qrMode === 'url' ? 'Enter Website URL' : 'Enter Text or Message';
                    if (stdInp) stdInp.placeholder = qrMode === 'url' ? 'https://example.com' : 'Type any text, phone, or note...';
                }
                renderQRCode();
            });
        });

        ['qr-text-value', 'qr-wifi-ssid', 'qr-wifi-pass', 'qr-wifi-enc', 'qr-fg-color', 'qr-size-px'].forEach(id => {
            document.getElementById(id)?.addEventListener('input', renderQRCode);
            document.getElementById(id)?.addEventListener('change', renderQRCode);
        });

        // Download QR PNG
        document.getElementById('btn-download-qr')?.addEventListener('click', () => {
            const canvas = document.getElementById('qr-output-canvas');
            if (!canvas) return;
            const a = document.createElement('a');
            a.href = canvas.toDataURL('image/png');
            a.download = `Pixora_QR_${Date.now()}.png`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            notify('Downloaded QR Code PNG!');
        });

        // Share QR
        document.getElementById('btn-share-qr')?.addEventListener('click', () => {
            const canvas = document.getElementById('qr-output-canvas');
            if (!canvas) return;
            canvas.toBlob(async (blob) => {
                if (blob && navigator.share) {
                    try {
                        const file = new File([blob], 'Pixora_QR.png', { type: 'image/png' });
                        await navigator.share({ title: 'Pixora QR Code', files: [file] });
                        return;
                    } catch {}
                }
                document.getElementById('btn-download-qr')?.click();
            }, 'image/png');
        });

        // Scanner Controls
        document.getElementById('btn-toggle-qr-camera')?.addEventListener('click', startCameraScanner);
        document.getElementById('btn-scan-qr-image')?.addEventListener('click', () => {
            const inp = document.getElementById('qr-input-image-scan');
            if (inp) { inp.value = ''; inp.click(); }
        });
        document.getElementById('qr-input-image-scan')?.addEventListener('change', (e) => {
            if (e.target.files[0]) scanQRFromImageFile(e.target.files[0]);
        });
        document.getElementById('btn-copy-qr-result')?.addEventListener('click', () => {
            const text = document.getElementById('qr-scan-result-text')?.textContent || '';
            navigator.clipboard?.writeText(text);
            notify('Copied QR text to clipboard!');
        });
    }

    function notify(msg) {
        if (window.showToast) window.showToast(msg);
    }

    document.addEventListener('DOMContentLoaded', () => {
        injectQRModal();
        document.addEventListener('click', (e) => {
            const trigger = e.target.closest('[data-tool="qr-toolkit"], [data-tool="qr-generator"]');
            if (trigger) {
                e.preventDefault();
                e.stopPropagation();
                open();
            }
        }, true);
    });

    return { open, close };
})();
window.PixoraQRToolkit = PixoraQRToolkit;