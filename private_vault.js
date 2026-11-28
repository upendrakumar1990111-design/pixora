/**
 * PIXORA – PIN-Protected Private Vault (web/js/private_vault.js)
 * Phase 9: SHA-256 PIN Authentication + Isolated IndexedDB Private Media Vault
 */

const PixoraPrivateVault = (() => {
    const PIN_STORAGE_KEY = 'pixora_vault_pin_sha256';
    const VAULT_DB_NAME = 'PixoraPrivateVaultDB';
    const VAULT_STORE = 'vault_files';

    let isUnlocked = false;
    let vaultItems = [];

    /* ======================================================================
       1. SHA-256 PIN HASHING & VERIFICATION
       ====================================================================== */
    async function hashPin(pinStr) {
        const salted = `PIXORA_VAULT_SALT_v1_${pinStr.trim()}`;
        if (window.crypto && window.crypto.subtle) {
            const buf = new TextEncoder().encode(salted);
            const hashBuf = await window.crypto.subtle.digest('SHA-256', buf);
            return Array.from(new Uint8Array(hashBuf))
                .map(b => b.toString(16).padStart(2, '0'))
                .join('');
        }
        // Fallback hash if running on non-HTTPS local IP
        let h = 2166136261;
        for (let i = 0; i < salted.length; i++) {
            h ^= salted.charCodeAt(i);
            h = Math.imul(h, 16777619);
        }
        return 'fnv_' + (h >>> 0).toString(16);
    }

    function hasSavedPin() {
        return Boolean(localStorage.getItem(PIN_STORAGE_KEY));
    }

    /* ======================================================================
       2. ISOLATED INDEXEDDB VAULT STORAGE
       ====================================================================== */
    function openVaultDB() {
        return new Promise((resolve, reject) => {
            const req = indexedDB.open(VAULT_DB_NAME, 1);
            req.onupgradeneeded = (e) => {
                const db = e.target.result;
                if (!db.objectStoreNames.contains(VAULT_STORE)) {
                    db.createObjectStore(VAULT_STORE, { keyPath: 'id' });
                }
            };
            req.onsuccess = (e) => resolve(e.target.result);
            req.onerror = (e) => reject(e.target.error);
        });
    }

    async function getAllVaultItems() {
        const db = await openVaultDB();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(VAULT_STORE, 'readonly');
            const req = tx.objectStore(VAULT_STORE).getAll();
            req.onsuccess = () => {
                const list = (req.result || []).sort((a, b) => b.addedAt - a.addedAt);
                resolve(list);
            };
            req.onerror = (e) => reject(e.target.error);
        });
    }

    async function saveVaultItem(item) {
        const db = await openVaultDB();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(VAULT_STORE, 'readwrite');
            tx.objectStore(VAULT_STORE).put(item);
            tx.oncomplete = () => resolve(true);
            tx.onerror = (e) => reject(e.target.error);
        });
    }

    async function deleteVaultItem(id) {
        const db = await openVaultDB();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(VAULT_STORE, 'readwrite');
            tx.objectStore(VAULT_STORE).delete(id);
            tx.oncomplete = () => resolve(true);
            tx.onerror = (e) => reject(e.target.error);
        });
    }

    /* ======================================================================
       3. INJECT PRIVATE VAULT UI
       ====================================================================== */
    function injectVaultModal() {
        if (document.getElementById('pixora-vault-modal')) return;

        const styleEl = document.createElement('style');
        styleEl.id = 'pixora-vault-styles';
        styleEl.textContent = `
            .vault-modal {
                position: fixed;
                inset: 0;
                background: var(--bg-main, #0B1020);
                color: var(--text-main, #FFFFFF);
                z-index: 235;
                display: flex;
                flex-direction: column;
                overflow: hidden;
            }
            .vault-header {
                display: flex;
                align-items: center;
                justify-content: space-between;
                padding: 12px 16px;
                background: var(--bg-surface, #151C2E);
                border-bottom: 1px solid var(--border-subtle, rgba(255,255,255,0.08));
            }
            .vault-body {
                flex: 1;
                overflow-y: auto;
                padding: 16px;
                max-width: 860px;
                width: 100%;
                margin: 0 auto;
            }
            .vault-pin-card {
                max-width: 360px;
                margin: 32px auto;
                background: var(--bg-surface, #151C2E);
                border: 1px solid rgba(124, 92, 255, 0.35);
                border-radius: 22px;
                padding: 24px 20px;
                text-align: center;
                display: flex;
                flex-direction: column;
                gap: 14px;
                box-shadow: 0 12px 32px rgba(0,0,0,0.45);
            }
            .vault-pin-input {
                width: 100%;
                background: var(--bg-elevated, #1E2740);
                color: var(--secondary, #20D6C7);
                border: 1px solid rgba(255,255,255,0.14);
                border-radius: 14px;
                padding: 14px;
                font-size: 1.5rem;
                font-weight: 800;
                letter-spacing: 0.45em;
                text-align: center;
                outline: none;
            }
            .vault-notice {
                background: rgba(245, 158, 11, 0.12);
                border: 1px solid rgba(245, 158, 11, 0.3);
                color: var(--text-muted, #A6B0C3);
                border-radius: 14px;
                padding: 12px 14px;
                font-size: 0.76rem;
                margin-bottom: 14px;
                line-height: 1.45;
            }
            .vault-grid {
                display: grid;
                grid-template-columns: repeat(2, 1fr);
                gap: 12px;
                margin-top: 14px;
            }
            @media (min-width: 600px) {
                .vault-grid {
                    grid-template-columns: repeat(4, 1fr);
                }
            }
            .vault-item-card {
                background: var(--bg-surface, #151C2E);
                border: 1px solid var(--border-subtle, rgba(255,255,255,0.08));
                border-radius: 14px;
                overflow: hidden;
                display: flex;
                flex-direction: column;
            }
            .vault-item-card img {
                width: 100%;
                aspect-ratio: 1 / 1;
                object-fit: cover;
                background: #070A14;
            }
            .vault-item-footer {
                padding: 8px 10px;
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 6px;
            }
            .vault-item-footer span {
                font-size: 0.74rem;
                font-weight: 600;
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
            }
        `;
        document.head.appendChild(styleEl);

        const modalEl = document.createElement('div');
        modalEl.id = 'pixora-vault-modal';
        modalEl.className = 'vault-modal hidden';
        modalEl.innerHTML = `
            <input type="file" id="vault-input-files" class="hidden" multiple accept="image/*">

            <header class="vault-header">
                <div style="display:flex;align-items:center;gap:10px;">
                    <button class="icon-btn" id="btn-close-vault-modal">&larr;</button>
                    <div>
                        <h3 style="font-size:1.05rem;font-weight:800;">Private Vault</h3>
                        <span style="font-size:0.72rem;color:var(--text-muted);">PIN-Protected App Sandbox</span>
                    </div>
                </div>
                <div style="display:flex;gap:8px;">
                    <button class="btn-secondary btn-sm hidden" id="btn-vault-change-pin">Change PIN</button>
                    <button class="btn-danger btn-sm hidden" id="btn-vault-lock-now">Lock Vault</button>
                </div>
            </header>

            <div class="vault-body">
                <!-- 1. PIN AUTH SCREEN -->
                <div id="vault-pin-screen" class="vault-pin-card">
                    <div style="font-size:2rem;">🔒</div>
                    <h3 id="vault-pin-heading">Unlock Private Vault</h3>
                    <p id="vault-pin-sub" style="font-size:0.8rem;color:var(--text-muted);">Enter your 4-digit security PIN to access private files.</p>
                    <input type="password" id="vault-pin-field" class="vault-pin-input" maxlength="6" inputmode="numeric" placeholder="••••">
                    <button class="btn-primary" id="btn-vault-submit-pin" style="justify-content:center;">Unlock Vault</button>
                </div>

                <!-- 2. UNLOCKED VAULT CONTENT SCREEN -->
                <div id="vault-content-screen" class="hidden">
                    <div class="vault-notice">
                        <strong>Privacy Architecture Note:</strong> Files imported into Private Vault are stored inside Pixora's isolated IndexedDB sandbox behind your SHA-256 PIN. After importing a photo here, delete the original copy from your public camera roll if you want it hidden from other apps.
                    </div>

                    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">
                        <div>
                            <h4 style="font-size:1rem;">Protected Files (<span id="vault-count-num">0</span>)</h4>
                        </div>
                        <div style="display:flex;gap:8px;">
                            <button class="btn-primary btn-sm" id="btn-vault-add-gallery">+ From Pixora Gallery</button>
                            <button class="btn-secondary btn-sm" id="btn-vault-add-device">+ From Device</button>
                        </div>
                    </div>

                    <div id="vault-items-grid" class="vault-grid"></div>
                </div>
            </div>

            <!-- In-App Gallery Picker Drawer for Vault -->
            <div id="vault-gallery-drawer" class="gallery-drawer-overlay hidden">
                <div class="gallery-drawer-box">
                    <div style="display:flex;justify-content:space-between;align-items:center;">
                        <div>
                            <h4>Import from Pixora Gallery to Vault</h4>
                            <span style="font-size:0.75rem;color:var(--text-muted);">Tap photos to store a protected copy inside Private Vault</span>
                        </div>
                        <button class="btn-primary btn-sm" id="btn-close-vault-drawer">Done</button>
                    </div>
                    <div id="vault-gallery-drawer-grid" class="gallery-drawer-grid"></div>
                </div>
            </div>
        `;
        document.body.appendChild(modalEl);

        bindVaultEvents();
    }

    function open() {
        injectVaultModal();
        document.getElementById('pixora-vault-modal')?.classList.remove('hidden');
        refreshAuthScreen();
    }

    function close() {
        document.getElementById('pixora-vault-modal')?.classList.add('hidden');
    }

    function lockVault() {
        isUnlocked = false;
        refreshAuthScreen();
        notify('Private Vault locked');
    }

    function refreshAuthScreen() {
        const pinScreen = document.getElementById('vault-pin-screen');
        const contentScreen = document.getElementById('vault-content-screen');
        const btnLock = document.getElementById('btn-vault-lock-now');
        const btnChangePin = document.getElementById('btn-vault-change-pin');
        const heading = document.getElementById('vault-pin-heading');
        const sub = document.getElementById('vault-pin-sub');
        const submitBtn = document.getElementById('btn-vault-submit-pin');
        const pinField = document.getElementById('vault-pin-field');

        if (pinField) pinField.value = '';

        if (isUnlocked) {
            pinScreen?.classList.add('hidden');
            contentScreen?.classList.remove('hidden');
            btnLock?.classList.remove('hidden');
            btnChangePin?.classList.remove('hidden');
            loadAndRenderVaultItems();
        } else {
            pinScreen?.classList.remove('hidden');
            contentScreen?.classList.add('hidden');
            btnLock?.classList.add('hidden');
            btnChangePin?.classList.add('hidden');

            if (!hasSavedPin()) {
                if (heading) heading.textContent = 'Set Up Private Vault PIN';
                if (sub) sub.textContent = 'Create a 4 to 6 digit PIN to protect your sensitive photos inside Pixora.';
                if (submitBtn) submitBtn.textContent = 'Set PIN & Open Vault';
            } else {
                if (heading) heading.textContent = 'Unlock Private Vault';
                if (sub) sub.textContent = 'Enter your security PIN to view protected media.';
                if (submitBtn) submitBtn.textContent = 'Unlock Vault';
            }
            setTimeout(() => pinField?.focus(), 100);
        }
    }

    async function handlePinSubmit() {
        const pinField = document.getElementById('vault-pin-field');
        const rawPin = (pinField?.value || '').trim();
        if (rawPin.length < 4) {
            notify('PIN must be at least 4 digits');
            return;
        }

        const hashed = await hashPin(rawPin);
        const existingHash = localStorage.getItem(PIN_STORAGE_KEY);

        if (!existingHash) {
            localStorage.setItem(PIN_STORAGE_KEY, hashed);
            isUnlocked = true;
            notify('Vault PIN created & saved!');
            refreshAuthScreen();
        } else if (existingHash === hashed) {
            isUnlocked = true;
            notify('Private Vault unlocked');
            refreshAuthScreen();
        } else {
            if (pinField) pinField.value = '';
            notify('Incorrect PIN! Please try again.');
        }
    }

    async function loadAndRenderVaultItems() {
        vaultItems = await getAllVaultItems();
        const countEl = document.getElementById('vault-count-num');
        const grid = document.getElementById('vault-items-grid');
        if (countEl) countEl.textContent = vaultItems.length;
        if (!grid) return;

        if (vaultItems.length === 0) {
            grid.innerHTML = `
                <div class="empty-gallery-box" style="grid-column:1/-1;">
                    <h4>Your Private Vault is Empty</h4>
                    <p>Tap "+ From Pixora Gallery" or "+ From Device" above to import private photos.</p>
                </div>
            `;
            return;
        }

        grid.innerHTML = '';
        vaultItems.forEach((item) => {
            const card = document.createElement('div');
            card.className = 'vault-item-card';
            card.innerHTML = `
                <img src="${item.dataUrl}" alt="${item.name}" style="cursor:pointer;">
                <div class="vault-item-footer">
                    <span>${item.name}</span>
                    <div style="display:flex;gap:4px;">
                        <button class="pdf-mini-btn" data-act="dl" title="Export Copy">&darr;</button>
                        <button class="pdf-mini-btn danger" data-act="del" title="Delete">&times;</button>
                    </div>
                </div>
            `;

            card.querySelector('img').addEventListener('click', () => {
                if (window.PixoraViewer) {
                    window.PixoraViewer.openViewer([{
                        id: item.id,
                        uri: item.dataUrl,
                        name: item.name,
                        folder: 'Private Vault 🔒',
                        type: 'image',
                        sizeBytes: item.sizeBytes,
                        fullUrl: item.dataUrl,
                        thumbUrl: item.dataUrl
                    }], 0);
                }
            });

            card.querySelector('[data-act="dl"]').addEventListener('click', () => {
                const a = document.createElement('a');
                a.href = item.dataUrl;
                a.download = item.name;
                document.body.appendChild(a);
                a.click();
                a.remove();
                notify(`Exported ${item.name}`);
            });

            card.querySelector('[data-act="del"]').addEventListener('click', async () => {
                await deleteVaultItem(item.id);
                loadAndRenderVaultItems();
                notify('Removed item from Private Vault');
            });

            grid.appendChild(card);
        });
    }

    async function importUrlToVault(url, name) {
        return new Promise((resolve, reject) => {
            const img = new Image();
            img.crossOrigin = 'anonymous';
            img.onload = async () => {
                const canvas = document.createElement('canvas');
                canvas.width = img.naturalWidth || img.width;
                canvas.height = img.naturalHeight || img.height;
                canvas.getContext('2d').drawImage(img, 0, 0);
                const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
                await saveVaultItem({
                    id: 'vault_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
                    name: name,
                    dataUrl: dataUrl,
                    sizeBytes: Math.round(dataUrl.length * 0.75),
                    addedAt: Date.now()
                });
                resolve(true);
            };
            img.onerror = reject;
            img.src = url;
        });
    }

    async function openVaultGalleryDrawer() {
        const drawer = document.getElementById('vault-gallery-drawer');
        const grid = document.getElementById('vault-gallery-drawer-grid');
        if (!drawer || !grid) return;
        drawer.classList.remove('hidden');
        grid.innerHTML = '<p style="grid-column:1/-1;">Loading gallery...</p>';

        let list = [];
        if (window.PixoraMediaBridge && window.PixoraMediaBridge.scanDeviceMedia) {
            const all = await window.PixoraMediaBridge.scanDeviceMedia(false);
            list = all.filter(m => m.type === 'image');
        }

        if (list.length === 0) {
            grid.innerHTML = '<p style="grid-column:1/-1;">No gallery images found.</p>';
            return;
        }

        grid.innerHTML = '';
        list.forEach(item => {
            const tile = document.createElement('div');
            tile.className = 'media-tile';
            tile.innerHTML = `
                <img src="${item.thumbUrl}" alt="${item.name}">
                <span class="tile-folder-tag">${item.name.slice(0, 14)}</span>
            `;
            tile.addEventListener('click', async () => {
                await importUrlToVault(item.fullUrl || item.thumbUrl, item.name);
                loadAndRenderVaultItems();
                notify(`Secured "${item.name}" inside Private Vault 🔒`);
            });
            grid.appendChild(tile);
        });
    }

    function bindVaultEvents() {
        document.getElementById('btn-close-vault-modal')?.addEventListener('click', close);
        document.getElementById('btn-vault-lock-now')?.addEventListener('click', lockVault);
        document.getElementById('btn-vault-submit-pin')?.addEventListener('click', handlePinSubmit);
        document.getElementById('vault-pin-field')?.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') handlePinSubmit();
        });

        document.getElementById('btn-vault-change-pin')?.addEventListener('click', () => {
            localStorage.removeItem(PIN_STORAGE_KEY);
            isUnlocked = false;
            refreshAuthScreen();
            notify('Enter your new 4-digit PIN');
        });

        document.getElementById('btn-vault-add-gallery')?.addEventListener('click', openVaultGalleryDrawer);
        document.getElementById('btn-close-vault-drawer')?.addEventListener('click', () => {
            document.getElementById('vault-gallery-drawer')?.classList.add('hidden');
        });

        document.getElementById('btn-vault-add-device')?.addEventListener('click', () => {
            const inp = document.getElementById('vault-input-files');
            if (inp) { inp.value = ''; inp.click(); }
        });

        document.getElementById('vault-input-files')?.addEventListener('change', async (e) => {
            for (const f of Array.from(e.target.files)) {
                const u = URL.createObjectURL(f);
                await importUrlToVault(u, f.name);
                URL.revokeObjectURL(u);
            }
            loadAndRenderVaultItems();
            notify('Imported files into Private Vault 🔒');
        });
    }

    function notify(msg) {
        if (window.showToast) window.showToast(msg);
    }

    document.addEventListener('DOMContentLoaded', () => {
        injectVaultModal();
        document.addEventListener('click', (e) => {
            const trigger = e.target.closest('[data-tool="private-vault"], [data-tool="privacy-vault"]');
            if (trigger) {
                e.preventDefault();
                e.stopPropagation();
                open();
            }
        }, true);
    });

    return { open, close, lockVault };
})();
window.PixoraPrivateVault = PixoraPrivateVault;
