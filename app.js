/**
 * ============================================================================
 * HAWARI MEDICAL EDUCATIONAL PLATFORM (CLINICAL LMS & DRM SUITE)
 * Author: Mustafa Imam
 * Copyright (c) 2026 Hawari Platform. All Rights Reserved.
 *
 * PROPRIETARY AND CONFIDENTIAL SOURCE CODE.
 * 
 * This software and its accompanying documentation contain trade secrets and
 * proprietary information owned exclusively by Hawari Platform. Unauthorized
 * copying, reverse engineering, decompilation, reproduction, or distribution
 * of this file, via any medium, in whole or in part, is strictly prohibited
 * and punishable under international copyright and intellectual property laws.
 * ============================================================================
 */


import { APP_MARKUP } from './uiTemplate.js';
// Heavy modules (official_flashcards_data.js & battleRoom.js) are lazy-loaded on demand for faster first paint.

// ================= SYNCHRONOUS ROOT MOUNTING =================
// Instantly mounts complete UI DOM markup into <div id="root"> before any other logic runs
(function mountRootShell() {
    if (typeof window !== "undefined") {
        window.renderHawariSkeleton = function renderHawariSkeleton(cards = 3) {
            const count = Math.max(1, Math.min(8, Number(cards) || 3));
            const items = Array.from({ length: count }, () =>
                `<div class="hawari-skeleton-card" aria-hidden="true">` +
                `<div class="hawari-skeleton hawari-skeleton-line title"></div>` +
                `<div class="hawari-skeleton hawari-skeleton-line"></div>` +
                `<div class="hawari-skeleton hawari-skeleton-line short"></div>` +
                `</div>`
            ).join("");
            return `<div class="hawari-skeleton-grid" role="status" aria-label="Loading">${items}</div>`;
        };
    }
    if (typeof document !== "undefined") {
        const root = document.getElementById("root");
        if (root && !document.getElementById("app-layout")) {
            root.innerHTML = APP_MARKUP;
        }
        if (window.pdfjsLib) {
            window.pdfjsLib.GlobalWorkerOptions.workerSrc = "/vendor/pdfjs/pdf.worker.min.js";
        }
    }
})();

// ================= CENTRALIZED SUPABASE CONFIGURATION =================
const _DEFAULT_SB_PROJECT_REF = "vjbweuzwpzjkskylgvez";
const _DEFAULT_SB_KEY = "sb_publishable_VhT61uio_JD5f1zXm02U2w_WdAXnnnk";
const SUPABASE_CONFIG = {
    url: (import.meta.env.VITE_SUPABASE_URL || window.ENV_SUPABASE_URL || `https://${_DEFAULT_SB_PROJECT_REF}.supabase.co`).replace(/\/$/, ""),
    proxyUrl: (import.meta.env.VITE_SUPABASE_PROXY_URL || window.ENV_SUPABASE_PROXY_URL || "").replace(/\/$/, ""),
    anonKey: import.meta.env.VITE_SUPABASE_ANON_KEY || window.ENV_SUPABASE_ANON_KEY || _DEFAULT_SB_KEY
};
if (typeof window !== "undefined") {
    window.SUPABASE_CONFIG = SUPABASE_CONFIG;
}

function getSupabaseAuthHeaders(jwtToken = null, extraHeaders = {}) {
    const token = jwtToken || SUPABASE_CONFIG.anonKey;
    return {
        "apikey": SUPABASE_CONFIG.anonKey,
        "Authorization": `Bearer ${token}`,
        ...extraHeaders
    };
}

function isValidPdfBuffer(buffer) {
    if (!buffer || buffer.byteLength < 100) return false;
    try {
        const bytes = new Uint8Array(buffer, 0, 5);
        // Check %PDF- magic header (0x25, 0x50, 0x44, 0x46, 0x2D)
        return bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;
    } catch (e) {
        return false;
    }
}

async function fetchSupabaseWithFallback(subPath, fetchOptions = {}) {
    const cleanSub = String(subPath || "").replace(/^\//, "");
    const directUrl = `${SUPABASE_CONFIG.url}/${cleanSub}`;
    const candidateUrls = [directUrl, directUrl];

    let lastError = null;
    for (let i = 0; i < candidateUrls.length; i++) {
        const targetUrl = candidateUrls[i];
        try {
            const res = await fetch(targetUrl, fetchOptions);
            return res;
        } catch (err) {
            lastError = err;
            if (i === 0) {
                await new Promise(r => setTimeout(r, 300));
            }
        }
    }
    throw lastError || new Error("Network connection failed");
}

let _bookUploadInProgress = false;

async function processBookPdfUpload({ title, file, progressContainer, progressBar, progressText, modalToClose, formToReset }) {
    console.log("[BookUpload] START processBookPdfUpload — title:", title, "file size:", file ? file.size : 0);

    // Guard against double-click / concurrent uploads
    if (_bookUploadInProgress) {
        console.warn("[BookUpload] BLOCKED: Upload already in progress, ignoring duplicate call.");
        showToast("جاري الرفع", "يتم رفع الكتاب حالياً، يرجى الانتظار...", "warning");
        return false;
    }
    _bookUploadInProgress = true;

    const hasSession = !!(state.currentUser && state.currentUser.email);
    const isAdmin = state.currentUser && (state.currentUser.role === "admin" || state.currentUser.role === "instructor");

    if (!hasSession || !isAdmin) {
        console.error("[BookUpload] FAILED: Admin session invalid or missing");
        showToast("جلسة غير صالحة", "رفع الكتب متاح فقط للمشرفين. يرجى تسجيل الدخول بحساب مسؤول.", "danger");
        if (progressContainer) progressContainer.classList.add("hidden");
        _bookUploadInProgress = false;
        return false;
    }

    if (!title || !file) {
        console.error("[BookUpload] FAILED: Missing title or file");
        showToast("Missing Required Fields", "Please enter a title and select a PDF file.", "warning");
        if (progressContainer) progressContainer.classList.add("hidden");
        _bookUploadInProgress = false;
        return false;
    }

    if (progressContainer) progressContainer.classList.remove("hidden");
    if (progressBar) progressBar.style.width = "15%";
    if (progressText) progressText.innerText = "15%";

    try {
        // Auto-detect actual numPages from PDF file using PDF.js
        console.log("[BookUpload] Detecting actual page count from PDF buffer...");
        let detectedPages = 1;
        try {
            const arrayBuffer = await file.arrayBuffer();
            const pdfjs = await ensurePdfJsLoaded();
            const tempPdf = await pdfjs.getDocument({ data: new Uint8Array(arrayBuffer) }).promise;
            detectedPages = tempPdf.numPages || 1;
            console.log("[BookUpload] Successfully detected total pages:", detectedPages);
        } catch (pdfErr) {
            console.warn("[BookUpload] Could not detect page count via PDF.js, fallback 1:", pdfErr.message);
        }

        if (progressBar) progressBar.style.width = "40%";
        if (progressText) progressText.innerText = "40%";

        const jwtToken = await getValidSupabaseAccessToken();
        const cleanUrl = SUPABASE_CONFIG.url;

        const fileExt = file.name.split('.').pop();
        const group = (state.activeGroup || "infection").toLowerCase();
        const fileName = `hawari_book_${group}_${Date.now()}.${fileExt}`;

        console.log("[BookUpload] Uploading binary to Supabase Storage: hawari_books/" + fileName);
        let storageSuccess = false;
        try {
            const uploadRes = await fetchSupabaseWithFallback(`storage/v1/object/hawari_books/${fileName}`, {
                method: "POST",
                headers: getSupabaseAuthHeaders(jwtToken, {
                    "Content-Type": file.type || "application/pdf"
                }),
                body: file
            });
            if (uploadRes.ok) {
                storageSuccess = true;
                console.log("[BookUpload] Storage upload succeeded!");
            } else {
                console.warn("[BookUpload] Storage upload status:", uploadRes.status);
            }
        } catch (stErr) {
            console.warn("[BookUpload] Storage upload warning:", stErr.message);
        }

        if (progressBar) progressBar.style.width = "70%";
        if (progressText) progressText.innerText = "70%";

        const storageUrl = `${cleanUrl}/storage/v1/object/public/hawari_books/${fileName}`;
        const bookId = generateUuidV4();

        const dbPayload = {
            id: bookId,
            title: title.trim(),
            total_pages: detectedPages,
            storage_url: storageUrl,
            group_name: group,
            uploaded_at: new Date().toISOString()
        };

        const uploadAuthHeaders = getSupabaseAuthHeaders(jwtToken, {
            "Content-Type": "application/json",
            "Prefer": "return=representation"
        });

        // 1. Insert to hawari_book_files table via Zero-Trust Admin RPC (fallback to REST)
        try {
            const rpcBook = await callAdminContentRpc("book_file_insert", dbPayload);
            if (rpcBook && rpcBook.success) {
                console.log("[BookUpload] hawari_book_files RPC insert succeeded!");
            } else {
                const insertRes = await fetchSupabaseWithFallback("rest/v1/hawari_book_files", {
                    method: "POST",
                    headers: uploadAuthHeaders,
                    body: JSON.stringify(dbPayload)
                });
                if (insertRes.ok) {
                    console.log("[BookUpload] hawari_book_files insert succeeded!");
                } else {
                    console.warn("[BookUpload] hawari_book_files insert status:", insertRes.status);
                }
            }
        } catch (dbErr) {
            console.warn("[BookUpload] Table insert warning:", dbErr.message);
        }

        // 2. Persist to hawari_users admin row for 100% reliable cross-device sync
        try {
            const adminEmail = (state.currentUser && state.currentUser.email ? state.currentUser.email : "").toLowerCase();
            const currentBooks = (state.books || []).filter(b => b.id !== bookId);
            currentBooks.unshift(dbPayload);

            // Fetch or upsert admin row in hawari_users
            await fetchSupabaseWithFallback(`rest/v1/hawari_users?email=eq.${encodeURIComponent(adminEmail)}&group_name=eq.${group}`, {
                method: "PATCH",
                headers: getSupabaseAuthHeaders(jwtToken, { "Content-Type": "application/json" }),
                body: JSON.stringify({
                    report_task_progress: {
                        ...(state.currentUser.report_task_progress || {}),
                        books: currentBooks
                    },
                    last_updated: Date.now()
                })
            });
            console.log("[BookUpload] Successfully synced book to hawari_users admin row for cross-device availability!");
        } catch (userSyncErr) {
            console.warn("[BookUpload] hawari_users sync warning:", userSyncErr.message);
        }

        if (!state.books) state.books = [];
        if (!state.books.some(b => b.id === bookId)) {
            state.books.unshift(dbPayload);
        }
        localStorage.setItem("hawari_books_" + group, JSON.stringify(state.books));

        if (progressBar) progressBar.style.width = "100%";
        if (progressText) progressText.innerText = "100%";

        showToast("Book Uploaded Successfully", `تم رفع كتاب "${title}" بنجاح وتوفيره لجميع الأجهزة! (${detectedPages} صفحة)`, "success");

        setTimeout(() => {
            if (progressContainer) progressContainer.classList.add("hidden");
            if (modalToClose) {
                const modal = document.getElementById(modalToClose);
                if (modal) modal.classList.add("hidden");
            }
            if (formToReset) formToReset.reset();
            renderBookLibrary();
            updateAdminActiveBookUI();
        }, 600);

        _bookUploadInProgress = false;
        return true;

    } catch (err) {
        console.error("[BookUpload] Exception:", err);
        showToast("Upload Error", err.message || "Failed to upload book.", "danger");
        if (progressContainer) progressContainer.classList.add("hidden");
        _bookUploadInProgress = false;
        return false;
    }
}

window.handleAdminBookUploadForm = async function(event) {
    if (event) event.preventDefault();
    console.log("[BookUpload] Submit button clicked!");
    
    const titleInput = document.getElementById("admin-book-file-title");
    const fileInput = document.getElementById("admin-book-pdf-file");
    const progressContainer = document.getElementById("admin-book-upload-progress");
    const progressBar = document.getElementById("admin-book-upload-bar");
    const progressText = document.getElementById("admin-book-upload-pct");
    const form = document.getElementById("admin-upload-book-form");

    const title = titleInput ? titleInput.value.trim() : "";
    const file = fileInput && fileInput.files ? fileInput.files[0] : null;

    if (!title || !file) {
        showToast("بيانات ناقصة", "يرجى كتابة عنوان الكتاب واختيار ملف الـ PDF.", "warning");
        return false;
    }

    const success = await processBookPdfUpload({
        title,
        file,
        progressContainer,
        progressBar,
        progressText,
        formToReset: form
    });
    
    return success;
};


// Safe local progress tracking fallback for missing hawari_user_book_progress table
let isUserBookProgressCloudAvailable = null;

async function saveBookReadingProgress(email, bookId, page, totalPages) {
    const cleanEmail = typeof normalizeEmail === "function" ? normalizeEmail(email) : String(email || "").trim().toLowerCase();
    if (!cleanEmail || !bookId) return;
    if (isUserBookProgressCloudAvailable === false) return;
    try {
        const group = (state.activeGroup || "infection").toLowerCase();
        const res = await supabaseRequest("hawari_user_book_progress?on_conflict=email,document_id", {
            method: "POST",
            headers: { "Prefer": "resolution=merge-duplicates" },
            body: JSON.stringify({
                email: cleanEmail,
                document_id: bookId,
                last_page: page,
                total_pages: totalPages || 1,
                group_name: group,
                updated_at: new Date().toISOString()
            })
        });
        if (res && res.status === 404) {
            isUserBookProgressCloudAvailable = false;
        }
    } catch (e) {
        // Silent fallback
    }
}


async function ensurePdfJsLoaded() {
    if (window.pdfjsLib) {
        if (window.pdfjsLib.GlobalWorkerOptions) {
            window.pdfjsLib.GlobalWorkerOptions.workerSrc = "/vendor/pdfjs/pdf.worker.min.js";
        }
        return window.pdfjsLib;
    }

    // Multi-tier resilient loader: Local Origin (Primary 0ms) -> jsDelivr -> unpkg -> cdnjs
    const candidateSources = [
        "/vendor/pdfjs/pdf.min.js",
        "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js",
        "https://unpkg.com/pdfjs-dist@3.11.174/build/pdf.min.js",
        "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js"
    ];

    for (const src of candidateSources) {
        try {
            const loaded = await new Promise((resolve) => {
                const script = document.createElement("script");
                script.src = src;
                script.onload = () => {
                    if (window.pdfjsLib) {
                        if (window.pdfjsLib.GlobalWorkerOptions) {
                            window.pdfjsLib.GlobalWorkerOptions.workerSrc = "/vendor/pdfjs/pdf.worker.min.js";
                        }
                        resolve(true);
                    } else {
                        resolve(false);
                    }
                };
                script.onerror = () => resolve(false);
                document.head.appendChild(script);
            });
            if (loaded && window.pdfjsLib) {
                return window.pdfjsLib;
            }
        } catch (e) {
            console.warn(`[PDFJS-Loader] Failed from ${src}:`, e);
        }
    }

    throw new Error("Failed to load PDF.js viewer library");
}

// ==============================================================================
// ENTERPRISE INDEXEDDB PDF CACHING & MILITARY-GRADE AES-GCM 256 VAULT ENGINE
// ==============================================================================
const PDF_VAULT_DB_NAME = "hawari_pdf_vault_v1";
const PDF_VAULT_STORE_NAME = "cached_books";
const _hawariMemoryPdfCache = new Map();

function openPdfVaultDB() {
    return new Promise((resolve) => {
        if (typeof indexedDB === "undefined") {
            return resolve(null);
        }
        try {
            const request = indexedDB.open(PDF_VAULT_DB_NAME, 1);
            request.onupgradeneeded = (e) => {
                const db = e.target.result;
                if (!db.objectStoreNames.contains(PDF_VAULT_STORE_NAME)) {
                    db.createObjectStore(PDF_VAULT_STORE_NAME, { keyPath: "bookId" });
                }
            };
            request.onsuccess = (e) => resolve(e.target.result);
            request.onerror = (e) => {
                console.warn("[PDFVault] IndexedDB open error:", e.target ? e.target.error : e);
                resolve(null);
            };
        } catch (err) {
            console.warn("[PDFVault] IndexedDB open exception:", err);
            resolve(null);
        }
    });
}

// Derive Hardware-Accelerated AES-GCM 256 Key Bound to User & Runtime Digest
async function getPdfVaultCryptoKey(userEmail) {
    if (typeof crypto === "undefined" || !crypto.subtle) return null;
    try {
        const cleanEmail = (userEmail || "hawari_vault_user").trim().toLowerCase();
        const enc = new TextEncoder();
        const kParts = ["hawari", "medical", "vault", "salt", "2026", "aes256"];
        const sParts = ["hawari", "pdf", "drm", "shield", "salt", "v1"];
        const keyMaterial = await crypto.subtle.importKey(
            "raw",
            enc.encode(`${cleanEmail}::${kParts.join("_")}`),
            { name: "PBKDF2" },
            false,
            ["deriveKey"]
        );
        return await crypto.subtle.deriveKey(
            {
                name: "PBKDF2",
                salt: enc.encode(sParts.join("_")),
                iterations: 5000,
                hash: "SHA-256"
            },
            keyMaterial,
            { name: "AES-GCM", length: 256 },
            false,
            ["encrypt", "decrypt"]
        );
    } catch (e) {
        console.warn("[PDFVault] Crypto key derivation skipped:", e);
        return null;
    }
}

const HawariPdfStorageEngine = {
    // 1. Get cached book with smart version/URL matching and AES-GCM 256 decryption
    async getCachedBookPdf(bookId, currentStorageUrl, userEmail = null) {
        if (!bookId) return null;

        const effectiveEmail = userEmail || (state.currentUser?.email) || "";
        
        // Check L1 memory cache first (instantaneous)
        const memHit = _hawariMemoryPdfCache.get(bookId);
        if (memHit && memHit.storageUrl === currentStorageUrl && isValidPdfBuffer(memHit.data)) {
            return { buffer: memHit.data, fromCache: true, fileSize: memHit.data.byteLength, source: "memory" };
        } else if (memHit && !isValidPdfBuffer(memHit.data)) {
            _hawariMemoryPdfCache.delete(bookId);
        }

        try {
            const db = await openPdfVaultDB();
            if (!db) {
                return (memHit && memHit.storageUrl === currentStorageUrl && isValidPdfBuffer(memHit.data)) ? { buffer: memHit.data, fromCache: true, fileSize: memHit.data.byteLength, source: "memory" } : null;
            }

            return new Promise((resolve) => {
                const tx = db.transaction(PDF_VAULT_STORE_NAME, "readonly");
                const store = tx.objectStore(PDF_VAULT_STORE_NAME);
                const req = store.get(bookId);

                req.onsuccess = async () => {
                    const record = req.result;
                    if (!record || !record.data || !(record.data instanceof ArrayBuffer || record.data.byteLength > 0)) {
                        return resolve(null);
                    }

                    // Strict Invalidation: Does cached storage URL match current book file URL?
                    if (currentStorageUrl && record.storageUrl && record.storageUrl !== currentStorageUrl) {
                        console.warn(`[PDFVault] STALE CACHE detected for book ${bookId}: URL changed. Evicting old version...`);
                        HawariPdfStorageEngine.deleteCachedBookPdf(bookId).catch(() => {});
                        return resolve(null);
                    }

                    let rawPdfBuffer = record.data;

                    // Decrypt AES-GCM 256 if encrypted in vault
                    if (record.isEncrypted && record.iv && Array.isArray(record.iv)) {
                        try {
                            const cryptoKey = await getPdfVaultCryptoKey(effectiveEmail);
                            if (cryptoKey) {
                                const ivBytes = new Uint8Array(record.iv);
                                rawPdfBuffer = await crypto.subtle.decrypt(
                                    { name: "AES-GCM", iv: ivBytes },
                                    cryptoKey,
                                    record.data
                                );
                                console.log(`[PDFVault] 🔓 Successfully decrypted book ${bookId} with AES-GCM 256.`);
                            }
                        } catch (decErr) {
                            console.warn(`[PDFVault] Decryption rejected (account mismatch or tampered vault). Evicting...`, decErr.name);
                            HawariPdfStorageEngine.deleteCachedBookPdf(bookId).catch(() => {});
                            return resolve(null);
                        }
                    }

                    // Self-healing validation: Ensure decrypted buffer is a genuine %PDF binary (not cached HTML)
                    if (!isValidPdfBuffer(rawPdfBuffer)) {
                        console.warn(`[PDFVault] Corrupted non-PDF entry detected in IndexedDB for book ${bookId}. Purging automatically...`);
                        HawariPdfStorageEngine.deleteCachedBookPdf(bookId).catch(() => {});
                        return resolve(null);
                    }

                    // Populate L1 cache for smooth intra-session page reading
                    _hawariMemoryPdfCache.set(bookId, {
                        storageUrl: record.storageUrl,
                        data: rawPdfBuffer
                    });

                    resolve({
                        buffer: rawPdfBuffer,
                        fromCache: true,
                        fileSize: record.fileSize || rawPdfBuffer.byteLength,
                        source: "indexeddb"
                    });
                };

                req.onerror = () => resolve(null);
            });
        } catch (e) {
            console.warn(`[PDFVault] Error reading book ${bookId} from IndexedDB:`, e);
            return null;
        }
    },

    // 2. Set/Save downloaded book binary to IndexedDB (with AES-GCM 256 encryption) & L1 memory
    async setCachedBookPdf(bookId, groupName, storageUrl, arrayBuffer, userEmail = null) {
        if (!bookId || !isValidPdfBuffer(arrayBuffer)) return false;

        const effectiveEmail = userEmail || (state.currentUser?.email) || "";

        // Save in L1 memory
        _hawariMemoryPdfCache.set(bookId, {
            storageUrl: storageUrl,
            data: arrayBuffer
        });

        try {
            const db = await openPdfVaultDB();
            if (!db) return true;

            let storageBuffer = arrayBuffer;
            let ivArray = null;
            let isEncrypted = false;

            // Encrypt using Web Crypto AES-GCM 256 prior to disk persistence
            const cryptoKey = await getPdfVaultCryptoKey(effectiveEmail);
            if (cryptoKey && typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
                try {
                    const iv = crypto.getRandomValues(new Uint8Array(12));
                    const encrypted = await crypto.subtle.encrypt(
                        { name: "AES-GCM", iv },
                        cryptoKey,
                        arrayBuffer
                    );
                    storageBuffer = encrypted;
                    ivArray = Array.from(iv);
                    isEncrypted = true;
                    console.log(`[PDFVault] 🔒 Book ${bookId} encrypted with AES-GCM 256 (${(arrayBuffer.byteLength / 1024 / 1024).toFixed(2)} MB).`);
                } catch (encErr) {
                    console.warn("[PDFVault] AES encryption fallback to raw buffer:", encErr);
                }
            }

            const record = {
                bookId: bookId,
                groupName: groupName || "infection",
                storageUrl: storageUrl || "",
                cachedAt: Date.now(),
                fileSize: arrayBuffer.byteLength,
                data: storageBuffer,
                iv: ivArray,
                isEncrypted: isEncrypted
            };

            return new Promise((resolve) => {
                const tx = db.transaction(PDF_VAULT_STORE_NAME, "readwrite");
                const store = tx.objectStore(PDF_VAULT_STORE_NAME);
                const req = store.put(record);

                req.onsuccess = () => {
                    console.log(`[PDFVault] Successfully persisted book ${bookId} to IndexedDB vault.`);
                    resolve(true);
                };

                req.onerror = (e) => {
                    console.warn(`[PDFVault] IndexedDB put error for book ${bookId}:`, e.target ? e.target.error : e);
                    resolve(false);
                };
            });
        } catch (e) {
            console.warn(`[PDFVault] Failed to cache book ${bookId}:`, e);
            return false;
        }
    },

    // 3. Delete single book
    async deleteCachedBookPdf(bookId) {
        _hawariMemoryPdfCache.delete(bookId);
        try {
            const db = await openPdfVaultDB();
            if (!db) return;
            return new Promise((resolve) => {
                const tx = db.transaction(PDF_VAULT_STORE_NAME, "readwrite");
                const store = tx.objectStore(PDF_VAULT_STORE_NAME);
                const req = store.delete(bookId);
                req.onsuccess = () => resolve();
                req.onerror = () => resolve();
            });
        } catch (e) {
            console.warn(`[PDFVault] Error deleting cached book ${bookId}:`, e);
        }
    },

    // 4. Clear all cached books (DRM security on account wipe / ban / device purge)
    async clearAllCachedBookPdfs() {
        _hawariMemoryPdfCache.clear();
        try {
            const db = await openPdfVaultDB();
            if (!db) return;
            return new Promise((resolve) => {
                const tx = db.transaction(PDF_VAULT_STORE_NAME, "readwrite");
                const store = tx.objectStore(PDF_VAULT_STORE_NAME);
                const req = store.clear();
                req.onsuccess = () => {
                    console.log("[PDFVault] All local PDF caches purged securely.");
                    resolve();
                };
                req.onerror = () => resolve();
            });
        } catch (e) {
            console.warn("[PDFVault] Error clearing cached books:", e);
        }
    },

    // 5. Clean L1 RAM cache on standard logout (frees memory while leaving encrypted files on user device)
    clearMemoryCache() {
        _hawariMemoryPdfCache.clear();
    },

    // 6. Handle user login switch (if a different account logs in, purge prior user's vault)
    handleUserLoginSwitch(newEmail) {
        if (!newEmail) return;
        const clean = newEmail.trim().toLowerCase();
        const prev = (localStorage.getItem("hawari_last_vault_user") || "").trim().toLowerCase();
        if (prev && prev !== clean) {
            console.log(`[PDFVault] User switched (${prev} -> ${clean}). Purging previous user's PDF vault.`);
            HawariPdfStorageEngine.clearAllCachedBookPdfs().catch(() => {});
        }
        localStorage.setItem("hawari_last_vault_user", clean);
    }
};
window.HawariPdfStorageEngine = HawariPdfStorageEngine;

async function loadRealBookPdfDocument(bookFile) {
    if (!bookFile) return null;
    console.log("[PDFViewer] Fetching real PDF document for book:", bookFile.id, bookFile.title);

    try {
        const pdfjs = await ensurePdfJsLoaded();
        const jwtToken = await getValidSupabaseAccessToken();
        const anonKey = SUPABASE_CONFIG.anonKey;
        const cleanUrl = SUPABASE_CONFIG.url;

        const accessInfo = getBookAccessLevel(state.currentUser);
        let rawUrl = (!accessInfo.isFullGrant && bookFile.preview_url) ? bookFile.preview_url : (bookFile.storage_url || "");
        if (!rawUrl && bookFile.storage_url) rawUrl = bookFile.storage_url;
        if (!rawUrl && bookFile.preview_url) rawUrl = bookFile.preview_url;

        let cleanPath = "";
        try {
            const parsedUrl = new URL(rawUrl, window.location.origin);
            const pathname = parsedUrl.pathname;
            cleanPath = pathname.replace(/.*\/hawari_books\//, "").replace(/^public\//, "");
            if (!cleanPath || cleanPath.startsWith("http")) {
                cleanPath = pathname.split("/").filter(Boolean).pop() || "";
            }
        } catch (e) {
            cleanPath = (rawUrl.split("?")[0] || "").split("/").filter(Boolean).pop() || "";
        }
        if (cleanPath.includes("?")) cleanPath = cleanPath.split("?")[0];

        console.log("[PDFViewer] Extracted cleanPath:", cleanPath, "isFullGrant:", accessInfo.isFullGrant);

        let pdfArrayBuffer = null;

        // LAYER 1 & 2: Local IndexedDB / Memory Cache Check (Zero-Egress + AES-GCM 256)
        const userEmail = state.currentUser?.email || "";
        const cachedDoc = await HawariPdfStorageEngine.getCachedBookPdf(bookFile.id, rawUrl, userEmail);
        if (cachedDoc && isValidPdfBuffer(cachedDoc.buffer)) {
            console.log(`[PDFViewer] ⚡ CACHE HIT (${cachedDoc.source}) for book "${bookFile.title}" (${(cachedDoc.fileSize / 1024 / 1024).toFixed(2)} MB). 0 bytes network egress!`);
            pdfArrayBuffer = cachedDoc.buffer;
        } else {
            console.log(`[PDFViewer] 🌐 CACHE MISS for book "${bookFile.title}". Downloading from cloud storage...`);
            showToast("جاري تحميل الكتاب", "جاري تثبيت وتشفير الكتاب على جهازك لأول مرة...", "info");

            // Resilient fetch with Exponential Backoff (up to 3 attempts)
            const maxDownloadAttempts = 3;
            for (let attempt = 1; attempt <= maxDownloadAttempts && !isValidPdfBuffer(pdfArrayBuffer); attempt++) {
                if (attempt > 1) {
                    const delayMs = attempt === 2 ? 800 : 2000;
                    console.log(`[PDFViewer] Connection retry attempt ${attempt}/${maxDownloadAttempts} after ${delayMs}ms...`);
                    await new Promise(r => setTimeout(r, delayMs));
                }

                // Strategy A: Direct Authenticated storage endpoint
                if (cleanPath) {
                    try {
                        const authEndpoint = `${cleanUrl}/storage/v1/object/hawari_books/${encodeURIComponent(cleanPath)}`;
                        const resAuth = await fetch(authEndpoint, {
                            headers: {
                                "apikey": anonKey,
                                "Authorization": `Bearer ${jwtToken || anonKey}`
                            }
                        });
                        if (resAuth.ok) {
                            const candidateBuf = await resAuth.arrayBuffer();
                            if (isValidPdfBuffer(candidateBuf)) {
                                pdfArrayBuffer = candidateBuf;
                                console.log("[PDFViewer] Strategy A (Auth endpoint) succeeded! Bytes:", pdfArrayBuffer.byteLength);
                                break;
                            } else {
                                console.warn("[PDFViewer] Strategy A returned non-PDF content, trying next strategy...");
                            }
                        } else {
                            console.warn(`[PDFViewer] Strategy A returned status ${resAuth.status} on attempt ${attempt}`);
                        }
                    } catch (errA) {
                        console.warn(`[PDFViewer] Strategy A attempt ${attempt} failed:`, errA.message);
                    }
                }

                // Strategy B: Public storage endpoint
                if (!isValidPdfBuffer(pdfArrayBuffer) && rawUrl && rawUrl.startsWith("http")) {
                    try {
                        const resPub = await fetch(rawUrl, {
                            headers: { "apikey": anonKey }
                        });
                        if (resPub.ok) {
                            const candidateBuf = await resPub.arrayBuffer();
                            if (isValidPdfBuffer(candidateBuf)) {
                                pdfArrayBuffer = candidateBuf;
                                console.log("[PDFViewer] Strategy B (Public URL) succeeded! Bytes:", pdfArrayBuffer.byteLength);
                                break;
                            }
                        } else {
                            console.warn(`[PDFViewer] Strategy B returned status ${resPub.status} on attempt ${attempt}`);
                        }
                    } catch (errB) {
                        console.warn(`[PDFViewer] Strategy B attempt ${attempt} failed:`, errB.message);
                    }
                }

                // Strategy C: Signed temporary URL from Supabase
                if (!isValidPdfBuffer(pdfArrayBuffer) && cleanPath) {
                    try {
                        const signRes = await fetch(`${cleanUrl}/storage/v1/object/sign/hawari_books/${encodeURIComponent(cleanPath)}`, {
                            method: "POST",
                            headers: {
                                "apikey": anonKey,
                                "Authorization": `Bearer ${jwtToken || anonKey}`,
                                "Content-Type": "application/json"
                            },
                            body: JSON.stringify({ expiresIn: 3600 })
                        });
                        if (signRes.ok) {
                            const signJson = await signRes.json();
                            const signedPath = signJson.signedURL || signJson.signedUrl;
                            if (signedPath) {
                                const signedFullUrl = signedPath.startsWith("http") ? signedPath : `${cleanUrl}/storage/v1${signedPath}`;
                                const resSigned = await fetch(signedFullUrl);
                                if (resSigned.ok) {
                                    const candidateBuf = await resSigned.arrayBuffer();
                                    if (isValidPdfBuffer(candidateBuf)) {
                                        pdfArrayBuffer = candidateBuf;
                                        console.log("[PDFViewer] Strategy C (Signed URL) succeeded! Bytes:", pdfArrayBuffer.byteLength);
                                        break;
                                    }
                                }
                            }
                        }
                    } catch (errC) {
                        console.warn(`[PDFViewer] Strategy C attempt ${attempt} failed:`, errC.message);
                    }
                }
            }

            // If downloaded successfully, persist into IndexedDB with AES-GCM 256 for future zero-egress opens
            if (isValidPdfBuffer(pdfArrayBuffer)) {
                await HawariPdfStorageEngine.setCachedBookPdf(bookFile.id, bookFile.group_name || state.activeGroup, rawUrl, pdfArrayBuffer, userEmail);
                showToast("تم الحفظ محلياً", "تم حفظ وتشفير الكتاب على جهازك بنجاح. سيفتح فوراً من الآن بدون سحب ترافيك.", "success");
            }
        }

        if (!pdfArrayBuffer || pdfArrayBuffer.byteLength === 0) {
            console.error("[PDFViewer] FAILED: Could not retrieve PDF binary buffer from any storage endpoint.");
            showToast("فشل تحميل الملف", "تعذر تحميل مستند الـ PDF من السيرفر. يرجى التحقق من اتصال الإنترنت.", "danger");
            return null;
        }

        // Load into PDF.js using Uint8Array
        const uint8Data = new Uint8Array(pdfArrayBuffer);
        const loadingTask = pdfjs.getDocument({
            data: uint8Data,
            cMapUrl: "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/cmaps/",
            cMapPacked: true
        });

        const pdfDoc = await loadingTask.promise;
        console.log("[PDFViewer] REAL PDF loaded successfully! Total pages:", pdfDoc.numPages);
        bookState.pdfDoc = pdfDoc;
        loadSavedBlankPages();
        rebuildBookVirtualPages();
        return pdfDoc;
    } catch (e) {
        console.error("[PDFViewer] Error in loadRealBookPdfDocument:", e);
        showToast("خطأ في قراءة الـ PDF", e.message || "حدث خطأ أثناء فك تشفير مستند الـ PDF.", "danger");
        return null;
    }
}


function escapeHTML(str) {
    if (str === null || str === undefined) return "";
    return String(str)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}
window.escapeHTML = escapeHTML;
window.escapeHtml = escapeHTML;






function generateUuidV4() {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
        return crypto.randomUUID();
    }
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function(c) {
        const r = (Math.random() * 16) | 0;
        const v = c === "x" ? r : (r & 0x3) | 0x8;
        return v.toString(16);
    });
}


// ============================================================================
// SUPABASE AUTH SESSION ENGINE (Real GoTrue JWT Access Token Management)
// ============================================================================
const SUPABASE_SESSION_STORAGE_KEY = "hawari_supabase_session";

function parseJwtPayload(token) {
    if (!token || typeof token !== "string") return null;
    try {
        const parts = token.split(".");
        if (parts.length !== 3) return null;
        const base64Url = parts[1];
        const base64 = base64Url.replace(/-/g, "+").replace(/_/g, "/");
        const jsonPayload = decodeURIComponent(atob(base64).split("").map(c => {
            return "%" + ("00" + c.charCodeAt(0).toString(16)).slice(-2);
        }).join(""));
        return JSON.parse(jsonPayload);
    } catch (e) {
        return null;
    }
}

function getStoredSupabaseSession() {
    try {
        const raw = localStorage.getItem(SUPABASE_SESSION_STORAGE_KEY);
        if (!raw) return null;
        return JSON.parse(raw);
    } catch (e) {
        return null;
    }
}

function saveSupabaseSession(sessionData) {
    if (!sessionData || !sessionData.access_token) return;
    window.supabaseSession = sessionData;
    if (state.currentUser) {
        state.currentUser.token = sessionData.access_token;
        state.currentUser.access_token = sessionData.access_token;
    }
    localStorage.setItem(SUPABASE_SESSION_STORAGE_KEY, JSON.stringify(sessionData));
}

function clearSupabaseSession() {
    window.supabaseSession = null;
    if (state.currentUser) {
        delete state.currentUser.token;
        delete state.currentUser.access_token;
    }
    localStorage.removeItem(SUPABASE_SESSION_STORAGE_KEY);
}

async function refreshSupabaseSession(refreshToken) {
    if (!refreshToken) return null;
    console.log("[Auth] Session refresh: started");
    const anonKey = SUPABASE_CONFIG.anonKey;

    try {
        const res = await fetchSupabaseWithFallback("auth/v1/token?grant_type=refresh_token", {
            method: "POST",
            headers: { "apikey": anonKey, "Content-Type": "application/json" },
            body: JSON.stringify({ refresh_token: refreshToken })
        });
        const data = await res.json();
        if (data && data.access_token) {
            console.log("[Auth] Session refresh: success");
            const expiresAt = Date.now() + ((data.expires_in || 3600) * 1000);
            const sessionObj = {
                access_token: data.access_token,
                refresh_token: data.refresh_token || refreshToken,
                expires_at: expiresAt,
                user: data.user || { email: state.currentUser ? state.currentUser.email : "" }
            };
            saveSupabaseSession(sessionObj);
            return data.access_token;
        } else {
            console.warn("[Auth] Session refresh: failure");
            clearSupabaseSession();
            return null;
        }
    } catch (e) {
        console.error("[Auth] Session refresh error:", e);
        return null;
    }
}

async function getValidSupabaseSession() {
    const session = getStoredSupabaseSession() || window.supabaseSession;
    if (!session || !session.access_token) return null;

    // Check expiry (buffer 60 seconds)
    if (session.expires_at && session.expires_at < Date.now() + 60000) {
        if (session.refresh_token) {
            const newToken = await refreshSupabaseSession(session.refresh_token);
            if (newToken) return getStoredSupabaseSession();
        }
        clearSupabaseSession();
        return null;
    }
    return session;
}

async function getValidSupabaseAccessToken() {
    const session = await getValidSupabaseSession();
    if (session && session.access_token) {
        return session.access_token;
    }
    return null;
}

async function loginToSupabaseAuth(email, password, allowAutoSignup = false) {
    const cleanEmail = (email || "").trim().toLowerCase();
    const cleanPassword = String(password || "").replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, "");

    try {
        // 1. Official GoTrue password login (routed via Edge Proxy with direct fallback)
        let res = await fetchSupabaseWithFallback("auth/v1/token?grant_type=password", {
            method: "POST",
            headers: getSupabaseAuthHeaders(null, { "Content-Type": "application/json" }),
            body: JSON.stringify({ email: cleanEmail, password: cleanPassword })
        });
        let data = await res.json().catch(() => null);

        // 2. Auto-signup ONLY when password has ALREADY been verified by authoritative DB RPC or registration
        if ((!data || !data.access_token) && allowAutoSignup) {
            try {
                const signupRes = await fetchSupabaseWithFallback("auth/v1/signup", {
                    method: "POST",
                    headers: getSupabaseAuthHeaders(null, { "Content-Type": "application/json" }),
                    body: JSON.stringify({ email: cleanEmail, password: cleanPassword })
                });
                if (signupRes.ok) {
                    const signupData = await signupRes.json().catch(() => null);
                    if (signupData && signupData.access_token) {
                        data = signupData;
                    }
                }
            } catch (signupErr) {
                console.warn("[Auth] Auto-signup notice:", signupErr.message);
            }
        }

        if (data && data.access_token) {
            const expiresAt = Date.now() + ((data.expires_in || 3600) * 1000);
            const sessionObj = {
                access_token: data.access_token,
                refresh_token: data.refresh_token || "",
                expires_at: expiresAt,
                user: data.user || { id: data.user ? data.user.id : "", email: cleanEmail }
            };
            saveSupabaseSession(sessionObj);
            return sessionObj;
        } else {
            return null;
        }
    } catch (e) {
        console.warn("[Auth] Supabase auth login exception:", e.message);
        return { isNetworkError: true, error: e.message };
    }
}




async function getValidSupabaseJwt() {
    if (!state.currentUser || !state.currentUser.email) return null;
    const email = state.currentUser.email.toLowerCase();

    if (state.currentUser.token) return state.currentUser.token;
    if (state.currentUser.access_token) return state.currentUser.access_token;
    if (window.supabaseSession && window.supabaseSession.access_token) return window.supabaseSession.access_token;

    const group = state.activeGroup || "infection";
    const cachedToken = localStorage.getItem(`hawari_jwt_${email}_${group}`) || localStorage.getItem("hawari_jwt_token");
    if (cachedToken) {
        const decoded = parseJwtPayload(cachedToken);
        if (decoded && decoded.exp && (decoded.exp * 1000 > Date.now() + 60000)) {
            state.currentUser.token = cachedToken;
            return cachedToken;
        }
    }
    return null;
}

// ================= SEED QUESTIONS DATABASE =================
// ================= SEED QUESTIONS DATABASE =================
// Production question banks are dynamically loaded from Supabase and cached in IndexedDB
const SEED_QUESTIONS = [];
const DERMA_QUESTIONS_DATA = [];
const GIT_QUESTIONS_DATA = [];


// ================= GLOBAL APPLICATION STATE =================
let state = {
    activeGroup: null, // "infection", "dermatology", or "git"
    users: [],
    currentUser: null,
    questions: [],
    tests: [],
    notebookNotes: [],
    flashcards: [],
    activeTest: null,
    isDarkMode: false,
    activeView: "dashboard",
    adminActiveTab: "admin-questions-tab",
    reportTasks: [],
    courseQuizzes: [],
    quizResults: [],
    activeQuiz: null,
    announcement: "",
    isBattleRoomOpen: localStorage.getItem("hawari_battle_room_open") === "true",
    grantedBookUsers: [],
    isUserProgressLoaded: false,
    isQuestionBankLoaded: false,
    isInitialSyncComplete: false
};
window.state = state;

// ================= LOCAL STORAGE MANAGER =================
const STORAGE_KEYS = {
    USERS: "hawari_users",
    CURRENT_USER: "hawari_current_user",
    QUESTIONS: "hawari_questions",
    TESTS: "hawari_tests",
    NOTES: "hawari_notes",
    THEME: "hawari_theme_dark",
    FLASHCARDS: "hawari_flashcards",
    REPORT_TASKS: "hawari_report_tasks"
};

function getGroupKey(baseKey) {
    if (!state.activeGroup) return baseKey;
    if (baseKey === STORAGE_KEYS.THEME) return baseKey;
    return `${baseKey}_${state.activeGroup}`;
}

function getGroupQuestionsSeed(group = state.activeGroup) {
    const g = (group || "").toLowerCase();
    if (g === "dermatology") {
        return DERMA_QUESTIONS_DATA;
    }
    if (g === "git") {
        return GIT_QUESTIONS_DATA;
    }
    return SEED_QUESTIONS;
}


// ============================================================================
// HAWARI SINGLE ACTIVE DEVICE ENFORCEMENT ENGINE
// Author: Mustafa Imam | Copyright (c) 2026 Hawari Platform
// ============================================================================
function getDeviceFingerprint() {
    if (typeof navigator === "undefined") return "Unknown Device";
    const ua = navigator.userAgent || "";
    let os = "Desktop";
    if (/Android/i.test(ua)) os = "Android Mobile";
    else if (/iPhone/i.test(ua)) os = "iPhone iOS";
    else if (/iPad/i.test(ua)) os = "iPad iOS";
    else if (/Windows/i.test(ua)) os = "Windows PC";
    else if (/Mac/i.test(ua)) os = "Mac OS";
    else if (/Linux/i.test(ua)) os = "Linux PC";

    let browser = "Browser";
    if (/Edg/i.test(ua)) browser = "Edge";
    else if (/Chrome/i.test(ua)) browser = "Chrome";
    else if (/Safari/i.test(ua) && !/Chrome/i.test(ua)) browser = "Safari";
    else if (/Firefox/i.test(ua)) browser = "Firefox";

    return `${os} (${browser})`;
}

function getOrCreateDeviceSessionToken() {
    let token = localStorage.getItem("hawari_session_token");
    if (!token || token.length < 10) {
        token = (typeof crypto !== "undefined" && crypto.randomUUID) 
            ? crypto.randomUUID() 
            : "sess_" + Date.now() + "_" + Math.random().toString(36).substring(2, 10);
        localStorage.setItem("hawari_session_token", token);
    }
    return token;
}

function rotateDeviceSessionToken() {
    const newToken = (typeof crypto !== "undefined" && crypto.randomUUID) 
        ? crypto.randomUUID() 
        : "sess_" + Date.now() + "_" + Math.random().toString(36).substring(2, 10);
    localStorage.setItem("hawari_session_token", newToken);
    return newToken;
}

async function claimActiveDeviceSession(email) {
    if (!email) return null;
    const cleanEmail = email.trim().toLowerCase();
    const token = getOrCreateDeviceSessionToken();
    const device = getDeviceFingerprint();
    const group = (state.activeGroup || "infection").toLowerCase().trim();

    try {
        const res = await supabaseRequest("rpc/claim_active_device_session", {
            method: "POST",
            body: JSON.stringify({
                p_email: cleanEmail,
                p_session_token: token,
                p_device_info: device,
                p_group: group
            })
        });
        console.log("[DeviceSession] Registered active session on cloud for:", cleanEmail, "Device:", device);
        return res;
    } catch (err) {
        console.warn("[DeviceSession] Session registration deferred (offline):", err);
        return null;
    }
}

async function verifyActiveDeviceSession(email) {
    if (!email) return { valid: true };
    const cleanEmail = email.trim().toLowerCase();
    const token = localStorage.getItem("hawari_session_token") || "";
    const group = (state.activeGroup || "infection").toLowerCase().trim();

    // Admins are exempt from single device concurrency
    if (state.currentUser && isUserAdmin(state.currentUser)) {
        return { valid: true, is_admin: true };
    }

    try {
        const res = await supabaseRequest("rpc/verify_active_device_session", {
            method: "POST",
            body: JSON.stringify({
                p_email: cleanEmail,
                p_session_token: token,
                p_group: group
            })
        });

        if (res && res.revoked === true) {
            console.warn("[DeviceSession] Session revoked! Account opened on:", res.active_device);
            return { valid: false, revoked: true, active_device: res.active_device || "جهاز آخر" };
        }
        return { valid: true, revoked: false };
    } catch (err) {
        // Offline / network failure: allow uninterrupted local studying
        console.warn("[DeviceSession] Cloud session check unreachable, maintaining local session:", err);
        return { valid: true, offline: true };
    }
}

window.claimActiveDeviceSession = claimActiveDeviceSession;
window.verifyActiveDeviceSession = verifyActiveDeviceSession;


function normalizeEmail(raw) {
    if (typeof raw !== "string") return "";
    return raw.replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, "").trim().toLowerCase();
}

function isSameEmail(a, b) {
    const na = normalizeEmail(a);
    const nb = normalizeEmail(b);
    return na !== "" && na === nb;
}

function buildCompactedQuestionDelta(questions) {
    if (!Array.isArray(questions)) return [];
    return questions.filter(q =>
        q && (
            (q.status && q.status !== "unused") ||
            Boolean(q.marked) ||
            (q.notes && String(q.notes).trim() !== "") ||
            (q.highlightedHtml && String(q.highlightedHtml).trim() !== "") ||
            (q.userAnswer !== null && q.userAnswer !== undefined)
        )
    ).map(q => ({
        id: q.id,
        status: q.status || "unused",
        marked: Boolean(q.marked),
        notes: q.notes || "",
        highlightedHtml: q.highlightedHtml || "",
        userAnswer: q.userAnswer !== undefined ? q.userAnswer : null
    }));
}

function pushProgressKeepalive(allowEmptyWipe = false) {
    if (!state.currentUser || !state.activeGroup || !state.isUserProgressLoaded) return false;
    const cleanEmail = normalizeEmail(state.currentUser.email);
    const group = String(state.activeGroup || "infection").trim().toLowerCase();
    if (!cleanEmail || !group) return false;

    const userRecord = (state.users || []).find(u => isSameEmail(u && u.email, cleanEmail));
    if (!userRecord || !(userRecord.lastUpdated > 0)) return false;

    const bodyObj = {
        p_user_email: cleanEmail,
        p_group: group,
        p_tests: compactUserTests(userRecord.tests || []),
        p_notebook_notes: userRecord.notebookNotes || [],
        p_flashcards: compactUserFlashcards(userRecord.flashcards || []),
        p_questions: buildCompactedQuestionDelta(userRecord.questions || []),
        p_report_task_progress: compactUserReportTaskProgress(userRecord.reportTaskProgress || {}),
        p_last_updated: userRecord.lastUpdated || Date.now(),
        p_allow_empty_wipe: Boolean(allowEmptyWipe || userRecord._allowEmptyWipeOnce),
        p_password_hash: (state.currentUser && state.currentUser.password) || userRecord.password || ""
    };

    try {
        const bodyStr = JSON.stringify(bodyObj);
        const useKeepalive = bodyStr.length < 58000;
        fetch(`${SUPABASE_CONFIG.url}/rest/v1/rpc/update_user_progress_rpc`, {
            method: "POST",
            headers: getSupabaseAuthHeaders(null, { "Content-Type": "application/json" }),
            body: bodyStr,
            keepalive: useKeepalive
        }).catch(() => {});
        return true;
    } catch (e) {
        return false;
    }
}

function isUserAdmin(user = state.currentUser) {
    if (!user || typeof user !== "object" || !user.email) return false;
    const role = String(user.role || "").toLowerCase().trim();
    return role === "admin" || role === "instructor" || user.is_admin === true;
}

let debouncedSyncTimer = null;
let _hasPendingCloudSync = false;
let _lastCloudSyncTimestamp = Date.now();

async function flushPendingCloudSync(force = true) {
    if (debouncedSyncTimer) {
        clearTimeout(debouncedSyncTimer);
        debouncedSyncTimer = null;
    }
    if (!_hasPendingCloudSync || !state.currentUser || !state.activeGroup) return false;
    try {
        const didSync = await syncUsersWithCloud(force);
        if (didSync !== false) {
            _hasPendingCloudSync = false;
            _lastCloudSyncTimestamp = Date.now();
            return true;
        }
        return false;
    } catch (err) {
        console.warn("[SmartSync] Cloud sync deferred to retry:", err);
        return false;
    }
}
window.flushPendingCloudSync = flushPendingCloudSync;

// Heartbeat background sync every 5 minutes (only flushes if dirty)
if (typeof window !== "undefined" && !window._hawariHeartbeatStarted) {
    window._hawariHeartbeatStarted = true;
    setInterval(() => {
        if (_hasPendingCloudSync && state.currentUser && state.activeGroup) {
            flushPendingCloudSync(true).catch(() => {});
        }
        // Periodic single device check for students
        if (state.currentUser && !isUserAdmin(state.currentUser)) {
            verifyActiveDeviceSession(state.currentUser.email).then(sessCheck => {
                if (sessCheck && sessCheck.revoked === true) {
                    console.warn("[DeviceSession] Heartbeat revoked session by another device:", sessCheck.active_device);
                    if (typeof window.performAppLogout === "function") {
                        window.performAppLogout("تم تسجيل الدخول إلى حسابك من " + (sessCheck.active_device || "جهاز آخر") + ". تم إنهاء هذه الجلسة.", "warning");
                    }
                }
            }).catch(() => {});
        }
    }, 300000);

    // Save on tab switch or page close using single-hop keepalive + full sync fallback
    const handleBackgroundFlush = () => {
        if (_hasPendingCloudSync && state.currentUser && state.activeGroup) {
            pushProgressKeepalive(false);
            flushPendingCloudSync(true).catch(() => {});
        }
        try {
            if (typeof pendingPagesToSync !== "undefined" && pendingPagesToSync.size > 0 && typeof flushPendingAnnotationsSync === "function") {
                flushPendingAnnotationsSync().catch(() => {});
            }
            if (typeof saveProgressTimeout !== "undefined" && saveProgressTimeout && typeof flushPendingProgressSync === "function") {
                clearTimeout(saveProgressTimeout);
                saveProgressTimeout = null;
                flushPendingProgressSync().catch(() => {});
            }
        } catch (e) {}
    };

    document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "hidden") {
            handleBackgroundFlush();
        }
    });
    window.addEventListener("pagehide", () => {
        handleBackgroundFlush();
    });
}

function debouncedSync() {
    _hasPendingCloudSync = true;
    if (debouncedSyncTimer) {
        clearTimeout(debouncedSyncTimer);
    }
    // If user is currently in an active exam, do NOT blast the cloud on every question!
    // Local storage is 100% saved on every click, and the exam submits authoritatively upon completion.
    if (state.activeTest && !state.activeTest.isCompleted) {
        return;
    }
    // In normal practice / study mode: debounce by 3.5 seconds (fast & prevents lost progress on tab close)
    debouncedSyncTimer = setTimeout(() => {
        flushPendingCloudSync(true).catch(err => {
            console.warn("[DebouncedSync] Background progress sync deferred:", err);
        });
    }, 3500);
}

function saveStateToStorage(skipCloudSync = false) {
    if (!state.activeGroup) return;

    if (state.currentUser && state.currentUser.email) {
        const cleanCurrentEmail = normalizeEmail(state.currentUser.email);
        state.currentUser.email = cleanCurrentEmail;
        let userRecord = state.users.find(u => isSameEmail(u && u.email, cleanCurrentEmail));
        if (!userRecord) {
            userRecord = {
                email: cleanCurrentEmail,
                password: state.currentUser.password || "",
                role: state.currentUser.role || "student",
                status: state.currentUser.status || "approved",
                dateRegistered: state.currentUser.dateRegistered || new Date().toLocaleDateString(),
                displayName: state.currentUser.displayName || "",
                questions: [],
                tests: [],
                notebookNotes: [],
                flashcards: [],
                reportTaskProgress: {},
                lastUpdated: 0
            };
            state.users.push(userRecord);
        } else {
            userRecord.email = cleanCurrentEmail;
        }

        // Only update progress fields if user progress has been initialized/loaded
        // This prevents uninitialized empty arrays from overwriting loaded student progress
        if (state.isUserProgressLoaded) {
            userRecord.tests = typeof compactUserTests === "function" ? compactUserTests(state.tests || []) : (state.tests || []);
            userRecord.reportTaskProgress = typeof compactUserReportTaskProgress === "function" ? compactUserReportTaskProgress(userRecord.reportTaskProgress || {}) : (userRecord.reportTaskProgress || {});
            userRecord.notebookNotes = state.notebookNotes || [];
            userRecord.flashcards = state.flashcards || [];
            if (state.questions && state.questions.length > 0) {
                userRecord.questions = state.questions.map(q => ({
                    id: q.id,
                    status: q.status || "unused",
                    marked: q.marked || false,
                    notes: q.notes || "",
                    highlightedHtml: q.highlightedHtml || "",
                    userAnswer: q.userAnswer || null
                }));
            }
            userRecord.lastUpdated = Date.now();
            state.currentUser.lastUpdated = userRecord.lastUpdated;
        }
    }

    // Persist full state.users with all tests, progress, notes, and flashcards intact!
    encryptLocal(getGroupKey(STORAGE_KEYS.USERS), state.users);
    encryptLocal(getGroupKey(STORAGE_KEYS.CURRENT_USER), state.currentUser);
    encryptLocal(STORAGE_KEYS.THEME, state.isDarkMode);
    encryptLocal(getGroupKey(STORAGE_KEYS.REPORT_TASKS), state.reportTasks);
    
    // Cloud sync users registry
    if (!skipCloudSync) {
        debouncedSync();
    }
}

// Strip invisible zero-width and RTL/LTR directional marks often injected by mobile clipboards/WhatsApp
function cleanPasswordInput(raw) {
    if (typeof raw !== "string") return "";
    return raw.replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, "");
}

// Synchronous SHA-256 implementation for secure password hashing (UTF-8 safe)
function sha256Sync(inputStr) {
    var ascii = cleanPasswordInput(String(inputStr == null ? "" : inputStr));
    if (/[^\x00-\x7F]/.test(ascii)) {
        try {
            ascii = unescape(encodeURIComponent(ascii));
        } catch (e) {}
    }
    function rightRotate(value, amount) {
        return (value >>> amount) | (value << (32 - amount));
    }
    var mathPow = Math.pow;
    var maxWord = mathPow(2, 32);
    var lengthProperty = 'length';
    var i, j;
    var result = '';
    var words = [];
    var asciiLength = ascii[lengthProperty];
    var hash = [];
    var k = [];
    var primeCounter = 0;
    var isComposite = {};
    for (var candidate = 2; primeCounter < 64; candidate++) {
        if (!isComposite[candidate]) {
            for (i = 0; i < 313; i += candidate) {
                isComposite[i] = 1;
            }
            hash[primeCounter] = (mathPow(candidate, .5) * maxWord) | 0;
            k[primeCounter++] = (mathPow(candidate, 1 / 3) * maxWord) | 0;
        }
    }
    ascii += '\x80';
    while (ascii[lengthProperty] % 64 - 56) {
        ascii += '\x00';
    }
    for (i = 0; i < ascii[lengthProperty]; i++) {
        j = ascii.charCodeAt(i) & 0xff;
        words[i >> 2] |= j << ((3 - i % 4) * 8);
    }
    words[words[lengthProperty]] = ((asciiLength >>> 29) & 0x7);
    words[words[lengthProperty]] = (asciiLength << 3);
    for (j = 0; j < words[lengthProperty]; ) {
        var w = words.slice(j, j + 16);
        j += 16;
        var oldHash = hash.slice(0);
        for (i = 0; i < 64; i++) {
            var wItem = w[i];
            if (i >= 16) {
                var s0 = rightRotate(w[i - 15], 7) ^ rightRotate(w[i - 15], 18) ^ (w[i - 15] >>> 3);
                var s1 = rightRotate(w[i - 2], 17) ^ rightRotate(w[i - 2], 19) ^ (w[i - 2] >>> 10);
                wItem = w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
            }
            var s0 = rightRotate(hash[0], 2) ^ rightRotate(hash[0], 13) ^ rightRotate(hash[0], 22);
            var maj = (hash[0] & hash[1]) ^ (hash[0] & hash[2]) ^ (hash[1] & hash[2]);
            var t2 = s0 + maj;
            var s1 = rightRotate(hash[4], 6) ^ rightRotate(hash[4], 11) ^ rightRotate(hash[4], 25);
            var ch = (hash[4] & hash[5]) ^ (~hash[4] & hash[6]);
            var t1 = hash[7] + s1 + ch + k[i] + wItem;
            hash = [ (t1 + t2) | 0 ].concat(hash);
            hash[4] = (hash[4] + t1) | 0;
            hash.length = 8;
        }
        for (i = 0; i < 8; i++) {
            hash[i] = (hash[i] + oldHash[i]) | 0;
        }
    }
    for (i = 0; i < 8; i++) {
        var a = hash[i] >>> 0;
        result += (a.toString(16)).padStart(8, '0');
    }
    return result;
}

function loadStateFromStorage() {
    // 1. Theme
    state.isDarkMode = JSON.parse(localStorage.getItem(STORAGE_KEYS.THEME)) || false;
    
    if (!state.activeGroup) return;

    // 2. Users Database (strictly scoped to active course, normalized & deduplicated without losing any progress)
    const storedUsers = decryptLocal(getGroupKey(STORAGE_KEYS.USERS), null);
    if (storedUsers && Array.isArray(storedUsers)) {
        const dedupMap = new Map();
        storedUsers.forEach(u => {
            if (!u || !u.email) return;
            const cleanE = normalizeEmail(u.email);
            if (!cleanE) return;
            u.email = cleanE;
            const existing = dedupMap.get(cleanE);
            if (!existing) {
                dedupMap.set(cleanE, u);
            } else {
                // Merge any split uppercase/lowercase local records non-destructively
                const tMap = new Map();
                (existing.tests || []).forEach(t => { if (t && t.id) tMap.set(t.id, t); });
                (u.tests || []).forEach(t => {
                    if (!t || !t.id) return;
                    const prev = tMap.get(t.id);
                    if (!prev || (!prev.isCompleted && t.isCompleted)) tMap.set(t.id, t);
                });
                existing.tests = Array.from(tMap.values());

                const qMap = new Map();
                (existing.questions || []).forEach(q => { if (q && q.id) qMap.set(q.id, q); });
                (u.questions || []).forEach(q => {
                    if (!q || !q.id) return;
                    const prev = qMap.get(q.id);
                    if (!prev || prev.status === "unused" || q.marked || q.notes || q.highlightedHtml) {
                        qMap.set(q.id, q);
                    }
                });
                existing.questions = Array.from(qMap.values());

                const nMap = new Map();
                (existing.notebookNotes || []).forEach(n => { if (n && n.id) nMap.set(n.id, n); });
                (u.notebookNotes || []).forEach(n => { if (n && n.id) nMap.set(n.id, n); });
                existing.notebookNotes = Array.from(nMap.values());

                const fcMap = new Map();
                (existing.flashcards || []).forEach(c => { if (c && c.id) fcMap.set(c.id, c); });
                (u.flashcards || []).forEach(c => {
                    if (!c || !c.id) return;
                    const prev = fcMap.get(c.id);
                    if (!prev || (c.lastReviewDate || 0) > (prev.lastReviewDate || 0)) fcMap.set(c.id, c);
                });
                existing.flashcards = Array.from(fcMap.values());

                existing.reportTaskProgress = Object.assign({}, existing.reportTaskProgress || {}, u.reportTaskProgress || {});
                existing.password = u.password || existing.password || "";
                existing.displayName = u.displayName || existing.displayName || "";
                existing.lastUpdated = Math.max(existing.lastUpdated || 0, u.lastUpdated || 0);
            }
        });
        state.users = Array.from(dedupMap.values());
    } else {
        state.users = [];
    }

    // Ensure existing admins in stored users retain admin status
    state.users.forEach(u => {
        if (u.role === "admin") {
            u.status = "approved";
        }
    });

    // Ensure all registered users have hashed passwords
    state.users.forEach(u => {
        if (u.password && (u.password.length !== 64 || !/^[0-9a-fA-F]+$/.test(u.password))) {
            u.password = sha256Sync(u.password);
        }
    });
    encryptLocal(getGroupKey(STORAGE_KEYS.USERS), state.users);

    // 3. Current User
    const storedCurrentUser = decryptLocal(getGroupKey(STORAGE_KEYS.CURRENT_USER), null);
    if (storedCurrentUser && storedCurrentUser.email) {
        try {
            storedCurrentUser.email = normalizeEmail(storedCurrentUser.email);
            state.currentUser = storedCurrentUser;
            // Verify user exists in the local database or initialize stub with lastUpdated: 0
            let dbUser = state.users.find(u => isSameEmail(u && u.email, state.currentUser.email));
            if (!dbUser) {
                dbUser = {
                    email: state.currentUser.email,
                    role: state.currentUser.role || "student",
                    status: state.currentUser.status || "approved",
                    password: state.currentUser.password || "",
                    dateRegistered: state.currentUser.dateRegistered || new Date().toLocaleDateString(),
                    displayName: state.currentUser.displayName || "",
                    questions: [],
                    tests: [],
                    notebookNotes: [],
                    flashcards: [],
                    reportTaskProgress: {},
                    lastUpdated: 0
                };
                state.users.push(dbUser);
            }
            loadUserSpecificProgress(state.currentUser.email);

            // Background Live Status Introspection for Non-Admin Users (RFC 7009 Session Revocation)
            if (storedCurrentUser.role !== "admin" && storedCurrentUser.email && typeof fetchUserStatusFromCloud === "function") {
                fetchUserStatusFromCloud(storedCurrentUser.email).then(liveStatus => {
                    if (liveStatus && !liveStatus.exists) {
                        console.warn("[Auth] Live introspection: User deleted from cloud by administrator. Revoking session.");
                        state.users = (state.users || []).filter(u => u.email.toLowerCase() !== storedCurrentUser.email.toLowerCase());
                        saveStateToStorage(true);
                        if (typeof window.performAppLogout === "function") {
                            window.performAppLogout("تم حذف هذا الحساب من قِبل الإدارة.", "danger");
                        }
                    } else if (liveStatus && liveStatus.status === "pending" && state.currentUser) {
                        state.currentUser.status = "pending";
                        saveStateToStorage(true);
                        triggerViewRefresh();
                    }
                }).catch(err => {
                    console.warn("[Auth] Background session verification deferred (offline):", err);
                });

                // Single Active Device verification on app boot
                verifyActiveDeviceSession(storedCurrentUser.email).then(sessCheck => {
                    if (sessCheck && sessCheck.revoked === true) {
                        console.warn("[DeviceSession] Usurped session on boot, device:", sessCheck.active_device);
                        if (typeof window.performAppLogout === "function") {
                            window.performAppLogout("تم تسجيل الدخول إلى حسابك من " + (sessCheck.active_device || "جهاز آخر") + ". تم إنهاء هذه الجلسة.", "warning");
                        }
                    }
                }).catch(() => {});
            }
        } catch (e) {
            console.error("[Auth] Error loading stored current user:", e);
        }
    } else {
        state.questions = JSON.parse(JSON.stringify(getGroupQuestionsSeed()));
        state.tests = [];
        state.notebookNotes = [];
        state.flashcards = [];
    }

    // Trigger cloud synchronization in background
    syncUsersWithCloud();
}

// ================= TOAST SYSTEM GENERATOR =================
function showToast(title, msg, type = "info") {
    const container = document.getElementById("toast-container");
    if (!container) return;

    const toast = document.createElement("div");
    toast.className = `toast toast-${type}`;
    
    let icon = "fa-info-circle";
    if (type === "success") icon = "fa-check-circle";
    if (type === "warning") icon = "fa-exclamation-triangle";
    if (type === "danger") icon = "fa-exclamation-circle";

    toast.innerHTML = `
        <i class="fa-solid ${icon}"></i>
        <div class="toast-content">
            <div class="toast-title">${title}</div>
            <div class="toast-msg">${msg}</div>
        </div>
    `;
    
    container.appendChild(toast);

    // Auto remove after 3 seconds
    setTimeout(() => {
        toast.style.animation = "slideIn 0.3s cubic-bezier(0.16, 1, 0.3, 1) reverse forwards";
        setTimeout(() => toast.remove(), 300);
    }, 3000);
}
window.showToast = showToast;

// ================= INITIALIZATION & ROUTING =================
async function selectCourseTrack(groupName) {
    state.activeGroup = groupName;
    // Complete in-memory state reset for clean course isolation
    state.users = [];
    state.grantedBookUsers = [];
    state.tests = [];
    state.questions = [];
    state.notebookNotes = [];
    state.flashcards = [];
    activeFlashcardDeck = "all";
    activeFlashcardIdx = 0;
    activeFlashcardDueOnly = false;
    activeFlashcardSearchQuery = "";
    state.reportTasks = [];
    state.courseQuizzes = [];
    state.quizResults = [];
    state.books = [];
    try {
        if (bookState) {
            bookState.activeBookFile = null;
            bookState.pdfDoc = null;
            bookState.annotations = {};
        }
    } catch (e) {}
    state.isUserProgressLoaded = false;
    state.isQuestionBankLoaded = false;
    state.isInitialSyncComplete = false;
    // Cleanly tear down any active exam or quiz overlays, intervals, and states
    document.getElementById("video-portal-view")?.classList.add("hidden");
    if (typeof window !== "undefined" && window.scrollTo) window.scrollTo(0, 0);
    if (testTimerInterval) {
        clearInterval(testTimerInterval);
        testTimerInterval = null;
    }
    if (quizTimerInterval) {
        clearInterval(quizTimerInterval);
        quizTimerInterval = null;
    }
    state.activeTest = null;
    state.activeQuiz = null;
    const activeTestOverlay = document.getElementById("active-test-overlay");
    if (activeTestOverlay) activeTestOverlay.classList.add("hidden");
    const activeQuizOverlay = document.getElementById("active-quiz-overlay");
    if (activeQuizOverlay) activeQuizOverlay.classList.add("hidden");
    const sidebarEl = document.querySelector(".sidebar");
    if (sidebarEl) sidebarEl.classList.remove("hidden");
    const appLayoutEl = document.getElementById("app-layout");
    if (appLayoutEl) appLayoutEl.style.gridTemplateColumns = "";
    document.body.style.overflow = "auto";

    localStorage.setItem("hawari_active_group", groupName);
    
    // Apply body theme class
    const body = document.body;
    body.classList.remove("group-infection", "group-dermatology", "group-git");
    body.classList.add(`group-${groupName}`);

    // Update dynamically customized text of landing page and sidebar brand
    const brandName = document.getElementById("sidebar-brand-name");
    const logoIcon = document.getElementById("sidebar-logo");
    
    const authBrandTitle = document.getElementById("auth-brand-title");
    const authBrandLogo = document.getElementById("auth-brand-logo");

    // Landing page elements
    const landingTitle = document.querySelector("#landing-page h1");
    const landingTagline = document.querySelector("#landing-page .landing-tagline");
    const landingDesc = document.querySelector("#landing-page .landing-description");
    const landingLogo = document.querySelector("#landing-page .landing-logo i");
    const landingMCQCount = document.querySelector("#landing-page .landing-features-grid .feature-card h3"); // 560+ MCQ Bank

    if (groupName === "infection") {
        if (brandName) brandName.innerText = "Hawari Infection";
        if (logoIcon && logoIcon.tagName === "IMG") {
            logoIcon.src = "/assets/icons/infection.jpg";
            logoIcon.alt = "Hawari Infection";
        }
        if (authBrandTitle) authBrandTitle.innerText = "Hawari Infection";
        if (authBrandLogo) {
            authBrandLogo.className = "fa-solid fa-virus-covid brand-logo-icon";
        }
        if (landingTitle) landingTitle.innerText = "Welcome to Hawari Infection";
        if (landingTagline) landingTagline.innerText = "Our integrated system for a happy journey";
        if (landingDesc) landingDesc.innerText = "Master clinical infection control, disease manifestations, and premium board exams with our comprehensive preparation engine.";
        if (landingLogo) {
            landingLogo.className = "fa-solid fa-virus-covid";
        }
        if (landingMCQCount) landingMCQCount.innerText = "1,100+ MCQ Bank";
    } else if (groupName === "git") {
        if (brandName) brandName.innerText = "Hawari GIT";
        if (logoIcon && logoIcon.tagName === "IMG") {
            logoIcon.src = "/assets/icons/git.jpg";
            logoIcon.alt = "Hawari GIT";
        }
        if (authBrandTitle) authBrandTitle.innerText = "Hawari GIT";
        if (authBrandLogo) {
            authBrandLogo.className = "fa-solid fa-stethoscope brand-logo-icon";
        }
        if (landingTitle) landingTitle.innerText = "Welcome to Hawari GIT";
        if (landingTagline) landingTagline.innerText = "Gastroenterology, Hepatology & Clinical Mastery";
        if (landingDesc) landingDesc.innerText = "Master esophageal, gastric, intestinal, hepatobiliary, and pancreatic disorders with interactive MCQs, active-recall flashcards, and structured exam preparation.";
        if (landingLogo) {
            landingLogo.className = "fa-solid fa-stethoscope";
        }
        if (landingMCQCount) landingMCQCount.innerText = "GIT MCQ Bank";
    } else {
        if (brandName) brandName.innerText = "Hawari Dermatology";
        if (logoIcon && logoIcon.tagName === "IMG") {
            logoIcon.src = "/assets/icons/dermatology.jpg";
            logoIcon.alt = "Hawari Dermatology";
        }
        if (authBrandTitle) authBrandTitle.innerText = "Hawari Dermatology";
        if (authBrandLogo) {
            authBrandLogo.className = "fa-solid fa-hand-dots brand-logo-icon";
        }
        if (landingTitle) landingTitle.innerText = "Welcome to Hawari Dermatology";
        if (landingTagline) landingTagline.innerText = "Your premium companion for skin disorders";
        if (landingDesc) landingDesc.innerText = "Master skin pathology, clinical dermatology, diagnostics, and therapy. Build your custom decks and flashcard modules.";
        if (landingLogo) {
            landingLogo.className = "fa-solid fa-hand-dots";
        }
        if (landingMCQCount) landingMCQCount.innerText = "Custom MCQ Bank";
    }

    // Hide course selector page
    const selectorPage = document.getElementById("course-selector-page");
    if (selectorPage) selectorPage.classList.add("hidden");

    // 1. Instant local state initialization (0ms latency)
    loadStateFromStorage();

    // 2. Check auth status & render immediately
    if (state.currentUser) {
        enterWorkspace();

        // Staged & Throttled Background Loading to prevent socket exhaustion and CPU freeze
        // Stage 1: Ultra-fast metadata (50ms)
        setTimeout(async () => {
            try {
                await Promise.allSettled([
                    fetchAnnouncement(groupName),
                    fetchGrantedUsersList()
                ]);
            } catch (e) {
                console.warn("[StagedLoad:Stage1]", e);
            }
        }, 50);

        // Stage 2: Core User Statistics & Quizzes (200ms)
        setTimeout(async () => {
            try {
                await Promise.allSettled([
                    fetchCourseQuizzes(groupName),
                    fetchQuizResults(groupName)
                ]);
                if (state.currentUser && (state.activeView === "dashboard" || !state.activeView || state.activeView === "my-tests")) {
                    loadUserSpecificProgress(state.currentUser.email);
                    if (state.activeView === "dashboard" || !state.activeView) {
                        renderDashboard();
                    } else if (state.activeView === "my-tests") {
                        renderMyTests();
                    }
                }
            } catch (e) {
                console.warn("[StagedLoad:Stage2]", e);
            }
        }, 200);

        // Stage 3: Question Bank & Book Library (450ms)
        setTimeout(async () => {
            try {
                await Promise.allSettled([
                    fetchGlobalQuestions(groupName),
                    fetchBookLibraryData(groupName)
                ]);
                if (groupName === "infection" && window.HawariFlashcardsCacheEngine && typeof window.HawariFlashcardsCacheEngine.ensureOfficialSeedLoaded === "function") {
                    window.HawariFlashcardsCacheEngine.ensureOfficialSeedLoaded(groupName).catch(() => {});
                }
                if (state.currentUser && state.activeView === "generate-test") {
                    renderGenerateTest();
                }
            } catch (e) {
                console.warn("[StagedLoad:Stage3]", e);
            }
        }, 450);

        // Stage 4: Background Sync & Report Tasks (800ms)
        setTimeout(async () => {
            try {
                await Promise.allSettled([
                    fetchReportTasksFromCloud(groupName),
                    syncUsersWithCloud()
                ]);
                if (state.currentUser) {
                    loadUserSpecificProgress(state.currentUser.email);
                }
            } catch (e) {
                console.warn("[StagedLoad:Stage4]", e);
            }
        }, 800);
    } else {
        showLandingPage();
        // Background fetch of public metadata staged
        setTimeout(async () => {
            try {
                await fetchAnnouncement(groupName);
            } catch(e){}
        }, 100);
        setTimeout(async () => {
            try {
                await fetchBookLibraryData(groupName);
            } catch(e){}
        }, 400);
    }
}

async function seedDefaultUsersToCloud(group) {
    // Hardcoded seeding deprecated — user accounts are securely managed in Supabase Auth
    return true;
}

function switchCourseTrack() {
    // Save active state and flush any pending cloud sync before clearing session
    saveStateToStorage();
    if (typeof flushPendingCloudSync === "function") {
        flushPendingCloudSync().catch(() => {});
    }

    // Clear user session for the current group
    const activeGroupKey = state.activeGroup ? getGroupKey(STORAGE_KEYS.CURRENT_USER) : null;
    state.currentUser = null;
    if (activeGroupKey) {
        encryptLocal(activeGroupKey, null);
    }

    // Reset group selection
    state.activeGroup = null;
    localStorage.removeItem("hawari_active_group");

    // Reset body classes
    document.body.classList.remove("group-infection", "group-dermatology", "group-git");

    // Clear in-memory & cached course-specific book access lists on switch
    state.users = [];
    state.grantedBookUsers = [];
    try {
        ["infection", "dermatology", "git"].forEach(g => {
            localStorage.removeItem(`hawari_granted_book_users_${g}`);
            localStorage.removeItem(`hawari_granted_book_users_time_${g}`);
        });
    } catch (e) {}
    state.tests = [];
    state.questions = [];
    state.notebookNotes = [];
    state.flashcards = [];
    if (window.HawariFlashcardsCacheEngine) window.HawariFlashcardsCacheEngine.clearMemoryCache();
    activeFlashcardDeck = "all";
    activeFlashcardIdx = 0;
    activeFlashcardDueOnly = false;
    activeFlashcardSearchQuery = "";
    state.reportTasks = [];
    state.courseQuizzes = [];
    state.quizResults = [];
    state.books = [];
    try {
        if (bookState) {
            bookState.activeBookFile = null;
            bookState.pdfDoc = null;
            bookState.annotations = {};
        }
    } catch (e) {}

    // Clean instant boot flag from root
    document.documentElement.classList.remove("instant-boot-active");

    // Show course selector page, hide layout/landing/auth/video-portal
    const selectorPage = document.getElementById("course-selector-page");
    if (selectorPage) selectorPage.classList.remove("hidden");
    
    document.getElementById("video-portal-view")?.classList.add("hidden");
    document.getElementById("landing-page").classList.add("hidden");
    document.getElementById("auth-overlay").classList.add("hidden");
    document.getElementById("app-layout").classList.add("hidden");
    if (typeof window !== "undefined" && window.scrollTo) window.scrollTo(0, 0);
}

document.addEventListener("DOMContentLoaded", () => {
    // 1. Direct Deep Linking via URL hash (#infection, #dermatology, #git, #videos) or path (/infection, /dermatology, /git, /videos)
    const rawHash = (window.location.hash || "").toLowerCase().replace(/^#\/?/, "");
    const rawPath = (window.location.pathname || "").toLowerCase().replace(/^\//, "");

    let directTargetGroup = null;
    if (rawHash === "infection" || rawHash.startsWith("infection/") || rawPath === "infection") {
        directTargetGroup = "infection";
    } else if (rawHash === "dermatology" || rawHash.startsWith("dermatology/") || rawPath === "dermatology" || rawHash === "derma") {
        directTargetGroup = "dermatology";
    } else if (rawHash === "git" || rawHash.startsWith("git/") || rawPath === "git") {
        directTargetGroup = "git";
    }

    if (directTargetGroup) {
        selectCourseTrack(directTargetGroup);
    } else if (rawHash === "videos" || rawHash.startsWith("video-portal") || rawPath === "videos") {
        document.documentElement.classList.remove("instant-boot-active");
        // Will be routed by initRouter
        const selectorPage = document.getElementById("course-selector-page");
        if (selectorPage) selectorPage.classList.add("hidden");
    } else {
        // Check if group track was previously selected
        const savedGroup = localStorage.getItem("hawari_active_group");
        if (savedGroup) {
            selectCourseTrack(savedGroup);
        } else {
            // No active group, show course selector page
            document.documentElement.classList.remove("instant-boot-active");
            const selectorPage = document.getElementById("course-selector-page");
            if (selectorPage) selectorPage.classList.remove("hidden");
            document.getElementById("landing-page").classList.add("hidden");
            document.getElementById("auth-overlay").classList.add("hidden");
            document.getElementById("app-layout").classList.add("hidden");
        }
    }

    // Bind Course Selection click listeners
    const btnSelectInfection = document.getElementById("card-select-infection");
    if (btnSelectInfection) {
        btnSelectInfection.addEventListener("click", () => {
            selectCourseTrack("infection");
        });
    }

    const btnSelectDermatology = document.getElementById("card-select-dermatology");
    if (btnSelectDermatology) {
        btnSelectDermatology.addEventListener("click", () => {
            selectCourseTrack("dermatology");
        });
    }

    const btnSelectGit = document.getElementById("card-select-git");
    if (btnSelectGit) {
        btnSelectGit.addEventListener("click", () => {
            selectCourseTrack("git");
        });
    }

    const btnSelectVideos = document.getElementById("card-select-videos");
    if (btnSelectVideos) {
        btnSelectVideos.addEventListener("click", (e) => {
            if (!e.target.closest("button")) {
                window.location.hash = "#video-portal";
            }
        });
    }

    // Bind Switch Course buttons (Sidebar, Landing Page, Auth Screen)
    const handlePreAuthTrackSwitch = () => {
        if (state.currentUser) {
            if (confirm("Are you sure you want to switch groups? This will end your current session and return to the main selector screen.")) {
                switchCourseTrack();
                try { history.replaceState(null, "", window.location.pathname); } catch (e) {}
            }
        } else {
            switchCourseTrack();
            try { history.replaceState(null, "", window.location.pathname); } catch (e) {}
        }
    };

    const btnSwitchCourse = document.getElementById("btn-switch-course");
    if (btnSwitchCourse) {
        btnSwitchCourse.addEventListener("click", handlePreAuthTrackSwitch);
    }
    const btnLandingSwitchCourse = document.getElementById("btn-landing-switch-course");
    if (btnLandingSwitchCourse) {
        btnLandingSwitchCourse.addEventListener("click", handlePreAuthTrackSwitch);
    }
    const btnAuthSwitchCourse = document.getElementById("btn-auth-switch-course");
    if (btnAuthSwitchCourse) {
        btnAuthSwitchCourse.addEventListener("click", handlePreAuthTrackSwitch);
    }

    initAppTheme();
    initRouter();
    initAuthFlow();
    initSidebarCollapse();
    initSecurityProtections();
    initVideoPortal();
    initBackupRestoreFlow();
    initAddBookModalForm();

    // Admin Announcements & Battle Room Controls bindings
    bindAdminAnnouncementControls();
    bindBattleRoomAdminControls();
    fetchBattleRoomPublicStatus();

    // Register PWA Service Worker
    if ('serviceWorker' in navigator) {
        window.addEventListener('load', () => {
            navigator.serviceWorker.register('/sw.js')
                .then(reg => {
                    console.log('[PWA] Service Worker registered successfully:', reg.scope);
                    reg.update().catch(() => {});
                })
                .catch(err => console.error('[PWA] Service Worker registration failed:', err));
        });
    }
});

// Theme setup
function initAppTheme() {
    const body = document.body;
    const toggle = document.getElementById("theme-toggle");
    
    // Claymorphism theme state (defaults to true)
    const storedClay = localStorage.getItem("hawari_clay_theme");
    const isClayEnabled = storedClay === null ? true : storedClay === "true";
    if (isClayEnabled) {
        body.classList.add("theme-clay");
    } else {
        body.classList.remove("theme-clay");
    }

    const clayToggleBtn = document.getElementById("btn-clay-theme-toggle");
    if (clayToggleBtn) {
        clayToggleBtn.innerHTML = isClayEnabled 
            ? `<i class="fa-solid fa-shapes"></i> <span>3D Style: On</span>` 
            : `<i class="fa-solid fa-shapes"></i> <span>3D Style: Off</span>`;
            
        clayToggleBtn.addEventListener("click", () => {
            body.classList.toggle("theme-clay");
            const active = body.classList.contains("theme-clay");
            localStorage.setItem("hawari_clay_theme", active ? "true" : "false");
            clayToggleBtn.innerHTML = active 
                ? `<i class="fa-solid fa-shapes"></i> <span>3D Style: On</span>` 
                : `<i class="fa-solid fa-shapes"></i> <span>3D Style: Off</span>`;
            showToast(active ? "Claymorphism 3D Activated" : "Original Theme Restored", 
                      active ? "تم تفعيل تصميم الكلاي مورفيزم ثلاثي الأبعاد." : "تم الرجوع للتصميم الأصلي.", "info");
        });
    }

    if (state.isDarkMode) {
        body.classList.remove("light-theme");
        body.classList.add("dark-theme");
        if (toggle) toggle.checked = true;
    } else {
        body.classList.remove("dark-theme");
        body.classList.add("light-theme");
        if (toggle) toggle.checked = false;
    }

    if (toggle) {
        toggle.addEventListener("change", (e) => {
            state.isDarkMode = e.target.checked;
            if (state.isDarkMode) {
                body.classList.remove("light-theme");
                body.classList.add("dark-theme");
            } else {
                body.classList.remove("dark-theme");
                body.classList.add("light-theme");
            }
            saveStateToStorage();
        });
    }
}
function initRouter() {
    const handleRoute = () => {
        let rawHash = (window.location.hash || "").toLowerCase().replace(/^#\/?/, "");
        let rawPath = (window.location.pathname || "").toLowerCase().replace(/^\//, "");

        // 1. Intercept video portal hashes
        if (rawHash === "videos" || rawHash.startsWith("video-portal") || rawHash.startsWith("video-subscribe") || rawPath === "videos") {
            handleVideoPortalRouting(rawHash || "video-portal");
            return;
        }

        // Ensure video portal overlay is hidden whenever navigating to non-video routes
        const vpViewEl = document.getElementById("video-portal-view");
        const wasVpOpen = vpViewEl && !vpViewEl.classList.contains("hidden");
        if (wasVpOpen) {
            vpViewEl.classList.add("hidden");
        }
        if (typeof window !== "undefined" && window.scrollTo) window.scrollTo(0, 0);

        // 2. Direct Course Track Deep Linking
        let targetGroup = null;
        let subView = "";
        if (rawHash === "infection" || rawHash.startsWith("infection/") || rawPath === "infection") {
            targetGroup = "infection";
            subView = rawHash.replace(/^infection\/?/, "");
        } else if (rawHash === "dermatology" || rawHash.startsWith("dermatology/") || rawPath === "dermatology" || rawHash === "derma") {
            targetGroup = "dermatology";
            subView = rawHash.replace(/^(dermatology|derma)\/?/, "");
        } else if (rawHash === "git" || rawHash.startsWith("git/") || rawPath === "git") {
            targetGroup = "git";
            subView = rawHash.replace(/^git\/?/, "");
        }

        if (targetGroup && state.activeGroup !== targetGroup) {
            selectCourseTrack(targetGroup).then(() => {
                if (subView && state.currentUser) {
                    switchView(subView);
                }
            });
            return;
        }

        if (state.activeQuiz && !state.activeQuiz.isReview) {
            if (confirm("تحذير: مغادرة الصفحة الآن ستنهي اختبارك بدرجة صفر. هل تريد الاستمرار؟")) {
                submitQuizCheatZero(state.activeQuiz.quizId, state.currentUser.email);
                state.activeQuiz = null;
                document.getElementById("active-quiz-overlay").classList.add("hidden");
                document.body.style.overflow = "auto";
                const sidebar = document.querySelector(".sidebar");
                if (sidebar) sidebar.classList.remove("hidden");
                const appLayout = document.getElementById("app-layout");
                if (appLayout) appLayout.style.gridTemplateColumns = "";
            } else {
                // Revert hash change to keep them locked
                window.location.hash = "#report-task";
                return;
            }
        }

        if (!state.activeGroup) {
            window.location.hash = "";
            switchCourseTrack();
            return;
        }
        if (!state.currentUser) {
            if ((targetGroup === "dermatology" && !subView) || (wasVpOpen && !rawHash)) {
                showLandingPage();
            } else {
                showAuthOverlay();
            }
            return;
        }
        
        let hash = window.location.hash.replace(/^#\/?/, "") || "dashboard";
        
        // Prevent accessing admin panel if not admin
        if (hash === "admin-panel" && state.currentUser.role !== "admin") {
            window.location.hash = "#dashboard";
            return;
        }

        // Prevent accessing battle room if not admin and not publicly available
        if (hash === "battle-room" && state.currentUser.role !== "admin" && !isBattleRoomAvailable()) {
            showToast("🚀 قريباً...", "ميزة غرف التحدي 1v1 قيد الإطلاق التجريبي وسيتم فتحها رسمياً لجميع الطلاب قريباً!", "warning");
            window.location.hash = state.activeView && state.activeView !== "battle-room" ? `#${state.activeView}` : "#dashboard";
            return;
        }

        switchView(hash);
    };

    window.addEventListener("hashchange", handleRoute);

    // Navigation item clicks
    const navItems = document.querySelectorAll(".sidebar-nav .nav-item");
    navItems.forEach(item => {
        item.addEventListener("click", (e) => {
            e.preventDefault();
            const href = item.getAttribute("href");
            if (href === "#battle-room" && state.currentUser && state.currentUser.role !== "admin" && !isBattleRoomAvailable()) {
                showToast("🚀 قريباً...", "ميزة غرف التحدي 1v1 قيد الإطلاق التجريبي وسيتم فتحها رسمياً لجميع الطلاب قريباً!", "warning");
                return;
            }
            window.location.hash = href;
        });
    });

    window.addEventListener("beforeunload", (e) => {
        try {
            saveStateToStorage(true);
        } catch (err) {}
        if (state.activeQuiz && !state.activeQuiz.isReview) {
            const msg = "مغادرة الصفحة الآن ستنهي اختبارك بدرجة صفر!";
            e.returnValue = msg;
            return msg;
        }
    });

    window.addEventListener("pagehide", () => {
        try {
            saveStateToStorage(true);
        } catch (err) {}
    });

    // Run router on startup
    handleRoute();

    // Bind click listener for Videos Portal selector card
    const btnSelectVideos = document.getElementById("card-select-videos");
    if (btnSelectVideos) {
        btnSelectVideos.addEventListener("click", () => {
            window.location.hash = "#video-portal";
        });
    }
}

function switchView(viewName) {
    if (viewName === "admin-panel") {
        if (!state.currentUser || state.currentUser.role !== "admin") {
            showToast("Access Denied", "You do not have administrative privileges to access this page.", "danger");
            window.location.hash = "#dashboard";
            return;
        }
    }

    if (viewName === "battle-room") {
        if (state.currentUser && state.currentUser.role !== "admin" && !isBattleRoomAvailable()) {
            showToast("🚀 قريباً...", "ميزة غرف التحدي 1v1 قيد الإطلاق التجريبي وسيتم فتحها رسمياً لجميع الطلاب قريباً!", "warning");
            window.location.hash = state.activeView && state.activeView !== "battle-room" ? `#${state.activeView}` : "#dashboard";
            return;
        }
    }

    state.activeView = viewName;
    
    // Toggle nav active classes (desktop sidebar + mobile bottom bar)
    const navItems = document.querySelectorAll(".sidebar-nav .nav-item");
    navItems.forEach(item => {
        const href = item.getAttribute("href").substring(1);
        if (href === viewName) {
            item.classList.add("active");
        } else {
            item.classList.remove("active");
        }
    });
    const mobileNavItems = document.querySelectorAll("#mobile-bottom-nav .mobile-bottom-item[data-view]");
    mobileNavItems.forEach(item => {
        if (item.getAttribute("data-view") === viewName) {
            item.classList.add("active");
        } else {
            item.classList.remove("active");
        }
    });
    // Auto-close sidebar drawer on mobile & ensure scrolling isn't stuck when no test overlay is open
    const activeTestOv = document.getElementById("active-test-overlay");
    const activeQuizOv = document.getElementById("active-quiz-overlay");
    if ((!activeTestOv || activeTestOv.classList.contains("hidden")) && (!activeQuizOv || activeQuizOv.classList.contains("hidden"))) {
        document.body.style.overflow = "auto";
    }
    if (window.innerWidth <= 768) {
        const layout = document.getElementById("app-layout");
        if (layout) layout.classList.add("sidebar-collapsed");
    }

    // Toggle view elements visibility
    const views = document.querySelectorAll(".view-section");
    views.forEach(view => {
        if (view.id === `${viewName}-view`) {
            view.classList.remove("hidden");
            view.classList.add("active");
        } else {
            view.classList.add("hidden");
            view.classList.remove("active");
        }
    });

    // Load view specific details
    if (viewName === "dashboard") {
        renderDashboard();
    } else if (viewName === "generate-test") {
        renderGenerateTest();
    } else if (viewName === "my-tests") {
        renderMyTests();
    } else if (viewName === "notebook") {
        renderNotebook();
    } else if (viewName === "flashcards") {
        renderFlashcardsView();
    } else if (viewName === "report-task") {
        renderReportTaskStudentView();
    } else if (viewName === "battle-room") {
        const brContainer = document.getElementById("battle-room-view");
        let tempLoader = document.getElementById("battle-lazy-loader");
        if (brContainer && !window.__battleRoomLoaded && !tempLoader) {
            tempLoader = document.createElement("div");
            tempLoader.id = "battle-lazy-loader";
            tempLoader.style.cssText = "padding: 40px 20px; text-align: center; color: var(--text-secondary);";
            tempLoader.innerHTML = `<i class="fa-solid fa-spinner fa-spin" style="font-size: 2rem; color: var(--primary-color); margin-bottom: 12px; display: block;"></i>جاري تحميل ساحة التحدي 1v1...`;
            brContainer.prepend(tempLoader);
        }
        import('./battleRoom.js')
            .then(mod => {
                window.__battleRoomLoaded = true;
                document.getElementById("battle-lazy-loader")?.remove();
                if (mod && typeof mod.renderBattleRoomView === "function") {
                    mod.renderBattleRoomView();
                }
                if ((!state.questions || state.questions.length === 0) && state.activeGroup) {
                    fetchGlobalQuestions(state.activeGroup).then(() => {
                        if (mod && typeof mod.populateBattleTopicsList === "function") {
                            mod.populateBattleTopicsList();
                        }
                    }).catch(() => {});
                }
            })
            .catch(err => {
                document.getElementById("battle-lazy-loader")?.remove();
                console.error("[BattleRoom] Lazy load error:", err);
                showToast("خطأ في التحميل", "تعذر تحميل وحدة المعارك، يرجى المحاولة مرة أخرى.", "danger");
            });
    } else if (viewName === "hawari-book") {
        renderHawariBookView();
    } else if (viewName === "admin-panel") {
        renderAdminPanel();
    }
}

function triggerViewRefresh() {
    updateDashboardStats();
    if (state.activeView) {
        switchView(state.activeView);
    }
}
window.triggerViewRefresh = triggerViewRefresh;

// ================= SECURITY & SANITIZATION UTILITIES =================
function sanitizeHTML(str) {
    if (!str) return "";
    return str
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}

function sanitizeRichHTML(html) {
    if (!html) return "";
    const parser = new DOMParser();
    const doc = parser.parseFromString(html, "text/html");
    const blockedTags = doc.querySelectorAll("script, iframe, object, embed, style, link, meta");
    blockedTags.forEach(el => el.remove());
    const allElements = doc.querySelectorAll("*");
    allElements.forEach(el => {
        const attrs = Array.from(el.attributes);
        attrs.forEach(attr => {
            if (attr.name.startsWith("on")) {
                el.removeAttribute(attr.name);
            }
        });
    });
    return doc.body.innerHTML;
}

// ================= CLOUD SYNCHRONIZATION (RESTFUL-API.DEV) =================
const CLOUD_SYNC_IDS = {
    infection: "ff8081819d82fab6019f628a21cd6064",
    dermatology: "ff8081819d82fab6019f628a21fc6065"
};

function _isSensitiveStorageKey(key) {
    if (!key || typeof key !== "string") return false;
    return key.startsWith("hawari_users") || key.startsWith("hawari_current_user");
}

function _encodeStoragePayload(jsonStr) {
    try {
        const mask = "HwMedVault2026";
        const utf8 = unescape(encodeURIComponent(jsonStr));
        let out = "";
        for (let i = 0; i < utf8.length; i++) {
            out += String.fromCharCode(utf8.charCodeAt(i) ^ mask.charCodeAt(i % mask.length));
        }
        return "hw1:" + btoa(out);
    } catch (e) {
        return jsonStr;
    }
}

function _decodeStoragePayload(rawStr) {
    if (typeof rawStr !== "string" || !rawStr.startsWith("hw1:")) return rawStr;
    try {
        const mask = "HwMedVault2026";
        const bin = atob(rawStr.slice(4));
        let out = "";
        for (let i = 0; i < bin.length; i++) {
            out += String.fromCharCode(bin.charCodeAt(i) ^ mask.charCodeAt(i % mask.length));
        }
        return decodeURIComponent(escape(out));
    } catch (e) {
        return rawStr;
    }
}

function encryptLocal(key, value) {
    const serializeValue = (val) => {
        const rawJson = JSON.stringify(val);
        return (key && (key.startsWith("hawari_users") || key.startsWith("hawari_current_user")))
            ? _encodeStoragePayload(rawJson)
            : rawJson;
    };
    try {
        if (value === null || value === undefined) {
            localStorage.removeItem(key);
        } else {
            localStorage.setItem(key, serializeValue(value));
        }
    } catch (e) {
        if (e.name === 'QuotaExceededError' || e.code === 22 || (e.message && e.message.includes("exceeded"))) {
            try {
                // Safely clean ONLY non-critical temporary cache items, NEVER touch user tests, scores, or questions!
                Object.keys(localStorage).forEach(k => {
                    if (k.startsWith('hawari_temp_') || k.startsWith('hawari_cache_') || k.startsWith('pdf_page_cache_')) {
                        localStorage.removeItem(k);
                    }
                });
                localStorage.setItem(key, serializeValue(value));
            } catch (err) {
                try {
                    sessionStorage.setItem(key, serializeValue(value));
                } catch (sErr) {
                    console.warn("Storage quota full, unable to persist non-critical state locally.");
                }
            }
        } else {
            console.warn("Local save warning:", e);
        }
    }
}

function decryptLocal(key, defaultValue) {
    try {
        const val = localStorage.getItem(key) || sessionStorage.getItem(key);
        if (!val) return defaultValue;
        const decoded = _decodeStoragePayload(val);
        return JSON.parse(decoded);
    } catch (e) {
        console.error("Local load failed:", e);
        return defaultValue;
    }
}

// Network and cache performance instrumentation
window.HawariNetworkMetrics = window.HawariNetworkMetrics || {
    totalRequests: 0,
    GETRequests: 0,
    POSTRequests: 0,
    PATCHRequests: 0,
    DELETERequests: 0,

    questionBankRequests: 0,
    questionBankFullDownloads: 0,
    questionBankVersionChecks: 0,

    examListRequests: 0,
    examListVersionChecks: 0,

    profileReads: 0,

    progressWrites: 0,
    queuedWrites: 0,

    quizSubmissions: 0,

    deduplicatedRequests: 0,

    cacheHits: 0,
    cacheMisses: 0,

    successfulRequests: 0,
    failedRequests: 0,
    retryCount: 0,

    estimatedBytes: 0
};

async function supabaseRequest(path, options = {}) {
    const url = SUPABASE_CONFIG.url;
    const anonKey = SUPABASE_CONFIG.anonKey;
    if (!url || !anonKey) {
        console.warn("Supabase credentials missing.");
        return { success: false, status: 0, error: "Credentials missing" };
    }

    const bearerToken = await getValidSupabaseAccessToken();
    const tokenToUse = bearerToken || anonKey;

    const headers = {
        "apikey": anonKey,
        "Authorization": `Bearer ${tokenToUse}`,
        "Content-Type": "application/json",
        ...options.headers
    };

    const method = (options.method || "GET").toUpperCase();
    
    // Track network metrics
    window.HawariNetworkMetrics.totalRequests++;
    if (method === "GET") window.HawariNetworkMetrics.GETRequests++;
    else if (method === "POST") window.HawariNetworkMetrics.POSTRequests++;
    else if (method === "PATCH") window.HawariNetworkMetrics.PATCHRequests++;
    else if (method === "DELETE") window.HawariNetworkMetrics.DELETERequests++;

    if (path.includes("hawari_global_questions")) {
        window.HawariNetworkMetrics.questionBankRequests++;
        if (path.includes("select=group_name,last_updated")) {
            window.HawariNetworkMetrics.questionBankVersionChecks++;
        } else {
            window.HawariNetworkMetrics.questionBankFullDownloads++;
        }
    } else if (path.includes("hawari_course_quizzes") || path.includes("hawari_report_tasks")) {
        window.HawariNetworkMetrics.examListRequests++;
    } else if (path.includes("hawari_users")) {
        if (method === "GET") window.HawariNetworkMetrics.profileReads++;
        else window.HawariNetworkMetrics.progressWrites++;
    } else if (path.includes("hawari_quiz_results")) {
        if (method === "POST") window.HawariNetworkMetrics.quizSubmissions++;
    }

    try {
        const cleanPath = path.replace(/^\//, '');
        const directOriginUrl = `${url.replace(/\/$/, '')}/rest/v1/${cleanPath}`;

        // Route ALL requests (including POST RPCs) through same-origin Cloudflare Edge Proxy when available
        // to prevent ISP/DPI ERR_CONNECTION_CLOSED drops on direct *.supabase.co connections.
        const requestUrl = SUPABASE_CONFIG.proxyUrl
            ? `${SUPABASE_CONFIG.proxyUrl}/${cleanPath}`
            : directOriginUrl;

        let response;
        try {
            response = await fetch(requestUrl, {
                ...options,
                headers
            });
        } catch (fetchErr) {
            // If proxy fails due to network or not yet deployed, fallback directly to Supabase origin
            if (requestUrl !== directOriginUrl) {
                console.warn(`[SupabaseRequest] Proxy unreachable, falling back to direct origin for: ${cleanPath}`);
                response = await fetch(directOriginUrl, {
                    ...options,
                    headers
                });
            } else {
                // Single automatic retry after 350ms on transient ERR_CONNECTION_CLOSED / Failed to fetch
                await new Promise(r => setTimeout(r, 350));
                response = await fetch(directOriginUrl, {
                    ...options,
                    headers
                });
            }
        }

        // If proxy returned 404/405/5xx or an HTML SPA fallback page, fallback seamlessly to direct origin
        const respContentType = (response.headers && response.headers.get("content-type")) || "";
        if (
            requestUrl !== directOriginUrl &&
            (!response.ok && (response.status === 404 || response.status === 405 || response.status >= 500) ||
             respContentType.includes("text/html"))
        ) {
            console.warn(`[SupabaseRequest] Proxy returned ${response.status} (${respContentType}), fallback to direct origin: ${cleanPath}`);
            response = await fetch(directOriginUrl, {
                ...options,
                headers
            });
        }

        if (!response.ok) {
            const errText = await response.text();
            window.HawariNetworkMetrics.failedRequests++;
            console.error(`[SupabaseRequest] FAILED ${method} ${path} (${response.status}):`, errText);
            return { success: false, status: response.status, error: errText || `HTTP ${response.status}` };
        }

        window.HawariNetworkMetrics.successfulRequests++;

        if (method === "DELETE" || response.status === 204) {
            return { success: true, data: true };
        }
        const text = await response.text();
        if (!text || text.trim() === "") {
            return { success: true, data: [] };
        }

        if (text.trim().startsWith("<!DOCTYPE") || text.trim().startsWith("<html")) {
            window.HawariNetworkMetrics.failedRequests++;
            console.error(`[SupabaseRequest] Unexpected HTML response for ${method} ${path}`);
            return { success: false, status: 502, error: "Unexpected HTML response instead of JSON" };
        }
        
        window.HawariNetworkMetrics.estimatedBytes += text.length;

        try {
            return JSON.parse(text);
        } catch (jsonErr) {
            return { success: true, data: [] };
        }
    } catch (e) {
        window.HawariNetworkMetrics.failedRequests++;
        console.error(`[SupabaseRequest] Exception ${method} ${path}:`, e);
        return { success: false, status: 0, isNetworkError: true, error: e.message };
    }
}
if (typeof window !== "undefined") {
    window.supabaseRequest = supabaseRequest;
}

let globalQuestionsCache = [];

function mergeQuestionsWithGlobal(userQuestions, globalQuestions, group = state.activeGroup) {
    const activeCourse = (group || state.activeGroup || "infection").toLowerCase();
    const seed = getGroupQuestionsSeed(activeCourse);
    let template = (globalQuestions && Array.isArray(globalQuestions) && globalQuestions.length > 0)
        ? globalQuestions
        : seed;

    const isPrefixValid = activeCourse === "dermatology"
        ? (template.length > 0 && template[0].id && String(template[0].id).startsWith("q_derma_"))
        : activeCourse === "git"
            ? (template.length > 0 && template[0].id && !String(template[0].id).startsWith("q_derma_") && !String(template[0].id).startsWith("q_past_"))
            : (template.length > 0 && template[0].id && (
                String(template[0].id).startsWith("q_past_") ||
                String(template[0].id).startsWith("q_col") ||
                String(template[0].id).startsWith("q_college_")
            ));

    // Strict validation: Ensure template questions belong to the requested course
    if (template.length > 0 && template[0].id && !isPrefixValid) {
        console.warn(`[Merge] Template question mismatch for course "${activeCourse}". Overriding with course seed.`);
        template = seed;
    }

    const userMap = new Map();
    if (Array.isArray(userQuestions)) {
        userQuestions.forEach(q => {
            if (q && q.id) userMap.set(String(q.id), q);
        });
    }

    return template.map(gq => {
        const uq = userMap.get(String(gq.id)) || {};
        return {
            id: gq.id,
            source: gq.source,
            topic: gq.topic,
            text: gq.text,
            options: gq.options,
            correctOption: gq.correctOption,
            explanation: gq.explanation,
            status: uq.status || "unused",
            marked: uq.marked || false,
            notes: uq.notes || "",
            highlightedHtml: uq.highlightedHtml || "",
            userAnswer: uq.userAnswer !== undefined ? uq.userAnswer : null
        };
    });
}

/* ==========================================================================
   HAWARI MULTI-COURSE QUESTION-BANK & EXAM CACHING ENGINE
   Isolated for: "infection" & "dermatology"
   Layer 1: In-Memory Cache (0ms latency)
   Layer 2: IndexedDB Persistence (hawari_question_cache)
   Layer 3: Lightweight Cloud Version Check (~48-60 bytes)
   Layer 4: Full Cloud Question Bank Download (Only when missing/stale)
   Layer 5: Published Exams / Quizzes Separate Cache (Short 90s TTL)
   Layer 6: Persistent Write-Behind Sync Queue
   Layer 7: Cross-Tab Invalidation via BroadcastChannel
   ========================================================================== */

const QUESTION_CACHE_DB_NAME = "hawari_question_cache";
const QUESTION_CACHE_STORE_NAME = "question_banks";
const QUESTION_BANK_VERSION_CHECK_TTL_MS = 60 * 1000; // 60 seconds TTL (lightweight background version check ensures instant question bank updates)
const PUBLISHED_EXAMS_CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes TTL for published exams & reports (prevents silent bandwidth egress) // 90 seconds short TTL for published exams

// Global in-memory caches
window.HawariQuestionCacheMemory = window.HawariQuestionCacheMemory || { infection: null, dermatology: null, git: null };
window.HawariExamCacheMemory = window.HawariExamCacheMemory || { infection: null, dermatology: null, git: null };
window.HawariQuestionLoadPromises = window.HawariQuestionLoadPromises || {};
window.HawariExamLoadPromises = window.HawariExamLoadPromises || {};

window.HawariCacheMetricsByGroup = window.HawariCacheMetricsByGroup || {
    infection: { memoryHits: 0, indexedDBHits: 0, cloudVersionChecks: 0, fullCloudDownloads: 0, deduplicatedRequests: 0, cacheUpdates: 0 },
    dermatology: { memoryHits: 0, indexedDBHits: 0, cloudVersionChecks: 0, fullCloudDownloads: 0, deduplicatedRequests: 0, cacheUpdates: 0 },
    git: { memoryHits: 0, indexedDBHits: 0, cloudVersionChecks: 0, fullCloudDownloads: 0, deduplicatedRequests: 0, cacheUpdates: 0 }
};

// Cross-tab broadcast channel for instant cache invalidation
const questionBankSyncChannel = typeof BroadcastChannel !== "undefined"
    ? new BroadcastChannel("hawari-question-bank-sync")
    : null;

if (questionBankSyncChannel) {
    questionBankSyncChannel.onmessage = (event) => {
        if (!event || !event.data) return;
        const { type, group, version } = event.data;
        if (type === "QUESTION_BANK_UPDATED" && group) {
            console.log(`[QuestionCache] Broadcast received: ${group} question bank updated to v${version}.`);
            if (window.HawariQuestionCacheMemory[group]) {
                delete window.HawariQuestionCacheMemory[group];
            }
            if (state && state.activeGroup === group && !state.activeQuiz) {
                fetchGlobalQuestions(group, true);
            }
        } else if (type === "EXAM_LIST_UPDATED" && group) {
            console.log(`[ExamCache] Broadcast received: ${group} exams updated. Revalidating...`);
            if (window.HawariExamCacheMemory[group]) {
                delete window.HawariExamCacheMemory[group];
            }
            if (state && state.activeGroup === group) {
                fetchCourseQuizzes(group, true);
                fetchReportTasksFromCloud(group, true);
            }
        }
    };
}

// Open / initialize IndexedDB
function openQuestionCacheDB() {
    return new Promise((resolve) => {
        if (typeof indexedDB === "undefined") {
            return resolve(null);
        }
        try {
            const request = indexedDB.open(QUESTION_CACHE_DB_NAME, 1);
            request.onupgradeneeded = (e) => {
                const db = e.target.result;
                if (!db.objectStoreNames.contains(QUESTION_CACHE_STORE_NAME)) {
                    db.createObjectStore(QUESTION_CACHE_STORE_NAME, { keyPath: "groupName" });
                }
            };
            request.onsuccess = (e) => resolve(e.target.result);
            request.onerror = (e) => {
                console.warn("[QuestionCache] IndexedDB open error:", e.target ? e.target.error : e);
                resolve(null);
            };
        } catch (err) {
            console.warn("[QuestionCache] IndexedDB open exception:", err);
            resolve(null);
        }
    });
}

// Read from IndexedDB
async function getCachedQuestionBank(groupName) {
    try {
        const db = await openQuestionCacheDB();
        if (!db) return null;
        return new Promise((resolve) => {
            const tx = db.transaction(QUESTION_CACHE_STORE_NAME, "readonly");
            const store = tx.objectStore(QUESTION_CACHE_STORE_NAME);
            const req = store.get(groupName);
            req.onsuccess = () => {
                const record = req.result;
                if (record && Array.isArray(record.questions) && record.questions.length > 0) {
                    resolve(record);
                } else {
                    resolve(null);
                }
            };
            req.onerror = () => resolve(null);
        });
    } catch (e) {
        console.warn(`[QuestionCache] Error reading ${groupName} from IndexedDB:`, e);
        return null;
    }
}

// Write to IndexedDB
async function setCachedQuestionBank(groupName, data) {
    try {
        const db = await openQuestionCacheDB();
        if (!db) return false;
        return new Promise((resolve) => {
            const tx = db.transaction(QUESTION_CACHE_STORE_NAME, "readwrite");
            const store = tx.objectStore(QUESTION_CACHE_STORE_NAME);
            const record = {
                groupName: groupName,
                version: data.version || Date.now(),
                generatedAt: data.generatedAt || Date.now(),
                lastCheckedAt: data.lastCheckedAt || Date.now(),
                questionCount: data.questions ? data.questions.length : 0,
                questions: data.questions || []
            };
            store.put(record);
            tx.oncomplete = () => resolve(true);
            tx.onerror = () => resolve(false);
        });
    } catch (e) {
        console.warn(`[QuestionCache] Error writing ${groupName} to IndexedDB:`, e);
        return false;
    }
}

// Background lightweight version revalidator (Stale-While-Revalidate: ~48-60 bytes metadata only)
async function revalidateQuestionBankVersion(group, cachedVersion) {
    const metrics = window.HawariCacheMetricsByGroup[group] || window.HawariCacheMetricsByGroup.infection;
    metrics.cloudVersionChecks++;
    console.log(`[QuestionCache] Background version check for course "${group}" (cached: ${cachedVersion})...`);

    const markChecked = async () => {
        const now = Date.now();
        if (window.HawariQuestionCacheMemory[group]) {
            window.HawariQuestionCacheMemory[group].lastCheckedAt = now;
        }
        const existing = await getCachedQuestionBank(group);
        if (existing) {
            existing.lastCheckedAt = now;
            await setCachedQuestionBank(group, existing);
        }
    };

    try {
        let serverVersion = null;
        try {
            const rpcRes = await supabaseRequest(`rpc/get_question_bank_version`, {
                method: "POST",
                body: JSON.stringify({ p_group: group })
            });
            if (rpcRes !== null && rpcRes !== undefined && !isNaN(Number(rpcRes)) && Number(rpcRes) > 0) {
                serverVersion = Number(rpcRes);
            }
        } catch (rpcErr) {}
        if (!serverVersion) {
            const checkRes = await supabaseRequest(`hawari_global_questions?group_name=eq.${group}&select=group_name,last_updated`);
            if (checkRes && Array.isArray(checkRes) && checkRes.length > 0) {
                serverVersion = checkRes[0].last_updated;
            }
        }

        if (serverVersion && String(serverVersion) !== String(cachedVersion)) {
            console.log(`[QuestionCache] VERSION CHANGED for ${group}: cached ${cachedVersion} != server ${serverVersion}. Downloading updated question bank in background...`);
            await downloadFullQuestionBankFromCloud(group, serverVersion);
        } else if (serverVersion) {
            console.log(`[QuestionCache] Version UNCHANGED for course ${group} (${cachedVersion}). Cache is valid.`);
            await markChecked();
        } else {
            await markChecked();
        }
    } catch (e) {
        console.warn(`[QuestionCache] Background version check skipped/fallback for ${group}:`, e);
        await markChecked();
    }
}

// Full download from Supabase with zero-leakage question sanitization for students
async function downloadFullQuestionBankFromCloud(group, targetVersion = null) {
    const metrics = window.HawariCacheMetricsByGroup[group] || window.HawariCacheMetricsByGroup.infection;
    metrics.fullCloudDownloads++;
    console.log(`[QuestionCache] FULL DOWNLOAD executing for course "${group}"...`);
    try {
        let loadedQuestions = [];
        let version = targetVersion || Date.now();
        const isAdmin = state.currentUser && (state.currentUser.role === "admin" || state.currentUser.role === "instructor" || state.currentUser.is_admin === true);

        // 1. If Admin, fetch master bank with answers/explanations via Zero-Trust Admin RPC first, then direct table fallback
        if (isAdmin) {
            try {
                const adminRpcRes = await supabaseRequest("rpc/admin_get_master_questions_rpc", {
                    method: "POST",
                    body: JSON.stringify({
                        p_admin_email: (state.currentUser.email || "").trim().toLowerCase(),
                        p_admin_hash: state.currentUser.password || "",
                        p_group: group
                    })
                });
                if (adminRpcRes && adminRpcRes.success && Array.isArray(adminRpcRes.questions) && adminRpcRes.questions.length > 0) {
                    version = adminRpcRes.last_updated || version;
                    loadedQuestions = adminRpcRes.questions;
                    console.log(`[QuestionCache] Admin master RPC fetch SUCCESS: ${loadedQuestions.length} questions loaded with full answers.`);
                }
            } catch (adminRpcErr) {
                console.warn("[QuestionCache] Admin master RPC notice:", adminRpcErr.message);
            }

            if (loadedQuestions.length === 0) {
                try {
                    let bearerToken = await getValidSupabaseAccessToken();
                    if (!bearerToken && state.currentUser.email) {
                        try {
                            const sess = await getValidSupabaseSession();
                            if (sess?.access_token) bearerToken = sess.access_token;
                        } catch(e) {}
                    }
                    const records = await supabaseRequest(`hawari_global_questions?group_name=eq.${group}`);
                    if (records && Array.isArray(records) && records.length > 0 && Array.isArray(records[0].questions) && records[0].questions.length > 0) {
                        version = records[0].last_updated || version;
                        loadedQuestions = records[0].questions;
                        console.log(`[QuestionCache] Admin master fetch SUCCESS: ${loadedQuestions.length} questions loaded with full answers.`);
                    }
                } catch (adminFetchErr) {
                    console.warn("[QuestionCache] Admin master fetch fallback:", adminFetchErr.message);
                }
            }
        }

        // 2. Fallback to sanitized questions RPC for students (or if admin master fetch returned nothing)
        if (loadedQuestions.length === 0) {
            try {
                const rpcRes = await supabaseRequest(`rpc/get_sanitized_questions`, {
                    method: "POST",
                    body: JSON.stringify({ p_group: group })
                });
                if (rpcRes && Array.isArray(rpcRes) && rpcRes.length > 0) {
                    loadedQuestions = rpcRes;
                }
            } catch (rpcErr) {
                console.warn("[QuestionCache] Sanitized RPC fallback:", rpcErr.message);
            }
        }

        // 3. Fallback to direct table query with client-side sanitization
        if (loadedQuestions.length === 0) {
            try {
                const records = await supabaseRequest(`hawari_global_questions?group_name=eq.${group}`);
                if (records && Array.isArray(records) && records.length > 0 && Array.isArray(records[0].questions) && records[0].questions.length > 0) {
                    version = records[0].last_updated || version;
                    loadedQuestions = records[0].questions.map(q => ({
                        id: q.id,
                        source: q.source,
                        topic: q.topic,
                        text: q.text,
                        options: q.options,
                        ...(isAdmin ? { correctOption: q.correctOption, explanation: q.explanation } : {})
                    }));
                }
            } catch (fallbackErr) {
                console.warn("[QuestionCache] Direct fallback query error:", fallbackErr.message);
            }
        }

        // 4. Admin Safety Guard: If Admin and cloud query didn't return answers, preserve existing in-memory / IndexedDB master questions
        if (isAdmin && (loadedQuestions.length === 0 || loadedQuestions.every(q => q.correctOption === undefined))) {
            const memQuestions = window.HawariQuestionCacheMemory[group]?.questions || [];
            if (memQuestions.some(q => q.correctOption !== undefined)) {
                console.log("[QuestionCache] Admin Guard: Preserving in-memory master questions with answers.");
                loadedQuestions = memQuestions;
            } else {
                const idbRecord = await getCachedQuestionBank(group);
                if (idbRecord?.questions?.some(q => q.correctOption !== undefined)) {
                    console.log("[QuestionCache] Admin Guard: Restoring master questions with answers from IndexedDB.");
                    loadedQuestions = idbRecord.questions;
                    version = idbRecord.version || version;
                }
            }
        }

        if (loadedQuestions.length > 0) {
            // 1. Update In-Memory
            window.HawariQuestionCacheMemory[group] = {
                groupName: group,
                version: version,
                lastCheckedAt: Date.now(),
                generatedAt: Date.now(),
                questionCount: loadedQuestions.length,
                questions: loadedQuestions
            };
            
            // 2. Update IndexedDB
            await setCachedQuestionBank(group, window.HawariQuestionCacheMemory[group]);
            
            // 3. Update globalQuestionsCache and live UI if this is the active course
            if (state && state.activeGroup === group) {
                globalQuestionsCache = loadedQuestions;
                if (state.currentUser) {
                    loadUserSpecificProgress(state.currentUser.email);
                    if (state.activeView === "dashboard" || !state.activeView) {
                        renderDashboard();
                    } else if (state.activeView === "generate-test") {
                        renderGenerateTest();
                    } else if (state.activeView === "my-tests") {
                        renderMyTests();
                    }
                }
            }
            metrics.cacheUpdates++;
            console.log(`[QuestionCache] CACHE UPDATED for ${group}: ${loadedQuestions.length} questions, version ${version}`);
            
            // 4. Notify other tabs via BroadcastChannel & localStorage
            if (questionBankSyncChannel) {
                questionBankSyncChannel.postMessage({
                    type: "QUESTION_BANK_UPDATED",
                    group: group,
                    version: version
                });
            }
            try {
                localStorage.setItem("hawari_qb_sync_" + group, String(version));
            } catch (e) {}

            return loadedQuestions;
        } else {
            return [];
        }
    } catch (e) {
        console.error(`[QuestionCache] Full cloud download failed for ${group}:`, e);
        return [];
    }
}

// Multi-layer fetch entrypoint with synchronous Memory check & async request deduplication
async function fetchGlobalQuestions(group, forceRefresh = false) {
    if (!group) return globalQuestionsCache;

    const metrics = window.HawariCacheMetricsByGroup[group] || window.HawariCacheMetricsByGroup.infection;

    // LAYER 1: In-Memory Cache (must be non-empty)
    const mem = window.HawariQuestionCacheMemory[group];
    if (mem && mem.questions && Array.isArray(mem.questions) && mem.questions.length > 0 && !forceRefresh) {
        if (state && state.activeGroup === group) {
            globalQuestionsCache = mem.questions;
        }
        metrics.memoryHits++;
        window.HawariNetworkMetrics.cacheHits++;
        console.log(`[QuestionCache] Memory HIT for course "${group}" (${mem.questions.length} questions)`);

        // Non-blocking background revalidation after TTL
        if (forceRefresh || (Date.now() - (mem.lastCheckedAt || 0) > QUESTION_BANK_VERSION_CHECK_TTL_MS)) {
            revalidateQuestionBankVersion(group, mem.version);
        }
        return mem.questions;
    }

    // Request deduplication for inflight fetches
    if (window.HawariQuestionLoadPromises[group]) {
        metrics.deduplicatedRequests++;
        window.HawariNetworkMetrics.deduplicatedRequests++;
        return window.HawariQuestionLoadPromises[group];
    }

    const asyncFetchOperation = async () => {
        try {
            // LAYER 2: IndexedDB Cache (must be non-empty)
            const idbRecord = await getCachedQuestionBank(group);
            if (idbRecord && idbRecord.questions && Array.isArray(idbRecord.questions) && idbRecord.questions.length > 0 && !forceRefresh) {
                if (state && state.activeGroup === group) {
                    globalQuestionsCache = idbRecord.questions;
                }
                window.HawariQuestionCacheMemory[group] = idbRecord;
                metrics.indexedDBHits++;
                window.HawariNetworkMetrics.cacheHits++;
                console.log(`[QuestionCache] IndexedDB HIT for course "${group}" (${idbRecord.questions.length} questions, v${idbRecord.version})`);

                // Cold start: serve cached questions immediately (0ms UX), and trigger non-blocking background revalidation
                if (forceRefresh || !idbRecord.lastCheckedAt || (Date.now() - idbRecord.lastCheckedAt > QUESTION_BANK_VERSION_CHECK_TTL_MS)) {
                    revalidateQuestionBankVersion(group, idbRecord.version);
                }
                return idbRecord.questions;
            }

            // LAYER 3 & 4: Cold Load / Full Cloud Download
            window.HawariNetworkMetrics.cacheMisses++;
            return await downloadFullQuestionBankFromCloud(group);
        } finally {
            delete window.HawariQuestionLoadPromises[group];
        }
    };

    const inflightPromise = asyncFetchOperation();
    window.HawariQuestionLoadPromises[group] = inflightPromise;
    return inflightPromise;
}

// Background Question Bank Prefetch (runs on login / course load without blocking UI)
function prefetchQuestionBank(group) {
    if (!group) return;
    setTimeout(() => {
        fetchGlobalQuestions(group).catch(err => {
            console.warn(`[QuestionCache] Background prefetch warning for ${group}:`, err);
        });
    }, 150);
}

// Persistent Write-Behind Sync Queue
const SYNC_QUEUE_KEY = "hawari_pending_sync_queue";

function getPendingSyncQueue() {
    try {
        const raw = localStorage.getItem(SYNC_QUEUE_KEY);
        return raw ? JSON.parse(raw) : [];
    } catch (e) {
        return [];
    }
}

function savePendingSyncQueue(queue) {
    try {
        localStorage.setItem(SYNC_QUEUE_KEY, JSON.stringify(queue));
    } catch (e) {}
}

function enqueueSyncItem(item) {
    const queue = getPendingSyncQueue();
    const existingIdx = queue.findIndex(q => q.id === item.id && q.entityType === item.entityType);
    const enrichedItem = {
        ...item,
        updatedAt: item.updatedAt || Date.now(),
        retryCount: 0,
        createdAt: item.createdAt || Date.now()
    };
    if (existingIdx >= 0) {
        queue[existingIdx] = enrichedItem;
    } else {
        queue.push(enrichedItem);
    }
    savePendingSyncQueue(queue);
    window.HawariNetworkMetrics.queuedWrites++;
    scheduleQueueFlush(2000);
}

function enqueuePendingSync(item) {
    return enqueueSyncItem(item);
}

function enqueueOfflineSync(table, operation, payload) {
    if (table === "hawari_users") {
        if (operation === "DELETE") {
            const email = (payload && payload.email) ? payload.email : "";
            const group = (payload && payload.group_name) ? payload.group_name : (state.activeGroup || "infection");
            if (email) {
                enqueueSyncItem({
                    entityType: "user_deletion",
                    id: `del_${email}_${group}_${Date.now()}`,
                    email: email,
                    group: group,
                    payload: { email, group_name: group }
                });
            }
        } else {
            const records = Array.isArray(payload) ? payload : [payload];
            records.forEach(rec => {
                if (rec && rec.email) {
                    const group = rec.group_name || state.activeGroup || "infection";
                    enqueueSyncItem({
                        entityType: "student_progress",
                        id: `progress_${rec.email}_${group}_${Date.now()}`,
                        email: rec.email,
                        group: group,
                        payload: rec
                    });
                }
            });
        }
    }
}

let queueFlushTimer = null;
let isFlushingQueue = false;

function scheduleQueueFlush(delayMs = 2500) {
    if (queueFlushTimer) clearTimeout(queueFlushTimer);
    queueFlushTimer = setTimeout(() => {
        flushPendingSyncQueue();
    }, delayMs);
}

async function flushPendingSyncQueue() {
    if (isFlushingQueue || (typeof navigator !== "undefined" && !navigator.onLine)) return;
    const queue = getPendingSyncQueue();
    if (queue.length === 0) return;

    isFlushingQueue = true;
    const remainingQueue = [];

    for (const item of queue) {
        try {
            if (item.entityType === "quiz_result") {
                await saveQuizResultToCloud(item.payload, true);
            } else if (item.entityType === "user_progress" || item.entityType === "student_progress") {
                const rec = item.payload || {};
                const email = normalizeEmail(rec.email || item.email || "");
                const group = (rec.group_name || item.group || state.activeGroup || "infection").toLowerCase();
                if (email) {
                    const rpcRes = await supabaseRequest("rpc/update_user_progress_rpc", {
                        method: "POST",
                        body: JSON.stringify({
                            p_user_email: email,
                            p_group: group,
                            p_tests: Array.isArray(rec.tests) ? rec.tests : null,
                            p_notebook_notes: Array.isArray(rec.notebook_notes) ? rec.notebook_notes : null,
                            p_flashcards: Array.isArray(rec.flashcards) ? rec.flashcards : null,
                            p_questions: Array.isArray(rec.questions) ? rec.questions : null,
                            p_report_task_progress: (rec.report_task_progress && typeof rec.report_task_progress === "object") ? rec.report_task_progress : null,
                            p_last_updated: rec.last_updated || Date.now(),
                            p_password_hash: (state.currentUser && isSameEmail(state.currentUser.email, email) ? state.currentUser.password : "") || rec.password_hash || ""
                        })
                    });
                    if (rpcRes && rpcRes.isNetworkError) {
                        throw new Error(rpcRes.error || "Network error");
                    }
                }
            } else if (item.entityType === "user_deletion") {
                const bearer = await getValidSupabaseAccessToken();
                if (bearer) {
                    await supabaseRequest(`hawari_users?email=eq.${encodeURIComponent(item.email)}&group_name=eq.${encodeURIComponent(item.group)}`, {
                        method: "DELETE"
                    });
                }
            }
            console.log(`[SyncQueue] Successfully synced ${item.entityType} (${item.id})`);
        } catch (err) {
            console.warn(`[SyncQueue] Failed sync attempt for ${item.id}:`, err);
            item.retryCount = (item.retryCount || 0) + 1;
            window.HawariNetworkMetrics.retryCount++;
            if (item.retryCount < 5) {
                remainingQueue.push(item);
            } else {
                console.error(`[SyncQueue] Dropping item ${item.id} after 5 failed retries.`);
            }
        }
    }

    savePendingSyncQueue(remainingQueue);
    isFlushingQueue = false;

    if (remainingQueue.length > 0) {
        scheduleQueueFlush(10000);
    }
}

if (typeof window !== "undefined") {
    window.addEventListener("online", () => {
        console.log("[SyncQueue] Network online. Flushing pending sync queue...");
        flushPendingSyncQueue();
    });
}

// Development debug helpers
window.debugQuestionCache = function() {
    const groups = ["infection", "dermatology", "git"];
    const results = {};

    groups.forEach(grp => {
        const mem = window.HawariQuestionCacheMemory[grp];
        let cacheAgeStr = "N/A";
        let statusStr = "COLD";

        if (mem && mem.lastCheckedAt) {
            const diffMs = Date.now() - mem.lastCheckedAt;
            const mins = Math.floor(diffMs / 60000);
            const hours = Math.floor(mins / 60);
            cacheAgeStr = hours > 0 ? `${hours}h ${mins % 60}m` : `${mins}m ${Math.round((diffMs % 60000) / 1000)}s`;
            statusStr = diffMs > QUESTION_BANK_VERSION_CHECK_TTL_MS ? "STALE" : "FRESH";
        }

        const metrics = window.HawariCacheMetricsByGroup[grp] || {
            memoryHits: 0,
            indexedDBHits: 0,
            fullCloudDownloads: 0,
            cloudVersionChecks: 0,
            deduplicatedRequests: 0
        };

        results[grp] = {
            course: grp.toUpperCase(),
            questions: mem ? mem.questionCount : 0,
            cachedVersion: mem ? mem.version : "N/A",
            cacheAge: cacheAgeStr,
            status: statusStr,
            memoryHits: metrics.memoryHits,
            indexedDBHits: metrics.indexedDBHits,
            fullDownloads: metrics.fullCloudDownloads,
            versionChecks: metrics.cloudVersionChecks,
            deduplicated: metrics.deduplicatedRequests
        };
    });

    console.group("=== HAWARI QUESTION CACHE DIAGNOSTICS ===");
    console.table(results);
    console.groupEnd();

    // Published Exam Cache
    const examCacheInfo = {};
    groups.forEach(grp => {
        const memExam = window.HawariExamCacheMemory && window.HawariExamCacheMemory[grp];
        examCacheInfo[grp] = {
            course: grp.toUpperCase(),
            cachedQuizzes: memExam && memExam.quizzes ? memExam.quizzes.length : 0,
            cachedReportTasks: memExam && memExam.reportTasks ? memExam.reportTasks.length : 0,
            lastCheckedAge: memExam && memExam.lastCheckedAt ? `${Math.round((Date.now() - memExam.lastCheckedAt)/1000)}s ago` : "N/A",
            status: memExam && (Date.now() - memExam.lastCheckedAt < PUBLISHED_EXAMS_CACHE_TTL_MS) ? "FRESH" : "STALE/EMPTY"
        };
    });
    console.group("=== HAWARI PUBLISHED EXAMS CACHE ===");
    console.table(examCacheInfo);
    console.groupEnd();

    // Sync Queue Status
    const queue = getPendingSyncQueue();
    console.group(`=== STUDENT SYNC QUEUE (${queue.length} pending writes) ===`);
    if (queue.length > 0) {
        console.table(queue.map(q => ({
            id: q.id,
            type: q.entityType,
            email: q.email,
            retries: q.retryCount,
            age: `${Math.round((Date.now() - q.createdAt)/1000)}s`
        })));
    } else {
        console.log("Sync queue is empty. All local state synchronized.");
    }
    console.groupEnd();

    return {
        questions: results,
        exams: examCacheInfo,
        pendingQueueCount: queue.length
    };
};

window.debugNetworkMetrics = function() {
    console.group("=== HAWARI SUPABASE NETWORK METRICS ===");
    console.table(window.HawariNetworkMetrics);
    console.groupEnd();
    return window.HawariNetworkMetrics;
};

// Global helper to forcibly purge question bank cache & re-fetch latest questions from Supabase
window.refreshQuestionCache = async function(group = state.activeGroup || "infection") {
    console.log(`[QuestionCache] Manual refresh triggered for course "${group}"...`);
    if (window.HawariQuestionCacheMemory) {
        delete window.HawariQuestionCacheMemory[group];
    }
    try {
        const db = await openQuestionCacheDB();
        if (db) {
            const tx = db.transaction(QUESTION_CACHE_STORE_NAME, "readwrite");
            tx.objectStore(QUESTION_CACHE_STORE_NAME).delete(group);
            await new Promise((res) => { tx.oncomplete = res; tx.onerror = res; });
        }
    } catch (e) {
        console.warn("[QuestionCache] Manual cache purge error:", e);
    }
    const freshQuestions = await fetchGlobalQuestions(group, true);
    if (state && state.currentUser) {
        loadUserSpecificProgress(state.currentUser.email);
        if (state.activeView === "generate-test") renderGenerateTest();
        else if (state.activeView === "dashboard" || !state.activeView) renderDashboard();
        else if (state.activeView === "my-tests") renderMyTests();
    }
    if (typeof showToast === "function") {
        showToast("تم تحديث الكاش", `تم تحديث بنك الأسئلة بالكامل (${freshQuestions.length} سؤال متاح الآن).`, "success");
    }
    return freshQuestions.length;
};

async function saveGlobalQuestionsToCloud() {
    const group = state.activeGroup;
    if (!group) return;

    if (!state.questions || !Array.isArray(state.questions) || state.questions.length === 0) {
        console.warn("[Sync] saveGlobalQuestionsToCloud aborted: state.questions is empty!");
        return;
    }

    // Strip student-specific answers/status from global template
    const cleanQuestions = state.questions.map(q => {
        return {
            id: q.id,
            source: q.source,
            topic: q.topic,
            text: q.text,
            options: q.options,
            correctOption: q.correctOption,
            explanation: q.explanation
        };
    });

    // Safety Guard: NEVER overwrite cloud questions if cleanQuestions are missing correctOption
    const hasAnyAnswers = cleanQuestions.some(q => q.correctOption !== undefined && q.correctOption !== null && String(q.correctOption).trim() !== "");
    if (!hasAnyAnswers) {
        console.error("[Sync] ABORTED saveGlobalQuestionsToCloud: Refusing to overwrite cloud bank because questions have undefined/empty correctOption!");
        showToast("تنبيه أمان", "تعذر حفظ بنك الأسئلة لأن الإجابات غير محملة. يرجى إعادة تسجيل الدخول كمسؤول.", "warning");
        return;
    }

    const newVersion = Date.now();
    const payload = {
        group_name: group,
        questions: cleanQuestions,
        last_updated: newVersion
    };

    try {
        let saveRes = await supabaseRequest("rpc/admin_save_master_questions_rpc", {
            method: "POST",
            body: JSON.stringify({
                p_admin_email: (state.currentUser && state.currentUser.email ? state.currentUser.email : "").trim().toLowerCase(),
                p_admin_hash: (state.currentUser && state.currentUser.password ? state.currentUser.password : ""),
                p_group: group,
                p_questions: cleanQuestions,
                p_last_updated: newVersion
            })
        });

        if (!saveRes || saveRes.success !== true) {
            saveRes = await supabaseRequest("hawari_global_questions", {
                method: "POST",
                headers: {
                    "Prefer": "resolution=merge-duplicates"
                },
                body: JSON.stringify(payload)
            });
        }

        if (saveRes && saveRes.success === false) {
            console.error("[Sync] Failed to save questions to Supabase:", saveRes.error || saveRes.status);
            showToast("فشل الحفظ في السحابة", "تعذر حفظ بنك الأسئلة في السيرفر. تحقق من صلاحيات المشرف.", "danger");
            return;
        }
        
        // Update local memory and IndexedDB caches immediately
        window.HawariQuestionCacheMemory[group] = {
            groupName: group,
            version: newVersion,
            lastCheckedAt: Date.now(),
            generatedAt: Date.now(),
            questionCount: cleanQuestions.length,
            questions: cleanQuestions
        };
        await setCachedQuestionBank(group, window.HawariQuestionCacheMemory[group]);
        globalQuestionsCache = cleanQuestions;

        // Broadcast invalidation across tabs
        if (questionBankSyncChannel) {
            questionBankSyncChannel.postMessage({
                type: "QUESTION_BANK_UPDATED",
                group: group,
                version: newVersion
            });
        }
        try {
            localStorage.setItem("hawari_qb_sync_" + group, String(newVersion));
        } catch (e) {}

        console.log(`[Sync] Saved global questions template to cloud for course ${group} (version ${newVersion})`);
        showToast("تم الحفظ بنجاح", `تم حفظ وتحديث بنك الأسئلة بنجاح (${cleanQuestions.length} سؤال).`, "success");
    } catch (e) {
        console.error("[Sync] Failed to save global questions to cloud:", e);
        showToast("خطأ غير متوقع", "حدث خطأ أثناء حفظ بنك الأسئلة.", "danger");
    }
}

// ==========================================
// PUBLISHED EXAMS / TESTS CACHING & FRESHNESS
// ==========================================

async function fetchReportTasksFromCloud(group, forceRefresh = false) {
    if (!group) return;
    const cleanGroup = group.toLowerCase().trim();

    // 1. In-memory check (30 minutes TTL)
    const memExam = window.HawariExamCacheMemory[cleanGroup];
    if (memExam && memExam.reportTasks && !forceRefresh) {
        state.reportTasks = memExam.reportTasks;
        if (Date.now() - (memExam.lastCheckedReportTasksAt || 0) > PUBLISHED_EXAMS_CACHE_TTL_MS) {
            revalidateReportTasks(cleanGroup);
        }
        return state.reportTasks;
    }

    // 2. Persistent storage check (Instant 0ms render, 0 KB egress)
    if (!forceRefresh) {
        try {
            const cachedRaw = localStorage.getItem(`hawari_cached_reports_${cleanGroup}`);
            if (cachedRaw) {
                const parsed = JSON.parse(cachedRaw);
                if (Array.isArray(parsed) && parsed.length > 0) {
                    state.reportTasks = parsed;
                    window.HawariExamCacheMemory[cleanGroup] = window.HawariExamCacheMemory[cleanGroup] || {};
                    window.HawariExamCacheMemory[cleanGroup].reportTasks = parsed;
                    const lastChecked = Number(localStorage.getItem(`hawari_cached_reports_checked_${cleanGroup}`)) || 0;
                    window.HawariExamCacheMemory[cleanGroup].lastCheckedReportTasksAt = lastChecked;

                    // If stale (> 30 minutes), trigger background lightweight revalidation
                    if (Date.now() - lastChecked > PUBLISHED_EXAMS_CACHE_TTL_MS) {
                        revalidateReportTasks(cleanGroup);
                    }
                    console.log(`[ExamCache] Loaded ${parsed.length} report tasks from persistent cache for ${cleanGroup} (0 KB egress)`);
                    return state.reportTasks;
                }
            }
        } catch (e) {
            console.warn("[ExamCache] Local report tasks cache read error:", e);
        }
    }

    // 3. First time or force refresh: full download
    await downloadFullReportTasks(cleanGroup);
    return state.reportTasks;
}

async function revalidateReportTasks(group) {
    if (!group) return;
    const cleanGroup = group.toLowerCase().trim();
    try {
        // Ultra-lightweight metadata query (< 1.5 KB metadata instead of 495 KB full payload)
        const meta = await supabaseRequest(`hawari_report_tasks?group_name=eq.${encodeURIComponent(cleanGroup)}&select=id,date_created,title,time_limit,updated_at&order=id.asc`);
        if (meta && Array.isArray(meta)) {
            const fingerprint = meta.map(r => `${r.id}:${r.updated_at || r.date_created}:${r.title}:${r.time_limit}`).join('|');
            const cachedFingerprint = localStorage.getItem(`hawari_cached_reports_meta_${cleanGroup}`);

            if (cachedFingerprint && cachedFingerprint === fingerprint && state.reportTasks && state.reportTasks.length > 0) {
                // UNCHANGED! 0 KB egress!
                const now = Date.now();
                window.HawariExamCacheMemory[cleanGroup] = window.HawariExamCacheMemory[cleanGroup] || {};
                window.HawariExamCacheMemory[cleanGroup].lastCheckedReportTasksAt = now;
                try {
                    localStorage.setItem(`hawari_cached_reports_checked_${cleanGroup}`, String(now));
                } catch (e) {}
                console.log(`[ExamCache] Report tasks UNCHANGED for ${cleanGroup}. 0 KB downloaded.`);
                return;
            }

            console.log(`[ExamCache] Report tasks changed or new reports published for ${cleanGroup}. Downloading full update...`);
            await downloadFullReportTasks(cleanGroup, fingerprint);
        }
    } catch (e) {
        console.warn("[ExamCache] Background revalidate report tasks failed:", e);
    }
}

async function downloadFullReportTasks(group, targetFingerprint = null) {
    if (!group) return;
    const cleanGroup = group.toLowerCase().trim();
    try {
        const opts = SUPABASE_CONFIG.proxyUrl ? { headers: { 'x-hawari-purge': '1' } } : undefined;
        const records = await supabaseRequest(`hawari_report_tasks?group_name=eq.${encodeURIComponent(cleanGroup)}`, opts);
        if (records && Array.isArray(records)) {
            const isAdmin = isUserAdmin(state.currentUser);
            const mapped = records.map(row => {
                const rawQs = Array.isArray(row.question_ids) ? row.question_ids : [];
                const safeQuestions = isAdmin ? rawQs : rawQs.map(q => {
                    const { correctOption, explanation, ...safeQ } = q;
                    return safeQ;
                });
                return {
                    id: row.id,
                    title: row.title,
                    duration: row.time_limit,
                    questions: safeQuestions,
                    dateCreated: row.date_created,
                    updatedAt: row.updated_at
                };
            });

            state.reportTasks = mapped;
            const now = Date.now();
            window.HawariExamCacheMemory[cleanGroup] = window.HawariExamCacheMemory[cleanGroup] || {};
            window.HawariExamCacheMemory[cleanGroup].reportTasks = mapped;
            window.HawariExamCacheMemory[cleanGroup].lastCheckedReportTasksAt = now;

            const fingerprint = targetFingerprint || records.map(r => `${r.id}:${r.updated_at || r.date_created}:${r.title}:${r.time_limit}`).join('|');

            try {
                localStorage.setItem(`hawari_cached_reports_${cleanGroup}`, JSON.stringify(mapped));
                localStorage.setItem(`hawari_cached_reports_meta_${cleanGroup}`, fingerprint);
                localStorage.setItem(`hawari_cached_reports_checked_${cleanGroup}`, String(now));
            } catch (e) {
                console.warn("[ExamCache] Failed to persist report tasks to localStorage:", e);
            }

            console.log(`[ExamCache] Saved ${mapped.length} report tasks to persistent cache for ${cleanGroup}`);
            if (state.activeView === "report-task") {
                renderReportTaskStudentView();
            }
        }
    } catch (e) {
        console.error("[ExamCache] Failed to download full report tasks:", e);
    }
}

async function callAdminContentRpc(action, payload = {}) {
    const adminEmail = (state.currentUser && state.currentUser.email ? state.currentUser.email : "").trim().toLowerCase();
    const adminHash = (state.currentUser && state.currentUser.password ? state.currentUser.password : "");
    return await supabaseRequest("rpc/admin_manage_content_rpc", {
        method: "POST",
        body: JSON.stringify({
            p_admin_email: adminEmail,
            p_admin_hash: adminHash,
            p_action: action,
            p_payload: payload
        })
    });
}

async function saveReportTaskToCloud(rt) {
    if (!rt) return;
    const group = (state.activeGroup || "infection").toLowerCase();
    const payload = {
        id: rt.id,
        group_name: group,
        title: rt.title,
        question_ids: rt.questions,
        time_limit: rt.duration,
        date_created: rt.dateCreated,
        updated_at: new Date().toISOString()
    };
    try {
        let ok = false;
        const rpcRes = await callAdminContentRpc("report_upsert", payload);
        if (rpcRes && rpcRes.success) {
            ok = true;
        } else {
            const restRes = await supabaseRequest("hawari_report_tasks", {
                method: "POST",
                headers: {
                    "Prefer": "resolution=merge-duplicates"
                },
                body: JSON.stringify(payload)
            });
            ok = !(restRes && restRes.success === false);
        }
        if (!ok) {
            showToast("Sync Warning", "تعذر حفظ الريبورت على السيرفر. تحقق من صلاحيات المشرف.", "danger");
            return;
        }
        
        // Invalidate and bust cache immediately
        if (window.HawariExamCacheMemory[group]) {
            delete window.HawariExamCacheMemory[group];
        }
        try {
            localStorage.removeItem(`hawari_cached_reports_${group}`);
            localStorage.removeItem(`hawari_cached_reports_meta_${group}`);
            localStorage.removeItem(`hawari_cached_reports_checked_${group}`);
        } catch (e) {}

        if (questionBankSyncChannel) {
            questionBankSyncChannel.postMessage({
                type: "EXAM_LIST_UPDATED",
                group: group
            });
        }
        console.log(`[Sync] Saved report task "${rt.title}" to cloud`);
    } catch (e) {
        console.error("[Sync] Failed to save report task to cloud:", e);
    }
}

async function deleteReportTaskFromCloud(id) {
    const group = (state.activeGroup || "infection").toLowerCase();
    try {
        const rpcRes = await callAdminContentRpc("report_delete", { id });
        if (!rpcRes || !rpcRes.success) {
            await supabaseRequest(`hawari_report_tasks?id=eq.${id}`, {
                method: "DELETE"
            });
        }
        if (window.HawariExamCacheMemory[group]) {
            delete window.HawariExamCacheMemory[group];
        }
        try {
            localStorage.removeItem(`hawari_cached_reports_${group}`);
            localStorage.removeItem(`hawari_cached_reports_meta_${group}`);
            localStorage.removeItem(`hawari_cached_reports_checked_${group}`);
        } catch (e) {}

        if (questionBankSyncChannel) {
            questionBankSyncChannel.postMessage({
                type: "EXAM_LIST_UPDATED",
                group: group
            });
        }
        console.log(`[Sync] Deleted report task ${id} from cloud`);
    } catch (e) {
        console.error("[Sync] Failed to delete report task from cloud:", e);
    }
}

async function updateReportTaskInCloud(rt) {
    if (!rt || !rt.id) return;
    const group = (state.activeGroup || "infection").toLowerCase();
    const payload = {
        title: rt.title,
        time_limit: rt.duration,
        question_ids: rt.questions,
        updated_at: new Date().toISOString()
    };
    try {
        const rpcRes = await callAdminContentRpc("report_update", { id: rt.id, ...payload });
        if (!rpcRes || !rpcRes.success) {
            await supabaseRequest(`hawari_report_tasks?id=eq.${encodeURIComponent(rt.id)}`, {
                method: "PATCH",
                headers: {
                    "Content-Type": "application/json",
                    "Prefer": "return=representation"
                },
                body: JSON.stringify(payload)
            });
        }
        if (window.HawariExamCacheMemory && window.HawariExamCacheMemory[group]) {
            delete window.HawariExamCacheMemory[group];
        }
        try {
            localStorage.removeItem(`hawari_cached_reports_${group}`);
            localStorage.removeItem(`hawari_cached_reports_meta_${group}`);
            localStorage.removeItem(`hawari_cached_reports_checked_${group}`);
        } catch (e) {}

        if (questionBankSyncChannel) {
            questionBankSyncChannel.postMessage({
                type: "EXAM_LIST_UPDATED",
                group: group
            });
        }
        console.log(`[Sync] Successfully updated report task "${rt.title}" in cloud`);
    } catch (e) {
        console.error("[Sync] Failed to update report task in cloud:", e);
        showToast("Cloud Sync Warning", "Could not sync exam updates to cloud immediately.", "warning");
    }
}

const _quizGradingTemplates = {};

async function fetchCourseQuizzes(group, forceRefresh = false) {
    if (!group) return;
    const cleanGroup = group.toLowerCase().trim();

    // One-time cache invalidation so moved_to_reports quizzes appear immediately on existing clients
    try {
        if (localStorage.getItem("hawari_quizzes_cache_v2") !== "1") {
            ["infection", "dermatology", "git"].forEach(g => {
                if (window.HawariExamCacheMemory && window.HawariExamCacheMemory[g]) {
                    delete window.HawariExamCacheMemory[g].quizzes;
                    delete window.HawariExamCacheMemory[g].lastCheckedQuizzesAt;
                }
                localStorage.removeItem(`hawari_cached_quizzes_${g}`);
                localStorage.removeItem(`hawari_cached_quizzes_meta_${g}`);
                localStorage.removeItem(`hawari_cached_quizzes_checked_${g}`);
                localStorage.removeItem(`hawari_quiz_grading_templates_${g}`);
            });
            localStorage.setItem("hawari_quizzes_cache_v2", "1");
        }
    } catch (e) {}

    // 1. In-memory check (30 minutes TTL)
    const memExam = window.HawariExamCacheMemory[cleanGroup];
    if (memExam && memExam.quizzes && !forceRefresh) {
        state.courseQuizzes = memExam.quizzes;
        if (Date.now() - (memExam.lastCheckedQuizzesAt || 0) > PUBLISHED_EXAMS_CACHE_TTL_MS) {
            revalidateCourseQuizzes(cleanGroup);
        }
        return state.courseQuizzes;
    }

    // 2. Persistent storage check (Instant 0ms render, 0 KB egress)
    if (!forceRefresh) {
        try {
            const cachedRaw = localStorage.getItem(`hawari_cached_quizzes_${cleanGroup}`);
            if (cachedRaw) {
                const parsed = JSON.parse(cachedRaw);
                if (Array.isArray(parsed) && parsed.length > 0) {
                    state.courseQuizzes = parsed;
                    // Restore grading templates if present
                    try {
                        const rawTemplates = localStorage.getItem(`hawari_quiz_grading_templates_${cleanGroup}`);
                        if (rawTemplates) {
                            const templates = JSON.parse(rawTemplates);
                            Object.assign(_quizGradingTemplates, templates);
                        }
                    } catch (e) {}

                    window.HawariExamCacheMemory[cleanGroup] = window.HawariExamCacheMemory[cleanGroup] || {};
                    window.HawariExamCacheMemory[cleanGroup].quizzes = parsed;
                    const lastChecked = Number(localStorage.getItem(`hawari_cached_quizzes_checked_${cleanGroup}`)) || 0;
                    window.HawariExamCacheMemory[cleanGroup].lastCheckedQuizzesAt = lastChecked;

                    // If stale (> 30 minutes), trigger background lightweight revalidation
                    if (Date.now() - lastChecked > PUBLISHED_EXAMS_CACHE_TTL_MS) {
                        revalidateCourseQuizzes(cleanGroup);
                    }
                    console.log(`[ExamCache] Loaded ${parsed.length} course quizzes from persistent cache for ${cleanGroup} (0 KB egress)`);
                    return state.courseQuizzes;
                }
            }
        } catch (e) {
            console.warn("[ExamCache] Local course quizzes cache read error:", e);
        }
    }

    // 3. First time or force refresh: full download
    await downloadFullCourseQuizzes(cleanGroup);
    return state.courseQuizzes;
}

async function revalidateCourseQuizzes(group) {
    if (!group) return;
    const cleanGroup = group.toLowerCase().trim();
    try {
        // Ultra-lightweight metadata check (< 400 bytes metadata instead of 122 KB full payload)
        const meta = await supabaseRequest(`hawari_course_quizzes?group_name=eq.${encodeURIComponent(cleanGroup)}&select=id,status,start_time,end_time,time_limit,title,updated_at&order=id.asc`);
        if (meta && Array.isArray(meta)) {
            const fingerprint = meta.map(q => `${q.id}:${q.status}:${q.start_time}:${q.end_time}:${q.time_limit}:${q.title}:${q.updated_at || ''}`).join('|');
            const cachedFingerprint = localStorage.getItem(`hawari_cached_quizzes_meta_${cleanGroup}`);

            if (cachedFingerprint && cachedFingerprint === fingerprint && state.courseQuizzes && state.courseQuizzes.length > 0) {
                // UNCHANGED! 0 KB egress!
                const now = Date.now();
                window.HawariExamCacheMemory[cleanGroup] = window.HawariExamCacheMemory[cleanGroup] || {};
                window.HawariExamCacheMemory[cleanGroup].lastCheckedQuizzesAt = now;
                try {
                    localStorage.setItem(`hawari_cached_quizzes_checked_${cleanGroup}`, String(now));
                } catch (e) {}
                console.log(`[ExamCache] Course quizzes UNCHANGED for ${cleanGroup}. 0 KB downloaded.`);
                return;
            }

            console.log(`[ExamCache] Course quizzes changed or new quiz published for ${cleanGroup}. Downloading full update...`);
            await downloadFullCourseQuizzes(cleanGroup, fingerprint);
        }
    } catch (e) {
        console.warn("[ExamCache] Background revalidate course quizzes failed:", e);
    }
}

async function downloadFullCourseQuizzes(group, targetFingerprint = null) {
    if (!group) return;
    const cleanGroup = group.toLowerCase().trim();
    try {
        const opts = SUPABASE_CONFIG.proxyUrl ? { headers: { 'x-hawari-purge': '1' } } : undefined;
        const records = await supabaseRequest(`hawari_course_quizzes?group_name=eq.${encodeURIComponent(cleanGroup)}`, opts);
        if (records && Array.isArray(records)) {
            const gradingToPersist = {};
            records.forEach(row => {
                if (row.id && Array.isArray(row.questions)) {
                    _quizGradingTemplates[row.id] = row.questions;
                    gradingToPersist[row.id] = row.questions;
                }
            });

            const isAdmin = state.currentUser && (state.currentUser.role === "admin" || state.currentUser.role === "instructor" || state.currentUser.is_admin === true);
            const mapped = records.map(row => {
                let quizQuestions = row.questions || [];
                if (!isAdmin && row.status !== 'moved_to_reports') {
                    quizQuestions = quizQuestions.map(q => ({
                        id: q.id,
                        text: q.text,
                        options: Array.isArray(q.options) ? [...q.options] : (typeof q.options === 'object' ? Object.values(q.options) : []),
                        topic: q.topic || "",
                        source: q.source || ""
                    }));
                }
                return {
                    id: row.id,
                    title: row.title,
                    questions: quizQuestions,
                    duration: row.time_limit,
                    startTime: row.start_time,
                    endTime: row.end_time,
                    status: row.status,
                    updatedAt: row.updated_at
                };
            });

            state.courseQuizzes = mapped;
            const now = Date.now();
            window.HawariExamCacheMemory[cleanGroup] = window.HawariExamCacheMemory[cleanGroup] || {};
            window.HawariExamCacheMemory[cleanGroup].quizzes = mapped;
            window.HawariExamCacheMemory[cleanGroup].lastCheckedQuizzesAt = now;

            const fingerprint = targetFingerprint || records.map(q => `${q.id}:${q.status}:${q.start_time}:${q.end_time}:${q.time_limit}:${q.title}:${q.updated_at || ''}`).join('|');

            try {
                localStorage.setItem(`hawari_cached_quizzes_${cleanGroup}`, JSON.stringify(mapped));
                localStorage.setItem(`hawari_cached_quizzes_meta_${cleanGroup}`, fingerprint);
                localStorage.setItem(`hawari_cached_quizzes_checked_${cleanGroup}`, String(now));
                if (Object.keys(gradingToPersist).length > 0) {
                    localStorage.setItem(`hawari_quiz_grading_templates_${cleanGroup}`, JSON.stringify(gradingToPersist));
                }
            } catch (e) {
                console.warn("[ExamCache] Failed to persist course quizzes to localStorage:", e);
            }

            console.log(`[ExamCache] Saved ${mapped.length} quizzes to persistent cache for ${cleanGroup}`);
            if (state.activeView === "quizzes") {
                renderCourseQuizzesStudentView();
            }
        }
    } catch (e) {
        console.error("[ExamCache] Failed to download full course quizzes:", e);
    }
}

async function saveCourseQuizToCloud(quiz) {
    const group = (state.activeGroup || "infection").toLowerCase();
    const payload = {
        id: quiz.id,
        group_name: group,
        title: quiz.title,
        questions: quiz.questions,
        time_limit: quiz.duration,
        start_time: quiz.startTime,
        end_time: quiz.endTime,
        status: quiz.status || 'active',
        updated_at: new Date().toISOString()
    };
    try {
        const rpcRes = await callAdminContentRpc("quiz_upsert", payload);
        if (!rpcRes || !rpcRes.success) {
            await supabaseRequest("hawari_course_quizzes", {
                method: "POST",
                headers: {
                    "Prefer": "resolution=merge-duplicates"
                },
                body: JSON.stringify(payload)
            });
        }

        // Invalidate and bust cache immediately
        if (window.HawariExamCacheMemory[group]) {
            delete window.HawariExamCacheMemory[group];
        }
        try {
            localStorage.removeItem(`hawari_cached_quizzes_${group}`);
            localStorage.removeItem(`hawari_cached_quizzes_meta_${group}`);
            localStorage.removeItem(`hawari_cached_quizzes_checked_${group}`);
            localStorage.removeItem(`hawari_quiz_grading_templates_${group}`);
        } catch (e) {}

        if (questionBankSyncChannel) {
            questionBankSyncChannel.postMessage({
                type: "EXAM_LIST_UPDATED",
                group: group
            });
        }
        console.log(`[Sync] Saved course quiz "${quiz.title}" to cloud`);
    } catch (e) {
        console.error("[Sync] Failed to save course quiz:", e);
    }
}

async function deleteCourseQuizFromCloud(id) {
    const group = (state.activeGroup || "infection").toLowerCase();
    try {
        const rpcRes = await callAdminContentRpc("quiz_delete", { id });
        if (!rpcRes || !rpcRes.success) {
            await supabaseRequest(`hawari_course_quizzes?id=eq.${id}`, {
                method: "DELETE"
            });
        }
        if (window.HawariExamCacheMemory[group]) {
            delete window.HawariExamCacheMemory[group];
        }
        try {
            localStorage.removeItem(`hawari_cached_quizzes_${group}`);
            localStorage.removeItem(`hawari_cached_quizzes_meta_${group}`);
            localStorage.removeItem(`hawari_cached_quizzes_checked_${group}`);
            localStorage.removeItem(`hawari_quiz_grading_templates_${group}`);
        } catch (e) {}

        if (questionBankSyncChannel) {
            questionBankSyncChannel.postMessage({
                type: "EXAM_LIST_UPDATED",
                group: group
            });
        }
        console.log(`[Sync] Deleted quiz ${id} from cloud`);
        return Boolean(rpcRes && rpcRes.success);
    } catch (e) {
        console.error("[Sync] Failed to delete course quiz:", e);
        return false;
    }
}

async function fetchAnnouncement(groupName, forceBypassCache = false) {
    const cleanGroup = (groupName || state.activeGroup || "infection").toLowerCase().trim();
    const timeKey = `hawari_announcement_time_${cleanGroup}`;
    const now = Date.now();

    // 1. Instant local fallback to prevent layout flash or race conditions
    if (!state.announcement) {
        try {
            const cachedAnn = localStorage.getItem(`hawari_announcement_${cleanGroup}`);
            if (cachedAnn) {
                state.announcement = cachedAnn;
                renderAnnouncementWidget();
            }
        } catch (storageErr) {}
    }

    if (!forceBypassCache && state.announcement) {
        const lastFetch = Number(localStorage.getItem(timeKey)) || 0;
        if (now - lastFetch < 4 * 60 * 60 * 1000) {
            return; // 4 hours TTL - don't hit Supabase unnecessarily
        }
    }

    try {
        const fetchOptions = (forceBypassCache && SUPABASE_CONFIG.proxyUrl) ? { headers: { "x-hawari-purge": "1", "Cache-Control": "no-cache", "Pragma": "no-cache" } } : undefined;
        const records = await supabaseRequest(`hawari_announcements?group_name=eq.${encodeURIComponent(cleanGroup)}&select=content,updated_at`, fetchOptions);
        
        let serverContent = null;
        let isConfirmedEmpty = false;

        if (Array.isArray(records)) {
            if (records.length > 0 && records[0] && typeof records[0].content === "string") {
                serverContent = records[0].content;
            } else if (records.length === 0) {
                isConfirmedEmpty = true;
            }
        } else if (records && Array.isArray(records.data)) {
            if (records.data.length > 0 && records.data[0] && typeof records.data[0].content === "string") {
                serverContent = records.data[0].content;
            } else if (records.data.length === 0) {
                isConfirmedEmpty = true;
            }
        }

        if (serverContent !== null) {
            state.announcement = serverContent;
            try {
                localStorage.setItem(`hawari_announcement_${cleanGroup}`, serverContent);
            localStorage.setItem(`hawari_announcement_time_${cleanGroup}`, String(Date.now()));
            } catch (e) {}
        } else if (isConfirmedEmpty && forceBypassCache) {
            // Only erase on explicit bypass verification (e.g. after deliberate deletion)
            state.announcement = "";
            try {
                localStorage.removeItem(`hawari_announcement_${cleanGroup}`);
            } catch (e) {}
        }
    } catch (e) {
        console.error("[Sync] Failed to fetch announcement:", e);
    }
    fetchBattleRoomPublicStatus().catch(() => {});
    renderAnnouncementWidget();
}

async function saveAnnouncementToCloud(content) {
    const group = (state.activeGroup || "infection").toLowerCase().trim();
    if (!group || !content) return false;

    const payload = {
        group_name: group,
        content: content,
        updated_at: new Date().toISOString()
    };

    // Optimistic UI update & immediate persistence
    state.announcement = content;
    try {
        localStorage.setItem(`hawari_announcement_${group}`, content);
    } catch (e) {}
    renderAnnouncementWidget();

    try {
        let res = await callAdminContentRpc("announcement_upsert", payload);
        if (!res || !res.success) {
            res = await supabaseRequest("hawari_announcements?on_conflict=group_name", {
                method: "POST",
                headers: {
                    "Prefer": "resolution=merge-duplicates,return=representation"
                },
                body: JSON.stringify(payload)
            });
        }
        if (res && (res.error || res.success === false)) {
            console.error("[Sync] Failed to save announcement:", res.error);
            showToast("خطأ", "فشل نشر الإعلان على السيرفر.", "danger");
            return false;
        }

        // Sync announcement text into the admin textarea as well
        const adminInput = document.getElementById("admin-announcement-text");
        if (adminInput) adminInput.value = content;

        // Re-verify in background with cache bypass
        fetchAnnouncement(group, true).catch(() => {});
        return true;
    } catch (e) {
        console.error("[Sync] Failed to save announcement:", e);
        showToast("خطأ", "فشل نشر الإعلان على السيرفر.", "danger");
        return false;
    }
}

async function deleteAnnouncementFromCloud() {
    const group = (state.activeGroup || "infection").toLowerCase().trim();
    if (!group) return false;

    // Optimistic local clear
    state.announcement = "";
    try {
        localStorage.removeItem(`hawari_announcement_${group}`);
    } catch (e) {}
    renderAnnouncementWidget();

    try {
        let res = await callAdminContentRpc("announcement_delete", { group_name: group });
        if (!res || !res.success) {
            res = await supabaseRequest(`hawari_announcements?group_name=eq.${encodeURIComponent(group)}`, {
                method: "DELETE"
            });
        }
        if (res && (res.error || res.success === false)) {
            console.error("[Sync] Failed to delete announcement:", res.error);
            showToast("خطأ", "فشل حذف الإعلان من السيرفر.", "danger");
            return false;
        }
        
        const adminInput = document.getElementById("admin-announcement-text");
        if (adminInput) adminInput.value = "";

        fetchAnnouncement(group, true).catch(() => {});
        return true;
    } catch (e) {
        console.error("[Sync] Failed to delete announcement:", e);
        showToast("خطأ", "فشل حذف الإعلان من السيرفر.", "danger");
    }
}

function bindAdminAnnouncementControls() {
    const annForm = document.getElementById("admin-announcements-form");
    const annClearBtn = document.getElementById("btn-clear-announcement");
    if (!annForm && !annClearBtn) return;

    if (annForm && !annForm.dataset.bound) {
        annForm.dataset.bound = "true";
        annForm.onsubmit = async (e) => {
            e.preventDefault();
            const input = document.getElementById("admin-announcement-text");
            const text = input ? input.value.trim() : "";
            if (!text) {
                showToast("تنبيه", "يرجى كتابة نص الإعلان أولاً قبل النشر.", "warning");
                return;
            }

            const submitBtn = annForm.querySelector("button[type='submit']");
            if (submitBtn) {
                submitBtn.disabled = true;
                submitBtn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> جاري النشر...`;
            }

            const success = await saveAnnouncementToCloud(text);

            if (submitBtn) {
                submitBtn.disabled = false;
                submitBtn.innerHTML = `<i class="fa-solid fa-paper-plane"></i> Publish Announcement`;
            }

            if (success) {
                showToast("تم نشر الإعلان", "تم تحديث ونشر الإعلان بنجاح في الداشبورد ولوحة التحكم.", "success");
            }
        };
    }

    if (annClearBtn && !annClearBtn.dataset.bound) {
        annClearBtn.dataset.bound = "true";
        annClearBtn.onclick = async () => {
            if (!confirm("هل أنت متأكد من رغبتك في حذف الإعلان الحالي؟")) return;
            annClearBtn.disabled = true;
            annClearBtn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> جاري الحذف...`;
            const success = await deleteAnnouncementFromCloud();
            annClearBtn.disabled = false;
            annClearBtn.innerHTML = `<i class="fa-solid fa-trash-can"></i> Clear Announcement`;
            if (success) {
                const input = document.getElementById("admin-announcement-text");
                if (input) input.value = "";
                showToast("تم الحذف", "تم حذف الإعلان بنجاح.", "info");
            }
        };
    }
}

function renderAnnouncementWidget() {
    const card = document.getElementById("dashboard-announcements-card");
    const contentLbl = document.getElementById("dashboard-announcements-content");
    const adminLiveText = document.getElementById("admin-announcement-live-text");
    const adminBadge = document.getElementById("admin-announcement-status-badge");

    if (state.announcement && state.announcement.trim().length > 0) {
        if (contentLbl) contentLbl.innerText = state.announcement;
        if (card) card.classList.remove("hidden");

        if (adminLiveText) {
            adminLiveText.innerText = state.announcement;
            adminLiveText.style.fontStyle = "normal";
            adminLiveText.style.color = "var(--text-primary)";
        }
        if (adminBadge) {
            adminBadge.innerText = "Live on Dashboard";
            adminBadge.style.background = "rgba(16, 185, 129, 0.15)";
            adminBadge.style.color = "#10b981";
        }
    } else {
        if (card) card.classList.add("hidden");
        if (adminLiveText) {
            adminLiveText.innerText = "No active announcement published.";
            adminLiveText.style.fontStyle = "italic";
            adminLiveText.style.color = "var(--text-muted)";
        }
        if (adminBadge) {
            adminBadge.innerText = "No Announcement";
            adminBadge.style.background = "rgba(107, 114, 128, 0.15)";
            adminBadge.style.color = "#6b7280";
        }
    }
}

// ================= 1V1 BATTLE ROOM ACCESS CONTROL & GATEKEEPER =================
function isBattleRoomAvailable() {
    if (state.currentUser && state.currentUser.role === "admin") {
        return true;
    }
    return state.isBattleRoomOpen === true;
}

function updateBattleRoomUIElements() {
    const battleBadge = document.querySelector("#nav-battle-room .battle-nav-badge");
    const isAdmin = state.currentUser && state.currentUser.role === "admin";
    const isOpen = state.isBattleRoomOpen === true;

    if (battleBadge) {
        if (isAdmin || isOpen) {
            battleBadge.textContent = "1v1";
            battleBadge.style.background = "linear-gradient(135deg, #ef4444, #f97316)";
            battleBadge.style.color = "white";
            battleBadge.style.boxShadow = "0 0 10px rgba(239, 68, 68, 0.4)";
            battleBadge.title = isAdmin && !isOpen ? "متاح للأدمن (مغلق للطلاب)" : "متاح للجميع";
        } else {
            battleBadge.textContent = "Soon ⏳";
            battleBadge.style.background = "linear-gradient(135deg, #f59e0b, #d97706)";
            battleBadge.style.color = "#ffffff";
            battleBadge.style.boxShadow = "0 0 10px rgba(245, 158, 11, 0.4)";
            battleBadge.title = "قريباً لجميع الطلاب";
        }
    }

    const adminStatusBadge = document.getElementById("admin-battle-room-status-badge");
    const adminToggleBtn = document.getElementById("btn-toggle-battle-room-access");
    const adminToggleIcon = document.getElementById("icon-toggle-battle-room");
    const adminToggleText = document.getElementById("text-toggle-battle-room");

    if (adminStatusBadge) {
        if (isOpen) {
            adminStatusBadge.textContent = "متاح للجميع ✅";
            adminStatusBadge.style.background = "rgba(16, 185, 129, 0.15)";
            adminStatusBadge.style.color = "#10b981";
        } else {
            adminStatusBadge.textContent = "مغلق للطلاب (قريباً ⏳)";
            adminStatusBadge.style.background = "rgba(249, 115, 22, 0.15)";
            adminStatusBadge.style.color = "#f97316";
        }
    }

    if (adminToggleBtn && adminToggleText && adminToggleIcon) {
        if (isOpen) {
            adminToggleText.textContent = "إغلاق للطلاب (تحويل إلى قريباً ⏳)";
            adminToggleIcon.className = "fa-solid fa-toggle-on";
            adminToggleBtn.className = "btn btn-secondary btn-outline";
            adminToggleBtn.style.borderColor = "#f97316";
            adminToggleBtn.style.color = "#f97316";
        } else {
            adminToggleText.textContent = "إتاحة لجميع الطلاب الآن ✅";
            adminToggleIcon.className = "fa-solid fa-toggle-off";
            adminToggleBtn.className = "btn btn-primary";
            adminToggleBtn.style.borderColor = "";
            adminToggleBtn.style.color = "";
        }
    }
}

async function fetchBattleRoomPublicStatus(forceBypassCache = false) {
    try {
        const cached = localStorage.getItem("hawari_battle_room_open");
        if (cached !== null) {
            state.isBattleRoomOpen = cached === "true";
            updateBattleRoomUIElements();
        }

        const fetchOptions = forceBypassCache ? { headers: { "x-hawari-purge": "1", "Cache-Control": "no-cache", "Pragma": "no-cache" } } : undefined;
        const records = await supabaseRequest(`hawari_announcements?group_name=eq.system_battle_room_config&select=content,updated_at`, fetchOptions);

        let configData = null;
        if (Array.isArray(records) && records.length > 0 && records[0] && records[0].content) {
            try { configData = JSON.parse(records[0].content); } catch (e) {}
        } else if (records && Array.isArray(records.data) && records.data[0] && records.data[0].content) {
            try { configData = JSON.parse(records.data[0].content); } catch (e) {}
        }

        if (configData && typeof configData.is_open === "boolean") {
            state.isBattleRoomOpen = configData.is_open;
            try {
                localStorage.setItem("hawari_battle_room_open", configData.is_open ? "true" : "false");
            } catch (e) {}
            updateBattleRoomUIElements();
        }
    } catch (err) {
        console.error("[BattleRoom] Error fetching public status:", err);
    }
}

async function saveBattleRoomPublicStatus(isOpen) {
    state.isBattleRoomOpen = isOpen;
    try {
        localStorage.setItem("hawari_battle_room_open", isOpen ? "true" : "false");
    } catch (e) {}
    updateBattleRoomUIElements();

    const payload = {
        group_name: "system_battle_room_config",
        content: JSON.stringify({ is_open: isOpen, updated_at: new Date().toISOString() }),
        updated_at: new Date().toISOString()
    };

    try {
        let res = await callAdminContentRpc("announcement_upsert", payload);
        if (!res || !res.success) {
            res = await supabaseRequest("hawari_announcements?on_conflict=group_name", {
                method: "POST",
                headers: {
                    "Prefer": "resolution=merge-duplicates,return=representation"
                },
                body: JSON.stringify(payload)
            });
        }

        if (res && (res.error || res.success === false)) {
            console.error("[BattleRoom] Error saving public status:", res.error);
            showToast("خطأ", "فشل حفظ حالة غرف التحدي سحابياً.", "danger");
            return false;
        }

        if (isOpen) {
            showToast("تم فتح غرف التحدي 🚀", "أصبحت غرف التحدي 1v1 الآن متاحة لجميع الطلاب على المنصة!", "success");
        } else {
            showToast("تم تحويل الغرفة إلى قريباً ⏳", "غرف التحدي الآن مغلقة أمام الطلاب (قريباً)، وتبقى متاحة لحساب الأدمن فقط.", "info");
        }

        fetchBattleRoomPublicStatus(true).catch(() => {});
        return true;
    } catch (err) {
        console.error("[BattleRoom] Exception saving public status:", err);
        showToast("خطأ", "فشل الاتصال بالسيرفر لحفظ الحالة.", "danger");
        return false;
    }
}

function bindBattleRoomAdminControls() {
    const toggleBtn = document.getElementById("btn-toggle-battle-room-access");
    if (toggleBtn && !toggleBtn.dataset.bound) {
        toggleBtn.dataset.bound = "true";
        toggleBtn.onclick = async () => {
            const nextState = !state.isBattleRoomOpen;
            toggleBtn.disabled = true;
            const originalHtml = toggleBtn.innerHTML;
            toggleBtn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> جاري التحديث...`;
            await saveBattleRoomPublicStatus(nextState);
            toggleBtn.disabled = false;
            updateBattleRoomUIElements();
        };
    }
    updateBattleRoomUIElements();
}

const _lastQuizResultsFetch = {};

async function fetchQuizResults(group, forceRefresh = false) {
    if (!group) return;
    const normalizedGroup = group.toLowerCase();
    const now = Date.now();
    const cacheKey = `hawari_cached_quiz_results_${normalizedGroup}`;

    // 1. In-memory fresh check (TTL: 180s = 3 minutes)
    if (!forceRefresh && _lastQuizResultsFetch[normalizedGroup] && (now - _lastQuizResultsFetch[normalizedGroup] < 900000) && Array.isArray(state.quizResults) && state.quizResults.length > 0) {
        return;
    }

    // 2. SessionStorage cache fallback (TTL: 180s)
    if (!forceRefresh && (!Array.isArray(state.quizResults) || state.quizResults.length === 0)) {
        try {
            const raw = sessionStorage.getItem(cacheKey);
            if (raw) {
                const parsed = JSON.parse(raw);
                if (parsed.timestamp && (now - parsed.timestamp < 900000) && Array.isArray(parsed.data)) {
                    state.quizResults = parsed.data;
                    _lastQuizResultsFetch[normalizedGroup] = parsed.timestamp;
                    return;
                }
            }
        } catch (e) {}
    }

    try {
        const isAdm = isUserAdmin(state.currentUser);
        const curEmail = (state.currentUser && state.currentUser.email ? state.currentUser.email : "").trim().toLowerCase();
        let records = await supabaseRequest("rpc/quiz_results_rpc", {
            method: "POST",
            body: JSON.stringify({
                p_action: "list",
                p_group: normalizedGroup,
                p_email: curEmail,
                p_admin_email: isAdm ? curEmail : "",
                p_admin_hash: (isAdm && state.currentUser.password) ? state.currentUser.password : ""
            })
        });
        if (!Array.isArray(records)) {
            records = await supabaseRequest(`hawari_quiz_results?group_name=eq.${encodeURIComponent(normalizedGroup)}&select=id,quiz_id,email,group_name,score,total_questions,status,submitted_at&order=submitted_at.desc`);
        }
        if (records && Array.isArray(records)) {
            state.quizResults = records;
            _lastQuizResultsFetch[normalizedGroup] = now;
            if (forceRefresh) invalidatePublicLeaderboardCache(normalizedGroup);
            try {
                sessionStorage.setItem(cacheKey, JSON.stringify({ timestamp: now, data: records }));
            } catch (e) {}
            console.log(`[Sync] Fetched ${state.quizResults.length} quiz results from cloud`);
        }
    } catch (e) {
        console.error("[Sync] Failed to fetch quiz results:", e);
    }
}

async function saveQuizResultToCloud(result, isQueueFlush = false) {
    const activeCourse = (state.activeGroup || "infection").toLowerCase();
    // Invalidate local leaderboard cache so the submitting student sees fresh score
    _lastQuizResultsFetch[activeCourse] = 0;
    try {
        sessionStorage.removeItem(`hawari_cached_quiz_results_${activeCourse}`);
    } catch (e) {}

    const payload = {
        id: result.id || `${result.quiz_id}_${result.email}`,
        quiz_id: result.quiz_id,
        email: result.email,
        group_name: activeCourse,
        score: result.score,
        total_questions: result.total_questions,
        answers: result.answers,
        submitted_at: result.submitted_at || new Date().toISOString(),
        status: result.status
    };
    try {
        let res = await supabaseRequest("rpc/quiz_results_rpc", {
            method: "POST",
            body: JSON.stringify({
                p_action: "submit",
                p_group: activeCourse,
                p_email: (payload.email || "").trim().toLowerCase(),
                p_quiz_id: payload.quiz_id,
                p_payload: payload
            })
        });
        if (!res || res.success !== true) {
            res = await supabaseRequest("hawari_quiz_results", {
                method: "POST",
                headers: {
                    "Prefer": "resolution=merge-duplicates"
                },
                body: JSON.stringify(payload)
            });
        }

        if (res && (res.error || res.success === false) && !isQueueFlush) {
            enqueueSyncItem({
                id: payload.id,
                entityType: "quiz_result",
                group: activeCourse,
                email: result.email,
                payload: payload
            });
        }
        console.log(`[Sync] Saved quiz result for ${result.email} to cloud`);
    } catch (e) {
        console.error("[Sync] Failed to save quiz result:", e);
        if (!isQueueFlush) {
            enqueueSyncItem({
                id: payload.id,
                entityType: "quiz_result",
                group: activeCourse,
                email: result.email,
                payload: payload
            });
        }
    }
}


function compactReviewData(reviewData) {
    if (!reviewData || typeof reviewData !== 'object') return reviewData;
    const compact = {};
    for (const [key, val] of Object.entries(reviewData)) {
        if (val && typeof val === 'object') {
            compact[key] = {
                correctOption: val.correctOption,
                isCorrect: Boolean(val.isCorrect),
                userAns: val.userAns !== undefined ? val.userAns : ""
            };
        } else {
            compact[key] = val;
        }
    }
    return compact;
}

function compactUserTests(tests) {
    if (!Array.isArray(tests)) return [];
    return tests.map(t => {
        if (!t) return t;
        const copy = { ...t };
        if (copy.reviewData) {
            copy.reviewData = compactReviewData(copy.reviewData);
        }
        return copy;
    });
}

function compactUserReportTaskProgress(rtProgress) {
    if (!rtProgress || typeof rtProgress !== 'object') return {};
    const compact = {};
    for (const [k, v] of Object.entries(rtProgress)) {
        if (!v) continue;
        const copy = { ...v };
        if (copy.reviewData) {
            copy.reviewData = compactReviewData(copy.reviewData);
        }
        compact[k] = copy;
    }
    return compact;
}

function compactUserFlashcards(cards) {
    if (!Array.isArray(cards)) return [];
    return cards.filter(c => {
        if (!c || !c.id) return false;
        if (c.isOfficial === false) return true; // Keep personal custom cards
        // For official cards: only persist if student has actively reviewed or changed state
        return (Number(c.repetitions) > 0) || 
               (c.lastReviewDate !== null && c.lastReviewDate !== undefined && c.lastReviewDate !== 0) ||
               (c.status && c.status !== "review") ||
               (c.state && c.state !== "new");
    }).map(c => {
        if (c.isOfficial === false) return c;
        return {
            id: c.id,
            repetitions: Number(c.repetitions) || 0,
            interval: Number(c.interval) || 0,
            easeFactor: Number(c.easeFactor) || 2.5,
            nextReviewDate: Number(c.nextReviewDate) || 0,
            lastReviewDate: c.lastReviewDate || null,
            status: c.status || "review",
            state: c.state || "new",
            isOfficial: true
        };
    });
}

let _isSyncInProgress = false;
let _lastSyncTimestamp = 0;
let _syncQueuedAfterCurrent = false;
let _syncQueuedForce = false;

async function syncUsersWithCloud(force = false) {
    const group = state.activeGroup;
    if (!group) return false;

    if (_isSyncInProgress) {
        _syncQueuedAfterCurrent = true;
        if (force) _syncQueuedForce = true;
        return false;
    }
    const now = Date.now();
    // Enforce 10s minimum cooldown between automated sync calls unless forced
    if (!force && (now - _lastSyncTimestamp < 10000)) return false;

    _isSyncInProgress = true;
    _lastSyncTimestamp = now;

    try {
        const isAdmin = isUserAdmin(state.currentUser);
    
    // Determine target email to fetch/sync
    let targetEmail = null;
    if (state.currentUser && state.currentUser.email) {
        targetEmail = normalizeEmail(state.currentUser.email);
    } else if (typeof currentAuthenticatingEmail !== 'undefined' && currentAuthenticatingEmail) {
        targetEmail = normalizeEmail(currentAuthenticatingEmail);
    }

    // Helper to test if question array contains meaningful student answers/marks/highlights
    function hasAnsweredQuestions(qArr) {
        if (!Array.isArray(qArr) || qArr.length === 0) return false;
        return qArr.some(q =>
            q && (
                (q.status && q.status !== "unused") ||
                Boolean(q.marked) ||
                (q.notes && String(q.notes).trim() !== "") ||
                (q.highlightedHtml && String(q.highlightedHtml).trim() !== "") ||
                (q.userAnswer !== null && q.userAnswer !== undefined)
            )
        );
    }

    // 1. Fetch cloud records for the current active course only
    let cloudRecords = null;
    let adminOwnRow = null;

    if (isAdmin) {
        const adminEmail = (state.currentUser && state.currentUser.email ? state.currentUser.email : targetEmail || "").trim().toLowerCase();
        const adminHash = (state.currentUser && state.currentUser.password ? state.currentUser.password : "");

        // Step A: Fetch student registry via Zero-Trust RPC
        try {
            const rpcRes = await supabaseRequest("rpc/admin_get_students", {
                method: "POST",
                body: JSON.stringify({
                    p_admin_email: adminEmail,
                    p_admin_hash: adminHash,
                    p_group: group
                })
            });
            if (Array.isArray(rpcRes)) {
                cloudRecords = rpcRes;
            } else if (rpcRes && Array.isArray(rpcRes.data)) {
                cloudRecords = rpcRes.data;
            }
        } catch (rpcErr) {
            console.warn("[SyncUsers] admin_get_students RPC error:", rpcErr);
        }

        // Step B: Fallback to direct query if RPC returned null or is pending activation
        if (!cloudRecords) {
            try {
                const directRes = await supabaseRequest(`hawari_users?group_name=eq.${encodeURIComponent(group)}&select=email,role,status,date_registered,display_name,last_updated`);
                if (Array.isArray(directRes)) {
                    cloudRecords = directRes;
                }
            } catch (dirErr) {
                console.warn("[SyncUsers] Direct query fallback failed:", dirErr);
            }
        }

        // Step C: If admin has an email, fetch admin's own personal row with full questions/tests via Zero-Trust RPC
        if (targetEmail) {
            try {
                const progRes = await supabaseRequest("rpc/get_user_progress_rpc", {
                    method: "POST",
                    body: JSON.stringify({
                        p_user_email: targetEmail,
                        p_group: group
                    })
                });
                if (progRes && (progRes.success || progRes.email)) {
                    adminOwnRow = {
                        email: progRes.email,
                        role: progRes.role,
                        status: progRes.status,
                        display_name: progRes.display_name,
                        date_registered: progRes.date_registered,
                        questions: progRes.questions || [],
                        tests: progRes.tests || [],
                        notebook_notes: progRes.notebook_notes || [],
                        flashcards: progRes.flashcards || [],
                        report_task_progress: progRes.report_task_progress || {},
                        last_updated: progRes.last_updated || 0
                    };
                }
            } catch (progErr) {
                console.warn("[SyncUsers] get_user_progress_rpc deferred for admin:", progErr);
            }

            if (!adminOwnRow) {
                try {
                    const adminRows = await supabaseRequest(`hawari_users?group_name=eq.${encodeURIComponent(group)}&email=eq.${encodeURIComponent(targetEmail)}`);
                    if (Array.isArray(adminRows) && adminRows.length > 0) {
                        adminOwnRow = adminRows[0];
                    }
                } catch (adminRowErr) {
                    console.warn("[SyncUsers] Admin personal row fetch deferred:", adminRowErr);
                }
            }
        }
    } else if (!isAdmin && targetEmail) {
        let studentFetched = false;
        try {
            const progRes = await supabaseRequest("rpc/get_user_progress_rpc", {
                method: "POST",
                body: JSON.stringify({
                    p_user_email: targetEmail,
                    p_group: group
                })
            });
            if (progRes && progRes.success) {
                studentFetched = true;
                cloudRecords = [{
                    email: progRes.email,
                    role: progRes.role,
                    status: progRes.status,
                    display_name: progRes.display_name,
                    date_registered: progRes.date_registered,
                    questions: progRes.questions || [],
                    tests: progRes.tests || [],
                    notebook_notes: progRes.notebook_notes || [],
                    flashcards: progRes.flashcards || [],
                    report_task_progress: progRes.report_task_progress || {},
                    last_updated: progRes.last_updated || 0
                }];
            } else if (progRes && progRes.error === "User not found") {
                studentFetched = true;
                cloudRecords = [];
            }
        } catch (progErr) {
            console.warn("[SyncUsers] Student get_user_progress_rpc deferred:", progErr);
        }

        if (!studentFetched) {
            try {
                const studentRows = await supabaseRequest(`hawari_users?group_name=eq.${encodeURIComponent(group)}&email=eq.${encodeURIComponent(targetEmail)}`);
                if (Array.isArray(studentRows)) {
                    cloudRecords = studentRows;
                }
            } catch (stErr) {
                console.warn("[SyncUsers] Student personal row fetch deferred:", stErr);
            }
        }

        const isCurrentlyLoggedInApprovedUser = Boolean(
            state.currentUser && 
            state.currentUser.email && 
            state.currentUser.email.toLowerCase() === targetEmail.toLowerCase() && 
            state.currentUser.status === "approved"
        );

        if (isCurrentlyLoggedInApprovedUser && Array.isArray(cloudRecords) && cloudRecords.length === 0) {
            // Authoritative check: The student was deleted from cloud by administrator!
            console.warn(`[SyncUsers] Student ${targetEmail} was deleted from cloud. Revoking local session.`);
            state.users = (state.users || []).filter(u => u.email.toLowerCase() !== targetEmail.toLowerCase());
            saveStateToStorage(true);
            if (typeof window.performAppLogout === "function") {
                window.performAppLogout("تم حذف هذا الحساب من قِبل الإدارة.", "danger");
            }
            return;
        }
    } else if (!isAdmin && !targetEmail) {
        return;
    }

    try {
        if ((!cloudRecords || !Array.isArray(cloudRecords) || cloudRecords.length === 0) && isAdmin && adminOwnRow) {
            cloudRecords = [adminOwnRow];
        }
        if (cloudRecords && Array.isArray(cloudRecords)) {
            // Map cloud database rows to user object structure
            const cloudUsers = cloudRecords.map(row => {
                // If this is admin's own row, use full personal data from adminOwnRow if available
                const sourceRow = (adminOwnRow && row.email && targetEmail && row.email.toLowerCase() === targetEmail.toLowerCase())
                    ? adminOwnRow
                    : row;

                let parsedLastUpdated = 0;
                if (typeof sourceRow.last_updated === "number") {
                    parsedLastUpdated = sourceRow.last_updated;
                } else if (typeof sourceRow.last_updated === "string") {
                    parsedLastUpdated = new Date(sourceRow.last_updated).getTime() || 0;
                }

                return {
                    email: sourceRow.email,
                    password: sourceRow.password_hash,
                    role: sourceRow.role,
                    status: sourceRow.status,
                    dateRegistered: sourceRow.date_registered,
                    questions: Array.isArray(sourceRow.questions) ? sourceRow.questions : [],
                    tests: Array.isArray(sourceRow.tests) ? sourceRow.tests : [],
                    notebookNotes: Array.isArray(sourceRow.notebook_notes) ? sourceRow.notebook_notes : [],
                    flashcards: Array.isArray(sourceRow.flashcards) ? sourceRow.flashcards : [],
                    reportTaskProgress: sourceRow.report_task_progress || {},
                    displayName: sourceRow.display_name || "",
                    lastUpdated: parsedLastUpdated
                };
            });

            // 2. Merge local state.users with cloudUsers
            cloudUsers.forEach(cu => {
                const localUserIdx = state.users.findIndex(u => u.email.toLowerCase() === cu.email.toLowerCase());
                if (localUserIdx >= 0) {
                    const lu = state.users[localUserIdx];
                    if (cu.password) {
                        lu.password = cu.password;
                    }
                    // Sync status (approved or pending) from authoritative cloud record
                    if (cu.status === "approved" || cu.status === "pending") {
                        lu.status = cu.status;
                        if (cu.role) lu.role = cu.role;
                    }
                    // Sync display name if cloud has it
                    if (cu.displayName) {
                        lu.displayName = cu.displayName;
                        if (state.currentUser && state.currentUser.email.toLowerCase() === lu.email.toLowerCase()) {
                            state.currentUser.displayName = cu.displayName;
                        }
                    }
                    // Non-Destructive Bidirectional Merge for tests & notebookNotes (preserves multi-device work & respects explicit deletions!)
                    const localTests = Array.isArray(lu.tests) ? lu.tests : [];
                    const cloudTests = Array.isArray(cu.tests) ? cu.tests : [];
                    const deletedTestSet = new Set(Array.isArray(lu.deletedTestIds) ? lu.deletedTestIds : []);
                    const deletedNoteSet = new Set(Array.isArray(lu.deletedNoteIds) ? lu.deletedNoteIds : []);
                    const isLocalSessionAuthoritative = ((lu.lastUpdated || 0) > 0) && ((lu.lastUpdated || 0) >= (cu.lastUpdated || 0));

                    if (localTests.length > 0 || cloudTests.length > 0) {
                        const testMap = new Map();
                        // Start with cloud tests (skipping only tests explicitly deleted on this device)
                        cloudTests.forEach(ct => {
                            if (!ct || !ct.id) return;
                            if (deletedTestSet.has(ct.id)) return;
                            testMap.set(ct.id, ct);
                        });
                        // Overlay/merge local tests
                        localTests.forEach(lt => {
                            if (!lt || !lt.id) return;
                            if (deletedTestSet.has(lt.id)) return;
                            const ct = testMap.get(lt.id);
                            if (!ct) {
                                testMap.set(lt.id, lt);
                            } else {
                                const ltAnsCount = lt.answers ? Object.keys(lt.answers).length : 0;
                                const ctAnsCount = ct.answers ? Object.keys(ct.answers).length : 0;
                                const preferLocal = (lt.isCompleted && !ct.isCompleted) ||
                                    (Boolean(lt.isCompleted) === Boolean(ct.isCompleted) && (isLocalSessionAuthoritative || ltAnsCount >= ctAnsCount));
                                const chosen = preferLocal ? { ...ct, ...lt } : { ...lt, ...ct };
                                const bestReview = (lt.reviewData && Object.keys(lt.reviewData).length > 0)
                                    ? lt.reviewData
                                    : (ct.reviewData && Object.keys(ct.reviewData).length > 0 ? ct.reviewData : chosen.reviewData);
                                if (bestReview) chosen.reviewData = bestReview;
                                testMap.set(lt.id, chosen);
                            }
                        });
                        lu.tests = Array.from(testMap.values());
                    } else {
                        lu.tests = [];
                    }

                    const localNotes = Array.isArray(lu.notebookNotes) ? lu.notebookNotes : [];
                    const cloudNotes = Array.isArray(cu.notebookNotes) ? cu.notebookNotes : [];
                    if (localNotes.length > 0 || cloudNotes.length > 0) {
                        const noteMap = new Map();
                        cloudNotes.forEach(cn => {
                            if (!cn || !cn.id) return;
                            if (deletedNoteSet.has(cn.id)) return;
                            noteMap.set(cn.id, cn);
                        });
                        localNotes.forEach(ln => {
                            if (!ln || !ln.id) return;
                            if (deletedNoteSet.has(ln.id)) return;
                            const cn = noteMap.get(ln.id);
                            if (!cn || isLocalSessionAuthoritative) {
                                noteMap.set(ln.id, ln);
                            }
                        });
                        lu.notebookNotes = Array.from(noteMap.values());
                    } else {
                        lu.notebookNotes = [];
                    }

                    // Smart merge for report task progress (respecting explicit Retake Exam tombstones & preferring completed=true)
                    const deletedRtSet = new Set(Array.isArray(lu.deletedReportTasks) ? lu.deletedReportTasks : []);
                    const mergedRtProgress = {};
                    const allRtKeys = new Set([
                        ...Object.keys(cu.reportTaskProgress || {}),
                        ...Object.keys(lu.reportTaskProgress || {})
                    ]);
                    allRtKeys.forEach(id => {
                        if (id !== "books" && deletedRtSet.has(id)) return;
                        const localRt = lu.reportTaskProgress && lu.reportTaskProgress[id];
                        const cloudRt = cu.reportTaskProgress && cu.reportTaskProgress[id];
                        if (id === "books") {
                            mergedRtProgress[id] = localRt || cloudRt;
                            return;
                        }
                        if (localRt && !cloudRt) {
                            mergedRtProgress[id] = { ...localRt };
                        } else if (cloudRt && !localRt) {
                            mergedRtProgress[id] = { ...cloudRt };
                        } else if (localRt && cloudRt) {
                            const localAnsCount = localRt.answers ? Object.keys(localRt.answers).length : 0;
                            const cloudAnsCount = cloudRt.answers ? Object.keys(cloudRt.answers).length : 0;
                            const preferLocalRt = (localRt.completed && !cloudRt.completed) ||
                                (Boolean(localRt.completed) === Boolean(cloudRt.completed) && (isLocalSessionAuthoritative || localAnsCount >= cloudAnsCount));
                            mergedRtProgress[id] = preferLocalRt ? { ...cloudRt, ...localRt } : { ...localRt, ...cloudRt };
                        }
                        const rData = (localRt && localRt.reviewData && Object.keys(localRt.reviewData).length > 0)
                            ? localRt.reviewData
                            : (cloudRt && cloudRt.reviewData ? cloudRt.reviewData : null);
                        if (rData && mergedRtProgress[id]) {
                            mergedRtProgress[id].reviewData = rData;
                        }
                    });
                    lu.reportTaskProgress = mergedRtProgress;

                    // Smart bidirectional merge for flashcards (Official SM-2 & Personal Decks)
                    const localCards = Array.isArray(lu.flashcards) ? lu.flashcards : [];
                    const cloudCards = Array.isArray(cu.flashcards) ? cu.flashcards : [];
                    if (cloudCards.length > 0 || localCards.length > 0) {
                        const cardMap = new Map();
                        const deletedSet = new Set(Array.isArray(lu.deletedPersonalFlashcards) ? lu.deletedPersonalFlashcards : []);
                        const isCloudNewer = (cu.lastUpdated || 0) > (lu.lastUpdated || 0);
                        const cloudCardIdSet = new Set(cloudCards.map(c => c && c.id).filter(Boolean));
                        
                        // 1. Add valid local cards that have not been marked as deleted
                        localCards.forEach(c => { 
                            if (!c || !c.id) return;
                            if (deletedSet.has(c.id)) return;
                            // If cloud is strictly newer and this personal card does not exist in cloud, it was deleted remotely
                            if (c.isOfficial === false && isCloudNewer && !cloudCardIdSet.has(c.id)) {
                                return;
                            }
                            cardMap.set(c.id, c); 
                        });

                        // 2. Process cloud cards
                        cloudCards.forEach(cc => {
                            if (!cc || !cc.id) return;
                            // If this personal card was deleted locally, do NOT resurrect it!
                            if (deletedSet.has(cc.id)) return;

                            const lc = cardMap.get(cc.id);
                            if (!lc) {
                                // For personal cards: if local state is newer or equal, local deletion is authoritative
                                const isPersonal = cc.isOfficial === false;
                                if (isPersonal && !isCloudNewer) {
                                    return;
                                }
                                cardMap.set(cc.id, cc);
                            } else {
                                const lcTime = lc.lastReviewDate || lc.lastUpdated || 0;
                                const ccTime = cc.lastReviewDate || cc.lastUpdated || 0;
                                if (ccTime > lcTime) {
                                    cardMap.set(cc.id, {
                                        ...lc,
                                        ...cc,
                                        front: cc.front || lc.front,
                                        back: cc.back || lc.back,
                                        deck: cc.deck || lc.deck,
                                        category: cc.category || lc.category || cc.deck || lc.deck
                                    });
                                }
                            }
                        });
                        lu.flashcards = Array.from(cardMap.values());
                    }

                    // Smart Progress Sync: Merge question states per ID so neither device ever loses answers, bookmarks, notes, or highlights!
                    const cloudHasAnswers = hasAnsweredQuestions(cu.questions);
                    const localHasAnswers = hasAnsweredQuestions(lu.questions);
                    const hadLocalTimestamp = (lu.lastUpdated || 0) > 0;

                    if (cloudHasAnswers && localHasAnswers) {
                        const qMap = new Map();
                        lu.questions.forEach(q => { if (q && q.id) qMap.set(q.id, q); });
                        cu.questions.forEach(cq => {
                            if (!cq || !cq.id) return;
                            const lq = qMap.get(cq.id);
                            if (!lq) {
                                qMap.set(cq.id, cq);
                            } else {
                                const mergedQ = {
                                    ...cq,
                                    ...lq,
                                    status: (lq.status && lq.status !== "unused") ? lq.status : (isLocalSessionAuthoritative && lu._allowEmptyWipeOnce ? lq.status : (cq.status || "unused")),
                                    marked: Boolean(lq.marked || (!isLocalSessionAuthoritative && cq.marked)),
                                    notes: (lq.notes && String(lq.notes).trim() !== "") ? lq.notes : (cq.notes || ""),
                                    highlightedHtml: (lq.highlightedHtml && String(lq.highlightedHtml).trim() !== "") ? lq.highlightedHtml : (cq.highlightedHtml || ""),
                                    userAnswer: (lq.userAnswer !== null && lq.userAnswer !== undefined) ? lq.userAnswer : (isLocalSessionAuthoritative && lu._allowEmptyWipeOnce ? null : (cq.userAnswer !== undefined ? cq.userAnswer : null))
                                };
                                qMap.set(cq.id, mergedQ);
                            }
                        });
                        lu.questions = Array.from(qMap.values());
                    } else if (cloudHasAnswers && !localHasAnswers && !(isLocalSessionAuthoritative && lu._allowEmptyWipeOnce)) {
                        lu.questions = cu.questions;
                    }

                    const localHasUnsyncedData =
                        (localHasAnswers && !cloudHasAnswers) ||
                        (localTests.length > cloudTests.length) ||
                        (Object.keys(lu.reportTaskProgress || {}).filter(k => k !== "books").length > Object.keys(cu.reportTaskProgress || {}).filter(k => k !== "books").length) ||
                        ((Array.isArray(lu.flashcards) ? compactUserFlashcards(lu.flashcards).length : 0) > (Array.isArray(cu.flashcards) ? cu.flashcards.length : 0));

                    if (hadLocalTimestamp || localHasUnsyncedData) {
                        lu.lastUpdated = Math.max(lu.lastUpdated || 0, cu.lastUpdated || 0, localHasUnsyncedData ? Date.now() : 0);
                    } else {
                        lu._syncedFromCloudTimestamp = cu.lastUpdated || 0;
                    }
                    
                    // If this is the current logged-in user, also update active state immediately!
                    if (state.currentUser && state.currentUser.email.toLowerCase() === lu.email.toLowerCase()) {
                        state.tests = lu.tests || [];
                        state.notebookNotes = lu.notebookNotes || [];
                        state.flashcards = lu.flashcards || [];
                        loadUserSpecificProgress(state.currentUser.email);
                        if (lu.questions && lu.questions.length > 0) {
                            const templateQuestions = (globalQuestionsCache && globalQuestionsCache.length > 0) ? globalQuestionsCache : getGroupQuestionsSeed();
                            state.questions = mergeQuestionsWithGlobal(lu.questions, templateQuestions);
                        }
                        state.currentUser.lastUpdated = lu.lastUpdated;
                        if (state.activeView !== "admin-panel") {
                            triggerViewRefresh();
                        }
                    }
                } else {
                    state.users.push(cu);
                    if (state.currentUser && state.currentUser.email.toLowerCase() === cu.email.toLowerCase()) {
                        state.tests = Array.isArray(cu.tests) ? cu.tests : [];
                        state.notebookNotes = Array.isArray(cu.notebookNotes) ? cu.notebookNotes : [];
                        state.flashcards = Array.isArray(cu.flashcards) && cu.flashcards.length > 0 ? cu.flashcards : state.flashcards;
                        loadUserSpecificProgress(state.currentUser.email);
                        if (Array.isArray(cu.questions) && cu.questions.length > 0) {
                            const templateQuestions = (globalQuestionsCache && globalQuestionsCache.length > 0) ? globalQuestionsCache : getGroupQuestionsSeed();
                            state.questions = mergeQuestionsWithGlobal(cu.questions, templateQuestions);
                        }
                        state.currentUser.lastUpdated = cu.lastUpdated;
                        if (state.activeView !== "admin-panel") {
                            triggerViewRefresh();
                        }
                    }
                }
            });
            // Prune users that were deleted from the cloud database so deleted accounts do not persist in admin view
            if (isAdmin && Array.isArray(cloudUsers) && cloudUsers.length > 0) {
                const cloudEmailSet = new Set(cloudUsers.map(cu => cu.email.toLowerCase()));
                state.users = (state.users || []).filter(u => {
                    const email = (u.email || "").toLowerCase();
                    return cloudEmailSet.has(email) || (state.currentUser && state.currentUser.email.toLowerCase() === email);
                });
                saveStateToStorage(true);
            }
            if (isAdmin && typeof renderAdminApprovalsTab === "function") {
                renderAdminApprovalsTab();
            }
        }
    } catch (e) {
        console.warn("[SyncUsers] Cloud fetch error:", e);
    }

    // 3. Determine which users to write back to Supabase
    // AMBOSS-Grade Personal Ledger: The authenticated user (whether student or admin)
    // syncs their own personal progress/test row. Other students' records are never bulk-written.
    let usersToWrite = [];
    if (targetEmail) {
        const matchingUser = state.users.find(u => isSameEmail(u && u.email, targetEmail));
        if (matchingUser && matchingUser.lastUpdated > 0) {
            usersToWrite = [matchingUser];
        }
    }

    let allPushesSucceeded = true;

    // Upsert records to Supabase in parallel via unified Zero-Trust RPC (covers ALL 5 progress pillars in 1 request!)
    const promises = usersToWrite.map(async (user) => {
        const nonDefaultQuestions = buildCompactedQuestionDelta(user.questions || []);
        const compactedTests = compactUserTests(user.tests || []);
        const compactedRtProgress = compactUserReportTaskProgress(user.reportTaskProgress || {});
        const compactedCards = compactUserFlashcards(user.flashcards || []);
        const allowEmptyWipe = Boolean(user._allowEmptyWipeOnce);
        const cleanUserEmail = normalizeEmail(user.email);

        const payload = {
            email: cleanUserEmail,
            group_name: group,
            password_hash: user.password,
            role: user.role || "student",
            status: user.status || "approved",
            date_registered: user.dateRegistered,
            questions: nonDefaultQuestions,
            tests: compactedTests,
            notebook_notes: user.notebookNotes || [],
            flashcards: compactedCards,
            report_task_progress: compactedRtProgress,
            display_name: user.displayName || "",
            last_updated: user.lastUpdated || Date.now()
        };

        // Primary: Unified Authoritative Zero-Trust Progress RPC (saves tests, notes, flashcards, questions, AND report_task_progress!)
        let rpcPushed = false;
        try {
            const rpcRes = await supabaseRequest("rpc/update_user_progress_rpc", {
                method: "POST",
                body: JSON.stringify({
                    p_user_email: cleanUserEmail,
                    p_group: group,
                    p_tests: compactedTests,
                    p_notebook_notes: user.notebookNotes || [],
                    p_flashcards: compactedCards,
                    p_questions: nonDefaultQuestions,
                    p_report_task_progress: compactedRtProgress,
                    p_last_updated: payload.last_updated,
                    p_allow_empty_wipe: allowEmptyWipe,
                    p_password_hash: (state.currentUser && state.currentUser.password) || user.password || ""
                })
            });
            if (rpcRes && rpcRes.success !== false && (rpcRes.success || !rpcRes.error)) {
                rpcPushed = true;
                user._allowEmptyWipeOnce = false;
            }
        } catch (rpcErr) {
            console.warn("[SyncUsers] update_user_progress_rpc deferred:", rpcErr);
        }

        // Secondary fallback ONLY if RPC failed
        if (!rpcPushed) {
            const activeBearer = await getValidSupabaseAccessToken();
            if (activeBearer) {
                try {
                    const patchRes = await supabaseRequest(`hawari_users?email=eq.${encodeURIComponent(payload.email)}&group_name=eq.${encodeURIComponent(group)}`, {
                        method: "PATCH",
                        headers: {
                            "Prefer": "return=minimal"
                        },
                        body: JSON.stringify({
                            questions: nonDefaultQuestions,
                            tests: compactedTests,
                            notebook_notes: user.notebookNotes || [],
                            flashcards: compactedCards,
                            report_task_progress: compactedRtProgress,
                            display_name: user.displayName || "",
                            last_updated: payload.last_updated
                        })
                    });
                    if (!patchRes || patchRes.success !== false) {
                        rpcPushed = true;
                        user._allowEmptyWipeOnce = false;
                    }
                } catch (err) {
                    console.warn(`[SyncUsers] Direct PATCH fallback failed for ${cleanUserEmail}:`, err);
                }
            }
        }

        if (!rpcPushed) {
            allPushesSucceeded = false;
            enqueuePendingSync({
                entityType: "student_progress",
                id: `progress_${cleanUserEmail}_${group}`,
                email: cleanUserEmail,
                group: group,
                payload: payload
            });
        }
    });
    await Promise.all(promises);

    // 4. Save to local storage using encrypted local helper
    encryptLocal(getGroupKey(STORAGE_KEYS.USERS), state.users);
    return allPushesSucceeded;
    } finally {
        _isSyncInProgress = false;
        if (_syncQueuedAfterCurrent) {
            const runForced = _syncQueuedForce;
            _syncQueuedAfterCurrent = false;
            _syncQueuedForce = false;
            setTimeout(() => {
                syncUsersWithCloud(runForced).catch(() => {});
            }, 150);
        }
    }
}

// ================= AUTHENTICATION FLOW =================
let simulatedCode = null;
let currentAuthenticatingEmail = null;

function initAuthFlow() {
    const btnSendCode = document.getElementById("btn-send-code");
    const btnCheckStatus = document.getElementById("btn-check-status");
    const btnLogout = document.getElementById("btn-logout");
    const emailInput = document.getElementById("auth-email");
    
    // New controls
    const btnLoginSubmit = document.getElementById("btn-login-submit");
    const btnRegisterSubmit = document.getElementById("btn-register-submit");
    const passwordLoginInput = document.getElementById("auth-login-password");
    const passwordRegInput = document.getElementById("auth-reg-password");
    const passwordRegConfirmInput = document.getElementById("auth-reg-confirm");

    const backToEmail1 = document.getElementById("btn-back-to-email-1");
    const backToEmail2 = document.getElementById("btn-back-to-email-2");
    const backToEmail3 = document.getElementById("btn-back-to-email-3");

    // Enter Key Listeners for form submission
    if (emailInput) {
        emailInput.addEventListener("keydown", (e) => {
            if (e.key === "Enter") {
                e.preventDefault();
                btnSendCode.click();
            }
        });
    }

    if (passwordLoginInput) {
        passwordLoginInput.addEventListener("keydown", (e) => {
            if (e.key === "Enter") {
                e.preventDefault();
                btnLoginSubmit.click();
            }
        });
    }

    if (passwordRegConfirmInput) {
        passwordRegConfirmInput.addEventListener("keydown", (e) => {
            if (e.key === "Enter") {
                e.preventDefault();
                btnRegisterSubmit.click();
            }
        });
    }

    // Helper: Direct RPC cloud user status check (bypasses table RLS safely)
    async function fetchUserStatusFromCloud(email) {
        const cleanEmail = (email || "").trim().toLowerCase();
        const group = state.activeGroup || "infection";
        if (!cleanEmail) return null;

        try {
            const res = await supabaseRequest(`rpc/check_email_status`, {
                method: "POST",
                body: JSON.stringify({ lookup_email: cleanEmail, p_group: group })
            });
            if (res && typeof res === "object" && res.exists !== undefined) {
                return res;
            }
        } catch (e) {
            console.warn("[Auth] check_email_status RPC warning:", e);
        }
        return null;
    }

    // Email Step Continue
    if (btnSendCode) {
        btnSendCode.addEventListener("click", async () => {
            let email = normalizeEmail(emailInput.value);
            console.log("[Auth] Continue button clicked. Normalized email value:", email);
            if (!email) {
                showToast("Email Required", "Please enter an email address", "danger");
                return;
            }
            if (!email.includes("@")) {
                email += "@gmail.com";
                console.log("[Auth] Automatically appended domain. Email is now:", email);
            }
            emailInput.value = email;
            if (!email.endsWith("@gmail.com")) {
                showToast("Gmail Only", "Only Gmail email accounts are allowed on this portal.", "warning");
                return;
            }

            // Show loading spinner on button
            btnSendCode.disabled = true;
            btnSendCode.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Checking...`;

            currentAuthenticatingEmail = email;

            // 1. First check live approval status from cloud RPC
            let cloudStatus = null;
            try {
                cloudStatus = await fetchUserStatusFromCloud(email);
            } catch (e) {
                console.warn("[Auth] Cloud email status check failed:", e);
            }

            btnSendCode.disabled = false;
            btnSendCode.innerHTML = `Continue <i class="fa-solid fa-arrow-right"></i>`;

            if (cloudStatus && cloudStatus.exists) {
                // User found in cloud - update or create local stub with lastUpdated: 0 so cloud progress is NEVER overwritten!
                let localUser = state.users.find(u => isSameEmail(u && u.email, email));
                if (!localUser) {
                    localUser = {
                        email: email,
                        password: "",
                        displayName: cloudStatus.displayName || "",
                        status: cloudStatus.status || "approved",
                        role: cloudStatus.role || "student",
                        dateRegistered: new Date().toLocaleDateString(),
                        questions: [],
                        tests: [],
                        notebookNotes: [],
                        flashcards: [],
                        reportTaskProgress: {},
                        lastUpdated: 0
                    };
                    state.users.push(localUser);
                } else {
                    localUser.email = email;
                    localUser.status = cloudStatus.status || localUser.status;
                    localUser.role = cloudStatus.role || localUser.role;
                    if (cloudStatus.displayName) localUser.displayName = cloudStatus.displayName;
                }
                saveStateToStorage(true);

                if (cloudStatus.status === "approved") {
                    showAuthStep("auth-password-step");
                    document.getElementById("login-email-display").innerText = email;
                    passwordLoginInput.value = "";
                    passwordLoginInput.focus();
                } else {
                    showAuthStep("auth-pending-step");
                    document.getElementById("pending-email-display").innerText = email;
                }
                return;
            }

            if (cloudStatus !== null && !cloudStatus.exists) {
                // Authoritative Cloud Response: User does NOT exist in cloud (deleted or never registered)
                // Purge any stale local record to eliminate zombie accounts resurrecting
                state.users = (state.users || []).filter(u => u.email.toLowerCase() !== email.toLowerCase());
                saveStateToStorage(true);

                showAuthStep("auth-register-step");
                document.getElementById("register-email-display").innerText = email;
                passwordRegInput.value = "";
                passwordRegConfirmInput.value = "";
                passwordRegInput.focus();
                showToast("حساب غير مسجل", "هذا الحساب غير موجود في السيرفر أو تم حذفه من قِبل الإدارة. يمكنك طلب الانضمام كطالب جديد.", "warning");
                return;
            }

            // Fallback: Check local state.users ONLY if cloud check was completely offline (cloudStatus === null)
            const user = state.users.find(u => u.email.toLowerCase() === email.toLowerCase());
            if (user) {
                if (user.status === "approved") {
                    showAuthStep("auth-password-step");
                    document.getElementById("login-email-display").innerText = email;
                    passwordLoginInput.value = "";
                    passwordLoginInput.focus();
                } else {
                    showAuthStep("auth-pending-step");
                    document.getElementById("pending-email-display").innerText = email;
                }
            } else {
                showAuthStep("auth-register-step");
                document.getElementById("register-email-display").innerText = email;
                passwordRegInput.value = "";
                passwordRegConfirmInput.value = "";
                passwordRegInput.focus();
            }
        });
    }

    function getAuthLockItem(key) {
        try { return localStorage.getItem(key); } catch (e) { return sessionStorage.getItem(key); }
    }
    function setAuthLockItem(key, val) {
        try { localStorage.setItem(key, val); } catch (e) { sessionStorage.setItem(key, val); }
    }
    function removeAuthLockItem(key) {
        try { localStorage.removeItem(key); } catch (e) {}
        try { sessionStorage.removeItem(key); } catch (e) {}
    }

    function checkLoginLockout(email) {
        const keyEmail = String(email || "").trim().toLowerCase();
        const lockoutTime = getAuthLockItem("lockout_" + keyEmail);
        if (lockoutTime) {
            const remaining = parseInt(lockoutTime, 10) - Date.now();
            if (remaining > 0) {
                return Math.ceil(remaining / 1000);
            }
            // Lockout expired: reset both lockout and failed attempt counter so user gets a fresh 5 attempts
            removeAuthLockItem("lockout_" + keyEmail);
            removeAuthLockItem("attempts_" + keyEmail);
        }
        return 0;
    }

    function setLoginLockout(email) {
        const keyEmail = String(email || "").trim().toLowerCase();
        const lockoutUntil = Date.now() + 5 * 60 * 1000;
        setAuthLockItem("lockout_" + keyEmail, lockoutUntil.toString());
    }

    // Submit Password Login
    if (btnLoginSubmit) {
        btnLoginSubmit.addEventListener("click", async () => {
            const rawPassword = passwordLoginInput.value;
            const password = cleanPasswordInput(rawPassword);
            console.log("[Auth] Login button clicked. currentAuthenticatingEmail:", currentAuthenticatingEmail);
            if (!password) {
                showToast("Password Required", "Please enter your password.", "danger");
                return;
            }

            const lockoutSec = checkLoginLockout(currentAuthenticatingEmail);
            if (lockoutSec > 0) {
                showToast("Locked Out", `Too many failed attempts. Try again in ${Math.ceil(lockoutSec / 60)} minute(s).`, "danger");
                return;
            }

            console.log("[Auth] Searching user records in database for:", currentAuthenticatingEmail);
            let user = state.users.find(u => u.email.toLowerCase() === currentAuthenticatingEmail.toLowerCase());
            const hashedInput = sha256Sync(password);
            const trimmedPassword = password.trim();
            const hashedTrimmed = trimmedPassword !== password ? sha256Sync(trimmedPassword) : hashedInput;
            let matchedHash = hashedInput;
            let hadNetworkFailure = false;

            let isPasswordValid = Boolean(
                user && user.password && (user.password === hashedInput || user.password === hashedTrimmed)
            );
            if (isPasswordValid && user.password === hashedTrimmed) {
                matchedHash = hashedTrimmed;
            }

            // Cross-device / new browser fallback: Verify password hash against Supabase if not matched locally
            if (!isPasswordValid) {
                btnLoginSubmit.disabled = true;
                btnLoginSubmit.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Verifying...`;
                try {
                    let verifyRes = await supabaseRequest("rpc/verify_student_credentials", {
                        method: "POST",
                        body: JSON.stringify({
                            p_email: currentAuthenticatingEmail.trim().toLowerCase(),
                            p_password_hash: hashedInput,
                            p_group: state.activeGroup || "infection"
                        })
                    });

                    // If user accidentally had a leading/trailing space from mobile keyboard/clipboard, check trimmed hash too
                    if (verifyRes && !verifyRes.success && !verifyRes.isNetworkError && hashedTrimmed !== hashedInput) {
                        const trimmedVerifyRes = await supabaseRequest("rpc/verify_student_credentials", {
                            method: "POST",
                            body: JSON.stringify({
                                p_email: currentAuthenticatingEmail.trim().toLowerCase(),
                                p_password_hash: hashedTrimmed,
                                p_group: state.activeGroup || "infection"
                            })
                        });
                        if (trimmedVerifyRes && trimmedVerifyRes.success) {
                            verifyRes = trimmedVerifyRes;
                            matchedHash = hashedTrimmed;
                        }
                    }

                    if (verifyRes && verifyRes.isNetworkError) {
                        hadNetworkFailure = true;
                    } else if (verifyRes && verifyRes.success) {
                        isPasswordValid = true;
                        if (user) {
                            user.password = matchedHash;
                            user.status = verifyRes.status || user.status || "approved";
                            user.role = verifyRes.role || user.role || "student";
                            if (verifyRes.displayName) user.displayName = verifyRes.displayName;
                        } else {
                            user = {
                                email: normalizeEmail(currentAuthenticatingEmail),
                                password: matchedHash,
                                displayName: verifyRes.displayName || normalizeEmail(currentAuthenticatingEmail).split("@")[0],
                                status: verifyRes.status || "approved",
                                role: verifyRes.role || "student",
                                dateRegistered: new Date().toLocaleDateString(),
                                questions: [],
                                tests: [],
                                notebookNotes: [],
                                flashcards: [],
                                reportTaskProgress: {},
                                lastUpdated: 0
                            };
                            state.users.push(user);
                        }
                        encryptLocal(getGroupKey(STORAGE_KEYS.USERS), state.users);
                    }
                } catch (verifyErr) {
                    hadNetworkFailure = true;
                    console.warn("[Auth] verify_student_credentials RPC warning:", verifyErr);
                }

                // If still not valid, try GoTrue password token directly as fallback (WITHOUT auto-signup!)
                if (!isPasswordValid) {
                    try {
                        const tokenRes = await loginToSupabaseAuth(currentAuthenticatingEmail, password, false);
                        if (tokenRes && tokenRes.access_token) {
                            isPasswordValid = true;
                            hadNetworkFailure = false;
                            if (user) {
                                user.password = matchedHash;
                            } else {
                                user = {
                                    email: normalizeEmail(currentAuthenticatingEmail),
                                    password: matchedHash,
                                    displayName: normalizeEmail(currentAuthenticatingEmail).split("@")[0],
                                    status: "approved",
                                    role: "student",
                                    dateRegistered: new Date().toLocaleDateString(),
                                    questions: [],
                                    tests: [],
                                    notebookNotes: [],
                                    flashcards: [],
                                    reportTaskProgress: {},
                                    lastUpdated: 0
                                };
                                state.users.push(user);
                            }
                            encryptLocal(getGroupKey(STORAGE_KEYS.USERS), state.users);
                        }
                    } catch (gtErr) {
                        console.warn("[Auth] GoTrue token fallback notice:", gtErr);
                    }
                }

                btnLoginSubmit.disabled = false;
                btnLoginSubmit.innerHTML = `Log In <i class="fa-solid fa-right-to-bracket"></i>`;
            }
            
            if (isPasswordValid && user) {
                const isAdminUser = isUserAdmin(user);
                if (!isAdminUser && user.status !== "approved") {
                    showToast("الحساب قيد الاعتماد", "حسابك لا يزال قيد المراجعة والموافقة من الإدارة.", "warning");
                    showAuthStep("auth-pending-step");
                    const pendingDisplay = document.getElementById("pending-email-display");
                    if (pendingDisplay) pendingDisplay.innerText = currentAuthenticatingEmail;
                    return;
                }

                // Show loading spinner
                btnLoginSubmit.disabled = true;
                btnLoginSubmit.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Logging in...`;

                try {
                    removeAuthLockItem("attempts_" + String(currentAuthenticatingEmail || "").trim().toLowerCase());
                    removeAuthLockItem("lockout_" + String(currentAuthenticatingEmail || "").trim().toLowerCase());
                    console.log("[AUTH-TRACE] custom login success");
                    state.currentUser = user;
                    // Single Active Device Session: rotate local token and claim on cloud (admins exempt)
                    rotateDeviceSessionToken();
                    if (!isAdminUser) {
                        claimActiveDeviceSession(user.email).catch(() => {});
                    }
                    // Smart PDF Vault: Purge previous user's cached vault if a different account logs in
                    if (typeof HawariPdfStorageEngine !== "undefined" && HawariPdfStorageEngine.handleUserLoginSwitch) {
                        HawariPdfStorageEngine.handleUserLoginSwitch(user.email);
                    }
                    const existingSession = getStoredSupabaseSession();
                    const isSessionValid = existingSession && existingSession.access_token && (existingSession.expires_at > Date.now() + 60000);
                    if (!isSessionValid) {
                        await loginToSupabaseAuth(currentAuthenticatingEmail, password, true);
                    }

                    try {
                        // Force sync cloud progress and fetch granted book access list to avoid overwriting newer progress
                        await Promise.allSettled([
                            syncUsersWithCloud(true),
                            fetchGrantedUsersList(true)
                        ]);
                    } catch (e) {
                        console.error("Login sync failed:", e);
                    }

                    loadUserSpecificProgress(user.email);
                    saveStateToStorage(true); // Skip cloud sync because syncUsersWithCloud() was just run and awaited above

                    showToast("Login Success", `Welcome to Hawari Course study engine!`, "success");
                    enterWorkspace();

                    const loginGroup = (state.activeGroup || "infection").toLowerCase().trim();
                    Promise.allSettled([
                        fetchGlobalQuestions(loginGroup),
                        fetchBookLibraryData(loginGroup, true),
                        fetchAnnouncement(loginGroup),
                        fetchCourseQuizzes(loginGroup),
                        fetchReportTasksFromCloud(loginGroup)
                    ]).then(() => {
                        if (state.currentUser) {
                            loadUserSpecificProgress(state.currentUser.email);
                            updateAdminActiveBookUI();
                            triggerViewRefresh();
                        }
                    }).catch(() => {});
                } catch (loginErr) {
                    console.error("[Auth] Login processing error:", loginErr);
                    showToast("Login Error", "حدث خطأ أثناء إتمام تسجيل الدخول، يرجى المحاولة مرة أخرى.", "danger");
                } finally {
                    btnLoginSubmit.disabled = false;
                    btnLoginSubmit.innerHTML = `Log In <i class="fa-solid fa-right-to-bracket"></i>`;
                }
            } else if (hadNetworkFailure) {
                // Network dropped (e.g. ERR_CONNECTION_CLOSED): Do NOT increment failed password attempts or lock out the user!
                showToast("خطأ في الاتصال بالسيرفر", "تعذر الوصول إلى خادم المصادقة بسبب انقطاع مؤقت في الشبكة. يرجى المحاولة مرة أخرى (لم يتم احتساب المحاولة).", "warning");
                passwordLoginInput.focus();
            } else {
                const lockKeyEmail = String(currentAuthenticatingEmail || "").trim().toLowerCase();
                let attempts = parseInt(getAuthLockItem("attempts_" + lockKeyEmail) || "0", 10) + 1;
                setAuthLockItem("attempts_" + lockKeyEmail, attempts.toString());
                if (attempts >= 5) {
                    setLoginLockout(currentAuthenticatingEmail);
                    showToast("Account Locked", "Too many failed attempts. You are locked out for 5 minutes.", "danger");
                } else {
                    showToast("Invalid Password", `The password you entered is incorrect. (${5 - attempts} attempts remaining)`, "danger");
                }
                passwordLoginInput.value = "";
                passwordLoginInput.focus();
            }
        });
    }

    // Submit New Registration Request
    if (btnRegisterSubmit) {
        btnRegisterSubmit.addEventListener("click", async () => {
            const nameInput = document.getElementById("auth-reg-name");
            const name = nameInput ? nameInput.value.trim() : "";
            const password = cleanPasswordInput(passwordRegInput.value);
            const confirm = cleanPasswordInput(passwordRegConfirmInput.value);

            if (!name) {
                showToast("Name Required", "Please enter your full name.", "danger");
                return;
            }

            if (!password || password.length < 6) {
                showToast("Weak Password", "Password must be at least 6 characters long.", "danger");
                return;
            }

            if (password !== confirm) {
                showToast("Mismatch", "Passwords do not match.", "danger");
                return;
            }

            // 1. Create pending account awaiting admin approval
            const newUser = {
                email: currentAuthenticatingEmail,
                password: sha256Sync(password),
                displayName: name,
                status: "pending",
                role: "student",
                dateRegistered: new Date().toLocaleDateString(),
                questions: [],
                tests: [],
                notebookNotes: [],
                flashcards: [],
                reportTaskProgress: {},
                lastUpdated: Date.now()
            };
            const existingIdx = state.users.findIndex(u => u.email.toLowerCase() === currentAuthenticatingEmail.toLowerCase());
            if (existingIdx >= 0) {
                state.users[existingIdx] = newUser;
            } else {
                state.users.push(newUser);
            }
            saveStateToStorage(true);

            // 2. Parallel background auto-signup in Supabase GoTrue Auth
            try {
                fetchSupabaseWithFallback("/auth/v1/signup", {
                    method: "POST",
                    headers: getSupabaseAuthHeaders(null, { "Content-Type": "application/json" }),
                    body: JSON.stringify({ email: currentAuthenticatingEmail, password: password })
                }).catch(e => console.warn("[Auth] Parallel GoTrue signup notice:", e.message));
            } catch (e) {}
            
            // 3. Authoritative direct cloud registration via Zero-Trust RPC (primary) + REST (fallback)
            // Ensures whether the user is brand new or a previously deleted student, they immediately land in Supabase as 'pending'
            const passwordHash = sha256Sync(password);
            const activeCourse = state.activeGroup || "infection";
            let rpcRegistered = false;
            try {
                const regRes = await supabaseRequest("rpc/register_student_rpc", {
                    method: "POST",
                    body: JSON.stringify({
                        p_email: currentAuthenticatingEmail.trim().toLowerCase(),
                        p_password_hash: passwordHash,
                        p_display_name: name,
                        p_group: activeCourse
                    })
                });
                if (regRes && (regRes.success || !regRes.error)) {
                    rpcRegistered = true;
                    console.log("[Auth] register_student_rpc success:", regRes);
                }
            } catch (regRpcErr) {
                console.warn("[Auth] register_student_rpc deferred:", regRpcErr);
            }

            if (!rpcRegistered) {
                const activeBearer = await getValidSupabaseAccessToken();
                if (activeBearer) {
                    try {
                        await supabaseRequest("hawari_users", {
                            method: "POST",
                            headers: { "Prefer": "resolution=merge-duplicates" },
                            body: JSON.stringify({
                                email: currentAuthenticatingEmail.trim().toLowerCase(),
                                group_name: activeCourse,
                                password_hash: passwordHash,
                                role: "student",
                                status: "pending",
                                display_name: name,
                                date_registered: new Date().toLocaleDateString(),
                                questions: [],
                                tests: [],
                                notebook_notes: [],
                                flashcards: [],
                                report_task_progress: {},
                                last_updated: Date.now()
                            })
                        });
                    } catch (restErr) {
                        console.warn("[Auth] Direct REST registration fallback deferred:", restErr);
                    }
                }
            }

            showToast("طلب التسجيل قيد الانتظار", "تم إرسال طلب تسجيلك بنجاح وهو الآن في انتظار موافقة المشرف.", "info");
            showAuthStep("auth-pending-step");
            document.getElementById("pending-email-display").innerText = currentAuthenticatingEmail;
        });
    }

    // Checking status on pending page
    if (btnCheckStatus) {
        btnCheckStatus.addEventListener("click", async () => {
            btnCheckStatus.disabled = true;
            btnCheckStatus.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Checking...`;

            // 1. Direct secure cloud approval check via RPC
            const cloudStatus = await fetchUserStatusFromCloud(currentAuthenticatingEmail);

            if (cloudStatus && cloudStatus.exists && cloudStatus.status === "approved") {
                let localUser = state.users.find(u => u.email.toLowerCase() === currentAuthenticatingEmail.toLowerCase());
                if (localUser) {
                    localUser.status = "approved";
                    localUser.role = cloudStatus.role || localUser.role || "student";
                    if (cloudStatus.displayName) localUser.displayName = cloudStatus.displayName;
                } else {
                    localUser = {
                        email: normalizeEmail(currentAuthenticatingEmail),
                        password: "",
                        displayName: cloudStatus.displayName || "",
                        status: "approved",
                        role: cloudStatus.role || "student",
                        dateRegistered: new Date().toLocaleDateString(),
                        questions: [],
                        tests: [],
                        notebookNotes: [],
                        flashcards: [],
                        reportTaskProgress: {},
                        lastUpdated: 0
                    };
                    state.users.push(localUser);
                }
                saveStateToStorage(true);

                showToast("Approved!", "Your registration request has been approved by the Admin.", "success");
                showAuthStep("auth-password-step");
                document.getElementById("login-email-display").innerText = currentAuthenticatingEmail;
                passwordLoginInput.value = "";
                passwordLoginInput.focus();
            } else {
                showToast("Still Pending", "Your request is still awaiting admin approval.", "info");
            }

            btnCheckStatus.disabled = false;
            btnCheckStatus.innerHTML = `<i class="fa-solid fa-rotate-right"></i> Check Status`;
        });
    }

    // Back Buttons
    if (backToEmail1) backToEmail1.addEventListener("click", () => showAuthStep("auth-email-step"));
    if (backToEmail2) backToEmail2.addEventListener("click", () => showAuthStep("auth-email-step"));
    if (backToEmail3) backToEmail3.addEventListener("click", () => showAuthStep("auth-email-step"));

    // Landing Page CTA Triggers
    const btnLandingLogin = document.getElementById("btn-landing-login");
    const btnLandingRegister = document.getElementById("btn-landing-register");
    const btnAuthBackLanding = document.getElementById("btn-auth-back-landing");
    const btnLandingBackSelector = document.getElementById("btn-landing-back-selector");

    if (btnLandingLogin) {
        btnLandingLogin.addEventListener("click", () => {
            showAuthOverlay();
        });
    }

    if (btnLandingRegister) {
        btnLandingRegister.addEventListener("click", () => {
            showAuthOverlay();
        });
    }

    if (btnAuthBackLanding) {
        btnAuthBackLanding.addEventListener("click", () => {
            showLandingPage();
        });
    }

    if (btnLandingBackSelector) {
        btnLandingBackSelector.addEventListener("click", () => {
            switchCourseTrack();
        });
    }

    // Logout
    function performAppLogout(reason = "", toastType = "info") {
        // Persist locally & immediately flush any pending cloud progress BEFORE clearing currentUser!
        saveStateToStorage(true);
        if (state.currentUser && state.activeGroup) {
            pushProgressKeepalive(false);
            _hasPendingCloudSync = false;
        }
        if (debouncedSyncTimer) {
            clearTimeout(debouncedSyncTimer);
            debouncedSyncTimer = null;
        }
        const currentTrack = state.activeGroup || "infection";
        const activeGroupKey = state.activeGroup ? getGroupKey(STORAGE_KEYS.CURRENT_USER) : null;
        state.currentUser = null;
        if (activeGroupKey) {
            encryptLocal(activeGroupKey, null);
        }
        clearSupabaseSession();
        localStorage.removeItem(`hawari_jwt_${currentTrack}`);
        localStorage.removeItem("hawari_jwt_token");
        state.grantedBookUsers = [];
        try {
            ["infection", "dermatology", "git"].forEach(g => {
                localStorage.removeItem(`hawari_granted_book_users_${g}`);
                localStorage.removeItem(`hawari_granted_book_users_time_${g}`);
            });
        } catch (e) {}

        // DRM Security: Purge decrypted in-memory buffers while retaining AES-GCM 256 encrypted vault on user's device
        if (typeof HawariPdfStorageEngine !== "undefined" && HawariPdfStorageEngine.clearMemoryCache) {
            HawariPdfStorageEngine.clearMemoryCache();
        }

        // Reset auth input fields
        if (emailInput) emailInput.value = "";
        if (passwordLoginInput) passwordLoginInput.value = "";
        if (passwordRegInput) passwordRegInput.value = "";
        if (passwordRegConfirmInput) passwordRegConfirmInput.value = "";
        showAuthStep("auth-email-step");

        // Clean instant-boot flag so app-layout is strictly hidden
        document.documentElement.classList.remove("instant-boot-active");

        // Return to this specific course's landing page
        showLandingPage();
        window.location.hash = `#${currentTrack}`;

        if (reason) {
            showToast(toastType === "danger" ? "جلسة ملغاة" : "تسجيل الخروج", reason, toastType);
        }
    }
    window.performAppLogout = performAppLogout;

    if (btnLogout) {
        btnLogout.addEventListener("click", () => {
            performAppLogout("You have successfully logged out.", "info");
        });
    }
}

function showAuthStep(stepId) {
    document.querySelectorAll(".auth-step").forEach(step => {
        step.classList.remove("active");
    });
    const targetStep = document.getElementById(stepId);
    if (targetStep) targetStep.classList.add("active");
}

function showLandingPage() {
    // Clean instant boot flag from root
    document.documentElement.classList.remove("instant-boot-active");

    const selectorPage = document.getElementById("course-selector-page");
    if (selectorPage) selectorPage.classList.add("hidden");

    const appLayout = document.getElementById("app-layout");
    if (appLayout) {
        appLayout.classList.add("hidden");
        appLayout.classList.add("sidebar-collapsed");
    }

    const authOverlay = document.getElementById("auth-overlay");
    if (authOverlay) authOverlay.classList.add("hidden");

    const landingPage = document.getElementById("landing-page");
    if (landingPage) landingPage.classList.remove("hidden");

    window.scrollTo(0, 0);
}

function showAuthOverlay() {
    // Ensure instant-boot flag is stripped so auth overlay is 100% visible
    document.documentElement.classList.remove("instant-boot-active");

    if (!state.activeGroup) {
        switchCourseTrack();
        return;
    }
    document.getElementById("app-layout").classList.add("hidden");
    document.getElementById("landing-page").classList.add("hidden");
    document.getElementById("auth-overlay").classList.remove("hidden");
    showAuthStep("auth-email-step");
}

function enterWorkspace() {
    if (!state.activeGroup) {
        switchCourseTrack();
        return;
    }
    if (!state.currentUser) {
        showLandingPage();
        return;
    }
    const isCurrentAdmin = isUserAdmin(state.currentUser);
    if (!isCurrentAdmin && state.currentUser.status !== "approved") {
        showToast("حساب غير معتمد", "حسابك لا يزال بانتظار موافقة الإدارة.", "warning");
        showAuthOverlay();
        showAuthStep("auth-pending-step");
        const pendingDisplay = document.getElementById("pending-email-display");
        if (pendingDisplay) pendingDisplay.innerText = state.currentUser.email;
        return;
    }
    // Load progress for this specific logged-in user
    loadUserSpecificProgress(state.currentUser.email);

    // Check if reload happened during active quiz session (Anti-cheat)
    const activeQuizSession = localStorage.getItem("active_quiz_session");
    if (activeQuizSession) {
        submitQuizCheatZero(activeQuizSession, state.currentUser.email);
    }

    document.getElementById("landing-page").classList.add("hidden");
    document.getElementById("auth-overlay").classList.add("hidden");
    document.getElementById("app-layout").classList.remove("hidden");
    
    // Retirement of instant-boot flag now that app-layout is strictly active and visible
    document.documentElement.classList.remove("instant-boot-active");
    
    // Set Profile UI elements
    const friendlyName = (state.currentUser.displayName && state.currentUser.displayName.trim())
        ? state.currentUser.displayName.trim()
        : state.currentUser.email.split("@")[0];
    const displayNameEl = document.getElementById("user-display-name");
    if (displayNameEl) {
        displayNameEl.innerText = friendlyName;
        displayNameEl.title = state.currentUser.email;
    }
    const avatarInitialEl = document.getElementById("user-avatar-initial");
    if (avatarInitialEl) {
        const ch = (friendlyName || state.currentUser.email || "U").trim().charAt(0).toUpperCase();
        avatarInitialEl.innerText = ch || "U";
    }
    const welcomeEl = document.getElementById("welcome-user-name");
    if (welcomeEl) welcomeEl.innerText = friendlyName;
    
    // Set roles
    const roleBadge = document.getElementById("current-user-role");
    const adminNav = document.getElementById("nav-admin-panel");
    
    if (state.currentUser.role === "admin") {
        roleBadge.innerText = "Admin";
        roleBadge.style.backgroundColor = "var(--color-danger-soft)";
        roleBadge.style.color = "var(--color-danger)";
        adminNav.classList.remove("hidden");
        const btnAdminAdd = document.getElementById("btn-admin-add-book");
        if (btnAdminAdd) btnAdminAdd.classList.remove("hidden");
        document.querySelectorAll(".admin-only-btn").forEach(el => el.classList.remove("hidden"));
    } else {
        roleBadge.innerText = "Student";
        roleBadge.style.backgroundColor = "var(--primary-color-soft)";
        roleBadge.style.color = "var(--primary-color)";
        adminNav.classList.add("hidden");
        const btnAdminAdd = document.getElementById("btn-admin-add-book");
        if (btnAdminAdd) btnAdminAdd.classList.add("hidden");
        document.querySelectorAll(".admin-only-btn").forEach(el => el.classList.add("hidden"));
    }

    updateBattleRoomUIElements();
    fetchBattleRoomPublicStatus();

    // Default route
    try {
        if (!window.location.hash) {
            window.location.hash = "#dashboard";
        } else {
            switchView(window.location.hash.substring(1));
        }
    } catch (routeErr) {
        console.warn("[Workspace] Route initialization notice:", routeErr);
    }
}

// ================= VIEW: DASHBOARD =================
let doughnutChart = null;

function renderDashboard() {
    // 1. Gather statistics
    const totalQCount = state.questions.length;
    const incorrectQCount = state.questions.filter(q => q.status === "incorrect").length;
    const markedQCount = state.questions.filter(q => q.marked === true).length;
    const unusedQCount = state.questions.filter(q => q.status === "unused").length;
    const correctQCount = state.questions.filter(q => q.status === "correct").length;
    
    document.getElementById("stat-correct-questions").innerText = correctQCount;
    document.getElementById("stat-incorrect-questions").innerText = incorrectQCount;
    document.getElementById("stat-marked-questions").innerText = markedQCount;
    document.getElementById("stat-unused-questions").innerText = unusedQCount;

    const completedTests = state.tests.filter(t => t.isCompleted);
    document.getElementById("stat-total-tests").innerText = completedTests.length;
    
    let avgScore = 0;
    if (completedTests.length > 0) {
        const totalScore = completedTests.reduce((acc, t) => acc + t.score, 0);
        avgScore = Math.round(totalScore / completedTests.length);
    }
    document.getElementById("stat-avg-score").innerText = `${avgScore}%`;
    document.getElementById("stat-total-notes").innerText = state.notebookNotes.length;

    // 2. Render doughnut chart (with defensive check)
    const ctx = document.getElementById("progress-doughnut-chart");
    if (ctx && typeof Chart !== "undefined") {
        try {
            if (doughnutChart) {
                doughnutChart.destroy();
            }
            
            // Check if all zero
            const datasetsData = [correctQCount, incorrectQCount, unusedQCount];
            const isAllZero = datasetsData.every(v => v === 0);
            
            const chartData = {
                labels: ["Correct", "Incorrect", "Unused"],
                datasets: [{
                    data: isAllZero ? [0, 0, 1] : datasetsData,
                    backgroundColor: isAllZero ? ["#cbd5e1"] : ["#10b981", "#ef4444", "#3b82f6"],
                    borderWidth: 0,
                    hoverOffset: 4
                }]
            };

            doughnutChart = new Chart(ctx, {
                type: 'doughnut',
                data: chartData,
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: {
                        legend: { display: false }
                    },
                    cutout: "75%"
                }
            });
        } catch (chartErr) {
            console.warn("[Dashboard] Chart rendering notice:", chartErr);
        }
    }

    // 3. Render legend summary details
    const legendContainer = document.getElementById("chart-legend-details");
    if (legendContainer) {
        legendContainer.innerHTML = `
            <div class="legend-col">
                <span class="lbl"><span class="dot" style="background-color:#10b981"></span> Correct</span>
                <span class="val text-success">${correctQCount}</span>
            </div>
            <div class="legend-col">
                <span class="lbl"><span class="dot" style="background-color:#ef4444"></span> Incorrect</span>
                <span class="val text-danger">${incorrectQCount}</span>
            </div>
            <div class="legend-col">
                <span class="lbl"><span class="dot" style="background-color:#3b82f6"></span> Unused</span>
                <span class="val text-primary">${unusedQCount}</span>
            </div>
        `;
    }

    // Update Mock Exams Dashboard Stats
    updateDashboardStats();

    // Render announcements and public leaderboard
    renderAnnouncementWidget();
    renderPublicLeaderboard();

    // Quick Actions
    const btnQuickGen = document.getElementById("btn-quick-generate");
    if (btnQuickGen) {
        btnQuickGen.onclick = () => window.location.hash = "#generate-test";
    }

    // Reset Progress Button (AMBOSS-Grade Authoritative Server-First Wipe)
    const btnResetSite = document.getElementById("btn-reset-site");
    if (btnResetSite) {
        btnResetSite.onclick = async () => {
            const confirmReset = confirm("Are you sure you want to reset all your progress, test histories, and notes? This action cannot be undone.");
            if (!confirmReset) return;

            const originalBtnHtml = btnResetSite.innerHTML;
            btnResetSite.disabled = true;
            btnResetSite.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Resetting site data...`;

            try {
                const group = (state.activeGroup || "infection").toLowerCase();
                const userEmail = (state.currentUser && state.currentUser.email ? state.currentUser.email : "").trim().toLowerCase();
                const newTimestamp = Date.now();

                // 1. Clear in-memory state
                state.tests = [];
                state.notebookNotes = [];
                (state.questions || []).forEach(q => {
                    q.status = "unused";
                    q.marked = false;
                    q.notes = "";
                    q.highlightedHtml = "";
                    q.userAnswer = null;
                });

                // Reset flashcards SM-2 review progress
                if (Array.isArray(state.flashcards)) {
                    state.flashcards.forEach(c => {
                        c.status = "review";
                        c.state = "new";
                        c.repetitions = 0;
                        c.interval = 0;
                        c.easeFactor = 2.5;
                        c.nextReviewDate = 0;
                        c.lastReviewDate = null;
                    });
                }

                // Clean local book progress and annotations keys for this user
                try {
                    Object.keys(localStorage).forEach(k => {
                        if (k.startsWith(`hawari_progress_${userEmail}`) || k.startsWith(`hawari_anns_${userEmail}`)) {
                            localStorage.removeItem(k);
                        }
                    });
                } catch (e) {}

                // Update local user record
                if (userEmail && Array.isArray(state.users)) {
                    const localUser = state.users.find(u => u.email && u.email.toLowerCase() === userEmail);
                    if (localUser) {
                        localUser.tests = [];
                        localUser.notebookNotes = [];
                        localUser.reportTaskProgress = {};
                        localUser.flashcards = state.flashcards;
                        localUser.questions = state.questions.map(q => ({
                            id: q.id,
                            status: "unused",
                            marked: false,
                            notes: "",
                            highlightedHtml: "",
                            userAnswer: null
                        }));
                        localUser.lastUpdated = newTimestamp;
                    }
                }
                if (state.currentUser) {
                    state.currentUser.lastUpdated = newTimestamp;
                    state.currentUser.reportTaskProgress = {};
                }

                // 2. Direct authoritative push to Supabase (Server-First Wipe)
                if (userEmail) {
                    let rpcResetDone = false;
                    try {
                        const rpcRes = await supabaseRequest("rpc/reset_user_progress_rpc", {
                            method: "POST",
                            body: JSON.stringify({
                                p_user_email: userEmail,
                                p_group: group,
                                p_password_hash: (state.currentUser && state.currentUser.password) || ""
                            })
                        });
                        if (rpcRes && (rpcRes.success || !rpcRes.error)) {
                            rpcResetDone = true;
                            console.log("[ResetSite] reset_user_progress_rpc success:", rpcRes);
                        }
                    } catch (rpcErr) {
                        console.warn("[ResetSite] reset_user_progress_rpc deferred, trying update_user_progress_rpc fallback:", rpcErr);
                    }

                    if (!rpcResetDone) {
                        try {
                            await supabaseRequest("rpc/update_user_progress_rpc", {
                                method: "POST",
                                body: JSON.stringify({
                                    p_user_email: userEmail,
                                    p_group: group,
                                    p_tests: [],
                                    p_notebook_notes: [],
                                    p_flashcards: state.flashcards || [],
                                    p_last_updated: newTimestamp,
                                    p_allow_empty_wipe: true,
                                    p_password_hash: (state.currentUser && state.currentUser.password) || ""
                                })
                            });
                        } catch (fErr) {
                            console.warn("[ResetSite] update_user_progress_rpc fallback deferred:", fErr);
                        }
                    }

                    // Optional: wipe server book reading progress for clean slate
                    try {
                        supabaseRequest(`hawari_user_book_progress?email=eq.${encodeURIComponent(userEmail)}&group_name=eq.${encodeURIComponent(group)}`, {
                            method: "DELETE"
                        }).catch(() => {});
                    } catch (e) {}
                }

                // 3. Persist cleanly to local storage
                saveStateToStorage(true);

                showToast("Success", "All progress, tests, notebook notes, and reviews have been permanently reset.", "success");
                setTimeout(() => {
                    window.location.reload();
                }, 400);
            } catch (err) {
                console.error("[ResetSite] Direct server reset error:", err);
                showToast("Reset Warning", "Data cleared locally. Syncing with cloud in background.", "warning");
                saveStateToStorage();
                setTimeout(() => {
                    window.location.reload();
                }, 800);
            }
        };
    }
}

const _publicLeaderboardInflight = {};
const PUBLIC_LEADERBOARD_TTL_MS = 15 * 60 * 1000;

function invalidatePublicLeaderboardCache(group = state.activeGroup) {
    const cleanGroup = (group || "infection").toLowerCase().trim();
    try {
        localStorage.removeItem(`hawari_public_leaderboard_v1_${cleanGroup}_time`);
    } catch (e) {}
}

async function fetchPublicLeaderboardTop3(group = state.activeGroup, forceRefresh = false) {
    const cleanGroup = (group || "infection").toLowerCase().trim();
    const cacheKey = `hawari_public_leaderboard_v1_${cleanGroup}`;
    const timeKey = `${cacheKey}_time`;
    const now = Date.now();

    if (!forceRefresh) {
        const lastFetch = Number(localStorage.getItem(timeKey)) || 0;
        if (lastFetch > 0 && (now - lastFetch < PUBLIC_LEADERBOARD_TTL_MS)) {
            try {
                const cached = JSON.parse(localStorage.getItem(cacheKey) || "null");
                if (Array.isArray(cached)) return cached;
            } catch (e) {}
        }
    }

    if (_publicLeaderboardInflight[cleanGroup]) {
        return _publicLeaderboardInflight[cleanGroup];
    }

    _publicLeaderboardInflight[cleanGroup] = supabaseRequest("rpc/get_public_leaderboard_top3", {
        method: "POST",
        body: JSON.stringify({ p_group: cleanGroup })
    }).then(rows => {
        if (Array.isArray(rows)) {
            try {
                localStorage.setItem(cacheKey, JSON.stringify(rows));
                localStorage.setItem(timeKey, String(Date.now()));
            } catch (e) {}
            if (state.activeView === "dashboard" && (state.activeGroup || "infection").toLowerCase().trim() === cleanGroup) {
                renderPublicLeaderboard(true);
            }
            return rows;
        }
        return null;
    }).catch(err => {
        console.warn("[Leaderboard] RPC fetch notice:", err);
        return null;
    }).finally(() => {
        delete _publicLeaderboardInflight[cleanGroup];
    });

    return _publicLeaderboardInflight[cleanGroup];
}

function renderPublicLeaderboard(skipRpcRefresh = false) {
    const container = document.getElementById("dashboard-leaderboard-container");
    if (!container) return;

    const cleanGroup = (state.activeGroup || "infection").toLowerCase().trim();
    const cacheKey = `hawari_public_leaderboard_v1_${cleanGroup}`;
    const timeKey = `${cacheKey}_time`;

    let cachedServerTop3 = null;
    try {
        const raw = localStorage.getItem(cacheKey);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) cachedServerTop3 = parsed;
        }
    } catch (e) {}

    if (!skipRpcRefresh) {
        const lastFetch = Number(localStorage.getItem(timeKey)) || 0;
        if (!cachedServerTop3 || (Date.now() - lastFetch >= PUBLIC_LEADERBOARD_TTL_MS)) {
            fetchPublicLeaderboardTop3(cleanGroup).catch(() => {});
        }
    }

    container.innerHTML = "";

    let activeList = [];
    if (Array.isArray(cachedServerTop3) && cachedServerTop3.length > 0) {
        activeList = cachedServerTop3;
    } else {
        const leaderboardData = [];
        state.users.forEach(user => {
            if (user.status !== "approved") return;

            const solvedPracticeCount = (user.questions || []).filter(q => q.status === "correct" || q.status === "incorrect").length;

            let quizSolvedCount = 0;
            let quizScoreSum = 0;
            state.quizResults.forEach(res => {
                if (isSameEmail(res && res.email, user.email) && res.status === "completed") {
                    quizSolvedCount++;
                    quizScoreSum += res.score;
                }
            });

            let examSolvedCount = 0;
            let examScoreSum = 0;
            if (user.reportTaskProgress) {
                Object.keys(user.reportTaskProgress).forEach(rtId => {
                    const progress = user.reportTaskProgress[rtId];
                    if (progress && progress.completed) {
                        examSolvedCount++;
                        examScoreSum += progress.score || 0;
                    }
                });
            }

            const totalSolved = solvedPracticeCount + quizSolvedCount + examSolvedCount;
            const totalGradedCount = quizSolvedCount + examSolvedCount;
            const avgGradedScore = totalGradedCount > 0 
                ? Math.round((quizScoreSum + examScoreSum) / totalGradedCount) 
                : 0;

            const rankScore = totalSolved + (avgGradedScore * 10);

            leaderboardData.push({
                email: user.email,
                displayName: user.displayName || "",
                totalSolved: totalSolved,
                avgScore: avgGradedScore,
                rankScore: rankScore
            });
        });

        leaderboardData.sort((a, b) => b.rankScore - a.rankScore);
        activeList = leaderboardData.filter(item => item.totalSolved > 0);
    }

    if (activeList.length === 0) {
        container.innerHTML = `
            <div style="text-align: center; padding: 20px; color: var(--text-muted);">
                <i class="fa-solid fa-trophy" style="font-size: 2rem; margin-bottom: 10px; opacity: 0.5;"></i>
                <p style="margin: 0; font-size: 0.9rem;">No leaderboard records found yet.</p>
            </div>
        `;
        return;
    }

    // Public Leaderboard limited strictly to Top 3 to avoid DOM bloat & UI sluggishness
    activeList.slice(0, 3).forEach((item, index) => {
        const div = document.createElement("div");
        div.style.cssText = "display: flex; justify-content: space-between; align-items: center; padding: 10px 12px; background: var(--bg-primary); border-radius: 8px; border: 1px solid var(--border-color);";

        let nameToShow = item.displayName || item.emailPrefix || "";
        if (!nameToShow && item.email) {
            const parts = item.email.split("@");
            const first = parts[0];
            if (first.length > 3) {
                nameToShow = first.substring(0, 3) + "***@" + parts[1];
            } else {
                nameToShow = first + "***@" + parts[1];
            }
        }
        const safeName = typeof sanitizeHTML === "function" ? sanitizeHTML(nameToShow) : nameToShow;

        let rankBadge = "";
        if (index === 0) {
            rankBadge = `<span style="width:26px; height:26px; border-radius:50%; background:linear-gradient(135deg, #fcd34d, #f59e0b); color:#ffffff; font-weight:800; display:inline-flex; align-items:center; justify-content:center; font-size:0.85rem; box-shadow: 0 2px 6px rgba(245,158,11,0.4);" title="المركز الأول 🥇"><i class="fa-solid fa-crown"></i></span>`;
        } else if (index === 1) {
            rankBadge = `<span style="width:26px; height:26px; border-radius:50%; background:linear-gradient(135deg, #e2e8f0, #94a3b8); color:#1e293b; font-weight:800; display:inline-flex; align-items:center; justify-content:center; font-size:0.85rem; box-shadow: 0 2px 6px rgba(148,163,184,0.3);" title="المركز الثاني 🥈">2</span>`;
        } else {
            rankBadge = `<span style="width:26px; height:26px; border-radius:50%; background:linear-gradient(135deg, #fed7aa, #ea580c); color:#ffffff; font-weight:800; display:inline-flex; align-items:center; justify-content:center; font-size:0.85rem; box-shadow: 0 2px 6px rgba(234,88,12,0.3);" title="المركز الثالث 🥉">3</span>`;
        }

        div.innerHTML = `
            <div style="display: flex; align-items: center; gap: 12px;">
                ${rankBadge}
                <span style="font-weight:600; color: var(--text-primary); font-size: 0.95rem;">${safeName}</span>
            </div>
            <div style="display: flex; gap: 15px; font-size: 0.85rem; color: var(--text-secondary); font-weight: 500;">
                <span>Solved: <strong style="color:var(--primary-color);">${item.totalSolved}</strong></span>
                <span>Avg: <strong style="color:var(--color-success);">${item.avgScore}%</strong></span>
            </div>
        `;
        container.appendChild(div);
    });
}

window.downloadStudentNotes = function() {
    if (!state.notebookNotes || state.notebookNotes.length === 0) {
        showToast("No Notes", "لديك قائمة مفكرة فارغة. لا توجد ملاحظات لتحميلها.", "warning");
        return;
    }

    let content = `# Hawari Course Platform - Notebook Export\n`;
    content += `Generated on: ${new Date().toLocaleString()}\n`;
    content += `Student Email: ${state.currentUser ? state.currentUser.email : "N/A"}\n`;
    content += `Course Track: ${state.activeGroup === "infection" ? "Hawari Infection" : (state.activeGroup === "git" ? "Hawari GIT" : "Hawari Dermatology")}\n`;
    content += `==================================================\n\n`;

    state.notebookNotes.forEach((note, index) => {
        const cleanTitle = (note.title || "Untitled Note").replace(/[<>"]/g, "");
        const cleanBody = (note.content || "").replace(/<[^>]*>/g, ""); // strip HTML tags securely

        content += `Note #${index + 1}: ${cleanTitle}\n`;
        if (note.lastSaved) {
            content += `Last Updated: ${new Date(note.lastSaved).toLocaleString()}\n`;
        }
        content += `--------------------------------------------------\n`;
        content += `${cleanBody}\n`;
        content += `==================================================\n\n`;
    });

    try {
        const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        
        const a = document.createElement("a");
        a.href = url;
        a.download = `hawari_notebook_notes_${state.activeGroup}_${Date.now()}.txt`;
        document.body.appendChild(a);
        a.click();
        
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        
        showToast("Success", "Notebook notes downloaded successfully.", "success");
    } catch (e) {
        console.error("Failed to download notebook notes:", e);
        showToast("Error", "Failed to compile notebook download.", "danger");
    }
};

// ================= VIEW: GENERATE TEST =================
let selectedSource = "Past Exam";

function renderGenerateTest() {
    const pastExamQCount = state.questions.filter(q => q.source === "Past Exam").length;
    const collegeMCQQCount = state.questions.filter(q => q.source === "College MCQ" || q.source === "College").length;
    
    document.getElementById("badge-count-past-exam").innerText = `${pastExamQCount} Qs`;
    document.getElementById("badge-count-college-mcq").innerText = `${collegeMCQQCount} Qs`;

    const sourceCards = document.querySelectorAll(".source-card");
    sourceCards.forEach(card => {
        card.onclick = () => {
            sourceCards.forEach(c => c.classList.remove("active"));
            card.classList.add("active");
            selectedSource = card.getAttribute("data-source");
            populateTopicsList();
            updateMatchingQuestionsCount();
        };
    });

    // Populate topics matching selectedSource
    populateTopicsList();

    // Mode Toggle selection
    const modeOptions = document.querySelectorAll(".mode-option");
    const timerWrapper = document.getElementById("custom-timer-wrapper");
    modeOptions.forEach(opt => {
        opt.onclick = () => {
            modeOptions.forEach(o => o.classList.remove("active"));
            opt.classList.add("active");
            
            const mode = opt.getAttribute("data-mode");
            if (mode === "timed") {
                timerWrapper.classList.remove("hidden");
            } else {
                timerWrapper.classList.add("hidden");
            }
            
            updateMatchingQuestionsCount();
        };
    });

    // Input changes listener
    document.getElementById("question-pool").onchange = updateMatchingQuestionsCount;
    document.getElementById("question-count").onchange = updateMatchingQuestionsCount;

    // Start Quiz Action
    document.getElementById("btn-start-test").onclick = startPracticeQuiz;
}

function populateTopicsList() {
    const container = document.getElementById("topics-checkbox-container");
    if (!container) return;

    // Filter questions by selected source and collect unique topics
    const sourceQs = state.questions.filter(q => q.source === selectedSource || (selectedSource === "College MCQ" && q.source === "College") || (selectedSource === "College" && q.source === "College MCQ"));
    const uniqueTopics = [...new Set(sourceQs.map(q => q.topic))];

    container.innerHTML = "";
    
    if (uniqueTopics.length === 0) {
        container.innerHTML = `<span class="text-muted" style="font-size:0.85rem">No topics found for this source.</span>`;
        return;
    }

    uniqueTopics.forEach(topic => {
        const item = document.createElement("label");
        item.className = "topic-checkbox-item";
        item.innerHTML = `
            <input type="checkbox" class="topic-chk" value="${topic}" checked>
            <span>${topic}</span>
        `;
        // Recalculate count on change
        item.querySelector("input").onchange = updateMatchingQuestionsCount;
        container.appendChild(item);
    });
    
    updateMatchingQuestionsCount();
}

function getSelectedTopics() {
    const checkboxes = document.querySelectorAll(".topic-chk:checked");
    return Array.from(checkboxes).map(chk => chk.value);
}

function getFilteredQuestions() {
    const pool = document.getElementById("question-pool").value;
    const selectedTopics = getSelectedTopics();
    
    return state.questions.filter(q => {
        // Source match (flexible for College and College MCQ)
        const isSourceMatch = (q.source === selectedSource) || 
                              (selectedSource === "College MCQ" && q.source === "College") || 
                              (selectedSource === "College" && q.source === "College MCQ");
        if (!isSourceMatch) return false;
        
        // Topic match
        if (!selectedTopics.includes(q.topic)) return false;
        
        // Pool status match
        if (pool === "unused" && q.status !== "unused") return false;
        if (pool === "incorrect" && q.status !== "incorrect") return false;
        if (pool === "marked" && q.marked !== true) return false;
        
        return true;
    });
}

function updateMatchingQuestionsCount() {
    const filtered = getFilteredQuestions();
    const countDisplay = document.getElementById("matching-qs-count");
    if (countDisplay) {
        countDisplay.innerText = filtered.length;
    }
}

function startPracticeQuiz() {
    const filtered = getFilteredQuestions();
    if (filtered.length === 0) {
        showToast("No Questions", "No questions matched your selected criteria.", "warning");
        return;
    }

    const testNameInput = document.getElementById("test-name");
    const testName = testNameInput.value.trim() || `Test #${state.tests.length + 1}`;
    
    const countSelect = document.getElementById("question-count").value;
    let limit = countSelect === "all" ? filtered.length : parseInt(countSelect);
    limit = Math.min(limit, filtered.length);

    // Shuffle questions to select random slice
    const shuffled = [...filtered].sort(() => 0.5 - Math.random());
    const selectedQs = shuffled.slice(0, limit);

    // Check mode
    const activeModeOption = document.querySelector(".mode-option.active");
    const mode = activeModeOption.getAttribute("data-mode"); // "tutor" or "timed"

    // Custom Time Settings
    let timeInSecs = selectedQs.length * 60;
    if (mode === "timed") {
        const customMin = parseInt(document.getElementById("test-time-limit").value);
        if (!isNaN(customMin) && customMin > 0) {
            timeInSecs = customMin * 60;
        }
    }

    // Create practice test object
    const testId = "test_" + Date.now();
    const newTest = {
        id: testId,
        name: testName,
        date: new Date().toLocaleDateString() + " " + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        questionIds: selectedQs.map(q => q.id),
        answers: {}, // Maps qId: selectedOption
        flaggedQuestions: [], // List of flagged qIds inside this test
        score: 0,
        mode: mode,
        isCompleted: false,
        timeRemaining: timeInSecs
    };

    state.tests.push(newTest);
    saveStateToStorage();

    // Reset input fields
    testNameInput.value = "";
    
    // Launch active test screen
    launchActiveTestScreen(newTest);
}

// ================= VIEW: ACTIVE TEST SCREEN =================
let testTimerInterval = null;

function launchActiveTestScreen(testObj) {
    state.activeTest = {
        testId: testObj.id,
        currentQuestionIdx: 0,
        selectedAnswers: { ...testObj.answers },
        flaggedQuestions: new Set(testObj.flaggedQuestions),
        questionIds: [...testObj.questionIds],
        mode: testObj.mode,
        timeRemaining: testObj.timeRemaining
    };

    // Show Fullscreen modal
    document.getElementById("active-test-overlay").classList.remove("hidden");
    document.body.style.overflow = "hidden"; // Disable background scrolling

    // UI headers
    document.getElementById("active-test-title-lbl").innerText = testObj.name;
    document.getElementById("active-test-mode-lbl").innerText = `${testObj.mode} Mode`;
    if (testObj.mode === "tutor") {
        document.getElementById("active-test-mode-lbl").style.backgroundColor = "var(--primary-color-soft)";
        document.getElementById("active-test-mode-lbl").style.color = "var(--primary-color)";
    } else {
        document.getElementById("active-test-mode-lbl").style.backgroundColor = "var(--color-warning-soft)";
        document.getElementById("active-test-mode-lbl").style.color = "var(--color-warning)";
    }

    // Set controls
    initTestControls();
    
    // Load first question
    loadTestQuestion(0);

    // Setup timer
    const timerText = document.getElementById("test-timer-text");
    const timerWrapper = document.getElementById("test-timer-wrapper");
    
    if (testObj.mode === "timed") {
        timerWrapper.classList.remove("hidden");
        updateTimerText(state.activeTest.timeRemaining);
        
        if (testTimerInterval) clearInterval(testTimerInterval);
        testTimerInterval = setInterval(() => {
            if (!state.activeTest) {
                clearInterval(testTimerInterval);
                return;
            }
            state.activeTest.timeRemaining--;
            updateTimerText(state.activeTest.timeRemaining);

            // Persist remaining timer periodically every 5 seconds to survive mobile reloads
            if (state.activeTest.timeRemaining % 5 === 0) {
                const currentTestObj = state.tests.find(t => t.id === state.activeTest.testId);
                if (currentTestObj) {
                    currentTestObj.timeRemaining = state.activeTest.timeRemaining;
                    saveStateToStorage(true);
                }
            }
            
            if (state.activeTest.timeRemaining <= 0) {
                clearInterval(testTimerInterval);
                showToast("Time's Up!", "Your test timer has expired. Submitting the test automatically.", "warning");
                submitActiveTest();
            }
        }, 1000);
    } else {
        // Tutor mode timer acts as count-up timer or we just hide it
        timerWrapper.classList.add("hidden");
    }
}

function updateTimerText(sec) {
    const hrs = Math.floor(sec / 3600);
    const mins = Math.floor((sec % 3600) / 60);
    const secs = sec % 60;
    
    const display = 
        (hrs < 10 ? "0" + hrs : hrs) + ":" + 
        (mins < 10 ? "0" + mins : mins) + ":" + 
        (secs < 10 ? "0" + secs : secs);
        
    document.getElementById("test-timer-text").innerText = display;
}

function initTestControls() {
    // Toggle notes sidebar visibility for Mock Exams
    const notesSidebar = document.getElementById("test-notes-sidebar");
    const testInterfaceBody = document.getElementById("test-interface-body");
    if (notesSidebar && testInterfaceBody) {
        if (state.activeTest && state.activeTest.isReportTask) {
            notesSidebar.classList.add("hidden");
            testInterfaceBody.classList.add("no-notes-sidebar");
        } else {
            notesSidebar.classList.remove("hidden");
            testInterfaceBody.classList.remove("no-notes-sidebar");
        }
    }

    // Questions Sidebar toggler
    const btnToggleQuestions = document.getElementById("btn-toggle-test-questions-sidebar");
    if (btnToggleQuestions && testInterfaceBody) {
        testInterfaceBody.classList.remove("hide-left-sidebar");
        btnToggleQuestions.classList.remove("active");
        btnToggleQuestions.onclick = () => {
            testInterfaceBody.classList.toggle("hide-left-sidebar");
            if (testInterfaceBody.classList.contains("hide-left-sidebar")) {
                btnToggleQuestions.classList.add("active");
            } else {
                btnToggleQuestions.classList.remove("active");
            }
        };
    }

    // Highlighter mode toggler
    const btnHighlighter = document.getElementById("btn-test-highlighter");
    let highlighterActive = false;
    
    btnHighlighter.classList.remove("active");
    btnHighlighter.onclick = () => {
        highlighterActive = !highlighterActive;
        if (highlighterActive) {
            btnHighlighter.classList.add("active");
            showToast("Highlighter Enabled", "Select any text in the question card to apply yellow highlight.", "info");
        } else {
            btnHighlighter.classList.remove("active");
        }
    };

    // Handle mouseup selection inside the question prompt for highlighting
    const promptCard = document.getElementById("active-question-prompt");
    promptCard.onmouseup = () => {
        if (!highlighterActive) return;
        
        const selection = window.getSelection();
        if (!selection.rangeCount || selection.isCollapsed) return;
        
        const range = selection.getRangeAt(0);
        
        // Ensure range is inside promptCard
        let parent = range.commonAncestorContainer;
        if (parent.nodeType === 3) parent = parent.parentNode;
        
        if (promptCard.contains(parent)) {
            const span = document.createElement("span");
            span.className = "text-highlight";
            try {
                range.surroundContents(span);
                
                // Save highlighted HTML to active question object in state
                const activeQId = state.activeTest.questionIds[state.activeTest.currentQuestionIdx];
                const stateQ = (state.activeTest.isReportTask && state.activeTest.rtQuestions) ?
                               state.activeTest.rtQuestions.find(q => q.id === activeQId) :
                               state.questions.find(q => q.id === activeQId);
                if (stateQ) {
                    stateQ.highlightedHtml = promptCard.innerHTML;
                    saveStateToStorage();
                }
            } catch (err) {
                console.log("Highlighter cannot span complex HTML boundaries.");
            }
            selection.removeAllRanges();
        }
    };

    // Flag active question
    const btnFlag = document.getElementById("btn-flag-active-question");
    btnFlag.onclick = () => {
        const qId = state.activeTest.questionIds[state.activeTest.currentQuestionIdx];
        const stateQ = (state.activeTest.isReportTask && state.activeTest.rtQuestions) ?
                       state.activeTest.rtQuestions.find(q => q.id === qId) :
                       state.questions.find(q => q.id === qId);
        
        if (state.activeTest.flaggedQuestions.has(qId)) {
            state.activeTest.flaggedQuestions.delete(qId);
            if (stateQ) stateQ.marked = false;
            btnFlag.classList.remove("flagged");
            btnFlag.innerHTML = `<i class="fa-regular fa-flag"></i> Flag Question`;
        } else {
            state.activeTest.flaggedQuestions.add(qId);
            if (stateQ) stateQ.marked = true;
            btnFlag.classList.add("flagged");
            btnFlag.innerHTML = `<i class="fa-solid fa-flag"></i> Flagged`;
        }
        
        saveStateToStorage();
        renderTestQuestionGrid();
    };

    // Notepad text area auto-save on input
    const notepadInput = document.getElementById("question-notepad-input");
    const notepadStatus = document.getElementById("lbl-notepad-status");
    let debounceSaveTimeout = null;

    notepadInput.oninput = () => {
        notepadStatus.innerHTML = `<i class="fa-solid fa-arrows-rotate fa-spin"></i> Saving...`;
        
        if (debounceSaveTimeout) clearTimeout(debounceSaveTimeout);
        debounceSaveTimeout = setTimeout(() => {
            const qId = state.activeTest.questionIds[state.activeTest.currentQuestionIdx];
            const content = notepadInput.value.trim();
            
            // 1. Update question notes
            const stateQ = (state.activeTest.isReportTask && state.activeTest.rtQuestions) ?
                           state.activeTest.rtQuestions.find(q => q.id === qId) :
                           state.questions.find(q => q.id === qId);
            if (stateQ) {
                stateQ.notes = content;
            }

            // 2. Synchronize to global Notebook notes (only if not a report task mock exam)
            if (!state.activeTest.isReportTask) {
                const testObj = state.tests.find(t => t.id === state.activeTest.testId);
                const noteTitle = `Question #${qId.substring(1)} Note (Test: ${testObj ? testObj.name : "Exam"})`;
                
                let existingNote = state.notebookNotes.find(n => n.qId === qId);
                if (existingNote) {
                    if (content === "") {
                        // Remove if empty
                        state.notebookNotes = state.notebookNotes.filter(n => n.qId !== qId);
                    } else {
                        existingNote.content = sanitizeHTML(content);
                        existingNote.timestamp = new Date().toLocaleDateString();
                    }
                } else if (content !== "") {
                    const newNote = {
                        id: "note_" + Date.now(),
                        title: noteTitle,
                        content: sanitizeHTML(content),
                        timestamp: new Date().toLocaleDateString(),
                        qId: qId,
                        type: "Question Note"
                    };
                    state.notebookNotes.push(newNote);
                }
            }

            saveStateToStorage();
            notepadStatus.innerHTML = `<i class="fa-solid fa-circle-check"></i> Saved`;
        }, 800);
    };

    // Submitting test
    document.getElementById("btn-submit-active-test").onclick = () => {
        const unansweredCount = state.activeTest.questionIds.length - Object.keys(state.activeTest.selectedAnswers).length;
        let confirmMsg = "Are you sure you want to submit this test?";
        if (unansweredCount > 0) {
            confirmMsg = `You have ${unansweredCount} unanswered questions. Are you sure you want to submit?`;
        }
        
        if (confirm(confirmMsg)) {
            submitActiveTest();
        }
    };

    // Suspend test (save progress & close)
    document.getElementById("btn-suspend-active-test").onclick = () => {
        suspendActiveTest();
    };
}

function loadTestQuestion(index) {
    state.activeTest.currentQuestionIdx = index;
    
    const qId = state.activeTest.questionIds[index];
    const qObj = (state.activeTest.isReportTask && state.activeTest.rtQuestions) ?
                 state.activeTest.rtQuestions.find(q => q.id === qId) :
                 state.questions.find(q => q.id === qId);
    
    // Update active indicators
    document.getElementById("lbl-question-current-idx").innerText = index + 1;
    document.getElementById("lbl-question-total-count").innerText = state.activeTest.questionIds.length;

    // Render Question prompt text
    const promptCard = document.getElementById("active-question-prompt");
    // If it has saved highlights, restore them. Else use original text.
    promptCard.innerHTML = qObj.highlightedHtml || qObj.text;

    // Set Flag State
    const btnFlag = document.getElementById("btn-flag-active-question");
    if (state.activeTest.flaggedQuestions.has(qId)) {
        btnFlag.classList.add("flagged");
        btnFlag.innerHTML = `<i class="fa-solid fa-flag"></i> Flagged`;
    } else {
        btnFlag.classList.remove("flagged");
        btnFlag.innerHTML = `<i class="fa-regular fa-flag"></i> Flag Question`;
    }

    // Load question specific notes in textarea
    document.getElementById("question-notepad-input").value = qObj.notes || "";
    document.getElementById("lbl-notepad-status").innerHTML = `<i class="fa-solid fa-circle-check"></i> Saved`;

    // Render Option Choices
    const choicesList = document.getElementById("active-question-choices");
    choicesList.innerHTML = "";

    const savedAns = state.activeTest.selectedAnswers[qId];
    
    // Review mode authoritative data resolution (Self-Contained & Decoupled from volatile global bank)
    const reviewInfo = ((state.activeTest.isCompletedReview || state.activeTest.mode === "tutor") && state.activeTest.reviewData) 
        ? state.activeTest.reviewData[qId] 
        : null;

    const effectiveCorrectOption = (reviewInfo && reviewInfo.correctOption)
        ? String(reviewInfo.correctOption).trim().toUpperCase()
        : (qObj.correctOption ? String(qObj.correctOption).trim().toUpperCase() : null);

    const effectiveExplanation = (reviewInfo && reviewInfo.explanation)
        ? reviewInfo.explanation
        : (qObj.explanation || "");

    // Check if answered (tutor explanation block shows if in Tutor Mode and selected)
    const isAnswered = savedAns !== undefined;
    const explanationPanel = document.getElementById("active-question-explanation");
    
    if (state.activeTest.isCompletedReview) {
        explanationPanel.classList.remove("hidden");
        document.getElementById("lbl-explanation-text").innerText = effectiveExplanation || "جاري جلب التفسير السريري...";
        if (!effectiveExplanation && !state.activeTest._isFetchingReview && !state.activeTest._reviewHydrated && typeof hydrateReviewDataOnDemand === "function") {
            hydrateReviewDataOnDemand(state.activeTest);
        }
    } else if (isAnswered && state.activeTest.mode === "tutor") {
        explanationPanel.classList.remove("hidden");
        document.getElementById("lbl-explanation-text").innerText = effectiveExplanation || "جاري جلب التفسير السريري...";
    } else {
        explanationPanel.classList.add("hidden");
    }

    Object.entries(qObj.options).forEach(([letter, val]) => {
        const choiceBtn = document.createElement("button");
        choiceBtn.className = "choice-btn";
        
        let displayClass = "";
        
        if (isAnswered) {
            if (state.activeTest.mode === "tutor" || state.activeTest.isCompletedReview) {
                // Tutor Mode & Review Mode immediate styling
                if (effectiveCorrectOption && letter.toUpperCase() === effectiveCorrectOption) {
                    displayClass = "correct-choice";
                } else if (letter === savedAns) {
                    displayClass = "incorrect-choice";
                }
            } else {
                // Timed mode selection styling (simple blue indicator)
                if (letter === savedAns) {
                    displayClass = "selected";
                }
            }
        } else if (state.activeTest.isCompletedReview && effectiveCorrectOption && letter.toUpperCase() === effectiveCorrectOption) {
            // Show correct answer even if not answered during review
            displayClass = "correct-choice";
        }

        if (displayClass) choiceBtn.classList.add(displayClass);

        choiceBtn.innerHTML = `
            <span class="choice-letter">${letter}</span>
            <span class="choice-text">${val}</span>
        `;

        choiceBtn.onclick = () => {
            // Lock options in review mode
            if (state.activeTest.isCompletedReview) return;
            // If already answered in tutor mode, locked.
            if (state.activeTest.mode === "tutor" && state.activeTest.selectedAnswers[qId]) return;
            
            selectQuestionAnswer(qId, letter);
        };

        choicesList.appendChild(choiceBtn);
    });

    // Previous/Next buttons setup
    const btnPrev = document.getElementById("btn-prev-question");
    const btnNext = document.getElementById("btn-next-question");
    const totalQs = state.activeTest.questionIds.length;

    if (btnPrev && btnNext) {
        // Previous Button
        if (index === 0) {
            btnPrev.setAttribute("disabled", "true");
            btnPrev.style.opacity = "0.5";
            btnPrev.style.cursor = "not-allowed";
        } else {
            btnPrev.removeAttribute("disabled");
            btnPrev.style.opacity = "1";
            btnPrev.style.cursor = "pointer";
        }
        btnPrev.onclick = () => {
            if (index > 0) {
                loadTestQuestion(index - 1);
            }
        };

        // Next Button
        if (index === totalQs - 1) {
            btnNext.setAttribute("disabled", "true");
            btnNext.style.opacity = "0.5";
            btnNext.style.cursor = "not-allowed";
        } else {
            btnNext.removeAttribute("disabled");
            btnNext.style.opacity = "1";
            btnNext.style.cursor = "pointer";
        }
        btnNext.onclick = () => {
            if (index < totalQs - 1) {
                loadTestQuestion(index + 1);
            }
        };
    }

    renderTestQuestionGrid();
}

function renderTestQuestionGrid() {
    const grid = document.getElementById("test-questions-grid");
    if (!grid) return;

    grid.innerHTML = "";
    
    state.activeTest.questionIds.forEach((qId, idx) => {
        const navBtn = document.createElement("button");
        navBtn.className = "test-nav-btn";
        navBtn.innerText = idx + 1;

        // Current status
        if (state.activeTest.currentQuestionIdx === idx) {
            navBtn.classList.add("current");
        } else if (state.activeTest.selectedAnswers[qId] !== undefined) {
            navBtn.classList.add("answered");
        }

        // Flag status
        if (state.activeTest.flaggedQuestions.has(qId)) {
            navBtn.classList.add("flagged");
        }

        navBtn.onclick = () => {
            loadTestQuestion(idx);
        };

        grid.appendChild(navBtn);
    });
}

async function selectQuestionAnswer(qId, option) {
    state.activeTest.selectedAnswers[qId] = option;
    
    // Save to local storage
    if (state.activeTest.isReportTask) {
        const rtId = state.activeTest.rtId;
        const userRecord = state.users.find(u => isSameEmail(u && u.email, state.currentUser && state.currentUser.email));
        if (userRecord && userRecord.reportTaskProgress && userRecord.reportTaskProgress[rtId]) {
            userRecord.reportTaskProgress[rtId].answers = { ...state.activeTest.selectedAnswers };
            if (state.activeTest.reviewData && Object.keys(state.activeTest.reviewData).length > 0) {
                userRecord.reportTaskProgress[rtId].reviewData = { ...state.activeTest.reviewData };
            }
        }
        saveStateToStorage();
    } else {
        const testObj = state.tests.find(t => t.id === state.activeTest.testId);
        if (testObj) {
            testObj.answers = { ...state.activeTest.selectedAnswers };
            if (state.activeTest.reviewData && Object.keys(state.activeTest.reviewData).length > 0) {
                testObj.reviewData = { ...(testObj.reviewData || {}), ...state.activeTest.reviewData };
            }
            saveStateToStorage();
        }
    }

    const qObj = (state.activeTest.isReportTask && state.activeTest.rtQuestions) ?
                 state.activeTest.rtQuestions.find(q => q.id === qId) :
                 state.questions.find(q => q.id === qId);

    // Tutor Mode: Fetch on-demand explanation & correct option from server grading RPC
    if (state.activeTest.mode === "tutor" && qObj && (!qObj.correctOption || !qObj.explanation)) {
        try {
            const group = (state.activeGroup || "infection").toLowerCase();
            const userEmail = (state.currentUser && state.currentUser.email) ? normalizeEmail(state.currentUser.email) : "";
            const examId = state.activeTest.isReportTask ? (state.activeTest.rtId || state.activeTest.testId) : (state.activeTest.testId || "tutor_step");
            const gradeRes = await supabaseRequest("rpc/submit_and_grade_exam", {
                method: "POST",
                body: JSON.stringify({
                    p_group: group,
                    p_exam_id: examId,
                    p_answers: { [qId]: option },
                    p_email: userEmail,
                    p_question_ids: [qId]
                })
            });
            if (gradeRes && Array.isArray(gradeRes.results) && gradeRes.results.length > 0) {
                const res = gradeRes.results.find(r => r.questionId === qId) || gradeRes.results[0];
                if (res) {
                    qObj.correctOption = res.correctOption;
                    qObj.explanation = res.explanation;
                    qObj.status = res.isCorrect ? "correct" : "incorrect";

                    if (!state.activeTest.reviewData) state.activeTest.reviewData = {};
                    state.activeTest.reviewData[qId] = {
                        correctOption: res.correctOption,
                        explanation: res.explanation,
                        userAns: option,
                        isCorrect: res.isCorrect
                    };

                    if (state.activeTest.isReportTask) {
                        const uRec = state.users.find(u => isSameEmail(u && u.email, userEmail));
                        if (uRec && uRec.reportTaskProgress && uRec.reportTaskProgress[state.activeTest.rtId]) {
                            uRec.reportTaskProgress[state.activeTest.rtId].reviewData = { ...state.activeTest.reviewData };
                        }
                    } else {
                        const tObj = state.tests.find(t => t.id === state.activeTest.testId);
                        if (tObj) tObj.reviewData = { ...(tObj.reviewData || {}), ...state.activeTest.reviewData };
                    }

                    saveStateToStorage();
                    updateDashboardStats();
                }
            }
        } catch (e) {
            console.warn("[Tutor] Explanation on-demand fetch notice:", e);
        }
    } else if (state.activeTest.mode === "tutor" && qObj && qObj.correctOption) {
        qObj.status = (String(option).trim().toUpperCase() === String(qObj.correctOption).trim().toUpperCase()) ? "correct" : "incorrect";
        if (!state.activeTest.reviewData) state.activeTest.reviewData = {};
        state.activeTest.reviewData[qId] = {
            correctOption: qObj.correctOption,
            explanation: qObj.explanation,
            userAns: option,
            isCorrect: qObj.status === "correct"
        };
        if (!state.activeTest.isReportTask) {
            const tObj = state.tests.find(t => t.id === state.activeTest.testId);
            if (tObj) tObj.reviewData = { ...(tObj.reviewData || {}), ...state.activeTest.reviewData };
        }
        saveStateToStorage();
        updateDashboardStats();
    }

    // Refresh display
    loadTestQuestion(state.activeTest.currentQuestionIdx);
}

// ============================================================================
// SELF-HEALING ON-DEMAND EXAM REVIEW ENGINE
// Author: Mustafa Imam | Copyright (c) 2026 Hawari Platform
// ============================================================================
async function hydrateReviewDataOnDemand(activeTestObj) {
    if (!activeTestObj || !activeTestObj.isCompletedReview) return;
    if (activeTestObj._isFetchingReview) return;
    activeTestObj._isFetchingReview = true;

    try {
        const group = (state.activeGroup || "infection").toLowerCase();
        const userEmail = (state.currentUser && state.currentUser.email) ? state.currentUser.email : "";
        const examId = activeTestObj.isReportTask ? (activeTestObj.rtId || activeTestObj.testId) : activeTestObj.testId;
        const answers = activeTestObj.selectedAnswers || {};
        const qIds = activeTestObj.questionIds || [];
        const submissionAnswers = {};
        qIds.forEach(id => {
            submissionAnswers[id] = (answers[id] !== undefined && answers[id] !== null) ? answers[id] : "";
        });

        const gradeRes = await supabaseRequest("rpc/submit_and_grade_exam", {
            method: "POST",
            body: JSON.stringify({
                p_group: group,
                p_exam_id: examId || "review_step",
                p_answers: submissionAnswers,
                p_email: userEmail,
                p_question_ids: qIds
            })
        });

        if (gradeRes && Array.isArray(gradeRes.results) && gradeRes.results.length > 0) {
            if (!activeTestObj.reviewData) activeTestObj.reviewData = {};
            const allowedSet = new Set((qIds || []).map(String));
            gradeRes.results.forEach(res => {
                if (res && res.questionId && (allowedSet.size === 0 || allowedSet.has(String(res.questionId)))) {
                    activeTestObj.reviewData[res.questionId] = {
                        correctOption: res.correctOption,
                        explanation: res.explanation,
                        isCorrect: res.isCorrect,
                        userAns: res.userAns
                    };
                }
            });

            // Persist into userRecord in state.users & testObj in state.tests
            if (activeTestObj.isReportTask) {
                const userRecord = state.users.find(u => u.email.toLowerCase() === (state.currentUser?.email || "").toLowerCase());
                if (userRecord && userRecord.reportTaskProgress && userRecord.reportTaskProgress[activeTestObj.rtId]) {
                    userRecord.reportTaskProgress[activeTestObj.rtId].reviewData = {
                        ...(userRecord.reportTaskProgress[activeTestObj.rtId].reviewData || {}),
                        ...activeTestObj.reviewData
                    };
                }
            } else {
                const targetTest = state.tests.find(t => t.id === activeTestObj.testId);
                if (targetTest) {
                    targetTest.reviewData = {
                        ...(targetTest.reviewData || {}),
                        ...activeTestObj.reviewData
                    };
                }
            }

            saveStateToStorage(true);

            // Re-render currently active review question if still viewing the same review
            if (state.activeTest && state.activeTest.testId === activeTestObj.testId && state.activeTest.isCompletedReview) {
                loadTestQuestion(state.activeTest.currentQuestionIdx);
            }
        }
    } catch (err) {
        console.warn("[Review] On-demand self-healing fetch notice:", err);
    } finally {
        if (activeTestObj) {
            activeTestObj._isFetchingReview = false;
            activeTestObj._reviewHydrated = true;
        }
    }
}

async function submitActiveTest() {
    if (testTimerInterval) clearInterval(testTimerInterval);
    
    const activeTest = state.activeTest;
    if (!activeTest) return;

    const group = state.activeGroup || "infection";
    const userEmail = (state.currentUser && state.currentUser.email) ? state.currentUser.email : "";

    const examQuestionIds = activeTest.isReportTask 
        ? (activeTest.rtQuestions || []).map(q => q.id) 
        : (state.tests.find(t => t.id === activeTest.testId)?.questionIds || []);

    // 1. Submit answers to Server-Side Grading RPC
    let gradeData = null;
    try {
        const submissionAnswers = {};
        (examQuestionIds || []).forEach(id => {
            submissionAnswers[id] = activeTest.selectedAnswers && activeTest.selectedAnswers[id] !== undefined ? activeTest.selectedAnswers[id] : "";
        });

        const gradeRes = await supabaseRequest(`rpc/submit_and_grade_exam`, {
            method: "POST",
            body: JSON.stringify({
                p_group: group,
                p_exam_id: activeTest.isReportTask ? activeTest.rtId : activeTest.testId,
                p_answers: submissionAnswers,
                p_email: userEmail,
                p_question_ids: examQuestionIds
            })
        });
        if (gradeRes && (gradeRes.success || gradeRes.score !== undefined)) {
            gradeData = gradeRes;
        }
    } catch (e) {
        console.warn("[Grading] Server-side grading fallback:", e);
    }

    // Build authoritative reviewData mapping from grading results (Self-Contained Review Payload)
    const reviewData = {};
    const allowedExamQIds = new Set((examQuestionIds || []).map(String));
    if (gradeData && Array.isArray(gradeData.results)) {
        gradeData.results.forEach(res => {
            if (res && res.questionId && (allowedExamQIds.size === 0 || allowedExamQIds.has(String(res.questionId)))) {
                reviewData[res.questionId] = {
                    correctOption: res.correctOption,
                    explanation: res.explanation,
                    isCorrect: res.isCorrect,
                    userAns: res.userAns
                };
            }
        });
    }

    if (activeTest.isReportTask) {
        const rtId = activeTest.rtId;
        const rtQuestions = activeTest.rtQuestions || [];
        const totalQCount = rtQuestions.length;
        
        let score = 0;
        if (gradeData && gradeData.score !== undefined) {
            if (typeof gradeData.correctCount === "number" && totalQCount > 0) {
                score = Math.round((gradeData.correctCount / totalQCount) * 100);
            } else {
                score = gradeData.score;
            }
            if (Array.isArray(gradeData.results)) {
                gradeData.results.forEach(res => {
                    const q = rtQuestions.find(rq => rq.id === res.questionId);
                    if (q) {
                        q.correctOption = res.correctOption;
                        q.explanation = res.explanation;
                    }
                });
            }
        } else {
            let correctCount = 0;
            rtQuestions.forEach(q => {
                const userAns = activeTest.selectedAnswers[q.id];
                if (userAns !== undefined && q.correctOption && String(userAns).trim().toUpperCase() === String(q.correctOption).trim().toUpperCase()) {
                    correctCount++;
                }
            });
            score = totalQCount > 0 ? Math.round((correctCount / totalQCount) * 100) : 0;
        }
        
        // Save to user progress record with self-contained reviewData
        const userRecord = state.users.find(u => isSameEmail(u && u.email, userEmail));
        if (userRecord) {
            if (!userRecord.reportTaskProgress) userRecord.reportTaskProgress = {};
            if (Array.isArray(userRecord.deletedReportTasks)) {
                userRecord.deletedReportTasks = userRecord.deletedReportTasks.filter(id => id !== rtId);
            }
            userRecord.reportTaskProgress[rtId] = {
                answers: { ...activeTest.selectedAnswers },
                flaggedQuestions: Array.from(activeTest.flaggedQuestions),
                timeSpent: activeTest.rtDuration * 60 - activeTest.timeRemaining,
                score: score,
                completed: true,
                reviewData: reviewData
            };
        }
        
        state.activeTest = null;
        invalidatePublicLeaderboardCache();
        saveStateToStorage(true);
        _hasPendingCloudSync = true;
        flushPendingCloudSync(true).catch(err => console.warn("[Sync] Test submit cloud sync deferred:", err));
        
        document.getElementById("active-test-overlay").classList.add("hidden");
        document.body.style.overflow = "auto";
        
        showToast("Mock Exam Submitted", `You finished the exam with a score of ${score}%!`, "success");
        
        updateDashboardStats();
        window.location.hash = "#report-task";
        renderReportTaskStudentView();
        return;
    }
    
    const testObj = state.tests.find(t => t.id === activeTest.testId);
    if (testObj) {
        let score = 0;
        const totalTestQ = (testObj.questionIds || []).length;
        if (gradeData && gradeData.score !== undefined) {
            if (typeof gradeData.correctCount === "number" && totalTestQ > 0) {
                score = Math.round((gradeData.correctCount / totalTestQ) * 100);
            } else {
                score = gradeData.score;
            }
            if (Array.isArray(gradeData.results)) {
                gradeData.results.forEach(res => {
                    const qObj = state.questions.find(q => q.id === res.questionId);
                    if (qObj) {
                        qObj.correctOption = res.correctOption;
                        qObj.explanation = res.explanation;
                        qObj.status = res.isCorrect ? "correct" : (res.userAns ? "incorrect" : "unused");
                    }
                });
            }
        } else {
            let correctCount = 0;
            testObj.questionIds.forEach(qId => {
                const qObj = state.questions.find(q => q.id === qId);
                const userAns = activeTest.selectedAnswers[qId];
                if (qObj && qObj.correctOption) {
                    if (userAns === qObj.correctOption) {
                        correctCount++;
                        qObj.status = "correct";
                    } else if (userAns !== undefined) {
                        qObj.status = "incorrect";
                    } else {
                        qObj.status = "unused";
                    }
                }
            });
            score = totalTestQ > 0 ? Math.round((correctCount / totalTestQ) * 100) : 0;
        }

        testObj.score = score;
        testObj.answers = { ...activeTest.selectedAnswers };
        testObj.flaggedQuestions = Array.from(activeTest.flaggedQuestions);
        testObj.isCompleted = true;
        testObj.timeRemaining = activeTest.timeRemaining;
        testObj.reviewData = reviewData;

        state.activeTest = null;
        invalidatePublicLeaderboardCache();
        saveStateToStorage(true);
        _hasPendingCloudSync = true;
        flushPendingCloudSync(true).catch(err => console.warn("[Sync] Test submit cloud sync deferred:", err));

        document.getElementById("active-test-overlay").classList.add("hidden");
        document.body.style.overflow = "auto";

        showToast("Test Submitted", `You finished "${testObj.name}" with a score of ${testObj.score}%!`, "success");
        
        updateDashboardStats();
        renderDashboard();
        window.location.hash = "#my-tests";
    }
}

function suspendActiveTest() {
    if (testTimerInterval) clearInterval(testTimerInterval);
    
    if (state.activeTest.isReportTask) {
        const rtId = state.activeTest.rtId;
        
        // Save progress in user progress record
        const userRecord = state.users.find(u => isSameEmail(u && u.email, state.currentUser && state.currentUser.email));
        if (userRecord) {
            if (!userRecord.reportTaskProgress) userRecord.reportTaskProgress = {};
            if (Array.isArray(userRecord.deletedReportTasks)) {
                userRecord.deletedReportTasks = userRecord.deletedReportTasks.filter(id => id !== rtId);
            }
            userRecord.reportTaskProgress[rtId] = {
                answers: { ...state.activeTest.selectedAnswers },
                flaggedQuestions: Array.from(state.activeTest.flaggedQuestions),
                timeRemaining: state.activeTest.timeRemaining,
                rtDuration: state.activeTest.rtDuration,
                mode: state.activeTest.mode,
                reviewData: state.activeTest.reviewData ? { ...state.activeTest.reviewData } : {},
                completed: false
            };
        }
        
        state.activeTest = null;
        saveStateToStorage(true);
        _hasPendingCloudSync = true;
        flushPendingCloudSync(true).catch(() => {});
        
        document.getElementById("active-test-overlay").classList.add("hidden");
        document.body.style.overflow = "auto";
        
        showToast("Exam Suspended", "Your progress on this mock exam has been saved. You can resume it anytime.", "info");
        
        updateDashboardStats();
        window.location.hash = "#report-task";
        renderReportTaskStudentView();
        return;
    }
    
    const testObj = state.tests.find(t => t.id === state.activeTest.testId);
    if (testObj) {
        testObj.answers = { ...state.activeTest.selectedAnswers };
        testObj.flaggedQuestions = Array.from(state.activeTest.flaggedQuestions);
        testObj.timeRemaining = state.activeTest.timeRemaining;
        if (state.activeTest.reviewData && Object.keys(state.activeTest.reviewData).length > 0) {
            testObj.reviewData = { ...(testObj.reviewData || {}), ...state.activeTest.reviewData };
        }
        testObj.isCompleted = false; // Remains incomplete for resume

        state.activeTest = null;
        saveStateToStorage(true);
        _hasPendingCloudSync = true;
        flushPendingCloudSync(true).catch(() => {});

        document.getElementById("active-test-overlay").classList.add("hidden");
        document.body.style.overflow = "auto";

        showToast("Test Suspended", `Practice test "${testObj.name}" has been paused. Resume it anytime under My Tests.`, "info");
        window.location.hash = "#my-tests";
    }
}

// ================= VIEW: MY TESTS HISTORY =================
function renderMyTests() {
    const tableBody = document.getElementById("my-tests-table-body");
    const noTestsAlert = document.getElementById("no-tests-alert");
    
    if (!tableBody) return;

    tableBody.innerHTML = "";

    if (state.tests.length === 0) {
        noTestsAlert.classList.remove("hidden");
        return;
    } else {
        noTestsAlert.classList.add("hidden");
    }

    // Sort by date/timestamp descending
    const sortedTests = [...state.tests].reverse();

    sortedTests.forEach(test => {
        const tr = document.createElement("tr");
        
        let scoreLabel = "";
        let actionBtn = "";
        
        if (test.isCompleted) {
            scoreLabel = `<span class="badge ${test.score >= 70 ? 'badge-success' : 'badge-warning'}">${test.score}%</span>`;
            actionBtn = `<button class="btn btn-secondary btn-sm" onclick="reviewCompletedTest('${test.id}')"><i class="fa-solid fa-magnifying-glass"></i> Review</button>`;
        } else {
            scoreLabel = `<span class="badge" style="background-color:var(--primary-color-soft);color:var(--primary-color)">Suspended</span>`;
            actionBtn = `<button class="btn btn-primary btn-sm" onclick="resumePracticeTest('${test.id}')"><i class="fa-solid fa-play"></i> Resume</button>`;
        }

        // Questions Answered metrics
        const answeredQs = Object.keys(test.answers).length;
        const totalQs = test.questionIds.length;
        const progressPercent = Math.round((answeredQs / totalQs) * 100);

        tr.innerHTML = `
            <td>${test.date}</td>
            <td><strong>${test.name}</strong></td>
            <td style="text-transform: capitalize;">${test.mode}</td>
            <td>${scoreLabel}</td>
            <td>
                <div style="font-size:0.8rem;color:var(--text-secondary);margin-bottom:2px">${answeredQs}/${totalQs} solved (${progressPercent}%)</div>
                <div style="width:100px;height:6px;background:var(--border-color);border-radius:3px;overflow:hidden">
                    <div style="width:${progressPercent}%;height:100%;background:var(--primary-color)"></div>
                </div>
            </td>
            <td class="text-right">
                <div style="display:flex;gap:8px;justify-content:flex-end">
                    ${actionBtn}
                    <button class="btn btn-danger" style="padding:6px 12px;font-size:0.8rem" onclick="deletePracticeTest('${test.id}')" title="Delete test log & recycle questions">
                        <i class="fa-regular fa-trash-can"></i>
                    </button>
                </div>
            </td>
        `;
        tableBody.appendChild(tr);
    });
}

// Global scope window methods for table action calls
window.resumePracticeTest = function(testId) {
    const test = state.tests.find(t => t.id === testId);
    if (test) {
        launchActiveTestScreen(test);
    }
};

window.reviewCompletedTest = function(testId) {
    const test = state.tests.find(t => t.id === testId);
    if (test) {
        // We open the test overlay in complete mode. Locked questions, answers visible.
        state.activeTest = {
            testId: test.id,
            currentQuestionIdx: 0,
            selectedAnswers: { ...test.answers },
            flaggedQuestions: new Set(test.flaggedQuestions),
            questionIds: [...test.questionIds],
            mode: "tutor", // Force tutor display (explanations visible)
            timeRemaining: test.timeRemaining,
            isCompletedReview: true,
            reviewData: test.reviewData ? { ...test.reviewData } : {}
        };

        document.getElementById("active-test-overlay").classList.remove("hidden");
        document.body.style.overflow = "hidden";
        
        document.getElementById("active-test-title-lbl").innerText = `${test.name} (Review)`;
        document.getElementById("active-test-mode-lbl").innerText = "Review Mode";
        document.getElementById("active-test-mode-lbl").style.backgroundColor = "var(--color-success-soft)";
        document.getElementById("active-test-mode-lbl").style.color = "var(--color-success)";

        initTestControls();
        
        // Hide submitting options in review
        document.getElementById("btn-submit-active-test").classList.add("hidden");
        document.getElementById("btn-suspend-active-test").innerHTML = `Exit Review <i class="fa-solid fa-right-from-bracket"></i>`;
        document.getElementById("btn-suspend-active-test").className = "btn btn-secondary";
        
        document.getElementById("btn-suspend-active-test").onclick = () => {
            state.activeTest = null;
            document.getElementById("active-test-overlay").classList.add("hidden");
            document.body.style.overflow = "auto";
            
            // Restore button functions
            document.getElementById("btn-submit-active-test").classList.remove("hidden");
            document.getElementById("btn-suspend-active-test").innerHTML = `Suspend <i class="fa-solid fa-pause"></i>`;
            document.getElementById("btn-suspend-active-test").className = "btn btn-secondary";
            
            renderMyTests();
        };

        // Load first question
        loadTestQuestion(0);

        // Self-Healing: If reviewData is missing or incomplete for any questions, trigger background hydration
        const hasAllExplanations = test.reviewData && test.questionIds.every(id => test.reviewData[id] && test.reviewData[id].explanation);
        if (!hasAllExplanations && typeof hydrateReviewDataOnDemand === "function") {
            hydrateReviewDataOnDemand(state.activeTest);
        }
    }
};

window.deletePracticeTest = async function(testId) {
    if (!confirm("Are you sure you want to delete this test? All questions in this test will return to being unsolved ('Unused'), and stats will be recycled.")) {
        return;
    }
    const testIndex = (state.tests || []).findIndex(t => t.id === testId);
    if (testIndex === -1) return;

    const testObj = state.tests[testIndex];
    
    // 1. Recycle questions: Set status back to 'unused'
    if (Array.isArray(testObj.questionIds) && Array.isArray(state.questions)) {
        testObj.questionIds.forEach(qId => {
            const qObj = state.questions.find(q => q.id === qId);
            if (qObj) {
                qObj.status = "unused";
                qObj.userAnswer = null;
                qObj.highlightedHtml = "";
            }
        });
    }

    // 2. Delete test note mappings as well (record deletedNoteIds tombstones)
    const removedNoteIds = [];
    if (Array.isArray(testObj.questionIds) && Array.isArray(state.notebookNotes)) {
        state.notebookNotes = state.notebookNotes.filter(n => {
            const shouldDrop = n.type === "Question Note" && testObj.questionIds.includes(n.qId);
            if (shouldDrop && n && n.id) removedNoteIds.push(n.id);
            return !shouldDrop;
        });
    }

    // 3. Remove test from state
    state.tests.splice(testIndex, 1);
    
    // 4. Authoritative timestamp update + explicit deletion tombstones
    const newTimestamp = Date.now();
    const group = (state.activeGroup || "infection").toLowerCase();
    const userEmail = normalizeEmail(state.currentUser && state.currentUser.email ? state.currentUser.email : "");

    if (userEmail && Array.isArray(state.users)) {
        const localUser = state.users.find(u => isSameEmail(u && u.email, userEmail));
        if (localUser) {
            localUser.tests = [...state.tests];
            localUser.notebookNotes = [...state.notebookNotes];
            localUser.deletedTestIds = Array.from(new Set([...(localUser.deletedTestIds || []), testId]));
            if (removedNoteIds.length > 0) {
                localUser.deletedNoteIds = Array.from(new Set([...(localUser.deletedNoteIds || []), ...removedNoteIds]));
            }
            localUser._allowEmptyWipeOnce = true;
            localUser.lastUpdated = newTimestamp;
        }
    }
    if (state.currentUser) {
        state.currentUser.lastUpdated = newTimestamp;
        state.currentUser.tests = [...state.tests];
        state.currentUser.notebookNotes = [...state.notebookNotes];
    }
    state.isUserProgressLoaded = true;

    // 5. Save state locally
    saveStateToStorage(true);

    // 6. Direct authoritative server push (RPC primary with p_allow_empty_wipe: true + recycled questions delta)
    if (userEmail) {
        let rpcSuccess = false;
        try {
            const rpcRes = await supabaseRequest("rpc/update_user_progress_rpc", {
                method: "POST",
                body: JSON.stringify({
                    p_user_email: userEmail,
                    p_group: group,
                    p_tests: compactUserTests(state.tests),
                    p_notebook_notes: state.notebookNotes,
                    p_questions: buildCompactedQuestionDelta(state.questions),
                    p_last_updated: newTimestamp,
                    p_allow_empty_wipe: true,
                    p_password_hash: (state.currentUser && state.currentUser.password) || ""
                })
            });
            if (rpcRes && (rpcRes.success || !rpcRes.error)) {
                rpcSuccess = true;
                const localUser = state.users.find(u => isSameEmail(u && u.email, userEmail));
                if (localUser) localUser._allowEmptyWipeOnce = false;
            }
        } catch (rpcErr) {
            console.warn("[DeleteTest] RPC update deferred:", rpcErr);
        }

        if (!rpcSuccess) {
            const activeBearer = await getValidSupabaseAccessToken();
            if (activeBearer) {
                try {
                    await supabaseRequest(`hawari_users?email=eq.${encodeURIComponent(userEmail)}&group_name=eq.${group}`, {
                        method: "PATCH",
                        headers: { "Prefer": "return=minimal" },
                        body: JSON.stringify({
                            tests: state.tests,
                            notebook_notes: state.notebookNotes,
                            last_updated: newTimestamp
                        })
                    });
                } catch (err) {
                    console.warn("[DeleteTest] Direct server push fallback to debounced sync:", err);
                    debouncedSync();
                }
            } else {
                debouncedSync();
            }
        }
    }

    showToast("Test Deleted", "Practice test deleted. Questions recycled to pool.", "success");
    renderMyTests();
};

// ================= VIEW: NOTEBOOK =================
let activeNoteId = null;

function renderNotebook() {
    const listContainer = document.getElementById("notes-list-container");
    const editorActiveState = document.getElementById("editor-active-state");
    const editorEmptyState = document.getElementById("editor-empty-state");
    const noteTitleInput = document.getElementById("note-title-input");
    const noteBodyArea = document.getElementById("note-editor-textarea");
    const searchInput = document.getElementById("notebook-search");

    if (!listContainer) return;

    // Filters notes based on search query
    const searchQuery = searchInput.value.toLowerCase();
    const filteredNotes = state.notebookNotes.filter(note => 
        note.title.toLowerCase().includes(searchQuery) || 
        note.content.toLowerCase().includes(searchQuery)
    );

    // List rendering
    listContainer.innerHTML = "";
    
    if (filteredNotes.length === 0) {
        listContainer.innerHTML = `<span class="text-muted" style="text-align:center;font-size:0.8rem;margin-top:20px">No notes found.</span>`;
    }

    filteredNotes.forEach(note => {
        const noteItem = document.createElement("div");
        noteItem.className = `note-item ${activeNoteId === note.id ? 'active' : ''}`;
        
        // Strip tags for summary content
        const cleanContent = note.content.replace(/<[^>]*>/g, '');
        
        noteItem.innerHTML = `
            <h4>${note.title || 'Untitled Note'}</h4>
            <p>${cleanContent || 'No content yet...'}</p>
            <div class="note-meta">
                <span class="note-date">${note.timestamp}</span>
                <span class="note-type-badge">${note.type || 'General'}</span>
            </div>
        `;

        noteItem.onclick = () => {
            selectNotebookNote(note.id);
        };

        listContainer.appendChild(noteItem);
    });

    // Handle Editor state visibility
    if (activeNoteId) {
        const activeNote = state.notebookNotes.find(n => n.id === activeNoteId);
        if (activeNote) {
            editorActiveState.classList.add("active");
            editorEmptyState.style.display = "none";
            
            // Set inputs (prevent infinite resetting loops while typing)
            if (document.activeElement !== noteTitleInput) {
                noteTitleInput.value = activeNote.title;
            }
            if (document.activeElement !== noteBodyArea) {
                noteBodyArea.innerHTML = activeNote.content;
            }
        }
    } else {
        editorActiveState.classList.remove("active");
        editorEmptyState.style.display = "flex";
    }

    // Set Search Listener
    searchInput.oninput = renderNotebook;

    // Set Creation Listener
    document.getElementById("btn-create-note").onclick = () => {
        const newNote = {
            id: "note_" + Date.now(),
            title: "New Note",
            content: "Start writing here...",
            timestamp: new Date().toLocaleDateString(),
            type: "General"
        };
        state.notebookNotes.push(newNote);
        activeNoteId = newNote.id;
        saveStateToStorage();
        renderNotebook();
        document.getElementById("note-editor-textarea").focus();
    };

    // Editor Auto-saving Listeners
    let autoSaveTimer = null;
    const triggerAutoSave = () => {
        if (!activeNoteId) return;
        const activeNote = state.notebookNotes.find(n => n.id === activeNoteId);
        if (activeNote) {
            activeNote.title = sanitizeHTML(noteTitleInput.value.trim()) || "Untitled Note";
            activeNote.content = sanitizeRichHTML(noteBodyArea.innerHTML);
            activeNote.timestamp = new Date().toLocaleDateString();
            
            saveStateToStorage();
            
            // Throttle updating note list on the left to avoid input lags
            if (autoSaveTimer) clearTimeout(autoSaveTimer);
            autoSaveTimer = setTimeout(() => {
                // Refresh list display silently
                renderNotebookListOnly();
            }, 1000);
        }
    };

    noteTitleInput.oninput = triggerAutoSave;
    noteBodyArea.oninput = triggerAutoSave;

    // Editor Toolbar Executions
    initEditorToolbarActions(noteBodyArea, triggerAutoSave);

    // Delete Note Event Listener (AMBOSS-Grade Authoritative Mutation)
    const btnDeleteNote = document.getElementById("btn-delete-note");
    if (btnDeleteNote) {
        btnDeleteNote.onclick = async () => {
            if (!activeNoteId) return;
            const confirmDelete = confirm("Are you sure you want to delete this note?");
            if (!confirmDelete) return;

            const deletedNoteId = activeNoteId;
            state.notebookNotes = (state.notebookNotes || []).filter(n => n.id !== activeNoteId);
            activeNoteId = null;

            const newTimestamp = Date.now();
            const group = (state.activeGroup || "infection").toLowerCase();
            const userEmail = normalizeEmail(state.currentUser && state.currentUser.email ? state.currentUser.email : "");

            if (userEmail && Array.isArray(state.users)) {
                const localUser = state.users.find(u => isSameEmail(u && u.email, userEmail));
                if (localUser) {
                    localUser.notebookNotes = [...state.notebookNotes];
                    localUser.deletedNoteIds = Array.from(new Set([...(localUser.deletedNoteIds || []), deletedNoteId]));
                    localUser._allowEmptyWipeOnce = true;
                    localUser.lastUpdated = newTimestamp;
                }
            }
            if (state.currentUser) {
                state.currentUser.lastUpdated = newTimestamp;
            }

            saveStateToStorage(true);

            if (userEmail) {
                let rpcSuccess = false;
                try {
                    const rpcRes = await supabaseRequest("rpc/update_user_progress_rpc", {
                        method: "POST",
                        body: JSON.stringify({
                            p_user_email: userEmail,
                            p_group: group,
                            p_tests: compactUserTests(state.tests || []),
                            p_notebook_notes: state.notebookNotes || [],
                            p_flashcards: compactUserFlashcards(state.flashcards || []),
                            p_last_updated: newTimestamp,
                            p_allow_empty_wipe: true,
                            p_password_hash: (state.currentUser && state.currentUser.password) || ""
                        })
                    });
                    if (rpcRes && rpcRes.success !== false && (rpcRes.success || !rpcRes.error)) {
                        rpcSuccess = true;
                        const localUser = state.users.find(u => isSameEmail(u && u.email, userEmail));
                        if (localUser) localUser._allowEmptyWipeOnce = false;
                    }
                } catch (rpcErr) {
                    console.warn("[DeleteNote] RPC update deferred:", rpcErr);
                }

                if (!rpcSuccess) {
                    const activeBearer = await getValidSupabaseAccessToken();
                    if (activeBearer) {
                        try {
                            await supabaseRequest(`hawari_users?email=eq.${encodeURIComponent(userEmail)}&group_name=eq.${group}`, {
                                method: "PATCH",
                                headers: { "Prefer": "return=minimal" },
                                body: JSON.stringify({
                                    notebook_notes: state.notebookNotes,
                                    last_updated: newTimestamp
                                })
                            });
                        } catch (err) {
                            console.warn("[DeleteNote] Direct server push fallback to debounced sync:", err);
                            debouncedSync();
                        }
                    } else {
                        debouncedSync();
                    }
                }
            }

            renderNotebook();
            showToast("Note Deleted", "The note has been successfully deleted.", "info");
        };
    }
}

function renderNotebookListOnly() {
    const listContainer = document.getElementById("notes-list-container");
    const searchInput = document.getElementById("notebook-search");
    if (!listContainer) return;

    const searchQuery = searchInput.value.toLowerCase();
    const filteredNotes = state.notebookNotes.filter(note => 
        note.title.toLowerCase().includes(searchQuery) || 
        note.content.toLowerCase().includes(searchQuery)
    );

    listContainer.innerHTML = "";
    filteredNotes.forEach(note => {
        const noteItem = document.createElement("div");
        noteItem.className = `note-item ${activeNoteId === note.id ? 'active' : ''}`;
        const cleanContent = note.content.replace(/<[^>]*>/g, '');
        noteItem.innerHTML = `
            <h4>${note.title || 'Untitled Note'}</h4>
            <p>${cleanContent || 'No content yet...'}</p>
            <div class="note-meta">
                <span class="note-date">${note.timestamp}</span>
                <span class="note-type-badge">${note.type || 'General'}</span>
            </div>
        `;
        noteItem.onclick = () => selectNotebookNote(note.id);
        listContainer.appendChild(noteItem);
    });
}

function selectNotebookNote(noteId) {
    activeNoteId = noteId;
    renderNotebook();
    if (window.innerWidth <= 768) {
        const editor = document.querySelector(".notebook-editor");
        if (editor) {
            editor.scrollIntoView({ behavior: "smooth", block: "start" });
        }
    }
}

function initEditorToolbarActions(editorEl, saveCallback) {
    const toolBtns = document.querySelectorAll(".editor-toolbar .tool-btn");
    
    toolBtns.forEach(btn => {
        const cmd = btn.getAttribute("data-cmd");
        if (cmd) {
            btn.onclick = () => {
                document.execCommand(cmd, false, null);
                editorEl.focus();
                saveCallback();
            };
        }
    });

    // Highlighter trigger palette toggle
    const highlightTrigger = document.querySelector(".highlight-trigger");
    const palette = document.querySelector(".highlight-palette");
    
    if (highlightTrigger && palette) {
        highlightTrigger.onclick = (e) => {
            e.stopPropagation();
            palette.classList.toggle("show");
        };

        // Click outside closes palette
        document.addEventListener("click", () => {
            palette.classList.remove("show");
        });

        // Color selector click
        const colorOptions = document.querySelectorAll(".palette-color");
        colorOptions.forEach(opt => {
            opt.onclick = () => {
                const color = opt.getAttribute("data-color");
                
                if (color === "transparent") {
                    document.execCommand("removeFormat", false, null);
                } else {
                    let className = "highlight-yellow";
                    if (opt.classList.contains("color-blue")) className = "highlight-blue";
                    if (opt.classList.contains("color-green")) className = "highlight-green";

                    // Use standard HTML formatting tags
                    const selection = window.getSelection();
                    if (selection.rangeCount && !selection.isCollapsed) {
                        const range = selection.getRangeAt(0);
                        const mark = document.createElement("mark");
                        mark.className = className;
                        
                        try {
                            range.surroundContents(mark);
                        } catch (err) {
                            // Fallback standard highlights
                            document.execCommand("backColor", false, color);
                        }
                    }
                }
                
                editorEl.focus();
                saveCallback();
                palette.classList.remove("show");
            };
        });
    }
}

// ================= VIEW: ADMIN PANEL =================
function renderAdminPanel() {
    // Setup tab toggling (strictly scoped to #admin-panel-view so #flashcards-view sub-tabs are NEVER overwritten!)
    const tabBtns = document.querySelectorAll("#admin-panel-view .admin-tab-btn[data-target]");
    tabBtns.forEach(btn => {
        btn.onclick = () => {
            const target = btn.getAttribute("data-target");
            const targetEl = target ? document.getElementById(target) : null;
            if (!targetEl) return;

            tabBtns.forEach(b => b.classList.remove("active"));
            btn.classList.add("active");
            state.adminActiveTab = target;
            
            document.querySelectorAll("#admin-panel-view .admin-tab-content").forEach(content => {
                content.classList.remove("active");
            });
            targetEl.classList.add("active");
            const mainContainer = document.querySelector(".main-content");
            if (mainContainer) mainContainer.scrollTop = 0;

            // Sync with cloud users list if entering approvals tab
            if (target === "admin-approvals-tab") {
                syncUsersWithCloud().then(() => {
                    renderAdminApprovalsTab();
                });
            } else if (target === "admin-quizzes-tab") {
                Promise.all([
                    fetchCourseQuizzes(state.activeGroup, true),
                    fetchQuizResults(state.activeGroup, true)
                ]).then(() => {
                    renderAdminQuizzesTab();
                });
            } else if (target === "admin-announcements-tab") {
                bindAdminAnnouncementControls();
                bindBattleRoomAdminControls();
                fetchBattleRoomPublicStatus(true);
                fetchAnnouncement(state.activeGroup, true).then(() => {
                    const txt = document.getElementById("admin-announcement-text");
                    if (txt) txt.value = state.announcement || "";
                    renderAnnouncementWidget();
                });
            } else if (target === "admin-championship-tab") {
                renderAdminChampionshipTab();
            }
        };
    });

    // Setup dynamic Source toggle
    const selectSource = document.getElementById("admin-q-source");
    const sourceWrapper = document.getElementById("admin-custom-source-wrapper");
    if (selectSource && sourceWrapper) {
        selectSource.onchange = () => {
            if (selectSource.value === "CUSTOM") {
                sourceWrapper.classList.remove("hidden");
            } else {
                sourceWrapper.classList.add("hidden");
            }
        };
    }

    // Setup dynamic Topic toggle
    const selectTopic = document.getElementById("admin-q-topic");
    const topicWrapper = document.getElementById("admin-custom-topic-wrapper");
    if (selectTopic && topicWrapper) {
        selectTopic.onchange = () => {
            if (selectTopic.value === "CUSTOM") {
                topicWrapper.classList.remove("hidden");
            } else {
                topicWrapper.classList.add("hidden");
            }
        };
    }

    // Setup Search Event Listener (only bind once)
    const searchInput = document.getElementById("admin-q-search");
    if (searchInput && !searchInput.dataset.bound) {
        searchInput.dataset.bound = "true";
        searchInput.addEventListener("input", () => {
            renderAdminQuestionsTab();
        });
    }

    // Setup Flashcards Search Event Listener (only bind once)
    const fcSearchInput = document.getElementById("admin-fc-search");
    if (fcSearchInput && !fcSearchInput.dataset.bound) {
        fcSearchInput.dataset.bound = "true";
        fcSearchInput.addEventListener("input", () => {
            renderAdminFlashcardsTab();
        });
    }

    // Setup Users Registry Search Event Listener (only bind once)
    const usersSearchInput = document.getElementById("admin-users-search");
    if (usersSearchInput && !usersSearchInput.dataset.bound) {
        usersSearchInput.dataset.bound = "true";
        usersSearchInput.addEventListener("input", () => {
            renderAdminApprovalsTab();
        });
    }

    // Setup Direct Add / Update User form submission (only bind once)
    const directUserForm = document.getElementById("admin-direct-user-form");
    if (directUserForm && !directUserForm.dataset.bound) {
        directUserForm.dataset.bound = "true";
        directUserForm.onsubmit = async (e) => {
            e.preventDefault();
            const emailInput = document.getElementById("admin-direct-email");
            const passwordInput = document.getElementById("admin-direct-password");
            const roleSelect = document.getElementById("admin-direct-role");

            const email = (emailInput ? emailInput.value : "").trim().toLowerCase();
            const password = cleanPasswordInput(passwordInput ? passwordInput.value : "");
            const rawRole = roleSelect ? roleSelect.value : "user";
            const assignedRole = rawRole === "admin" ? "admin" : "student";

            if (!email.endsWith("@gmail.com")) {
                showToast("Gmail Only", "Only Gmail accounts can be registered.", "warning");
                return;
            }

            if (!password || password.length < 6) {
                showToast("Weak Password", "Password must be at least 6 characters long.", "danger");
                return;
            }

            const existing = (state.users || []).find(u => (u.email || '').toLowerCase() === email);
            const isUpdatingExisting = Boolean(existing && existing.status === "approved");

            const submitBtn = directUserForm.querySelector('button[type="submit"]');
            const origBtnHtml = submitBtn ? submitBtn.innerHTML : "";
            if (submitBtn) {
                submitBtn.disabled = true;
                submitBtn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> ${isUpdatingExisting ? "Updating Password..." : "Adding to Cloud..."}`;
            }

            const passwordHash = sha256Sync(password);
            const displayName = (existing && existing.displayName) ? existing.displayName : email.split("@")[0];
            const currentGroup = (state.activeGroup || "infection").toLowerCase().trim();
            const adminEmail = (state.currentUser && state.currentUser.email ? state.currentUser.email : "").trim().toLowerCase();
            const adminHash = (state.currentUser && state.currentUser.password ? state.currentUser.password : "");

            let cloudSuccess = false;

            // 1. Primary: Authoritative Direct Add / Password Reset RPC (admin_direct_add_user)
            // Preserves all student progress (questions, tests, notes, flashcards) on conflict!
            try {
                const rpcRes = await supabaseRequest("rpc/admin_direct_add_user", {
                    method: "POST",
                    body: JSON.stringify({
                        p_admin_email: adminEmail,
                        p_admin_hash: adminHash,
                        p_new_email: email,
                        p_new_password_hash: passwordHash,
                        p_role: assignedRole,
                        p_display_name: displayName,
                        p_group: currentGroup
                    })
                });
                if (rpcRes && rpcRes.success !== false && (rpcRes.success || !rpcRes.error)) {
                    cloudSuccess = true;
                    console.log("[AdminDirectAdd] admin_direct_add_user RPC success:", rpcRes);
                }
            } catch (rpcErr) {
                console.warn("[AdminDirectAdd] admin_direct_add_user RPC error:", rpcErr);
            }

            // 2. Fallback ONLY for brand new users if primary RPC failed
            if (!cloudSuccess && !isUpdatingExisting) {
                try {
                    const regRes = await supabaseRequest("rpc/register_student_rpc", {
                        method: "POST",
                        body: JSON.stringify({
                            p_email: email,
                            p_password_hash: passwordHash,
                            p_display_name: displayName,
                            p_group: currentGroup
                        })
                    });
                    if (regRes && (regRes.success || !regRes.error)) {
                        cloudSuccess = true;
                    }
                } catch (regErr) {
                    console.warn("[AdminDirectAdd] register_student_rpc fallback error:", regErr);
                }

                try {
                    const approveRes = await callAdminManageUserRpc("approve", email, assignedRole, displayName);
                    if (approveRes && (approveRes.success || !approveRes.error)) {
                        cloudSuccess = true;
                    }
                } catch (apprErr) {
                    console.warn("[AdminDirectAdd] callAdminManageUserRpc approve error:", apprErr);
                }
            }

            // 3. Parallel GoTrue signup for brand new accounts
            if (!isUpdatingExisting) {
                try {
                    fetchSupabaseWithFallback("/auth/v1/signup", {
                        method: "POST",
                        headers: getSupabaseAuthHeaders(null, { "Content-Type": "application/json" }),
                        body: JSON.stringify({ email: email, password: password })
                    }).catch(e => console.warn("[AdminDirectAdd] Parallel GoTrue signup notice:", e.message));
                } catch (e) {}
            }

            // 4. Update local state & encrypted storage (preserving existing student progress!)
            const userIndex = state.users.findIndex(u => (u.email || '').toLowerCase() === email);
            if (userIndex >= 0) {
                state.users[userIndex].password = passwordHash;
                state.users[userIndex].role = assignedRole;
                state.users[userIndex].status = "approved";
                if (!state.users[userIndex].displayName) state.users[userIndex].displayName = displayName;
                state.users[userIndex].lastUpdated = Date.now();
            } else {
                state.users.push({
                    email: email,
                    password: passwordHash,
                    role: assignedRole,
                    status: "approved",
                    displayName: displayName,
                    dateRegistered: new Date().toLocaleDateString(),
                    questions: JSON.parse(JSON.stringify(SEED_QUESTIONS)),
                    tests: [],
                    notebookNotes: [],
                    flashcards: [],
                    reportTaskProgress: {},
                    lastUpdated: Date.now()
                });
            }

            encryptLocal(getGroupKey(STORAGE_KEYS.USERS), state.users);
            saveStateToStorage(true);

            if (submitBtn) {
                submitBtn.disabled = false;
                submitBtn.innerHTML = origBtnHtml;
            }

            directUserForm.reset();
            if (isUpdatingExisting) {
                showToast("Password Updated", `Updated password & approved status for ${email} in Cloud while preserving all study progress.`, "success");
            } else {
                showToast("User Created & Approved", `Added approved ${assignedRole.toUpperCase()} account (${email}) directly to Cloud. User can log in immediately.`, "success");
            }
            renderAdminApprovalsTab();
        };
    }

    // Render tab specifics
    renderAdminQuestionsTab();
    renderAdminFlashcardsTab();
    renderAdminReportTasksTab();
    renderAdminApprovalsTab();
    renderAdminQuizzesTab();
    renderAdminBookAccessManager();
    updateAdminActiveBookUI();

    if (state.activeGroup) {
        const activeG = state.activeGroup.toLowerCase().trim();
        if (!Array.isArray(state.books) || !state.books.some(b => (b.group_name || "infection").toLowerCase().trim() === activeG)) {
            fetchBookLibraryData(activeG, true).catch(() => {});
        }
        if (!Array.isArray(state.questions) || state.questions.length === 0) {
            fetchGlobalQuestions(activeG, true).then(() => renderAdminQuestionsTab()).catch(() => {});
        }
        fetchCourseQuizzes(activeG, true).then(() => {
            if (state.adminActiveTab === "admin-quizzes-tab") renderAdminQuizzesTab();
        }).catch(() => {});
    }

    // Users list is already updated when clicking Approvals tab or on boot.
    // Do NOT trigger syncUsersWithCloud here to prevent infinite re-render loops!
}

// ================= GEMINI AI QUIZ & QUESTION GENERATOR ENGINE =================
function escapeHtml(str) {
    if (!str) return "";
    return String(str)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}

let _geminiSelectedPdfFile = null;
let _geminiExtractedQuestionsCache = [];

async function extractTextFromPdfFile(file, progressCallback) {
    const arrayBuffer = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
    let fullText = "";
    const totalPages = pdf.numPages;
    for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
        if (progressCallback) progressCallback(pageNum, totalPages);
        const page = await pdf.getPage(pageNum);
        const textContent = await page.getTextContent();
        const pageStr = textContent.items.map(item => item.str).join(" ");
        fullText += `\n--- [Page ${pageNum}] ---\n` + pageStr;
    }
    return fullText;
}

async function callGeminiExtractQuestions(rawText, apiKey = "", defaultTopic = "Infectious Diseases", defaultSource = "PAST_PAPER") {
    const backendEndpoint = `/api/gemini-extract`;
    const clientKeyFallback = apiKey || (localStorage.getItem("hawari_gemini_api_key") || "").trim();

    try {
        const response = await fetch(backendEndpoint, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                text: rawText,
                defaultTopic,
                defaultSource,
                apiKey: clientKeyFallback,
                adminEmail: (state.currentUser && state.currentUser.email) || "",
                adminHash: (state.currentUser && state.currentUser.password) || "",
                supabaseAnonKey: SUPABASE_CONFIG.anonKey
            })
        });

        if (response.ok) {
            const data = await response.json();
            if (data.success && Array.isArray(data.questions)) {
                return data.questions;
            }
            if (Array.isArray(data)) return data;
            throw new Error("Invalid response format from Gemini extraction API");
        }

        // If local dev server (Vite) where /api/gemini-extract is 404 and we have a local client key
        if ((response.status === 404 || response.status === 405) && clientKeyFallback) {
            console.warn("[Gemini] /api/gemini-extract returned 404, using direct client fallback...");
            return await callGeminiDirectClientFallback(rawText, clientKeyFallback, defaultTopic, defaultSource);
        }

        const errData = await response.json().catch(() => ({}));
        throw new Error(errData.error || `Gemini Edge API error (Status ${response.status})`);
    } catch (err) {
        if (clientKeyFallback && (err.message.includes("404") || err.message.includes("Failed to fetch") || window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1")) {
            console.warn("[Gemini] Edge request failed, using direct client fallback:", err.message);
            return await callGeminiDirectClientFallback(rawText, clientKeyFallback, defaultTopic, defaultSource);
        }
        throw err;
    }
}

async function callGeminiDirectClientFallback(rawText, apiKey, defaultTopic = "Infectious Diseases", defaultSource = "PAST_PAPER") {
    if (!apiKey) throw new Error("مفتاح Gemini API غير متوفر في المتصفح أو السيرفر.");
    const endpoint = "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent";
    
    const systemPrompt = `You are an expert medical examination board question parser.
Your task is to analyze the provided medical text/notes/exam questions and extract or formulate all high-quality multiple choice questions (MCQs).
Rules:
1. Each question must have a clear clinical stem or theoretical question in English.
2. Must have options A, B, C, D (and E if present in source text).
3. Specify the correctOption ('A', 'B', 'C', 'D', or 'E').
4. Provide a detailed, high-yield clinical explanation explaining WHY the correct option is right and WHY the incorrect options are wrong.
5. Topic should be a relevant medical topic (e.g. "${defaultTopic}").
6. Source should be "${defaultSource}".
Output format MUST be valid JSON matching this exact schema:
[
  {
    "id": "q_ai_timestamp_index",
    "text": "Question stem text",
    "options": {
      "A": "Option A text",
      "B": "Option B text",
      "C": "Option C text",
      "D": "Option D text"
    },
    "correctOption": "A",
    "explanation": "Detailed clinical explanation...",
    "topic": "${defaultTopic}",
    "source": "${defaultSource}"
  }
]`;

    const requestBody = {
        contents: [
            {
                role: "user",
                parts: [
                    { text: systemPrompt + "\n\nMedical source content to extract MCQs from:\n" + rawText.substring(0, 100000) }
                ]
            }
        ],
        generationConfig: {
            responseMimeType: "application/json",
            temperature: 0.1
        }
    };

    const response = await fetch(endpoint, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": apiKey.trim()
        },
        body: JSON.stringify(requestBody)
    });

    if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.error ? errorData.error.message : `Gemini API error (Status ${response.status})`);
    }

    const data = await response.json();
    const candidateText = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!candidateText) throw new Error("Empty response from Gemini API");

    const parsedQuestions = JSON.parse(candidateText);
    if (!Array.isArray(parsedQuestions)) throw new Error("Gemini returned invalid question array format");

    return parsedQuestions;
}

function initGeminiQuizGenerator() {
    const btnOpen = document.getElementById("btn-open-gemini-modal");
    const modal = document.getElementById("modal-gemini-quiz-generator");
    if (!btnOpen || !modal) return;

    if (btnOpen.dataset.bound) return;
    btnOpen.dataset.bound = "true";

    const btnClose = document.getElementById("btn-close-gemini-modal");
    const apiKeyInput = document.getElementById("gemini-api-key-input");
    const keyBadge = document.getElementById("gemini-key-status-badge");
    const btnSaveKey = document.getElementById("btn-save-gemini-key");
    const btnToggleVis = document.getElementById("btn-toggle-gemini-key-visibility");

    const tabBtnPdf = document.getElementById("gemini-tab-btn-pdf");
    const tabBtnText = document.getElementById("gemini-tab-btn-text");
    const panePdf = document.getElementById("gemini-pane-pdf");
    const paneText = document.getElementById("gemini-pane-text");

    const dropzone = document.getElementById("gemini-pdf-dropzone");
    const fileInput = document.getElementById("gemini-pdf-file-input");
    const btnBrowse = document.getElementById("btn-browse-gemini-pdf");
    const fileNameDisplay = document.getElementById("gemini-selected-file-name");
    const btnStart = document.getElementById("btn-start-gemini-extract");

    const progressBox = document.getElementById("gemini-extraction-progress-box");
    const progressBar = document.getElementById("gemini-progress-bar");
    const progressText = document.getElementById("gemini-progress-text");

    const reviewSection = document.getElementById("gemini-review-section");
    const btnSaveQBank = document.getElementById("btn-save-gemini-to-qbank");
    const btnPublishMock = document.getElementById("btn-publish-gemini-mock-exam");

    let currentInputMode = "pdf";

    function updateApiKeyStatus() {
        const savedKey = (localStorage.getItem("hawari_gemini_api_key") || "").trim();
        if (apiKeyInput && !apiKeyInput.value && savedKey) {
            apiKeyInput.value = savedKey;
        }
        if (keyBadge) {
            const isLocalhost = window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1";
            if (!isLocalhost) {
                keyBadge.innerText = "🔒 سحابي آمن (Cloud Secret Active)";
                keyBadge.style.background = "rgba(16, 185, 129, 0.15)";
                keyBadge.style.color = "#10b981";
            } else if (savedKey) {
                keyBadge.innerText = "✅ مفتاح محلي (Localhost)";
                keyBadge.style.background = "rgba(16, 185, 129, 0.15)";
                keyBadge.style.color = "#10b981";
            } else {
                keyBadge.innerText = "⚠️ تجريبي (Localhost)";
                keyBadge.style.background = "rgba(245, 158, 11, 0.15)";
                keyBadge.style.color = "#f59e0b";
            }
        }
    }

    // Open Modal
    btnOpen.onclick = () => {
        modal.classList.remove("hidden");
        updateApiKeyStatus();
    };

    // Close Modal
    if (btnClose) {
        btnClose.onclick = () => modal.classList.add("hidden");
    }
    modal.onclick = (e) => {
        if (e.target === modal) modal.classList.add("hidden");
    };

    // Save API Key
    if (btnSaveKey) {
        btnSaveKey.onclick = () => {
            const k = (apiKeyInput ? apiKeyInput.value : "").trim();
            if (!k) {
                showToast("تنبيه", "يرجى إدخال مفتاح Gemini API صالح.", "warning");
                return;
            }
            localStorage.setItem("hawari_gemini_api_key", k);
            updateApiKeyStatus();
            showToast("تم الحفظ", "تم حفظ مفتاح Gemini API بنجاح في متصفحك.", "success");
        };
    }

    // Toggle API Key Visibility
    if (btnToggleVis && apiKeyInput) {
        btnToggleVis.onclick = () => {
            const isPass = apiKeyInput.type === "password";
            apiKeyInput.type = isPass ? "text" : "password";
            btnToggleVis.innerHTML = isPass ? '<i class="fa-regular fa-eye-slash"></i>' : '<i class="fa-regular fa-eye"></i>';
        };
    }

    // Tab Switcher
    if (tabBtnPdf && tabBtnText) {
        tabBtnPdf.onclick = () => {
            currentInputMode = "pdf";
            tabBtnPdf.className = "btn btn-sm btn-primary";
            tabBtnText.className = "btn btn-sm btn-secondary";
            if (panePdf) panePdf.classList.remove("hidden");
            if (paneText) paneText.classList.add("hidden");
        };
        tabBtnText.onclick = () => {
            currentInputMode = "text";
            tabBtnText.className = "btn btn-sm btn-primary";
            tabBtnPdf.className = "btn btn-sm btn-secondary";
            if (paneText) paneText.classList.remove("hidden");
            if (panePdf) panePdf.classList.add("hidden");
        };
    }

    // File selection
    if (btnBrowse && fileInput) {
        btnBrowse.onclick = () => fileInput.click();
    }
    if (fileInput) {
        fileInput.onchange = (e) => {
            if (e.target.files && e.target.files[0]) {
                _geminiSelectedPdfFile = e.target.files[0];
                if (fileNameDisplay) {
                    fileNameDisplay.innerHTML = `<i class="fa-solid fa-check-circle"></i> تم اختيار: ${escapeHtml(_geminiSelectedPdfFile.name)} (${Math.round(_geminiSelectedPdfFile.size / 1024)} KB)`;
                }
            }
        };
    }

    // Drag & Drop
    if (dropzone) {
        dropzone.ondragover = (e) => {
            e.preventDefault();
            dropzone.style.borderColor = "#8b5cf6";
            dropzone.style.background = "rgba(139, 92, 246, 0.08)";
        };
        dropzone.ondragleave = () => {
            dropzone.style.borderColor = "rgba(99, 102, 241, 0.4)";
            dropzone.style.background = "rgba(99, 102, 241, 0.03)";
        };
        dropzone.ondrop = (e) => {
            e.preventDefault();
            dropzone.style.borderColor = "rgba(99, 102, 241, 0.4)";
            dropzone.style.background = "rgba(99, 102, 241, 0.03)";
            if (e.dataTransfer.files && e.dataTransfer.files[0]) {
                const f = e.dataTransfer.files[0];
                if (f.name.toLowerCase().endsWith(".pdf")) {
                    _geminiSelectedPdfFile = f;
                    if (fileNameDisplay) {
                        fileNameDisplay.innerHTML = `<i class="fa-solid fa-check-circle"></i> تم اختيار: ${escapeHtml(f.name)} (${Math.round(f.size / 1024)} KB)`;
                    }
                } else {
                    showToast("صيغة غير مدعومة", "يرجى رفع ملف بصيغة PDF فقط.", "warning");
                }
            }
        };
    }

    // Start Extraction
    if (btnStart) {
        btnStart.onclick = async () => {
            const apiKey = (localStorage.getItem("hawari_gemini_api_key") || (apiKeyInput ? apiKeyInput.value : "")).trim();
            const isLocalhost = window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1";
            if (isLocalhost && !apiKey) {
                showToast("تنبيه للتطوير المحلي", "يرجى إدخال وحفظ مفتاح Gemini API للمتابعة أثناء التجربة على localhost.", "warning");
                if (apiKeyInput) apiKeyInput.focus();
                return;
            }

            let textToProcess = "";
            const defaultTopic = (document.getElementById("gemini-opt-topic")?.value || "Infectious Diseases").trim();
            const defaultSource = (document.getElementById("gemini-opt-source")?.value || "PAST_PAPER").trim();

            if (currentInputMode === "pdf") {
                if (!_geminiSelectedPdfFile) {
                    showToast("تنبيه", "يرجى اختيار ملف PDF لاستخراج الأسئلة منه.", "warning");
                    return;
                }
                if (progressBox) progressBox.classList.remove("hidden");
                btnStart.disabled = true;
                btnStart.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> جاري قراءة نصوص الـ PDF...`;

                try {
                    textToProcess = await extractTextFromPdfFile(_geminiSelectedPdfFile, (page, total) => {
                        if (progressText) progressText.innerText = `جاري استخراج النصوص من صفحة ${page} من أصل ${total}...`;
                        if (progressBar) progressBar.style.width = `${Math.round((page / total) * 50)}%`;
                    });
                } catch (pdfErr) {
                    console.error("[Gemini] PDF extraction error:", pdfErr);
                    showToast("خطأ في قراءة الـ PDF", "تعذر استخراج النصوص من ملف الـ PDF.", "danger");
                    if (progressBox) progressBox.classList.add("hidden");
                    btnStart.disabled = false;
                    btnStart.innerHTML = `<i class="fa-solid fa-wand-magic-sparkles"></i> <span>بدء استخراج وتحليل الأسئلة عبر Gemini 2.0 Flash</span>`;
                    return;
                }
            } else {
                const rawInput = document.getElementById("gemini-raw-text-input");
                textToProcess = (rawInput ? rawInput.value : "").trim();
                if (!textToProcess || textToProcess.length < 30) {
                    showToast("تنبيه", "يرجى لصق نص كافٍ (30 حرفاً على الأقل) لتحليله.", "warning");
                    return;
                }
            }

            if (progressBox) progressBox.classList.remove("hidden");
            if (progressBar) progressBar.style.width = "65%";
            if (progressText) progressText.innerText = "جاري تحليل الأسئلة واستنتاج الخيارات والتفسيرات عبر Gemini 2.0 Flash...";
            btnStart.disabled = true;
            btnStart.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> الذكاء الاصطناعي يحلل الأسئلة الآن...`;

            try {
                const questions = await callGeminiExtractQuestions(textToProcess, apiKey, defaultTopic, defaultSource);
                if (progressBar) progressBar.style.width = "100%";
                if (progressText) progressText.innerText = `اكتمل الاستخراج بنجاح! تم العثور على ${questions.length} سؤال.`;
                
                _geminiExtractedQuestionsCache = questions;
                renderGeminiReviewCards(questions);
                if (reviewSection) reviewSection.classList.remove("hidden");
                showToast("نجاح الاستخراج", `تم استخراج ${questions.length} سؤال بنجاح عبر Gemini AI! يمكنك مراجعتها بالأسفل.`, "success");
            } catch (aiErr) {
                console.error("[Gemini] AI Extraction failed:", aiErr);
                showToast("فشل التحليل الذكي", aiErr.message || "تعذر الاتصال بـ Gemini API.", "danger");
            } finally {
                btnStart.disabled = false;
                btnStart.innerHTML = `<i class="fa-solid fa-wand-magic-sparkles"></i> <span>بدء استخراج وتحليل الأسئلة عبر Gemini 2.0 Flash</span>`;
                setTimeout(() => {
                    if (progressBox) progressBox.classList.add("hidden");
                }, 1500);
            }
        };
    }

    // Save to QBank Handler
    if (btnSaveQBank) {
        btnSaveQBank.onclick = () => {
            const finalizedQuestions = collectEditedGeminiQuestions();
            if (finalizedQuestions.length === 0) {
                showToast("تنبيه", "لا توجد أسئلة لحفظها.", "warning");
                return;
            }
            if (!Array.isArray(state.questions)) state.questions = [];
            finalizedQuestions.forEach(q => {
                state.questions.push(q);
            });
            saveStateToStorage(true);
            renderAdminQuestionsTab();
            modal.classList.add("hidden");
            showToast("تم الحفظ في بنك الأسئلة", `تم حفظ ${finalizedQuestions.length} سؤال بنجاح في بنك أسئلة الكورس!`, "success");
        };
    }

    // Publish as Mock Exam Handler
    if (btnPublishMock) {
        btnPublishMock.onclick = async () => {
            const finalizedQuestions = collectEditedGeminiQuestions();
            if (finalizedQuestions.length === 0) {
                showToast("تنبيه", "لا توجد أسئلة لإنشاء الامتحان منها.", "warning");
                return;
            }
            const defaultTopic = (document.getElementById("gemini-opt-topic")?.value || "General Medical").trim();
            const examTitle = prompt("أدخل عنوان الامتحان التجريبي (Mock Exam):", `AI Exam - ${defaultTopic} (${new Date().toLocaleDateString()})`);
            if (!examTitle) return;

            const durationStr = prompt("مدة الامتحان بالدقائق:", "45");
            const duration = parseInt(durationStr) || 45;

            const newMockTask = {
                id: `rt_ai_${Date.now()}`,
                title: examTitle.trim(),
                duration: duration,
                questions: finalizedQuestions,
                dateCreated: new Date().toLocaleDateString(),
                group: (state.activeGroup || "infection").toLowerCase().trim()
            };

            if (!Array.isArray(state.reportTasks)) state.reportTasks = [];
            state.reportTasks.unshift(newMockTask);
            saveReportTasksToStorage();
            saveReportTaskToCloud(newMockTask);
            renderAdminReportTasksTab();

            modal.classList.add("hidden");
            showToast("تم النشر بنجاح", `تم نشر الامتحان "${examTitle}" ويحتوي على ${finalizedQuestions.length} سؤالاً للطلاب!`, "success");
        };
    }
}

function renderGeminiReviewCards(questions) {
    const container = document.getElementById("gemini-cards-container");
    const countBadge = document.getElementById("gemini-extracted-count");
    if (!container) return;

    if (countBadge) countBadge.innerText = `${questions.length} أسئلة`;
    container.innerHTML = "";

    if (questions.length === 0) {
        container.innerHTML = `<div style="text-align: center; color: var(--text-muted); padding: 20px;">لا توجد أسئلة مستخرجة.</div>`;
        return;
    }

    questions.forEach((q, idx) => {
        const card = document.createElement("div");
        card.className = "gemini-q-card";
        card.dataset.index = idx;
        card.style.cssText = "background: var(--bg-primary); border: 1px solid var(--border-color); border-radius: 12px; padding: 16px; position: relative;";

        const opts = q.options || {};
        const optA = opts.A || opts.a || "";
        const optB = opts.B || opts.b || "";
        const optC = opts.C || opts.c || "";
        const optD = opts.D || opts.d || "";
        const correct = (q.correctOption || "A").toUpperCase();

        card.innerHTML = `
            <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 10px;">
                <span class="badge" style="background: rgba(99, 102, 241, 0.15); color: #6366f1; font-weight: 700; font-size: 0.8rem; padding: 4px 8px; border-radius: 6px;">
                    سؤال #${idx + 1}
                </span>
                <button type="button" class="btn btn-sm" onclick="this.closest('.gemini-q-card').remove(); updateGeminiCountAfterDelete();" style="background: rgba(239, 68, 68, 0.1); color: #ef4444; border: 1px solid rgba(239, 68, 68, 0.25); padding: 4px 10px; border-radius: 6px;" title="حذف هذا السؤال">
                    <i class="fa-regular fa-trash-can"></i> حذف
                </button>
            </div>
            
            <div style="margin-bottom: 12px;">
                <label style="font-weight: 600; font-size: 0.8rem; color: var(--text-secondary); display: block; margin-bottom: 4px;">نص السؤال (Stem):</label>
                <textarea class="gemini-edit-stem form-control" rows="3" style="width: 100%; border-radius: 8px; padding: 8px 10px; font-size: 0.85rem; background: var(--bg-secondary); border: 1px solid var(--border-color); color: var(--text-primary);">${escapeHtml(q.text || "")}</textarea>
            </div>

            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-bottom: 12px;">
                <div>
                    <label style="font-size: 0.75rem; font-weight: 600; color: var(--text-secondary);">الخيار (A):</label>
                    <input type="text" class="gemini-edit-opt-a form-control" value="${escapeHtml(optA)}" style="width: 100%; border-radius: 6px; padding: 6px 10px; font-size: 0.82rem; background: var(--bg-secondary); border: 1px solid var(--border-color); color: var(--text-primary);">
                </div>
                <div>
                    <label style="font-size: 0.75rem; font-weight: 600; color: var(--text-secondary);">الخيار (B):</label>
                    <input type="text" class="gemini-edit-opt-b form-control" value="${escapeHtml(optB)}" style="width: 100%; border-radius: 6px; padding: 6px 10px; font-size: 0.82rem; background: var(--bg-secondary); border: 1px solid var(--border-color); color: var(--text-primary);">
                </div>
                <div>
                    <label style="font-size: 0.75rem; font-weight: 600; color: var(--text-secondary);">الخيار (C):</label>
                    <input type="text" class="gemini-edit-opt-c form-control" value="${escapeHtml(optC)}" style="width: 100%; border-radius: 6px; padding: 6px 10px; font-size: 0.82rem; background: var(--bg-secondary); border: 1px solid var(--border-color); color: var(--text-primary);">
                </div>
                <div>
                    <label style="font-size: 0.75rem; font-weight: 600; color: var(--text-secondary);">الخيار (D):</label>
                    <input type="text" class="gemini-edit-opt-d form-control" value="${escapeHtml(optD)}" style="width: 100%; border-radius: 6px; padding: 6px 10px; font-size: 0.82rem; background: var(--bg-secondary); border: 1px solid var(--border-color); color: var(--text-primary);">
                </div>
            </div>

            <div style="display: grid; grid-template-columns: 1fr 2fr; gap: 8px; margin-bottom: 12px; align-items: center;">
                <div>
                    <label style="font-size: 0.75rem; font-weight: 600; color: var(--text-secondary);">الإجابة الصحيحة:</label>
                    <select class="gemini-edit-correct form-control" style="width: 100%; border-radius: 6px; padding: 6px 10px; font-size: 0.82rem; background: var(--bg-secondary); border: 1px solid var(--border-color); color: var(--text-primary); font-weight: 700;">
                        <option value="A" ${correct === 'A' ? 'selected' : ''}>Option A</option>
                        <option value="B" ${correct === 'B' ? 'selected' : ''}>Option B</option>
                        <option value="C" ${correct === 'C' ? 'selected' : ''}>Option C</option>
                        <option value="D" ${correct === 'D' ? 'selected' : ''}>Option D</option>
                    </select>
                </div>
                <div>
                    <label style="font-size: 0.75rem; font-weight: 600; color: var(--text-secondary);">الموضوع (Topic):</label>
                    <input type="text" class="gemini-edit-topic form-control" value="${escapeHtml(q.topic || 'Infectious Diseases')}" style="width: 100%; border-radius: 6px; padding: 6px 10px; font-size: 0.82rem; background: var(--bg-secondary); border: 1px solid var(--border-color); color: var(--text-primary);">
                </div>
            </div>

            <div>
                <label style="font-size: 0.75rem; font-weight: 600; color: var(--text-secondary); display: block; margin-bottom: 2px;">التفسير الطبي (Explanation):</label>
                <textarea class="gemini-edit-explanation form-control" rows="2" style="width: 100%; border-radius: 6px; padding: 6px 10px; font-size: 0.82rem; background: var(--bg-secondary); border: 1px solid var(--border-color); color: var(--text-primary);">${escapeHtml(q.explanation || "")}</textarea>
            </div>
        `;
        container.appendChild(card);
    });
}

window.updateGeminiCountAfterDelete = function() {
    const cards = document.querySelectorAll(".gemini-q-card");
    const countBadge = document.getElementById("gemini-extracted-count");
    if (countBadge) countBadge.innerText = `${cards.length} أسئلة`;
};

function collectEditedGeminiQuestions() {
    const cards = document.querySelectorAll(".gemini-q-card");
    const defaultSource = (document.getElementById("gemini-opt-source")?.value || "AI_GENERATED").trim();
    const result = [];

    cards.forEach((c, idx) => {
        const stem = c.querySelector(".gemini-edit-stem")?.value.trim() || "";
        const optA = c.querySelector(".gemini-edit-opt-a")?.value.trim() || "";
        const optB = c.querySelector(".gemini-edit-opt-b")?.value.trim() || "";
        const optC = c.querySelector(".gemini-edit-opt-c")?.value.trim() || "";
        const optD = c.querySelector(".gemini-edit-opt-d")?.value.trim() || "";
        const correct = c.querySelector(".gemini-edit-correct")?.value || "A";
        const topic = c.querySelector(".gemini-edit-topic")?.value.trim() || "Infectious Diseases";
        const explanation = c.querySelector(".gemini-edit-explanation")?.value.trim() || "";

        if (!stem || !optA || !optB) return;

        result.push({
            id: `q_ai_${Date.now()}_${idx}_${Math.random().toString(36).substring(2, 6)}`,
            text: stem,
            options: {
                A: optA,
                B: optB,
                C: optC,
                D: optD
            },
            correctOption: correct,
            explanation: explanation,
            topic: topic,
            source: defaultSource,
            status: "unused",
            notes: "",
            highlightedHtml: ""
        });
    });

    return result;
}

function renderAdminChampionshipTab() {
    import('./championshipLeague.js').then(mod => {
        mod.champState.activeSubTab = 'admin';
        mod.renderChampionshipHub('admin-championship-tab-container', state.currentUser);
    }).catch(err => {
        console.error('[Championship] Error rendering admin championship tab:', err);
    });
}

function renderAdminQuestionsTab() {
    const listContainer = document.getElementById("admin-questions-list-container");
    if (!listContainer) return;

    // Self-healing check: If questions appear sanitized (answers undefined), trigger immediate master re-fetch
    if (state.questions && state.questions.length > 0 && state.questions.every(q => q.correctOption === undefined)) {
        console.warn("[AdminQuestions] Questions appear sanitized. Fetching master question bank with answers...");
        downloadFullQuestionBankFromCloud(state.activeGroup).then(masterQs => {
            if (masterQs && masterQs.length > 0 && masterQs.some(q => q.correctOption !== undefined)) {
                state.questions = masterQs;
                renderAdminQuestionsTab();
            }
        }).catch(() => {});
    }

    initGeminiQuizGenerator();

    // Populate topic dropdown for create mode
    const qIdInput = document.getElementById("edit-question-id").value;
    if (!qIdInput) {
        populateAdminTopicSelect();
    }

    // Get search term
    const searchInput = document.getElementById("admin-q-search");
    const query = searchInput ? searchInput.value.trim().toLowerCase() : "";

    listContainer.innerHTML = "";

    // Show questions in reverse order (newest first)
    let sortedQs = [...state.questions].reverse();

    // Filter questions if query is present
    if (query) {
        sortedQs = sortedQs.filter(q => {
            const textMatch = q.text.toLowerCase().includes(query);
            const topicMatch = q.topic.toLowerCase().includes(query);
            const sourceMatch = q.source.toLowerCase().includes(query);
            const explanationMatch = (q.explanation || "").toLowerCase().includes(query);
            
            // Check if any option matches
            const optionsMatch = Object.values(q.options || {}).some(opt => 
                opt.toLowerCase().includes(query)
            );

            return textMatch || topicMatch || sourceMatch || explanationMatch || optionsMatch;
        });
    }

    if (sortedQs.length === 0) {
        listContainer.innerHTML = `
            <div class="empty-state" style="padding: 24px; text-align: center; color: var(--text-muted);">
                <i class="fa-solid fa-magnifying-glass empty-icon" style="font-size: 2.5rem; margin-bottom: 12px; opacity: 0.5;"></i>
                <h3>No Matching Questions Found</h3>
                <p>Try searching for a different keyword or topic.</p>
            </div>
        `;
    }

    sortedQs.forEach(q => {
        const qItem = document.createElement("div");
        qItem.className = "admin-q-item";
        qItem.innerHTML = `
            <div class="admin-q-content">
                <h4>${q.text}</h4>
                <div class="admin-q-meta">
                    <span class="badge">${q.source}</span>
                    <span class="badge" style="background-color:var(--primary-color-soft);color:var(--primary-color)">${q.topic}</span>
                    <span class="badge badge-success">Ans: ${q.correctOption || 'N/A'}</span>
                </div>
            </div>
            <div class="admin-q-actions">
                <button class="btn btn-secondary" style="padding:6px 12px;font-size:0.8rem" onclick="editQuestionAdmin('${q.id}')">
                    <i class="fa-regular fa-edit"></i> Edit
                </button>
                <button class="btn btn-danger" style="padding:6px 12px;font-size:0.8rem" onclick="deleteQuestionAdmin('${q.id}')">
                    <i class="fa-regular fa-trash-can"></i> Delete
                </button>
            </div>
        `;
        listContainer.appendChild(qItem);
    });

    // Form submission action setup
    const form = document.getElementById("admin-question-form");
    form.onsubmit = async (e) => {
        e.preventDefault();
        
        const qIdInput = document.getElementById("edit-question-id").value;
        
        let sourceVal = document.getElementById("admin-q-source").value;
        if (sourceVal === "CUSTOM") {
            sourceVal = document.getElementById("admin-q-custom-source").value.trim();
            if (!sourceVal) {
                showToast("Source Required", "Please type a custom source name.", "danger");
                return;
            }
        }

        let topicVal = document.getElementById("admin-q-topic").value;
        if (topicVal === "CUSTOM") {
            topicVal = document.getElementById("admin-q-custom-topic").value.trim();
            if (!topicVal) {
                showToast("Topic Required", "Please type a custom topic name.", "danger");
                return;
            }
        }

        const textVal = document.getElementById("admin-q-text").value.trim();
        const optA = document.getElementById("admin-q-optA").value.trim();
        const optB = document.getElementById("admin-q-optB").value.trim();
        const optC = document.getElementById("admin-q-optC").value.trim();
        const optD = document.getElementById("admin-q-optD").value.trim();
        const optE = document.getElementById("admin-q-optE").value.trim();
        const correctOpt = document.getElementById("admin-q-correct").value;
        const explanationVal = document.getElementById("admin-q-explanation").value.trim();

        // Build options object dynamically (only include E if provided)
        const choicesObj = { A: optA, B: optB, C: optC, D: optD };
        if (optE) {
            choicesObj.E = optE;
        }

        if (qIdInput) {
            // EDIT MODE
            const existingQ = state.questions.find(q => q.id === qIdInput);
            if (existingQ) {
                existingQ.source = sourceVal;
                existingQ.topic = topicVal;
                existingQ.text = textVal;
                existingQ.options = choicesObj;
                existingQ.correctOption = correctOpt;
                existingQ.explanation = explanationVal;
                
                showToast("Question Updated", "Question was updated locally & syncing with cloud...", "info");
            }
        } else {
            // CREATE MODE
            const newQ = {
                id: "q_" + Date.now(),
                source: sourceVal,
                topic: topicVal,
                text: textVal,
                options: choicesObj,
                correctOption: correctOpt,
                explanation: explanationVal,
                status: "unused",
                marked: false,
                notes: "",
                highlightedHtml: ""
            };
            state.questions.push(newQ);
            showToast("Question Created", "New question added locally & syncing with cloud...", "info");
        }

        saveStateToStorage();

        // Instant cloud sync for global questions bank
        if (typeof saveGlobalQuestionsToCloud === "function") {
            try {
                await saveGlobalQuestionsToCloud();
                showToast("Cloud Synced", "Question Bank updated on Supabase database for all students.", "success");
            } catch (syncErr) {
                console.warn("[AdminQuestion] Cloud sync error:", syncErr);
                showToast("Sync Notice", "Saved locally. Cloud sync will retry in background.", "warning");
            }
        }

        resetAdminForm();
        renderAdminQuestionsTab();
    };

    // Cancel edit button setup
    const cancelEditBtn = document.getElementById("btn-cancel-edit-question");
    cancelEditBtn.onclick = () => {
        resetAdminForm();
    };
}

function resetAdminForm() {
    document.getElementById("admin-question-form").reset();
    document.getElementById("edit-question-id").value = "";
    document.getElementById("admin-custom-source-wrapper").classList.add("hidden");
    document.getElementById("admin-custom-topic-wrapper").classList.add("hidden");
    document.getElementById("admin-form-title").innerText = "Create New Question";
    document.getElementById("btn-save-question").innerText = "Save Question";
    document.getElementById("btn-cancel-edit-question").classList.add("hidden");
}

window.editQuestionAdmin = function(qId) {
    const q = state.questions.find(q => q.id === qId);
    if (q) {
        document.getElementById("edit-question-id").value = q.id;
        
        // Populate Source selection
        const selectSource = document.getElementById("admin-q-source");
        const customSourceWrapper = document.getElementById("admin-custom-source-wrapper");
        if (q.source === "Past Exam" || q.source === "College MCQ") {
            selectSource.value = q.source;
            customSourceWrapper.classList.add("hidden");
            document.getElementById("admin-q-custom-source").value = "";
        } else {
            selectSource.value = "CUSTOM";
            customSourceWrapper.classList.remove("hidden");
            document.getElementById("admin-q-custom-source").value = q.source;
        }

        // Populate Topic selection
        populateAdminTopicSelect(q.topic);

        document.getElementById("admin-q-text").value = q.text;
        document.getElementById("admin-q-optA").value = q.options.A;
        document.getElementById("admin-q-optB").value = q.options.B;
        document.getElementById("admin-q-optC").value = q.options.C;
        document.getElementById("admin-q-optD").value = q.options.D;
        document.getElementById("admin-q-optE").value = q.options.E || "";
        document.getElementById("admin-q-correct").value = q.correctOption;
        document.getElementById("admin-q-explanation").value = q.explanation;

        document.getElementById("admin-form-title").innerText = "Edit Question Details";
        document.getElementById("btn-save-question").innerText = "Update Question";
        document.getElementById("btn-cancel-edit-question").classList.remove("hidden");
        
        // Scroll to form
        document.getElementById("admin-question-form").scrollIntoView({ behavior: 'smooth' });
    }
};

window.deleteQuestionAdmin = async function(qId) {
    if (confirm("Are you sure you want to delete this question? It will be removed permanently from the database.")) {
        const index = state.questions.findIndex(q => q.id === qId);
        if (index > -1) {
            state.questions.splice(index, 1);
            saveStateToStorage();
            if (typeof saveGlobalQuestionsToCloud === "function") {
                try {
                    await saveGlobalQuestionsToCloud();
                    showToast("Question Deleted", "Question removed locally and synced with cloud.", "success");
                } catch (syncErr) {
                    console.warn("[AdminQuestion] Cloud delete sync error:", syncErr);
                    showToast("Question Deleted", "Question removed locally. Cloud sync will retry in background.", "warning");
                }
            } else {
                showToast("Question Deleted", "Question removed successfully.", "success");
            }
            renderAdminQuestionsTab();
        }
    }
};

function renderAdminApprovalsTab() {
    const pendingBody = document.getElementById("admin-pending-users-table-body");
    const approvedBody = document.getElementById("admin-approved-users-table-body");
    
    const noPendingAlert = document.getElementById("no-pending-users-alert");
    const noApprovedAlert = document.getElementById("no-approved-users-alert");
    
    if (!pendingBody || !approvedBody) return;

    // Update Users Registry KPI Metric Cards
    const totalCountEl = document.getElementById("admin-stat-total-users");
    const approvedCountEl = document.getElementById("admin-stat-approved-users");
    const pendingCountEl = document.getElementById("admin-stat-pending-users");
    if (totalCountEl) totalCountEl.innerText = (state.users || []).length;
    if (approvedCountEl) approvedCountEl.innerText = (state.users || []).filter(u => u.status === "approved").length;
    if (pendingCountEl) pendingCountEl.innerText = (state.users || []).filter(u => u.status !== "approved").length;

    // Search query
    const searchInput = document.getElementById("admin-users-search");
    const query = searchInput ? searchInput.value.trim().toLowerCase() : "";

    // Clear contents
    pendingBody.innerHTML = "";
    approvedBody.innerHTML = "";

    // 1. Pending Approvals
    let pendingUsers = state.users.filter(u => u.status === "pending");
    const pendingBadgeEl = document.getElementById("admin-pending-badge");
    if (pendingBadgeEl) pendingBadgeEl.innerText = pendingUsers.length;

    if (query) {
        pendingUsers = pendingUsers.filter(u => u.email.toLowerCase().includes(query));
    }

    if (pendingUsers.length === 0) {
        noPendingAlert.classList.remove("hidden");
        pendingBody.parentElement.classList.add("hidden");
    } else {
        noPendingAlert.classList.add("hidden");
        pendingBody.parentElement.classList.remove("hidden");
        
        pendingUsers.forEach(user => {
            const tr = document.createElement("tr");
            tr.innerHTML = `
                <td><strong>${user.email}</strong></td>
                <td>${user.dateRegistered || 'N/A'}</td>
                <td class="text-right">
                    <div style="display:flex;gap:8px;justify-content:flex-end">
                        <button class="btn btn-primary" style="padding:6px 12px;font-size:0.8rem;background-color:#10b981;border-color:#10b981;" onclick="approveUserAdmin('${user.email}', 'user')">
                            <i class="fa-solid fa-user-check"></i> Approve (User)
                        </button>
                        <button class="btn btn-primary" style="padding:6px 12px;font-size:0.8rem;background-color:#3b82f6;border-color:#3b82f6;" onclick="approveUserAdmin('${user.email}', 'admin')">
                            <i class="fa-solid fa-user-shield"></i> Approve (Admin)
                        </button>
                        <button class="btn btn-danger" style="padding:6px 12px;font-size:0.8rem;" onclick="rejectUserAdmin('${user.email}')">
                            <i class="fa-solid fa-xmark"></i> Refuse
                        </button>
                    </div>
                </td>
            `;
            pendingBody.appendChild(tr);
        });
    }

    // 2. Approved Users
    let approvedUsers = state.users.filter(u => u.status === "approved");
    
    if (query) {
        approvedUsers = approvedUsers.filter(u => u.email.toLowerCase().includes(query));
    }

    if (approvedUsers.length === 0) {
        noApprovedAlert.classList.remove("hidden");
        approvedBody.parentElement.classList.add("hidden");
    } else {
        noApprovedAlert.classList.add("hidden");
        approvedBody.parentElement.classList.remove("hidden");

        approvedUsers.forEach(user => {
            const isSelf = state.currentUser && isSameEmail(state.currentUser.email, user.email);
            const tr = document.createElement("tr");
            tr.innerHTML = `
                <td><strong>${user.email}</strong> ${isSelf ? '<span class="text-muted" style="font-size:0.8rem">(You)</span>' : ''}</td>
                <td>
                    <input type="text" value="${user.displayName || ''}" placeholder="Set nickname..." 
                           style="padding: 6px 10px; border-radius: 6px; border: 1px solid var(--border-color); background: var(--bg-primary); color: var(--text-primary); font-size: 0.85rem; width: 140px; box-sizing: border-box;" 
                           onchange="updateUserDisplayName('${user.email}', this.value)" />
                </td>
                <td>
                    <span class="badge ${user.role === 'admin' ? 'badge-danger' : 'badge-primary'}" style="text-transform: capitalize; padding: 4px 8px; border-radius: 4px;">
                        ${user.role === 'admin' ? 'Admin' : 'Student'}
                    </span>
                </td>
                <td>${user.dateRegistered || 'N/A'}</td>
                <td class="text-right">
                    <div style="display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap">
                        <button class="btn btn-secondary" style="padding:6px 10px;font-size:0.8rem" onclick="resetUserPasswordAdmin('${user.email}')">
                            <i class="fa-solid fa-key"></i> Reset Password
                        </button>
                        <button class="btn btn-secondary" style="padding:6px 12px;font-size:0.8rem" onclick="toggleUserRoleAdmin('${user.email}')" ${isSelf ? 'disabled' : ''}>
                            <i class="fa-solid fa-arrows-spin"></i> Toggle Role
                        </button>
                        <button class="btn btn-danger" style="padding:6px 12px;font-size:0.8rem" onclick="deleteUserAdmin('${user.email}')" ${isSelf ? 'disabled' : ''}>
                            <i class="fa-regular fa-trash-can"></i> Delete
                        </button>
                    </div>
                </td>
            `;
            approvedBody.appendChild(tr);
        });
    }
}

window.resetUserPasswordAdmin = async function(email) {
    const targetEmail = (email || "").trim().toLowerCase();
    if (!targetEmail) return;
    const newPass = prompt(`أدخل كلمة المرور الجديدة للطالب (${targetEmail}) (6 أحرف على الأقل):`);
    if (newPass === null) return;
    const cleanPass = cleanPasswordInput(newPass);
    if (!cleanPass || cleanPass.length < 6) {
        showToast("Weak Password", "Password must be at least 6 characters long.", "danger");
        return;
    }

    const passwordHash = sha256Sync(cleanPass);
    const user = (state.users || []).find(u => (u.email || "").toLowerCase() === targetEmail);
    const assignedRole = (user && user.role === "admin") ? "admin" : "student";
    const displayName = (user && user.displayName) ? user.displayName : targetEmail.split("@")[0];
    const currentGroup = (state.activeGroup || "infection").toLowerCase().trim();
    const adminEmail = (state.currentUser && state.currentUser.email ? state.currentUser.email : "").trim().toLowerCase();
    const adminHash = (state.currentUser && state.currentUser.password ? state.currentUser.password : "");

    try {
        const rpcRes = await supabaseRequest("rpc/admin_direct_add_user", {
            method: "POST",
            body: JSON.stringify({
                p_admin_email: adminEmail,
                p_admin_hash: adminHash,
                p_new_email: targetEmail,
                p_new_password_hash: passwordHash,
                p_role: assignedRole,
                p_display_name: displayName,
                p_group: currentGroup
            })
        });
        if (rpcRes && rpcRes.success !== false && (rpcRes.success || !rpcRes.error)) {
            if (user) {
                user.password = passwordHash;
                user.lastUpdated = Date.now();
                encryptLocal(getGroupKey(STORAGE_KEYS.USERS), state.users);
            }
            showToast("Password Reset Successful", `تم تحديث كلمة المرور لحساب ${targetEmail} بنجاح دون المساس ببياناته أو تقدمه.`, "success");
        } else {
            showToast("Reset Failed", "تعذر تحديث كلمة المرور في السيرفر. يرجى المحاولة مرة أخرى.", "danger");
        }
    } catch (err) {
        console.error("[ResetPasswordAdmin] Error:", err);
        showToast("Reset Error", "حدث خطأ أثناء الاتصال بالسيرفر.", "danger");
    }
};

async function callAdminManageUserRpc(action, targetEmail, role = 'student', displayName = '') {
    const adminEmail = (state.currentUser && state.currentUser.email ? state.currentUser.email : "").trim().toLowerCase();
    const adminHash = (state.currentUser && state.currentUser.password ? state.currentUser.password : "");
    const group = (state.activeGroup || "infection").toLowerCase().trim();
    if (!adminEmail) return null;

    try {
        const res = await supabaseRequest("rpc/admin_manage_user", {
            method: "POST",
            body: JSON.stringify({
                p_admin_email: adminEmail,
                p_admin_hash: adminHash,
                p_target_email: (targetEmail || "").trim().toLowerCase(),
                p_group: group,
                p_action: action,
                p_role: role || "student",
                p_display_name: displayName || ""
            })
        });
        return res;
    } catch (e) {
        console.warn(`[AdminManageUser] RPC ${action} warning:`, e);
        return null;
    }
}

window.updateUserDisplayName = async function(email, newName) {
    const user = state.users.find(u => isSameEmail(u && u.email, email));
    if (!user) return;
    newName = (newName || "").trim();
    if (user.displayName === newName) return;

    user.displayName = newName;
    user.lastUpdated = Date.now();

    encryptLocal(getGroupKey(STORAGE_KEYS.USERS), state.users);

    // 1. Try Zero-Trust RPC
    const rpcRes = await callAdminManageUserRpc("update_name", email, user.role || 'student', newName);

    if (rpcRes && rpcRes.success) {
        showToast("Name Updated", `Set display name for ${email} to "${newName || email}"`, "success");
    } else {
        // Fallback: Direct table update
        const payload = {
            email: user.email.trim().toLowerCase(),
            group_name: state.activeGroup,
            password_hash: user.password || user.password_hash || "google_auth_user",
            role: user.role || 'student',
            status: user.status || 'approved',
            display_name: user.displayName,
            last_updated: user.lastUpdated
        };

        try {
            await supabaseRequest("hawari_users", {
                method: "POST",
                headers: {
                    "Prefer": "resolution=merge-duplicates"
                },
                body: JSON.stringify(payload)
            });
            showToast("Name Updated", `Set display name for ${email} to "${newName || email}"`, "success");
        } catch (e) {
            console.error("Direct Supabase display_name update failed, queuing offline:", e);
            enqueueOfflineSync("hawari_users", "UPSERT", payload);
            showToast("Name Saved Offline", `Display name saved locally and queued for cloud sync.`, "info");
        }
    }

    renderAdminApprovalsTab();
};

window.approveUserAdmin = async function(email, role = 'user') {
    const btn = (typeof event !== "undefined" && event) ? event.currentTarget : null;
    let originalHtml = "";
    if (btn) {
        btn.disabled = true;
        originalHtml = btn.innerHTML;
        btn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Saving...`;
    }

    const assignedRole = role === "admin" ? "admin" : "student";
    const user = state.users.find(u => isSameEmail(u && u.email, email));
    if (user) {
        user.status = "approved";
        user.role = assignedRole;
        if (!user.tests) user.tests = [];
        if (!user.notebookNotes) user.notebookNotes = [];
        if (!user.flashcards) user.flashcards = [];
        user.lastUpdated = Date.now();
        
        encryptLocal(getGroupKey(STORAGE_KEYS.USERS), state.users);

        // 1. Try Zero-Trust RPC
        const rpcRes = await callAdminManageUserRpc("approve", email, assignedRole);

        if (rpcRes && rpcRes.success) {
            showToast("User Approved", `Gmail account ${email} is now approved as ${assignedRole.toUpperCase()}.`, "success");
        } else {
            // Fallback: Direct table update
            const payload = {
                email: user.email.trim().toLowerCase(),
                group_name: state.activeGroup,
                password_hash: user.password || user.password_hash || "google_auth_user",
                role: user.role,
                status: "approved",
                display_name: user.displayName || user.email.split('@')[0],
                questions: user.questions || [],
                tests: user.tests || [],
                notebook_notes: user.notebookNotes || [],
                flashcards: user.flashcards || [],
                report_task_progress: user.reportTaskProgress || {},
                last_updated: user.lastUpdated
            };
            
            try {
                const directRes = await supabaseRequest("hawari_users", {
                    method: "POST",
                    headers: {
                        "Prefer": "resolution=merge-duplicates"
                    },
                    body: JSON.stringify(payload)
                });
                if (directRes && directRes.success === false) {
                    throw new Error(directRes.error || `HTTP ${directRes.status}`);
                }
                showToast("User Approved", `Gmail account ${email} is now approved as ${assignedRole.toUpperCase()}.`, "success");
            } catch (e) {
                console.error("Direct cloud approval sync failed, queuing offline:", e);
                enqueueOfflineSync("hawari_users", "UPSERT", payload);
                showToast("Sync Warning", "Approved locally and queued for cloud sync.", "warning");
            }
        }
        
        renderAdminApprovalsTab();
    }
};

window.rejectUserAdmin = async function(email) {
    if (confirm(`Are you sure you want to reject and remove registration request for ${email}?`)) {
        const btn = (typeof event !== "undefined" && event) ? event.currentTarget : null;
        let originalHtml = "";
        if (btn) {
            btn.disabled = true;
            originalHtml = btn.innerHTML;
            btn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Rejecting...`;
        }

        state.users = state.users.filter(u => !isSameEmail(u && u.email, email));
        encryptLocal(getGroupKey(STORAGE_KEYS.USERS), state.users);
        
        // 1. Try Zero-Trust RPC
        const rpcRes = await callAdminManageUserRpc("reject", email);

        if (rpcRes && rpcRes.success) {
            showToast("Request Rejected", `Registration request for ${email} has been rejected and deleted.`, "warning");
        } else {
            try {
                // Delete record directly from Supabase with URL-encoded parameters
                await supabaseRequest(`hawari_users?email=eq.${encodeURIComponent(email)}&group_name=eq.${encodeURIComponent(state.activeGroup)}`, {
                    method: "DELETE"
                });
                showToast("Request Rejected", `Registration request for ${email} has been rejected and deleted.`, "warning");
            } catch (e) {
                console.error("Cloud deletion failed, queuing offline:", e);
                enqueueOfflineSync("hawari_users", "DELETE", { email: email, group_name: state.activeGroup });
                showToast("Deletion Warning", "Deleted locally, and queued for cloud sync.", "warning");
            }
        }

        renderAdminApprovalsTab();
    }
};

window.toggleUserRoleAdmin = async function(email, event) {
    const btn = (typeof event !== "undefined" && event) ? event.currentTarget : null;
    let originalHtml = "";
    if (btn) {
        btn.disabled = true;
        originalHtml = btn.innerHTML;
        btn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Updating...`;
    }

    const user = state.users.find(u => isSameEmail(u && u.email, email));
    if (user) {
        user.role = user.role === "admin" ? "student" : "admin";
        user.lastUpdated = Date.now();
        encryptLocal(getGroupKey(STORAGE_KEYS.USERS), state.users);

        // 1. Try Zero-Trust RPC
        const rpcRes = await callAdminManageUserRpc("toggle_role", email, user.role);

        if (rpcRes && rpcRes.success) {
            showToast("Role Updated", `Role for ${email} has been changed to ${user.role.toUpperCase()}.`, "success");
        } else {
            const payload = {
                email: user.email.trim().toLowerCase(),
                group_name: state.activeGroup,
                password_hash: user.password || user.password_hash || "google_auth_user",
                role: user.role,
                status: user.status || 'approved',
                display_name: user.displayName || user.email.split('@')[0],
                questions: user.questions || [],
                tests: user.tests || [],
                notebook_notes: user.notebookNotes || [],
                flashcards: user.flashcards || [],
                report_task_progress: user.reportTaskProgress || {},
                last_updated: user.lastUpdated
            };
            
            try {
                await supabaseRequest("hawari_users", {
                    method: "POST",
                    headers: {
                        "Prefer": "resolution=merge-duplicates"
                    },
                    body: JSON.stringify(payload)
                });
                showToast("Role Updated", `Role for ${email} has been changed to ${user.role.toUpperCase()}.`, "success");
            } catch (e) {
                console.error("Direct cloud role sync failed, queuing offline:", e);
                enqueueOfflineSync("hawari_users", "UPSERT", payload);
                showToast("Sync Warning", "Role updated locally and queued for cloud sync.", "warning");
            }
        }
        
        renderAdminApprovalsTab();
    }
};

window.deleteUserAdmin = async function(email, event) {
    if (confirm(`CRITICAL WARNING: Are you sure you want to delete the user account for ${email}? All their test progress, notebooks, and flashcard records will be permanently erased!`)) {
        const btn = (typeof event !== "undefined" && event) ? event.currentTarget : null;
        let originalHtml = "";
        if (btn) {
            btn.disabled = true;
            originalHtml = btn.innerHTML;
            btn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Deleting...`;
        }

        state.users = state.users.filter(u => !isSameEmail(u && u.email, email));
        encryptLocal(getGroupKey(STORAGE_KEYS.USERS), state.users);
        
        // 1. Try Zero-Trust RPC
        const rpcRes = await callAdminManageUserRpc("delete", email);

        if (rpcRes && rpcRes.success) {
            showToast("Account Deleted", `User account ${email} has been permanently deleted from registry.`, "danger");
        } else {
            try {
                // Delete record directly from Supabase with URL-encoded parameters
                await supabaseRequest(`hawari_users?email=eq.${encodeURIComponent(email)}&group_name=eq.${encodeURIComponent(state.activeGroup)}`, {
                    method: "DELETE"
                });
                showToast("Account Deleted", `User account ${email} has been permanently deleted from registry.`, "danger");
            } catch (e) {
                console.error("Cloud deletion failed, queuing offline:", e);
                enqueueOfflineSync("hawari_users", "DELETE", { email: email, group_name: state.activeGroup });
                showToast("Deletion Warning", "Deleted locally and queued for cloud sync.", "warning");
            }
        }
        
        renderAdminApprovalsTab();
    }
};

function initSidebarCollapse() {
    const btnCollapse = document.getElementById("btn-sidebar-collapse");
    const btnExpand = document.getElementById("btn-sidebar-expand");
    const appLayout = document.getElementById("app-layout");

    if (btnCollapse && btnExpand && appLayout) {
        // Auto-collapse sidebar on mobile/tablet viewports
        if (window.innerWidth <= 768) {
            appLayout.classList.add("sidebar-collapsed");
        }

        btnCollapse.addEventListener("click", () => {
            appLayout.classList.add("sidebar-collapsed");
        });

        btnExpand.addEventListener("click", () => {
            appLayout.classList.remove("sidebar-collapsed");
        });

        // Mobile Bottom Navigation Bar wiring (<=768px)
        const mobileMenuBtn = document.getElementById("mobile-btn-menu");
        if (mobileMenuBtn) {
            mobileMenuBtn.addEventListener("click", () => {
                appLayout.classList.toggle("sidebar-collapsed");
            });
        }
        document.querySelectorAll("#mobile-bottom-nav a.mobile-bottom-item[data-view]").forEach(link => {
            link.addEventListener("click", (e) => {
                const view = link.getAttribute("data-view");
                if (view) {
                    e.preventDefault();
                    window.location.hash = `#${view}`;
                    switchView(view);
                }
            });
        });
    }
}

function initSecurityProtections() {
    // Helper to check if current logged in user is admin/developer
    const isDev = () => {
        return Boolean(state.currentUser && state.currentUser.role === "admin");
    };

    // 1. Prevent iframe embedding (Clickjacking protection)
    if (window.self !== window.top) {
        window.top.location = window.self.location;
    }

    // 2. Disable right-click globally
    document.addEventListener("contextmenu", (e) => {
        if (isDev()) return;
        if (e.target.closest("[contenteditable='true']") || e.target.closest("input") || e.target.closest("textarea")) {
            return;
        }
        e.preventDefault();
        showToast("Protected Content", "Right-click is disabled to protect proprietary questions.", "warning");
    });

    // 3. Disable copy globally
    document.addEventListener("copy", (e) => {
        if (isDev() || state.activeView === "notebook") return;
        
        e.preventDefault();
        showToast("Protected Content", "Copying content is disabled to protect database.", "warning");
    });

    // 4. Disable developer hotkeys (F12, Ctrl+Shift+I, Ctrl+Shift+C, Ctrl+Shift+J, Ctrl+U)
    document.addEventListener("keydown", (e) => {
        if (isDev()) return;

        const isControl = e.ctrlKey || e.metaKey;
        const isShift = e.shiftKey;
        
        // F12
        if (e.key === "F12" || e.keyCode === 123) {
            e.preventDefault();
            showToast("Developer Tools", "Access to Developer Tools is restricted.", "danger");
            return;
        }

        // Ctrl+Shift+I, Ctrl+Shift+J, Ctrl+Shift+C
        if (isControl && isShift && (e.key === "I" || e.key === "J" || e.key === "C" || e.keyCode === 73 || e.keyCode === 74 || e.keyCode === 67)) {
            e.preventDefault();
            showToast("Developer Tools", "Access to Developer Tools is restricted.", "danger");
            return;
        }

        // Ctrl+U (View Source)
        if (isControl && (e.key === "u" || e.key === "U" || e.keyCode === 85)) {
            e.preventDefault();
            showToast("Source Code", "Viewing page source code is restricted.", "danger");
            return;
        }
    });

    // 5. Anti-Debugging Protection (Pauses execution if DevTools is opened, bypassed for Developer)
    setInterval(() => {
        if (isDev()) return;
        
        (function() {
            const before = new Date().getTime();
            debugger;
            const after = new Date().getTime();
            if (after - before > 100) {
                document.body.innerHTML = `<div style="display:flex;flex-direction:column;align-items:center;justify-content:center;height:100vh;background:#0f172a;color:#ffffff;font-family:'Inter',sans-serif;text-align:center;padding:24px;">
                    <i class="fa-solid fa-triangle-exclamation" style="font-size:3.5rem;color:#ef4444;margin-bottom:20px;"></i>
                    <h1 style="font-size:1.8rem;font-weight:700;margin-bottom:10px;">Developer Tools Detected</h1>
                    <p style="color:#94a3b8;max-width:400px;line-height:1.5;margin-bottom:20px;">Access to the exam platform is restricted when developer tools are active to protect intellectual questions.</p>
                    <button class="btn btn-primary" onclick="window.location.reload()">Reload Page</button>
                </div>`;
            }
        })();
    }, 2000);
}

function populateAdminTopicSelect(selectedTopic) {
    const selectTopic = document.getElementById("admin-q-topic");
    if (!selectTopic) return;
    
    // Gather all unique topics in state.questions
    const uniqueTopics = new Set();
    state.questions.forEach(q => {
        if (q.topic) uniqueTopics.add(q.topic);
    });

    selectTopic.innerHTML = "";
    
    // Sort and append options
    Array.from(uniqueTopics).sort().forEach(topic => {
        const opt = document.createElement("option");
        opt.value = topic;
        opt.innerText = topic;
        selectTopic.appendChild(opt);
    });

    // Add CUSTOM option
    const customOpt = document.createElement("option");
    customOpt.value = "CUSTOM";
    customOpt.innerText = "+ Add Custom Topic";
    selectTopic.appendChild(customOpt);

    const topicWrapper = document.getElementById("admin-custom-topic-wrapper");

    // Select the topic if passed
    if (selectedTopic) {
        if (uniqueTopics.has(selectedTopic)) {
            selectTopic.value = selectedTopic;
            topicWrapper.classList.add("hidden");
        } else {
            selectTopic.value = "CUSTOM";
            topicWrapper.classList.remove("hidden");
            document.getElementById("admin-q-custom-topic").value = selectedTopic;
        }
    } else {
        topicWrapper.classList.add("hidden");
        document.getElementById("admin-q-custom-topic").value = "";
    }
}

// =========================================================================
// HAWARI OFFICIAL FLASHCARDS CACHE ENGINE (ZERO-EGRESS CLIENT CACHE)
// =========================================================================
const FLASHCARDS_CACHE_KEY_PREFIX = "hawari_official_fc_v2_";

const OFFICIAL_DERMA_FLASHCARDS = [
    {
        id: "fc_derma_1",
        card_order: 1,
        course: "dermatology",
        deck: "Papulosquamous Disorders",
        category: "Papulosquamous Disorders",
        front: "What is the Auspitz sign in Psoriasis?",
        back: "Pinpoint bleeding after the removal of psoriatic scales due to thinned suprapapillary plates over dilated capillaries.",
        status: "review",
        state: "new",
        repetitions: 0,
        interval: 0,
        easeFactor: 2.5,
        nextReviewDate: 0,
        lastReviewDate: null,
        isOfficial: true
    },
    {
        id: "fc_derma_2",
        card_order: 2,
        course: "dermatology",
        deck: "Infectious Dermatology",
        category: "Infectious Dermatology",
        front: "What is the pathognomonic clinical feature of Scabies?",
        back: "Intensely pruritic, serpiginous burrows in web spaces of fingers, wrists, and genitalia, worse at night.",
        status: "review",
        state: "new",
        repetitions: 0,
        interval: 0,
        easeFactor: 2.5,
        nextReviewDate: 0,
        lastReviewDate: null,
        isOfficial: true
    },
    {
        id: "fc_derma_3",
        card_order: 3,
        course: "dermatology",
        deck: "Autoimmune Bullous",
        category: "Autoimmune Bullous",
        front: "How do Pemphigus Vulgaris and Bullous Pemphigoid differ regarding Nikolsky's sign?",
        back: "Pemphigus Vulgaris is Nikolsky-positive (intraepidermal blister); Bullous Pemphigoid is Nikolsky-negative (subepidermal blister).",
        status: "review",
        state: "new",
        repetitions: 0,
        interval: 0,
        easeFactor: 2.5,
        nextReviewDate: 0,
        lastReviewDate: null,
        isOfficial: true
    },
    {
        id: "fc_derma_4",
        card_order: 4,
        course: "dermatology",
        deck: "Dermatological Oncology",
        category: "Dermatological Oncology",
        front: "What are the ABCDE criteria for Melanoma evaluation?",
        back: "Asymmetry, Border irregularity, Color variegation, Diameter (>6mm), Evolution/Enlargement over time.",
        status: "review",
        state: "new",
        repetitions: 0,
        interval: 0,
        easeFactor: 2.5,
        nextReviewDate: 0,
        lastReviewDate: null,
        isOfficial: true
    },
    {
        id: "fc_derma_5",
        card_order: 5,
        course: "dermatology",
        deck: "Drug Eruptions",
        category: "Drug Eruptions",
        front: "What distinguishes Stevens-Johnson Syndrome (SJS) from Toxic Epidermal Necrolysis (TEN)?",
        back: "Body surface area (BSA) epidermal detachment: SJS < 10%, SJS/TEN overlap 10-30%, TEN > 30%.",
        status: "review",
        state: "new",
        repetitions: 0,
        interval: 0,
        easeFactor: 2.5,
        nextReviewDate: 0,
        lastReviewDate: null,
        isOfficial: true
    }
];

if (typeof window !== "undefined") {
    window.OFFICIAL_DERMA_FLASHCARDS = OFFICIAL_DERMA_FLASHCARDS;
}

const HawariFlashcardsCacheEngine = {
    _memoryCache: {},

    getOfficialCardsSync(course = (state.activeGroup || "infection").toLowerCase()) {
        const group = (course || "infection").toLowerCase();
        const sanitizeForGroup = (arr) => {
            if (group !== "git" || !Array.isArray(arr)) return arr;
            const filtered = arr.filter(c => c && !String(c.id || "").startsWith("fc_derma_") && !String(c.id || "").startsWith("fc_inf_") && (!c.course || c.course === "git"));
            if (filtered.length !== arr.length) {
                this.setCachedCards(group, filtered);
            }
            return filtered;
        };
        if (this._memoryCache[group] && this._memoryCache[group].length > 0) {
            const cleanMem = sanitizeForGroup(this._memoryCache[group]);
            if (cleanMem.length > 0) return cleanMem;
        }
        const storageKey = FLASHCARDS_CACHE_KEY_PREFIX + group;
        try {
            const cachedRaw = localStorage.getItem(storageKey);
            if (cachedRaw) {
                const parsed = JSON.parse(cachedRaw);
                if (Array.isArray(parsed) && parsed.length > 0) {
                    const cleanParsed = sanitizeForGroup(parsed);
                    if (cleanParsed.length > 0) {
                        this._memoryCache[group] = cleanParsed;
                        return cleanParsed;
                    }
                }
            }
        } catch (e) {
            console.warn("[FlashcardsCache] LocalStorage read warning:", e);
        }

        const fallback = (group === "infection")
            ? (window.OFFICIAL_INFECTION_FLASHCARDS || [])
            : (group === "dermatology" ? (window.OFFICIAL_DERMA_FLASHCARDS || OFFICIAL_DERMA_FLASHCARDS || []) : []);

        if (fallback && fallback.length > 0) {
            this.setCachedCards(group, fallback);
            return fallback;
        }
        return [];
    },

    _seedLoadPromises: {},
    async ensureOfficialSeedLoaded(course = (state.activeGroup || "infection").toLowerCase()) {
        const group = (course || "infection").toLowerCase();
        if (group !== "infection") {
            return this.getOfficialCardsSync(group);
        }
        const existing = this.getOfficialCardsSync("infection");
        const c349 = Array.isArray(existing) ? existing.find(c => c && c.id === "fc_inf_349") : null;
        const isLatest = Array.isArray(existing) && existing.some(c => c && c.id === "fc_inf_549") && (!c349 || String(c349.back).includes("HDCV"));
        if (isLatest) {
            return existing;
        }
        if (this._seedLoadPromises[group]) {
            return this._seedLoadPromises[group];
        }
        this._seedLoadPromises[group] = import('./official_flashcards_data.js')
            .then(mod => {
                const cards = (mod && mod.OFFICIAL_INFECTION_FLASHCARDS) || window.OFFICIAL_INFECTION_FLASHCARDS || [];
                if (Array.isArray(cards) && cards.length > 0) {
                    window.OFFICIAL_INFECTION_FLASHCARDS = cards;
                    this.setCachedCards("infection", cards);
                }
                return cards;
            })
            .catch(err => {
                console.warn("[FlashcardsCache] Lazy seed load error:", err);
                return existing || [];
            })
            .finally(() => {
                delete this._seedLoadPromises[group];
            });
        return this._seedLoadPromises[group];
    },

    async getOfficialCards(course = (state.activeGroup || "infection").toLowerCase()) {
        const group = (course || "infection").toLowerCase();
        const syncCards = this.getOfficialCardsSync(group);
        if (syncCards && syncCards.length > 0) {
            return syncCards;
        }

        if (typeof supabaseRequest === "function") {
            try {
                const cloudRecords = await supabaseRequest(`hawari_official_flashcards?course=eq.${encodeURIComponent(group)}&order=card_order.asc&limit=1000`);
                if (Array.isArray(cloudRecords) && cloudRecords.length > 0) {
                    const mapped = cloudRecords.map(row => ({
                        id: row.id,
                        card_order: row.card_order,
                        course: row.course,
                        deck: row.deck,
                        front: row.front,
                        back: row.back,
                        status: "review",
                        state: "new",
                        repetitions: 0,
                        interval: 0,
                        easeFactor: 2.5,
                        nextReviewDate: 0,
                        lastReviewDate: null,
                        isOfficial: true
                    }));
                    this.setCachedCards(group, mapped);
                    return mapped;
                }
            } catch (cloudErr) {
                console.warn("[FlashcardsCache] Supabase query notice:", cloudErr);
            }
        }

        return this.getOfficialCardsSync(group);
    },

    setCachedCards(course, cards) {
        const group = (course || "infection").toLowerCase();
        this._memoryCache[group] = cards;
        try {
            localStorage.setItem(FLASHCARDS_CACHE_KEY_PREFIX + group, JSON.stringify(cards));
        } catch (e) {
            console.warn("[FlashcardsCache] LocalStorage write warning:", e);
        }
    },

    clearMemoryCache() {
        this._memoryCache = {};
    },

    _cloudSyncPromises: {},
    async syncOfficialFlashcardsFromCloud(course = (state.activeGroup || "infection").toLowerCase(), forceRefresh = false) {
        const group = (course || "infection").toLowerCase();
        const syncedKey = `${FLASHCARDS_CACHE_KEY_PREFIX}${group}_synced_at`;
        const now = Date.now();
        const TTL_MS = 24 * 60 * 60 * 1000; // 24h client cache -> near-zero Supabase egress

        if (!forceRefresh) {
            try {
                const lastSynced = Number(localStorage.getItem(syncedKey)) || 0;
                if (lastSynced > 0 && (now - lastSynced < TTL_MS)) {
                    return this.getOfficialCardsSync(group);
                }
            } catch (e) {}
        }

        if (this._cloudSyncPromises[group]) {
            return this._cloudSyncPromises[group];
        }

        if (typeof supabaseRequest !== "function") {
            return this.getOfficialCardsSync(group);
        }

        this._cloudSyncPromises[group] = supabaseRequest(
            `hawari_official_flashcards?course=eq.${encodeURIComponent(group)}&order=card_order.asc&limit=1000`
        ).then(cloudRecords => {
            if (!Array.isArray(cloudRecords)) return this.getOfficialCardsSync(group);
            try { localStorage.setItem(syncedKey, String(Date.now())); } catch (e) {}

            // Never wipe local Infection/Dermatology seed or fresh local admin cards if cloud returns empty during offline/proxy glitch
            const existingLocal = this.getOfficialCardsSync(group);
            if (cloudRecords.length === 0 && (group === "infection" || group === "dermatology" || (!forceRefresh && existingLocal.length > 0))) {
                return existingLocal;
            }

            const mapped = cloudRecords.map((row, idx) => ({
                id: row.id,
                card_order: row.card_order || (idx + 1),
                course: (row.course || group).toLowerCase(),
                deck: row.deck || "General",
                category: row.deck || "General",
                front: row.front || "",
                back: row.back || "",
                status: "review",
                state: "new",
                repetitions: 0,
                interval: 0,
                easeFactor: 2.5,
                nextReviewDate: 0,
                lastReviewDate: null,
                isOfficial: true
            }));

            this.setCachedCards(group, mapped);
            if (group === "infection") {
                window.OFFICIAL_INFECTION_FLASHCARDS = mapped;
            } else if (group === "dermatology") {
                window.OFFICIAL_DERMA_FLASHCARDS = mapped;
            }

            // Merge fresh official cards with current user's SM-2 progress & personal cards if still on same track
            if ((state.activeGroup || "").toLowerCase() === group) {
                const uRec = state.currentUser && Array.isArray(state.users)
                    ? state.users.find(u => u.email && u.email.toLowerCase() === state.currentUser.email.toLowerCase())
                    : null;
                const deletedPersonalSet = new Set(Array.isArray(uRec ? uRec.deletedPersonalFlashcards : null) ? uRec.deletedPersonalFlashcards : []);
                const userReviewMap = new Map();
                const personalCards = [];
                (state.flashcards || []).forEach(c => {
                    if (!c || !c.id) return;
                    if (c.isOfficial === false) {
                        if (!deletedPersonalSet.has(c.id)) personalCards.push(c);
                    } else {
                        userReviewMap.set(c.id, c);
                    }
                });
                const mergedOfficial = mapped.map(baseCard => {
                    const uProg = userReviewMap.get(baseCard.id);
                    if (uProg) {
                        return normalizeSm2Card({
                            ...baseCard,
                            repetitions: uProg.repetitions !== undefined ? uProg.repetitions : baseCard.repetitions,
                            interval: uProg.interval !== undefined ? uProg.interval : baseCard.interval,
                            easeFactor: uProg.easeFactor !== undefined ? uProg.easeFactor : baseCard.easeFactor,
                            nextReviewDate: uProg.nextReviewDate !== undefined ? uProg.nextReviewDate : baseCard.nextReviewDate,
                            lastReviewDate: uProg.lastReviewDate !== undefined ? uProg.lastReviewDate : baseCard.lastReviewDate,
                            state: uProg.state || baseCard.state,
                            status: uProg.status || baseCard.status
                        });
                    }
                    return normalizeSm2Card({ ...baseCard });
                });
                state.flashcards = [...mergedOfficial, ...personalCards.map(c => normalizeSm2Card(c))];
                if (state.currentUser) state.currentUser.flashcards = state.flashcards;
                if (typeof saveStateToStorage === "function") saveStateToStorage(true);
            }
            return mapped;
        }).catch(err => {
            console.warn("[FlashcardsCache] Cloud sync deferred:", err);
            return this.getOfficialCardsSync(group);
        }).finally(() => {
            delete this._cloudSyncPromises[group];
        });

        return this._cloudSyncPromises[group];
    },

    invalidateCloudSyncTimestamp(course = (state.activeGroup || "infection").toLowerCase()) {
        const group = (course || "infection").toLowerCase();
        try { localStorage.removeItem(`${FLASHCARDS_CACHE_KEY_PREFIX}${group}_synced_at`); } catch (e) {}
    },

    markCloudSyncedNow(course = (state.activeGroup || "infection").toLowerCase()) {
        const group = (course || "infection").toLowerCase();
        try { localStorage.setItem(`${FLASHCARDS_CACHE_KEY_PREFIX}${group}_synced_at`, String(Date.now())); } catch (e) {}
    }
};

window.HawariFlashcardsCacheEngine = HawariFlashcardsCacheEngine;

async function pushOfficialFlashcardUpsertToCloud(card) {
    if (!card || !card.id || !state.currentUser) return { success: false, error: "Not authenticated" };
    const course = (card.course || state.activeGroup || "infection").toLowerCase();
    const adminEmail = (state.currentUser.email || "").trim().toLowerCase();
    const adminHash = state.currentUser.password || "";
    try {
        const res = await supabaseRequest("rpc/admin_manage_official_flashcard_rpc", {
            method: "POST",
            body: JSON.stringify({
                p_admin_email: adminEmail,
                p_admin_hash: adminHash,
                p_action: "upsert",
                p_payload: {
                    id: card.id,
                    course,
                    deck: card.deck || card.category || "General",
                    front: card.front,
                    back: card.back,
                    card_order: card.card_order || null
                }
            })
        });
        if (res && res.success) {
            HawariFlashcardsCacheEngine.markCloudSyncedNow(course);
            return res;
        }
        return res || { success: false, error: "RPC unavailable" };
    } catch (err) {
        console.warn("[FlashcardsCloudSync] Upsert failed:", err);
        return { success: false, error: String(err && err.message ? err.message : err) };
    }
}

async function pushOfficialFlashcardDeleteToCloud(cardId, course = state.activeGroup) {
    if (!cardId || !state.currentUser) return { success: false, error: "Not authenticated" };
    const cleanCourse = (course || "infection").toLowerCase();
    const adminEmail = (state.currentUser.email || "").trim().toLowerCase();
    const adminHash = state.currentUser.password || "";
    try {
        const res = await supabaseRequest("rpc/admin_manage_official_flashcard_rpc", {
            method: "POST",
            body: JSON.stringify({
                p_admin_email: adminEmail,
                p_admin_hash: adminHash,
                p_action: "delete",
                p_payload: { id: cardId, course: cleanCourse }
            })
        });
        if (res && res.success) {
            HawariFlashcardsCacheEngine.markCloudSyncedNow(cleanCourse);
            return res;
        }
        return res || { success: false, error: "RPC unavailable" };
    } catch (err) {
        console.warn("[FlashcardsCloudSync] Delete failed:", err);
        return { success: false, error: String(err && err.message ? err.message : err) };
    }
}

// ================= ANKI / SM-2 SPACED REPETITION ENGINE & DECK SYSTEM =================

let activeFlashcardIdx = 0;
let activeFlashcardTab = "official"; // "official" | "personal"
let activeFlashcardDeck = "all"; // "all" | specific deck name
let activeFlashcardDueOnly = false;
let activeFlashcardSearchQuery = "";
let _fcSearchDebounceTimer = null;
let _isFlashcardKeybound = false;

function normalizeSm2Card(card) {
    if (!card) return card;
    if (typeof card !== "object") return card;
    if (card.repetitions === undefined) card.repetitions = (card.status === "mastered" ? 3 : 0);
    if (card.interval === undefined) card.interval = (card.status === "mastered" ? 7 : 0);
    if (card.easeFactor === undefined) card.easeFactor = 2.5;
    if (card.nextReviewDate === undefined) {
        card.nextReviewDate = card.status === "mastered" ? (Date.now() + 7 * 86400000) : 0;
    }
    if (!card.deck) card.deck = card.category || "General";
    if (!card.category) card.category = card.deck;
    if (!card.state) {
        card.state = card.status === "mastered" ? "mastered" : (card.repetitions > 0 ? "learning" : "new");
    }
    return card;
}

function isCardDueForReview(card) {
    if (!card) return false;
    normalizeSm2Card(card);
    if (!card.nextReviewDate || card.nextReviewDate === 0) return true;
    return card.nextReviewDate <= Date.now();
}

function calculateSm2Interval(card, grade) {
    // grade: 1 = Again (Failed), 2 = Hard (Effort), 3 = Good (Correct), 4 = Easy (Instant)
    normalizeSm2Card(card);
    let repetitions = card.repetitions || 0;
    let interval = card.interval || 0;
    let easeFactor = card.easeFactor || 2.5;
    let nextReviewDate = Date.now();
    let state = card.state || "new";

    if (grade === 1) { // AGAIN (< 10m)
        repetitions = 0;
        interval = 0;
        nextReviewDate = Date.now() + 10 * 60 * 1000; // 10 minutes
        easeFactor = Math.max(1.3, easeFactor - 0.2);
        state = "learning";
    } else if (grade === 2) { // HARD (2h for initial learning step, then 1d -> interval * 1.2)
        if (repetitions === 0) {
            interval = 0.083; // 2 hours in days (2 / 24)
            nextReviewDate = Date.now() + 2 * 3600 * 1000; // 2 hours
            state = "learning";
        } else if (repetitions === 1) {
            interval = 1; // 1 day
            nextReviewDate = Date.now() + 1 * 86400000;
            state = "learning";
        } else {
            interval = Math.max(2, Math.round(Math.max(interval, 1) * 1.2));
            nextReviewDate = Date.now() + interval * 86400000;
            state = repetitions >= 3 ? "mastered" : "learning";
        }
        repetitions += 1;
        easeFactor = Math.max(1.3, easeFactor - 0.15);
    } else if (grade === 3) { // GOOD (1d -> 3d -> interval * EF)
        if (repetitions === 0) {
            interval = 1; // 1 day
            nextReviewDate = Date.now() + 1 * 86400000;
            state = "learning";
        } else if (repetitions === 1) {
            interval = 3; // 3 days
            nextReviewDate = Date.now() + 3 * 86400000;
            state = "learning";
        } else {
            interval = Math.max(4, Math.round(Math.max(interval, 3) * easeFactor));
            nextReviewDate = Date.now() + interval * 86400000;
            state = repetitions >= 3 ? "mastered" : "learning";
        }
        repetitions += 1;
    } else if (grade === 4) { // EASY (4d -> 7d -> interval * EF * 1.3)
        if (repetitions === 0) {
            interval = 4; // 4 days
            nextReviewDate = Date.now() + 4 * 86400000;
        } else if (repetitions === 1) {
            interval = 7; // 7 days
            nextReviewDate = Date.now() + 7 * 86400000;
        } else {
            interval = Math.max(8, Math.round(Math.max(interval, 7) * easeFactor * 1.3));
            nextReviewDate = Date.now() + interval * 86400000;
        }
        repetitions += 1;
        easeFactor = Math.min(3.5, easeFactor + 0.15);
        state = "mastered";
    }

    return {
        repetitions,
        interval,
        easeFactor: parseFloat(easeFactor.toFixed(2)),
        nextReviewDate,
        lastReviewDate: Date.now(),
        state,
        status: state === "mastered" ? "mastered" : "review"
    };
}

function getSm2ButtonLabels(card) {
    normalizeSm2Card(card);
    const rep = card.repetitions || 0;
    const ef = card.easeFactor || 2.5;
    const curInt = card.interval || 0;

    const againLabel = "< 10m";
    let hardLabel = "2h";
    let goodLabel = "1d";
    let easyLabel = "4d";

    if (rep === 0) {
        hardLabel = "2h";
        goodLabel = "1d";
        easyLabel = "4d";
    } else if (rep === 1) {
        hardLabel = "1d";
        goodLabel = "3d";
        easyLabel = "7d";
    } else {
        const hardDays = Math.max(2, Math.round(Math.max(curInt, 1) * 1.2));
        const goodDays = Math.max(hardDays + 1, Math.round(Math.max(curInt, 3) * ef));
        const easyDays = Math.max(goodDays + 2, Math.round(Math.max(curInt, 7) * ef * 1.3));
        hardLabel = `${hardDays}d`;
        goodLabel = `${goodDays}d`;
        easyLabel = `${easyDays}d`;
    }

    return {
        againLabel,
        hardLabel,
        goodLabel,
        easyLabel
    };
}

function renderFlashcardsView() {
    // Bind Tab Switchers
    const btnOfficial = document.getElementById("btn-tab-fc-official");
    const btnPersonal = document.getElementById("btn-tab-fc-personal");
    const btnCreate = document.getElementById("btn-create-personal-flashcard");

    if (btnOfficial && !btnOfficial.dataset.bound) {
        btnOfficial.dataset.bound = "true";
        btnOfficial.onclick = () => {
            activeFlashcardTab = "official";
            btnOfficial.classList.add("active");
            if (btnPersonal) btnPersonal.classList.remove("active");
            activeFlashcardDeck = "all";
            activeFlashcardIdx = 0;
            renderFlashcardsView();
        };
    }

    if (btnPersonal && !btnPersonal.dataset.bound) {
        btnPersonal.dataset.bound = "true";
        btnPersonal.onclick = () => {
            activeFlashcardTab = "personal";
            btnPersonal.classList.add("active");
            if (btnOfficial) btnOfficial.classList.remove("active");
            activeFlashcardDeck = "all";
            activeFlashcardIdx = 0;
            renderFlashcardsView();
        };
    }

    if (btnCreate && !btnCreate.dataset.bound) {
        btnCreate.dataset.bound = "true";
        btnCreate.onclick = () => {
            const modal = document.getElementById("modal-create-flashcard");
            if (modal) modal.classList.remove("hidden");
        };
    }

    // Bind Search Input, Clear Button, Due Today Filter & Empty Reset
    const searchInputEl = document.getElementById("flashcard-search-input");
    const searchClearBtn = document.getElementById("btn-fc-search-clear");
    const btnFilterAll = document.getElementById("btn-fc-filter-all");
    const btnFilterDue = document.getElementById("btn-fc-filter-due");
    const btnEmptyReset = document.getElementById("btn-fc-empty-reset");

    if (searchInputEl && !searchInputEl.dataset.bound) {
        searchInputEl.dataset.bound = "true";
        searchInputEl.addEventListener("input", () => {
            const val = searchInputEl.value || "";
            if (searchClearBtn) searchClearBtn.classList.toggle("hidden", val.length === 0);
            if (_fcSearchDebounceTimer) clearTimeout(_fcSearchDebounceTimer);
            _fcSearchDebounceTimer = setTimeout(() => {
                activeFlashcardSearchQuery = val.trim().toLowerCase();
                activeFlashcardIdx = 0;
                renderFlashcardsView();
            }, 120);
        });
    }
    if (searchInputEl && searchInputEl.value.trim().toLowerCase() !== activeFlashcardSearchQuery) {
        searchInputEl.value = activeFlashcardSearchQuery;
        if (searchClearBtn) searchClearBtn.classList.toggle("hidden", activeFlashcardSearchQuery.length === 0);
    }
    if (searchClearBtn && !searchClearBtn.dataset.bound) {
        searchClearBtn.dataset.bound = "true";
        searchClearBtn.onclick = () => {
            activeFlashcardSearchQuery = "";
            activeFlashcardIdx = 0;
            if (searchInputEl) {
                searchInputEl.value = "";
                searchInputEl.focus();
            }
            searchClearBtn.classList.add("hidden");
            renderFlashcardsView();
        };
    }
    if (btnFilterAll && !btnFilterAll.dataset.bound) {
        btnFilterAll.dataset.bound = "true";
        btnFilterAll.onclick = () => {
            activeFlashcardDueOnly = false;
            activeFlashcardIdx = 0;
            renderFlashcardsView();
        };
    }
    if (btnFilterDue && !btnFilterDue.dataset.bound) {
        btnFilterDue.dataset.bound = "true";
        btnFilterDue.onclick = () => {
            activeFlashcardDueOnly = true;
            activeFlashcardIdx = 0;
            renderFlashcardsView();
        };
    }
    if (btnEmptyReset && !btnEmptyReset.dataset.bound) {
        btnEmptyReset.dataset.bound = "true";
        btnEmptyReset.onclick = () => {
            activeFlashcardDueOnly = false;
            activeFlashcardSearchQuery = "";
            activeFlashcardDeck = "all";
            activeFlashcardIdx = 0;
            if (searchInputEl) searchInputEl.value = "";
            if (searchClearBtn) searchClearBtn.classList.add("hidden");
            renderFlashcardsView();
        };
    }

    // Background 24h-cached cloud sync for official cards (near-zero Supabase egress)
    if (activeFlashcardTab === "official" && window.HawariFlashcardsCacheEngine) {
        const curGrp = (state.activeGroup || "infection").toLowerCase();
        const syncedKey = `${FLASHCARDS_CACHE_KEY_PREFIX}${curGrp}_synced_at`;
        let lastSyncAt = 0;
        try { lastSyncAt = Number(localStorage.getItem(syncedKey)) || 0; } catch (e) {}
        if (!lastSyncAt || (Date.now() - lastSyncAt >= 24 * 60 * 60 * 1000)) {
            HawariFlashcardsCacheEngine.syncOfficialFlashcardsFromCloud(curGrp, false).then(() => {
                if (state.activeView === "flashcards") {
                    renderFlashcardsView();
                }
            }).catch(() => {});
        }
    }

    // Bind Create Personal Flashcard Form
    const createForm = document.getElementById("form-create-personal-flashcard");
    if (createForm && !createForm.dataset.bound) {
        createForm.dataset.bound = "true";
        createForm.onsubmit = (e) => {
            e.preventDefault();
            const cat = document.getElementById("fc-new-category").value.trim();
            const front = document.getElementById("fc-new-front").value.trim();
            const back = document.getElementById("fc-new-back").value.trim();

            if (!front || !back) {
                showToast("Required Fields", "Please enter both front question and back answer.", "warning");
                return;
            }

            const deckName = cat || "Personal Notes";
            const newCard = {
                id: "fc_pers_" + Date.now() + Math.random().toString(36).substring(2, 6),
                category: deckName,
                deck: deckName,
                front: front,
                back: back,
                status: "review",
                state: "new",
                repetitions: 0,
                interval: 0,
                easeFactor: 2.5,
                nextReviewDate: 0,
                lastReviewDate: null,
                isOfficial: false,
                authorEmail: state.currentUser ? state.currentUser.email : "guest"
            };

            if (!state.flashcards) state.flashcards = [];
            state.flashcards.unshift(newCard);
            saveStateToStorage();

            showToast("Flashcard Added", `Created new card in deck "${deckName}"!`, "success");
            createForm.reset();
            const modal = document.getElementById("modal-create-flashcard");
            if (modal) modal.classList.add("hidden");

            // Auto-switch to personal tab
            activeFlashcardTab = "personal";
            if (btnPersonal) btnPersonal.classList.add("active");
            if (btnOfficial) btnOfficial.classList.remove("active");
            activeFlashcardDeck = "all";
            activeFlashcardIdx = 0;
            renderFlashcardsView();
        };
    }

    // Active Purge & Migration: If state.flashcards has legacy cards (fc_1 to fc_5) or lacks 500 cards, migrate immediately!
    const activeCourse = (state.activeGroup || "infection").toLowerCase();
    if (activeCourse === "infection") {
        const hasLegacy = (state.flashcards || []).some(c => ["fc_1", "fc_2", "fc_3", "fc_4", "fc_5"].includes(c.id));
        const has500 = (state.flashcards || []).some(c => String(c.id).startsWith("fc_inf_"));
        const c349 = (state.flashcards || []).find(c => c.id === "fc_inf_349");
        const hasLatestOfficial = (state.flashcards || []).some(c => c.id === "fc_inf_549") && (!c349 || String(c349.back).includes("HDCV"));
        
        if (hasLegacy || !has500 || !hasLatestOfficial || !state.flashcards || state.flashcards.length === 0) {
            let official500 = HawariFlashcardsCacheEngine.getOfficialCardsSync("infection");
            const c349Seed = Array.isArray(official500) ? official500.find(c => c && c.id === "fc_inf_349") : null;
            const seedIsLatest = Array.isArray(official500) && official500.some(c => c && c.id === "fc_inf_549") && (!c349Seed || String(c349Seed.back).includes("HDCV"));
            if (!seedIsLatest) {
                const fcContainer = document.getElementById("card-front-text") || document.getElementById("flashcards-study-container") || document.getElementById("fc-card-front");
                if (fcContainer && (!state.flashcards || state.flashcards.length === 0)) {
                    fcContainer.innerText = "Loading 549 official flashcards...";
                }
                HawariFlashcardsCacheEngine.ensureOfficialSeedLoaded("infection").then((loaded) => {
                    if (Array.isArray(loaded) && loaded.length > 0 && state.activeView === "flashcards") {
                        renderFlashcardsView();
                    }
                }).catch(() => {});
                if (!official500 || official500.length === 0) return;
            }
            
            const uRec = state.currentUser && Array.isArray(state.users)
                ? state.users.find(u => u.email && u.email.toLowerCase() === state.currentUser.email.toLowerCase())
                : null;
            const deletedPersonalSet = new Set(Array.isArray(uRec ? uRec.deletedPersonalFlashcards : null) ? uRec.deletedPersonalFlashcards : []);
            const userReviewMap = new Map();
            const personalCards = [];
            (state.flashcards || []).forEach(c => {
                if (!c || !c.id || ["fc_1", "fc_2", "fc_3", "fc_4", "fc_5"].includes(c.id)) return;
                if (c.isOfficial === false) {
                    if (!deletedPersonalSet.has(c.id)) {
                        personalCards.push(c);
                    }
                } else {
                    userReviewMap.set(c.id, c);
                }
            });

            const merged = (official500 || []).map(baseCard => {
                const uProg = userReviewMap.get(baseCard.id);
                if (uProg) {
                    return normalizeSm2Card({
                        ...baseCard,
                        repetitions: uProg.repetitions !== undefined ? uProg.repetitions : baseCard.repetitions,
                        interval: uProg.interval !== undefined ? uProg.interval : baseCard.interval,
                        easeFactor: uProg.easeFactor !== undefined ? uProg.easeFactor : baseCard.easeFactor,
                        nextReviewDate: uProg.nextReviewDate !== undefined ? uProg.nextReviewDate : baseCard.nextReviewDate,
                        lastReviewDate: uProg.lastReviewDate !== undefined ? uProg.lastReviewDate : baseCard.lastReviewDate,
                        state: uProg.state || baseCard.state,
                        status: uProg.status || baseCard.status
                    });
                }
                return normalizeSm2Card({ ...baseCard });
            });

            state.flashcards = [...merged, ...personalCards.map(c => normalizeSm2Card(c))];
            if (state.currentUser) {
                state.currentUser.flashcards = state.flashcards;
            }
            saveStateToStorage();
        }
    } else if (!state.flashcards || state.flashcards.length === 0) {
        const baseCards = HawariFlashcardsCacheEngine.getOfficialCardsSync(activeCourse);
        if (baseCards && baseCards.length > 0) {
            state.flashcards = baseCards.map(c => normalizeSm2Card({ ...c }));
        }
    }

    // Normalize all flashcards in state
    if (!state.flashcards) state.flashcards = [];
    state.flashcards.forEach(c => normalizeSm2Card(c));

    // Filter Flashcards according to active tab
    const allCards = state.flashcards || [];
    let tabCards = [];
    if (activeFlashcardTab === "official") {
        tabCards = allCards.filter(c => c.isOfficial !== false);
    } else {
        const userEmail = state.currentUser ? state.currentUser.email : "";
        tabCards = allCards.filter(c => c.isOfficial === false && (!c.authorEmail || c.authorEmail === userEmail));
    }

    // Extract unique Decks and build Deck Chips
    const deckChipsContainer = document.getElementById("flashcard-deck-chips");
    const deckCountLbl = document.getElementById("flashcard-deck-count-lbl");
    if (deckChipsContainer) {
        deckChipsContainer.innerHTML = "";
        const decksMap = {};
        tabCards.forEach(c => {
            const d = c.deck || c.category || "General";
            decksMap[d] = (decksMap[d] || 0) + 1;
        });

        const uniqueDecks = Object.keys(decksMap).sort();

        // "All Decks" chip
        const allChip = document.createElement("button");
        allChip.className = `anki-deck-chip ${activeFlashcardDeck === "all" ? "active" : ""}`;
        allChip.innerHTML = `<i class="fa-solid fa-layer-group"></i> All Decks (${tabCards.length})`;
        allChip.onclick = () => {
            activeFlashcardDeck = "all";
            activeFlashcardIdx = 0;
            renderFlashcardsView();
        };
        deckChipsContainer.appendChild(allChip);

        // Individual Deck chips
        uniqueDecks.forEach(d => {
            const chip = document.createElement("button");
            chip.className = `anki-deck-chip ${activeFlashcardDeck === d ? "active" : ""}`;
            chip.innerHTML = `<i class="fa-regular fa-folder"></i> ${d} (${decksMap[d]})`;
            chip.onclick = () => {
                activeFlashcardDeck = d;
                activeFlashcardIdx = 0;
                renderFlashcardsView();
            };
            deckChipsContainer.appendChild(chip);
        });

        if (deckCountLbl) {
            deckCountLbl.innerText = activeFlashcardDeck === "all" ? `Showing All (${uniqueDecks.length} Decks)` : `Deck: ${activeFlashcardDeck}`;
        }
    }

    // Filter cards by selected Deck
    let deckList = tabCards;
    if (activeFlashcardDeck !== "all") {
        deckList = tabCards.filter(c => (c.deck || c.category || "General") === activeFlashcardDeck);
    }

    // Stats calculations (always based on the active deck so student sees true Due vs Total)
    const dueLbl = document.getElementById("flashcard-stat-due");
    const learningLbl = document.getElementById("flashcard-stat-learning");
    const masteredLbl = document.getElementById("flashcard-stat-mastered");
    const totalLbl = document.getElementById("flashcard-stat-total");
    const dueBadgeEl = document.getElementById("fc-due-filter-badge");

    const emptyState = document.getElementById("flashcards-empty-state");
    const emptyTitle = document.getElementById("flashcards-empty-title");
    const emptyDesc = document.getElementById("flashcards-empty-desc");
    const emptyResetBtn = document.getElementById("btn-fc-empty-reset");
    const playLayout = document.getElementById("flashcards-play-layout");
    const sessionCompleteEl = document.getElementById("flashcards-session-complete");

    const dueCount = deckList.filter(c => isCardDueForReview(c)).length;
    const learningCount = deckList.filter(c => c.state === "learning" || (c.repetitions > 0 && c.repetitions < 3)).length;
    const masteredCount = deckList.filter(c => c.status === "mastered" || c.state === "mastered").length;

    if (dueLbl) dueLbl.innerText = dueCount;
    if (learningLbl) learningLbl.innerText = learningCount;
    if (masteredLbl) masteredLbl.innerText = masteredCount;
    if (totalLbl) totalLbl.innerText = deckList.length;
    if (dueBadgeEl) dueBadgeEl.innerText = dueCount;

    if (btnFilterAll) btnFilterAll.classList.toggle("active", !activeFlashcardDueOnly);
    if (btnFilterDue) btnFilterDue.classList.toggle("active", activeFlashcardDueOnly);

    // Apply Search Query & Due Today filter
    let list = deckList;
    if (activeFlashcardSearchQuery) {
        const q = activeFlashcardSearchQuery;
        list = list.filter(c =>
            String(c.front || "").toLowerCase().includes(q) ||
            String(c.back || "").toLowerCase().includes(q) ||
            String(c.deck || c.category || "").toLowerCase().includes(q)
        );
    }
    if (activeFlashcardDueOnly) {
        list = list.filter(c => isCardDueForReview(c));
    }

    // Handle Empty State (tailored message for Search vs Due Completed vs Empty Deck)
    if (list.length === 0) {
        if (emptyState) emptyState.classList.remove("hidden");
        if (playLayout) playLayout.classList.add("hidden");
        if (sessionCompleteEl) sessionCompleteEl.classList.add("hidden");
        if (emptyTitle && emptyDesc) {
            if (activeFlashcardSearchQuery) {
                emptyTitle.innerText = "No Matching Flashcards";
                emptyDesc.innerText = `No flashcards matched "${activeFlashcardSearchQuery}". Try another keyword or clear your search.`;
                if (emptyResetBtn) emptyResetBtn.classList.remove("hidden");
            } else if (activeFlashcardDueOnly && deckList.length > 0) {
                emptyTitle.innerText = "All Due Cards Completed! 🎉";
                emptyDesc.innerText = "You have finished all cards due for review today in this deck. Great work!";
                if (emptyResetBtn) emptyResetBtn.classList.remove("hidden");
            } else {
                emptyTitle.innerText = "No Flashcards in this Deck";
                emptyDesc.innerText = "No cards found matching the selected deck or category. Choose another deck or add a new card.";
                if (emptyResetBtn) emptyResetBtn.classList.add("hidden");
            }
        }
        return;
    } else {
        if (emptyState) emptyState.classList.add("hidden");
        if (sessionCompleteEl) sessionCompleteEl.classList.add("hidden");
        if (playLayout) playLayout.classList.remove("hidden");
    }

    // Bounds check index
    if (activeFlashcardIdx >= list.length) {
        activeFlashcardIdx = 0;
    }
    if (activeFlashcardIdx < 0) {
        activeFlashcardIdx = list.length - 1;
    }

    const activeCard = list[activeFlashcardIdx];
    normalizeSm2Card(activeCard);

    // Reset card flip view (make sure front is shown initially)
    const cardBox = document.getElementById("active-flashcard-box");
    if (cardBox) {
        cardBox.classList.remove("flipped");
        cardBox.onclick = () => {
            cardBox.classList.toggle("flipped");
        };
    }

    // Populate Front
    const fCat = document.getElementById("card-front-category");
    const fTxt = document.getElementById("card-front-text");
    const fSm2Badge = document.getElementById("card-front-sm2-badge");
    const deckName = activeCard.deck || activeCard.category || "General";

    if (fCat) fCat.innerText = deckName;
    if (fTxt) fTxt.innerText = activeCard.front;
    if (fSm2Badge) {
        const isDue = isCardDueForReview(activeCard);
        if (isDue) {
            fSm2Badge.className = "badge badge-danger";
            fSm2Badge.innerText = "Due for Review";
        } else if (activeCard.state === "mastered") {
            fSm2Badge.className = "badge badge-success";
            fSm2Badge.innerText = `Mastered (${activeCard.interval}d)`;
        } else {
            fSm2Badge.className = "badge badge-warning";
            fSm2Badge.innerText = `Learning (${activeCard.interval}d)`;
        }
    }

    // Populate Back
    const bCat = document.getElementById("card-back-category");
    const bTxt = document.getElementById("card-back-text");
    const bSm2Badge = document.getElementById("card-back-sm2-badge");
    if (bCat) bCat.innerText = deckName;
    if (bTxt) bTxt.innerText = activeCard.back;
    if (bSm2Badge) {
        bSm2Badge.innerText = `EF: ${activeCard.easeFactor || 2.5} • Reps: ${activeCard.repetitions || 0}`;
    }

    // Navigation progress indicator
    const prog = document.getElementById("flashcard-progress-indicator");
    if (prog) prog.innerText = `Card ${activeFlashcardIdx + 1} of ${list.length}`;

    // Personal Flashcard Deletion Button (Strictly forbidden on official cards)
    const btnDeleteCard = document.getElementById("btn-delete-personal-flashcard");
    if (btnDeleteCard) {
        if (activeCard && activeCard.isOfficial === false) {
            btnDeleteCard.classList.remove("hidden");
            btnDeleteCard.onclick = (e) => {
                e.stopPropagation();
                if (activeCard.isOfficial !== false) {
                    showToast("غير مسموح", "لا يمكن حذف البطاقات الرسمية للمقرر.", "error");
                    return;
                }
                if (confirm("هل تريد بالتأكيد حذف هذه البطاقة التعليمية الشخصية؟")) {
                    const cardId = activeCard.id;
                    state.flashcards = (state.flashcards || []).filter(c => c.id !== cardId);
                    if (state.currentUser) {
                        state.currentUser.flashcards = state.flashcards;
                    }
                    if (state.currentUser && Array.isArray(state.users)) {
                        const uRec = state.users.find(u => u.email && u.email.toLowerCase() === state.currentUser.email.toLowerCase());
                        if (uRec) {
                            uRec.flashcards = state.flashcards;
                            uRec.deletedPersonalFlashcards = uRec.deletedPersonalFlashcards || [];
                            if (!uRec.deletedPersonalFlashcards.includes(cardId)) {
                                uRec.deletedPersonalFlashcards.push(cardId);
                            }
                            uRec.lastUpdated = Date.now();
                            state.currentUser.lastUpdated = uRec.lastUpdated;
                        }
                    }
                    saveStateToStorage(true);
                    showToast("تم الحذف", "تم حذف البطاقة التعليمية الشخصية بنجاح.", "info");
                    if (activeFlashcardIdx >= list.length - 1) {
                        activeFlashcardIdx = Math.max(0, list.length - 2);
                    }
                    renderFlashcardsView();

                    // Instantly sync deletion with Supabase cloud (Server-Authoritative Delete)
                    if (state.currentUser && state.currentUser.email) {
                        const userEmail = state.currentUser.email.trim().toLowerCase();
                        const group = (state.activeGroup || "infection").toLowerCase();
                        const uRec = state.users.find(u => u.email && u.email.toLowerCase() === userEmail);
                        const ts = (uRec && uRec.lastUpdated) ? uRec.lastUpdated : Date.now();
                        supabaseRequest("rpc/update_user_progress_rpc", {
                            method: "POST",
                            body: JSON.stringify({
                                p_user_email: userEmail,
                                p_group: group,
                                p_tests: (uRec && uRec.tests) || [],
                                p_notebook_notes: (uRec && uRec.notebookNotes) || [],
                                p_flashcards: state.flashcards || [],
                                p_last_updated: ts,
                                p_password_hash: (state.currentUser && state.currentUser.password) || ""
                            })
                        }).catch(syncErr => console.warn("[FlashcardDelete] Direct cloud delete sync warning:", syncErr));
                    }
                }
            };
        } else {
            btnDeleteCard.classList.add("hidden");
            btnDeleteCard.onclick = null;
        }
    }

    // Update dynamic Anki button intervals
    const btnLabels = getSm2ButtonLabels(activeCard);
    const intAgain = document.getElementById("anki-interval-again");
    const intHard = document.getElementById("anki-interval-hard");
    const intGood = document.getElementById("anki-interval-good");
    const intEasy = document.getElementById("anki-interval-easy");

    if (intAgain) intAgain.innerText = btnLabels.againLabel;
    if (intHard) intHard.innerText = btnLabels.hardLabel;
    if (intGood) intGood.innerText = btnLabels.goodLabel;
    if (intEasy) intEasy.innerText = btnLabels.easyLabel;

    // Helper to process SM-2 rating
    function rateCurrentCard(grade) {
        const update = calculateSm2Interval(activeCard, grade);
        Object.assign(activeCard, update);
        saveStateToStorage();

        const toastMsgs = {
            1: { title: "Again (< 10m)", text: "Card will be reviewed again in this session.", type: "danger" },
            2: { title: `Hard (${update.interval}d)`, text: `Next review scheduled in ${update.interval} day(s).`, type: "warning" },
            3: { title: `Good (${update.interval}d)`, text: `Next review scheduled in ${update.interval} day(s).`, type: "info" },
            4: { title: `Easy (${update.interval}d)`, text: `Mastered! Next review in ${update.interval} day(s).`, type: "success" }
        };

        const msg = toastMsgs[grade] || { title: "Reviewed", text: "Flashcard updated.", type: "success" };
        showToast(msg.title, msg.text, msg.type);

        setTimeout(() => {
            activeFlashcardIdx++;
            renderFlashcardsView();
        }, 250);
    }

    // Bind Anki SM-2 4 Rating Buttons
    const btnAgain = document.getElementById("btn-anki-again");
    const btnHard = document.getElementById("btn-anki-hard");
    const btnGood = document.getElementById("btn-anki-good");
    const btnEasy = document.getElementById("btn-anki-easy");

    if (btnAgain) btnAgain.onclick = (e) => { e.stopPropagation(); rateCurrentCard(1); };
    if (btnHard) btnHard.onclick = (e) => { e.stopPropagation(); rateCurrentCard(2); };
    if (btnGood) btnGood.onclick = (e) => { e.stopPropagation(); rateCurrentCard(3); };
    if (btnEasy) btnEasy.onclick = (e) => { e.stopPropagation(); rateCurrentCard(4); };

    // Navigation Controls
    const btnPrev = document.getElementById("btn-fc-prev");
    const btnNext = document.getElementById("btn-fc-next");
    if (btnPrev) {
        btnPrev.onclick = () => {
            activeFlashcardIdx--;
            renderFlashcardsView();
        };
    }
    if (btnNext) {
        btnNext.onclick = () => {
            activeFlashcardIdx++;
            renderFlashcardsView();
        };
    }

    // Restart study session button
    const btnRestartStudy = document.getElementById("btn-restart-deck-study");
    if (btnRestartStudy) {
        btnRestartStudy.onclick = () => {
            activeFlashcardIdx = 0;
            renderFlashcardsView();
        };
    }

    // Keyboard Hotkeys binding (Space = Flip, 1 = Again, 2 = Hard, 3 = Good, 4 = Easy)
    if (!_isFlashcardKeybound) {
        _isFlashcardKeybound = true;
        document.addEventListener("keydown", (e) => {
            if (state.activeView !== "flashcards") return;
            const tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : "";
            if (tag === "input" || tag === "textarea" || tag === "select") return;

            const box = document.getElementById("active-flashcard-box");
            if (!box) return;

            if (e.code === "Space") {
                e.preventDefault();
                box.classList.toggle("flipped");
            } else if (e.key === "1") {
                e.preventDefault();
                const b = document.getElementById("btn-anki-again");
                if (b) b.click();
            } else if (e.key === "2") {
                e.preventDefault();
                const b = document.getElementById("btn-anki-hard");
                if (b) b.click();
            } else if (e.key === "3") {
                e.preventDefault();
                const b = document.getElementById("btn-anki-good");
                if (b) b.click();
            } else if (e.key === "4") {
                e.preventDefault();
                const b = document.getElementById("btn-anki-easy");
                if (b) b.click();
            }
        });
    }
}

let editFlashcardId = "";

function renderAdminFlashcardsTab() {
    const listContainer = document.getElementById("admin-flashcards-list-container");
    if (!listContainer) return;

    // Active Purge & Migration for Admin Tab
    const activeCourse = (state.activeGroup || "infection").toLowerCase();
    if (activeCourse === "infection") {
        const hasLegacy = (state.flashcards || []).some(c => ["fc_1", "fc_2", "fc_3", "fc_4", "fc_5"].includes(c.id));
        const has500 = (state.flashcards || []).some(c => String(c.id).startsWith("fc_inf_"));
        if (hasLegacy || !has500 || !state.flashcards || state.flashcards.length === 0) {
            const official500 = HawariFlashcardsCacheEngine.getOfficialCardsSync("infection");
            const uRec = state.currentUser && Array.isArray(state.users)
                ? state.users.find(u => u.email && u.email.toLowerCase() === state.currentUser.email.toLowerCase())
                : null;
            const deletedPersonalSet = new Set(Array.isArray(uRec ? uRec.deletedPersonalFlashcards : null) ? uRec.deletedPersonalFlashcards : []);
            const personalCards = (state.flashcards || []).filter(c => c && c.isOfficial === false && !deletedPersonalSet.has(c.id));
            state.flashcards = [...(official500 || []).map(c => normalizeSm2Card({ ...c })), ...personalCards];
            if (state.currentUser) state.currentUser.flashcards = state.flashcards;
            saveStateToStorage();
        }
    } else if (!(state.flashcards || []).some(c => c && c.isOfficial !== false)) {
        const baseOfficial = HawariFlashcardsCacheEngine.getOfficialCardsSync(activeCourse);
        if (Array.isArray(baseOfficial) && baseOfficial.length > 0) {
            const uRec = state.currentUser && Array.isArray(state.users)
                ? state.users.find(u => u.email && u.email.toLowerCase() === state.currentUser.email.toLowerCase())
                : null;
            const deletedPersonalSet = new Set(Array.isArray(uRec ? uRec.deletedPersonalFlashcards : null) ? uRec.deletedPersonalFlashcards : []);
            const personalCards = (state.flashcards || []).filter(c => c && c.isOfficial === false && !deletedPersonalSet.has(c.id));
            state.flashcards = [...baseOfficial.map(c => normalizeSm2Card({ ...c })), ...personalCards];
            if (state.currentUser) state.currentUser.flashcards = state.flashcards;
        }
    }

    if (!state.flashcards) state.flashcards = [];
    state.flashcards.forEach(c => normalizeSm2Card(c));

    // Background 24h-TTL cloud sync for admin official flashcards view
    if (window.HawariFlashcardsCacheEngine) {
        const syncedKey = `${FLASHCARDS_CACHE_KEY_PREFIX}${activeCourse}_synced_at`;
        let lastSyncAt = 0;
        try { lastSyncAt = Number(localStorage.getItem(syncedKey)) || 0; } catch (e) {}
        if (!lastSyncAt || (Date.now() - lastSyncAt >= 24 * 60 * 60 * 1000)) {
            const prevCount = (state.flashcards || []).filter(c => c && c.isOfficial !== false).length;
            HawariFlashcardsCacheEngine.syncOfficialFlashcardsFromCloud(activeCourse, false).then(resCards => {
                const newCount = Array.isArray(resCards) ? resCards.length : 0;
                if (state.activeView === "admin-panel" && newCount !== prevCount) {
                    renderAdminFlashcardsTab();
                }
            }).catch(() => {});
        }
    }

    // Scope admin list & deck counts strictly to official cards
    const officialAdminCards = (state.flashcards || []).filter(c => c && c.isOfficial !== false);

    // Populate Datalist with existing Decks for smart autocomplete
    const datalist = document.getElementById("admin-fc-category-list");
    const deckFilterSelect = document.getElementById("admin-fc-deck-filter");
    const totalBadge = document.getElementById("admin-fc-total-badge");

    const decksMap = {};
    officialAdminCards.forEach(c => {
        const d = c.deck || c.category || "General";
        decksMap[d] = (decksMap[d] || 0) + 1;
    });
    const uniqueDecks = Object.keys(decksMap).sort();

    if (datalist) {
        datalist.innerHTML = uniqueDecks.map(d => `<option value="${d}">`).join("");
    }

    // Populate Deck Filter dropdown in Admin List
    if (deckFilterSelect && !deckFilterSelect.dataset.bound) {
        deckFilterSelect.dataset.bound = "true";
        deckFilterSelect.onchange = () => {
            renderAdminFlashcardsTab();
        };
    }

    if (deckFilterSelect) {
        const currentVal = deckFilterSelect.value || "all";
        deckFilterSelect.innerHTML = `<option value="all">📁 All Decks (${officialAdminCards.length})</option>` +
            uniqueDecks.map(d => `<option value="${d}" ${currentVal === d ? "selected" : ""}>📁 ${d} (${decksMap[d]})</option>`).join("");
    }

    if (totalBadge) {
        totalBadge.innerText = `${officialAdminCards.length} Cards across ${uniqueDecks.length} Decks`;
    }

    // Search query & Deck filter
    const searchInput = document.getElementById("admin-fc-search");
    if (searchInput && !searchInput.dataset.bound) {
        searchInput.dataset.bound = "true";
        searchInput.oninput = () => {
            renderAdminFlashcardsTab();
        };
    }
    const query = searchInput ? searchInput.value.trim().toLowerCase() : "";
    const selectedDeck = deckFilterSelect ? deckFilterSelect.value : "all";

    // Admin Cloud Sync Button binding (MUST run BEFORE empty-list early return!)
    const syncCloudBtn = document.getElementById("btn-admin-fc-sync-cloud");
    const cloudStatusEl = document.getElementById("admin-fc-cloud-status");
    if (syncCloudBtn && !syncCloudBtn.dataset.bound) {
        syncCloudBtn.dataset.bound = "true";
        syncCloudBtn.onclick = async () => {
            const origHtml = syncCloudBtn.innerHTML;
            syncCloudBtn.disabled = true;
            syncCloudBtn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Syncing...`;
            try {
                const synced = await HawariFlashcardsCacheEngine.syncOfficialFlashcardsFromCloud(activeCourse, true);
                const count = Array.isArray(synced) ? synced.length : 0;
                if (cloudStatusEl) {
                    cloudStatusEl.innerHTML = `<i class="fa-solid fa-cloud-check" style="color:var(--color-success);"></i> Cloud Synced (${count} official cards)`;
                }
                showToast("تمت المزامنة", `تم تحديث ${count} بطاقة رسمية من السحابة.`, "success");
                renderAdminFlashcardsTab();
                if (state.activeView === "flashcards") renderFlashcardsView();
            } catch (syncErr) {
                showToast("تعذرت المزامنة", "تحقق من الاتصال بالإنترنت وحاول مرة أخرى.", "warning");
            } finally {
                syncCloudBtn.disabled = false;
                syncCloudBtn.innerHTML = origHtml;
            }
        };
    }

    // Form submit listener (MUST run BEFORE empty-list early return so empty tracks like GIT work!)
    const form = document.getElementById("admin-flashcard-form");
    if (form) {
        form.onsubmit = async (e) => {
            e.preventDefault();
            const fcIdInput = document.getElementById("edit-flashcard-id").value;
            const categoryVal = document.getElementById("admin-fc-category").value.trim();
            const frontVal = document.getElementById("admin-fc-front").value.trim();
            const backVal = document.getElementById("admin-fc-back").value.trim();
            const courseGroup = (state.activeGroup || "infection").toLowerCase();

            if (!categoryVal || !frontVal || !backVal) {
                showToast("Missing Info", "Please fill out deck name, front text, and back text.", "warning");
                return;
            }

            let targetCard = null;
            if (fcIdInput) {
                // EDIT
                const existing = state.flashcards.find(c => c.id === fcIdInput);
                if (existing) {
                    existing.category = categoryVal;
                    existing.deck = categoryVal;
                    existing.front = frontVal;
                    existing.back = backVal;
                    existing.course = courseGroup;
                    targetCard = existing;
                }
            } else {
                // CREATE
                const maxOrder = (state.flashcards || []).reduce((m, c) => Math.max(m, Number(c && c.card_order) || 0), 0);
                const prefix = courseGroup === "infection" ? "fc_inf_" : (courseGroup === "dermatology" ? "fc_derma_" : "fc_git_");
                const newFC = {
                    id: prefix + "adm_" + Date.now(),
                    card_order: maxOrder + 1,
                    course: courseGroup,
                    category: categoryVal,
                    deck: categoryVal,
                    front: frontVal,
                    back: backVal,
                    status: "review",
                    state: "new",
                    repetitions: 0,
                    interval: 0,
                    easeFactor: 2.5,
                    nextReviewDate: 0,
                    lastReviewDate: null,
                    isOfficial: true
                };
                state.flashcards.push(newFC);
                targetCard = newFC;
            }

            if (state.currentUser) {
                state.currentUser.flashcards = state.flashcards;
            }
            if (window.HawariFlashcardsCacheEngine) {
                const officialOnly = (state.flashcards || []).filter(c => c && c.isOfficial !== false);
                HawariFlashcardsCacheEngine.setCachedCards(courseGroup, officialOnly);
            }

            saveStateToStorage();
            resetAdminFlashcardForm();
            renderAdminFlashcardsTab();

            if (targetCard && targetCard.isOfficial !== false) {
                const cloudRes = await pushOfficialFlashcardUpsertToCloud(targetCard);
                if (cloudRes && cloudRes.success) {
                    if (cloudStatusEl) cloudStatusEl.innerHTML = `<i class="fa-solid fa-cloud-check" style="color:var(--color-success);"></i> Cloud Synced`;
                    showToast("Saved & Synced", `Flashcard "${categoryVal}" saved locally and synced to cloud!`, "success");
                } else {
                    if (cloudStatusEl) cloudStatusEl.innerHTML = `<i class="fa-solid fa-triangle-exclamation" style="color:var(--color-warning);"></i> Saved Locally (Run SQL migration for cloud sync)`;
                    showToast("Saved Locally", "تم الحفظ محلياً. لتفعيل المزامنة السحابية لجميع الطلاب نفّذ ملف SQL المرفق في Supabase.", "warning");
                }
            } else {
                showToast("Flashcard Saved", `Card saved in deck "${categoryVal}".`, "success");
            }

            // Refresh flashcards view if open
            if (state.activeView === "flashcards") {
                renderFlashcardsView();
            }
        };
    }

    listContainer.innerHTML = "";

    let filteredCards = [...officialAdminCards].reverse();

    if (selectedDeck !== "all") {
        filteredCards = filteredCards.filter(c => (c.deck || c.category || "General") === selectedDeck);
    }

    if (query) {
        filteredCards = filteredCards.filter(c => 
            (c.deck && c.deck.toLowerCase().includes(query)) ||
            (c.category && c.category.toLowerCase().includes(query)) || 
            (c.front && c.front.toLowerCase().includes(query)) || 
            (c.back && c.back.toLowerCase().includes(query))
        );
    }

    if (filteredCards.length === 0) {
        listContainer.innerHTML = `<span class="text-muted" style="padding:20px;display:block;text-align:center">No flashcards found. Create your first card on the left.</span>`;
        return;
    }

    // Group cards by Deck
    const grouped = {};
    filteredCards.forEach(c => {
        const d = c.deck || c.category || "General";
        if (!grouped[d]) grouped[d] = [];
        grouped[d].push(c);
    });

    Object.keys(grouped).sort().forEach(deckName => {
        const deckCards = grouped[deckName];
        const safeDeckName = typeof sanitizeHTML === "function" ? sanitizeHTML(deckName) : deckName;

        // Deck Section Header
        const header = document.createElement("div");
        header.className = "admin-deck-group-header";
        header.innerHTML = `
            <span><i class="fa-solid fa-folder-open" style="color:var(--primary-color);margin-right:6px"></i> Deck: <strong>${safeDeckName}</strong></span>
            <span class="badge" style="background:var(--primary-color-soft);color:var(--primary-color);font-size:0.75rem">${deckCards.length} Card(s)</span>
        `;
        listContainer.appendChild(header);

        // Deck Cards
        deckCards.forEach(c => {
            const safeFront = typeof sanitizeHTML === "function" ? sanitizeHTML(c.front) : c.front;
            const safeBack = typeof sanitizeHTML === "function" ? sanitizeHTML(c.back) : c.back;
            const safeBadgeDeck = typeof sanitizeHTML === "function" ? sanitizeHTML(c.deck || c.category) : (c.deck || c.category);
            const item = document.createElement("div");
            item.className = "admin-q-item";
            item.innerHTML = `
                <div class="admin-q-content">
                    <h4>Q: ${safeFront}</h4>
                    <p style="font-size:0.85rem;color:var(--text-secondary);margin-top:6px">A: ${safeBack}</p>
                    <div class="admin-q-meta" style="margin-top:8px;gap:8px;display:flex;flex-wrap:wrap;align-items:center;">
                        <span class="badge" style="background-color:var(--primary-color-soft);color:var(--primary-color)">📁 ${safeBadgeDeck}</span>
                        <span class="badge ${c.status === 'mastered' ? 'badge-success' : 'badge-warning'}">${c.status === 'mastered' ? 'Mastered' : 'Review'}</span>
                        <span style="font-size:0.75rem;color:var(--text-muted);">Interval: <strong>${c.interval || 0}d</strong></span>
                        <span style="font-size:0.75rem;color:var(--text-muted);">EF: <strong>${c.easeFactor || 2.5}</strong></span>
                        <span style="font-size:0.75rem;color:var(--text-muted);">Reps: <strong>${c.repetitions || 0}</strong></span>
                    </div>
                </div>
                <div class="admin-q-actions">
                    <button class="btn btn-secondary" style="padding:6px 12px;font-size:0.8rem" onclick="editFlashcardAdmin('${c.id}')">
                        <i class="fa-regular fa-edit"></i> Edit
                    </button>
                    <button class="btn btn-danger" style="padding:6px 12px;font-size:0.8rem" onclick="deleteFlashcardAdmin('${c.id}')">
                        <i class="fa-regular fa-trash-can"></i> Delete
                    </button>
                </div>
            `;
            listContainer.appendChild(item);
        });
    });
}

function resetAdminFlashcardForm() {
    document.getElementById("admin-flashcard-form").reset();
    document.getElementById("edit-flashcard-id").value = "";
    document.getElementById("admin-fc-form-title").innerText = "Create New Flashcard";
    document.getElementById("btn-save-flashcard").innerText = "Save Flashcard";
    const cancelEditBtn = document.getElementById("btn-cancel-fc-edit");
    if (cancelEditBtn) cancelEditBtn.classList.add("hidden");
}

window.editFlashcardAdmin = function(fcId) {
    const card = state.flashcards.find(c => c.id === fcId);
    if (card) {
        document.getElementById("edit-flashcard-id").value = card.id;
        document.getElementById("admin-fc-category").value = card.deck || card.category || "";
        document.getElementById("admin-fc-front").value = card.front;
        document.getElementById("admin-fc-back").value = card.back;

        document.getElementById("admin-fc-form-title").innerText = "Edit Flashcard";
        document.getElementById("btn-save-flashcard").innerText = "Update Flashcard";
        
        const cancelEditBtn = document.getElementById("btn-cancel-fc-edit");
        if (cancelEditBtn) cancelEditBtn.classList.remove("hidden");

        document.getElementById("admin-flashcard-form").scrollIntoView({ behavior: 'smooth' });
    }
};

window.deleteFlashcardAdmin = async function(fcId) {
    if (confirm("Are you sure you want to delete this flashcard?")) {
        const courseGroup = (state.activeGroup || "infection").toLowerCase();
        state.flashcards = state.flashcards.filter(c => c.id !== fcId);
        if (state.currentUser) {
            state.currentUser.flashcards = state.flashcards;
        }
        if (window.HawariFlashcardsCacheEngine) {
            const officialOnly = (state.flashcards || []).filter(c => c && c.isOfficial !== false);
            HawariFlashcardsCacheEngine.setCachedCards(courseGroup, officialOnly);
        }
        saveStateToStorage();
        renderAdminFlashcardsTab();

        const cloudRes = await pushOfficialFlashcardDeleteToCloud(fcId, courseGroup);
        if (cloudRes && cloudRes.success) {
            showToast("Deleted & Synced", "تم حذف البطاقة محلياً ومن السحابة لجميع الطلاب.", "warning");
        } else {
            showToast("Deleted Locally", "تم حذف البطاقة محلياً (نفّذ ملف SQL لتفعيل الحذف السحابي).", "warning");
        }
        
        // Refresh flashcards view if open
        if (state.activeView === "flashcards") {
            renderFlashcardsView();
        }
    }
};

function renderAdminReportTasksTab() {
    const questionsListContainer = document.getElementById("admin-rt-questions-list");
    const reportTasksListContainer = document.getElementById("admin-report-tasks-list");
    const checkedCountEl = document.getElementById("admin-rt-checked-count");
    if (!questionsListContainer || !reportTasksListContainer) return;

    if (!window.rtManualQuestions) {
        window.rtManualQuestions = [];
    }

    function updateCheckedCountDisplay() {
        const dbCount = window.rtSelectedQuestionIds ? window.rtSelectedQuestionIds.size : 0;
        const manCount = window.rtManualQuestions ? window.rtManualQuestions.length : 0;
        if (checkedCountEl) {
            checkedCountEl.innerText = `${dbCount} database + ${manCount} manual`;
        }
    }

    function renderManualQuestionsPreview() {
        const previewSection = document.getElementById("admin-rt-manual-preview-section");
        const previewList = document.getElementById("admin-rt-manual-preview-list");
        const countEl = document.getElementById("admin-rt-manual-count");
        
        if (!previewSection || !previewList || !countEl) return;
        const list = window.rtManualQuestions || [];
        countEl.innerText = list.length;

        if (list.length === 0) {
            previewSection.classList.add("hidden");
            return;
        }
        previewSection.classList.remove("hidden");
        previewList.innerHTML = "";

        list.forEach((q, idx) => {
            const div = document.createElement("div");
            div.style.cssText = "display:flex; justify-content:space-between; align-items:center; background:var(--bg-secondary); border:1px solid var(--border-color); padding:8px 12px; border-radius:6px; font-size:0.85rem;";
            div.innerHTML = `
                <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap; max-width:230px; color:var(--text-primary); text-align:left;">
                    <strong>Q${idx+1}:</strong> ${q.text}
                </span>
                <button type="button" class="btn btn-sm btn-outline-danger" onclick="deleteManualQuestion(${idx})" style="padding: 2px 6px; font-size:0.75rem; height:auto; margin-left:10px;">
                    <i class="fa-solid fa-trash-can"></i>
                </button>
            `;
            previewList.appendChild(div);
        });
    }

    window.deleteManualQuestion = function(idx) {
        if (window.rtManualQuestions && window.rtManualQuestions[idx]) {
            window.rtManualQuestions.splice(idx, 1);
            renderManualQuestionsPreview();
            updateCheckedCountDisplay();
        }
    };

    renderManualQuestionsPreview();

    // Render interactive questions manager for exams in edit mode
    function renderEditingQuestionsManager() {
        const section = document.getElementById("admin-rt-editing-questions-section");
        const listEl = document.getElementById("admin-rt-editing-questions-list");
        const countEl = document.getElementById("admin-rt-editing-q-count");
        if (!section || !listEl || !countEl) return;

        const editIdInput = document.getElementById("admin-rt-edit-id");
        const isEditMode = !!(editIdInput && editIdInput.value);

        if (!isEditMode || !Array.isArray(window.rtEditingQuestions) || window.rtEditingQuestions.length === 0) {
            section.classList.add("hidden");
            listEl.innerHTML = "";
            countEl.innerText = "0";
            return;
        }

        section.classList.remove("hidden");
        countEl.innerText = window.rtEditingQuestions.length;
        listEl.innerHTML = "";

        window.rtEditingQuestions.forEach((q, idx) => {
            const row = document.createElement("div");
            row.style.cssText = "display: flex; justify-content: space-between; align-items: center; background: var(--bg-secondary); border: 1px solid var(--border-color); padding: 8px 12px; border-radius: 8px; font-size: 0.85rem;";
            
            const promptSnippet = (q.text || "").replace(/<[^>]*>?/gm, "").substring(0, 140);
            row.innerHTML = `
                <div style="flex: 1; min-width: 0; margin-right: 12px; text-align: left;">
                    <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 2px;">
                        <span style="font-weight: 700; color: var(--primary-color);">Q${idx + 1}</span>
                        <span class="badge" style="background: rgba(59, 130, 246, 0.15); color: var(--primary-color); font-size: 0.72rem; padding: 2px 6px;">Ans: ${q.correctOption || "A"}</span>
                    </div>
                    <div style="color: var(--text-primary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-weight: 500;">
                        ${promptSnippet}
                    </div>
                </div>
                <div style="display: flex; gap: 6px; flex-shrink: 0;">
                    <button type="button" class="btn btn-sm btn-secondary" onclick="openEditRtQuestionModal(${idx})" style="padding: 3px 8px; font-size: 0.78rem;" title="Edit question, options, and explanation">
                        <i class="fa-solid fa-pen-to-square"></i> Edit
                    </button>
                    <button type="button" class="btn btn-sm btn-outline-danger" onclick="removeQuestionFromEditingTask(${idx})" style="padding: 3px 8px; font-size: 0.78rem;" title="Remove from exam">
                        <i class="fa-solid fa-trash-can"></i>
                    </button>
                </div>
            `;
            listEl.appendChild(row);
        });
    }

    renderEditingQuestionsManager();

    // Bind manual add question button click
    const btnAddManual = document.getElementById("btn-admin-rt-add-manual");
    if (btnAddManual && !btnAddManual.dataset.bound) {
        btnAddManual.dataset.bound = "true";
        btnAddManual.onclick = () => {
            const promptText = document.getElementById("admin-rt-manual-text").value.trim();
            const optA = document.getElementById("admin-rt-manual-a").value.trim();
            const optB = document.getElementById("admin-rt-manual-b").value.trim();
            const optC = document.getElementById("admin-rt-manual-c").value.trim();
            const optD = document.getElementById("admin-rt-manual-d").value.trim();
            const optE = document.getElementById("admin-rt-manual-e").value.trim();
            const correctOption = document.getElementById("admin-rt-manual-correct").value;
            const explanation = document.getElementById("admin-rt-manual-explanation").value.trim();

            if (!promptText || !optA || !optB || !optC || !optD) {
                showToast("Missing Fields", "Please fill in the question prompt and Options A-D.", "warning");
                return;
            }

            const qObj = {
                id: "manual_" + Date.now() + "_" + Math.random().toString(36).substr(2, 5),
                text: sanitizeHTML(promptText),
                options: { 
                    A: sanitizeHTML(optA), 
                    B: sanitizeHTML(optB), 
                    C: sanitizeHTML(optC), 
                    D: sanitizeHTML(optD) 
                },
                correctOption: correctOption,
                explanation: sanitizeHTML(explanation) || "Correct answer confirmed.",
                status: "unused",
                marked: false,
                notes: "",
                highlightedHtml: ""
            };
            if (optE) qObj.options.E = sanitizeHTML(optE);

            window.rtManualQuestions.push(qObj);

            // Clear form inputs
            document.getElementById("admin-rt-manual-text").value = "";
            document.getElementById("admin-rt-manual-a").value = "";
            document.getElementById("admin-rt-manual-b").value = "";
            document.getElementById("admin-rt-manual-c").value = "";
            document.getElementById("admin-rt-manual-d").value = "";
            document.getElementById("admin-rt-manual-e").value = "";
            document.getElementById("admin-rt-manual-explanation").value = "";

            showToast("Question Added", "Question successfully added to current mock exam draft.", "success");
            renderManualQuestionsPreview();
            updateCheckedCountDisplay();
        };
    }

    // 1. Render Questions Scroller with Checkboxes
    const searchQueryInput = document.getElementById("admin-rt-q-search");
    const query = searchQueryInput ? searchQueryInput.value.trim().toLowerCase() : "";

    // Group active group questions by topic
    const sourceQuestions = (state.questions && state.questions.length > 0) ? state.questions : ((typeof globalQuestionsCache !== "undefined" && globalQuestionsCache && globalQuestionsCache.length > 0) ? globalQuestionsCache : getGroupQuestionsSeed());
    const topicsMap = {};
    sourceQuestions.forEach(q => {
        if (!topicsMap[q.topic]) {
            topicsMap[q.topic] = [];
        }
        topicsMap[q.topic].push(q);
    });

    questionsListContainer.innerHTML = "";
    
    // Sort topics alphabetically or keep them sorted
    const topics = Object.keys(topicsMap).sort();
    let totalRenderedQuestions = 0;

    // Track checked state between search/re-renders
    if (!window.rtSelectedQuestionIds) {
        window.rtSelectedQuestionIds = new Set();
    }

    topics.forEach(topicName => {
        let topicQuestions = topicsMap[topicName];
        if (query) {
            topicQuestions = topicQuestions.filter(q => 
                q.text.toLowerCase().includes(query) || 
                Object.values(q.options).some(opt => opt.toLowerCase().includes(query))
            );
        }

        if (topicQuestions.length === 0) return;

        const topicGroup = document.createElement("div");
        topicGroup.className = "rt-topic-group";

        const header = document.createElement("div");
        header.className = "rt-topic-group-header";
        
        // Count checked questions in this topic
        const checkedInTopic = topicQuestions.filter(q => window.rtSelectedQuestionIds.has(q.id)).length;
        const selectAllText = checkedInTopic === topicQuestions.length ? "Deselect All" : "Select All";
        
        header.innerHTML = `
            <span>${topicName} (${topicQuestions.length} Qs)</span>
            <button type="button" class="rt-topic-select-all-btn" data-topic="${topicName}">${selectAllText}</button>
        `;

        const scrollerContent = document.createElement("div");
        
        topicQuestions.forEach(q => {
            totalRenderedQuestions++;
            const isChecked = window.rtSelectedQuestionIds.has(q.id) ? "checked" : "";
            const checkboxItem = document.createElement("label");
            checkboxItem.className = "rt-question-checkbox-item";
            checkboxItem.innerHTML = `
                <input type="checkbox" data-id="${q.id}" ${isChecked}>
                <span>${q.text.substring(0, 100)}${q.text.length > 100 ? "..." : ""}</span>
            `;

            // Listen to checkbox changes
            const checkbox = checkboxItem.querySelector('input[type="checkbox"]');
            checkbox.addEventListener("change", () => {
                if (checkbox.checked) {
                    window.rtSelectedQuestionIds.add(q.id);
                } else {
                    window.rtSelectedQuestionIds.delete(q.id);
                }
                updateCheckedCountDisplay();
                
                // Update topic header button
                const updatedCheckedInTopic = topicQuestions.filter(q => window.rtSelectedQuestionIds.has(q.id)).length;
                header.querySelector(".rt-topic-select-all-btn").innerText = 
                    updatedCheckedInTopic === topicQuestions.length ? "Deselect All" : "Select All";
            });

            scrollerContent.appendChild(checkboxItem);
        });

        // Setup Select/Deselect All listener
        const selectAllBtn = header.querySelector(".rt-topic-select-all-btn");
        selectAllBtn.onclick = () => {
            const currentCheckedInTopic = topicQuestions.filter(q => window.rtSelectedQuestionIds.has(q.id)).length;
            if (currentCheckedInTopic === topicQuestions.length) {
                // Deselect all
                topicQuestions.forEach(q => window.rtSelectedQuestionIds.delete(q.id));
            } else {
                // Select all
                topicQuestions.forEach(q => window.rtSelectedQuestionIds.add(q.id));
            }
            // Re-render scroller to reflect correct check states
            renderAdminReportTasksTab();
        };

        topicGroup.appendChild(header);
        topicGroup.appendChild(scrollerContent);
        questionsListContainer.appendChild(topicGroup);
    });

    if (totalRenderedQuestions === 0) {
        questionsListContainer.innerHTML = `<span class="text-muted" style="padding:15px;display:block;text-align:center">No matching questions found.</span>`;
    }

    updateCheckedCountDisplay();

    // 2. Render Existing Report Tasks
    reportTasksListContainer.innerHTML = "";
    const publishedTasks = state.reportTasks;

    if (publishedTasks.length === 0) {
        reportTasksListContainer.innerHTML = `<span class="text-muted" style="padding:15px;display:block;text-align:center">No mock exams published yet.</span>`;
    }

    publishedTasks.forEach(rt => {
        const item = document.createElement("div");
        item.className = "admin-q-item";
        item.innerHTML = `
            <div class="admin-q-content">
                <h4 style="color:var(--text-primary); font-weight:700;">${rt.title}</h4>
                <div class="rt-card-meta" style="margin-top:6px; margin-bottom:0;">
                    <span class="rt-meta-badge"><i class="fa-regular fa-clock"></i> ${rt.duration} Min</span>
                    <span class="rt-meta-badge"><i class="fa-solid fa-list-check"></i> ${rt.questions.length} Questions</span>
                    <span class="rt-meta-badge"><i class="fa-regular fa-calendar"></i> ${rt.dateCreated}</span>
                </div>
            </div>
            <div class="admin-q-actions">
                <button class="btn btn-secondary" style="padding:6px 12px;font-size:0.8rem;margin-right:6px;" onclick="editReportTaskAdmin('${rt.id}')">
                    <i class="fa-solid fa-pen-to-square"></i> Edit
                </button>
                <button class="btn btn-danger" style="padding:6px 12px;font-size:0.8rem" onclick="deleteReportTaskAdmin('${rt.id}')">
                    <i class="fa-regular fa-trash-can"></i> Delete
                </button>
            </div>
        `;
        reportTasksListContainer.appendChild(item);
    });

    // Form submit listener
    const form = document.getElementById("admin-report-task-form");
    if (form && !form.dataset.bound) {
        form.dataset.bound = "true";
        form.onsubmit = (e) => {
            e.preventDefault();
            const title = document.getElementById("admin-rt-title").value.trim();
            const duration = document.getElementById("admin-rt-duration").value;
            
            if (!title) {
                showToast("Title Required", "Please enter an exam title.", "danger");
                return;
            }
            if (!duration || duration <= 0) {
                showToast("Invalid Duration", "Please enter a valid exam duration in minutes.", "danger");
                return;
            }

            const editIdInput = document.getElementById("admin-rt-edit-id");
            const editId = editIdInput ? editIdInput.value.trim() : "";

            const sourceQuestions = (state.questions && state.questions.length > 0) ? state.questions : ((typeof globalQuestionsCache !== "undefined" && globalQuestionsCache && globalQuestionsCache.length > 0) ? globalQuestionsCache : getGroupQuestionsSeed());

            // Check if we are updating an existing exam (Edit Mode)
            if (editId) {
                // Merge any newly checked DB questions or manual questions into window.rtEditingQuestions
                const dbSelected = sourceQuestions.filter(q => window.rtSelectedQuestionIds.has(q.id)).map(q => ({
                    id: q.id,
                    source: q.source,
                    topic: q.topic,
                    text: q.text,
                    options: { ...q.options },
                    correctOption: q.correctOption,
                    explanation: q.explanation || "Correct answer confirmed.",
                    status: "unused",
                    marked: false,
                    notes: "",
                    highlightedHtml: ""
                }));
                const existingIdSet = new Set((window.rtEditingQuestions || []).map(q => q.id));
                dbSelected.forEach(q => {
                    if (!existingIdSet.has(q.id)) {
                        window.rtEditingQuestions.push(q);
                    }
                });
                if (window.rtManualQuestions && window.rtManualQuestions.length > 0) {
                    window.rtEditingQuestions.push(...window.rtManualQuestions);
                }

                if (!window.rtEditingQuestions || window.rtEditingQuestions.length === 0) {
                    showToast("No Questions", "Exam must have at least one question.", "danger");
                    return;
                }

                const targetIdx = state.reportTasks.findIndex(t => t.id === editId);
                if (targetIdx !== -1) {
                    const existing = state.reportTasks[targetIdx];
                    const updatedRt = {
                        ...existing,
                        title: title,
                        duration: parseInt(duration),
                        questions: window.rtEditingQuestions,
                        lastUpdated: Date.now()
                    };
                    state.reportTasks[targetIdx] = updatedRt;
                    saveStateToStorage(true);
                    updateReportTaskInCloud(updatedRt);

                    showToast("Mock Exam Updated", `Successfully updated "${title}" with ${updatedRt.questions.length} questions.`, "success");

                    cancelEditReportTaskAdmin();
                    renderAdminReportTasksTab();
                    updateDashboardStats();
                    if (state.activeView === "report-task") {
                        renderReportTaskStudentView();
                    }
                }
                return;
            }

            const dbCount = window.rtSelectedQuestionIds ? window.rtSelectedQuestionIds.size : 0;
            const manualCount = window.rtManualQuestions ? window.rtManualQuestions.length : 0;
            if (dbCount === 0 && manualCount === 0) {
                showToast("No Questions Selected", "Please select at least one database question or add a manual question to build the exam.", "danger");
                return;
            }

            // Collect selected question details from the group's questions seed
            const selectedQs = sourceQuestions.filter(q => window.rtSelectedQuestionIds.has(q.id)).map(q => {
                return {
                    id: q.id,
                    source: q.source,
                    topic: q.topic,
                    text: q.text,
                    options: { ...q.options },
                    correctOption: q.correctOption,
                    explanation: q.explanation || "Correct answer confirmed.",
                    status: "unused",
                    marked: false,
                    notes: "",
                    highlightedHtml: ""
                };
            });

            // Append manually created questions
            if (window.rtManualQuestions && window.rtManualQuestions.length > 0) {
                selectedQs.push(...window.rtManualQuestions);
            }

            const newRt = {
                id: "rt_" + Date.now(),
                title: title,
                duration: parseInt(duration),
                questions: selectedQs,
                dateCreated: new Date().toLocaleDateString()
            };

            state.reportTasks.push(newRt);
            saveStateToStorage();
            
            // Sync report task to Supabase cloud
            saveReportTaskToCloud(newRt);

            showToast("Mock Exam Published", `Successfully created "${title}" with ${selectedQs.length} questions.`, "success");
            
            // Reset state
            form.reset();
            window.rtSelectedQuestionIds = new Set();
            window.rtManualQuestions = [];
            
            // Re-render
            renderAdminReportTasksTab();
            
            // Update student and dashboard widgets
            updateDashboardStats();
            if (state.activeView === "report-task") {
                renderReportTaskStudentView();
            }
        };
    }

    const searchInput = document.getElementById("admin-rt-q-search");
    if (searchInput && !searchInput.dataset.bound) {
        searchInput.dataset.bound = "true";
        searchInput.addEventListener("input", () => {
            renderAdminReportTasksTab();
        });
    }
}

window.deleteReportTaskAdmin = async function(id) {
    if (confirm("Are you sure you want to delete this mock exam?")) {
        const editIdInput = document.getElementById("admin-rt-edit-id");
        if (editIdInput && editIdInput.value === id) {
            cancelEditReportTaskAdmin();
        }
        state.reportTasks = state.reportTasks.filter(rt => rt.id !== id);
        saveStateToStorage();
        
        // Delete mock exam from Supabase cloud
        await deleteReportTaskFromCloud(id);
        
        showToast("Mock Exam Deleted", "The mock exam has been deleted.", "warning");
        renderAdminReportTasksTab();
        updateDashboardStats();
        if (state.activeView === "report-task") {
            renderReportTaskStudentView();
        }
    }
};

window.editReportTaskAdmin = function(rtId) {
    if (!state.reportTasks) return;
    const task = state.reportTasks.find(t => t.id === rtId);
    if (!task) {
        showToast("Task Not Found", "Could not locate this exam record.", "error");
        return;
    }

    const editIdInput = document.getElementById("admin-rt-edit-id");
    const titleInput = document.getElementById("admin-rt-title");
    const durationInput = document.getElementById("admin-rt-duration");
    const headingEl = document.getElementById("admin-rt-form-heading");
    const descEl = document.getElementById("admin-rt-form-desc");
    const editBanner = document.getElementById("admin-rt-edit-banner");
    const badgeTitle = document.getElementById("admin-rt-editing-title-badge");
    const submitText = document.getElementById("admin-rt-submit-text");

    if (editIdInput) editIdInput.value = task.id;
    if (titleInput) titleInput.value = task.title || "";
    if (durationInput) durationInput.value = task.duration || 60;
    if (headingEl) headingEl.innerText = "Edit Timed Mock Exam";
    if (descEl) descEl.innerText = "Modify exam title, time limit, questions, and explanations.";
    if (editBanner) editBanner.classList.remove("hidden");
    if (badgeTitle) badgeTitle.innerText = task.title || task.id;
    if (submitText) submitText.innerText = "Update Mock Exam";

    // Deep clone questions for editing
    window.rtEditingQuestions = JSON.parse(JSON.stringify(task.questions || []));

    // Clear previous draft manual questions & DB selections to avoid mixing
    window.rtManualQuestions = [];
    window.rtSelectedQuestionIds = new Set();
    const manualPreview = document.getElementById("admin-rt-manual-preview-section");
    if (manualPreview) manualPreview.classList.add("hidden");

    renderAdminReportTasksTab();

    // Scroll smoothly to form
    const form = document.getElementById("admin-report-task-form");
    if (form) form.scrollIntoView({ behavior: "smooth", block: "start" });

    showToast("Editing Exam", `Now editing "${task.title}". You can modify its questions below.`, "info");
};

window.cancelEditReportTaskAdmin = function() {
    const editIdInput = document.getElementById("admin-rt-edit-id");
    const titleInput = document.getElementById("admin-rt-title");
    const durationInput = document.getElementById("admin-rt-duration");
    const headingEl = document.getElementById("admin-rt-form-heading");
    const descEl = document.getElementById("admin-rt-form-desc");
    const editBanner = document.getElementById("admin-rt-edit-banner");
    const submitText = document.getElementById("admin-rt-submit-text");
    const qSection = document.getElementById("admin-rt-editing-questions-section");

    if (editIdInput) editIdInput.value = "";
    if (titleInput) titleInput.value = "";
    if (durationInput) durationInput.value = "";
    if (headingEl) headingEl.innerText = "Create Timed Mock Exam";
    if (descEl) descEl.innerText = "Design a custom, timed exam with selected questions.";
    if (editBanner) editBanner.classList.add("hidden");
    if (submitText) submitText.innerText = "Publish Mock Exam";
    if (qSection) qSection.classList.add("hidden");

    window.rtEditingQuestions = [];
    window.rtManualQuestions = [];
    window.rtSelectedQuestionIds = new Set();

    renderAdminReportTasksTab();
    showToast("Edit Cancelled", "Exited edit mode. Returned to new exam creation.", "info");
};

window.openEditRtQuestionModal = function(idx) {
    if (!window.rtEditingQuestions || !window.rtEditingQuestions[idx]) return;
    const q = window.rtEditingQuestions[idx];

    const idxInput = document.getElementById("edit-rt-q-index");
    const textInput = document.getElementById("edit-rt-q-text");
    const optAInput = document.getElementById("edit-rt-q-opt-a");
    const optBInput = document.getElementById("edit-rt-q-opt-b");
    const optCInput = document.getElementById("edit-rt-q-opt-c");
    const optDInput = document.getElementById("edit-rt-q-opt-d");
    const optEInput = document.getElementById("edit-rt-q-opt-e");
    const correctSelect = document.getElementById("edit-rt-q-correct");
    const explInput = document.getElementById("edit-rt-q-explanation");

    if (idxInput) idxInput.value = idx;
    if (textInput) textInput.value = q.text || "";
    
    const opts = q.options || {};
    if (optAInput) optAInput.value = opts.A || "";
    if (optBInput) optBInput.value = opts.B || "";
    if (optCInput) optCInput.value = opts.C || "";
    if (optDInput) optDInput.value = opts.D || "";
    if (optEInput) optEInput.value = opts.E || "";
    
    if (correctSelect) correctSelect.value = q.correctOption || "A";
    if (explInput) explInput.value = q.explanation || "";

    const modal = document.getElementById("modal-edit-rt-question");
    if (modal) modal.classList.remove("hidden");
};

window.closeEditRtQuestionModal = function() {
    const modal = document.getElementById("modal-edit-rt-question");
    if (modal) modal.classList.add("hidden");
};

window.saveEditedRtQuestion = function() {
    const idx = parseInt(document.getElementById("edit-rt-q-index")?.value);
    if (isNaN(idx) || idx < 0 || !window.rtEditingQuestions || !window.rtEditingQuestions[idx]) {
        showToast("Error", "Invalid question target index.", "danger");
        return;
    }

    const text = (document.getElementById("edit-rt-q-text")?.value || "").trim();
    const optA = (document.getElementById("edit-rt-q-opt-a")?.value || "").trim();
    const optB = (document.getElementById("edit-rt-q-opt-b")?.value || "").trim();
    const optC = (document.getElementById("edit-rt-q-opt-c")?.value || "").trim();
    const optD = (document.getElementById("edit-rt-q-opt-d")?.value || "").trim();
    const optE = (document.getElementById("edit-rt-q-opt-e")?.value || "").trim();
    const correctOption = document.getElementById("edit-rt-q-correct")?.value || "A";
    const explanation = (document.getElementById("edit-rt-q-explanation")?.value || "").trim();

    if (!text || !optA || !optB || !optC || !optD) {
        showToast("Missing Fields", "Please provide question text and Options A-D.", "warning");
        return;
    }

    const targetQ = window.rtEditingQuestions[idx];
    targetQ.text = sanitizeHTML(text);
    targetQ.options = {
        A: sanitizeHTML(optA),
        B: sanitizeHTML(optB),
        C: sanitizeHTML(optC),
        D: sanitizeHTML(optD)
    };
    if (optE) targetQ.options.E = sanitizeHTML(optE);
    else delete targetQ.options.E;

    targetQ.correctOption = correctOption;
    targetQ.explanation = sanitizeHTML(explanation) || "Correct answer confirmed.";

    closeEditRtQuestionModal();
    renderAdminReportTasksTab();
    showToast("Question Saved", `Updated Question ${idx + 1} details.`, "success");
};

window.removeQuestionFromEditingTask = function(idx) {
    if (!window.rtEditingQuestions || !window.rtEditingQuestions[idx]) return;
    if (confirm(`Remove Question ${idx + 1} from this exam?`)) {
        window.rtEditingQuestions.splice(idx, 1);
        renderAdminReportTasksTab();
        showToast("Question Removed", `Question was removed from current exam draft.`, "warning");
    }
};

function loadUserSpecificProgress(email) {
    const cleanEmail = normalizeEmail(email);
    const user = state.users.find(u => isSameEmail(u && u.email, cleanEmail));
    if (!user) return;
    user.email = cleanEmail;
    if (state.currentUser && isSameEmail(state.currentUser.email, cleanEmail)) {
        state.currentUser.email = cleanEmail;
    }

    // Load base questions and merge with global template or seed for the active course
    const rawUserQuestions = Array.isArray(user.questions) ? user.questions : [];
    state.questions = mergeQuestionsWithGlobal(rawUserQuestions, globalQuestionsCache, state.activeGroup);

    // Load or initialize tests
    state.tests = Array.isArray(user.tests) ? user.tests : [];

    // Load or initialize notebook notes
    state.notebookNotes = Array.isArray(user.notebookNotes) ? user.notebookNotes : [];

    // Load or initialize flashcards with zero-egress official curriculum caching & SM-2 merge
    const activeCourse = (state.activeGroup || "infection").toLowerCase();
    const officialBase = HawariFlashcardsCacheEngine.getOfficialCardsSync(activeCourse);
    if (activeCourse === "infection" && (!officialBase || !officialBase.some(c => c && c.id === "fc_inf_549"))) {
        HawariFlashcardsCacheEngine.ensureOfficialSeedLoaded("infection").then(() => {
            if (state.currentUser && state.activeView === "flashcards") {
                renderFlashcardsView();
            }
        }).catch(() => {});
    }
    
    // Purge legacy placeholder cards (fc_1 to fc_5)
    const rawUserCards = Array.isArray(user.flashcards) 
        ? user.flashcards.filter(c => c && !["fc_1", "fc_2", "fc_3", "fc_4", "fc_5"].includes(c.id))
        : [];
    
    const userReviewMap = new Map();
    const personalCards = [];
    const deletedPersonalSet = new Set(Array.isArray(user.deletedPersonalFlashcards) ? user.deletedPersonalFlashcards : []);
    rawUserCards.forEach(c => {
        if (!c || !c.id) return;
        if (c.isOfficial === false) {
            if (!deletedPersonalSet.has(c.id)) {
                personalCards.push(c);
            }
        } else {
            userReviewMap.set(c.id, c);
        }
    });

    // Merge student's SM-2 progress into official curriculum cards
    const mergedOfficial = (officialBase || []).map(baseCard => {
        const userProgress = userReviewMap.get(baseCard.id);
        if (userProgress) {
            return normalizeSm2Card({
                ...baseCard,
                repetitions: userProgress.repetitions !== undefined ? userProgress.repetitions : baseCard.repetitions,
                interval: userProgress.interval !== undefined ? userProgress.interval : baseCard.interval,
                easeFactor: userProgress.easeFactor !== undefined ? userProgress.easeFactor : baseCard.easeFactor,
                nextReviewDate: userProgress.nextReviewDate !== undefined ? userProgress.nextReviewDate : baseCard.nextReviewDate,
                lastReviewDate: userProgress.lastReviewDate !== undefined ? userProgress.lastReviewDate : baseCard.lastReviewDate,
                state: userProgress.state || baseCard.state,
                status: userProgress.status || baseCard.status
            });
        }
        return normalizeSm2Card({ ...baseCard });
    });

    state.flashcards = [...mergedOfficial, ...personalCards.map(c => normalizeSm2Card(c))];
    user.flashcards = state.flashcards;

    // Load or initialize report task progress
    if (!user.reportTaskProgress || typeof user.reportTaskProgress !== "object") {
        user.reportTaskProgress = {};
    }

    state.isUserProgressLoaded = true;
}

function initBackupRestoreFlow() {
    const btnExport = document.getElementById("btn-export-backup");
    const btnImport = document.getElementById("btn-import-backup");
    const fileInput = document.getElementById("input-import-backup-file");

    if (btnExport) {
        btnExport.onclick = () => {
            if (!state.currentUser) return;
            
            // Build package object (including reportTaskProgress!)
            const userRecord = state.users.find(u => isSameEmail(u && u.email, state.currentUser.email));
            const packageObj = {
                email: normalizeEmail(state.currentUser.email),
                questions: state.questions,
                tests: state.tests,
                notebookNotes: state.notebookNotes,
                flashcards: state.flashcards,
                reportTaskProgress: (userRecord && userRecord.reportTaskProgress) ? userRecord.reportTaskProgress : {},
                timestamp: Date.now()
            };

            const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(packageObj, null, 2));
            const downloadAnchor = document.createElement('a');
            downloadAnchor.setAttribute("href", dataStr);
            
            const sanitizedEmail = state.currentUser.email.replace(/[^a-z0-9]/gi, '_').toLowerCase();
            downloadAnchor.setAttribute("download", `hawari_progress_${sanitizedEmail}.json`);
            document.body.appendChild(downloadAnchor);
            downloadAnchor.click();
            downloadAnchor.remove();

            showToast("Backup Created", "Your progress backup JSON file has been downloaded successfully.", "success");
        };
    }

    if (btnImport && fileInput) {
        btnImport.onclick = () => {
            fileInput.click();
        };

        fileInput.onchange = (e) => {
            const file = e.target.files[0];
            if (!file) return;

            const reader = new FileReader();
            reader.onload = (event) => {
                try {
                    const parsed = JSON.parse(event.target.result);
                    
                    // Simple verification
                    if (!parsed.email || !Array.isArray(parsed.questions)) {
                        showToast("Invalid Backup File", "This JSON file is not a valid Hawari Course progress backup.", "danger");
                        return;
                    }

                    if (!isSameEmail(parsed.email, state.currentUser.email)) {
                        if (!confirm(`Warning: This backup belongs to another user (${parsed.email}). Do you want to overwrite your progress (${state.currentUser.email}) with their data?`)) {
                            return;
                        }
                    }

                    // Restore
                    state.questions = parsed.questions;
                    state.tests = parsed.tests || [];
                    state.notebookNotes = parsed.notebookNotes || [];
                    state.flashcards = parsed.flashcards || [];
                    const userRec = state.users.find(u => isSameEmail(u && u.email, state.currentUser.email));
                    if (userRec && parsed.reportTaskProgress && typeof parsed.reportTaskProgress === "object") {
                        userRec.reportTaskProgress = parsed.reportTaskProgress;
                    }
                    state.isUserProgressLoaded = true;

                    saveStateToStorage(true);
                    _hasPendingCloudSync = true;
                    showToast("Restore Success", "Your progress and notebook notes have been restored! Syncing to cloud...", "success");

                    flushPendingCloudSync(true).finally(() => {
                        setTimeout(() => {
                            window.location.reload();
                        }, 400);
                    });
                } catch (err) {
                    showToast("Error Parsing File", "Could not parse backup file.", "danger");
                }
            };
            reader.readAsText(file);
        };
    }
}

function renderReportTaskStudentView() {
    initStudentReportTabs();
    const container = document.getElementById("student-report-tasks-container");
    if (!container) return;

    container.innerHTML = "";
    
    // Merge standard report tasks and archived quizzes
    // Only quizzes that the admin explicitly moved to reports
    const archivedQuizzes = state.courseQuizzes.filter(qz => {
        return qz.status === 'moved_to_reports';
    }).map(qz => {
        return {
            id: qz.id,
            title: `[Quiz] ${qz.title}`,
            duration: qz.duration,
            questions: qz.questions,
            isQuizArchive: true
        };
    });

    const publishedTasks = [...state.reportTasks, ...archivedQuizzes];

    if (publishedTasks.length === 0) {
        container.innerHTML = `
            <div class="empty-state" style="grid-column: 1 / -1; padding: 40px; text-align: center; background: var(--bg-secondary); border-radius: 16px; border: 1px solid var(--border-color);">
                <i class="fa-solid fa-file-signature" style="font-size: 3rem; color: var(--text-muted); margin-bottom: 15px;"></i>
                <h3 style="color: var(--text-primary); margin-bottom: 8px;">No active mock exams published</h3>
                <p class="text-muted">Your coordinator has not posted any report tasks or practice quizzes for this track yet.</p>
            </div>
        `;
        return;
    }

    publishedTasks.forEach(rt => {
        let statusHtml = "";
        let scoreHtml = "";
        let buttonHtml = "";
        let progress = null;

        if (rt.isQuizArchive) {
            // Find quiz results (case-insensitive email match!)
            const result = state.quizResults.find(r => r.quiz_id === rt.id && isSameEmail(r && r.email, state.currentUser && state.currentUser.email));
            if (result) {
                const isFailed = result.status === 'failed';
                statusHtml = isFailed
                    ? `<div class="rt-status-indicator rt-status-inprogress" style="background-color: var(--color-danger-soft); color: var(--color-danger);"><i class="fa-solid fa-circle-xmark"></i> Failed (Left Quiz)</div>`
                    : `<div class="rt-status-indicator rt-status-completed"><i class="fa-solid fa-circle-check"></i> Solved (Practice)</div>`;
                
                scoreHtml = `<div class="rt-score-display">${result.score}%</div>`;
                buttonHtml = `
                    <div style="display: flex; gap: 8px; flex-direction: column;">
                        <button class="btn btn-secondary btn-block" onclick="reviewCourseQuizStudent('${rt.id}')">
                            <i class="fa-solid fa-chart-pie"></i> Review Results
                        </button>
                        <button class="btn btn-primary btn-block btn-outline" onclick="retakeCourseQuizStudent('${rt.id}')">
                            <i class="fa-solid fa-rotate-right"></i> Retake Quiz
                        </button>
                    </div>
                `;
            } else {
                statusHtml = `<div class="rt-status-indicator rt-status-unsolved"><i class="fa-regular fa-circle"></i> Unsolved Practice</div>`;
                scoreHtml = `<div style="font-size:0.9rem; color:var(--text-muted); margin: 15px 0;">Archived quiz (Practice)</div>`;
                buttonHtml = `
                    <button class="btn btn-primary btn-block" onclick="startCourseQuizStudent('${rt.id}')">
                        <i class="fa-solid fa-play"></i> Start Practice Quiz
                    </button>
                `;
            }
        } else {
            // Look up current user progress for Mock Exams
            const userRecord = state.users.find(u => isSameEmail(u && u.email, state.currentUser && state.currentUser.email));
            progress = (userRecord && userRecord.reportTaskProgress) ? userRecord.reportTaskProgress[rt.id] : null;

            if (progress) {
                if (progress.completed) {
                    statusHtml = `<div class="rt-status-indicator rt-status-completed"><i class="fa-solid fa-circle-check"></i> Solved</div>`;
                    scoreHtml = `<div class="rt-score-display">${progress.score}%</div>`;
                    buttonHtml = `
                        <div style="display: flex; gap: 8px; flex-direction: column;">
                            <button class="btn btn-secondary btn-block" onclick="reviewReportTaskStudent('${rt.id}')">
                                <i class="fa-solid fa-chart-pie"></i> Review Results
                            </button>
                            <button class="btn btn-primary btn-block btn-outline" onclick="retakeReportTaskStudent('${rt.id}')">
                                <i class="fa-solid fa-rotate-right"></i> Retake Exam
                            </button>
                        </div>
                    `;
                } else {
                    statusHtml = `<div class="rt-status-indicator rt-status-inprogress"><i class="fa-solid fa-circle-play"></i> In Progress</div>`;
                    scoreHtml = `<div style="font-size:0.9rem; color:var(--text-secondary); margin: 15px 0;">Suspended with ${Object.keys(progress.answers || {}).length} answered</div>`;
                    buttonHtml = `
                        <button class="btn btn-primary btn-block" onclick="startReportTaskStudent('${rt.id}')">
                            <i class="fa-solid fa-rotate-right"></i> Resume Mock Exam
                        </button>
                    `;
                }
            } else {
                statusHtml = `<div class="rt-status-indicator rt-status-unsolved"><i class="fa-regular fa-circle"></i> Unsolved</div>`;
                scoreHtml = `<div style="font-size:0.9rem; color:var(--text-muted); margin: 15px 0;">Ready to start</div>`;
                buttonHtml = `
                    <button class="btn btn-primary btn-block" onclick="startReportTaskStudent('${rt.id}')">
                        <i class="fa-solid fa-play"></i> Start Mock Exam
                    </button>
                `;
            }
        }

        const qCount = (rt.questions && Array.isArray(rt.questions)) ? rt.questions.length : (rt.question_ids && Array.isArray(rt.question_ids) ? rt.question_ids.length : 0);
        const isMockExam = !rt.isQuizArchive;
        const savedMode = (progress && progress.mode) || localStorage.getItem(`hawari_rt_mode_${rt.id}`) || "timed";
        const isTimed = savedMode !== "tutor";
        
        let modeSwitchHtml = "";
        if (isMockExam && (!progress || !progress.completed)) {
            modeSwitchHtml = `
                <div class="clay-mode-switch-wrapper">
                    <div class="clay-mode-info">
                        <span class="clay-mode-icon" id="rt-mode-icon-${rt.id}">${isTimed ? '⏱️' : '💡'}</span>
                        <div class="clay-mode-text">
                            <span class="clay-mode-title" id="rt-mode-label-${rt.id}">${isTimed ? 'Timed Mode' : 'Tutor Mode'}</span>
                            <span class="clay-mode-desc" id="rt-mode-desc-${rt.id}">${isTimed ? 'الامتحان بتايمر ووقت محدد' : 'حل تدريبي مع إجابة وشرح فوري'}</span>
                        </div>
                    </div>
                    <label class="clay-3d-switch" title="تبديل الوضع (تايمر / تيوتر)">
                        <input type="checkbox" id="rt-mode-toggle-${rt.id}" ${isTimed ? 'checked' : ''} onchange="window.toggleReportTaskMode('${rt.id}')">
                        <span class="clay-3d-slider"></span>
                    </label>
                </div>
            `;
        }

        const card = document.createElement("div");
        card.className = "report-task-card";
        card.innerHTML = `
            <div>
                ${statusHtml}
                <h3 style="color:var(--text-primary); font-weight:700; font-size:1.2rem; margin-top:8px;">${rt.title}</h3>
                <div class="rt-card-meta">
                    <span class="rt-meta-badge"><i class="fa-regular fa-clock"></i> ${rt.duration} Min</span>
                    <span class="rt-meta-badge"><i class="fa-solid fa-list-check"></i> ${qCount} Questions</span>
                </div>
                ${scoreHtml}
            </div>
            <div style="margin-top: 15px;">
                ${modeSwitchHtml}
                ${buttonHtml}
            </div>
        `;
        container.appendChild(card);
    });
}

window.retakeReportTaskStudent = function(rtId) {
    if (!confirm("Are you sure you want to retake this exam? This will clear your current score and progress for this mock exam.")) return;
    const userRecord = state.users.find(u => isSameEmail(u && u.email, state.currentUser && state.currentUser.email));
    if (userRecord && userRecord.reportTaskProgress) {
        delete userRecord.reportTaskProgress[rtId];
        userRecord.deletedReportTasks = Array.from(new Set([...(userRecord.deletedReportTasks || []), rtId]));
        userRecord._allowEmptyWipeOnce = true;
        saveStateToStorage(true);
        _hasPendingCloudSync = true;
        flushPendingCloudSync(true).catch(() => {});
        showToast("Exam Reset", "You can now start the exam again.", "success");
        renderReportTaskStudentView();
    }
};

window.retakeCourseQuizStudent = async function(quizId) {
    const qz = state.courseQuizzes.find(q => q.id === quizId);
    const isPractice = qz && qz.status === 'moved_to_reports';

    if (!isPractice) {
        showToast("غير مسموح", "لا يمكن إعادة الاختبار كتدريب إلا بعد نقله من قِبل المشرف إلى قسم الريبورتات.", "danger");
        return;
    }

    if (!confirm("هل أنت متأكد من رغبتك في إعادة هذا الاختبار كتدريب؟ سيتم إعادة تهيئة محاولتك الحالية.")) return;
    
    const userEmail = state.currentUser ? normalizeEmail(state.currentUser.email) : "";
    if (userEmail) {
        try {
            localStorage.removeItem(`hawari_quiz_submitted_${quizId}_${userEmail}`);
            localStorage.removeItem(`hawari_quiz_result_${quizId}_${userEmail}`);
            localStorage.removeItem(`hawari_quiz_review_${quizId}_${userEmail}`);
            localStorage.removeItem(`hawari_practice_quiz_draft_${quizId}_${userEmail}`);
        } catch (e) {}
    }

    // Optimistic UI updates: update local state immediately so user sees changes instantly
    state.quizResults = state.quizResults.filter(res => res.quiz_id !== quizId || !isSameEmail(res && res.email, userEmail));
    renderReportTaskStudentView();
    showToast("تم إعادة تهيئة الاختبار", "يمكنك الآن بدء جولة تدريبية جديدة.", "success");

    try {
        const rpcDel = await supabaseRequest("rpc/quiz_results_rpc", {
            method: "POST",
            body: JSON.stringify({
                p_action: "retake_practice",
                p_group: (state.activeGroup || "infection").toLowerCase(),
                p_email: (userEmail || "").trim().toLowerCase(),
                p_quiz_id: quizId
            })
        });
        if (!rpcDel || rpcDel.success !== true) {
            const id = `${quizId}_${userEmail}`;
            await supabaseRequest(`hawari_quiz_results?id=eq.${id}`, {
                method: "DELETE"
            });
        }
        await fetchQuizResults(state.activeGroup, true);
    } catch (e) {
        console.error("Failed to retake course quiz:", e);
    }
};

function initStudentReportTabs() {
    const btnReportTasks = document.getElementById("btn-tab-report-tasks");
    const btnCourseQuizzes = document.getElementById("btn-tab-course-quizzes");
    const subviewReportTasks = document.getElementById("subview-report-tasks");
    const subviewCourseQuizzes = document.getElementById("subview-course-quizzes");

    if (btnReportTasks && btnCourseQuizzes && subviewReportTasks && subviewCourseQuizzes) {
        // Remove existing listener to prevent double binding
        const clone1 = btnReportTasks.cloneNode(true);
        const clone2 = btnCourseQuizzes.cloneNode(true);
        btnReportTasks.parentNode.replaceChild(clone1, btnReportTasks);
        btnCourseQuizzes.parentNode.replaceChild(clone2, btnCourseQuizzes);

        clone1.addEventListener("click", () => {
            clone1.classList.add("active");
            clone2.classList.remove("active");
            subviewReportTasks.classList.remove("hidden");
            subviewCourseQuizzes.classList.add("hidden");
            renderReportTaskStudentView();
        });

        clone2.addEventListener("click", () => {
            clone2.classList.add("active");
            clone1.classList.remove("active");
            subviewCourseQuizzes.classList.remove("hidden");
            subviewReportTasks.classList.add("hidden");
            renderCourseQuizzesStudentView();
        });
    }
}

function renderCourseQuizzesStudentView() {
    const container = document.getElementById("student-course-quizzes-container");
    if (!container) return;

    container.innerHTML = "";
    
    const now = new Date().getTime();
    
    // Filter quizzes: keep in Course Quizzes tab until the admin MANUALLY moves them to reports
    const quizzes = state.courseQuizzes.filter(qz => {
        return qz.status !== 'moved_to_reports';
    });

    if (quizzes.length === 0) {
        container.innerHTML = `
            <div class="empty-state" style="grid-column: 1 / -1; padding: 40px; text-align: center; background: var(--bg-secondary); border-radius: 16px; border: 1px solid var(--border-color);">
                <i class="fa-solid fa-graduation-cap" style="font-size: 3rem; color: var(--text-muted); margin-bottom: 15px;"></i>
                <h3 style="color: var(--text-primary); margin-bottom: 8px;">No active or upcoming quizzes</h3>
                <p class="text-muted">There are no course quizzes currently scheduled.</p>
            </div>
        `;
        return;
    }

    quizzes.forEach(qz => {
        const start = new Date(qz.startTime).getTime();
        const end = new Date(qz.endTime).getTime();
        const userEmail = state.currentUser ? normalizeEmail(state.currentUser.email) : "";
        let result = state.quizResults.find(r => r.quiz_id === qz.id && isSameEmail(r && r.email, userEmail));
        if (!result && userEmail) {
            try {
                const rawStored = localStorage.getItem(`hawari_quiz_result_${qz.id}_${userEmail}`) ||
                    (state.currentUser && localStorage.getItem(`hawari_quiz_result_${qz.id}_${state.currentUser.email}`));
                if (rawStored) {
                    const parsed = JSON.parse(rawStored);
                    if (parsed && typeof parsed.score === "number") {
                        result = parsed;
                        if (!Array.isArray(state.quizResults)) state.quizResults = [];
                        const exIdx = state.quizResults.findIndex(r => r.quiz_id === qz.id && isSameEmail(r && r.email, userEmail));
                        if (exIdx >= 0) state.quizResults[exIdx] = result;
                        else state.quizResults.push(result);
                    }
                }
            } catch (e) {}
        }
        const localSubmitted = userEmail ? localStorage.getItem(`hawari_quiz_submitted_${qz.id}_${userEmail}`) : null;
        if (!result && localSubmitted) {
            result = { status: 'completed', score: 0, isLocalPending: true };
        }

        let statusHtml = "";
        let scoreHtml = "";
        let buttonHtml = "";

        if (result) {
            const isFailed = result.status === 'failed';
            statusHtml = isFailed
                ? `<div class="rt-status-indicator rt-status-inprogress" style="background-color: var(--color-danger-soft); color: var(--color-danger);"><i class="fa-solid fa-circle-xmark"></i> Failed (Left Exam)</div>`
                : `<div class="rt-status-indicator rt-status-completed"><i class="fa-solid fa-circle-check"></i> Submitted</div>`;
            
            const endFormatted = new Date(qz.endTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
            if (now < end) {
                scoreHtml = `
                    <div class="rt-score-display" style="font-size: 0.92rem; color: var(--color-warning); background: var(--color-warning-soft, rgba(245, 158, 11, 0.1)); padding: 8px 12px; border-radius: 8px; border: 1px dashed var(--color-warning); margin: 12px 0; text-align: center;">
                        <i class="fa-solid fa-hourglass-half"></i> قيد التصحيح (تعلن النتيجة في ${endFormatted})
                    </div>
                `;
                buttonHtml = `
                    <button class="btn btn-secondary btn-block" disabled style="cursor: not-allowed; opacity: 0.75;" title="ستتاح المراجعة التفصيلية بعد انتهاء موعد الامتحان لجميع الطلاب في ${endFormatted}">
                        <i class="fa-solid fa-lock"></i> مراجعة الإجابات مغلقة حتى (${endFormatted})
                    </button>
                `;
            } else {
                scoreHtml = `<div class="rt-score-display">${result.isLocalPending ? 'Completed' : (result.score + '%')}</div>`;
                buttonHtml = `
                    <button class="btn btn-secondary btn-block" onclick="reviewCourseQuizStudent('${qz.id}')">
                        <i class="fa-solid fa-chart-pie"></i> مراجعة الإجابات النموذجية
                    </button>
                `;
            }
        } else if (now < start) {
            // Scheduled/Upcoming Quiz
            statusHtml = `<div class="rt-status-indicator rt-status-unsolved" style="background-color: var(--border-color); color: var(--text-muted);"><i class="fa-regular fa-calendar"></i> Upcoming</div>`;
            scoreHtml = `<div style="font-size:0.9rem; color:var(--text-muted); margin: 15px 0;">Opens: ${new Date(qz.startTime).toLocaleString()}</div>`;
            buttonHtml = `
                <button class="btn btn-secondary btn-block" disabled style="cursor: not-allowed; opacity: 0.6;">
                    <i class="fa-solid fa-lock"></i> Not Active Yet (Opens: ${new Date(qz.startTime).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})})
                </button>
            `;
        } else if (now > end) {
            // Expired without student submission
            statusHtml = `<div class="rt-status-indicator rt-status-unsolved" style="background-color: var(--border-color); color: var(--text-muted);"><i class="fa-solid fa-clock-rotate-left"></i> Closed</div>`;
            scoreHtml = `<div style="font-size:0.9rem; color:var(--text-muted); margin: 15px 0;">انتهى موعد الاختبار (${new Date(qz.endTime).toLocaleString()})</div>`;
            buttonHtml = `
                <button class="btn btn-secondary btn-block" disabled style="cursor: not-allowed; opacity: 0.6;">
                    <i class="fa-solid fa-lock"></i> انتهت فترة الاختبار
                </button>
            `;
        } else {
            // Active Quiz
            statusHtml = `<div class="rt-status-indicator rt-status-unsolved" style="background-color: var(--color-success-soft); color: var(--color-success);"><i class="fa-solid fa-play"></i> Active</div>`;
            scoreHtml = `<div style="font-size:0.9rem; color:var(--text-secondary); margin: 15px 0;">Ends: ${new Date(qz.endTime).toLocaleString()}</div>`;
            buttonHtml = `
                <button class="btn btn-primary btn-block" onclick="startCourseQuizStudent('${qz.id}')">
                    <i class="fa-solid fa-pen-nib"></i> Start Strict Quiz
                </button>
            `;
        }

        const card = document.createElement("div");
        card.className = "report-task-card";
        card.innerHTML = `
            <div>
                ${statusHtml}
                <h3 style="color:var(--text-primary); font-weight:700; font-size:1.2rem; margin-top:8px;">${qz.title}</h3>
                <div class="rt-card-meta">
                    <span class="rt-meta-badge"><i class="fa-regular fa-clock"></i> ${qz.duration} Min</span>
                    <span class="rt-meta-badge"><i class="fa-solid fa-list-check"></i> ${qz.questions.length} Questions</span>
                </div>
                ${scoreHtml}
            </div>
            <div style="margin-top: 15px;">
                ${buttonHtml}
            </div>
        `;
        container.appendChild(card);
    });
}

window.toggleReportTaskMode = function(rtId) {
    const toggleEl = document.getElementById(`rt-mode-toggle-${rtId}`);
    if (!toggleEl) return;
    const isTimed = toggleEl.checked;
    const mode = isTimed ? "timed" : "tutor";
    try {
        localStorage.setItem(`hawari_rt_mode_${rtId}`, mode);
    } catch(e) {}

    const iconEl = document.getElementById(`rt-mode-icon-${rtId}`);
    const labelEl = document.getElementById(`rt-mode-label-${rtId}`);
    const descEl = document.getElementById(`rt-mode-desc-${rtId}`);

    if (iconEl) iconEl.innerText = isTimed ? "⏱️" : "💡";
    if (labelEl) labelEl.innerText = isTimed ? "Timed Mode" : "Tutor Mode";
    if (descEl) descEl.innerText = isTimed ? "الامتحان بتايمر ووقت محدد" : "حل تدريبي مع إجابة وشرح فوري";

    const userRecord = state.users.find(u => isSameEmail(u && u.email, state.currentUser && state.currentUser.email));
    if (userRecord && userRecord.reportTaskProgress && userRecord.reportTaskProgress[rtId]) {
        userRecord.reportTaskProgress[rtId].mode = mode;
        saveStateToStorage();
    }
};

window.toggleActiveTestExamMode = function() {
    if (!state.activeTest) return;
    const currentMode = state.activeTest.mode;
    const newMode = currentMode === "timed" ? "tutor" : "timed";
    state.activeTest.mode = newMode;

    if (state.activeTest.isReportTask) {
        const rtId = state.activeTest.rtId || state.activeTest.testId;
        const userRecord = state.users.find(u => isSameEmail(u && u.email, state.currentUser && state.currentUser.email));
        if (userRecord && userRecord.reportTaskProgress && userRecord.reportTaskProgress[rtId]) {
            userRecord.reportTaskProgress[rtId].mode = newMode;
            saveStateToStorage();
        }
        try {
            localStorage.setItem(`hawari_rt_mode_${rtId}`, newMode);
        } catch(e) {}
    }

    const modeBadge = document.getElementById("active-test-mode-lbl");
    const timerWrapper = document.getElementById("test-timer-wrapper");

    if (newMode === "tutor") {
        if (testTimerInterval) {
            clearInterval(testTimerInterval);
            testTimerInterval = null;
        }
        if (timerWrapper) timerWrapper.classList.add("hidden");
        if (modeBadge) {
            modeBadge.innerHTML = `<i class="fa-solid fa-lightbulb"></i> Tutor Mode`;
            modeBadge.style.backgroundColor = "var(--color-success-soft)";
            modeBadge.style.color = "var(--color-success)";
        }
        showToast("Tutor Mode Active", "تم تفعيل وضع التدريب: تظهر الإجابة والتفسير فور اختيارك.", "success");
    } else {
        if (timerWrapper) timerWrapper.classList.remove("hidden");
        if (modeBadge) {
            modeBadge.innerHTML = `<i class="fa-solid fa-stopwatch"></i> Timed Mode`;
            modeBadge.style.backgroundColor = "var(--color-warning-soft)";
            modeBadge.style.color = "var(--color-warning)";
        }
        updateTimerText(state.activeTest.timeRemaining);
        if (testTimerInterval) clearInterval(testTimerInterval);
        testTimerInterval = setInterval(() => {
            state.activeTest.timeRemaining--;
            updateTimerText(state.activeTest.timeRemaining);
            if (state.activeTest.timeRemaining <= 0) {
                clearInterval(testTimerInterval);
                testTimerInterval = null;
                submitActiveTest();
            }
        }, 1000);
        showToast("Timed Mode Active", "تم استئناف التايمر التنازلي.", "warning");
    }

    loadTestQuestion(state.activeTest.currentQuestionIdx);
};

window.startReportTaskStudent = function(rtId) {
    const rt = state.reportTasks.find(t => t.id === rtId);
    if (!rt) return;

    // Look up current user progress
    const userRecord = state.users.find(u => isSameEmail(u && u.email, state.currentUser && state.currentUser.email));
    if (!userRecord) return;
    if (!userRecord.reportTaskProgress) userRecord.reportTaskProgress = {};
    if (Array.isArray(userRecord.deletedReportTasks)) {
        userRecord.deletedReportTasks = userRecord.deletedReportTasks.filter(id => id !== rt.id);
    }
    const progress = userRecord.reportTaskProgress[rt.id];

    // Determine initial mode from UI toggle, saved progress, or preference
    const toggleEl = document.getElementById(`rt-mode-toggle-${rt.id}`);
    let chosenMode = "timed";
    if (toggleEl) {
        chosenMode = toggleEl.checked ? "timed" : "tutor";
    } else {
        const saved = localStorage.getItem(`hawari_rt_mode_${rt.id}`);
        if (saved === "tutor") chosenMode = "tutor";
    }
    if (progress && progress.mode) {
        chosenMode = progress.mode;
    }

    let testObj = {
        id: rt.id,
        name: rt.title,
        mode: chosenMode,
        timeRemaining: rt.duration * 60,
        questionIds: rt.questions.map(q => q.id),
        answers: {},
        flaggedQuestions: []
    };

    if (progress) {
        testObj.answers = { ...progress.answers };
        testObj.flaggedQuestions = [...(progress.flaggedQuestions || [])];
        testObj.timeRemaining = progress.timeRemaining !== undefined ? progress.timeRemaining : rt.duration * 60;
    } else {
        // Initialize user progress record
        userRecord.reportTaskProgress[rt.id] = {
            answers: {},
            flaggedQuestions: [],
            timeRemaining: rt.duration * 60,
            completed: false,
            mode: chosenMode
        };
        saveStateToStorage();
    }

    // Launch active test screen with immutable question snapshot
    state.activeTest = {
        testId: rt.id,
        currentQuestionIdx: 0,
        selectedAnswers: { ...testObj.answers },
        flaggedQuestions: new Set(testObj.flaggedQuestions),
        questionIds: [...testObj.questionIds],
        mode: testObj.mode,
        timeRemaining: testObj.timeRemaining,
        isReportTask: true,
        rtId: rt.id,
        rtQuestions: JSON.parse(JSON.stringify(rt.questions || [])),
        rtDuration: rt.duration,
        reviewData: {}
    };

    // Show Fullscreen modal
    document.getElementById("active-test-overlay").classList.remove("hidden");
    document.body.style.overflow = "hidden"; // Disable background scrolling

    // UI headers
    document.getElementById("active-test-title-lbl").innerText = rt.title;
    const modeBadge = document.getElementById("active-test-mode-lbl");
    const timerWrapper = document.getElementById("test-timer-wrapper");

    modeBadge.classList.add("clickable-mode-badge");
    modeBadge.title = "اضغط للتبديل بين وضع التايمر ووضع التيوتر";
    modeBadge.onclick = () => {
        window.toggleActiveTestExamMode();
    };

    if (state.activeTest.mode === "tutor") {
        modeBadge.innerHTML = `<i class="fa-solid fa-lightbulb"></i> Tutor Mode`;
        modeBadge.style.backgroundColor = "var(--color-success-soft)";
        modeBadge.style.color = "var(--color-success)";
        timerWrapper.classList.add("hidden");
        if (testTimerInterval) {
            clearInterval(testTimerInterval);
            testTimerInterval = null;
        }
    } else {
        modeBadge.innerHTML = `<i class="fa-solid fa-stopwatch"></i> Timed Mode`;
        modeBadge.style.backgroundColor = "var(--color-warning-soft)";
        modeBadge.style.color = "var(--color-warning)";
        timerWrapper.classList.remove("hidden");
        updateTimerText(state.activeTest.timeRemaining);
        
        if (testTimerInterval) clearInterval(testTimerInterval);
        testTimerInterval = setInterval(() => {
            state.activeTest.timeRemaining--;
            updateTimerText(state.activeTest.timeRemaining);
            
            // Save time progress periodically (every 5 seconds) to avoid losing timer state on page reloads
            if (state.activeTest && state.activeTest.timeRemaining % 5 === 0) {
                const currentRecord = state.users.find(u => isSameEmail(u && u.email, state.currentUser && state.currentUser.email));
                if (currentRecord && currentRecord.reportTaskProgress && currentRecord.reportTaskProgress[rt.id]) {
                    currentRecord.reportTaskProgress[rt.id].timeRemaining = state.activeTest.timeRemaining;
                    currentRecord.reportTaskProgress[rt.id].mode = state.activeTest.mode;
                    saveStateToStorage(true);
                }
            }
            
            if (state.activeTest.timeRemaining <= 0) {
                clearInterval(testTimerInterval);
                testTimerInterval = null;
                showToast("Time's Up!", "Your mock exam timer has expired. Submitting automatically.", "warning");
                submitActiveTest();
            }
        }, 1000);
    }

    initTestControls();
    
    // Customize Suspend and Submit buttons for Report Tasks
    document.getElementById("btn-submit-active-test").classList.remove("hidden");
    document.getElementById("btn-suspend-active-test").innerHTML = `Suspend <i class="fa-solid fa-pause"></i>`;
    document.getElementById("btn-suspend-active-test").className = "btn btn-secondary btn-outline";
    document.getElementById("btn-suspend-active-test").onclick = () => {
        suspendActiveTest();
    };

    // Load first question
    loadTestQuestion(0);
};

window.reviewReportTaskStudent = function(rtId) {
    const rt = state.reportTasks.find(t => t.id === rtId);
    if (!rt) return;

    // Look up current user progress
    const userRecord = state.users.find(u => isSameEmail(u && u.email, state.currentUser && state.currentUser.email));
    if (!userRecord || !userRecord.reportTaskProgress) return;
    const progress = userRecord.reportTaskProgress[rt.id];
    if (!progress) return;

    // We open the test overlay in complete mode. Locked questions, answers visible.
    state.activeTest = {
        testId: rt.id,
        currentQuestionIdx: 0,
        selectedAnswers: { ...progress.answers },
        flaggedQuestions: new Set(progress.flaggedQuestions || []),
        questionIds: rt.questions.map(q => q.id),
        mode: "tutor", // Force tutor display (explanations visible)
        timeRemaining: progress.timeRemaining || 0,
        isCompletedReview: true,
        isReportTask: true,
        rtId: rt.id,
        rtQuestions: rt.questions,
        reviewData: progress.reviewData ? { ...progress.reviewData } : {}
    };

    document.getElementById("active-test-overlay").classList.remove("hidden");
    document.body.style.overflow = "hidden";
    
    document.getElementById("active-test-title-lbl").innerText = `${rt.title} (Review)`;
    document.getElementById("active-test-mode-lbl").innerText = "Review Mode";
    document.getElementById("active-test-mode-lbl").style.backgroundColor = "var(--color-success-soft)";
    document.getElementById("active-test-mode-lbl").style.color = "var(--color-success)";

    initTestControls();
    
    // Hide submitting options in review
    document.getElementById("btn-submit-active-test").classList.add("hidden");
    document.getElementById("btn-suspend-active-test").innerHTML = `Exit Review <i class="fa-solid fa-right-from-bracket"></i>`;
    document.getElementById("btn-suspend-active-test").className = "btn btn-secondary";
    
    document.getElementById("btn-suspend-active-test").onclick = () => {
        state.activeTest = null;
        document.getElementById("active-test-overlay").classList.add("hidden");
        document.body.style.overflow = "auto";
        
        // Restore button functions
        document.getElementById("btn-submit-active-test").classList.remove("hidden");
        document.getElementById("btn-suspend-active-test").innerHTML = `Suspend <i class="fa-solid fa-pause"></i>`;
        document.getElementById("btn-suspend-active-test").className = "btn btn-secondary btn-outline";
        
        // Return to report task view
        renderReportTaskStudentView();
    };

    // Load first question
    loadTestQuestion(0);

    // Self-Healing: If reviewData is missing or incomplete for any mock exam questions, trigger background hydration
    const hasAllRtExplanations = progress.reviewData && rt.questions.every(q => progress.reviewData[q.id] && progress.reviewData[q.id].explanation);
    if (!hasAllRtExplanations && typeof hydrateReviewDataOnDemand === "function") {
        hydrateReviewDataOnDemand(state.activeTest);
    }
};

function updateDashboardStats() {
    const solvedEl = document.getElementById("stat-rt-solved");
    const unsolvedEl = document.getElementById("stat-rt-unsolved");
    if (!solvedEl || !unsolvedEl) return;

    if (!state.currentUser) {
        solvedEl.innerText = "0";
        unsolvedEl.innerText = "0";
        return;
    }

    const userRecord = state.users.find(u => isSameEmail(u && u.email, state.currentUser && state.currentUser.email));
    const progressMap = (userRecord && userRecord.reportTaskProgress) ? userRecord.reportTaskProgress : {};
    
    const publishedTasks = state.reportTasks;
    let solvedCount = 0;
    
    publishedTasks.forEach(rt => {
        const prog = progressMap[rt.id];
        if (prog && prog.completed) {
            solvedCount++;
        }
    });

    const unsolvedCount = publishedTasks.length - solvedCount;

    solvedEl.innerText = solvedCount;
    unsolvedEl.innerText = unsolvedCount;
}

// ================= COURSE QUIZ STRICT WORKSPACE & FLOW =================
let quizTimerInterval = null;
let _activeQuizVisibilityHandler = null;

window.startCourseQuizStudent = function(quizId) {
    const qz = state.courseQuizzes.find(q => q.id === quizId);
    if (!qz) return;

    const userEmail = state.currentUser ? normalizeEmail(state.currentUser.email) : "";
    const localSubmitted = userEmail ? localStorage.getItem(`hawari_quiz_submitted_${quizId}_${userEmail}`) : null;
    let result = state.quizResults.find(r => r.quiz_id === quizId && isSameEmail(r && r.email, userEmail));
    if (!result && userEmail) {
        try {
            const rawStored = localStorage.getItem(`hawari_quiz_result_${quizId}_${userEmail}`) ||
                (state.currentUser && localStorage.getItem(`hawari_quiz_result_${quizId}_${state.currentUser.email}`));
            if (rawStored) result = JSON.parse(rawStored);
        } catch (e) {}
    }
    const now = Date.now();
    const isPractice = qz.status === "moved_to_reports";

    if (!isPractice && now > new Date(qz.endTime).getTime()) {
        showToast("انتهت فترة الاختبار", "انتهى الموعد الرسمي للاختبار، لا يمكن بدء الاختبار الآن إلا بعد قيام المشرف بنقله إلى قسم الريبورتات كتدريب.", "warning");
        return;
    }

    if (!isPractice && (result || localSubmitted)) {
        showToast("عفواً - غير مسموح", "لقد أتممت تسليم هذا الاختبار بالفعل! لا يمكن إعادة الدخول أثناء فترة انعقاده الرسمية. يرجى انتظار انتهاء موعد الاختبار بالكامل لرؤية النتيجة والمراجعة.", "warning");
        return;
    }

    if (isPractice) {
        if (!confirm("هل تريد بدء هذا الاختبار كتدريب؟")) return;
    } else {
        if (!confirm("هل أنت مستعد لبدء الاختبار؟ بمجرد البدء، لا يمكنك مغادرة الصفحة أو تحديثها وإلا ستحصل على درجة صفر.")) {
            return;
        }
        localStorage.setItem("active_quiz_session", quizId);
    }

    // Deep immutable sanitized snapshot of exam questions to isolate active exam from background cache updates
    // SECURITY: Strip correctOption and explanation during live exam to prevent DevTools inspection
    const sanitizedQuestions = (qz.questions || []).map(q => ({
        id: q.id,
        text: q.text,
        options: Array.isArray(q.options) ? [...q.options] : (typeof q.options === 'object' ? Object.values(q.options) : []),
        topic: q.topic || "",
        source: q.source || ""
    }));

    // Restore saved practice draft if student accidentally reloaded mid-practice-quiz
    let initialAnswers = {};
    let initialIdx = 0;
    let initialTime = qz.duration * 60;
    if (isPractice && userEmail) {
        try {
            const rawDraft = localStorage.getItem(`hawari_practice_quiz_draft_${qz.id}_${userEmail}`);
            if (rawDraft) {
                const draft = JSON.parse(rawDraft);
                if (draft && draft.answers && typeof draft.answers === "object") {
                    initialAnswers = draft.answers;
                    if (typeof draft.currentQuestionIdx === "number") initialIdx = draft.currentQuestionIdx;
                    if (typeof draft.timeRemaining === "number" && draft.timeRemaining > 0) initialTime = draft.timeRemaining;
                }
            }
        } catch (e) {}
    }

    state.activeQuiz = {
        quizId: qz.id,
        title: qz.title,
        questions: sanitizedQuestions,
        answers: initialAnswers,
        currentQuestionIdx: initialIdx,
        timeRemaining: initialTime,
        isPractice: isPractice,
        startedAt: Date.now()
    };

    const overlay = document.getElementById("active-quiz-overlay");
    overlay.classList.remove("hidden");
    document.body.style.overflow = "hidden";

    const sidebar = document.querySelector(".sidebar");
    if (sidebar) sidebar.classList.add("hidden");
    const appLayout = document.getElementById("app-layout");
    if (appLayout) appLayout.style.gridTemplateColumns = "1fr";

    overlay.oncopy = (e) => e.preventDefault();
    overlay.oncut = (e) => e.preventDefault();
    overlay.oncontextmenu = (e) => e.preventDefault();
    overlay.style.userSelect = "none";
    overlay.style.webkitUserSelect = "none";

    // Dynamic Forensic Watermark Overlay
    let qzWatermark = document.getElementById("quiz-watermark-overlay");
    if (!qzWatermark) {
        qzWatermark = document.createElement("div");
        qzWatermark.id = "quiz-watermark-overlay";
        qzWatermark.style.cssText = "position: absolute; inset: 0; pointer-events: none; z-index: 1; overflow: hidden; display: flex; flex-wrap: wrap; justify-content: space-around; align-items: center; opacity: 0.07; gap: 40px; padding: 20px;";
        overlay.appendChild(qzWatermark);
    }
    const studentTag = userEmail || "HAWARI-EXAM";
    qzWatermark.innerHTML = `
        <div style="transform: rotate(-25deg); font-size: 1.1rem; font-weight: 700; color: var(--text-primary); user-select: none;">${studentTag}</div>
        <div style="transform: rotate(-25deg); font-size: 1.1rem; font-weight: 700; color: var(--text-primary); user-select: none;">HAWARI PLATFORM &bull; ${studentTag}</div>
        <div style="transform: rotate(-25deg); font-size: 1.1rem; font-weight: 700; color: var(--text-primary); user-select: none;">${studentTag}</div>
    `;

    // Strict Mode: Tab visibility listener during live official exam
    if (_activeQuizVisibilityHandler) {
        document.removeEventListener("visibilitychange", _activeQuizVisibilityHandler);
        _activeQuizVisibilityHandler = null;
    }
    if (!isPractice) {
        _activeQuizVisibilityHandler = () => {
            if (document.visibilityState === "hidden" && state.activeQuiz && !state.activeQuiz.isPractice && !isQuizSubmitting) {
                console.warn("[StrictExam] Student left or switched tab during live exam.");
                const qId = state.activeQuiz.quizId;
                const uEmail = state.currentUser ? state.currentUser.email : "";
                if (_activeQuizVisibilityHandler) {
                    document.removeEventListener("visibilitychange", _activeQuizVisibilityHandler);
                    _activeQuizVisibilityHandler = null;
                }
                if (quizTimerInterval) clearInterval(quizTimerInterval);
                state.activeQuiz = null;
                const ov = document.getElementById("active-quiz-overlay");
                if (ov) ov.classList.add("hidden");
                document.body.style.overflow = "auto";
                const sb = document.querySelector(".sidebar");
                if (sb) sb.classList.remove("hidden");
                const lay = document.getElementById("app-layout");
                if (lay) lay.style.gridTemplateColumns = "";
                submitQuizCheatZero(qId, uEmail);
            }
        };
        document.addEventListener("visibilitychange", _activeQuizVisibilityHandler);
    }

    document.getElementById("btn-prev-quiz-q").onclick = () => {
        if (state.activeQuiz.currentQuestionIdx > 0) {
            loadQuizQuestion(state.activeQuiz.currentQuestionIdx - 1);
        }
    };

    document.getElementById("btn-next-quiz-q").onclick = () => {
        if (state.activeQuiz.currentQuestionIdx < state.activeQuiz.questions.length - 1) {
            loadQuizQuestion(state.activeQuiz.currentQuestionIdx + 1);
        }
    };

    const submitBtn = document.getElementById("btn-submit-active-quiz");
    if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.innerHTML = `Submit Exam`;
    }

    document.getElementById("btn-submit-active-quiz").onclick = () => {
        if (confirm("هل أنت متأكد من تسليم الإجابات وإنهاء الاختبار؟")) {
            submitActiveQuiz();
        }
    };

    const timerText = document.getElementById("quiz-timer-text");
    const updateQuizTimer = () => {
        const m = Math.floor(state.activeQuiz.timeRemaining / 60);
        const s = state.activeQuiz.timeRemaining % 60;
        timerText.innerText = `${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
    };
    updateQuizTimer();

    if (quizTimerInterval) clearInterval(quizTimerInterval);
    quizTimerInterval = setInterval(() => {
        state.activeQuiz.timeRemaining--;
        updateQuizTimer();

        if (state.activeQuiz.timeRemaining <= 0) {
            clearInterval(quizTimerInterval);
            showToast("Time's Up", "انتهى الوقت المحدد للاختبار. يتم التسليم تلقائياً.", "warning");
            submitActiveQuiz();
        }
    }, 1000);

    loadQuizQuestion(0);
};

function loadQuizQuestion(idx) {
    if (!state.activeQuiz) return;
    state.activeQuiz.currentQuestionIdx = idx;

    const q = state.activeQuiz.questions[idx];
    const total = state.activeQuiz.questions.length;

    document.getElementById("active-quiz-q-index").innerText = `Question ${idx + 1} of ${total}`;
    document.getElementById("active-quiz-q-body").innerHTML = sanitizeRichHTML(q.text || "");

    const container = document.getElementById("active-quiz-options-container");
    container.innerHTML = "";

    const options = q.options || [];
    options.forEach((optText, optIdx) => {
        const optBtn = document.createElement("button");
        optBtn.className = "choice-btn";
        
        const label = String.fromCharCode(65 + optIdx);
        optBtn.innerHTML = `
            <span class="choice-letter">${label}</span>
            <div class="choice-text">${sanitizeHTML(optText)}</div>
        `;

        if (state.activeQuiz.answers[idx] === optIdx) {
            optBtn.classList.add("selected");
        }

        optBtn.onclick = () => {
            selectQuizOption(idx, optIdx);
        };

        container.appendChild(optBtn);
    });

    const prevBtn = document.getElementById("btn-prev-quiz-q");
    const nextBtn = document.getElementById("btn-next-quiz-q");

    prevBtn.disabled = idx === 0;
    nextBtn.disabled = idx === total - 1;

    renderQuizSidebarGrid();
}

function selectQuizOption(qIdx, optIdx) {
    if (!state.activeQuiz) return;
    state.activeQuiz.answers[qIdx] = optIdx;
    if (state.activeQuiz.isPractice && state.currentUser && state.currentUser.email) {
        try {
            const cleanE = normalizeEmail(state.currentUser.email);
            localStorage.setItem(`hawari_practice_quiz_draft_${state.activeQuiz.quizId}_${cleanE}`, JSON.stringify({
                answers: state.activeQuiz.answers,
                currentQuestionIdx: qIdx,
                timeRemaining: state.activeQuiz.timeRemaining,
                updatedAt: Date.now()
            }));
        } catch (e) {}
    }
    loadQuizQuestion(qIdx);
}

function renderQuizSidebarGrid() {
    const grid = document.getElementById("active-quiz-questions-grid");
    if (!grid || !state.activeQuiz) return;

    grid.innerHTML = "";

    const questions = state.activeQuiz.questions;
    const answers = state.activeQuiz.answers;
    const currentIdx = state.activeQuiz.currentQuestionIdx;
    const isReview = state.activeQuiz.isReview;

    questions.forEach((q, idx) => {
        const btn = document.createElement("button");
        btn.style.cssText = "width: 35px; height: 35px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 0.85rem; font-weight: 600; cursor: pointer; transition: all 0.2s; box-sizing: border-box; outline: none; border: 1.5px solid transparent; margin: auto;";
        btn.innerText = idx + 1;

        const isAnswered = answers[idx] !== undefined;

        if (isReview) {
            const correctAns = parseInt(q.correctOption);
            const userAns = answers[idx];
            
            if (userAns === undefined) {
                btn.style.borderColor = "var(--color-danger)";
                btn.style.color = "var(--color-danger)";
                btn.style.backgroundColor = "transparent";
            } else if (parseInt(userAns) === correctAns) {
                btn.style.backgroundColor = "var(--color-success)";
                btn.style.borderColor = "var(--color-success)";
                btn.style.color = "#ffffff";
            } else {
                btn.style.backgroundColor = "var(--color-danger)";
                btn.style.borderColor = "var(--color-danger)";
                btn.style.color = "#ffffff";
            }
        } else {
            if (isAnswered) {
                btn.style.backgroundColor = "var(--color-success)";
                btn.style.borderColor = "var(--color-success)";
                btn.style.color = "#ffffff";
            } else {
                btn.style.borderColor = "var(--text-muted)";
                btn.style.color = "var(--text-muted)";
                btn.style.backgroundColor = "transparent";
            }
        }

        if (idx === currentIdx) {
            btn.style.borderWidth = "2px";
            btn.style.borderColor = "var(--primary-color)";
            if (!isAnswered && !isReview) {
                btn.style.color = "var(--primary-color)";
                btn.style.backgroundColor = "var(--primary-color-soft)";
            }
        }

        btn.onclick = (e) => {
            e.preventDefault();
            if (isReview) {
                loadQuizQuestionReview(idx);
            } else {
                loadQuizQuestion(idx);
            }
        };

        grid.appendChild(btn);
    });
}

// Inflight submission lock to prevent spike duplicates
let isQuizSubmitting = false;

function resolveQuizOptionIndex(val) {
    if (val === undefined || val === null || val === "") return null;
    if (typeof val === "number") return val;
    const str = String(val).trim();
    if (/^\d+$/.test(str)) {
        return parseInt(str, 10);
    }
    const letter = str.toUpperCase();
    if (letter.length === 1 && letter >= "A" && letter <= "Z") {
        return letter.charCodeAt(0) - 65;
    }
    return null;
}

function resolveQuizOptionLetter(val) {
    if (val === undefined || val === null || val === "") return "";
    const idx = resolveQuizOptionIndex(val);
    if (idx !== null && idx >= 0 && idx < 26) {
        return String.fromCharCode(65 + idx);
    }
    if (typeof val === "string" && val.trim().length === 1) {
        const u = val.trim().toUpperCase();
        if (u >= "A" && u <= "Z") return u;
    }
    return "";
}

function isOptionMatch(opt1, opt2) {
    const l1 = resolveQuizOptionLetter(opt1);
    const l2 = resolveQuizOptionLetter(opt2);
    if (l1 && l2 && l1 === l2) return true;
    const i1 = resolveQuizOptionIndex(opt1);
    const i2 = resolveQuizOptionIndex(opt2);
    if (i1 !== null && i2 !== null && i1 === i2) return true;
    return false;
}

async function submitActiveQuiz() {
    if (!state.activeQuiz) return;
    if (isQuizSubmitting) {
        console.warn("[QuizSubmit] Inflight submission active. Ignoring duplicate trigger.");
        return;
    }

    const qzId = state.activeQuiz.quizId;
    const questions = state.activeQuiz.questions;
    const answers = state.activeQuiz.answers;

    const unansweredCount = questions.filter((q, idx) => answers[idx] === undefined).length;
    if (unansweredCount > 0) {
        showToast("Unanswered Questions", `لديك ${unansweredCount} أسئلة لم تقم بالإجابة عليها. يجب حل جميع الأسئلة قبل التسليم.`, "warning");
        return;
    }

    // Lock submission & update button state
    isQuizSubmitting = true;
    const submitBtn = document.getElementById("btn-submit-active-quiz");
    if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> جاري التسليم...`;
    }

    if (quizTimerInterval) clearInterval(quizTimerInterval);

    // SECURITY: Match against true quiz source questions (which contain correctOption)
    const qz = (state.courseQuizzes || []).find(q => q.id === qzId);
    const sourceQuestions = (_quizGradingTemplates[qzId] && _quizGradingTemplates[qzId].length > 0)
        ? _quizGradingTemplates[qzId]
        : ((qz && qz.questions && qz.questions.length > 0) ? qz.questions : questions);

    let correctCount = 0;
    const reviewData = {};

    sourceQuestions.forEach((q, idx) => {
        const userAns = answers[idx];
        const qKey = q.id || `q_${idx}`;
        const rawCorrect = q.correctOption;
        const isCorr = isOptionMatch(userAns, rawCorrect);
        if (isCorr) {
            correctCount++;
        }
        const entry = {
            questionId: qKey,
            correctOption: resolveQuizOptionLetter(rawCorrect) || rawCorrect || null,
            explanation: q.explanation || "",
            isCorrect: isCorr,
            userAns: resolveQuizOptionLetter(userAns) || userAns || null
        };
        reviewData[qKey] = entry;
        reviewData[idx] = entry;
    });

    let score = sourceQuestions.length > 0 ? Math.round((correctCount / sourceQuestions.length) * 100) : 0;

    // Secure Server-Side RPC grading verification
    try {
        const answersPayload = {};
        sourceQuestions.forEach((q, idx) => {
            if (answers[idx] !== undefined) {
                const optLetter = resolveQuizOptionLetter(answers[idx]);
                answersPayload[q.id || `q_${idx}`] = optLetter;
            }
        });
        const rpcRes = await supabaseRequest("rpc/submit_and_grade_exam", {
            method: "POST",
            body: JSON.stringify({
                p_group: (state.activeGroup || "infection").toLowerCase(),
                p_exam_id: qzId,
                p_answers: answersPayload,
                p_email: state.currentUser ? state.currentUser.email : "",
                p_question_ids: sourceQuestions.map((q, idx) => q.id || `q_${idx}`)
            })
        });
        if (rpcRes && rpcRes.success && typeof rpcRes.correctCount === "number" && rpcRes.totalQuestions === sourceQuestions.length) {
            correctCount = rpcRes.correctCount;
            score = Math.round((correctCount / sourceQuestions.length) * 100);
            if (Array.isArray(rpcRes.results) && rpcRes.results.length > 0) {
                rpcRes.results.forEach((res, idx) => {
                    if (res) {
                        const qKey = res.questionId || (sourceQuestions[idx] ? sourceQuestions[idx].id : `q_${idx}`);
                        const rEntry = {
                            questionId: qKey,
                            correctOption: resolveQuizOptionLetter(res.correctOption) || res.correctOption,
                            explanation: res.explanation,
                            isCorrect: res.isCorrect,
                            userAns: resolveQuizOptionLetter(res.userAns) || res.userAns
                        };
                        reviewData[qKey] = rEntry;
                        reviewData[idx] = rEntry;
                    }
                });
            }
            console.log("[ExamGrading] Server-side verified score and review applied:", score);
        }
    } catch (rpcErr) {
        console.warn("[ExamGrading] RPC server verification fallback:", rpcErr.message);
    }

    const userEmail = state.currentUser ? normalizeEmail(state.currentUser.email) : "";
    const resultObj = {
        id: `${qzId}_${userEmail}`,
        quiz_id: qzId,
        email: userEmail,
        score: score,
        total_questions: sourceQuestions.length,
        answers: answers,
        reviewData: reviewData,
        status: "completed",
        submitted_at: new Date().toISOString()
    };

    // Cache full result object & review data in persistent storage for instant offline / page-reload recovery
    if (userEmail) {
        try {
            localStorage.setItem(`hawari_quiz_result_${qzId}_${userEmail}`, JSON.stringify(resultObj));
            localStorage.setItem(`hawari_quiz_review_${qzId}_${userEmail}`, JSON.stringify(reviewData));
            localStorage.removeItem(`hawari_practice_quiz_draft_${qzId}_${userEmail}`);
        } catch (e) {}
    }

    // Optimistic In-Memory State Update: ensures immediate local availability of result
    if (!Array.isArray(state.quizResults)) state.quizResults = [];
    const exIdx = state.quizResults.findIndex(r => r.quiz_id === qzId && isSameEmail(r && r.email, userEmail));
    if (exIdx >= 0) {
        state.quizResults[exIdx] = { ...resultObj, reviewData };
    } else {
        state.quizResults.push({ ...resultObj, reviewData });
    }

    const isPractice = state.activeQuiz ? state.activeQuiz.isPractice : false;

    try {
        await saveQuizResultToCloud(resultObj);
        
        if (!isPractice) {
            if (userEmail) {
                try {
                    localStorage.setItem(`hawari_quiz_submitted_${qzId}_${userEmail}`, "1");
                } catch (e) {}
            }
            showToast("تم التسليم بنجاح", "تم تسليم إجابتك بنجاح! انتظر ظهور النتيجة ومراجعة الإجابات بعد انتهاء موعد الاختبار بالكامل.", "success");
        } else {
            showToast("Success", `لقد أنهيت الاختبار بنجاح بنسبة ${score}%!`, "success");
        }
        
        if (_activeQuizVisibilityHandler) {
            document.removeEventListener("visibilitychange", _activeQuizVisibilityHandler);
            _activeQuizVisibilityHandler = null;
        }
        localStorage.removeItem("active_quiz_session");
        state.activeQuiz = null;

        document.getElementById("active-quiz-overlay").classList.add("hidden");
        document.body.style.overflow = "auto";

        const sidebar = document.querySelector(".sidebar");
        if (sidebar) sidebar.classList.remove("hidden");
        const appLayout = document.getElementById("app-layout");
        if (appLayout) appLayout.style.gridTemplateColumns = "";

        await fetchQuizResults(state.activeGroup || "infection", true);
        const localRes = (state.quizResults || []).find(r => r.quiz_id === qzId && isSameEmail(r && r.email, userEmail));
        if (localRes) {
            localRes.reviewData = reviewData;
            localRes.score = score;
        } else {
            state.quizResults.push({ ...resultObj, reviewData });
        }

        if (isPractice) {
            renderReportTaskStudentView();
        } else {
            renderCourseQuizzesStudentView();
        }
    } catch (e) {
        console.error("Failed to submit quiz:", e);
        showToast("Error", "فشلت عملية تسليم الاختبار. حاول مرة أخرى.", "danger");
    } finally {
        isQuizSubmitting = false;
        if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.innerHTML = `Submit Exam`;
        }
    }
}

async function submitQuizCheatZero(quizId, email) {
    const quiz = state.courseQuizzes.find(q => q.id === quizId);
    const title = quiz ? quiz.title : "Course Quiz";
    const cleanEmail = normalizeEmail(email || (state.currentUser ? state.currentUser.email : ""));
    const totalQs = (quiz && Array.isArray(quiz.questions)) ? quiz.questions.length : 0;
    const resultObj = {
        id: `${quizId}_${cleanEmail}`,
        quiz_id: quizId,
        email: cleanEmail,
        score: 0,
        total_questions: totalQs,
        answers: {},
        status: "failed",
        submitted_at: new Date().toISOString()
    };
    
    if (_activeQuizVisibilityHandler) {
        document.removeEventListener("visibilitychange", _activeQuizVisibilityHandler);
        _activeQuizVisibilityHandler = null;
    }
    localStorage.removeItem("active_quiz_session");
    if (cleanEmail) {
        try {
            localStorage.setItem(`hawari_quiz_submitted_${quizId}_${cleanEmail}`, "1");
            localStorage.setItem(`hawari_quiz_result_${quizId}_${cleanEmail}`, JSON.stringify(resultObj));
        } catch (e) {}
    }

    if (!Array.isArray(state.quizResults)) state.quizResults = [];
    const czIdx = state.quizResults.findIndex(r => r.quiz_id === quizId && isSameEmail(r && r.email, cleanEmail));
    if (czIdx >= 0) state.quizResults[czIdx] = resultObj;
    else state.quizResults.push(resultObj);
    
    try {
        await saveQuizResultToCloud(resultObj);
        showToast("Strict Exam Violation", `لقد حصلت على درجة صفر في اختبار "${title}" لمغادرتك الصفحة.`, "danger");
        await fetchQuizResults(state.activeGroup || "infection", true);
        triggerViewRefresh();
    } catch (e) {
        console.error("Failed to submit cheat zero:", e);
    }
}

window.reviewCourseQuizStudent = async function(quizId) {
    const qz = state.courseQuizzes.find(q => q.id === quizId);
    if (!qz) return;

    const now = new Date().getTime();
    const end = new Date(qz.endTime).getTime();
    if (qz.status !== 'moved_to_reports' && !qz.isPractice && now < end && state.currentUser && state.currentUser.role !== 'admin') {
        const endFormatted = new Date(qz.endTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        showToast("مراجعة الاختبار مغلقة", `عفواً، مراجعة الأسئلة والإجابات النموذجية ستتاح بعد انتهاء وقت الاختبار للجميع في الساعة ${endFormatted}`, "warning");
        return;
    }

    const userEmail = state.currentUser ? normalizeEmail(state.currentUser.email) : "";
    let result = (state.quizResults || []).find(r => r.quiz_id === quizId && isSameEmail(r && r.email, userEmail));
    if (!result && userEmail) {
        try {
            const rawStored = localStorage.getItem(`hawari_quiz_result_${quizId}_${userEmail}`) ||
                (state.currentUser && localStorage.getItem(`hawari_quiz_result_${quizId}_${state.currentUser.email}`));
            if (rawStored) {
                const parsed = JSON.parse(rawStored);
                if (parsed) {
                    result = parsed;
                    if (!Array.isArray(state.quizResults)) state.quizResults = [];
                    const exIdx = state.quizResults.findIndex(r => r.quiz_id === quizId && isSameEmail(r && r.email, userEmail));
                    if (exIdx >= 0) state.quizResults[exIdx] = result;
                    else state.quizResults.push(result);
                }
            }
        } catch (e) {}
    }

    if (!result && userEmail) {
        try {
            await fetchQuizResults(state.activeGroup || "infection", true);
            result = (state.quizResults || []).find(r => r.quiz_id === quizId && isSameEmail(r && r.email, userEmail));
        } catch (e) {}
    }

    if (!result) {
        showToast("تنبيه", "جاري استرداد بيانات إجاباتك، يرجى الانتظار ثوانٍ والمحاولة مجدداً.", "info");
        return;
    }

    // On-demand lazy fetch for answers if omitted in summary results query
    if (result && (!result.answers || Object.keys(result.answers).length === 0) && result.id) {
        try {
            const isAdm = isUserAdmin(state.currentUser);
            const curEmail = (userEmail || "").trim().toLowerCase();
            const ansRpc = await supabaseRequest("rpc/quiz_results_rpc", {
                method: "POST",
                body: JSON.stringify({
                    p_action: "get_answers",
                    p_email: curEmail,
                    p_result_id: result.id,
                    p_admin_email: isAdm ? curEmail : "",
                    p_admin_hash: (isAdm && state.currentUser && state.currentUser.password) ? state.currentUser.password : ""
                })
            });
            if (ansRpc && ansRpc.success && ansRpc.answers) {
                result.answers = ansRpc.answers;
            } else {
                const single = await supabaseRequest(`hawari_quiz_results?id=eq.${encodeURIComponent(result.id)}&select=answers`);
                if (single && single[0] && single[0].answers) {
                    result.answers = single[0].answers;
                }
            }
        } catch (e) {}
    }

    let cachedReview = result.reviewData || null;
    if (!cachedReview && userEmail) {
        try {
            const raw = localStorage.getItem(`hawari_quiz_review_${quizId}_${userEmail}`);
            if (raw) cachedReview = JSON.parse(raw);
        } catch (e) {}
    }

    state.activeQuiz = {
        quizId: qz.id,
        title: qz.title,
        questions: qz.questions,
        answers: result.answers || {},
        reviewData: cachedReview || null,
        currentQuestionIdx: 0,
        isPractice: (qz.status === 'moved_to_reports' || qz.isPractice),
        isReview: true
    };

    const overlay = document.getElementById("active-quiz-overlay");
    overlay.classList.remove("hidden");
    document.body.style.overflow = "hidden";

    document.getElementById("quiz-timer-text").innerText = "Review";
    document.getElementById("btn-submit-active-quiz").onclick = () => {
        exitQuizReview();
    };
    document.getElementById("btn-submit-active-quiz").innerHTML = `Exit Review <i class="fa-solid fa-right-from-bracket"></i>`;
    document.getElementById("btn-submit-active-quiz").className = "btn btn-secondary";

    document.getElementById("btn-prev-quiz-q").onclick = () => {
        if (state.activeQuiz.currentQuestionIdx > 0) {
            loadQuizQuestionReview(state.activeQuiz.currentQuestionIdx - 1);
        }
    };

    document.getElementById("btn-next-quiz-q").onclick = () => {
        if (state.activeQuiz.currentQuestionIdx < state.activeQuiz.questions.length - 1) {
            loadQuizQuestionReview(state.activeQuiz.currentQuestionIdx + 1);
        }
    };

    loadQuizQuestionReview(0);
};

async function hydrateQuizReviewDataOnDemand(activeQuizObj) {
    if (!activeQuizObj || !activeQuizObj.isReview) return;
    if (activeQuizObj._isFetchingReview) return;
    activeQuizObj._isFetchingReview = true;

    try {
        const group = (state.activeGroup || "infection").toLowerCase();
        const userEmail = (state.currentUser && state.currentUser.email) ? state.currentUser.email : "";
        const quizId = activeQuizObj.quizId;
        const answers = activeQuizObj.answers || {};
        const questions = activeQuizObj.questions || [];

        // 1. Check if admin source quiz in memory has correct answers and explanations
        const sourceQz = (state.courseQuizzes || []).find(q => q.id === quizId);
        if (sourceQz && Array.isArray(sourceQz.questions) && sourceQz.questions.some(q => q.correctOption !== undefined)) {
            if (!activeQuizObj.reviewData) activeQuizObj.reviewData = {};
            sourceQz.questions.forEach((q, idx) => {
                const qKey = q.id || `q_${idx}`;
                const entry = {
                    questionId: qKey,
                    correctOption: q.correctOption,
                    explanation: q.explanation || "",
                    userAns: answers[idx]
                };
                activeQuizObj.reviewData[qKey] = entry;
                activeQuizObj.reviewData[idx] = entry;
            });
        }

        // 2. Fetch authoritative evaluation from secure server RPC
        const submissionAnswers = {};
        questions.forEach((q, idx) => {
            const qKey = q.id || `q_${idx}`;
            const userVal = answers[idx];
            if (userVal !== undefined && userVal !== null) {
                const optLetter = typeof userVal === "number" ? String.fromCharCode(65 + userVal) : String(userVal);
                submissionAnswers[qKey] = optLetter;
            }
        });

        const gradeRes = await supabaseRequest("rpc/submit_and_grade_exam", {
            method: "POST",
            body: JSON.stringify({
                p_group: group,
                p_exam_id: quizId,
                p_answers: submissionAnswers,
                p_email: userEmail,
                p_question_ids: questions.map((q, idx) => q.id || `q_${idx}`)
            })
        });

        if (gradeRes && Array.isArray(gradeRes.results) && gradeRes.results.length > 0) {
            if (!activeQuizObj.reviewData) activeQuizObj.reviewData = {};
            gradeRes.results.forEach((res, idx) => {
                if (res) {
                    const qKey = res.questionId || (questions[idx] ? questions[idx].id : `q_${idx}`);
                    const entry = {
                        questionId: qKey,
                        correctOption: res.correctOption,
                        explanation: res.explanation,
                        isCorrect: res.isCorrect,
                        userAns: res.userAns
                    };
                    activeQuizObj.reviewData[qKey] = entry;
                    activeQuizObj.reviewData[idx] = entry;
                }
            });
        }

        // 3. Persist to state.quizResults and localStorage
        const cleanUserEmail = normalizeEmail(userEmail);
        const targetRes = (state.quizResults || []).find(r => r.quiz_id === quizId && isSameEmail(r && r.email, cleanUserEmail));
        if (targetRes && activeQuizObj.reviewData) {
            targetRes.reviewData = {
                ...(targetRes.reviewData || {}),
                ...activeQuizObj.reviewData
            };
        }
        if (cleanUserEmail && activeQuizObj.reviewData) {
            try {
                localStorage.setItem(`hawari_quiz_review_${quizId}_${cleanUserEmail}`, JSON.stringify(activeQuizObj.reviewData));
            } catch (e) {}
        }

        // 4. Re-render currently viewed review question if still active
        if (state.activeQuiz && state.activeQuiz.quizId === quizId && state.activeQuiz.isReview) {
            loadQuizQuestionReview(state.activeQuiz.currentQuestionIdx);
        }
    } catch (err) {
        console.warn("[QuizReview] On-demand hydration completed with fallback:", err.message);
    } finally {
        if (activeQuizObj) {
            activeQuizObj._isFetchingReview = false;
            activeQuizObj._reviewHydrated = true;
        }
    }
}

function loadQuizQuestionReview(idx) {
    if (!state.activeQuiz) return;
    state.activeQuiz.currentQuestionIdx = idx;

    const q = state.activeQuiz.questions[idx];
    const total = state.activeQuiz.questions.length;
    const qKey = q.id || `q_${idx}`;

    document.getElementById("active-quiz-q-index").innerText = `Question ${idx + 1} of ${total}`;
    document.getElementById("active-quiz-q-body").innerHTML = sanitizeRichHTML(q.text || "");

    const container = document.getElementById("active-quiz-options-container");
    container.innerHTML = "";

    const userAns = state.activeQuiz.answers[idx];

    // Authoritative review data lookup
    const reviewInfo = (state.activeQuiz.reviewData && (state.activeQuiz.reviewData[qKey] || state.activeQuiz.reviewData[idx]))
        ? (state.activeQuiz.reviewData[qKey] || state.activeQuiz.reviewData[idx])
        : null;

    const rawCorrect = (reviewInfo && reviewInfo.correctOption !== undefined && reviewInfo.correctOption !== null)
        ? reviewInfo.correctOption
        : q.correctOption;

    const correctAnsIdx = resolveQuizOptionIndex(rawCorrect);
    const userAnsIdx = resolveQuizOptionIndex(userAns);

    const effectiveExplanation = (reviewInfo && reviewInfo.explanation)
        ? reviewInfo.explanation
        : (q.explanation || "");

    const options = q.options || [];
    options.forEach((optText, optIdx) => {
        const optBtn = document.createElement("button");
        optBtn.className = "choice-btn";
        
        const label = String.fromCharCode(65 + optIdx);
        optBtn.innerHTML = `
            <span class="choice-letter">${label}</span>
            <div class="choice-text">${sanitizeHTML(optText)}</div>
        `;

        if (correctAnsIdx !== null && optIdx === correctAnsIdx) {
            optBtn.classList.add("correct-choice");
        } else if (userAnsIdx !== null && optIdx === userAnsIdx && userAnsIdx !== correctAnsIdx) {
            optBtn.classList.add("incorrect-choice");
        }

        container.appendChild(optBtn);
    });

    let expPanel = document.getElementById("active-quiz-explanation");
    if (!expPanel) {
        expPanel = document.createElement("div");
        expPanel.id = "active-quiz-explanation";
        expPanel.className = "question-explanation-panel";
        expPanel.style.marginTop = "25px";
        document.querySelector("#active-quiz-overlay .active-question-card").appendChild(expPanel);
    }
    
    expPanel.innerHTML = `
        <div class="explanation-header">
            <i class="fa-solid fa-circle-info"></i> Explanation
        </div>
        <div class="explanation-body">
            ${sanitizeRichHTML(effectiveExplanation || "جاري جلب التفسير النموذجي...")}
        </div>
    `;

    // Self-healing trigger if missing explanation or correct answer
    if ((!effectiveExplanation || correctAnsIdx === null) && !state.activeQuiz._isFetchingReview && !state.activeQuiz._reviewHydrated && typeof hydrateQuizReviewDataOnDemand === "function") {
        hydrateQuizReviewDataOnDemand(state.activeQuiz);
    }

    const prevBtn = document.getElementById("btn-prev-quiz-q");
    const nextBtn = document.getElementById("btn-next-quiz-q");

    prevBtn.disabled = idx === 0;
    nextBtn.disabled = idx === total - 1;

    renderQuizSidebarGrid();
}

function exitQuizReview() {
    const wasPractice = state.activeQuiz ? state.activeQuiz.isPractice : false;
    state.activeQuiz = null;
    document.getElementById("active-quiz-overlay").classList.add("hidden");
    document.body.style.overflow = "auto";
    
    const submitBtn = document.getElementById("btn-submit-active-quiz");
    if (submitBtn) {
        submitBtn.innerHTML = `Submit Exam <i class="fa-solid fa-paper-plane"></i>`;
        submitBtn.className = "btn btn-danger";
    }

    const expPanel = document.getElementById("active-quiz-explanation");
    if (expPanel) expPanel.remove();

    if (wasPractice) {
        renderReportTaskStudentView();
    } else {
        renderCourseQuizzesStudentView();
    }
}

// ================= ADMIN: COURSE QUIZZES & LEADERBOARD =================
let tempQuizQuestions = [];

function renderAdminQuizzesTab() {
    const quizListContainer = document.getElementById("admin-quizzes-list");
    if (!quizListContainer) return;

    quizListContainer.innerHTML = "";

    if (state.courseQuizzes.length === 0) {
        quizListContainer.innerHTML = `
            <div class="empty-state" style="padding: 20px; text-align: center; color: var(--text-muted); width: 100%;">
                <i class="fa-solid fa-graduation-cap" style="font-size: 2rem; margin-bottom: 10px;"></i>
                <p>No course quizzes created yet.</p>
            </div>
        `;
    } else {
        state.courseQuizzes.forEach(qz => {
            const start = new Date(qz.startTime).toLocaleString();
            const end = new Date(qz.endTime).toLocaleString();
            const now = new Date().getTime();
            const endTimeMs = new Date(qz.endTime).getTime();
            
            let statusLabel = "";
            let actionBtn = "";

            if (qz.status === "moved_to_reports") {
                statusLabel = `<span class="badge badge-secondary" style="background-color: var(--text-muted); color: #fff; padding: 2px 6px; border-radius: 4px;">In Reports (Practice)</span>`;
                actionBtn = `<button class="btn btn-secondary btn-sm" disabled style="padding: 4px 8px; font-size: 0.8rem;"><i class="fa-solid fa-circle-check"></i> In Reports</button>`;
            } else if (now > endTimeMs) {
                statusLabel = `<span class="badge badge-warning" style="background-color: var(--color-warning, #f59e0b); color: #fff; padding: 2px 6px; border-radius: 4px;">Ended (In Quizzes)</span>`;
                actionBtn = `<button class="btn btn-warning btn-sm" onclick="moveQuizToReports('${qz.id}')" style="padding: 4px 8px; font-size: 0.8rem;"><i class="fa-solid fa-file-export"></i> Move to Reports</button>`;
            } else {
                statusLabel = `<span class="badge badge-success" style="background-color: var(--color-success); color: #fff; padding: 2px 6px; border-radius: 4px;">Active</span>`;
                actionBtn = `<button class="btn btn-warning btn-sm" onclick="moveQuizToReports('${qz.id}')" style="padding: 4px 8px; font-size: 0.8rem;"><i class="fa-solid fa-file-export"></i> Move to Reports</button>`;
            }

            const row = document.createElement("div");
            row.className = "quiz-admin-card";
            row.style.cssText = "background: var(--bg-secondary); border: 1px solid var(--border-color); padding: 15px; border-radius: 12px; margin-bottom: 12px; display: flex; justify-content: space-between; align-items: center; gap: 15px; flex-wrap: wrap; width: 100%; box-sizing: border-box;";
            row.innerHTML = `
                <div>
                    <h4 style="margin: 0 0 5px 0; color: var(--text-primary);">${sanitizeHTML(qz.title)}</h4>
                    <div style="font-size: 0.85rem; color: var(--text-muted); display: flex; gap: 15px; flex-wrap: wrap;">
                        <span><i class="fa-regular fa-clock"></i> ${qz.duration} Min</span>
                        <span><i class="fa-solid fa-list-check"></i> ${qz.questions.length} Qs</span>
                        <span><i class="fa-regular fa-calendar-days"></i> ${start} - ${end}</span>
                        ${statusLabel}
                    </div>
                </div>
                <div style="display: flex; gap: 8px;">
                    ${actionBtn}
                    <button class="btn btn-primary btn-sm" onclick="viewQuizLeaderboard('${qz.id}')" style="padding: 4px 8px; font-size: 0.8rem;"><i class="fa-solid fa-chart-column"></i> Leaderboard</button>
                    <button class="btn btn-danger btn-sm" onclick="deleteCourseQuiz('${qz.id}')" style="padding: 4px 8px; font-size: 0.8rem;"><i class="fa-solid fa-trash-can"></i> Delete</button>
                </div>
            `;
            quizListContainer.appendChild(row);
        });
    }

    populateQuizLeaderboardFilter();
    renderQuizLeaderboard();

    // Bind Add Question button click
    const addQBtn = document.getElementById("btn-admin-quiz-add-q");
    if (addQBtn && !addQBtn.dataset.bound) {
        addQBtn.dataset.bound = "true";
        addQBtn.onclick = (e) => {
            e.preventDefault();
            addTempQuestionToQuiz();
        };
    }

    // Bind Form submit button
    const quizForm = document.getElementById("admin-quiz-form");
    if (quizForm && !quizForm.dataset.bound) {
        quizForm.dataset.bound = "true";
        quizForm.onsubmit = (e) => {
            e.preventDefault();
            publishCourseQuiz();
        };
    }

    // Bind Leaderboard dropdown selection change
    const leaderboardSelect = document.getElementById("admin-quiz-select-dropdown");
    if (leaderboardSelect && !leaderboardSelect.dataset.bound) {
        leaderboardSelect.dataset.bound = "true";
        leaderboardSelect.onchange = () => {
            renderQuizLeaderboard();
        };
    }
}

window.moveQuizToReports = async function(quizId) {
    const qz = state.courseQuizzes.find(q => q.id === quizId);
    if (!qz) return;
    if (!confirm(`Are you sure you want to move "${qz.title}" to reports immediately? This will end the active strict window.`)) return;

    try {
        let movedOk = false;
        const rpcRes = await callAdminContentRpc("quiz_move_to_reports", { id: quizId });
        if (rpcRes && rpcRes.success === true) {
            movedOk = true;
        } else if (!rpcRes || rpcRes.isNetworkError || rpcRes.status === 404) {
            const patchRes = await supabaseRequest(`hawari_course_quizzes?id=eq.${encodeURIComponent(quizId)}`, {
                method: "PATCH",
                headers: { "Prefer": "return=representation" },
                body: JSON.stringify({ status: "moved_to_reports", updated_at: new Date().toISOString() })
            });
            movedOk = Array.isArray(patchRes) && patchRes.length > 0;
        }
        if (!movedOk) {
            throw new Error((rpcRes && rpcRes.error) || "Unauthorized or quiz not updated on server");
        }
        qz.status = "moved_to_reports";
        const group = (state.activeGroup || "infection").toLowerCase();
        if (window.HawariExamCacheMemory[group]) {
            delete window.HawariExamCacheMemory[group];
        }
        try {
            localStorage.removeItem(`hawari_cached_quizzes_${group}`);
            localStorage.removeItem(`hawari_cached_quizzes_meta_${group}`);
            localStorage.removeItem(`hawari_cached_quizzes_checked_${group}`);
            localStorage.removeItem(`hawari_quiz_grading_templates_${group}`);
        } catch (e) {}

        showToast("Quiz Moved", "Quiz has been successfully transferred to practice report tasks.", "success");
        renderAdminQuizzesTab();
    } catch (e) {
        console.error("Failed to move quiz to reports:", e);
        showToast("Error", "فشل نقل الاختبار في السيرفر. تأكد من صلاحيات المشرف وحاول مرة أخرى.", "danger");
    }
};

window.deleteCourseQuiz = async function(quizId) {
    if (!confirm("Are you sure you want to delete this course quiz? This cannot be undone.")) return;
    
    state.courseQuizzes = state.courseQuizzes.filter(q => q.id !== quizId);
    state.quizResults = state.quizResults.filter(r => r.quiz_id !== quizId);

    try {
        const deletedViaRpc = await deleteCourseQuizFromCloud(quizId);
        if (!deletedViaRpc) {
            await supabaseRequest(`hawari_quiz_results?quiz_id=eq.${quizId}`, {
                method: "DELETE"
            });
        }
        showToast("Deleted", "Course quiz and all associated results deleted.", "success");
        renderAdminQuizzesTab();
    } catch (e) {
        console.error("Failed to delete quiz:", e);
    }
};

window.viewQuizLeaderboard = async function(quizId) {
    const select = document.getElementById("admin-quiz-select-dropdown");
    if (select) {
        select.value = quizId;
        renderQuizLeaderboard();
        try {
            await fetchQuizResults(state.activeGroup, true);
            renderQuizLeaderboard();
        } catch (e) {}
    }
};

function populateQuizLeaderboardFilter() {
    const select = document.getElementById("admin-quiz-select-dropdown");
    if (!select) return;

    const currentVal = select.value;
    select.innerHTML = '<option value="">-- Choose Quiz --</option>';

    state.courseQuizzes.forEach(qz => {
        const opt = document.createElement("option");
        opt.value = qz.id;
        opt.innerText = qz.title;
        select.appendChild(opt);
    });

    if (currentVal && state.courseQuizzes.some(q => q.id === currentVal)) {
        select.value = currentVal;
    }
}

function renderQuizLeaderboard() {
    const container = document.getElementById("admin-quiz-leaderboard-tbody");
    if (!container) return;

    container.innerHTML = "";
    
    const select = document.getElementById("admin-quiz-select-dropdown");
    const quizId = select ? select.value : "";

    if (!quizId) {
        container.innerHTML = `
            <tr>
                <td colspan="4" style="text-align: center; color: var(--text-muted); padding: 20px;">
                    Select a quiz above to view submissions
                </td>
            </tr>
        `;
        return;
    }

    const filteredResults = state.quizResults.filter(r => r.quiz_id === quizId);

    if (filteredResults.length === 0) {
        container.innerHTML = `
            <tr>
                <td colspan="4" style="text-align: center; color: var(--text-muted); padding: 20px;">
                    No student submissions found for this quiz.
                </td>
            </tr>
        `;
        return;
    }

    filteredResults.sort((a, b) => b.score - a.score || new Date(a.submitted_at) - new Date(b.submitted_at));

    filteredResults.forEach((res, index) => {
        const row = document.createElement("tr");
        const statusBadge = res.status === "failed"
            ? `<span class="badge badge-danger" style="background-color: var(--color-danger); color: #fff; padding: 2px 6px; border-radius: 4px;">Failed (Left Exam)</span>`
            : `<span class="badge badge-success" style="background-color: var(--color-success); color: #fff; padding: 2px 6px; border-radius: 4px;">Completed</span>`;

        row.innerHTML = `
            <td style="padding: 10px; color: var(--text-primary);">${sanitizeHTML(res.email)}</td>
            <td style="padding: 10px; color: var(--text-secondary);">${new Date(res.submitted_at).toLocaleString()}</td>
            <td style="padding: 10px; font-weight: 600; color: var(--text-primary);">${res.score}%</td>
            <td style="padding: 10px;">${statusBadge}</td>
        `;
        container.appendChild(row);
    });
}

window.addTempQuestionToQuiz = function() {
    const textVal = document.getElementById("admin-quiz-q-text").value.trim();
    const optA = document.getElementById("admin-quiz-q-a").value.trim();
    const optB = document.getElementById("admin-quiz-q-b").value.trim();
    const optC = document.getElementById("admin-quiz-q-c").value.trim();
    const optD = document.getElementById("admin-quiz-q-d").value.trim();
    const correct = document.getElementById("admin-quiz-q-correct").value;
    const explanation = document.getElementById("admin-quiz-q-exp").value.trim();

    if (!textVal || !optA || !optB || !optC || !optD) {
        showToast("Missing Fields", "Please fill in the question text and all options A-D.", "warning");
        return;
    }

    const qObj = {
        id: `qz_q_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
        text: textVal,
        options: [optA, optB, optC, optD],
        correctOption: resolveQuizOptionLetter(correct) || "A",
        explanation: explanation
    };

    tempQuizQuestions.push(qObj);
    updateTempQuestionsList();

    document.getElementById("admin-quiz-q-text").value = "";
    document.getElementById("admin-quiz-q-a").value = "";
    document.getElementById("admin-quiz-q-b").value = "";
    document.getElementById("admin-quiz-q-c").value = "";
    document.getElementById("admin-quiz-q-d").value = "";
    document.getElementById("admin-quiz-q-correct").value = "0";
    document.getElementById("admin-quiz-q-exp").value = "";

    showToast("Question Added", "Question successfully added to the quiz template.", "success");
};

function updateTempQuestionsList() {
    const container = document.getElementById("admin-quiz-questions-preview-list");
    const countBadge = document.getElementById("admin-quiz-questions-count");
    const previewSection = document.getElementById("admin-quiz-questions-preview-section");

    if (countBadge) {
        countBadge.innerText = tempQuizQuestions.length;
    }

    if (previewSection) {
        if (tempQuizQuestions.length > 0) {
            previewSection.classList.remove("hidden");
        } else {
            previewSection.classList.add("hidden");
        }
    }

    if (!container) return;
    container.innerHTML = "";

    tempQuizQuestions.forEach((q, idx) => {
        const item = document.createElement("div");
        item.style.cssText = "background: var(--bg-primary); border: 1px solid var(--border-color); border-radius: 8px; padding: 10px; display: flex; justify-content: space-between; align-items: flex-start; gap: 10px;";
        item.innerHTML = `
            <div style="font-size: 0.85rem; max-width: 80%; color: var(--text-primary);">
                <strong>Q${idx + 1}:</strong> ${sanitizeHTML(q.text.substring(0, 100))}${q.text.length > 100 ? "..." : ""}
            </div>
            <button class="btn btn-danger btn-sm" type="button" style="padding: 2px 6px; font-size: 0.75rem;" onclick="removeTempQuestion(${idx})">Remove</button>
        `;
        container.appendChild(item);
    });
}

window.removeTempQuestion = function(idx) {
    tempQuizQuestions.splice(idx, 1);
    updateTempQuestionsList();
};

window.publishCourseQuiz = async function() {
    const title = document.getElementById("admin-quiz-title").value.trim();
    const duration = parseInt(document.getElementById("admin-quiz-duration").value);
    const start = document.getElementById("admin-quiz-start").value;
    const end = document.getElementById("admin-quiz-end").value;

    if (!title || isNaN(duration) || !start || !end) {
        showToast("Missing Fields", "Please complete all quiz metadata fields (Title, Duration, Start/End times).", "warning");
        return;
    }

    if (tempQuizQuestions.length === 0) {
        showToast("No Questions", "Please add at least one question to the quiz.", "warning");
        return;
    }

    const quizObj = {
        id: `qz_${Date.now()}`,
        title: title,
        duration: duration,
        startTime: new Date(start).toISOString(),
        endTime: new Date(end).toISOString(),
        questions: tempQuizQuestions,
        status: "active"
    };

    state.courseQuizzes.push(quizObj);
    _quizGradingTemplates[quizObj.id] = tempQuizQuestions;
    await saveCourseQuizToCloud(quizObj);

    showToast("Quiz Published", `Course quiz "${title}" has been successfully published.`, "success");
    
    document.getElementById("admin-quiz-form").reset();
    tempQuizQuestions = [];
    updateTempQuestionsList();
    
    renderAdminQuizzesTab();
}

// ================= VIDEO PORTAL IMPLEMENTATION =================
let vpState = {
    currentUser: null,       // { email, role: 'admin'|'instructor'|'assistant'|'student', course_id }
    courses: [],             // hawari_video_courses
    activeCourse: null,      // active course object in workspace
    videos: [],              // videos of active course
    shorts: [],              // short videos of active course
    subscriptions: [],       // subscription links of active course
    requests: [],            // subscription requests of active course
    activeTab: 'videos',     // active tab: 'videos'|'shorts'|'subs'|'settings'
    activeSubTab: 'links',   // active subtab: 'links'|'requests'
    studentPlaylistTab: 'videos' // 'videos'|'shorts'
};

const DB_LOCAL_KEYS = {
    COURSES: 'hawari_vp_courses',
    CONTENT: 'hawari_vp_content',
    SUBSCRIPTIONS: 'hawari_vp_subscriptions',
    REQUESTS: 'hawari_vp_requests',
    SECTIONS: 'hawari_vp_sections'
};

function getLocalData(key) {
    const val = localStorage.getItem(key);
    return val ? JSON.parse(val) : [];
}

function saveLocalData(key, data) {
    localStorage.setItem(key, JSON.stringify(data));
}

function getVpLocalKey(table) {
    if (table.includes("courses")) return DB_LOCAL_KEYS.COURSES;
    if (table.includes("content")) return DB_LOCAL_KEYS.CONTENT;
    if (table.includes("subscriptions")) return DB_LOCAL_KEYS.SUBSCRIPTIONS;
    if (table.includes("sections")) return DB_LOCAL_KEYS.SECTIONS;
    return DB_LOCAL_KEYS.REQUESTS;
}

// Database query helpers with local emulated storage fallbacks
async function dbGet(table, queryParams = "") {
    try {
        const records = await supabaseRequest(`${table}${queryParams ? "?" + queryParams : ""}`);
        if (records !== null) return records;
    } catch (e) {
        console.warn(`Supabase DB query to ${table} failed, reading local fallback.`, e);
    }
    const localKey = getVpLocalKey(table);
    let localData = getLocalData(localKey);
    if (queryParams) {
        const parts = queryParams.split("&");
        parts.forEach(part => {
            const eqIdx = part.indexOf("=eq.");
            if (eqIdx >= 0) {
                const key = part.substring(0, eqIdx);
                const val = part.substring(eqIdx + 4);
                localData = localData.filter(row => String(row[key]) === String(val));
            }
        });
    }
    return localData;
}

async function dbPost(table, payload) {
    let success = false;
    try {
        const records = await supabaseRequest(table, {
            method: "POST",
            headers: { "Prefer": "resolution=merge-duplicates" },
            body: JSON.stringify(payload)
        });
        if (records !== null) success = true;
    } catch (e) {
        console.warn(`Supabase DB post to ${table} failed, writing local fallback.`, e);
    }
    const localKey = getVpLocalKey(table);
    let localData = getLocalData(localKey);
    let idx = -1;
    if (table === "hawari_video_requests" && payload.email && payload.course_id) {
        idx = localData.findIndex(row => isSameEmail(row && row.email, payload.email) && String(row.course_id) === String(payload.course_id));
    } else {
        const idKey = payload.id ? 'id' : (payload.email ? 'email' : null);
        if (idKey) {
            idx = localData.findIndex(row => String(row[idKey]) === String(payload[idKey]));
        }
    }
    if (idx >= 0) {
        localData[idx] = payload;
    } else {
        localData.push(payload);
    }
    saveLocalData(localKey, localData);
    return success;
}

async function dbDelete(table, idQuery) {
    let success = false;
    try {
        const res = await supabaseRequest(`${table}?${idQuery}`, {
            method: "DELETE"
        });
        if (res !== null) success = true;
    } catch (e) {
        console.warn(`Supabase DB delete on ${table} failed, deleting local fallback.`, e);
    }
    const localKey = getVpLocalKey(table);
    let localData = getLocalData(localKey);
    const parts = idQuery.split("&");
    const conditions = [];
    parts.forEach(part => {
        const eqIdx = part.indexOf("=eq.");
        if (eqIdx >= 0) {
            conditions.push({
                key: part.substring(0, eqIdx),
                val: part.substring(eqIdx + 4)
            });
        }
    });
    if (conditions.length > 0) {
        localData = localData.filter(row => {
            const allMatch = conditions.every(cond => String(row[cond.key]) === String(cond.val));
            return !allMatch;
        });
    }
    saveLocalData(localKey, localData);
    return success;
}

// Router hook dispatcher for Video Portal hashes
window.handleVideoPortalRouting = async function(hash) {
    const selectorPage = document.getElementById("course-selector-page");
    if (selectorPage) selectorPage.classList.add("hidden");
    const landingPage = document.getElementById("landing-page");
    if (landingPage) landingPage.classList.add("hidden");
    const authOverlay = document.getElementById("auth-overlay");
    if (authOverlay) authOverlay.classList.add("hidden");
    const appLayout = document.getElementById("app-layout");
    if (appLayout) appLayout.classList.add("hidden");
    const activeQuizOverlay = document.getElementById("active-quiz-overlay");
    if (activeQuizOverlay) activeQuizOverlay.classList.add("hidden");

    const vpView = document.getElementById("video-portal-view");
    vpView.classList.remove("hidden");
    if (typeof window !== "undefined" && window.scrollTo) window.scrollTo(0, 0);

    // Clear sub-panels
    document.getElementById("vp-auth-panel").classList.add("hidden");
    document.getElementById("vp-subscribe-panel").classList.add("hidden");
    document.getElementById("vp-admin-panel").classList.add("hidden");
    document.getElementById("vp-instructor-workspace").classList.add("hidden");
    document.getElementById("vp-student-workspace").classList.add("hidden");

    if (hash.startsWith("video-subscribe")) {
        const courseId = hash.includes("course_id=") ? hash.split("course_id=")[1] : "";
        if (!courseId) {
            showToast("Invalid URL", "Course ID is missing.", "danger");
            window.location.hash = "#video-portal";
            return;
        }



        let courses = await supabaseRequest("rpc/vp_get_public_courses_rpc", {
            method: "POST",
            body: JSON.stringify({ p_course_id: courseId })
        });
        if (!Array.isArray(courses)) {
            courses = await dbGet("hawari_video_courses", `id=eq.${courseId}`);
        }
        if (!Array.isArray(courses) || courses.length === 0) {
            showToast("Course Deleted", "The course associated with this link is deleted.", "danger");
            window.location.hash = "#video-portal";
            return;
        }

        // Hide main header to keep registration link isolated
        const header = document.getElementById("vp-header");
        if (header) header.style.display = "none";

        // Show subscription registration form
        document.getElementById("vp-sub-course-title").innerText = `Subscribe to: ${courses[0].name}`;
        document.getElementById("vp-sub-price-tag").innerText = "Fill out details to request subscription access";
        document.getElementById("vp-subscribe-panel").classList.remove("hidden");
        
        // Save targeted parameter in registration dataset
        document.getElementById("vp-subscribe-form").dataset.courseId = courseId;

    } else if (hash === "video-portal" || hash === "videos") {
        // Restore header visibility
        const header = document.getElementById("vp-header");
        if (header) header.style.display = "flex";

        if (!vpState.currentUser) {
            document.getElementById("vp-auth-panel").classList.remove("hidden");
            document.getElementById("vp-user-display").innerText = "";
        } else {
            document.getElementById("vp-user-display").innerText = `User: ${vpState.currentUser.email}`;
            if (vpState.currentUser.role === "admin") {
                document.getElementById("vp-admin-panel").classList.remove("hidden");
                renderVpAdminPanel();
            } else if (vpState.currentUser.role === "instructor" || vpState.currentUser.role === "assistant") {
                document.getElementById("vp-instructor-workspace").classList.remove("hidden");
                renderVpInstructorWorkspace();
            } else if (vpState.currentUser.role === "student") {
                document.getElementById("vp-student-workspace").classList.remove("hidden");
                renderVpStudentWorkspace();
            }
        }
    }
};

window.initVideoPortal = function() {
    const bindEvent = (id, event, fn) => {
        const el = document.getElementById(id);
        if (el) el[event] = fn;
    };

    // 1. Exit Portal handler
    bindEvent("btn-vp-exit", "onclick", () => {
        // Log out portal user and redirect to landing page
        vpState.currentUser = null;
        vpState.activeCourse = null;
        stopWatermark();
        stopSessionValidityCheck();
        const player = document.getElementById("vp-main-video-player");
        if (player) player.pause();

        const portalView = document.getElementById("video-portal-view");
        if (portalView) portalView.classList.add("hidden");
        window.location.hash = "";
        const selectorPage = document.getElementById("course-selector-page");
        if (selectorPage) selectorPage.classList.remove("hidden");
    });

    // 1b. Student Course Switcher click handler
    const userDisplay = document.getElementById("vp-user-display");
    if (userDisplay) {
        userDisplay.style.cursor = "pointer";
        userDisplay.title = "Click to switch courses";
        userDisplay.onclick = async () => {
            if (!vpState.currentUser || vpState.currentUser.role !== "student") return;

            // Fetch all approved requests + course metadata via SECURITY DEFINER RPC (RLS-safe)
            let list = await supabaseRequest("rpc/vp_student_session_rpc", {
                method: "POST",
                body: JSON.stringify({ p_email: vpState.currentUser.email })
            });
            let courses = null;
            if (!Array.isArray(list)) {
                list = await dbGet("hawari_video_requests", `email=eq.${vpState.currentUser.email}&status=eq.approved`);
                courses = await dbGet("hawari_video_courses");
            }
            if (!Array.isArray(list) || list.length <= 1) {
                showToast("No Other Courses", "You are not registered in any other approved courses.", "info");
                return;
            }
            
            const modal = document.getElementById("vp-student-course-modal");
            const listContainer = document.getElementById("vp-student-modal-courses-list");
            listContainer.innerHTML = "";

            list.forEach(req => {
                const course = Array.isArray(courses)
                    ? courses.find(c => c.id === req.course_id)
                    : (req.course_id ? { id: req.course_id, name: req.course_name || req.course_id, start_date: req.start_date, end_date: req.end_date } : null);
                if (!course) return;

                const btn = document.createElement("button");
                btn.className = "btn btn-block btn-secondary";
                btn.style.cssText = "display: flex; align-items: center; justify-content: space-between; padding: 12px 16px; font-size: 0.9rem; font-weight: 600; border-radius: 12px; margin-bottom: 8px; border: 1px solid var(--border-color); text-align: left; width: 100%; box-sizing: border-box;";
                
                const isActive = course.id === vpState.activeCourse.id;
                if (isActive) {
                    btn.classList.add("btn-primary");
                    btn.classList.remove("btn-secondary");
                    btn.style.borderColor = "var(--primary-color)";
                }

                btn.innerHTML = `
                    <span><i class="fa-solid fa-graduation-cap" style="margin-right: 8px;"></i> ${course.name}</span>
                    ${isActive ? '<span class="badge badge-active" style="font-size: 0.7rem; padding: 2px 6px;">Active</span>' : '<i class="fa-solid fa-chevron-right"></i>'}
                `;

                btn.onclick = async () => {
                    if (isActive) {
                        modal.classList.add("hidden");
                        return;
                    }

                    // Check Course dates before switching
                    const now = Date.now();
                    if (course.start_date && new Date(course.start_date).getTime() > now) {
                        showToast("Course Not Started", `This course begins on: ${course.start_date}.`, "warning");
                        return;
                    }
                    if (course.end_date && new Date(course.end_date).getTime() < now) {
                        showToast("Course Expired", "The access period for this course has ended.", "danger");
                        return;
                    }

                    // Check Device fingerprint for target course
                    let localToken = "";
                    if (window.AndroidBridge && typeof window.AndroidBridge.getDeviceToken === "function") {
                        localToken = window.AndroidBridge.getDeviceToken();
                    } else {
                        localToken = localStorage.getItem(`vp_device_${course.id}`);
                        if (!localToken) {
                            localToken = "dev_" + Math.random().toString(36).substring(2) + Date.now();
                            localStorage.setItem(`vp_device_${course.id}`, localToken);
                        }
                    }

                    if (req.device_token && req.device_token !== localToken) {
                        showToast("Device Mismatch", "Only 1 device is allowed. This account is registered on another device for this course.", "danger");
                        return;
                    }

                    if (!req.device_token) {
                        req.device_token = localToken;
                        const bindRes = await supabaseRequest("rpc/vp_student_session_rpc", {
                            method: "POST",
                            body: JSON.stringify({
                                p_email: vpState.currentUser.email,
                                p_course_id: course.id,
                                p_device_token: localToken,
                                p_bind_device: true
                            })
                        });
                        if (!bindRes || bindRes.exists === false) {
                            await dbPost("hawari_video_requests", req);
                        }
                    }

                    // Perform the switch
                    vpState.activeCourse = course;
                    vpState.currentUser.course_id = course.id;
                    vpState.currentUser.student_code = req.student_code;
                    vpState.currentUser.id = req.id;

                    showToast("Switched Course", `Now playing: ${course.name}`, "success");
                    modal.classList.add("hidden");
                    
                    // Re-render student workspace
                    renderVpStudentWorkspace();
                };

                listContainer.appendChild(btn);
            });

            modal.classList.remove("hidden");
        };
    }

    // 2. Auth Flow handler
    document.getElementById("btn-vp-login-submit").onclick = async () => {
        const email = document.getElementById("vp-auth-email").value.trim().toLowerCase();
        const password = document.getElementById("vp-auth-password").value;

        if (!email || !password) {
            showToast("Required Fields", "Please enter both email and password.", "warning");
            return;
        }

        // A. Admin / Instructor Check (supports direct #video-portal entry from /)
        const hashedInputPassword = sha256Sync(password);
        let existingUser = (state.users || []).find(u => u.email && u.email.toLowerCase() === email);
        if (existingUser && (existingUser.role === "admin" || existingUser.role === "instructor")) {
            let authed = false;
            if (existingUser.password && hashedInputPassword === existingUser.password) {
                authed = true;
                if (!(await getValidSupabaseAccessToken())) {
                    await loginToSupabaseAuth(email, password, false).catch(() => {});
                }
            } else {
                const session = await loginToSupabaseAuth(email, password);
                if (session && session.access_token) authed = true;
            }
            if (authed) {
                vpState.currentUser = { email, role: "admin" };
                showToast("Welcome Admin", "Logged in to Video Portal Administrator dashboard.", "success");
                window.location.hash = "#video-portal";
                window.handleVideoPortalRouting("video-portal");
                return;
            }
        } else {
            try {
                const admCheck = await supabaseRequest("rpc/verify_student_credentials", {
                    method: "POST",
                    body: JSON.stringify({ p_email: email, p_password_hash: hashedInputPassword, p_group: "infection" })
                });
                if (admCheck && admCheck.success && (admCheck.role === "admin" || admCheck.role === "instructor")) {
                    if (!(await getValidSupabaseAccessToken())) {
                        await loginToSupabaseAuth(email, password, false).catch(() => {});
                    }
                    vpState.currentUser = { email, role: "admin" };
                    showToast("Welcome Admin", "Logged in to Video Portal Administrator dashboard.", "success");
                    window.location.hash = "#video-portal";
                    window.handleVideoPortalRouting("video-portal");
                    return;
                }
            } catch (admErr) {}
        }

        // B & C. Server-Side Video Portal Authentication (Instructor / Assistant / Student)
        const deviceMap = {};
        try {
            for (let i = 0; i < localStorage.length; i++) {
                const k = localStorage.key(i);
                if (k && k.startsWith("vp_device_") && k !== "vp_device_default") {
                    const cid = k.slice("vp_device_".length);
                    const val = localStorage.getItem(k);
                    if (cid && val) deviceMap[cid] = val;
                }
            }
        } catch (e) {}

        let defaultToken = "";
        if (window.AndroidBridge && typeof window.AndroidBridge.getDeviceToken === "function") {
            defaultToken = window.AndroidBridge.getDeviceToken();
        } else {
            defaultToken = localStorage.getItem("vp_device_default") || "";
            if (!defaultToken) {
                defaultToken = "dev_" + Math.random().toString(36).substring(2) + Date.now();
                localStorage.setItem("vp_device_default", defaultToken);
            }
        }

        try {
            const authRes = await supabaseRequest("rpc/vp_authenticate_rpc", {
                method: "POST",
                body: JSON.stringify({
                    p_email: email,
                    p_password: password,
                    p_password_hash: hashedInputPassword,
                    p_device_token: defaultToken,
                    p_device_map: deviceMap
                })
            });

            if (authRes && authRes.success) {
                if (authRes.role === "instructor") {
                    vpState.currentUser = { email, role: "instructor", course_id: authRes.course.id };
                    vpState.activeCourse = authRes.course;
                    showToast("Welcome Instructor", `Logged in to manage ${authRes.course.name}.`, "success");
                    window.location.hash = "#video-portal";
                    window.handleVideoPortalRouting("video-portal");
                    return;
                }
                if (authRes.role === "assistant") {
                    vpState.currentUser = { email, role: "assistant", course_id: authRes.course.id };
                    vpState.activeCourse = authRes.course;
                    showToast("Welcome Assistant", `Logged in to assist in managing ${authRes.course.name}.`, "success");
                    window.location.hash = "#video-portal";
                    window.handleVideoPortalRouting("video-portal");
                    return;
                }
                if (authRes.role === "student" && authRes.user && authRes.course) {
                    const boundToken = authRes.bound_device_token || defaultToken;
                    if (boundToken && authRes.course.id) {
                        localStorage.setItem(`vp_device_${authRes.course.id}`, boundToken);
                    }
                    vpState.currentUser = {
                        email,
                        role: "student",
                        course_id: authRes.course.id,
                        name: authRes.user.name,
                        student_code: authRes.user.student_code,
                        phone: authRes.user.phone,
                        id: authRes.user.id
                    };
                    vpState.activeCourse = authRes.course;
                    showToast("Welcome Student", `Logged in to ${authRes.course.name}.`, "success");
                    window.location.hash = "#video-portal";
                    window.handleVideoPortalRouting("video-portal");
                    return;
                }
            } else if (authRes && authRes.error && authRes.code !== "invalid") {
                const toastType = (authRes.code === "pending" || authRes.code === "not_started") ? "warning" : "danger";
                const toastTitle = authRes.code === "blocked" ? "Blocked Account"
                    : authRes.code === "pending" ? "Pending Approval"
                    : authRes.code === "not_started" ? "Course Not Started"
                    : authRes.code === "expired" ? "Course Expired"
                    : authRes.code === "device_mismatch" ? "Device Mismatch"
                    : "Login Notice";
                showToast(toastTitle, authRes.error, toastType);
                return;
            }
        } catch (vpAuthErr) {
            console.warn("[VideoPortal] Auth RPC warning:", vpAuthErr);
        }

        showToast("Invalid Credentials", "Incorrect email or password.", "danger");
    };

    // 3. Subscription registration form submit handler
    bindEvent("vp-subscribe-form", "onsubmit", async (e) => {
        e.preventDefault();
        const form = e.target;
        const name = document.getElementById("vp-sub-name").value.trim();
        const email = document.getElementById("vp-sub-email").value.trim().toLowerCase();
        const phone = document.getElementById("vp-sub-phone").value.trim();
        const code = document.getElementById("vp-sub-code").value.trim();
        const password = document.getElementById("vp-sub-password").value;

        if (!email.endsWith("@gmail.com")) {
            showToast("Gmail Only", "Registration is restricted to Gmail accounts only.", "warning");
            return;
        }

        // Submit registration via Zero-Trust server RPC
        const subRes = await supabaseRequest("rpc/vp_submit_request_rpc", {
            method: "POST",
            body: JSON.stringify({
                p_course_id: form.dataset.courseId,
                p_name: name,
                p_email: email,
                p_phone: phone,
                p_student_code: code || "",
                p_password_hash: sha256Sync(password)
            })
        });
        if (!subRes || subRes.success === false) {
            if (subRes && subRes.code === "already_approved") {
                showToast("Already Approved", subRes.error, "warning");
            } else {
                showToast("Error", (subRes && subRes.error) || "Could not submit registration request.", "danger");
            }
            return;
        }
        showToast("Success", subRes.updated ? "Registration details updated. Waiting for admin approval." : "Registration submitted. Waiting for admin approval.", "success");
        
        // Show success block with option to register another student
        const subPanel = document.getElementById("vp-subscribe-panel");
        if (subPanel) {
            subPanel.innerHTML = `
                <div style="text-align: center; padding: 40px 20px;">
                    <div style="width: 70px; height: 70px; border-radius: 50%; background: rgba(16, 185, 129, 0.1); display: inline-flex; align-items: center; justify-content: center; margin-bottom: 20px;">
                        <i class="fa-solid fa-circle-check" style="font-size: 2.2rem; color: var(--color-success);"></i>
                    </div>
                    <h3 style="font-size: 1.4rem; font-weight: 700; color: var(--color-success);">Submission Successful</h3>
                    <p style="font-size: 0.9rem; color: var(--text-secondary); margin-top: 10px; line-height: 1.5; margin-bottom: 20px;">
                        Your subscription request has been received. You will be able to access the lectures once the instructor approves your request.
                    </p>
                    <button class="btn btn-primary" onclick="window.location.reload();" style="padding: 8px 16px; border-radius: 8px;">
                        Register Another Student
                    </button>
                </div>
            `;
        }
    });

    // 4. Admin Course Form submission handler
    bindEvent("vp-admin-course-form", "onsubmit", async (e) => {
        e.preventDefault();
        const name = document.getElementById("vp-course-name").value.trim();
        const start = document.getElementById("vp-course-start-date").value;
        const end = document.getElementById("vp-course-end-date").value;
        const instEmail = document.getElementById("vp-course-instructor").value.trim().toLowerCase();
        const instPass = document.getElementById("vp-course-password").value;

        const hashVpPass = (p) => {
            const s = cleanPasswordInput(String(p || "")).trim();
            if (!s) return "";
            return /^[0-9a-f]{64}$/i.test(s) ? s.toLowerCase() : sha256Sync(s);
        };
        const payload = {
            id: `c_${Date.now()}`,
            name: name,
            start_date: start,
            end_date: end,
            instructor_email: instEmail,
            instructor_password: hashVpPass(instPass),
            assistant_email: "",
            assistant_password: ""
        };

        await dbPost("hawari_video_courses", payload);
        showToast("Course Created", `Track "${name}" has been successfully added.`, "success");
        e.target.reset();
        const createBox = document.getElementById("vp-admin-create-course-box");
        if (createBox) createBox.classList.add("hidden");
        renderVpAdminPanel();
    });

    bindEvent("btn-vp-show-add-course", "onclick", () => {
        const box = document.getElementById("vp-admin-create-course-box");
        if (box) box.classList.toggle("hidden");
    });
    bindEvent("btn-vp-cancel-add-course", "onclick", () => {
        const box = document.getElementById("vp-admin-create-course-box");
        if (box) box.classList.add("hidden");
    });

    // 5. Workspace Sidebar view navigation
    const wsNavs = ['videos', 'shorts', 'subs', 'settings', 'admin'];
    wsNavs.forEach(tab => {
        const el = document.getElementById(`vp-nav-${tab}`);
        if (el) {
            el.onclick = (e) => {
                e.preventDefault();
                wsNavs.forEach(t => {
                    const navLink = document.getElementById(`vp-nav-${t}`);
                    if (navLink) navLink.classList.remove("active");
                    const pane = document.getElementById(`vp-pane-${t}`);
                    if (pane) pane.classList.add("hidden");
                });
                el.classList.add("active");
                const targetPane = document.getElementById(`vp-pane-${tab}`);
                if (targetPane) targetPane.classList.remove("hidden");
                vpState.activeTab = tab;
                if (tab === "admin") {
                    renderVpAdminControlPanel();
                }
            };
        }
    });

    // Copy Registration Link button
    bindEvent("btn-copy-course-reg-url", "onclick", () => {
        const urlInput = document.getElementById("vp-course-reg-url-display");
        if (urlInput) {
            urlInput.select();
            urlInput.setSelectionRange(0, 99999);
            navigator.clipboard.writeText(urlInput.value);
            showToast("Copied!", "Registration link copied to clipboard.", "success");
        }
    });

    // Admin Control Expiration Bounds Form
    bindEvent("vp-course-bounds-form", "onsubmit", async (e) => {
        e.preventDefault();
        const start = document.getElementById("vp-edit-start-date").value;
        const end = document.getElementById("vp-edit-end-date").value;

        if (!vpState.activeCourse) return;

        const payload = {
            ...vpState.activeCourse,
            start_date: start,
            end_date: end
        };

        await dbPost("hawari_video_courses", payload);
        vpState.activeCourse = payload;
        showToast("Boundaries Updated", "Course start and expiration dates saved successfully.", "success");
        renderVpAdminControlPanel();
    });

    // Admin Control Course Users Credentials Form
    bindEvent("vp-course-users-form", "onsubmit", async (e) => {
        e.preventDefault();
        const instEmail = document.getElementById("vp-edit-inst-email").value.trim().toLowerCase();
        const instPass = document.getElementById("vp-edit-inst-pass").value;
        const asstEmail = document.getElementById("vp-edit-asst-email").value.trim().toLowerCase();
        const asstPass = document.getElementById("vp-edit-asst-pass").value;

        if (!vpState.activeCourse) return;

        const hashVpPass = (p) => {
            const s = cleanPasswordInput(String(p || "")).trim();
            if (!s) return "";
            return /^[0-9a-f]{64}$/i.test(s) ? s.toLowerCase() : sha256Sync(s);
        };
        const payload = {
            ...vpState.activeCourse,
            instructor_email: instEmail,
            instructor_password: instPass.trim() ? hashVpPass(instPass) : (vpState.activeCourse.instructor_password || ""),
            assistant_email: asstEmail,
            assistant_password: asstPass.trim() ? hashVpPass(asstPass) : (vpState.activeCourse.assistant_password || "")
        };

        await dbPost("hawari_video_courses", payload);
        vpState.activeCourse = payload;
        showToast("Credentials Updated", "Course manager (instructor & assistant) accounts updated.", "success");
        renderVpAdminControlPanel();
    });

    // 6. Subscriptions Tabs (Generate Link / Requests) navigation
    bindEvent("btn-vp-subtab-links", "onclick", () => {
        const btnLinks = document.getElementById("btn-vp-subtab-links");
        const btnReqs = document.getElementById("btn-vp-subtab-requests");
        const paneLinks = document.getElementById("vp-subpane-links");
        const paneReqs = document.getElementById("vp-subpane-requests");
        if (btnLinks) {
            btnLinks.classList.add("active");
            btnLinks.style.borderColor = "var(--primary-color)";
        }
        if (btnReqs) {
            btnReqs.classList.remove("active");
            btnReqs.style.borderColor = "transparent";
        }
        if (paneLinks) paneLinks.classList.remove("hidden");
        if (paneReqs) paneReqs.classList.add("hidden");
        vpState.activeSubTab = "links";
    });

    bindEvent("btn-vp-subtab-requests", "onclick", () => {
        const btnLinks = document.getElementById("btn-vp-subtab-links");
        const btnReqs = document.getElementById("btn-vp-subtab-requests");
        const paneLinks = document.getElementById("vp-subpane-links");
        const paneReqs = document.getElementById("vp-subpane-requests");
        if (btnReqs) {
            btnReqs.classList.add("active");
            btnReqs.style.borderColor = "var(--primary-color)";
        }
        if (btnLinks) {
            btnLinks.classList.remove("active");
            btnLinks.style.borderColor = "transparent";
        }
        if (paneReqs) paneReqs.classList.remove("hidden");
        if (paneLinks) paneLinks.classList.add("hidden");
        vpState.activeSubTab = "requests";
        renderVpRequestsTable(true);
    });

    // Bind Add Section buttons
    bindEvent("btn-vp-add-section-videos", "onclick", () => {
        const name = prompt("Enter Section Name:");
        if (name && name.trim()) {
            addVpSection(name.trim(), "regular");
        }
    });

    bindEvent("btn-vp-add-section-shorts", "onclick", () => {
        const name = prompt("Enter Section Name:");
        if (name && name.trim()) {
            addVpSection(name.trim(), "short");
        }
    });

    // 7. Regular Video File uploading
    bindEvent("vp-add-video-form", "onsubmit", async (e) => {
        e.preventDefault();
        const sectionId = document.getElementById("vp-video-section-id").value;
        const title = document.getElementById("vp-video-title").value.trim();
        const desc = document.getElementById("vp-video-desc").value.trim();
        const fileInput = document.getElementById("vp-video-file");
        const file = fileInput ? fileInput.files[0] : null;

        if (!file) {
            showToast("Required File", "Please select a video file to upload.", "warning");
            return;
        }

        const contentId = `v_${Date.now()}`;
        const progressContainer = document.getElementById("vp-video-progress-container");
        const progressBar = document.getElementById("vp-video-progress-bar");
        const progressText = document.getElementById("vp-video-progress-text");
        
        if (progressContainer) progressContainer.classList.remove("hidden");
        if (progressBar) progressBar.style.width = "0%";
        if (progressText) progressText.innerText = "0%";

        let uploadUrl = "";
        try {
            uploadUrl = await uploadFileToSupabase(file, vpState.activeCourse.id, contentId, (pct) => {
                if (progressBar) progressBar.style.width = pct + "%";
                if (progressText) progressText.innerText = pct + "%";
            });
        } catch (err) {
            console.error("Supabase Storage upload failed:", err);
            if (progressContainer) progressContainer.classList.add("hidden");
            alert(`فشل رفع الفيديو إلى السحابة:\n${err.message}\nيرجى التأكد من صلاحيات المجلد (hawari_videos) وسياسات RLS في لوحة تحكم Supabase.`);
            return;
        }

        const payload = {
            id: contentId,
            course_id: vpState.activeCourse.id,
            section_id: sectionId,
            type: "regular",
            title: title,
            description: desc,
            video_url: uploadUrl,
            created_at: new Date().toLocaleDateString()
        };

        await dbPost("hawari_video_content", payload);
        showToast("Video Added", "Regular course video uploaded successfully.", "success");
        
        if (progressContainer) progressContainer.classList.add("hidden");
        e.target.reset();
        const box = document.getElementById("vp-add-video-box");
        if (box) box.classList.add("hidden");
        loadWorkspaceContent();
    });

    // 8. Short Video File uploading
    bindEvent("vp-add-short-form", "onsubmit", async (e) => {
        e.preventDefault();
        const sectionId = document.getElementById("vp-short-section-id").value;
        const title = document.getElementById("vp-short-title").value.trim();
        const fileInput = document.getElementById("vp-short-file");
        const file = fileInput ? fileInput.files[0] : null;

        if (!file) {
            showToast("Required File", "Please select a short video file to upload.", "warning");
            return;
        }

        const contentId = `s_${Date.now()}`;
        const progressContainer = document.getElementById("vp-short-progress-container");
        const progressBar = document.getElementById("vp-short-progress-bar");
        const progressText = document.getElementById("vp-short-progress-text");
        
        if (progressContainer) progressContainer.classList.remove("hidden");
        if (progressBar) progressBar.style.width = "0%";
        if (progressText) progressText.innerText = "0%";

        let uploadUrl = "";
        try {
            uploadUrl = await uploadFileToSupabase(file, vpState.activeCourse.id, contentId, (pct) => {
                if (progressBar) progressBar.style.width = pct + "%";
                if (progressText) progressText.innerText = pct + "%";
            });
        } catch (err) {
            console.error("Supabase Storage upload failed:", err);
            if (progressContainer) progressContainer.classList.add("hidden");
            alert(`فشل رفع الفيديو إلى السحابة:\n${err.message}\nيرجى التأكد من صلاحيات المجلد (hawari_videos) وسياسات RLS في لوحة تحكم Supabase.`);
            return;
        }

        const payload = {
            id: contentId,
            course_id: vpState.activeCourse.id,
            section_id: sectionId,
            type: "short",
            title: title,
            description: "",
            video_url: uploadUrl,
            created_at: new Date().toLocaleDateString()
        };

        await dbPost("hawari_video_content", payload);
        showToast("Short Added", "Short video uploaded successfully.", "success");
        
        if (progressContainer) progressContainer.classList.add("hidden");
        e.target.reset();
        const box = document.getElementById("vp-add-short-box");
        if (box) box.classList.add("hidden");
        loadWorkspaceContent();
    });

    // 9. Subscription Link Generator
    bindEvent("vp-generate-link-form", "onsubmit", async (e) => {
        e.preventDefault();
        const name = document.getElementById("vp-link-name").value.trim();
        const price = document.getElementById("vp-link-price").value.trim();

        const payload = {
            id: `sub_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
            course_id: vpState.activeCourse.id,
            name: name,
            price: price
        };

        await dbPost("hawari_video_subscriptions", payload);
        showToast("Link Generated", "Registration URL has been added to active list.", "success");
        e.target.reset();
        loadWorkspaceContent();
    });

    // 10. Assistant setup
    bindEvent("vp-invite-assistant-form", "onsubmit", async (e) => {
        e.preventDefault();
        const email = document.getElementById("vp-assistant-email").value.trim().toLowerCase();
        const password = document.getElementById("vp-assistant-password").value;

        const cleanVpAsstPass = cleanPasswordInput(String(password || "")).trim();
        vpState.activeCourse.assistant_email = email;
        vpState.activeCourse.assistant_password = cleanVpAsstPass
            ? (/^[0-9a-f]{64}$/i.test(cleanVpAsstPass) ? cleanVpAsstPass.toLowerCase() : sha256Sync(cleanVpAsstPass))
            : "";

        await dbPost("hawari_video_courses", vpState.activeCourse);
        showToast("Assistant Added", "Assistant login credentials successfully saved.", "success");
        e.target.reset();
        renderWorkspaceSettings();
    });

    // 11. Manual Student registration
    bindEvent("vp-manual-student-form", "onsubmit", async (e) => {
        e.preventDefault();
        try {
            const name = document.getElementById("vp-manual-name").value.trim();
            const email = document.getElementById("vp-manual-email").value.trim().toLowerCase();
            const phone = document.getElementById("vp-manual-phone").value.trim();
            const code = document.getElementById("vp-manual-code").value.trim();
            const password = document.getElementById("vp-manual-password").value;

            if (!vpState.activeCourse) {
                showToast("Error", "No active course selected.", "danger");
                return;
            }

            if (!email.endsWith("@gmail.com")) {
                showToast("Gmail Only", "Only Gmail accounts are allowed.", "warning");
                return;
            }

            // Show loading spinner on button
            const submitBtn = e.target.querySelector("button[type='submit']");
            const originalText = submitBtn ? submitBtn.innerHTML : "Add & Activate Student";
            if (submitBtn) {
                submitBtn.disabled = true;
                submitBtn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Adding...`;
            }

            // Check if student exists
            const existing = await dbGet("hawari_video_requests", `email=eq.${email}&course_id=eq.${vpState.activeCourse.id}`);
            if (existing.length > 0) {
                showToast("Duplicate Student", "This student account is already registered for this course.", "warning");
                if (submitBtn) {
                    submitBtn.disabled = false;
                    submitBtn.innerHTML = originalText;
                }
                return;
            }

            const payload = {
                id: `req_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
                course_id: vpState.activeCourse.id,
                name: name,
                email: email,
                phone: phone,
                student_code: code,
                password_hash: sha256Sync(password),
                status: "approved",
                device_token: "",
                created_at: new Date().toLocaleDateString()
            };

            // Cache local state optimistically
            if (!vpState.requests) vpState.requests = [];
            vpState.requests.push(payload);

            await dbPost("hawari_video_requests", payload);
            
            showToast("Student Activated", "Account registered and immediately approved.", "success");
            e.target.reset();
            
            if (submitBtn) {
                submitBtn.disabled = false;
                submitBtn.innerHTML = originalText;
            }

            // Refresh requests table to show the new student immediately
            renderVpRequestsTable(false);
        } catch (err) {
            console.error("[Manual Student] Error adding student:", err);
            showToast("Error", `Failed to add student: ${err.message}`, "danger");
            const submitBtn = e.target.querySelector("button[type='submit']");
            if (submitBtn) {
                submitBtn.disabled = false;
                submitBtn.innerHTML = "Add & Activate Student";
            }
        }
    });

    // 12. Exit Workspace Handler
    const exitWorkspaceBtn = document.getElementById("vp-nav-exit-workspace");
    if (exitWorkspaceBtn) {
        exitWorkspaceBtn.onclick = (e) => {
            e.preventDefault();
            vpState.activeCourse = null;
            document.getElementById("vp-instructor-workspace").classList.add("hidden");
            document.getElementById("vp-admin-panel").classList.remove("hidden");
            renderVpAdminPanel();
        };
    }

    // 12. Requests table filters and search bindings
    bindEvent("vp-requests-search", "oninput", renderVpRequestsTable);
    bindEvent("vp-requests-filter", "onchange", renderVpRequestsTable);

    // 13. Student workspace playlist tab toggling
    bindEvent("btn-vp-stud-tab-videos", "onclick", () => {
        const btnV = document.getElementById("btn-vp-stud-tab-videos");
        const btnS = document.getElementById("btn-vp-stud-tab-shorts");
        if (btnV) btnV.className = "btn btn-primary";
        if (btnS) btnS.className = "btn btn-secondary";
        vpState.studentPlaylistTab = "videos";
        renderStudentPlaylist();
    });

    bindEvent("btn-vp-stud-tab-shorts", "onclick", () => {
        const btnV = document.getElementById("btn-vp-stud-tab-videos");
        const btnS = document.getElementById("btn-vp-stud-tab-shorts");
        if (btnS) btnS.className = "btn btn-primary";
        if (btnV) btnV.className = "btn btn-secondary";
        vpState.studentPlaylistTab = "shorts";
    });

    // 14. Custom Video Player Controls
    const video = document.getElementById("vp-main-video-player");
    const playBtn = document.getElementById("btn-vp-play-pause");
    const progressFill = document.getElementById("vp-progress-bar-fill");
    const progressContainer = document.getElementById("vp-progress-bar-container");
    const timeDisplay = document.getElementById("vp-player-time-display");

    playBtn.onclick = () => {
        if (video.paused) {
            video.play();
            playBtn.innerHTML = `<i class="fa-solid fa-pause"></i>`;
        } else {
            video.pause();
            playBtn.innerHTML = `<i class="fa-solid fa-play"></i>`;
        }
    };

    video.addEventListener("timeupdate", () => {
        if (!isNaN(video.duration)) {
            const pct = (video.currentTime / video.duration) * 100;
            progressFill.style.width = pct + "%";
            
            // Format time display
            const formatTime = (time) => {
                const mins = Math.floor(time / 60);
                const secs = Math.floor(time % 60);
                return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
            };
            timeDisplay.innerText = `${formatTime(video.currentTime)} / ${formatTime(video.duration)}`;
        }
    });

    progressContainer.onclick = (e) => {
        if (!isNaN(video.duration)) {
            const rect = progressContainer.getBoundingClientRect();
            const posPct = (e.clientX - rect.left) / rect.width;
            video.currentTime = posPct * video.duration;
        }
    };

    // Anti-Piracy: Disable context menu right clicks inside player wrapper completely
    document.getElementById("vp-player-wrapper").addEventListener("contextmenu", (e) => {
        e.preventDefault();
        return false;
    });
};

// --- VP Admin Dashboard Rendering ---
async function renderVpAdminPanel() {
    const grid = document.getElementById("vp-admin-courses-grid");
    grid.innerHTML = `<div style="grid-column: 1/-1; text-align: center; padding: 40px;"><i class="fa-solid fa-spinner fa-spin" style="font-size: 2rem; color: var(--primary-color);"></i><p style="margin-top: 10px;">Loading courses...</p></div>`;

    const courses = await dbGet("hawari_video_courses");
    const requests = await dbGet("hawari_video_requests");
    grid.innerHTML = "";

    if (courses.length === 0) {
        grid.innerHTML = `<div style="grid-column: 1/-1; text-align: center; padding: 40px; background: rgba(255,255,255,0.01); border-radius: 12px; border: 1px dashed var(--border-color);"><i class="fa-solid fa-folder-open" style="font-size: 2rem; color: var(--text-secondary); margin-bottom: 12px;"></i><h4 style="color: var(--text-secondary);">No Video Courses Found</h4><p style="font-size: 0.85rem; margin-top: 5px;">Create a new course using the creation form above.</p></div>`;
        return;
    }

    courses.forEach(course => {
        const approvedCount = requests.filter(r => r.course_id === course.id && r.status === "approved").length;
        const pendingCount = requests.filter(r => r.course_id === course.id && r.status === "pending").length;

        const card = document.createElement("div");
        card.className = "vp-course-card";
        card.innerHTML = `
            <div>
                <h3 style="font-size: 1.3rem; font-weight: 700; color: var(--text-primary); margin-bottom: 8px;">${sanitizeHTML(course.name)}</h3>
                <span style="font-size: 0.8rem; background: var(--border-color); color: var(--text-secondary); padding: 3px 8px; border-radius: 4px; font-weight: 600;">ID: ${course.id}</span>
                
                <div style="margin-top: 24px; display: flex; flex-direction: column; gap: 8px; font-size: 0.85rem;">
                    <div style="display: flex; justify-content: space-between;"><span class="text-muted">Instructor:</span> <strong style="color: var(--text-primary);">${sanitizeHTML(course.instructor_email)}</strong></div>
                    <div style="display: flex; justify-content: space-between;"><span class="text-muted">Expiration:</span> <strong style="color: var(--text-primary);">${course.end_date}</strong></div>
                    <div style="display: flex; justify-content: space-between;"><span class="text-muted">Active Users:</span> <strong style="color: var(--color-success);">${approvedCount} Approved</strong></div>
                    ${pendingCount > 0 ? `<div style="display: flex; justify-content: space-between;"><span class="text-muted">Pending Requests:</span> <strong style="color: var(--color-warning);">${pendingCount} Pending</strong></div>` : ''}
                </div>
            </div>
            
            <div style="display: flex; gap: 10px; margin-top: 20px; border-top: 1px solid var(--border-color); padding-top: 15px;">
                <button class="btn btn-primary" style="flex: 2; font-size: 0.82rem; padding: 10px;" onclick="enterVpWorkspace('${course.id}')">
                    <i class="fa-solid fa-arrow-right-to-bracket"></i> Enter Workspace
                </button>
                <button class="btn btn-danger" style="flex: 1; font-size: 0.82rem; padding: 10px;" onclick="deleteVpCourse('${course.id}')" title="Delete Course Completely">
                    <i class="fa-solid fa-trash-can"></i> Delete
                </button>
            </div>
        `;
        grid.appendChild(card);
    });
}

window.enterVpWorkspace = async function(courseId) {
    const courses = await dbGet("hawari_video_courses", `id=eq.${courseId}`);
    if (courses.length > 0) {
        vpState.activeCourse = courses[0];
        
        // Show superadmin tab if current user role is 'admin'
        if (vpState.currentUser.role === "admin") {
            document.getElementById("vp-nav-superadmin-control").classList.remove("hidden");
        } else {
            document.getElementById("vp-nav-superadmin-control").classList.add("hidden");
        }

        // Set course registration URL
        const regUrl = `${window.location.origin}${window.location.pathname}#/video-subscribe?course_id=${courseId}`;
        document.getElementById("vp-course-reg-url-display").value = regUrl;

        // Instructors and assistant sidebar setup
        document.getElementById("vp-nav-admin-only-settings").classList.remove("hidden");
        document.getElementById("vp-admin-panel").classList.add("hidden");
        document.getElementById("vp-instructor-workspace").classList.remove("hidden");
        
        // Go to default tab
        document.getElementById("vp-nav-videos").click();
        loadWorkspaceContent();
    }
};

window.deleteVpCourse = async function(courseId) {
    if (!confirm("Caution: This will permanently delete this course, all its content videos, and all its active student registration records. Are you sure you want to continue?")) return;
    
    // Wipe course details
    await dbDelete("hawari_video_courses", `id=eq.${courseId}`);
    // Wipe course contents
    await dbDelete("hawari_video_content", `course_id=eq.${courseId}`);
    // Wipe course registration requests
    await dbDelete("hawari_video_requests", `course_id=eq.${courseId}`);
    // Wipe course subscriptions
    await dbDelete("hawari_video_subscriptions", `course_id=eq.${courseId}`);

    showToast("Course Deleted", "Course track and all nested records wiped.", "success");
    renderVpAdminPanel();
};

// --- VP Instructor Workspace Rendering ---
async function loadWorkspaceContent() {
    const course = vpState.activeCourse;
    document.getElementById("vp-active-course-name").innerText = course.name;
    document.getElementById("vp-active-course-expiry").innerText = `Expiration Date: ${course.end_date}`;

    // Hide Settings tab for assistant roles
    if (vpState.currentUser.role === "assistant") {
        document.getElementById("vp-nav-admin-only-settings").classList.add("hidden");
    } else {
        document.getElementById("vp-nav-admin-only-settings").classList.remove("hidden");
    }

    const content = await dbGet("hawari_video_content", `course_id=eq.${course.id}`);
    vpState.videos = content.filter(i => i.type === "regular");
    vpState.shorts = content.filter(i => i.type === "short");

    renderInstructorVideos();
    renderInstructorShorts();
    renderWorkspaceSubscriptions();
    renderWorkspaceSettings();
}

async function addVpSection(name, type) {
    const payload = {
        id: `sec_${Date.now()}`,
        course_id: vpState.activeCourse.id,
        name: name,
        type: type
    };
    await dbPost("hawari_video_sections", payload);
    showToast("Section Added", `Section "${name}" created successfully.`, "success");
    loadWorkspaceContent();
}

async function renderInstructorVideos() {
    const container = document.getElementById("vp-instructor-sections-videos-container");
    container.innerHTML = "";

    const sections = await dbGet("hawari_video_sections", `course_id=eq.${vpState.activeCourse.id}&type=eq.regular`);
    
    if (sections.length === 0) {
        container.innerHTML = `<div style="text-align: center; padding: 40px; background: rgba(255,255,255,0.01); border-radius: 12px; border: 1px dashed var(--border-color);"><i class="fa-solid fa-folder-open" style="font-size: 2rem; color: var(--text-secondary); margin-bottom: 12px;"></i><h4 style="color: var(--text-secondary);">No Sections Found</h4><p style="font-size: 0.85rem; margin-top: 5px;">Add a section first to start uploading regular videos.</p></div>`;
        return;
    }

    sections.forEach(sec => {
        const sectionVideos = vpState.videos.filter(v => v.section_id === sec.id);
        
        const secDiv = document.createElement("div");
        secDiv.style.cssText = "background: rgba(255, 255, 255, 0.02); border: 1px solid var(--border-color); border-radius: 16px; padding: 20px; margin-bottom: 20px;";
        
        let videosHtml = "";
        if (sectionVideos.length === 0) {
            videosHtml = `<div style="padding: 20px; text-align: center; color: var(--text-secondary); font-size: 0.85rem; border: 1px dashed rgba(255,255,255,0.05); border-radius: 8px;">No videos uploaded in this section yet.</div>`;
        } else {
            videosHtml = `<div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 20px;">`;
            sectionVideos.forEach(vid => {
                const isLocal = vid.video_url.startsWith("indexeddb://");
                videosHtml += `
                    <div style="background: rgba(30, 41, 59, 0.25); border: 1px solid var(--border-color); border-radius: 12px; padding: 15px; display: flex; flex-direction: column; justify-content: space-between;">
                        <div>
                            <h4 style="font-size: 1.05rem; font-weight: 700; color: var(--text-primary); margin-bottom: 6px;">${sanitizeHTML(vid.title)}</h4>
                            <p class="text-muted" style="font-size: 0.8rem; line-height: 1.4; height: 60px; overflow: hidden; margin-bottom: 12px;">${sanitizeHTML(vid.description || "No description provided.")}</p>
                            <div style="font-size: 0.72rem; color: var(--primary-color); word-break: break-all; margin-bottom: 12px;">
                                <i class="fa-solid ${isLocal ? 'fa-mobile-screen' : 'fa-cloud'}"></i> ${isLocal ? 'Offline Local Storage' : 'Cloud Remote URL'}
                            </div>
                        </div>
                        <div style="display: flex; justify-content: space-between; align-items: center; border-top: 1px solid var(--border-color); padding-top: 10px; margin-top: 5px;">
                            <span class="text-muted" style="font-size: 0.75rem;">Uploaded: ${vid.created_at}</span>
                            <button class="btn btn-danger btn-sm" onclick="deleteVideoContent('${vid.id}')" style="padding: 5px 10px; border-radius: 6px; font-size: 0.75rem;"><i class="fa-solid fa-trash"></i> Delete</button>
                        </div>
                    </div>
                `;
            });
            videosHtml += `</div>`;
        }

        secDiv.innerHTML = `
            <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid var(--border-color); padding-bottom: 12px; margin-bottom: 15px; flex-wrap: wrap; gap: 10px;">
                <h3 style="font-size: 1.15rem; font-weight: 700; color: var(--text-primary); display: flex; align-items: center; gap: 8px; margin: 0;">
                    <i class="fa-solid fa-folder-open" style="color: var(--primary-color);"></i>
                    <span>${sanitizeHTML(sec.name)}</span>
                </h3>
                <div style="display: flex; gap: 8px;">
                    <button class="btn btn-secondary btn-sm" onclick="renameVpSection('${sec.id}', '${sec.name.replace(/'/g, "\\'")}')" style="padding: 4px 8px; font-size: 0.8rem;">
                        <i class="fa-solid fa-pencil"></i> Rename
                    </button>
                    <button class="btn btn-danger btn-sm" onclick="deleteVpSection('${sec.id}')" style="padding: 4px 8px; font-size: 0.8rem;">
                        <i class="fa-solid fa-trash"></i> Delete Section
                    </button>
                    <button class="btn btn-primary btn-sm" onclick="showAddVideoForm('${sec.id}', '${sec.name.replace(/'/g, "\\'")}')" style="padding: 4px 8px; font-size: 0.8rem;">
                        <i class="fa-solid fa-plus"></i> Add Video File
                    </button>
                </div>
            </div>
            ${videosHtml}
        `;
        container.appendChild(secDiv);
    });
}

async function renderInstructorShorts() {
    const container = document.getElementById("vp-instructor-sections-shorts-container");
    container.innerHTML = "";

    const sections = await dbGet("hawari_video_sections", `course_id=eq.${vpState.activeCourse.id}&type=eq.short`);
    
    if (sections.length === 0) {
        container.innerHTML = `<div style="text-align: center; padding: 40px; background: rgba(255,255,255,0.01); border-radius: 12px; border: 1px dashed var(--border-color);"><i class="fa-solid fa-folder-open" style="font-size: 2rem; color: var(--text-secondary); margin-bottom: 12px;"></i><h4 style="color: var(--text-secondary);">No Sections Found</h4><p style="font-size: 0.85rem; margin-top: 5px;">Add a section first to start uploading short videos.</p></div>`;
        return;
    }

    sections.forEach(sec => {
        const sectionShorts = vpState.shorts.filter(v => v.section_id === sec.id);
        
        const secDiv = document.createElement("div");
        secDiv.style.cssText = "background: rgba(255, 255, 255, 0.02); border: 1px solid var(--border-color); border-radius: 16px; padding: 20px; margin-bottom: 20px;";
        
        let shortsHtml = "";
        if (sectionShorts.length === 0) {
            shortsHtml = `<div style="padding: 20px; text-align: center; color: var(--text-secondary); font-size: 0.85rem; border: 1px dashed rgba(255,255,255,0.05); border-radius: 8px;">No short videos uploaded in this section yet.</div>`;
        } else {
            shortsHtml = `<div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 20px;">`;
            sectionShorts.forEach(sh => {
                const isLocal = sh.video_url.startsWith("indexeddb://");
                shortsHtml += `
                    <div style="background: rgba(30, 41, 59, 0.25); border: 1px solid var(--border-color); border-radius: 12px; padding: 15px; display: flex; flex-direction: column; justify-content: space-between;">
                        <div>
                            <h4 style="font-size: 1.05rem; font-weight: 700; color: var(--text-primary); margin-bottom: 12px;">${sanitizeHTML(sh.title)}</h4>
                            <div style="font-size: 0.72rem; color: var(--primary-color); word-break: break-all; margin-bottom: 15px;">
                                <i class="fa-solid ${isLocal ? 'fa-mobile-screen' : 'fa-cloud'}"></i> ${isLocal ? 'Offline Local Storage' : 'Cloud Remote URL'}
                            </div>
                        </div>
                        <div style="display: flex; justify-content: space-between; align-items: center; border-top: 1px solid var(--border-color); padding-top: 10px;">
                            <span class="text-muted" style="font-size: 0.75rem;">Uploaded: ${sh.created_at}</span>
                            <button class="btn btn-danger btn-sm" onclick="deleteVideoContent('${sh.id}')" style="padding: 5px 10px; border-radius: 6px; font-size: 0.75rem;"><i class="fa-solid fa-trash"></i> Delete</button>
                        </div>
                    </div>
                `;
            });
            shortsHtml += `</div>`;
        }

        secDiv.innerHTML = `
            <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid var(--border-color); padding-bottom: 12px; margin-bottom: 15px; flex-wrap: wrap; gap: 10px;">
                <h3 style="font-size: 1.15rem; font-weight: 700; color: var(--text-primary); display: flex; align-items: center; gap: 8px; margin: 0;">
                    <i class="fa-solid fa-folder-open" style="color: var(--primary-color);"></i>
                    <span>${sanitizeHTML(sec.name)}</span>
                </h3>
                <div style="display: flex; gap: 8px;">
                    <button class="btn btn-secondary btn-sm" onclick="renameVpSection('${sec.id}', '${sec.name.replace(/'/g, "\\'")}')" style="padding: 4px 8px; font-size: 0.8rem;">
                        <i class="fa-solid fa-pencil"></i> Rename
                    </button>
                    <button class="btn btn-danger btn-sm" onclick="deleteVpSection('${sec.id}')" style="padding: 4px 8px; font-size: 0.8rem;">
                        <i class="fa-solid fa-trash"></i> Delete Section
                    </button>
                    <button class="btn btn-primary btn-sm" onclick="showAddShortForm('${sec.id}', '${sec.name.replace(/'/g, "\\'")}')" style="padding: 4px 8px; font-size: 0.8rem;">
                        <i class="fa-solid fa-plus"></i> Add Short File
                    </button>
                </div>
            </div>
            ${shortsHtml}
        `;
        container.appendChild(secDiv);
    });
}

window.renameVpSection = async function(sectionId, currentName) {
    const newName = prompt("Rename Section:", currentName);
    if (newName && newName.trim()) {
        const sections = await dbGet("hawari_video_sections", `id=eq.${sectionId}`);
        if (sections.length > 0) {
            const sec = sections[0];
            sec.name = newName.trim();
            await dbPost("hawari_video_sections", sec);
            showToast("Section Renamed", "Section name updated successfully.", "success");
            loadWorkspaceContent();
        }
    }
};

window.deleteVpSection = async function(sectionId) {
    if (!confirm("Are you sure you want to delete this section? All videos inside it will be permanently deleted.")) return;
    
    await dbDelete("hawari_video_sections", `id=eq.${sectionId}`);
    const vids = await dbGet("hawari_video_content", `section_id=eq.${sectionId}`);
    for (const vid of vids) {
        await dbDelete("hawari_video_content", `id=eq.${vid.id}`);
        if (vid.video_url.startsWith("indexeddb://")) {
            const blobId = vid.video_url.split("indexeddb://")[1];
            await deleteVideoBlob(blobId);
        }
    }
    
    showToast("Section Deleted", "Section and all nested videos deleted.", "success");
    loadWorkspaceContent();
};

window.showAddVideoForm = function(sectionId, sectionName) {
    document.getElementById("vp-video-section-id").value = sectionId;
    document.getElementById("vp-add-video-title-lbl").innerText = `Add Video to Section: ${sectionName}`;
    document.getElementById("vp-add-video-box").classList.remove("hidden");
    document.getElementById("vp-add-video-box").scrollIntoView({ behavior: 'smooth' });
};

window.showAddShortForm = function(sectionId, sectionName) {
    document.getElementById("vp-short-section-id").value = sectionId;
    document.getElementById("vp-add-short-title-lbl").innerText = `Add Short to Section: ${sectionName}`;
    document.getElementById("vp-add-short-box").classList.remove("hidden");
    document.getElementById("vp-add-short-box").scrollIntoView({ behavior: 'smooth' });
};

window.deleteVideoContent = async function(contentId) {
    if (!confirm("Are you sure you want to delete this video file?")) return;
    
    const items = await dbGet("hawari_video_content", `id=eq.${contentId}`);
    if (items.length > 0) {
        const item = items[0];
        await dbDelete("hawari_video_content", `id=eq.${contentId}`);
        if (item.video_url.startsWith("indexeddb://")) {
            const blobId = item.video_url.split("indexeddb://")[1];
            await deleteVideoBlob(blobId);
        }
        showToast("Content Deleted", "Video file has been successfully removed.", "success");
        loadWorkspaceContent();
    }
};

async function renderWorkspaceSubscriptions() {
    const list = await dbGet("hawari_video_subscriptions", `course_id=eq.${vpState.activeCourse.id}`);
    vpState.subscriptions = list;

    const tbody = document.getElementById("vp-links-table-body");
    tbody.innerHTML = "";

    if (list.length === 0) {
        tbody.innerHTML = `<tr><td colspan="4" class="text-center" style="padding: 30px; color: var(--text-secondary);">No subscription registration links generated.</td></tr>`;
        return;
    }

    const host = `${window.location.origin}${window.location.pathname}`;

    list.forEach(sub => {
        const regLink = `${host}#/video-subscribe?sub_id=${sub.id}`;
        
        const row = document.createElement("tr");
        row.innerHTML = `
            <td><strong>${sanitizeHTML(sub.name)}</strong></td>
            <td><span style="font-weight: 600; color: var(--primary-color);">${sanitizeHTML(sub.price)}</span></td>
            <td>
                <div style="display: flex; align-items: center; gap: 8px;">
                    <input type="text" readonly value="${regLink}" style="padding: 6px; font-size: 0.78rem; background: var(--bg-primary); border: 1px solid var(--border-color); border-radius: 4px; color: var(--text-secondary); width: 280px;">
                    <button class="btn btn-secondary btn-sm" onclick="navigator.clipboard.writeText('${regLink}'); showToast('Copied', 'Registration URL copied to clipboard.', 'success');"><i class="fa-solid fa-copy"></i> Copy</button>
                </div>
            </td>
            <td class="text-right">
                <button class="btn btn-danger btn-sm" onclick="deleteSubLink('${sub.id}')" style="padding: 6px 12px; border-radius: 6px; font-size: 0.75rem;"><i class="fa-solid fa-trash-can"></i> Delete</button>
            </td>
        `;
        tbody.appendChild(row);
    });
}

window.deleteSubLink = async function(subId) {
    if (!confirm("Are you sure you want to delete this registration link? Students will no longer be able to use it to sign up.")) return;
    await dbDelete("hawari_video_subscriptions", `id=eq.${subId}`);
    showToast("Link Deleted", "Subscription registration link removed.", "success");
    loadWorkspaceContent();
};

async function renderVpAdminControlPanel() {
    if (!vpState.activeCourse) return;

    // Fill form dates
    document.getElementById("vp-edit-start-date").value = vpState.activeCourse.start_date || "";
    document.getElementById("vp-edit-end-date").value = vpState.activeCourse.end_date || "";

    // Fill credentials form values (never expose stored SHA-256 hashes inside password inputs)
    document.getElementById("vp-edit-inst-email").value = vpState.activeCourse.instructor_email || "";
    const instPassInput = document.getElementById("vp-edit-inst-pass");
    if (instPassInput) {
        const storedInst = String(vpState.activeCourse.instructor_password || "");
        if (/^[0-9a-f]{64}$/i.test(storedInst)) {
            instPassInput.value = "";
            instPassInput.placeholder = "Leave blank to keep current password";
        } else {
            instPassInput.value = storedInst;
        }
    }
    document.getElementById("vp-edit-asst-email").value = vpState.activeCourse.assistant_email || "";
    const asstPassInput = document.getElementById("vp-edit-asst-pass");
    if (asstPassInput) {
        const storedAsst = String(vpState.activeCourse.assistant_password || "");
        if (/^[0-9a-f]{64}$/i.test(storedAsst)) {
            asstPassInput.value = "";
            asstPassInput.placeholder = "Leave blank to keep current password";
        } else {
            asstPassInput.value = storedAsst;
        }
    }
}

window.renderVpRequestsTable = async function(forceRefresh = false) {
    if (!vpState.activeCourse) return;
    if (forceRefresh || !vpState.requests || vpState.requests.length === 0) {
        const list = await dbGet("hawari_video_requests", `course_id=eq.${vpState.activeCourse.id}`);
        vpState.requests = list || [];
    }

    const tbody = document.getElementById("vp-requests-table-body");
    if (!tbody) return;
    tbody.innerHTML = "";

    const searchInput = document.getElementById("vp-requests-search");
    const filterInput = document.getElementById("vp-requests-filter");

    const searchVal = searchInput ? searchInput.value.trim().toLowerCase() : "";
    const filterVal = filterInput ? filterInput.value.trim().toLowerCase() : "all";

    let filtered = vpState.requests;

    vpState.requests.forEach(req => {
        const name = req.name || "";
        const email = req.email || "";
        const phone = req.phone || "";
        const code = req.student_code || "";
        
        // Apply search filter
        if (searchVal) {
            const matchName = name.toLowerCase().includes(searchVal);
            const matchEmail = email.toLowerCase().includes(searchVal);
            const matchPhone = phone.toLowerCase().includes(searchVal);
            const matchCode = code.toLowerCase().includes(searchVal);
            if (!matchName && !matchEmail && !matchPhone && !matchCode) return;
        }

        const currentStatus = (req.status || "pending").toLowerCase();
        let statusBadgeClass = "badge-pending";
        if (currentStatus === "approved") statusBadgeClass = "badge-active";
        if (currentStatus === "blocked") statusBadgeClass = "badge-blocked";

        // Apply tab filter
        if (filterVal !== "all" && currentStatus !== filterVal) return;

        const row = document.createElement("tr");
        row.innerHTML = `
            <td><strong style="color:var(--text-primary); font-weight:600;">${sanitizeHTML(name)}</strong></td>
            <td><span style="font-family:monospace; color:var(--text-secondary);">${sanitizeHTML(email)}</span></td>
            <td><span style="color:var(--text-secondary);">${sanitizeHTML(phone)}</span></td>
            <td><span class="badge" style="background:var(--border-color); color:var(--text-secondary); font-weight:600;">${sanitizeHTML(code)}</span></td>
            <td><span class="badge ${statusBadgeClass}">${currentStatus.toUpperCase()}</span></td>
            <td>
                <div style="display:flex; align-items:center; gap:8px;">
                    <span style="font-size:0.75rem; color:var(--text-secondary); font-family:monospace;">
                        ${req.device_token ? req.device_token.substring(0, 10) + "..." : 'No lock'}
                    </span>
                    ${req.device_token ? `
                        <button class="btn btn-secondary btn-sm" onclick="resetDeviceFingerprint('${req.id}')" style="padding: 2px 6px; font-size: 0.7rem; border-radius: 4px;">
                            <i class="fa-solid fa-key"></i> Reset
                        </button>
                    ` : ''}
                </div>
            </td>
            <td class="text-right">
                <div style="display:flex; justify-content:flex-end; gap:6px;">
                    ${currentStatus !== "approved" ? `
                        <button class="btn btn-success btn-sm" onclick="updateRequestStatus('${req.id}', 'approved')" style="padding: 4px 8px; font-size: 0.75rem; border-radius: 6px;">
                            <i class="fa-solid fa-check"></i> Approve
                        </button>
                    ` : ''}
                    ${currentStatus !== "blocked" ? `
                        <button class="btn btn-danger btn-sm" onclick="updateRequestStatus('${req.id}', 'blocked')" style="padding: 4px 8px; font-size: 0.75rem; border-radius: 6px;">
                            <i class="fa-solid fa-ban"></i> Block
                        </button>
                    ` : ''}
                    <button class="btn btn-danger btn-sm" onclick="deleteVpRequest('${req.id}', '${req.email}')" style="padding: 4px 8px; font-size: 0.75rem; border-radius: 6px; background-color: #ef4444; border-color: #ef4444;">
                        <i class="fa-solid fa-trash"></i> Delete
                    </button>
                </div>
            </td>
        `;
        tbody.appendChild(row);
    });
}
window.renderVpRequestsTable = renderVpRequestsTable;

window.updateRequestStatus = async function(id, newStatus) {
    if (!vpState.activeCourse) return;
    const req = vpState.requests.find(r => r.id === id);
    if (req) {
        req.status = newStatus;
        if (newStatus === "blocked") {
            req.device_token = "";
        }
        
        // Optimistically render UI instantly
        renderVpRequestsTable(false);

        // Update database in the background
        await dbPost("hawari_video_requests", req);
        showToast("Request Updated", `Student request status updated to ${newStatus.toUpperCase()}.`, "success");
    }
};

window.deleteVpRequest = async function(id, email) {
    if (!vpState.activeCourse) return;
    if (!confirm(`Are you sure you want to delete registration request for ${email}? They will be able to register again.`)) return;

    // Optimistically update UI instantly
    vpState.requests = vpState.requests.filter(r => r.id !== id);
    renderVpRequestsTable(false);

    // Delete from cloud DB in the background
    await dbDelete("hawari_video_requests", `id=eq.${id}`);
    showToast("Student Deleted", "Registration request deleted successfully.", "success");
};

window.resetDeviceFingerprint = async function(id) {
    if (!vpState.activeCourse) return;
    const req = vpState.requests.find(r => r.id === id);
    if (req) {
        req.device_token = "";
        renderVpRequestsTable(false);
        await dbPost("hawari_video_requests", req);
        showToast("Device Reset", "Student device lock has been cleared. Next login will register a new device.", "success");
    }
};

function renderWorkspaceSettings() {
    const course = vpState.activeCourse;
    const box = document.getElementById("vp-assistant-status-box");
    const label = document.getElementById("vp-assistant-email-lbl");

    if (course.assistant_email) {
        box.classList.remove("hidden");
        label.innerText = course.assistant_email;
    } else {
        box.classList.add("hidden");
        label.innerText = "";
    }
}

// --- VP Student Workspace Rendering ---
async function renderVpStudentWorkspace() {
    document.getElementById("vp-active-course-name").innerText = vpState.activeCourse.name;
    document.getElementById("vp-active-course-expiry").innerText = `Ends: ${vpState.activeCourse.end_date}`;
    
    // Hide administrative setting options for students
    document.getElementById("vp-nav-admin-only-settings").classList.add("hidden");

    // Load regular and shorts playlists
    const content = await dbGet("hawari_video_content", `course_id=eq.${vpState.activeCourse.id}`);
    vpState.videos = content.filter(i => i.type === "regular");
    vpState.shorts = content.filter(i => i.type === "short");

    // Select first tab
    document.getElementById("btn-vp-stud-tab-videos").click();

    // Start background checks for session validity
    startSessionValidityCheck();
}

async function renderStudentPlaylist() {
    const container = document.getElementById("vp-student-playlist");
    container.innerHTML = "";

    const isRegular = vpState.studentPlaylistTab === "videos";
    const type = isRegular ? "regular" : "short";

    const sections = await dbGet("hawari_video_sections", `course_id=eq.${vpState.activeCourse.id}&type=eq.${type}`);
    const playlist = isRegular ? vpState.videos : vpState.shorts;

    if (sections.length === 0) {
        container.innerHTML = `<div style="padding: 20px; text-align: center; color: var(--text-secondary); font-size: 0.85rem;">No sections available.</div>`;
        return;
    }

    sections.forEach(sec => {
        const secVideos = playlist.filter(v => v.section_id === sec.id);
        if (secVideos.length === 0) return; // Skip empty sections

        const secHeader = document.createElement("div");
        secHeader.style.cssText = "font-size: 0.75rem; font-weight: 700; text-transform: uppercase; color: var(--text-secondary); margin: 15px 10px 8px 10px; border-left: 3px solid var(--primary-color); padding-left: 8px; letter-spacing: 0.5px;";
        secHeader.innerText = sec.name;
        container.appendChild(secHeader);

        secVideos.forEach(vid => {
            const item = document.createElement("div");
            item.className = "vp-playlist-item";
            item.innerHTML = `
                <i class="fa-solid fa-play" style="font-size: 0.8rem; color: var(--text-secondary);"></i>
                <div style="flex-grow: 1;">
                    <h4 style="font-size: 0.85rem; font-weight: 600; color: var(--text-primary); margin: 0; line-height: 1.3;">${sanitizeHTML(vid.title)}</h4>
                    ${vid.description ? `<p style="font-size: 0.72rem; color: var(--text-secondary); margin: 3px 0 0 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 200px;">${sanitizeHTML(vid.description)}</p>` : ''}
                </div>
            `;
            
            item.onclick = async () => {
                let sessRes = await supabaseRequest("rpc/vp_student_session_rpc", {
                    method: "POST",
                    body: JSON.stringify({
                        p_email: vpState.currentUser.email,
                        p_course_id: vpState.activeCourse.id
                    })
                });
                if (!sessRes || sessRes.isNetworkError || typeof sessRes.exists !== "boolean") {
                    const checkReq = await dbGet("hawari_video_requests", `email=eq.${vpState.currentUser.email}&course_id=eq.${vpState.activeCourse.id}`);
                    sessRes = (Array.isArray(checkReq) && checkReq.length > 0)
                        ? { exists: true, status: checkReq[0].status, device_token: checkReq[0].device_token }
                        : { exists: false };
                }
                if (!sessRes.exists || sessRes.status !== "approved") {
                    showToast("Access Revoked", "Your account has been deactivated or blocked.", "danger");
                    document.getElementById("btn-vp-exit").click();
                    return;
                }

                const playlistItems = container.querySelectorAll(".vp-playlist-item");
                playlistItems.forEach(i => i.classList.remove("active"));
                item.classList.add("active");

                playStudentVideo(vid);
            };

            container.appendChild(item);
        });
    });
}

function playStudentVideo(vid) {
    const video = document.getElementById("vp-main-video-player");
    
    // Revoke previous objectUrl if set
    if (video.dataset.objectUrl) {
        URL.revokeObjectURL(video.dataset.objectUrl);
        delete video.dataset.objectUrl;
    }

    if (vid.video_url.startsWith("indexeddb://")) {
        const id = vid.video_url.split("indexeddb://")[1];
        getVideoBlob(id).then(blob => {
            if (blob) {
                const objectUrl = URL.createObjectURL(blob);
                video.dataset.objectUrl = objectUrl;
                video.src = objectUrl;
                video.load();
                triggerPlay();
            } else {
                showToast("Video Not Found", "The local video file is not stored on this device.", "danger");
            }
        }).catch(err => {
            console.error("IndexedDB error:", err);
            showToast("Error Loading Video", "Could not load video from local storage.", "danger");
        });
    } else {
        video.src = vid.video_url;
        video.load();
        triggerPlay();
    }

    function triggerPlay() {
        document.getElementById("vp-student-video-title").innerText = vid.title;
        document.getElementById("vp-student-video-desc").innerText = vid.description || "No description provided.";

        const playBtn = document.getElementById("btn-vp-play-pause");
        video.play().then(() => {
            playBtn.innerHTML = `<i class="fa-solid fa-pause"></i>`;
        }).catch(err => {
            console.warn("Autoplay block. Wait for user gesture.", err);
            playBtn.innerHTML = `<i class="fa-solid fa-play"></i>`;
        });

        const stuCode = vpState.currentUser.student_code || "STUDENT";
        const phone = vpState.currentUser.phone || "01000000000";
        startWatermark(stuCode, phone);
    }
}

async function wipeSessionAndData(reason) {
    console.log("Wiping session and downloads. Reason: " + reason);
    
    // Clear student local storage session keys
    localStorage.removeItem("vp_session");
    
    // Clear IndexedDB video blobs if any exist
    try {
        const db = await initIndexedDB();
        const tx = db.transaction("videos", "readwrite");
        const store = tx.objectStore("videos");
        store.clear();
    } catch(e) {
        console.error("Error clearing IndexedDB videos:", e);
    }

    // DRM Security: Purge cached PDF documents from local vault
    if (typeof HawariPdfStorageEngine !== "undefined" && HawariPdfStorageEngine.clearAllCachedBookPdfs) {
        HawariPdfStorageEngine.clearAllCachedBookPdfs().catch(() => {});
    }
    
    // Invoke native bridge to wipe all physical downloads
    if (window.AndroidBridge && typeof window.AndroidBridge.wipeAllVideos === "function") {
        try {
            window.AndroidBridge.wipeAllVideos();
        } catch(e) {
            console.error("Error invoking AndroidBridge.wipeAllVideos:", e);
        }
    }

    // Force student logout UI update and redirect to Auth screen
    vpState.currentUser = null;
    vpState.activeCourse = null;
    stopWatermark();
    stopSessionValidityCheck();
    const player = document.getElementById("vp-main-video-player");
    if (player) {
        player.pause();
        if (player.dataset.objectUrl) {
            URL.revokeObjectURL(player.dataset.objectUrl);
            delete player.dataset.objectUrl;
        }
        player.removeAttribute("src");
        player.load();
    }
    
    showToast("Access Blocked", `Your session has been terminated: ${reason}`, "danger");
    
    // Route back to auth panel
    document.getElementById("vp-student-workspace").classList.add("hidden");
    document.getElementById("vp-auth-panel").classList.remove("hidden");
    window.location.hash = "#video-portal";
    window.handleVideoPortalRouting("video-portal");
}
window.wipeSessionAndData = wipeSessionAndData;

async function checkSessionValidity() {
    if (!vpState.currentUser || vpState.currentUser.role !== "student") return true;
    
    try {
        const email = vpState.currentUser.email;
        const courseId = vpState.currentUser.course_id;
        
        // Fetch current status via SECURITY DEFINER RPC (with dbGet fallback for local mode)
        let req = await supabaseRequest("rpc/vp_student_session_rpc", {
            method: "POST",
            body: JSON.stringify({ p_email: email, p_course_id: courseId })
        });
        if (!req || req.isNetworkError || typeof req.exists !== "boolean") {
            const checkReq = await dbGet("hawari_video_requests", `email=eq.${email}&course_id=eq.${courseId}`);
            req = (Array.isArray(checkReq) && checkReq.length > 0)
                ? { exists: true, status: checkReq[0].status, device_token: checkReq[0].device_token }
                : { exists: false };
        }
        if (!req.exists) {
            await wipeSessionAndData("Account deleted by administrator.");
            return false;
        }

        if (req.status !== "approved") {
            await wipeSessionAndData("Account is no longer active (status: " + String(req.status || "").toUpperCase() + ").");
            return false;
        }
        
        // If Android device, make sure device token matches or is set
        if (window.AndroidBridge && typeof window.AndroidBridge.getDeviceToken === "function") {
            const currentToken = window.AndroidBridge.getDeviceToken();
            if (req.device_token && req.device_token !== currentToken) {
                await wipeSessionAndData("Logged in on another device.");
                return false;
            }
        }
        return true;
    } catch (e) {
        console.error("Error during checkSessionValidity:", e);
        return true; // Don't wipe on random network error to allow offline use
    }
}
window.checkSessionValidity = checkSessionValidity;

let sessionValidityTimer = null;
function startSessionValidityCheck() {
    if (sessionValidityTimer) clearInterval(sessionValidityTimer);
    
    // Run immediately first
    checkSessionValidity();
    
    // Check every 30 seconds
    sessionValidityTimer = setInterval(async () => {
        const isValid = await checkSessionValidity();
        if (!isValid) {
            clearInterval(sessionValidityTimer);
            sessionValidityTimer = null;
        }
    }, 30000);
}
window.startSessionValidityCheck = startSessionValidityCheck;

function stopSessionValidityCheck() {
    if (sessionValidityTimer) {
        clearInterval(sessionValidityTimer);
        sessionValidityTimer = null;
    }
}
window.stopSessionValidityCheck = stopSessionValidityCheck;

let watermarkTimer = null;
function startWatermark(studentCode, phone) {
    const watermarkEl = document.getElementById("vp-moving-watermark");
    if (!watermarkEl) return;
    watermarkEl.innerText = `${studentCode} | ${phone}`;
    watermarkEl.classList.add("vp-watermark-active");
    
    if (watermarkTimer) clearInterval(watermarkTimer);
    watermarkTimer = setInterval(() => {
        const x = Math.floor(Math.random() * 70) + 5;
        const y = Math.floor(Math.random() * 70) + 5;
        watermarkEl.style.top = y + "%";
        watermarkEl.style.left = x + "%";
    }, 4000);
}

function stopWatermark() {
    if (watermarkTimer) {
        clearInterval(watermarkTimer);
        watermarkTimer = null;
    }
}

// Supabase Storage & IndexedDB Fallback helpers
async function uploadFileToSupabase(file, courseId, contentId, progressCallback) {
    const baseUrl = SUPABASE_CONFIG.url;
    const anonKey = SUPABASE_CONFIG.anonKey;
    
    const cleanUrl = baseUrl.replace(/\/$/, '');
    const cleanFileName = file.name.replace(/[^a-zA-Z0-9.]/g, '_');
    const path = `hawari_videos/${courseId}/${contentId}_${cleanFileName}`;
    const uploadUrl = `${cleanUrl}/storage/v1/object/${path}`;

    return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open("POST", uploadUrl, true);
        xhr.setRequestHeader("apikey", anonKey);
        const token = (state.currentUser && state.currentUser.token) ? state.currentUser.token : anonKey;
        xhr.setRequestHeader("Authorization", `Bearer ${token}`);
        xhr.setRequestHeader("Content-Type", file.type || "application/octet-stream");
        
        xhr.upload.onprogress = (e) => {
            if (e.lengthComputable) {
                const pct = Math.round((e.loaded / e.total) * 100);
                if (progressCallback) progressCallback(pct);
            }
        };

        xhr.onload = () => {
            if (xhr.status === 200 || xhr.status === 201) {
                const publicUrl = `${cleanUrl}/storage/v1/object/public/${path}`;
                resolve(publicUrl);
            } else {
                reject(new Error(`Upload failed with status ${xhr.status}: ${xhr.responseText}`));
            }
        };

        xhr.onerror = () => {
            reject(new Error("Network error during file upload to Supabase Storage."));
        };

        xhr.send(file);
    });
}

let dbInstance = null;
function initIndexedDB() {
    return new Promise((resolve, reject) => {
        if (dbInstance) return resolve(dbInstance);
        const request = indexedDB.open("hawari_video_db", 1);
        request.onupgradeneeded = (e) => {
            const db = e.target.result;
            if (!db.objectStoreNames.contains("videos")) {
                db.createObjectStore("videos");
            }
        };
        request.onsuccess = (e) => {
            dbInstance = e.target.result;
            resolve(dbInstance);
        };
        request.onerror = (e) => {
            reject(e.target.error);
        };
    });
}

async function saveVideoBlob(id, blob) {
    const db = await initIndexedDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction("videos", "readwrite");
        const store = tx.objectStore("videos");
        const request = store.put(blob, id);
        request.onsuccess = () => resolve(true);
        request.onerror = () => reject(request.error);
    });
}

async function getVideoBlob(id) {
    const db = await initIndexedDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction("videos", "readonly");
        const store = tx.objectStore("videos");
        const request = store.get(id);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

async function deleteVideoBlob(id) {
    const db = await initIndexedDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction("videos", "readwrite");
        const store = tx.objectStore("videos");
        const request = store.delete(id);
        request.onsuccess = () => resolve(true);
        request.onerror = () => reject(request.error);
    });
}

// ================= HAWARI BOOK & CANVAS ANNOTATOR ENGINE =================
let bookState = {
    currentPage: 1,
    numPages: 0,
    zoom: 1.0,
    fitMode: "normal", // "normal" | "fit-width" | "fit-page"
    activeTool: "pan", // "pan"|"select"|"pen"|"highlighter"|"text"|"underline"|"shape"|"laser"|"eraser"
    activeColor: "#2563eb",
    strokeSize: 2.5,
    penColor: "#2563eb",
    penSize: 2.5,
    penStyle: "ballpoint", // "ballpoint" | "fountain"
    highlighterColor: "#ffea00",
    highlighterSize: 20,
    highlighterOpacity: 0.60,
    highlighterStraightSnap: true,
    laserColor: "#ef4444",
    laserMode: "trail", // "trail" | "dot"
    eraserMode: "stroke", // "stroke" | "area"
    eraserSize: 22,
    shapeType: "arrow", // "arrow" | "rectangle" | "circle" | "line"
    shapeSize: 2.5,
    textFontSize: 17,
    stylusOnly: false,
    activePreset: null,
    selectedAnnotationIndex: null,
    annotations: {}, // { [pageNumber]: [annotationObj1, ...] }
    historyStack: {}, // { [pageNumber]: { undo: [], redo: [] } }
    bookmarks: [], // array of page numbers e.g. [1, 5, 12]
    extraPages: {}, // { [pageNumber]: 'blank' | 'lined' }
    blankPages: [], // [ { id, insertAfterPdfPage, template, createdAt } ] (Max 20 per book per user)
    virtualPageMap: [], // list of virtual pages { type: 'pdf'|'blank', ... }
    activeBookFile: null, // Dynamic active book object. NO DEFAULT 120-page dummy fallback!
    userProgressMap: {}
};

const BOOK_TOOL_PALETTES = {
    ink: [
        { color: "#2563eb", title: "Royal Blue" },
        { color: "#0f172a", title: "Ink Black" },
        { color: "#dc2626", title: "Crimson Red" },
        { color: "#059669", title: "Emerald Green" },
        { color: "#7c3aed", title: "Violet Ink" }
    ],
    highlighter: [
        { color: "#ffea00", title: "Fluorescent Yellow" },
        { color: "#00e676", title: "Fluorescent Green" },
        { color: "#ff3d8b", title: "Fluorescent Pink" },
        { color: "#00b8ff", title: "Fluorescent Cyan" },
        { color: "#ff7300", title: "Fluorescent Orange" },
        { color: "#a855f7", title: "Fluorescent Violet" }
    ],
    laser: [
        { color: "#ef4444", title: "Red Laser" },
        { color: "#22c55e", title: "Green Laser" },
        { color: "#3b82f6", title: "Blue Laser" },
        { color: "#ec4899", title: "Magenta Laser" }
    ]
};

const BOOK_QUICK_PRESETS = {
    "blue-pen": { tool: "pen", color: "#2563eb", size: 2, penStyle: "ballpoint" },
    "red-pen": { tool: "pen", color: "#dc2626", size: 2.5, penStyle: "ballpoint" },
    "yellow-hl": { tool: "highlighter", color: "#ffea00", size: 20 }
};

function getBookToolColor(tool = bookState.activeTool) {
    if (tool === "highlighter") return bookState.highlighterColor || "#ffea00";
    if (tool === "laser") return bookState.laserColor || "#ef4444";
    return bookState.penColor || bookState.activeColor || "#2563eb";
}

function setBookToolColor(color, tool = bookState.activeTool) {
    if (!color) return;
    if (tool === "highlighter") bookState.highlighterColor = color;
    else if (tool === "laser") bookState.laserColor = color;
    else bookState.penColor = color;
    bookState.activeColor = color;
    bookState.activePreset = null;
    updateQuickPresetHighlight();
}

function syncBookOverlayCanvasSizes(pixelW, pixelH, cssW, cssH) {
    const ids = ["book-pdf-canvas", "book-highlighter-canvas", "book-annotation-canvas", "book-live-canvas"];
    ids.forEach(id => {
        const el = document.getElementById(id);
        if (!el) return;
        el.width = pixelW;
        el.height = pixelH;
        el.style.width = cssW + "px";
        el.style.height = cssH + "px";
    });
    const textLayer = document.getElementById("book-inline-text-layer");
    if (textLayer) {
        textLayer.style.width = cssW + "px";
        textLayer.style.height = cssH + "px";
    }
    const stack = document.getElementById("book-canvas-stack");
    if (stack) {
        stack.style.width = cssW + "px";
        stack.style.height = cssH + "px";
    }
}

function getBookBasePageDims(canvasEl) {
    const zoom = bookState.zoom || 1.0;
    const cssW = canvasEl && canvasEl.style.width ? parseFloat(canvasEl.style.width) : (canvasEl ? canvasEl.getBoundingClientRect().width : 794);
    const cssH = canvasEl && canvasEl.style.height ? parseFloat(canvasEl.style.height) : (canvasEl ? canvasEl.getBoundingClientRect().height : 1123);
    return {
        width: (cssW || 794) / zoom,
        height: (cssH || 1123) / zoom
    };
}

function updateQuickPresetHighlight() {
    document.querySelectorAll("#book-quick-presets .book-preset-chip").forEach(chip => {
        chip.classList.toggle("active", chip.dataset.preset === bookState.activePreset);
    });
}

function applyBookQuickPreset(presetId) {
    const p = BOOK_QUICK_PRESETS[presetId];
    if (!p) return;
    bookState.activePreset = presetId;
    bookState.activeTool = p.tool;
    if (p.tool === "highlighter") {
        bookState.highlighterColor = p.color;
        bookState.highlighterSize = p.size;
    } else {
        bookState.penColor = p.color;
        bookState.penSize = p.size;
        if (p.penStyle) bookState.penStyle = p.penStyle;
    }
    bookState.activeColor = p.color;
    bookState.strokeSize = p.size;

    document.querySelectorAll(".book-tool-btn").forEach(b => b.classList.remove("active"));
    const targetBtn = document.getElementById(`btn-tool-${p.tool}`);
    if (targetBtn) targetBtn.classList.add("active");

    closeBookInlineTextEditor(true);
    clearBookSelectionUI();
    updateBookViewportCursor(p.tool);
    updateBookToolContextUI(p.tool);
    updateQuickPresetHighlight();
}

// Smooth Ramer-Douglas-Peucker point simplification (~65-80% fewer saved points with smooth curves)
function perpendicularPointDist(pt, lineStart, lineEnd) {
    const dx = lineEnd.x - lineStart.x;
    const dy = lineEnd.y - lineStart.y;
    const magSq = dx * dx + dy * dy;
    if (magSq === 0) return Math.hypot(pt.x - lineStart.x, pt.y - lineStart.y);
    const t = Math.max(0, Math.min(1, ((pt.x - lineStart.x) * dx + (pt.y - lineStart.y) * dy) / magSq));
    return Math.hypot(pt.x - (lineStart.x + t * dx), pt.y - (lineStart.y + t * dy));
}

function simplifyPointsRDP(points, epsilon = 0.65) {
    if (!Array.isArray(points) || points.length <= 2) return points ? points.slice() : [];
    const stack = [[0, points.length - 1]];
    const keep = new Uint8Array(points.length);
    keep[0] = 1;
    keep[points.length - 1] = 1;

    while (stack.length > 0) {
        const [start, end] = stack.pop();
        if (end - start <= 1) continue;
        let maxDist = 0;
        let maxIdx = -1;
        for (let i = start + 1; i < end; i++) {
            const d = perpendicularPointDist(points[i], points[start], points[end]);
            if (d > maxDist) {
                maxDist = d;
                maxIdx = i;
            }
        }
        if (maxDist > epsilon && maxIdx !== -1) {
            keep[maxIdx] = 1;
            stack.push([start, maxIdx], [maxIdx, end]);
        }
    }

    const out = [];
    for (let i = 0; i < points.length; i++) {
        if (keep[i]) {
            out.push({
                x: Math.round(points[i].x * 2) / 2,
                y: Math.round(points[i].y * 2) / 2
            });
        }
    }
    return out;
}

// Geometric Hold-to-Shape detector (straight line, circle/ellipse, rectangle)
function detectGeometricShape(points) {
    if (!Array.isArray(points) || points.length < 5) return null;
    const first = points[0];
    const last = points[points.length - 1];

    let totalLen = 0;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i < points.length; i++) {
        const pt = points[i];
        if (pt.x < minX) minX = pt.x;
        if (pt.y < minY) minY = pt.y;
        if (pt.x > maxX) maxX = pt.x;
        if (pt.y > maxY) maxY = pt.y;
        if (i > 0) {
            totalLen += Math.hypot(pt.x - points[i - 1].x, pt.y - points[i - 1].y);
        }
    }
    if (totalLen < 28) return null;

    const chord = Math.hypot(last.x - first.x, last.y - first.y);
    const bboxW = maxX - minX;
    const bboxH = maxY - minY;
    const bboxArea = bboxW * bboxH;

    // 1. Check straight line (open path with tiny perpendicular deviation)
    if (chord > 24) {
        let maxDev = 0;
        for (let i = 1; i < points.length - 1; i++) {
            const d = perpendicularPointDist(points[i], first, last);
            if (d > maxDev) maxDev = d;
        }
        if (maxDev < Math.max(8, chord * 0.095) && totalLen < chord * 1.25) {
            let x1 = first.x, y1 = first.y, x2 = last.x, y2 = last.y;
            const angleDeg = Math.abs(Math.atan2(y2 - y1, x2 - x1) * 180 / Math.PI);
            if (angleDeg < 7 || angleDeg > 173) {
                const avgY = (y1 + y2) / 2;
                y1 = avgY;
                y2 = avgY;
            } else if (Math.abs(angleDeg - 90) < 7) {
                const avgX = (x1 + x2) / 2;
                x1 = avgX;
                x2 = avgX;
            }
            return { type: "line", x: x1, y: y1, toX: x2, toY: y2 };
        }
    }

    // 2. Check closed shapes (circle/ellipse vs rectangle)
    if (chord < totalLen * 0.34 && bboxW > 18 && bboxH > 18 && bboxArea > 320) {
        // Compute polygon area via shoelace formula
        let area2 = 0;
        for (let i = 0; i < points.length; i++) {
            const a = points[i];
            const b = points[(i + 1) % points.length];
            area2 += a.x * b.y - b.x * a.y;
        }
        const polyArea = Math.abs(area2) / 2;
        const areaRatio = polyArea / bboxArea;

        // Compute normalized radial variance around ellipse fit
        const cx = (minX + maxX) / 2;
        const cy = (minY + maxY) / 2;
        const rx = bboxW / 2;
        const ry = bboxH / 2;
        let radialSum = 0;
        const rList = [];
        for (let i = 0; i < points.length; i++) {
            const nx = (points[i].x - cx) / rx;
            const ny = (points[i].y - cy) / ry;
            const r = Math.hypot(nx, ny);
            rList.push(r);
            radialSum += r;
        }
        const rMean = radialSum / rList.length;
        const rVar = rList.reduce((acc, r) => acc + (r - rMean) * (r - rMean), 0) / rList.length;
        const rStd = Math.sqrt(rVar);

        if (areaRatio > 0.855 || (rStd > 0.145 && areaRatio > 0.72)) {
            return { type: "rectangle", x: minX, y: minY, width: bboxW, height: bboxH };
        }
        if (areaRatio >= 0.52 && rStd <= 0.19) {
            return { type: "circle", x: minX, y: minY, width: bboxW, height: bboxH };
        }
    }
    return null;
}

// Point-to-annotation hit testing for Smart Stroke Eraser & Select/Move Tool
function hitTestAnnotation(ann, pt, tolerance = 12) {
    if (!ann || !pt) return false;
    if (ann.type === "sticker" || ann.type === "note") {
        const b = getAnnotationBBox(ann);
        return pt.x >= b.x - 4 && pt.x <= b.x + b.width + 4 && pt.y >= b.y - 4 && pt.y <= b.y + b.height + 4;
    }
    if (ann.type === "text") {
        const b = getAnnotationBBox(ann);
        return pt.x >= b.x - 6 && pt.x <= b.x + b.width + 6 && pt.y >= b.y - 6 && pt.y <= b.y + b.height + 6;
    }
    if (ann.type === "underline" || ann.type === "strikethrough") {
        const yVal = ann.y || 0;
        const x1 = ann.x || 0;
        const x2 = ann.toX !== undefined ? ann.toX : x1;
        return perpendicularPointDist(pt, { x: x1, y: yVal }, { x: x2, y: yVal }) <= tolerance + ((ann.size || 3) / 2);
    }
    if (ann.type === "line" || ann.type === "arrow") {
        return perpendicularPointDist(
            pt,
            { x: ann.x || 0, y: ann.y || 0 },
            { x: ann.toX !== undefined ? ann.toX : (ann.x || 0), y: ann.toY !== undefined ? ann.toY : (ann.y || 0) }
        ) <= tolerance + ((ann.size || 3) / 2);
    }
    if (ann.type === "rectangle") {
        const x1 = ann.x, y1 = ann.y;
        const x2 = ann.x + (ann.width || 0), y2 = ann.y + (ann.height || 0);
        const minX = Math.min(x1, x2), maxX = Math.max(x1, x2);
        const minY = Math.min(y1, y2), maxY = Math.max(y1, y2);
        const nearTop = perpendicularPointDist(pt, { x: minX, y: minY }, { x: maxX, y: minY }) <= tolerance;
        const nearBottom = perpendicularPointDist(pt, { x: minX, y: maxY }, { x: maxX, y: maxY }) <= tolerance;
        const nearLeft = perpendicularPointDist(pt, { x: minX, y: minY }, { x: minX, y: maxY }) <= tolerance;
        const nearRight = perpendicularPointDist(pt, { x: maxX, y: minY }, { x: maxX, y: maxY }) <= tolerance;
        return nearTop || nearBottom || nearLeft || nearRight;
    }
    if (ann.type === "circle") {
        const rx = Math.max(4, Math.abs(ann.width || 0) / 2);
        const ry = Math.max(4, Math.abs(ann.height || 0) / 2);
        const cx = ann.x + (ann.width || 0) / 2;
        const cy = ann.y + (ann.height || 0) / 2;
        const normDist = Math.hypot((pt.x - cx) / rx, (pt.y - cy) / ry);
        const avgR = (rx + ry) / 2;
        const edgeErr = Math.abs(normDist - 1) * avgR;
        return edgeErr <= tolerance + 3;
    }
    if (ann.points && ann.points.length > 0) {
        const halfStroke = (ann.size || (ann.type === "highlighter" ? 18 : 3)) / 2;
        const thresh = tolerance + halfStroke;
        if (ann.points.length === 1) {
            return Math.hypot(pt.x - ann.points[0].x, pt.y - ann.points[0].y) <= thresh;
        }
        for (let i = 1; i < ann.points.length; i++) {
            if (perpendicularPointDist(pt, ann.points[i - 1], ann.points[i]) <= thresh) {
                return true;
            }
        }
    }
    return false;
}

function translateAnnotation(ann, dx, dy) {
    if (!ann) return;
    if (Array.isArray(ann.points) && ann.points.length > 0) {
        ann.points = ann.points.map(p => ({ x: p.x + dx, y: p.y + dy }));
    }
    if (ann.x !== undefined) ann.x += dx;
    if (ann.y !== undefined) ann.y += dy;
    if (ann.toX !== undefined) ann.toX += dx;
    if (ann.toY !== undefined) ann.toY += dy;
    if (ann.fromX !== undefined) ann.fromX += dx;
    if (ann.fromY !== undefined) ann.fromY += dy;
}

function getBlankPagesStorageKey() {
    const email = (state.currentUser && state.currentUser.email) ? state.currentUser.email.trim().toLowerCase() : "anon";
    const bookId = (bookState.activeBookFile && (bookState.activeBookFile.id || bookState.activeBookFile.file_title)) || "default_book";
    return `hawari_blank_pages_${state.activeGroup || 'infection'}_${email}_${bookId}`;
}

function loadSavedBlankPages() {
    try {
        const raw = localStorage.getItem(getBlankPagesStorageKey());
        if (raw) {
            const list = JSON.parse(raw);
            if (Array.isArray(list)) {
                bookState.blankPages = list;
                return;
            }
        }
        bookState.blankPages = [];
    } catch(e) {
        bookState.blankPages = [];
    }
}

function saveBlankPagesToStorage() {
    try {
        localStorage.setItem(getBlankPagesStorageKey(), JSON.stringify(bookState.blankPages || []));
    } catch(e) {}
}

function rebuildBookVirtualPages() {
    const realCount = (bookState.pdfDoc && bookState.pdfDoc.numPages)
        || (bookState.activeBookFile && (bookState.activeBookFile.total_pages || bookState.activeBookFile.numPages))
        || bookState.numPages
        || 1;
    const blankList = Array.isArray(bookState.blankPages) ? bookState.blankPages : [];
    
    const pages = [];
    for (let p = 1; p <= realCount; p++) {
        pages.push({ type: "pdf", pdfPage: p });
        blankList.filter(b => b.insertAfterPdfPage === p).forEach(b => {
            pages.push({ type: "blank", template: b.template || "lined", id: b.id, insertAfterPdfPage: p });
        });
    }
    blankList.filter(b => b.insertAfterPdfPage > realCount || b.insertAfterPdfPage === 0).forEach(b => {
        pages.push({ type: "blank", template: b.template || "lined", id: b.id, insertAfterPdfPage: realCount });
    });

    bookState.virtualPageMap = pages;
    bookState.numPages = pages.length;
}

function renderBlankScratchpadCanvas(blankInfo) {
    const pdfCanvas = document.getElementById("book-pdf-canvas");
    const animCanvas = document.getElementById("book-annotation-canvas");
    const stack = document.getElementById("book-canvas-stack");
    if (!pdfCanvas || !animCanvas || !stack) return;

    const baseWidth = 794;
    const baseHeight = 1123;
    const effectiveZoom = bookState.zoom || 1.0;
    const dpr = window.devicePixelRatio || 1.5;

    const displayWidth = Math.round(baseWidth * effectiveZoom);
    const displayHeight = Math.round(baseHeight * effectiveZoom);

    syncBookOverlayCanvasSizes(Math.round(displayWidth * dpr), Math.round(displayHeight * dpr), displayWidth, displayHeight);

    const ctx = pdfCanvas.getContext("2d");
    ctx.save();
    ctx.scale(effectiveZoom * dpr, effectiveZoom * dpr);

    // 1. Clean Paper Background
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, baseWidth, baseHeight);

    // 2. Paper Header & Info
    ctx.fillStyle = "#475569";
    ctx.font = "bold 13px Outfit, sans-serif";
    ctx.fillText("HAWARI MEDICAL COURSE NOTES — مسودة دراسية خاصة", 40, 36);

    ctx.fillStyle = "#94a3b8";
    ctx.font = "11px Inter, sans-serif";
    ctx.fillText(`Template: ${(blankInfo.template || 'lined').toUpperCase()} | Page ${bookState.currentPage} of ${bookState.numPages}`, baseWidth - 280, 36);

    ctx.strokeStyle = "#e2e8f0";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(40, 48);
    ctx.lineTo(baseWidth - 40, 48);
    ctx.stroke();

    const template = blankInfo.template || "lined";
    if (template === "lined" || template === "ruled") {
        ctx.strokeStyle = "#e2e8f0";
        ctx.lineWidth = 0.8;
        for (let y = 80; y < baseHeight - 40; y += 32) {
            ctx.beginPath();
            ctx.moveTo(40, y);
            ctx.lineTo(baseWidth - 40, y);
            ctx.stroke();
        }
        ctx.strokeStyle = "rgba(239, 68, 68, 0.35)";
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(90, 48);
        ctx.lineTo(90, baseHeight - 30);
        ctx.stroke();
    } else if (template === "grid") {
        ctx.strokeStyle = "rgba(226, 232, 240, 0.75)";
        ctx.lineWidth = 0.6;
        for (let x = 40; x < baseWidth - 40; x += 24) {
            ctx.beginPath();
            ctx.moveTo(x, 50);
            ctx.lineTo(x, baseHeight - 30);
            ctx.stroke();
        }
        for (let y = 60; y < baseHeight - 30; y += 24) {
            ctx.beginPath();
            ctx.moveTo(40, y);
            ctx.lineTo(baseWidth - 40, y);
            ctx.stroke();
        }
    } else if (template === "dotted") {
        ctx.fillStyle = "#cbd5e1";
        for (let x = 50; x < baseWidth - 40; x += 26) {
            for (let y = 70; y < baseHeight - 30; y += 26) {
                ctx.beginPath();
                ctx.arc(x, y, 1.2, 0, Math.PI * 2);
                ctx.fill();
            }
        }
    } else if (template === "cornell") {
        ctx.strokeStyle = "#94a3b8";
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(220, 48);
        ctx.lineTo(220, baseHeight - 160);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(40, baseHeight - 160);
        ctx.lineTo(baseWidth - 40, baseHeight - 160);
        ctx.stroke();

        ctx.fillStyle = "#94a3b8";
        ctx.font = "bold 11px Outfit, sans-serif";
        ctx.fillText("CUES / KEYWORDS", 50, 70);
        ctx.fillText("NOTES & DETAILS", 240, 70);
        ctx.fillText("SUMMARY", 50, baseHeight - 140);

        ctx.strokeStyle = "#e2e8f0";
        ctx.lineWidth = 0.8;
        for (let y = 90; y < baseHeight - 170; y += 30) {
            ctx.beginPath();
            ctx.moveTo(220, y);
            ctx.lineTo(baseWidth - 40, y);
            ctx.stroke();
        }
    }

    ctx.restore();
}

function updateBookToolContextUI(tool) {
    const paletteEl = document.getElementById("book-color-palette");
    const suboptEl = document.getElementById("book-tool-suboptions");
    const pickerEl = document.getElementById("book-custom-color-picker");
    const container = document.getElementById("book-stroke-size-container");

    const activePaletteKey = tool === "highlighter" ? "highlighter" : (tool === "laser" ? "laser" : "ink");
    const activeToolColor = getBookToolColor(tool);
    bookState.activeColor = activeToolColor;

    // 1. Render context-aware color dots (independent colors per tool!)
    if (paletteEl) {
        const list = BOOK_TOOL_PALETTES[activePaletteKey] || BOOK_TOOL_PALETTES.ink;
        paletteEl.style.display = (tool === "eraser" || tool === "pan" || tool === "select") ? "none" : "flex";
        paletteEl.innerHTML = "";
        list.forEach(item => {
            const dot = document.createElement("button");
            dot.type = "button";
            const isActive = item.color.toLowerCase() === activeToolColor.toLowerCase();
            dot.className = "color-dot" + (isActive ? " active" : "");
            dot.dataset.color = item.color;
            dot.title = item.title;
            dot.style.cssText = `background: ${item.color}; width: 20px; height: 20px; border-radius: 50%; border: ${isActive ? "2px solid white" : "1px solid rgba(148,163,184,0.65)"}; cursor: pointer;`;
            dot.onclick = () => {
                paletteEl.querySelectorAll(".color-dot").forEach(d => d.classList.remove("active"));
                dot.classList.add("active");
                setBookToolColor(item.color, bookState.activeTool);
                if (pickerEl) pickerEl.value = item.color;
            };
            paletteEl.appendChild(dot);
        });
    }
    if (pickerEl) {
        pickerEl.style.display = (tool === "eraser" || tool === "pan" || tool === "select") ? "none" : "inline-block";
        try { pickerEl.value = activeToolColor; } catch (e) {}
    }

    // 2. Render tool-specific sub-options pills
    if (suboptEl) {
        suboptEl.innerHTML = "";
        const makePill = (label, iconHtml, isActive, onClick, title = "") => {
            const b = document.createElement("button");
            b.type = "button";
            b.className = "book-subopt-pill" + (isActive ? " active" : "");
            b.innerHTML = `${iconHtml}${label}`;
            if (title) b.title = title;
            b.onclick = onClick;
            return b;
        };

        if (tool === "pen") {
            suboptEl.appendChild(makePill("عادي", "", (bookState.penStyle || "ballpoint") === "ballpoint", () => {
                bookState.penStyle = "ballpoint";
                updateBookToolContextUI("pen");
            }, "قلم حبر جاف ثابت السمك"));
            suboptEl.appendChild(makePill("حبر ناعم", "", bookState.penStyle === "fountain", () => {
                bookState.penStyle = "fountain";
                updateBookToolContextUI("pen");
            }, "قلم حبر متغير السمك حسب الضغط والسرعة"));
        } else if (tool === "highlighter") {
            suboptEl.appendChild(makePill(
                "خط مستقيم",
                `<i class="fa-solid fa-ruler-horizontal"></i> `,
                bookState.highlighterStraightSnap !== false,
                () => {
                    bookState.highlighterStraightSnap = !(bookState.highlighterStraightSnap !== false);
                    updateBookToolContextUI("highlighter");
                },
                "تعديل التظليل الأفقي تلقائياً لخط مستقيم نظيف"
            ));
            const curOp = Number(bookState.highlighterOpacity || 0.60);
            suboptEl.appendChild(makePill(
                "فوسفوري",
                "",
                curOp >= 0.54,
                () => {
                    bookState.highlighterOpacity = 0.60;
                    updateBookToolContextUI("highlighter");
                },
                "ألوان فوسفورية زاهية وواضحة"
            ));
            suboptEl.appendChild(makePill(
                "هادئ",
                "",
                curOp < 0.54,
                () => {
                    bookState.highlighterOpacity = 0.44;
                    updateBookToolContextUI("highlighter");
                },
                "درجة تظليل متوسطة وهادئة"
            ));
        } else if (tool === "laser") {
            suboptEl.appendChild(makePill("شعاع بذيل", "", (bookState.laserMode || "trail") === "trail", () => {
                bookState.laserMode = "trail";
                updateBookToolContextUI("laser");
            }, "خط ليزر متوهج يتلاشى بسلاسة"));
            suboptEl.appendChild(makePill("نقطة", "", bookState.laserMode === "dot", () => {
                bookState.laserMode = "dot";
                updateBookToolContextUI("laser");
            }, "مؤشر نقطة ليزر مركّز"));
        } else if (tool === "eraser") {
            suboptEl.appendChild(makePill("مسح الخط", "", (bookState.eraserMode || "stroke") === "stroke", () => {
                bookState.eraserMode = "stroke";
                updateBookToolContextUI("eraser");
            }, "لمسة واحدة تحذف الخط بالكامل وتقلل الحجم"));
            suboptEl.appendChild(makePill("جزئي", "", bookState.eraserMode === "area", () => {
                bookState.eraserMode = "area";
                updateBookToolContextUI("eraser");
            }, "مسح جزئي لمساحة محددة"));
        } else if (tool === "shape") {
            const shapes = [
                { id: "arrow", icon: "fa-arrow-right-long", label: "سهم" },
                { id: "rectangle", icon: "fa-regular fa-square", label: "مربع" },
                { id: "circle", icon: "fa-regular fa-circle", label: "دائرة" },
                { id: "line", icon: "fa-minus", label: "خط" }
            ];
            shapes.forEach(s => {
                const iconClass = s.icon.includes(" ") ? s.icon : `fa-solid ${s.icon}`;
                suboptEl.appendChild(makePill(s.label, `<i class="${iconClass}"></i> `, (bookState.shapeType || "arrow") === s.id, () => {
                    bookState.shapeType = s.id;
                    updateBookToolContextUI("shape");
                }));
            });
        }
    }

    // 3. Render size buttons tailored to active tool
    if (!container) return;
    let sizes = [1.5, 2.5, 4, 6];
    let currentSize = bookState.penSize || 2.5;
    let unit = "px";
    let showSizes = true;

    if (tool === "highlighter") {
        sizes = [14, 20, 28, 36];
        currentSize = bookState.highlighterSize || 20;
    } else if (tool === "eraser") {
        sizes = [14, 22, 34];
        currentSize = bookState.eraserSize || 22;
    } else if (tool === "text") {
        sizes = [14, 17, 21, 26];
        currentSize = bookState.textFontSize || 17;
    } else if (tool === "shape") {
        sizes = [2, 3, 4.5, 6];
        currentSize = bookState.shapeSize || 2.5;
    } else if (tool === "underline") {
        sizes = [2, 3, 4.5];
        currentSize = bookState.strokeSize || 3;
    } else if (tool === "pan" || tool === "select" || tool === "laser") {
        showSizes = false;
    }

    container.innerHTML = "";
    container.style.display = showSizes ? "flex" : "none";
    if (!showSizes) return;

    sizes.forEach(size => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "pen-size-btn" + (Number(size) === Number(currentSize) ? " active" : "");
        btn.dataset.size = size;
        btn.innerText = `${size}${unit}`;
        btn.onclick = () => {
            container.querySelectorAll(".pen-size-btn").forEach(b => b.classList.remove("active"));
            btn.classList.add("active");
            if (tool === "highlighter") {
                bookState.highlighterSize = size;
            } else if (tool === "eraser") {
                bookState.eraserSize = size;
            } else if (tool === "text") {
                bookState.textFontSize = size;
            } else if (tool === "shape") {
                bookState.shapeSize = size;
            } else {
                bookState.penSize = size;
            }
            bookState.strokeSize = size;
            bookState.activePreset = null;
            updateQuickPresetHighlight();
        };
        container.appendChild(btn);
    });
}

function updateStrokeSizeButtons(tool) {
    updateBookToolContextUI(tool);
}

// ================= CANVAS ANNOTATOR HISTORY & UNDO / REDO ENGINE =================
function saveHistoryState(page) {
    if (!page) page = bookState.currentPage;
    if (!bookState.historyStack) bookState.historyStack = {};
    if (!bookState.historyStack[page]) {
        bookState.historyStack[page] = { undo: [], redo: [] };
    }
    const currentAnn = bookState.annotations[page] ? JSON.parse(JSON.stringify(bookState.annotations[page])) : [];
    bookState.historyStack[page].undo.push(currentAnn);
    if (bookState.historyStack[page].undo.length > 25) {
        bookState.historyStack[page].undo.shift();
    }
    bookState.historyStack[page].redo = [];
}
window.saveHistoryState = saveHistoryState;

function undoBookPageAction() {
    const page = bookState.currentPage;
    if (!bookState.historyStack || !bookState.historyStack[page] || !bookState.historyStack[page].undo || !bookState.historyStack[page].undo.length) {
        showToast("Undo", "No previous actions to undo on this page.", "info");
        return;
    }
    const currentAnn = bookState.annotations[page] ? JSON.parse(JSON.stringify(bookState.annotations[page])) : [];
    if (!bookState.historyStack[page].redo) bookState.historyStack[page].redo = [];
    bookState.historyStack[page].redo.push(currentAnn);
    const prevState = bookState.historyStack[page].undo.pop();
    bookState.annotations[page] = prevState || [];
    clearBookSelectionUI();
    saveBookPageAnnotationToCloud(page);
    redrawCurrentPageAnnotations();
    showToast("Undo", `Reverted last change on Page ${page}`, "info");
}
window.undoBookPageAction = undoBookPageAction;

function redoBookPageAction() {
    const page = bookState.currentPage;
    if (!bookState.historyStack || !bookState.historyStack[page] || !bookState.historyStack[page].redo || !bookState.historyStack[page].redo.length) {
        showToast("Redo", "No actions to redo on this page.", "info");
        return;
    }
    const currentAnn = bookState.annotations[page] ? JSON.parse(JSON.stringify(bookState.annotations[page])) : [];
    if (!bookState.historyStack[page].undo) bookState.historyStack[page].undo = [];
    bookState.historyStack[page].undo.push(currentAnn);
    const nextState = bookState.historyStack[page].redo.pop();
    bookState.annotations[page] = nextState || [];
    clearBookSelectionUI();
    saveBookPageAnnotationToCloud(page);
    redrawCurrentPageAnnotations();
    showToast("Redo", `Redid last action on Page ${page}`, "info");
}
window.redoBookPageAction = redoBookPageAction;

// Check if a user email is authorized for Hawari Book access

// Centralized Access Level Calculator (Resilient with Zero False-Negatives)
function getBookAccessLevel(user) {
    if (!user || !user.email) return { isFullGrant: false, maxPage: 10 };
    
    const cleanEmail = user.email.trim().toLowerCase();
    const isAdmin = (user && (user.role === "admin" || user.role === "instructor" || user.is_admin === true)) || isUserAdmin(user);
    
    // Check direct flags on user object if available
    let isGranted = Boolean(user.is_book_authorized || user.book_access || user.has_full_book);
    
    if (!isGranted && Array.isArray(state.grantedBookUsers) && state.grantedBookUsers.length > 0) {
        isGranted = state.grantedBookUsers.some(e => String(e).trim().toLowerCase() === cleanEmail);
    }
    if (!isGranted) {
        try {
            const cached = localStorage.getItem(getGroupKey("hawari_granted_book_users"));
            if (cached) {
                const list = JSON.parse(cached);
                if (Array.isArray(list) && list.length > 0) {
                    isGranted = list.some(e => String(e).trim().toLowerCase() === cleanEmail);
                }
            }
        } catch (e) {}
    }

    if (isAdmin || isGranted) {
        return { isFullGrant: true, maxPage: bookState.numPages || 9999 };
    }
    return { isFullGrant: false, maxPage: Math.min(10, bookState.numPages || 10) };
}

function isUserBookAuthorized(user) {
    return getBookAccessLevel(user).isFullGrant;
}

// Fetch Granted Users List / Per-Student Access Check (Zero stale 24h lockout + minimal egress)
async function fetchGrantedUsersList(forceRefresh = false) {
    const group = (state.activeGroup || "infection").toLowerCase().trim();
    const cacheKey = getGroupKey("hawari_granted_book_users");
    const timeKey = getGroupKey("hawari_granted_book_users_time");
    const now = Date.now();

    const currentUser = state.currentUser;
    const isAdmin = isUserAdmin(currentUser);

    // Per-student lightweight RPC path (~80 bytes): never locks student out for 24h
    if (currentUser && currentUser.email && !isAdmin) {
        const cleanEmail = currentUser.email.trim().toLowerCase();
        const lastFetch = Number(localStorage.getItem(timeKey)) || 0;
        let cachedList = [];
        try {
            const raw = localStorage.getItem(cacheKey);
            if (raw) {
                const parsed = JSON.parse(raw);
                if (Array.isArray(parsed)) cachedList = parsed;
            }
        } catch (e) {}

        const alreadyCachedGranted = cachedList.some(e => String(e).trim().toLowerCase() === cleanEmail);
        const ttl = alreadyCachedGranted ? (15 * 60 * 1000) : (30 * 1000);

        if (!forceRefresh && lastFetch > 0 && (now - lastFetch < ttl)) {
            state.grantedBookUsers = cachedList;
            return state.grantedBookUsers;
        }

        try {
            const res = await supabaseRequest("rpc/check_book_access_rpc", {
                method: "POST",
                body: JSON.stringify({ p_email: cleanEmail, p_group: group })
            });
            if (res && typeof res.granted === "boolean") {
                let nextList = cachedList.filter(e => String(e).trim().toLowerCase() !== cleanEmail);
                if (res.granted) {
                    nextList.push(cleanEmail);
                }
                state.grantedBookUsers = nextList;
                localStorage.setItem(cacheKey, JSON.stringify(nextList));
                localStorage.setItem(timeKey, String(Date.now()));
                return state.grantedBookUsers;
            }
        } catch (e) {
            console.warn("[FullGrant] check_book_access_rpc fallback:", e.message);
        }
        state.grantedBookUsers = cachedList;
        return state.grantedBookUsers;
    }

    if (!forceRefresh) {
        const lastFetch = Number(localStorage.getItem(timeKey)) || 0;
        if (now - lastFetch < 60 * 1000) {
            const cached = localStorage.getItem(cacheKey);
            if (cached) {
                try {
                    const parsed = JSON.parse(cached);
                    if (Array.isArray(parsed) && parsed.length > 0) {
                        state.grantedBookUsers = parsed;
                        return state.grantedBookUsers;
                    }
                } catch (e) {}
            }
        }
    }

    try {
        let fetchedList = null;
        if (isAdmin && currentUser && currentUser.email) {
            try {
                const rpcRes = await supabaseRequest("rpc/admin_book_access_rpc", {
                    method: "POST",
                    body: JSON.stringify({
                        p_admin_email: currentUser.email.trim().toLowerCase(),
                        p_admin_hash: currentUser.password || "",
                        p_action: "list",
                        p_target_email: "",
                        p_group: group
                    })
                });
                if (rpcRes && rpcRes.success && Array.isArray(rpcRes.emails)) {
                    fetchedList = rpcRes.emails;
                }
            } catch (rpcErr) {
                console.warn("[FullGrant] admin_book_access_rpc list fallback:", rpcErr);
            }
        }

        if (Array.isArray(fetchedList)) {
            state.grantedBookUsers = fetchedList;
            localStorage.setItem(cacheKey, JSON.stringify(state.grantedBookUsers));
            localStorage.setItem(timeKey, String(Date.now()));
        } else {
            const rows = await supabaseRequest("hawari_book_access?select=email,status");
            const activeTag = `::${group}`;
            if (rows && Array.isArray(rows)) {
                const filtered = [];
                rows.forEach(r => {
                    if (!r || !r.email) return;
                    const em = r.email.trim().toLowerCase();
                    if (em.endsWith(activeTag.toLowerCase())) {
                        const pureEmail = em.slice(0, -activeTag.length).trim().toLowerCase();
                        if (pureEmail && !filtered.includes(pureEmail)) filtered.push(pureEmail);
                    } else if (!em.includes("::") && group === "infection") {
                        // Backward-compatibility: Untagged legacy rows belong to infection
                        if (!filtered.includes(em)) filtered.push(em);
                    }
                });
                state.grantedBookUsers = filtered;
                localStorage.setItem(cacheKey, JSON.stringify(state.grantedBookUsers));
                localStorage.setItem(timeKey, String(Date.now()));
            } else {
                // Anti-flicker: Never wipe existing authorized users if network returns non-array
                const cached = localStorage.getItem(cacheKey);
                if (cached) {
                    try {
                        const parsed = JSON.parse(cached);
                        if (Array.isArray(parsed) && parsed.length > 0) {
                            state.grantedBookUsers = parsed;
                        }
                    } catch (parseErr) {}
                }
            }
        }
    } catch (e) {
        console.warn("[FullGrant] Could not fetch hawari_book_access table:", e.message);
        const cached = localStorage.getItem(cacheKey);
        if (cached) {
            try {
                const parsed = JSON.parse(cached);
                if (Array.isArray(parsed) && parsed.length > 0) {
                    state.grantedBookUsers = parsed;
                }
            } catch (err) {}
        }
    }
    renderGrantedUsersList();
}

function renderGrantedUsersList() {
    const listEl = document.getElementById("admin-book-authorized-list");
    const countEl = document.getElementById("admin-book-authorized-count");
    if (countEl) countEl.innerText = (state.grantedBookUsers || []).length;
    if (!listEl) return;

    listEl.innerHTML = "";
    if (!state.grantedBookUsers || state.grantedBookUsers.length === 0) {
        listEl.innerHTML = '<div style="padding: 15px; text-align: center; color: var(--text-muted); font-size: 0.85rem;">No Full Grant users added yet for this course.</div>';
        return;
    }

    state.grantedBookUsers.forEach(email => {
        const row = document.createElement("div");
        row.className = "flex-between";
        row.style.cssText = "padding: 10px 14px; background: var(--bg-secondary); border: 1px solid var(--border-color); border-radius: 8px;";
        row.innerHTML = `
            <span style="font-weight: 500; font-size: 0.85rem;"><i class="fa-solid fa-user-check" style="color: var(--color-success); margin-right: 6px;"></i> ${escapeHTML(email)}</span>
            <div style="display: flex; gap: 8px; align-items: center;">
                <span class="badge badge-success" style="font-size: 0.7rem;">FULL GRANT (${escapeHTML((state.activeGroup || '').toUpperCase())})</span>
                <button class="btn btn-danger" style="padding: 4px 10px; font-size: 0.75rem;" onclick="revokeStudentBookAccess('${escapeHTML(email)}')">
                    <i class="fa-solid fa-user-xmark"></i> Revoke
                </button>
            </div>
        `;
        listEl.appendChild(row);
    });
}

async function grantBookAccess(email) {
    if (!email) return false;
    const cleanEmail = email.trim().toLowerCase();
    const group = (state.activeGroup || "infection").toLowerCase().trim();
    const taggedEmail = `${cleanEmail}::${group}`;
    
    try {
        let grantedOk = false;
        if (state.currentUser && state.currentUser.email) {
            const rpcRes = await supabaseRequest("rpc/admin_book_access_rpc", {
                method: "POST",
                body: JSON.stringify({
                    p_admin_email: state.currentUser.email.trim().toLowerCase(),
                    p_admin_hash: state.currentUser.password || "",
                    p_action: "grant",
                    p_target_email: cleanEmail,
                    p_group: group
                })
            });
            if (rpcRes && rpcRes.success === true) {
                grantedOk = true;
            }
        }

        if (!grantedOk) {
            const payload = {
                email: taggedEmail,
                status: "active",
                granted_at: new Date().toISOString()
            };
            const dbRes = await supabaseRequest("hawari_book_access", {
                method: "POST",
                headers: { "Prefer": "resolution=merge-duplicates" },
                body: JSON.stringify(payload)
            });

            if (dbRes && dbRes.error) {
                console.error("[FullGrant] Grant failed:", dbRes.error);
                showToast("Grant Error", `Could not grant access: ${dbRes.error.message || JSON.stringify(dbRes.error)}`, "danger");
                return false;
            }
        }

        showToast("Full Grant Applied", `Full grant access granted to ${cleanEmail} for ${group.toUpperCase()}`, "success");
        if (!state.grantedBookUsers.includes(cleanEmail)) {
            state.grantedBookUsers.push(cleanEmail);
        }
        localStorage.setItem(getGroupKey("hawari_granted_book_users"), JSON.stringify(state.grantedBookUsers));
        renderGrantedUsersList();
        redrawBookCanvas();
        return true;
    } catch (e) {
        console.error("[FullGrant] Exception during grant:", e);
        showToast("Error", e.message || "Failed to grant access", "danger");
        return false;
    }
}

window.revokeStudentBookAccess = async function(email) {
    if (!email) return;
    const cleanEmail = email.trim().toLowerCase();
    const group = (state.activeGroup || "infection").toLowerCase().trim();
    const taggedEmail = `${cleanEmail}::${group}`;
    
    try {
        let revokedOk = false;
        if (state.currentUser && state.currentUser.email) {
            const rpcRes = await supabaseRequest("rpc/admin_book_access_rpc", {
                method: "POST",
                body: JSON.stringify({
                    p_admin_email: state.currentUser.email.trim().toLowerCase(),
                    p_admin_hash: state.currentUser.password || "",
                    p_action: "revoke",
                    p_target_email: cleanEmail,
                    p_group: group
                })
            });
            if (rpcRes && rpcRes.success === true) {
                revokedOk = true;
            }
        }

        if (!revokedOk) {
            await supabaseRequest(`hawari_book_access?email=in.("${encodeURIComponent(taggedEmail)}","${encodeURIComponent(cleanEmail)}")`, {
                method: "DELETE"
            });
        }

        state.grantedBookUsers = state.grantedBookUsers.filter(e => e.toLowerCase() !== cleanEmail);
        localStorage.setItem(getGroupKey("hawari_granted_book_users"), JSON.stringify(state.grantedBookUsers));
        showToast("Access Revoked", `Full grant access revoked for ${cleanEmail} (${state.activeGroup})`, "info");
        renderGrantedUsersList();
        
        // Immediately enforce page 10 limit if revoked user is active
        if (state.currentUser && state.currentUser.email.toLowerCase() === cleanEmail) {
            if (bookState.currentPage > 10) {
                bookState.currentPage = 10;
            }
        }
        redrawBookCanvas();
    } catch (e) {
        console.error("[FullGrant] Exception during revoke:", e);
        showToast("Error", e.message || "Failed to revoke access", "danger");
    }
};

// ==========================================
// RESTORED HAWARI BOOK UTILITIES & SYNC
// ==========================================

function initBookDrmProtection() {
    const bookView = document.getElementById("hawari-book-view");
    const viewport = document.getElementById("book-canvas-viewport");
    const stack = document.getElementById("book-canvas-stack");
    if (!bookView || bookView.dataset.drmBound) return;
    bookView.dataset.drmBound = "true";

    // 1. Context Menu & Selection Blocker
    bookView.addEventListener("contextmenu", (e) => e.preventDefault());
    bookView.addEventListener("copy", (e) => e.preventDefault());
    bookView.addEventListener("cut", (e) => e.preventDefault());
    bookView.addEventListener("dragstart", (e) => e.preventDefault());

    // 2. Keyboard Shortcut Blocker (Ctrl+P, Ctrl+S, Ctrl+U, F12, PrintScreen)
    window.addEventListener("keydown", (e) => {
        if (!state.activeView || state.activeView !== "hawari-book") return;
        const key = e.key ? e.key.toLowerCase() : "";
        if (
            (e.ctrlKey && (key === "p" || key === "s" || key === "u")) ||
            (e.ctrlKey && e.shiftKey && key === "i") ||
            key === "f12" ||
            key === "printscreen"
        ) {
            e.preventDefault();
            e.stopPropagation();
            showToast("حماية المحتوى", "نسخ أو طباعة كتاب Hawari غير متاح لحماية حقوق الطبع.", "warning");
            return false;
        }

        // Undo / Redo Shortcuts
        if (e.ctrlKey && e.shiftKey && (key === "z" || key === "Z")) {
            e.preventDefault();
            redoBookPageAction();
        } else if (e.ctrlKey && key === "z") {
            e.preventDefault();
            undoBookPageAction();
        } else if (e.ctrlKey && key === "y") {
            e.preventDefault();
            redoBookPageAction();
        }
    });

    // 3. PrintScreen Keyup Interceptor & Flash DRM Shield
    window.addEventListener("keyup", (e) => {
        if (e.key === "PrintScreen" || e.code === "PrintScreen" || e.keyCode === 44) {
            const viewer = document.getElementById("book-viewer-workspace");
            if (viewer && !viewer.classList.contains("hidden")) {
                const flash = document.getElementById("drm-shield-flash");
                if (flash) {
                    flash.classList.add("active");
                    setTimeout(() => flash.classList.remove("active"), 800);
                }
                if (navigator.clipboard && navigator.clipboard.writeText) {
                    navigator.clipboard.writeText("Hawari Clinical Course - Protected Content").catch(() => {});
                }
                showToast("حماية المحتوى", "تم منع لقطة الشاشة لحماية حقوق كتاب Hawari.", "warning");
            }
        }
    });

    // 4. Screen Protection Auto-Blur on Window Focus Loss & Visibility Change (Screen Snipping Tool Blocker)
    const applyBlur = () => {
        const viewer = document.getElementById("book-viewer-workspace");
        if (viewer && !viewer.classList.contains("hidden")) {
            if (viewport) viewport.classList.add("drm-blurred");
            if (stack) stack.classList.add("drm-blurred");
        }
    };
    const removeBlur = () => {
        if (viewport) viewport.classList.remove("drm-blurred");
        if (stack) stack.classList.remove("drm-blurred");
    };

    window.addEventListener("blur", applyBlur);
    window.addEventListener("focus", removeBlur);
    document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "hidden") {
            applyBlur();
        } else {
            removeBlur();
        }
    });

    // 5. Populate Floating Student Email Watermark
    updateBookWatermark();
}

function updateBookWatermark() {
    const watermarkEl = document.getElementById("book-watermark-overlay");
    if (!watermarkEl) return;
    const email = state.currentUser ? (state.currentUser.email || "STUDENT-ACCESS") : "STUDENT-ACCESS";
    
    // Exactly 4 static watermarks positioned in a balanced 2x2 grid inside the book page
    watermarkEl.innerHTML = `
        <div style="position: absolute; top: 18%; left: 15%; transform: rotate(-25deg); pointer-events: none; user-select: none; font-weight: 700; font-size: 0.95rem; color: rgba(100, 116, 139, 0.18); letter-spacing: 1px; font-family: Outfit, sans-serif;">
            ${escapeHTML(email)}
        </div>
        <div style="position: absolute; top: 18%; right: 15%; transform: rotate(-25deg); pointer-events: none; user-select: none; font-weight: 700; font-size: 0.95rem; color: rgba(100, 116, 139, 0.18); letter-spacing: 1px; font-family: Outfit, sans-serif;">
            ${escapeHTML(email)}
        </div>
        <div style="position: absolute; top: 68%; left: 15%; transform: rotate(-25deg); pointer-events: none; user-select: none; font-weight: 700; font-size: 0.95rem; color: rgba(100, 116, 139, 0.18); letter-spacing: 1px; font-family: Outfit, sans-serif;">
            ${escapeHTML(email)}
        </div>
        <div style="position: absolute; top: 68%; right: 15%; transform: rotate(-25deg); pointer-events: none; user-select: none; font-weight: 700; font-size: 0.95rem; color: rgba(100, 116, 139, 0.18); letter-spacing: 1px; font-family: Outfit, sans-serif;">
            ${escapeHTML(email)}
        </div>
    `;
}

function updateAdminActiveBookUI() {
    const container = document.getElementById("admin-active-book-info");
    const countBadge = document.getElementById("admin-books-count-badge");
    const oldBtn = document.getElementById("btn-admin-delete-book-pdf");
    if (oldBtn) oldBtn.style.display = "none";

    const books = state.books || [];
    const activeGroup = (state.activeGroup || "infection").toLowerCase();
    const groupBooks = books.filter(b => (b.group_name || "infection").toLowerCase() === activeGroup);

    if (countBadge) {
        countBadge.innerText = `${groupBooks.length} كتب`;
    }

    if (!container) return;

    if (groupBooks.length === 0) {
        container.innerHTML = `
            <div style="padding: 16px; background: var(--bg-primary); border-radius: 8px; text-align: center; color: var(--text-secondary); font-size: 0.85rem; border: 1px dashed var(--border-color);">
                <i class="fa-solid fa-book-open" style="margin-bottom: 8px; font-size: 1.4rem; display: block; opacity: 0.5;"></i>
                لا توجد كتب مرفوعة لهذا المساق حالياً. استخدم نموذج الرفع أعلاه لإضافة كتاب جديد.
            </div>
        `;
        return;
    }

    let html = `
        <div style="display: flex; flex-direction: column; gap: 8px; max-height: 280px; overflow-y: auto; padding-right: 4px;">
    `;

    groupBooks.forEach((book, index) => {
        const safeTitle = escapeHTML(book.title || "Untitled Book");
        const safeId = escapeHTML(book.id);
        const pages = book.total_pages || 1;
        const uploadDate = book.uploaded_at ? new Date(book.uploaded_at).toLocaleDateString('ar-EG', { month: 'short', day: 'numeric', year: 'numeric' }) : "";
        const isActiveBook = bookState.activeBookFile && bookState.activeBookFile.id === book.id;

        html += `
            <div style="display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 10px 12px; background: var(--bg-primary); border: 1px solid ${isActiveBook ? 'var(--primary-color)' : 'var(--border-color)'}; border-radius: 8px;">
                <div style="flex: 1; min-width: 0;">
                    <div style="display: flex; align-items: center; gap: 6px;">
                        <span style="font-weight: 600; color: var(--text-primary); font-size: 0.85rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">
                            <i class="fa-solid fa-file-pdf" style="color: var(--color-danger); margin-right: 4px;"></i> ${safeTitle}
                        </span>
                        ${isActiveBook ? '<span class="badge badge-success" style="font-size: 0.65rem; padding: 2px 6px;">نشط حالياً</span>' : ''}
                    </div>
                    <div style="font-size: 0.75rem; color: var(--text-secondary); margin-top: 3px;">
                        <span><i class="fa-solid fa-file-lines"></i> ${pages} صفحة</span>
                        ${uploadDate ? `<span style="margin: 0 6px;">•</span><span>${uploadDate}</span>` : ""}
                    </div>
                </div>
                <div style="display: flex; gap: 6px; align-items: center;">
                    <button type="button" class="btn btn-secondary btn-sm" onclick="openBook('${safeId}')" title="فتح ومعاينة الكتاب" style="padding: 5px 10px; font-size: 0.75rem; border-radius: 6px;">
                        <i class="fa-solid fa-eye"></i> فتح
                    </button>
                    <button type="button" class="btn btn-danger btn-sm" onclick="deleteAdminBook('${safeId}', '${safeTitle.replace(/'/g, "\\'")}')" title="حذف الكتاب نهائياً من المكتبة" style="padding: 5px 10px; font-size: 0.75rem; border-radius: 6px;">
                        <i class="fa-solid fa-trash-can"></i>
                    </button>
                </div>
            </div>
        `;
    });

    html += `</div>`;
    container.innerHTML = html;
}

// Fetch list of books from Supabase / localStorage with course-awareness & race condition protection
let _activeBookFetchId = 0;

async function fetchBookLibraryData(targetGroup = null, forceRefresh = false) {
    const requestedGroup = (targetGroup || state.activeGroup || "infection").toLowerCase().trim();
    const currentFetchId = ++_activeBookFetchId;
    const anonKey = SUPABASE_CONFIG.anonKey;
    const timeKey = "hawari_books_time_" + requestedGroup;
    const now = Date.now();

    if (!forceRefresh) {
        const lastFetch = Number(localStorage.getItem(timeKey)) || 0;
        if (now - lastFetch < 24 * 60 * 60 * 1000) {
            const local = localStorage.getItem("hawari_books_" + requestedGroup);
            if (local) {
                try {
                    const parsed = JSON.parse(local);
                    if (Array.isArray(parsed) && parsed.length > 0) {
                        state.books = parsed;
                        updateAdminActiveBookUI();
                        return state.books;
                    }
                } catch(e){}
            }
        }
    }

    console.log(`[BookDebug] Fetching books from Supabase for: ${requestedGroup} (Fetch ID: ${currentFetchId})`);

    let collectedBooks = [];
    let serverSuccess = false;

    // Strategy A: Query hawari_book_files table via proxy/fallback
    try {
        const resA = await fetchSupabaseWithFallback(`/rest/v1/hawari_book_files?group_name=eq.${encodeURIComponent(requestedGroup)}&order=uploaded_at.desc`, {
            headers: { "apikey": anonKey, "Authorization": `Bearer ${anonKey}` }
        });
        if (resA.ok) {
            const dataA = await resA.json();
            if (Array.isArray(dataA)) {
                serverSuccess = true;
                const activeOnly = dataA.filter(b => (!b.status || b.status === "active") && (b.group_name || "infection").toLowerCase().trim() === requestedGroup);
                collectedBooks.push(...activeOnly);
                console.log(`[BookDebug] Supabase returned: ${activeOnly.length} books for ${requestedGroup}`);
            }
        } else {
            console.warn(`[BookDebug] Strategy A (hawari_book_files) response not ok: ${resA.status}`);
        }
    } catch (eA) {
        console.warn("[BookDebug] Strategy A warning:", eA.message);
    }

    // Strategy B is deprecated: hawari_book_files is the Single Source of Truth (SSOT)
    // Legacy fallback to hawari_users.report_task_progress.books has been eliminated to prevent ghost/zombie book revival.

    // Deduplicate collected books by ID and Title
    const uniqueMap = new Map();
    collectedBooks.forEach(b => {
        if (b && b.id && !uniqueMap.has(b.id)) {
            uniqueMap.set(b.id, b);
        }
    });

    const finalBooks = Array.from(uniqueMap.values());

    // Race condition check: Verify active course didn't change while awaiting fetch
    const currentActive = (state.activeGroup || "infection").toLowerCase().trim();
    if (currentActive !== requestedGroup) {
        console.log(`[BookDebug] Ignoring stale response for: ${requestedGroup}, current group: ${currentActive}`);
        // Still save to local storage for the requested group so it's ready when user returns
        if (serverSuccess || finalBooks.length > 0) {
            try {
                localStorage.setItem("hawari_books_" + requestedGroup, JSON.stringify(finalBooks));
            } catch(e){}
        }
        return state.books;
    }

    if (serverSuccess || finalBooks.length > 0) {
        state.books = finalBooks;
        try {
            localStorage.setItem("hawari_books_" + requestedGroup, JSON.stringify(state.books));
            localStorage.setItem("hawari_books_time_" + requestedGroup, String(Date.now()));
        } catch(err){}
    } else {
        // Fallback to local cache only if server could not be reached
        const local = localStorage.getItem("hawari_books_" + requestedGroup);
        if (local) {
            try {
                const parsed = JSON.parse(local);
                if (Array.isArray(parsed)) {
                    state.books = parsed.filter(b => (b.group_name || "infection").toLowerCase().trim() === requestedGroup);
                }
            } catch(e){}
        }
    }

    console.log(`[BookDebug] fetchBookLibraryData FINISHED for ${requestedGroup} — state.books count: ${state.books.length}`);
    updateAdminActiveBookUI();
    return state.books;
}

// Save user reading progress for active book (debounced to save traffic)
let saveProgressTimeout = null;
async function saveUserBookProgress() {
    if (!state.currentUser || !bookState.activeBookFile) return;

    const docId = bookState.activeBookFile.id;
    const page = bookState.currentPage;
    const email = state.currentUser.email.trim().toLowerCase();
    const group = (state.activeGroup || "infection").toLowerCase();

    // Immediately save to LocalStorage (local first)
    localStorage.setItem(`hawari_progress_${email}_${docId}`, page.toString());

    // Debounce the Supabase DB write by 3 seconds
    if (saveProgressTimeout) clearTimeout(saveProgressTimeout);
    saveProgressTimeout = setTimeout(async () => {
        const payload = {
            email: email,
            document_id: docId,
            last_page: page,
            total_pages: bookState.numPages || 1,
            group_name: group,
            updated_at: new Date().toISOString()
        };

        try {
            const result = await supabaseRequest("hawari_user_book_progress?on_conflict=email,document_id", {
                method: "POST",
                headers: { "Prefer": "resolution=merge-duplicates" },
                body: JSON.stringify(payload)
            });
            if (result && result.success === false) {
                console.warn(`[BookProgress] Cloud sync returned error (${result.status}):`, result.error);
            } else {
                console.log(`[BookProgress] Debounced sync: Saved page progress ${page} of ${docId} to cloud.`);
            }
        } catch (e) {
            console.warn("[BookProgress] Debounced sync fallback:", e);
        }
    }, 3000);
}

async function fetchUserBookProgress(bookId) {
    if (!state.currentUser || !bookId) return 1;
    const email = state.currentUser.email.trim().toLowerCase();

    // 1. Try to fetch latest reading progress from cloud
    try {
        const query = `hawari_user_book_progress?email=eq.${encodeURIComponent(email)}&document_id=eq.${encodeURIComponent(bookId)}&select=last_page`;
        const rows = await supabaseRequest(query);
        if (Array.isArray(rows) && rows.length > 0 && rows[0].last_page) {
            const p = parseInt(rows[0].last_page, 10);
            if (!isNaN(p) && p >= 1) {
                localStorage.setItem(`hawari_progress_${email}_${bookId}`, p.toString());
                return p;
            }
        }
    } catch (e) {
        console.warn("[BookProgress] Cloud progress fetch fallback:", e);
    }

    // 2. Fallback to local storage if cloud is unreachable
    const local = localStorage.getItem(`hawari_progress_${email}_${bookId}`);
    if (local) {
        const p = parseInt(local, 10);
        if (!isNaN(p) && p >= 1) return p;
    }

    return 1;
}

// Render book cards inside book-library-grid
async function renderBookLibrary(filterCategory = "all", searchQuery = "", skipCloudFetch = false) {
    const gridEl = document.getElementById("book-library-grid");
    const emptyEl = document.getElementById("book-library-empty");
    if (!gridEl) {
        console.warn("[BookLibrary] renderBookLibrary ABORTED — book-library-grid element NOT FOUND in DOM");
        return;
    }

    const activeGroup = (state.activeGroup || "infection").toLowerCase().trim();
    console.log(`[BookDebug] renderBookLibrary CALLED — activeGroup: ${activeGroup}, filter: ${filterCategory}, skipCloud: ${skipCloudFetch}`);

    // Enforce role-based visibility for Admin Add Book controls
    const isAdmin = isUserAdmin(state.currentUser);
    const btnAdminAdd = document.getElementById("btn-admin-add-book");
    if (btnAdminAdd) {
        if (isAdmin) {
            btnAdminAdd.classList.remove("hidden");
        } else {
            btnAdminAdd.classList.add("hidden");
        }
    }
    document.querySelectorAll("#book-library-container .admin-only-btn").forEach(el => {
        if (isAdmin) {
            el.classList.remove("hidden");
        } else {
            el.classList.add("hidden");
        }
    });

    // 1. Local-first: Check if state.books has matching books for the current group
    let hasMatchingMemoryBooks = Array.isArray(state.books) && state.books.some(b => (b.group_name || "infection").toLowerCase().trim() === activeGroup);

    if (!hasMatchingMemoryBooks) {
        const local = localStorage.getItem("hawari_books_" + activeGroup);
        if (local) {
            try {
                const parsed = JSON.parse(local);
                if (Array.isArray(parsed) && parsed.length > 0) {
                    state.books = parsed.filter(b => (b.group_name || "infection").toLowerCase().trim() === activeGroup);
                    console.log(`[BookDebug] Pre-loaded from localStorage for instant render: ${state.books.length} books`);
                }
            } catch(e){}
        }
    }

    let booksList = (state.books || []).filter(b => (b.group_name || "infection").toLowerCase().trim() === activeGroup);

    // Apply search filter
    if (searchQuery && searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        booksList = booksList.filter(b => (b.title || "").toLowerCase().includes(q));
    }

    console.log(`[BookDebug] Local books count before cloud check: ${booksList.length}`);

    // CASE A: Cached/in-memory books exist -> render immediately, then refresh from cloud in background
    if (booksList.length > 0) {
        _renderBookCards(booksList, gridEl, emptyEl, filterCategory, searchQuery);
        updateAdminActiveBookUI();

        if (!skipCloudFetch) {
            fetchBookLibraryData(activeGroup).then((updatedBooks) => {
                const currentGroup = (state.activeGroup || "infection").toLowerCase().trim();
                if (currentGroup === activeGroup) {
                    renderBookLibrary(filterCategory, searchQuery, true);
                }
            }).catch(err => {
                console.error("[BookDebug] Async cloud fetch failed:", err);
            });
        }
        return;
    }

    // CASE B: No local books exist -> Show loading spinner and fetch from Supabase
    if (!skipCloudFetch) {
        gridEl.innerHTML = `
            <div style="grid-column: 1 / -1; text-align: center; padding: 40px 20px; color: var(--text-secondary);">
                <i class="fa-solid fa-spinner fa-spin" style="font-size: 2rem; color: var(--primary-color); margin-bottom: 12px; display: block;"></i>
                <span style="font-weight: 500; font-size: 0.95rem;">جاري تحميل كتب المساق من السحابة...</span>
            </div>
        `;
        gridEl.classList.remove("hidden");
        if (emptyEl) emptyEl.classList.add("hidden");

        fetchBookLibraryData(activeGroup).then((freshBooks) => {
            const currentGroup = (state.activeGroup || "infection").toLowerCase().trim();
            if (currentGroup === activeGroup) {
                renderBookLibrary(filterCategory, searchQuery, true);
            }
        }).catch(err => {
            console.error("[BookDebug] Initial cloud fetch error:", err);
            gridEl.classList.add("hidden");
            if (emptyEl) emptyEl.classList.remove("hidden");
            updateAdminActiveBookUI();
        });
        return;
    }

    // CASE C: Cloud fetch already completed (skipCloudFetch === true) and returned 0 books -> Show proper empty state
    gridEl.innerHTML = "";
    gridEl.classList.add("hidden");
    if (emptyEl) emptyEl.classList.remove("hidden");
    updateAdminActiveBookUI();
}

function _renderBookCards(booksList, gridEl, emptyEl, filterCategory, searchQuery) {
    gridEl.innerHTML = "";
    gridEl.classList.remove("hidden");
    if (emptyEl) emptyEl.classList.add("hidden");

    const isAdmin = state.currentUser && (state.currentUser.role === "admin" || state.currentUser.role === "instructor" || state.currentUser.is_admin === true);
    const email = state.currentUser ? (state.currentUser.email || "").trim().toLowerCase() : "";

    const getLocalProgress = (bookId) => {
        if (!email || !bookId) return 1;
        try {
            const stored = localStorage.getItem(`hawari_progress_${email}_${bookId}`);
            if (stored) return parseInt(stored, 10) || 1;
        } catch (e) {}
        return 1;
    };

    console.log(`[BookDebug] Rendering: ${booksList.length} book cards`);

    for (const book of booksList) {
        try {
            const cachedPage = getLocalProgress(book.id);
            const totalPages = book.total_pages || 1;
            const pct = Math.min(100, Math.round((cachedPage / totalPages) * 100));

            let gradient = "linear-gradient(135deg, #1e293b 0%, #0f172a 100%)";
            if (book.group_name === "infection") gradient = "linear-gradient(135deg, #1e40af 0%, #1e1b4b 100%)";
            else if (book.group_name === "dermatology") gradient = "linear-gradient(135deg, #9d174d 0%, #4c0519 100%)";
            else if (book.group_name === "git") gradient = "linear-gradient(135deg, #047857 0%, #115e59 100%)";

            const card = document.createElement("div");
            card.className = "hawari-book-card";
            const safeTitle = escapeHTML(book.title).replace(/'/g, "\\\\'");
            card.innerHTML = `
                <div class="book-card-cover" style="background: ${gradient};">
                    <span class="book-cover-badge">${escapeHTML((book.group_name || "Course").toUpperCase())}</span>
                    <div>
                        <h4 class="book-cover-title">${escapeHTML(book.title)}</h4>
                        <span style="font-size: 0.78rem; opacity: 0.85;"><i class="fa-solid fa-file-pdf"></i> ${totalPages} Pages</span>
                    </div>
                </div>
                <div class="book-card-body">
                    <div>
                        <div class="book-card-meta">
                            <span id="book-meta-${book.id}"><i class="fa-solid fa-bookmark" style="color: var(--primary-color);"></i> ${cachedPage > 1 ? `Page ${cachedPage} of ${totalPages}` : "Not Started"}</span>
                            <span id="book-pct-${book.id}">${pct}%</span>
                        </div>
                        <div class="book-card-progress-bar">
                            <div id="book-fill-${book.id}" class="book-card-progress-fill" style="width: ${pct}%;"></div>
                        </div>
                    </div>
                    <div style="display: flex; gap: 8px; align-items: center; margin-top: 8px;">
                        <button id="book-btn-${book.id}" class="btn btn-primary" style="flex: 1; padding: 8px 12px; font-size: 0.85rem;" onclick="openBook('${book.id}')">
                            <i class="fa-solid fa-book-open"></i> ${cachedPage > 1 ? `Continue (p.${cachedPage})` : "Open Book"}
                        </button>
                        ${isAdmin ? `
                            <button class="btn btn-danger btn-icon" style="padding: 8px 10px;" title="Delete Book Permanently" onclick="deleteAdminBook('${book.id}', '${safeTitle}')">
                                <i class="fa-solid fa-trash-can"></i>
                            </button>
                        ` : ""}
                    </div>
                </div>
            `;
            gridEl.appendChild(card);
        } catch (cardErr) {
            console.error("[BookDebug] Failed to render card for book:", book.id, book.title, cardErr);
        }
    }
}

window.filterBookLibrary = function(cat, btnEl) {
    const btns = document.querySelectorAll("#book-library-category-filters button");
    btns.forEach(b => b.classList.remove("active"));
    if (btnEl) btnEl.classList.add("active");
    const searchVal = document.getElementById("book-library-search-input")?.value || "";
    renderBookLibrary(cat, searchVal);
};

window.searchBookLibrary = function(q) {
    const activeFilterBtn = document.querySelector("#book-library-category-filters button.active");
    const activeCat = activeFilterBtn ? activeFilterBtn.dataset.category || "all" : "all";
    renderBookLibrary(activeCat, q);
};

async function getSignedBookUrl(filePath, expiresIn = 300) {
    try {
        const cleanUrl = SUPABASE_CONFIG.url.replace(/\/$/, '');
        const anonKey = SUPABASE_CONFIG.anonKey;
        
        let targetPath = filePath || "";
        if (targetPath.includes("/hawari_books/")) {
            targetPath = targetPath.split("/hawari_books/").pop();
        } else if (targetPath.startsWith("http://") || targetPath.startsWith("https://")) {
            targetPath = targetPath.split("/").pop();
        }

        console.log("[Security] Requesting signed URL for path:", targetPath);

        const response = await fetch(`${cleanUrl}/storage/v1/object/sign/hawari_books/${targetPath}`, {
            method: "POST",
            headers: {
                "apikey": anonKey,
                "Authorization": `Bearer ${(state.currentUser && state.currentUser.token) ? state.currentUser.token : anonKey}`,
                "Content-Type": "application/json"
            },
            body: JSON.stringify({ expiresIn })
        });

        if (!response.ok) {
            console.error("[Security] Error fetching signed URL:", response.status);
            return null;
        }

        const data = await response.json();
        return `${cleanUrl}/storage/v1/object/sign/hawari_books/${targetPath}?token=${data.token || data.signedURL.split('token=').pop()}`;
    } catch (err) {
        console.error("[Security] Error fetching signed URL:", err);
        return null;
    }
}

window.openBook = async function(bookId) {
    const book = (state.books || []).find(b => b.id === bookId);
    if (!book) return;

    // Refresh granted subscription status immediately on opening the book
    try {
        await fetchGrantedUsersList(true);
    } catch (e) {
        console.warn("[BookReader] fetchGrantedUsersList fallback:", e.message);
    }

    // Set active book
    bookState.activeBookFile = book;
    bookState.numPages = book.total_pages || 1;
    bookState.annotations = {}; // CLEAR memory to prevent annotations bleeding between books!
    bookState.pdfDoc = null; // Clear previous document!
    loadSavedBlankPages();
    rebuildBookVirtualPages();

    // Fetch user progress for this book
    const lastPage = await fetchUserBookProgress(bookId);
    bookState.currentPage = lastPage;

    // Fetch annotations scoped to this book
    await fetchBookCloudAnnotations();

    // Update UI elements
    const titleEl = document.getElementById("book-viewer-title");
    if (titleEl) titleEl.innerText = book.title;

    const totalPagesEl = document.getElementById("book-total-pages-num");
    if (totalPagesEl) totalPagesEl.innerText = book.total_pages;

    const gotoInput = document.getElementById("book-goto-page-input");
    if (gotoInput) {
        gotoInput.max = book.total_pages;
        gotoInput.value = lastPage;
    }

    // Toggle Workspace views
    const libraryContainer = document.getElementById("book-library-container");
    const viewerWorkspace = document.getElementById("book-viewer-workspace");
    if (libraryContainer) libraryContainer.classList.add("hidden");
    if (viewerWorkspace) viewerWorkspace.classList.remove("hidden");

    bindBookToolbarEvents();
    initBookCanvasDrawing();
    initBookDrmProtection();

    redrawBookCanvas();
    showToast("Book Loaded", `Opened "${book.title}" on page ${lastPage}`, "info");
};

window.closeBookViewerAndReturnToLibrary = function() {
    saveUserBookProgress();
    saveBookPageAnnotationToCloud(bookState.currentPage);

    // Flush any pending debounced syncs immediately
    if (saveAnnotationsTimeout) {
        clearTimeout(saveAnnotationsTimeout);
        flushPendingAnnotationsSync();
    }
    if (saveProgressTimeout) {
        clearTimeout(saveProgressTimeout);
        flushPendingProgressSync();
    }

    bookState.activeBookFile = null;
    bookState.pdfDoc = null;

    const libraryContainer = document.getElementById("book-library-container");
    const viewerWorkspace = document.getElementById("book-viewer-workspace");
    if (libraryContainer) libraryContainer.classList.remove("hidden");
    if (viewerWorkspace) viewerWorkspace.classList.add("hidden");

    renderBookLibrary();
};

window.deleteAdminBook = async function(bookId, bookTitle) {
    const isAdmin = isUserAdmin(state.currentUser);
    if (!isAdmin) {
        showToast("غير مصرح", "حذف الكتب من المكتبة متاح فقط للمشرفين والمسؤولين.", "danger");
        return;
    }

    if (!confirm(`هل أنت متأكد من رغبتك في حذف كتاب "${bookTitle}" نهائياً من المكتبة والسيرفر؟\n\nسيتم حذف الملف وكافة التظليلات والملاحظات المرتبطة به.`)) {
        return;
    }

    const group = (state.activeGroup || "infection").toLowerCase();
    const cleanUrl = SUPABASE_CONFIG.url;
    const jwtToken = await getValidSupabaseAccessToken();
    const authHeaders = getSupabaseAuthHeaders(jwtToken, { "Content-Type": "application/json" });

    try {
        const book = (state.books || []).find(b => b.id === bookId);
        
        // 1. Delete from hawari_book_files table via Zero-Trust Admin RPC (fallback to REST)
        try {
            const rpcDel = await callAdminContentRpc("book_file_delete", { id: bookId });
            if (!rpcDel || !rpcDel.success) {
                await fetch(`${cleanUrl}/rest/v1/hawari_book_files?id=eq.${encodeURIComponent(bookId)}`, {
                    method: "DELETE",
                    headers: authHeaders
                });
            }
        } catch (dbErr) {
            console.warn("[BookDelete] Table delete warning:", dbErr.message);
        }

        // 2. Delete binary from Storage bucket
        if (book && book.storage_url) {
            try {
                const cleanPath = (book.storage_url || "").replace(/.*\/hawari_books\//, "");
                if (cleanPath) {
                    await fetch(`${cleanUrl}/storage/v1/object/hawari_books/${encodeURIComponent(cleanPath)}`, {
                        method: "DELETE",
                        headers: authHeaders
                    });
                }
            } catch (storageErr) {
                console.warn("[BookDelete] Storage cleanup warning:", storageErr.message);
            }
        }

        if (bookState.activeBookFile && bookState.activeBookFile.id === bookId) {
            bookState.activeBookFile = null;
            bookState.pdfDoc = null;
            localStorage.removeItem("hawari_active_book_" + group);
        }

        state.books = (state.books || []).filter(b => b.id !== bookId);
        localStorage.setItem("hawari_books_" + group, JSON.stringify(state.books));

        // Purge local PDF vault cache for this deleted book
        if (typeof HawariPdfStorageEngine !== "undefined" && HawariPdfStorageEngine.deleteCachedBookPdf) {
            HawariPdfStorageEngine.deleteCachedBookPdf(bookId).catch(() => {});
        }

        // 3. Sync deletion with hawari_users admin row for 100% cross-device consistency
        try {
            const adminEmail = (state.currentUser && state.currentUser.email ? state.currentUser.email : "").toLowerCase();
            await fetch(`${cleanUrl}/rest/v1/hawari_users?email=eq.${encodeURIComponent(adminEmail)}&group_name=eq.${group}`, {
                method: "PATCH",
                headers: authHeaders,
                body: JSON.stringify({
                    report_task_progress: {
                        ...(state.currentUser?.report_task_progress || {}),
                        books: state.books
                    },
                    last_updated: Date.now()
                })
            });
        } catch (syncErr) {
            console.warn("[BookDelete] Syncing deleted book to admin row warning:", syncErr.message);
        }
        
        showToast("Book Deleted", `Successfully deleted "${bookTitle}"`, "info");
        updateAdminActiveBookUI();
        renderBookLibrary();
    } catch (e) {
        console.error("[BookDelete] Error deleting book:", e);
        showToast("Delete Error", "Failed to delete book.", "danger");
    }
};

window.openAdminAddBookModal = function() {
    if (!isUserAdmin(state.currentUser)) {
        showToast("صلاحية غير كافية", "إضافة الكتب مقتصرة فقط على المشرف (Admin).", "warning");
        return;
    }
    const modal = document.getElementById("modal-admin-add-book");
    if (modal) modal.classList.remove("hidden");
};

function initAddBookModalForm() {
    // Bind modal close buttons
    document.querySelectorAll(".close-modal").forEach(btn => {
        if (!btn.dataset.bound) {
            btn.dataset.bound = "true";
            btn.onclick = () => {
                document.querySelectorAll(".modal").forEach(m => m.classList.add("hidden"));
            };
        }
    });

    const modalForm = document.getElementById("modal-add-book-form");
    if (modalForm && !modalForm.dataset.bound) {
        modalForm.dataset.bound = "true";
        modalForm.onsubmit = async (event) => {
            event.preventDefault();
            if (!isUserAdmin(state.currentUser)) {
                showToast("صلاحية غير كافية", "إضافة الكتب مقتصرة فقط على المشرف (Admin).", "warning");
                return;
            }
            console.log("[BookUpload] Modal Submit button clicked!");
            
            const titleInput = document.getElementById("modal-book-title");
            const fileInput = document.getElementById("modal-book-pdf-file");
            const progressContainer = document.getElementById("modal-book-upload-progress");
            const progressBar = document.getElementById("modal-book-upload-bar");
            const progressText = document.getElementById("modal-book-upload-pct");

            const title = titleInput ? titleInput.value.trim() : "";
            const file = fileInput && fileInput.files ? fileInput.files[0] : null;

            if (!title || !file) {
                showToast("بيانات ناقصة", "يرجى كتابة عنوان الكتاب واختيار ملف الـ PDF.", "warning");
                return;
            }

            await processBookPdfUpload({
                title,
                file,
                progressContainer,
                progressBar,
                progressText,
                modalToClose: "modal-admin-add-book",
                formToReset: modalForm
            });
        };
    }
}

// Annotation compact compression & decompression helpers (saves ~70-80% DB space & preserves stroke sizes/shapes!)
function compressAnnotations(annotations) {
    if (!annotations || !Array.isArray(annotations)) return annotations;
    return annotations.map(ann => {
        const compressed = { t: ann.type };
        if (ann.color !== undefined) compressed.c = ann.color;
        if (ann.size !== undefined) compressed.s = Math.round(ann.size * 10) / 10;
        if (ann.width !== undefined) compressed.w = Math.round(ann.width * 10) / 10;
        if (ann.height !== undefined) compressed.h = Math.round(ann.height * 10) / 10;
        if (ann.x !== undefined) compressed.x = Math.round(ann.x * 2) / 2;
        if (ann.y !== undefined) compressed.y = Math.round(ann.y * 2) / 2;
        if (ann.toX !== undefined) compressed.tx2 = Math.round(ann.toX * 2) / 2;
        if (ann.toY !== undefined) compressed.ty2 = Math.round(ann.toY * 2) / 2;
        if (ann.text !== undefined) compressed.tx = ann.text;
        if (ann.note !== undefined) compressed.n = ann.note;
        if (ann.badgeType !== undefined) compressed.b = ann.badgeType;
        if (ann.fontSize !== undefined) compressed.fs = ann.fontSize;
        if (ann.opacity !== undefined) compressed.o = ann.opacity;
        if (ann.penStyle !== undefined && ann.penStyle !== "ballpoint") compressed.ps = ann.penStyle;
        if (ann.widths && Array.isArray(ann.widths) && ann.widths.length > 0) {
            compressed.ws = ann.widths.map(wv => Math.round(wv * 10));
        }

        if (ann.points && Array.isArray(ann.points)) {
            const flat = [];
            ann.points.forEach(pt => {
                flat.push(Math.round(pt.x * 2) / 2, Math.round(pt.y * 2) / 2);
            });
            compressed.p = flat;
        }
        return compressed;
    });
}

function decompressAnnotations(compressed) {
    if (!compressed || !Array.isArray(compressed)) return compressed;
    return compressed.map(ann => {
        const decompressed = {};
        if (ann.t !== undefined) decompressed.type = ann.t;
        if (ann.c !== undefined) decompressed.color = ann.c;
        if (ann.s !== undefined) decompressed.size = ann.s;
        if (ann.w !== undefined) decompressed.width = ann.w;
        if (ann.h !== undefined) decompressed.height = ann.h;
        if (ann.x !== undefined) decompressed.x = ann.x;
        if (ann.y !== undefined) decompressed.y = ann.y;
        if (ann.tx2 !== undefined) decompressed.toX = ann.tx2;
        if (ann.ty2 !== undefined) decompressed.toY = ann.ty2;
        if (ann.tx !== undefined) decompressed.text = ann.tx;
        if (ann.n !== undefined) decompressed.note = ann.n;
        if (ann.b !== undefined) decompressed.badgeType = ann.b;
        if (ann.fs !== undefined) decompressed.fontSize = ann.fs;
        if (ann.o !== undefined) decompressed.opacity = ann.o;
        if (ann.ps !== undefined) decompressed.penStyle = ann.ps;
        if (ann.ws && Array.isArray(ann.ws)) {
            decompressed.widths = ann.ws.map(wv => wv / 10);
        }

        if (ann.p && Array.isArray(ann.p)) {
            const pts = [];
            for (let i = 0; i < ann.p.length; i += 2) {
                pts.push({ x: ann.p[i], y: ann.p[i + 1] });
            }
            decompressed.points = pts;
        }
        return decompressed;
    });
}

async function fetchBookCloudAnnotations() {
    if (!state.currentUser || !state.activeGroup || !bookState.activeBookFile) return;
    const docId = bookState.activeBookFile.id;
    const rawEmail = state.currentUser.email;
    const email = normalizeEmail(rawEmail);

    let localParsed = null;
    const local = localStorage.getItem(`hawari_anns_${email}_${docId}`) ||
        (rawEmail !== email ? localStorage.getItem(`hawari_anns_${rawEmail}_${docId}`) : null);
    if (local) {
        try {
            localParsed = JSON.parse(local);
            if (localParsed && typeof localParsed === "object") {
                bookState.annotations = { ...localParsed };
            }
        } catch (e) {}
    }

    try {
        const query = `hawari_book_annotations?email=eq.${encodeURIComponent(email)}&document_id=eq.${docId}`;
        const records = await supabaseRequest(query);
        if (!bookState.cloudAnnotationIds) bookState.cloudAnnotationIds = {};
        const cloudPageSet = new Set();
        if (Array.isArray(records) && records.length > 0) {
            records.forEach(row => {
                if (row.page_number) {
                    cloudPageSet.add(String(row.page_number));
                    if (row.id) {
                        bookState.cloudAnnotationIds[row.page_number] = row.id;
                    }
                    if (row.payload_json) {
                        // Decompress annotations payload
                        bookState.annotations[row.page_number] = decompressAnnotations(row.payload_json);
                    }
                }
            });
            localStorage.setItem(`hawari_anns_${email}_${docId}`, JSON.stringify(bookState.annotations));
            console.log(`[BookSync] Fetched and decompressed cloud annotations for ${records.length} pages.`);
        }

        // Auto-rescue & backfill any local annotations that had not synced to cloud previously
        if (localParsed && typeof localParsed === "object") {
            const accessInfo = getBookAccessLevel(state.currentUser);
            if (accessInfo && accessInfo.isFullGrant) {
                let queuedBackfill = false;
                Object.keys(localParsed).forEach(pKey => {
                    const arr = localParsed[pKey];
                    if (Array.isArray(arr) && arr.length > 0 && !cloudPageSet.has(String(pKey))) {
                        const pageNum = parseInt(pKey, 10);
                        if (!isNaN(pageNum) && pageNum >= 1) {
                            pendingPagesToSync.add(pageNum);
                            queuedBackfill = true;
                        }
                    }
                });
                if (queuedBackfill) {
                    localStorage.setItem(`hawari_anns_${email}_${docId}`, JSON.stringify(bookState.annotations));
                    flushPendingAnnotationsSync().catch(() => {});
                }
            }
        }
    } catch (e) {
        console.warn("[BookSync] Cloud annotations fetch fallback:", e);
    }
}

let saveAnnotationsTimeout = null;
const pendingPagesToSync = new Set();

async function saveBookPageAnnotationToCloud(page) {
    if (!state.currentUser || !state.activeGroup || !bookState.activeBookFile) return;
    
    // Only save annotations for Full Grant Access students
    const accessInfo = getBookAccessLevel(state.currentUser);
    if (!accessInfo.isFullGrant) {
        console.log("[BookSync] Annotations sync skipped (Premium feature for Full Grant only)");
        return;
    }

    const docId = bookState.activeBookFile.id;
    const email = normalizeEmail(state.currentUser.email);

    // Immediately save standard JSON to LocalStorage (local first)
    localStorage.setItem(`hawari_anns_${email}_${docId}`, JSON.stringify(bookState.annotations));

    // Register page for cloud syncing
    pendingPagesToSync.add(page);

    // Debounce the cloud write by 2.5 seconds
    if (saveAnnotationsTimeout) clearTimeout(saveAnnotationsTimeout);
    saveAnnotationsTimeout = setTimeout(async () => {
        await flushPendingAnnotationsSync();
    }, 2500);
}

async function flushPendingAnnotationsSync() {
    if (!state.currentUser || !state.activeGroup || !bookState.activeBookFile) return;
    const docId = bookState.activeBookFile.id;
    const email = normalizeEmail(state.currentUser.email);
    const group = (state.activeGroup || "infection").toLowerCase();
    const pagesArray = Array.from(pendingPagesToSync);
    pendingPagesToSync.clear();

    if (!bookState.cloudAnnotationIds) bookState.cloudAnnotationIds = {};

    for (const p of pagesArray) {
        const pageData = bookState.annotations[p] || [];
        const compressedPayload = compressAnnotations(pageData);
        const deterministicId = bookState.cloudAnnotationIds[p] || `${email}_${docId}_p${p}`;

        try {
            const payload = {
                id: deterministicId,
                email: email,
                group_name: group,
                document_id: docId,
                page_number: p,
                payload_json: compressedPayload,
                updated_at: new Date().toISOString()
            };

            // Atomic upsert by (email, document_id, page_number)
            const insertRes = await supabaseRequest("hawari_book_annotations?on_conflict=email,document_id,page_number", {
                method: "POST",
                headers: { "Prefer": "resolution=merge-duplicates,return=representation", "Content-Type": "application/json" },
                body: JSON.stringify(payload)
            });
            if (Array.isArray(insertRes) && insertRes.length > 0 && insertRes[0].id) {
                bookState.cloudAnnotationIds[p] = insertRes[0].id;
            }
            console.log(`[BookSync] Atomic upserted compressed annotations for page ${p} to cloud.`);
        } catch (e) {
            console.warn(`[BookSync] Cloud sync failed for page ${p}:`, e);
        }
    }
}

async function flushPendingProgressSync() {
    if (!state.currentUser || !bookState.activeBookFile) return;
    const docId = bookState.activeBookFile.id;
    const page = bookState.currentPage || 1;
    const email = state.currentUser.email.trim().toLowerCase();
    const group = (state.activeGroup || "infection").toLowerCase();

    const payload = {
        email: email,
        document_id: docId,
        last_page: page,
        total_pages: bookState.numPages || 1,
        group_name: group,
        updated_at: new Date().toISOString()
    };

    try {
        await supabaseRequest("hawari_user_book_progress?on_conflict=email,document_id", {
            method: "POST",
            headers: { "Prefer": "resolution=merge-duplicates,return=representation" },
            body: JSON.stringify(payload)
        });
        console.log(`[BookProgress] Flushed page progress ${page} to cloud.`);
    } catch (e) {
        console.warn("[BookProgress] Flush progress failed:", e);
    }
}

function renderHawariBookView() {
    const updateAccessBadge = () => {
        const isAuth = isUserBookAuthorized(state.currentUser);
        const badge = document.getElementById("book-access-status-badge");
        if (badge) {
            if (isAuth) {
                badge.className = "badge badge-active";
                badge.innerHTML = `<i class="fa-solid fa-lock-open"></i> Full Subscription`;
            } else {
                badge.className = "badge badge-warning";
                badge.innerHTML = `<i class="fa-solid fa-eye"></i> Free 10-Page Preview`;
            }
        }
    };

    updateAccessBadge();
    fetchGrantedUsersList(true).then(() => {
        updateAccessBadge();
        if (bookState.activeBookFile) {
            redrawBookCanvas();
        }
    }).catch(() => {});

    initBookDrmProtection();

    const libraryContainer = document.getElementById("book-library-container");
    const viewerWorkspace = document.getElementById("book-viewer-workspace");

    if (bookState.activeBookFile) {
        if (libraryContainer) libraryContainer.classList.add("hidden");
        if (viewerWorkspace) viewerWorkspace.classList.remove("hidden");
        fetchBookCloudAnnotations().then(() => {
            redrawBookCanvas();
        });
    } else {
        if (libraryContainer) libraryContainer.classList.remove("hidden");
        if (viewerWorkspace) viewerWorkspace.classList.add("hidden");
        renderBookLibrary();
    }

    // Bind all toolbar & reader controls
    bindBookToolbarEvents();
}

function bindBookToolbarEvents() {
    const btnPrev = document.getElementById("btn-book-prev-page");
    const btnNext = document.getElementById("btn-book-next-page");
    const gotoInput = document.getElementById("book-goto-page-input");
    const btnZoomIn = document.getElementById("btn-book-zoom-in");
    const btnZoomOut = document.getElementById("btn-book-zoom-out");
    const btnFitWidth = document.getElementById("btn-book-fit-width");
    const btnFitPage = document.getElementById("btn-book-fit-page");
    const btnFullscreen = document.getElementById("btn-book-fullscreen");
    const btnBookmark = document.getElementById("btn-book-toggle-bookmark");
    const searchInput = document.getElementById("book-search-text-input");

    const btnClear = document.getElementById("btn-book-clear-page");
    const btnUndo = document.getElementById("btn-book-undo");
    const btnRedo = document.getElementById("btn-book-redo");
    const btnDrawer = document.getElementById("btn-toggle-book-drawer");
    const btnRuler = document.getElementById("btn-toggle-ruler");
    const btnDeletePdf = document.getElementById("btn-admin-delete-book-pdf");

    const colorPicker = document.getElementById("book-custom-color-picker");
    const btnAddBlank = document.getElementById("btn-add-blank-page") || document.getElementById("btn-book-add-blank-page");
    const btnDeleteBlank = document.getElementById("btn-delete-blank-page");
    const stickerSelect = document.getElementById("book-sticker-select") || document.getElementById("book-vector-sticker-select");
    const btnStickyNote = document.getElementById("btn-add-sticky-note");

    if (btnDeletePdf && !btnDeletePdf.dataset.bound) {
        btnDeletePdf.dataset.bound = "true";
        btnDeletePdf.onclick = deleteAdminBookPdfFile;
    }

    // Pen & Highlighter Stroke Size Buttons (Pen: 1, 2, 3, 5px | Highlighter: 12, 18, 24, 32px)
    updateStrokeSizeButtons(bookState.activeTool || "pen");

    // Drawer Toggle
    if (btnDrawer && !btnDrawer.dataset.bound) {
        btnDrawer.dataset.bound = "true";
        btnDrawer.onclick = () => {
            const drawer = document.getElementById("book-nav-drawer");
            if (drawer) {
                drawer.classList.toggle("hidden");
                renderBookDrawerThumbnails();
            }
        };
    }

    // Page Navigation
    if (btnPrev && !btnPrev.dataset.bound) {
        btnPrev.dataset.bound = "true";
        btnPrev.onclick = () => {
            if (bookState.currentPage > 1) {
                bookState.currentPage--;
                redrawBookCanvas();
            }
        };
    }

    if (btnNext && !btnNext.dataset.bound) {
        btnNext.dataset.bound = "true";
        btnNext.onclick = () => {
            if (bookState.currentPage < bookState.numPages) {
                bookState.currentPage++;
                redrawBookCanvas();
            }
        };
    }

    if (gotoInput && !gotoInput.dataset.bound) {
        gotoInput.dataset.bound = "true";
        gotoInput.onchange = () => {
            let p = parseInt(gotoInput.value);
            if (isNaN(p) || p < 1) p = 1;
            if (p > bookState.numPages) p = bookState.numPages;
            bookState.currentPage = p;
            redrawBookCanvas();
        };
    }

    // Zoom Controls
    if (btnZoomIn && !btnZoomIn.dataset.bound) {
        btnZoomIn.dataset.bound = "true";
        btnZoomIn.onclick = () => {
            if (bookState.zoom < 2.5) {
                bookState.userCustomZoom = true;
                bookState.zoom += 0.15;
                bookState.fitMode = "normal";
                redrawBookCanvas();
            }
        };
    }

    if (btnZoomOut && !btnZoomOut.dataset.bound) {
        btnZoomOut.dataset.bound = "true";
        btnZoomOut.onclick = () => {
            if (bookState.zoom > 0.5) {
                bookState.userCustomZoom = true;
                bookState.zoom -= 0.15;
                bookState.fitMode = "normal";
                redrawBookCanvas();
            }
        };
    }

    if (btnFitWidth && !btnFitWidth.dataset.bound) {
        btnFitWidth.dataset.bound = "true";
        btnFitWidth.onclick = () => {
            const viewport = document.getElementById("book-canvas-viewport");
            if (viewport) {
                bookState.userCustomZoom = true;
                const viewportWidth = viewport.clientWidth - 40;
                bookState.zoom = Math.max(0.6, viewportWidth / 720);
                bookState.fitMode = "fit-width";
                redrawBookCanvas();
            }
        };
    }

    if (btnFitPage && !btnFitPage.dataset.bound) {
        btnFitPage.dataset.bound = "true";
        btnFitPage.onclick = () => {
            bookState.userCustomZoom = false;
            bookState.zoom = 1.0;
            bookState.fitMode = "fit-page";
            redrawBookCanvas();
        };
    }

    if (btnFullscreen && !btnFullscreen.dataset.bound) {
        btnFullscreen.dataset.bound = "true";
        btnFullscreen.onclick = () => {
            const container = document.getElementById("book-workspace-container");
            if (container) {
                if (!document.fullscreenElement) {
                    container.requestFullscreen().catch(err => {
                        console.warn("Fullscreen failed:", err);
                    });
                } else {
                    document.exitFullscreen();
                }
            }
        };
    }

    // Bookmark Toggle
    if (btnBookmark && !btnBookmark.dataset.bound) {
        btnBookmark.dataset.bound = "true";
        btnBookmark.onclick = () => {
            const page = bookState.currentPage;
            const idx = bookState.bookmarks.indexOf(page);
            if (idx >= 0) {
                bookState.bookmarks.splice(idx, 1);
                showToast("Bookmark Removed", `Removed page ${page} from bookmarks`, "info");
            } else {
                bookState.bookmarks.push(page);
                showToast("Page Bookmarked", `Bookmarked page ${page}`, "success");
            }
            updateBookmarkIcon();
            renderBookDrawerBookmarks();
        };
    }

    // In-PDF Search
    if (searchInput && !searchInput.dataset.bound) {
        searchInput.dataset.bound = "true";
        searchInput.oninput = () => {
            const q = searchInput.value.toLowerCase().trim();
            if (q.length > 2) {
                showToast("PDF Search", `Searching PDF for "${q}"...`, "info");
            }
        };
    }

    // Baseline Snapping Toggle Switch
    const snapToggle = document.getElementById("snap-baseline-toggle");
    if (snapToggle && !snapToggle.dataset.bound) {
        snapToggle.dataset.bound = "true";
        snapToggle.onchange = () => {
            bookState.snapBaseline = snapToggle.checked;
            showToast("Baseline Snapping", `Text auto-align to ruled lines is now ${bookState.snapBaseline ? 'ENABLED' : 'DISABLED'}.`, "info");
        };
    }

    // Tool Selection, Context Palette & Custom SVG Cursor Updating
    document.querySelectorAll(".book-tool-btn").forEach(btn => {
        if (!btn.dataset.bound) {
            btn.dataset.bound = "true";
            btn.onclick = () => {
                document.querySelectorAll(".book-tool-btn").forEach(b => b.classList.remove("active"));
                btn.classList.add("active");

                const toolId = btn.id.replace("btn-tool-", "");
                bookState.activeTool = toolId;
                bookState.activePreset = null;
                closeBookInlineTextEditor(true);
                if (toolId !== "select") clearBookSelectionUI();
                console.log("[BookTools] Active tool set to:", toolId);
                updateBookViewportCursor(toolId);
                updateBookToolContextUI(toolId);
                updateQuickPresetHighlight();
                clearBookLiveCanvas();
            };
        }
    });

    // Quick 1-Tap Presets Binding
    document.querySelectorAll("#book-quick-presets .book-preset-chip").forEach(chip => {
        if (!chip.dataset.bound) {
            chip.dataset.bound = "true";
            chip.onclick = () => {
                applyBookQuickPreset(chip.dataset.preset);
            };
        }
    });

    // Tablet Palm Rejection / Stylus-Only Mode Toggle
    const btnStylusOnly = document.getElementById("btn-book-stylus-only");
    if (btnStylusOnly && !btnStylusOnly.dataset.bound) {
        btnStylusOnly.dataset.bound = "true";
        btnStylusOnly.classList.toggle("active", Boolean(bookState.stylusOnly));
        btnStylusOnly.onclick = () => {
            bookState.stylusOnly = !bookState.stylusOnly;
            btnStylusOnly.classList.toggle("active", bookState.stylusOnly);
            showToast(
                bookState.stylusOnly ? "وضع القلم فقط مفعّل" : "تم إلغاء وضع القلم فقط",
                bookState.stylusOnly
                    ? "الآن القلم فقط يكتب واللمس باليد يحرّك الصفحة."
                    : "يمكنك الآن الكتابة باللمس أو القلم.",
                "info"
            );
        };
    }

    if (colorPicker && !colorPicker.dataset.bound) {
        colorPicker.dataset.bound = "true";
        colorPicker.oninput = () => {
            setBookToolColor(colorPicker.value, bookState.activeTool);
            document.querySelectorAll("#book-color-palette .color-dot").forEach(d => d.classList.remove("active"));
        };
    }

    // Ensure initial cursor & touch-action match active tool
    updateBookViewportCursor(bookState.activeTool || "pan");

    // Virtual Ruler Toggle
    if (btnRuler && !btnRuler.dataset.bound) {
        btnRuler.dataset.bound = "true";
        btnRuler.onclick = () => {
            const ruler = document.getElementById("book-ruler-widget");
            if (ruler) {
                ruler.classList.toggle("hidden");
                makeWidgetDraggable(ruler);
                if (!ruler.classList.contains("hidden")) {
                    updateBookViewportCursor("ruler");
                } else {
                    updateBookViewportCursor(bookState.activeTool);
                }
            }
        };
    }

    // Medical Vector Sticker Stamp Selector
    if (stickerSelect && !stickerSelect.dataset.bound) {
        stickerSelect.dataset.bound = "true";
        stickerSelect.onchange = () => {
            const val = stickerSelect.value;
            if (val) {
                stampVectorStickerOnPage(val);
                stickerSelect.value = "";
            }
        };
    }

    // Sticky Note Button
    if (btnStickyNote && !btnStickyNote.dataset.bound) {
        btnStickyNote.dataset.bound = "true";
        btnStickyNote.onclick = () => {
            addStickyNoteOnPage();
        };
    }

    // Insert Scratchpad Page Template Picker Modal Trigger
    if (btnAddBlank && !btnAddBlank.dataset.bound) {
        btnAddBlank.dataset.bound = "true";
        btnAddBlank.onclick = () => {
            const accessInfo = getBookAccessLevel(state.currentUser);
            const isAdmin = isUserAdmin(state.currentUser);
            if (!isAdmin && !accessInfo.isFullGrant) {
                showToast("صلاحية محدودة", "ميزة إضافة الصفحات البيضاء متاحة فقط للحسابات ذات الوصول الكامل (Full Access).", "warning");
                return;
            }
            const currentBlankCount = (bookState.blankPages || []).length;
            if (currentBlankCount >= 20) {
                showToast("الحد الأقصى", "لقد بلغت الحد الأقصى للصفحات البيضاء المسموح بها لهذا الكتاب (20 صفحة).", "warning");
                return;
            }
            const modal = document.getElementById("modal-scratchpad-template");
            const lblPage = document.getElementById("scratchpad-target-page-num");
            if (lblPage) lblPage.innerText = `${bookState.currentPage} (المتبقي: ${20 - currentBlankCount} صفحة)`;
            if (modal) modal.classList.remove("hidden");
        };
    }

    // Delete Scratchpad Page Trigger
    if (btnDeleteBlank && !btnDeleteBlank.dataset.bound) {
        btnDeleteBlank.dataset.bound = "true";
        btnDeleteBlank.onclick = () => {
            window.deleteCurrentBlankPage();
        };
    }

    // Scratchpad Modal Template Option Cards
    document.querySelectorAll("#modal-scratchpad-template .template-option-card").forEach(card => {
        if (!card.dataset.bound) {
            card.dataset.bound = "true";
            card.onclick = () => {
                document.querySelectorAll("#modal-scratchpad-template .template-option-card").forEach(c => c.classList.remove("active"));
                card.classList.add("active");
                bookState.selectedScratchpadTemplate = card.dataset.template || "blank";
            };
        }
    });

    // Scratchpad Modal Apply Button
    const btnApplyTemplate = document.getElementById("btn-apply-scratchpad-template");
    if (btnApplyTemplate && !btnApplyTemplate.dataset.bound) {
        btnApplyTemplate.dataset.bound = "true";
        btnApplyTemplate.onclick = () => {
            window.applySelectedScratchpadTemplate();
        };
    }

    // Scratchpad Modal Cancel / Close Button
    const btnCloseScratch = document.getElementById("btn-close-scratchpad-modal");
    const scratchModalEl = document.getElementById("modal-scratchpad-template");
    if (btnCloseScratch && scratchModalEl && !btnCloseScratch.dataset.bound) {
        btnCloseScratch.dataset.bound = "true";
        btnCloseScratch.onclick = () => scratchModalEl.classList.add("hidden");
    }
    if (scratchModalEl && !scratchModalEl.dataset.backdropBound) {
        scratchModalEl.dataset.backdropBound = "true";
        scratchModalEl.onclick = (e) => {
            if (e.target === scratchModalEl) scratchModalEl.classList.add("hidden");
        };
    }

    // Initialize Global Keyboard Shortcuts
    initBookKeyboardShortcuts();

    // Initialize Floating PDF Text Selection Action Menu
    initPdfTextSelectionListener();

    // Undo / Redo / Clear Page
    if (btnUndo && !btnUndo.dataset.bound) {
        btnUndo.dataset.bound = "true";
        btnUndo.onclick = undoBookPageAction;
    }

    if (btnRedo && !btnRedo.dataset.bound) {
        btnRedo.dataset.bound = "true";
        btnRedo.onclick = redoBookPageAction;
    }

    if (btnClear && !btnClear.dataset.bound) {
        btnClear.dataset.bound = "true";
        btnClear.onclick = () => {
            const page = bookState.currentPage;
            if (bookState.annotations[page] && bookState.annotations[page].length > 0) {
                saveHistoryState(page);
                bookState.annotations[page] = [];
                clearBookSelectionUI();
                saveBookPageAnnotationToCloud(page);
                redrawCurrentPageAnnotations();
                showToast("Canvas Cleared", `Cleared all annotations on page ${page}`, "info");
            }
        };
    }

    // Flashcard Creation Modals Fix
    const btnCreateFc = document.getElementById("btn-book-create-flashcard");
    const btnCreateFcPersonal = document.getElementById("btn-create-personal-flashcard");

    if (btnCreateFc && !btnCreateFc.dataset.bound) {
        btnCreateFc.dataset.bound = "true";
        btnCreateFc.onclick = () => {
            const modal = document.getElementById("modal-create-flashcard");
            const cat = document.getElementById("fc-new-category");
            const front = document.getElementById("fc-new-front");
            if (cat) cat.value = `Hawari Book Page ${bookState.currentPage}`;
            if (front) front.value = `High-Yield Concept from Page ${bookState.currentPage}`;
            if (modal) modal.classList.remove("hidden");
        };
    }

    if (btnCreateFcPersonal && !btnCreateFcPersonal.dataset.bound) {
        btnCreateFcPersonal.dataset.bound = "true";
        btnCreateFcPersonal.onclick = () => {
            const modal = document.getElementById("modal-create-flashcard");
            if (modal) modal.classList.remove("hidden");
        };
    }

    // Attach Pointer Events drawing canvas listeners
    initBookCanvasDrawing();

    // Start Real-Time Laser Trail Animation Loop
    initLaserTrailLoop();

    // Drawer Sub-tab Bindings
    bindDrawerSubtabs();
}

function updateBookmarkIcon() {
    const icon = document.getElementById("icon-book-bookmark");
    if (!icon) return;
    if (bookState.bookmarks.includes(bookState.currentPage)) {
        icon.className = "fa-solid fa-bookmark text-warning";
    } else {
        icon.className = "fa-regular fa-bookmark";
    }
}

// Pro Presentation Laser & Live Overlay Canvas Engine (0% Idle CPU — Zero Full-Page Redraws!)
let isDrawingShape = false;
let startX = 0;
let startY = 0;
let laserDots = []; // [ { x, y, time } ]
let laserAnimFrame = null;

function clearBookLiveCanvas() {
    const liveCanvas = document.getElementById("book-live-canvas");
    if (!liveCanvas) return;
    const ctx = liveCanvas.getContext("2d");
    ctx.clearRect(0, 0, liveCanvas.width, liveCanvas.height);
}

function initLaserTrailLoop() {
    // On-demand loop only: starts when laserDots exist, stops completely when idle (0% CPU!)
    if (laserDots.length > 0) ensureLaserLoopRunning();
}

function ensureLaserLoopRunning() {
    if (laserAnimFrame) return;
    const tick = () => {
        if (state.activeView !== "hawari-book" || laserDots.length === 0) {
            clearBookLiveCanvas();
            laserAnimFrame = null;
            return;
        }
        renderLaserTrailDots();
        if (laserDots.length > 0) {
            laserAnimFrame = requestAnimationFrame(tick);
        } else {
            laserAnimFrame = null;
        }
    };
    laserAnimFrame = requestAnimationFrame(tick);
}

function renderLaserTrailDots() {
    const liveCanvas = document.getElementById("book-live-canvas");
    if (!liveCanvas) return;
    const ctx = liveCanvas.getContext("2d");
    const now = performance.now();
    const isDotMode = bookState.laserMode === "dot";
    const ttl = isDotMode ? 260 : 850;
    const baseHex = bookState.laserColor || "#ef4444";

    laserDots = laserDots.filter(d => now - d.time < ttl);
    ctx.clearRect(0, 0, liveCanvas.width, liveCanvas.height);
    if (laserDots.length === 0) return;

    const dpr = window.devicePixelRatio || 1.5;
    const renderScale = (bookState.zoom || 1.0) * dpr;

    ctx.save();
    ctx.scale(renderScale, renderScale);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    // Draw smooth tapered glowing ribbon in trail mode
    if (!isDotMode && laserDots.length >= 2) {
        for (let i = 1; i < laserDots.length; i++) {
            const p0 = laserDots[i - 1];
            const p1 = laserDots[i];
            const dist = Math.hypot(p1.x - p0.x, p1.y - p0.y);
            if (dist > 180) continue; // skip pen lifts between separate gestures
            const age = now - p1.time;
            const life = Math.max(0, 1 - age / ttl);
            if (life <= 0.01) continue;

            const outerWidth = 2 + 8.5 * life;
            const innerWidth = 0.8 + 3.2 * life;

            ctx.beginPath();
            ctx.moveTo(p0.x, p0.y);
            ctx.lineTo(p1.x, p1.y);
            ctx.strokeStyle = baseHex;
            ctx.globalAlpha = life * 0.45;
            ctx.lineWidth = outerWidth;
            ctx.shadowColor = baseHex;
            ctx.shadowBlur = 14 * life;
            ctx.stroke();

            ctx.beginPath();
            ctx.moveTo(p0.x, p0.y);
            ctx.lineTo(p1.x, p1.y);
            ctx.strokeStyle = "#ffffff";
            ctx.globalAlpha = life * 0.92;
            ctx.lineWidth = innerWidth;
            ctx.shadowBlur = 4 * life;
            ctx.stroke();
        }
    }

    // Crisp glowing laser tip head at newest point
    const head = laserDots[laserDots.length - 1];
    const headLife = Math.max(0, 1 - (now - head.time) / ttl);
    if (headLife > 0.05) {
        ctx.globalAlpha = headLife * 0.45;
        ctx.fillStyle = baseHex;
        ctx.shadowColor = baseHex;
        ctx.shadowBlur = 18;
        ctx.beginPath();
        ctx.arc(head.x, head.y, isDotMode ? 11 : 9, 0, Math.PI * 2);
        ctx.fill();

        ctx.globalAlpha = headLife;
        ctx.fillStyle = baseHex;
        ctx.shadowBlur = 8;
        ctx.beginPath();
        ctx.arc(head.x, head.y, isDotMode ? 6 : 5, 0, Math.PI * 2);
        ctx.fill();

        ctx.globalAlpha = headLife;
        ctx.fillStyle = "#ffffff";
        ctx.shadowBlur = 0;
        ctx.beginPath();
        ctx.arc(head.x, head.y, isDotMode ? 2.6 : 2.2, 0, Math.PI * 2);
        ctx.fill();
    }

    ctx.restore();
}

// Delete Active PDF Book File
async function deleteAdminBookPdfFile() {
    if (!confirm("Are you sure you want to delete the active PDF book file?")) return;
    try {
        if (bookState.activeBookFile && bookState.activeBookFile.id) {
            const rpcDel = await callAdminContentRpc("book_file_delete", { id: bookState.activeBookFile.id });
            if (!rpcDel || !rpcDel.success) {
                await supabaseRequest(`hawari_book_files?id=eq.${encodeURIComponent(bookState.activeBookFile.id)}`, {
                    method: "DELETE"
                });
            }
        }
        bookState.activeBookFile = null;
        bookState.numPages = 10;
        showToast("Book Deleted", "Deleted active PDF book file.", "info");

        const titleLbl = document.getElementById("admin-active-book-title-lbl");
        const pagesLbl = document.getElementById("admin-active-book-pages-lbl");
        if (titleLbl) titleLbl.innerText = "None";
        if (pagesLbl) pagesLbl.innerText = "0";

        redrawBookCanvas();
    } catch (e) {
        console.warn("[BookDelete] Delete fallback:", e);
        showToast("Delete Error", "Could not delete PDF file.", "danger");
    }
}





// Custom SVG Cursor Switcher & Smart touch-action Toggle
function updateBookViewportCursor(toolId) {
    const viewport = document.getElementById("book-canvas-viewport");
    const animCanvas = document.getElementById("book-annotation-canvas");
    if (animCanvas) {
        if (toolId === "pan" || toolId === "select") {
            animCanvas.style.touchAction = toolId === "pan" ? "pan-x pan-y pinch-zoom" : "none";
        } else {
            animCanvas.style.touchAction = "none";
        }
    }
    if (!viewport) return;

    const cursorClasses = [
        "book-cursor-grab", "book-cursor-grabbing", "book-cursor-pen",
        "book-cursor-highlighter", "book-cursor-text", "book-cursor-eraser",
        "book-cursor-laser", "book-cursor-ruler", "book-cursor-crosshair",
        "book-cursor-select", "book-cursor-move"
    ];
    cursorClasses.forEach(cls => viewport.classList.remove(cls));

    const cursorMap = {
        pan: "book-cursor-grab",
        select: "book-cursor-select",
        lasso: "book-cursor-crosshair",
        pen: "book-cursor-pen",
        highlighter: "book-cursor-highlighter",
        text: "book-cursor-text",
        eraser: "book-cursor-eraser",
        laser: "book-cursor-laser",
        ruler: "book-cursor-ruler",
        shape: "book-cursor-crosshair",
        circle: "book-cursor-crosshair",
        rectangle: "book-cursor-crosshair",
        arrow: "book-cursor-crosshair",
        line: "book-cursor-crosshair",
        underline: "book-cursor-crosshair",
        triangle: "book-cursor-crosshair"
    };

    const cls = cursorMap[toolId] || "book-cursor-grab";
    viewport.classList.add(cls);
}

// Ruled Page Baseline Snapping Calculator
function snapYToRuledLine(y, zoom) {
    if (!bookState.snapBaseline) return y;
    const pageTemplate = bookState.extraPages[bookState.currentPage];
    if (pageTemplate !== "lined" && pageTemplate !== "cornell") return y;

    const topMargin = 60;
    const lineSpacing = 30;
    if (y < topMargin) return y;

    const lineIndex = Math.round((y - topMargin) / lineSpacing);
    return topMargin + lineIndex * lineSpacing;
}

// Scratchpad Template Modal Actions
window.selectScratchpadTemplate = function(type, el) {
    bookState.selectedScratchpadTemplate = type;
    document.querySelectorAll(".template-option-card").forEach(c => c.classList.remove("active"));
    if (el) el.classList.add("active");
};

window.applySelectedScratchpadTemplate = function() {
    const accessInfo = getBookAccessLevel(state.currentUser);
    const isAdmin = isUserAdmin(state.currentUser);
    if (!isAdmin && !accessInfo.isFullGrant) {
        showToast("صلاحية محدودة", "ميزة إضافة الصفحات البيضاء متاحة فقط للحسابات ذات الوصول الكامل (Full Access).", "warning");
        return;
    }
    if (!Array.isArray(bookState.blankPages)) bookState.blankPages = [];
    if (bookState.blankPages.length >= 20) {
        showToast("الحد الأقصى", "لقد بلغت الحد الأقصى للصفحات البيضاء المسموح بها لهذا الكتاب (20 صفحة).", "warning");
        return;
    }

    const template = bookState.selectedScratchpadTemplate || "blank";
    const modal = document.getElementById("modal-scratchpad-template");
    if (modal) modal.classList.add("hidden");

    const templateMap = {
        blank: "blank",
        lined: "lined",
        ruled: "lined",
        grid: "grid",
        dotted: "dotted",
        cornell: "cornell"
    };

    const mappedType = templateMap[template] || "blank";

    // Determine insertion anchor: after current PDF page
    let insertAfter = 1;
    if (bookState.virtualPageMap && bookState.virtualPageMap[bookState.currentPage - 1]) {
        const cur = bookState.virtualPageMap[bookState.currentPage - 1];
        insertAfter = cur.type === "pdf" ? cur.pdfPage : (cur.insertAfterPdfPage || 1);
    } else {
        insertAfter = bookState.currentPage || 1;
    }

    const newBlank = {
        id: "bp_" + Date.now() + "_" + Math.random().toString(36).substring(2, 7),
        insertAfterPdfPage: insertAfter,
        template: mappedType,
        createdAt: new Date().toISOString()
    };

    bookState.blankPages.push(newBlank);
    saveBlankPagesToStorage();
    rebuildBookVirtualPages();

    // Navigate to the newly created blank page
    const newIdx = bookState.virtualPageMap.findIndex(p => p.id === newBlank.id);
    if (newIdx > -1) {
        bookState.currentPage = newIdx + 1;
    }

    redrawBookCanvas();
    showToast("تمت إضافة صفحة بيضاء", `تم إدراج صفحة بيضاء (${template.toUpperCase()}) بنجاح. (${bookState.blankPages.length}/20 صفحة مستخدمة)`, "success");
};

window.deleteCurrentBlankPage = function() {
    const cur = bookState.virtualPageMap && bookState.virtualPageMap[bookState.currentPage - 1];
    if (!cur || cur.type !== "blank") {
        showToast("تنبيه", "هذه صفحة أصلية من الكتاب ولا يمكن حذفها.", "warning");
        return;
    }
    if (confirm("هل تريد بالتأكيد حذف هذه الصفحة البيضاء وجميع ملاحظاتها؟")) {
        const idToDelete = cur.id;
        bookState.blankPages = (bookState.blankPages || []).filter(b => b.id !== idToDelete);
        saveBlankPagesToStorage();
        if (bookState.annotations) {
            delete bookState.annotations[bookState.currentPage];
        }
        rebuildBookVirtualPages();
        if (bookState.currentPage > bookState.numPages) {
            bookState.currentPage = Math.max(1, bookState.numPages);
        }
        redrawBookCanvas();
        const remainingQuota = 20 - (bookState.blankPages || []).length;
        showToast("تم الحذف", `تم حذف الصفحة البيضاء بنجاح. (المتبقي لك: ${remainingQuota} من 20 صفحة)`, "info");
    }
};

// Vector Sticker Stamping
function stampVectorStickerOnPage(badgeType) {
    const page = bookState.currentPage;
    if (!bookState.annotations[page]) bookState.annotations[page] = [];
    saveHistoryState(page);

    const badgeColorMap = {
        "HIGH YIELD": "#ef4444",
        "IMPORTANT": "#f59e0b",
        "REMEMBER": "#8b5cf6",
        "WARNING": "#dc2626",
        "EXAM": "#2563eb",
        "TIP": "#10b981",
        "NOTE": "#06b6d4",
        "REVIEW": "#6366f1",
        "QUESTION": "#ec4899",
        "DONE": "#22c55e"
    };

    const stickerObj = {
        type: "sticker",
        badgeType: badgeType,
        text: badgeType,
        note: "Double-click to edit note...",
        color: badgeColorMap[badgeType] || "#2563eb",
        x: 100,
        y: 120,
        width: 140,
        height: 38
    };

    bookState.annotations[page].push(stickerObj);
    saveBookPageAnnotationToCloud(page);
    redrawBookCanvas();
    showToast("Sticker Added", `Added ${badgeType} sticker. Double-click to edit inline!`, "success");
}

// Sticky Note Generator
function addStickyNoteOnPage() {
    const page = bookState.currentPage;
    if (!bookState.annotations[page]) bookState.annotations[page] = [];
    saveHistoryState(page);

    const noteColors = ["#fef08a", "#bbf7d0", "#bfdbfe", "#fbcfe8", "#fed7aa"];
    const randomBg = noteColors[Math.floor(Math.random() * noteColors.length)];

    let yPos = 140;
    if (bookState.extraPages[page] === "lined" || bookState.extraPages[page] === "cornell") {
        yPos = snapYToRuledLine(yPos, bookState.zoom);
    }

    const noteObj = {
        type: "note",
        text: "Double-click to add clinical note...",
        color: randomBg,
        x: 140,
        y: yPos,
        width: 180,
        height: 140
    };

    bookState.annotations[page].push(noteObj);
    saveBookPageAnnotationToCloud(page);
    redrawBookCanvas();
    showToast("Sticky Note Added", "Added new sticky note. Double click to edit!", "info");
}

// Global Keyboard Shortcuts
function initBookKeyboardShortcuts() {
    if (window._bookShortcutsBound) return;
    window._bookShortcutsBound = true;

    window.addEventListener("keydown", (e) => {
        if (state.activeView !== "hawari-book") return;
        const tag = document.activeElement ? document.activeElement.tagName : "";
        if (["INPUT", "TEXTAREA", "SELECT"].includes(tag)) return;

        const key = e.key ? e.key.toLowerCase() : "";
        if (key === "delete" || key === "backspace") {
            if (bookState.selectedAnnotationIndex !== null && bookState.selectedAnnotationIndex !== undefined) {
                e.preventDefault();
                deleteSelectedAnnotation();
            }
            return;
        }
        const clickTool = (id) => {
            const btn = document.getElementById(id);
            if (btn) btn.click();
        };

        if (key === "p") clickTool("btn-tool-pen");
        else if (key === "h") clickTool("btn-tool-highlighter");
        else if (key === "u") clickTool("btn-tool-underline");
        else if (key === "e") clickTool("btn-tool-eraser");
        else if (key === "l") clickTool("btn-tool-laser");
        else if (key === "m") clickTool("btn-tool-pan");
        else if (key === "v") clickTool("btn-tool-select");
        else if (key === "t") clickTool("btn-tool-text");
        else if (key === "s") clickTool("btn-tool-shape");
    });
}

function copySelectedAnnotation() {
    const page = bookState.currentPage;
    const selectedIdx = bookState.selectedAnnotationIndex;
    const annList = bookState.annotations[page];
    if (annList && selectedIdx !== undefined && annList[selectedIdx]) {
        bookState.clipboardAnnotation = JSON.parse(JSON.stringify(annList[selectedIdx]));
        showToast("Copied", "Annotation copied to clipboard.", "info");
    }
}

function pasteSelectedAnnotation() {
    if (!bookState.clipboardAnnotation) return;
    const page = bookState.currentPage;
    if (!bookState.annotations[page]) bookState.annotations[page] = [];

    saveHistoryState(page);
    const newObj = JSON.parse(JSON.stringify(bookState.clipboardAnnotation));
    newObj.x = (newObj.x || 100) + 20;
    newObj.y = (newObj.y || 100) + 20;
    if (newObj.fromX) { newObj.fromX += 20; newObj.toX += 20; }
    if (newObj.fromY) { newObj.fromY += 20; newObj.toY += 20; }

    bookState.annotations[page].push(newObj);
    bookState.selectedAnnotationIndex = bookState.annotations[page].length - 1;
    saveBookPageAnnotationToCloud(page);
    redrawBookCanvas();
    showToast("Pasted", "Annotation pasted.", "success");
}

function duplicateSelectedAnnotation() {
    copySelectedAnnotation();
    pasteSelectedAnnotation();
}

function deleteSelectedAnnotation() {
    const page = bookState.currentPage;
    const selectedIdx = bookState.selectedAnnotationIndex;
    const annList = bookState.annotations[page];
    if (annList && selectedIdx !== null && selectedIdx !== undefined && annList[selectedIdx]) {
        saveHistoryState(page);
        annList.splice(selectedIdx, 1);
        clearBookSelectionUI();
        saveBookPageAnnotationToCloud(page);
        redrawCurrentPageAnnotations();
        showToast("Deleted", "Deleted selected annotation.", "info");
    }
}

// ================= DIRECT INLINE TEXT EDITOR & SELECTION TOOLBAR =================
let _activeInlineTextEditor = null;

function clearBookSelectionUI() {
    bookState.selectedAnnotationIndex = null;
    const layer = document.getElementById("book-inline-text-layer");
    if (layer) {
        const tb = layer.querySelector(".book-selection-toolbar");
        if (tb) tb.remove();
    }
    if (laserDots.length === 0) clearBookLiveCanvas();
}

function renderBookSelectionUI() {
    const layer = document.getElementById("book-inline-text-layer");
    const liveCanvas = document.getElementById("book-live-canvas");
    if (!layer || !liveCanvas) return;

    const oldTb = layer.querySelector(".book-selection-toolbar");
    if (oldTb) oldTb.remove();

    const idx = bookState.selectedAnnotationIndex;
    const annList = bookState.annotations[bookState.currentPage] || [];
    if (idx === null || idx === undefined || !annList[idx]) {
        if (laserDots.length === 0) clearBookLiveCanvas();
        return;
    }

    const ann = annList[idx];
    const bounds = getAnnotationBBox(ann);
    const zoom = bookState.zoom || 1.0;
    const dpr = window.devicePixelRatio || 1.5;

    // Draw crisp selection dashed box + corner handles on #book-live-canvas
    const lctx = liveCanvas.getContext("2d");
    lctx.clearRect(0, 0, liveCanvas.width, liveCanvas.height);
    lctx.save();
    lctx.scale(zoom * dpr, zoom * dpr);
    drawSelectionBox(lctx, bounds);
    // Corner handles
    const handles = [
        [bounds.x - 4, bounds.y - 4],
        [bounds.x + bounds.width + 4, bounds.y - 4],
        [bounds.x - 4, bounds.y + bounds.height + 4],
        [bounds.x + bounds.width + 4, bounds.y + bounds.height + 4]
    ];
    handles.forEach(([hx, hy]) => {
        lctx.fillStyle = "#ffffff";
        lctx.strokeStyle = "#2563eb";
        lctx.lineWidth = 1.6;
        lctx.beginPath();
        lctx.arc(hx, hy, 4, 0, Math.PI * 2);
        lctx.fill();
        lctx.stroke();
    });
    lctx.restore();

    // Floating compact action toolbar positioned cleanly above or below selection
    const tb = document.createElement("div");
    tb.className = "book-selection-toolbar";
    const cssTop = Math.max(6, bounds.y * zoom - 44);
    const cssLeft = Math.max(6, Math.min(layer.clientWidth - 210, bounds.x * zoom));
    tb.style.top = `${cssTop}px`;
    tb.style.left = `${cssLeft}px`;

    const colorOpts = ann.type === "highlighter"
        ? ["#ffea00", "#00e676", "#ff3d8b", "#00b8ff", "#ff7300"]
        : ["#2563eb", "#0f172a", "#dc2626", "#059669"];
    colorOpts.forEach(hex => {
        const dot = document.createElement("button");
        dot.type = "button";
        dot.className = "sel-color-dot";
        dot.style.background = hex;
        dot.title = "تغيير اللون";
        dot.onclick = (ev) => {
            ev.stopPropagation();
            saveHistoryState(bookState.currentPage);
            ann.color = hex;
            saveBookPageAnnotationToCloud(bookState.currentPage);
            redrawCurrentPageAnnotations();
        };
        tb.appendChild(dot);
    });

    const sep = document.createElement("span");
    sep.className = "sel-sep";
    tb.appendChild(sep);

    if (ann.type === "text" || ann.type === "note" || ann.type === "sticker") {
        const editBtn = document.createElement("button");
        editBtn.type = "button";
        editBtn.innerHTML = `<i class="fa-solid fa-pen"></i>`;
        editBtn.title = "تعديل النص";
        editBtn.onclick = (ev) => {
            ev.stopPropagation();
            openBookInlineTextEditor({ existingIndex: idx, x: ann.x || 80, y: ann.y || 80 });
        };
        tb.appendChild(editBtn);
    }

    const dupBtn = document.createElement("button");
    dupBtn.type = "button";
    dupBtn.innerHTML = `<i class="fa-regular fa-copy"></i>`;
    dupBtn.title = "تكرار";
    dupBtn.onclick = (ev) => {
        ev.stopPropagation();
        duplicateSelectedAnnotation();
    };
    tb.appendChild(dupBtn);

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "btn-sel-delete";
    delBtn.innerHTML = `<i class="fa-solid fa-trash-can"></i>`;
    delBtn.title = "حذف";
    delBtn.onclick = (ev) => {
        ev.stopPropagation();
        deleteSelectedAnnotation();
    };
    tb.appendChild(delBtn);

    layer.appendChild(tb);
}

function closeBookInlineTextEditor(commit = false) {
    if (!_activeInlineTextEditor) return;
    const ed = _activeInlineTextEditor;
    _activeInlineTextEditor = null;

    const val = ed.textarea.value.trim();
    if (commit) {
        const page = ed.page;
        if (!bookState.annotations[page]) bookState.annotations[page] = [];
        if (ed.existingIndex !== null && ed.existingIndex !== undefined && bookState.annotations[page][ed.existingIndex]) {
            const target = bookState.annotations[page][ed.existingIndex];
            const prevVal = target.type === "sticker" ? (target.note || "") : (target.text || "");
            if (val !== prevVal) {
                saveHistoryState(page);
                if (target.type === "sticker") target.note = val || "";
                else target.text = val || "";
                saveBookPageAnnotationToCloud(page);
            }
        } else if (val.length > 0) {
            saveHistoryState(page);
            bookState.annotations[page].push({
                type: "text",
                text: val,
                x: ed.x,
                y: ed.y,
                color: getBookToolColor("text"),
                size: bookState.textFontSize || 17
            });
            saveBookPageAnnotationToCloud(page);
        }
    }

    ed.wrapper.remove();
    redrawCurrentPageAnnotations();
}

function openBookInlineTextEditor({ x, y, existingIndex = null }) {
    closeBookInlineTextEditor(true);
    const layer = document.getElementById("book-inline-text-layer");
    if (!layer) return;

    const page = bookState.currentPage;
    const existing = (existingIndex !== null && bookState.annotations[page]) ? bookState.annotations[page][existingIndex] : null;
    const zoom = bookState.zoom || 1.0;

    const initialText = existing ? (existing.type === "sticker" ? (existing.note || "") : (existing.text || "")) : "";
    const fontSize = (existing && existing.size) ? existing.size : (bookState.textFontSize || 17);
    const color = (existing && existing.color && existing.type === "text") ? existing.color : getBookToolColor("text");

    const wrapper = document.createElement("div");
    wrapper.className = "book-inline-text-editor";
    const cssLeft = Math.max(8, Math.min(Math.max(8, layer.clientWidth - 200), x * zoom));
    const cssTop = Math.max(8, Math.min(Math.max(8, layer.clientHeight - 90), (y - fontSize) * zoom));
    wrapper.style.left = `${cssLeft}px`;
    wrapper.style.top = `${cssTop}px`;

    const textarea = document.createElement("textarea");
    textarea.dir = "auto";
    textarea.placeholder = "اكتب ملاحظتك هنا... (عربي أو English)";
    textarea.value = initialText === "Double-click to edit note..." || initialText === "Double-click to add clinical note..." ? "" : initialText;
    textarea.style.fontSize = `${Math.max(12, Math.round(fontSize * zoom))}px`;
    textarea.style.color = color;

    const actions = document.createElement("div");
    actions.className = "book-inline-text-actions";
    actions.innerHTML = `<span class="book-inline-text-hint">Ctrl+Enter للحفظ</span>`;
    const btns = document.createElement("div");
    btns.className = "book-inline-text-btns";

    const btnCancel = document.createElement("button");
    btnCancel.type = "button";
    btnCancel.className = "btn-cancel-txt";
    btnCancel.title = "إلغاء (Esc)";
    btnCancel.innerHTML = `<i class="fa-solid fa-xmark"></i>`;
    btnCancel.onclick = (e) => { e.stopPropagation(); closeBookInlineTextEditor(false); };

    const btnCommit = document.createElement("button");
    btnCommit.type = "button";
    btnCommit.className = "btn-commit-txt";
    btnCommit.title = "حفظ";
    btnCommit.innerHTML = `<i class="fa-solid fa-check"></i>`;
    btnCommit.onclick = (e) => { e.stopPropagation(); closeBookInlineTextEditor(true); };

    btns.appendChild(btnCancel);
    btns.appendChild(btnCommit);
    actions.appendChild(btns);

    wrapper.appendChild(textarea);
    wrapper.appendChild(actions);
    layer.appendChild(wrapper);

    _activeInlineTextEditor = { wrapper, textarea, page, x, y, existingIndex };

    textarea.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
            e.preventDefault();
            closeBookInlineTextEditor(false);
        } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            closeBookInlineTextEditor(true);
        }
    });

    setTimeout(() => {
        textarea.focus();
        textarea.setSelectionRange(textarea.value.length, textarea.value.length);
    }, 10);
}

// Floating PDF Text Selection Action Menu Listener
function initPdfTextSelectionListener() {
    const viewport = document.getElementById("book-canvas-viewport");
    const menu = document.getElementById("pdf-text-select-menu");
    if (!viewport || !menu || viewport.dataset.textSelectBound) return;
    viewport.dataset.textSelectBound = "true";

    document.addEventListener("selectionchange", () => {
        if (state.activeView !== "hawari-book") return;
        const sel = window.getSelection();
        const text = sel ? sel.toString().trim() : "";
        if (text.length > 0) {
            const range = sel.getRangeAt(0);
            const rect = range.getBoundingClientRect();
            const vpRect = viewport.getBoundingClientRect();

            if (rect.top >= vpRect.top && rect.bottom <= vpRect.bottom) {
                menu.style.top = `${Math.max(10, rect.top - vpRect.top - 45)}px`;
                menu.style.left = `${Math.max(10, rect.left - vpRect.left + (rect.width / 2) - 100)}px`;
                menu.classList.remove("hidden");
                menu.dataset.selectedText = text;
                return;
            }
        }
        menu.classList.add("hidden");
    });
}

window.pdfTextActionHighlight = function() {
    const menu = document.getElementById("pdf-text-select-menu");
    const text = menu ? menu.dataset.selectedText : "";
    if (text) {
        showToast("Text Highlighted", `Highlighted: "${text.substring(0, 25)}..."`, "success");
        if (menu) menu.classList.add("hidden");
    }
};

window.pdfTextActionAddNote = function() {
    const menu = document.getElementById("pdf-text-select-menu");
    const text = menu ? menu.dataset.selectedText : "";
    if (text) {
        addStickyNoteOnPage();
        const page = bookState.currentPage;
        const list = bookState.annotations[page];
        if (list && list.length > 0) {
            list[list.length - 1].text = text;
            redrawBookCanvas();
        }
        if (menu) menu.classList.add("hidden");
    }
};

window.pdfTextActionCreateFlashcard = function() {
    const menu = document.getElementById("pdf-text-select-menu");
    const text = menu ? menu.dataset.selectedText : "";
    const modal = document.getElementById("modal-create-flashcard");
    const front = document.getElementById("fc-new-front");
    if (front && text) front.value = text;
    if (modal) modal.classList.remove("hidden");
    if (menu) menu.classList.add("hidden");
};

window.pdfTextActionGenerateMcq = function() {
    const menu = document.getElementById("pdf-text-select-menu");
    const text = menu ? menu.dataset.selectedText : "";
    if (text) {
        showToast("AI MCQ Generator", `Generating MCQ from text: "${text.substring(0, 30)}..."`, "info");
        if (menu) menu.classList.add("hidden");
    }
};

window.pdfTextActionCopy = function() {
    const menu = document.getElementById("pdf-text-select-menu");
    const text = menu ? menu.dataset.selectedText : "";
    if (text) {
        navigator.clipboard.writeText(text);
        showToast("Copied", "Text copied to clipboard.", "info");
        if (menu) menu.classList.add("hidden");
    }
};

// Pro Multi-Layer Canvas Drawing Engine (Pointer Events + Coalesced + Bézier + Fountain + Hold-to-Shape + Smart Eraser + Select/Move + Palm Rejection)
function initBookCanvasDrawing() {
    const animCanvas = document.getElementById("book-annotation-canvas");
    if (!animCanvas) return;

    animCanvas.style.pointerEvents = "auto";
    updateBookViewportCursor(bookState.activeTool || "pan");

    if (animCanvas.dataset.drawingBound === "true") return;
    animCanvas.dataset.drawingBound = "true";

    let startX = 0;
    let startY = 0;
    let lastX = 0;
    let lastY = 0;
    let lastTime = 0;
    let isDrawing = false;
    let isPanningViewport = false;
    let panStartClientX = 0;
    let panStartClientY = 0;
    let panStartScrollLeft = 0;
    let panStartScrollTop = 0;
    let isDraggingSelection = false;
    let selectionMoved = false;
    let selectionHistorySaved = false;
    let eraserHistorySaved = false;
    let eraserDidDelete = false;
    let currentStroke = null;
    let snappedPreviewShape = null;
    let holdShapeTimer = null;
    let lastMoveAnchor = null;

    const getViewportEl = () => document.getElementById("book-canvas-viewport");

    const cancelHoldShapeTimer = () => {
        if (holdShapeTimer) {
            clearTimeout(holdShapeTimer);
            holdShapeTimer = null;
        }
    };

    const showSnapFeedbackPill = (label) => {
        const layer = document.getElementById("book-inline-text-layer");
        if (!layer) return;
        const prev = layer.querySelector(".book-snap-toast-pill");
        if (prev) prev.remove();
        const pill = document.createElement("div");
        pill.className = "book-snap-toast-pill";
        pill.innerText = label;
        layer.appendChild(pill);
        setTimeout(() => { if (pill.parentNode) pill.remove(); }, 950);
    };

    const getCoordsFromClient = (clientX, clientY) => {
        const rect = animCanvas.getBoundingClientRect();
        const cssX = clientX - rect.left;
        const cssY = clientY - rect.top;
        const ratioX = rect.width > 0 ? Math.max(0, Math.min(1, cssX / rect.width)) : 0;
        const ratioY = rect.height > 0 ? Math.max(0, Math.min(1, cssY / rect.height)) : 0;
        const base = getBookBasePageDims(animCanvas);
        return {
            x: ratioX * base.width,
            y: ratioY * base.height
        };
    };

    const getCoords = (e) => {
        let clientX = e.clientX;
        let clientY = e.clientY;
        if (clientX === undefined && e.touches && e.touches.length > 0) {
            clientX = e.touches[0].clientX;
            clientY = e.touches[0].clientY;
        } else if (clientX === undefined && e.changedTouches && e.changedTouches.length > 0) {
            clientX = e.changedTouches[0].clientX;
            clientY = e.changedTouches[0].clientY;
        }
        return getCoordsFromClient(clientX !== undefined ? clientX : 0, clientY !== undefined ? clientY : 0);
    };

    const drawEraserCursorRing = (pt) => {
        const liveCanvas = document.getElementById("book-live-canvas");
        if (!liveCanvas) return;
        const ctx = liveCanvas.getContext("2d");
        ctx.clearRect(0, 0, liveCanvas.width, liveCanvas.height);
        const dpr = window.devicePixelRatio || 1.5;
        const renderScale = (bookState.zoom || 1.0) * dpr;
        ctx.save();
        ctx.scale(renderScale, renderScale);
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, Math.max(7, (bookState.eraserSize || 22) / 2), 0, Math.PI * 2);
        ctx.strokeStyle = "rgba(239, 68, 68, 0.85)";
        ctx.fillStyle = "rgba(239, 68, 68, 0.12)";
        ctx.lineWidth = 1.5;
        ctx.fill();
        ctx.stroke();
        ctx.restore();
    };

    const renderActiveLiveStroke = () => {
        if (!currentStroke) return;
        const dpr = window.devicePixelRatio || 1.5;
        const renderScale = (bookState.zoom || 1.0) * dpr;

        if (currentStroke.type === "highlighter") {
            // Render committed highlights + single active smooth path on #book-highlighter-canvas (zero overlap blobs!)
            redrawHighlighterLayer(snappedPreviewShape ? snappedPreviewShape : currentStroke);
            clearBookLiveCanvas();
            return;
        }

        const liveCanvas = document.getElementById("book-live-canvas");
        if (!liveCanvas) return;
        const ctx = liveCanvas.getContext("2d");
        ctx.clearRect(0, 0, liveCanvas.width, liveCanvas.height);
        ctx.save();
        ctx.scale(renderScale, renderScale);
        drawSingleStroke(ctx, snappedPreviewShape ? snappedPreviewShape : currentStroke);
        ctx.restore();
    };

    const scheduleHoldToShape = () => {
        cancelHoldShapeTimer();
        if (!currentStroke || (currentStroke.type !== "pen" && currentStroke.type !== "highlighter")) return;
        holdShapeTimer = setTimeout(() => {
            if (!isDrawing || !currentStroke || !currentStroke.points || currentStroke.points.length < 4) return;
            if (currentStroke.type === "highlighter") {
                const first = currentStroke.points[0];
                const last = currentStroke.points[currentStroke.points.length - 1];
                const len = Math.hypot(last.x - first.x, last.y - first.y);
                if (len < 24) return;
                const angleDeg = Math.abs(Math.atan2(last.y - first.y, last.x - first.x) * 180 / Math.PI);
                const endY = (angleDeg < 10 || angleDeg > 170) ? first.y : last.y;
                snappedPreviewShape = {
                    type: "highlighter",
                    color: currentStroke.color,
                    size: currentStroke.size,
                    opacity: currentStroke.opacity || bookState.highlighterOpacity || 0.60,
                    points: [{ x: first.x, y: first.y }, { x: last.x, y: endY }]
                };
                renderActiveLiveStroke();
                showSnapFeedbackPill("✨ تم تعديل الخط المستقيم");
            } else if (currentStroke.type === "pen") {
                const detected = detectGeometricShape(currentStroke.points);
                if (detected) {
                    snappedPreviewShape = {
                        ...detected,
                        color: currentStroke.color,
                        size: currentStroke.size
                    };
                    renderActiveLiveStroke();
                    const names = { line: "خط مستقيم", circle: "دائرة", rectangle: "مربع" };
                    showSnapFeedbackPill(`✨ تم التحويل إلى ${names[detected.type] || "شكل"}`);
                }
            }
        }, 380);
    };

    const applyStrokeEraserAt = (pt) => {
        const page = bookState.currentPage;
        const annList = bookState.annotations[page];
        if (!annList || annList.length === 0) return;
        const tol = Math.max(8, (bookState.eraserSize || 22) / 2);
        let removedAny = false;
        for (let i = annList.length - 1; i >= 0; i--) {
            const ann = annList[i];
            if (ann.type === "eraser") continue;
            if (hitTestAnnotation(ann, pt, tol)) {
                if (!eraserHistorySaved) {
                    saveHistoryState(page);
                    eraserHistorySaved = true;
                }
                annList.splice(i, 1);
                removedAny = true;
                eraserDidDelete = true;
            }
        }
        if (removedAny) {
            redrawCurrentPageAnnotations();
        }
    };

    const computeFountainWidth = (e, coords, now) => {
        const base = bookState.penSize || 2.5;
        if (e.pointerType === "pen" && e.pressure && e.pressure > 0 && e.pressure !== 0.5) {
            return Math.max(0.8, Math.min(base * 2.1, base * (0.45 + e.pressure * 1.2)));
        }
        const dt = Math.max(1, now - lastTime);
        const dist = Math.hypot(coords.x - lastX, coords.y - lastY);
        const speed = dist / dt; // base units per ms
        const factor = Math.max(0.55, Math.min(1.38, 1.32 - speed * 0.48));
        return Math.round(base * factor * 10) / 10;
    };

    const startDraw = (e) => {
        if (window._isPinching || (e.pointerType === "touch" && !e.isPrimary)) return;
        const tool = bookState.activeTool || "pan";

        // Tablet Palm Rejection / Stylus-Only Mode: touch scrolls viewport instead of drawing!
        if (bookState.stylusOnly && e.pointerType === "touch" && tool !== "pan") {
            const vp = getViewportEl();
            if (vp) {
                isPanningViewport = true;
                panStartClientX = e.clientX;
                panStartClientY = e.clientY;
                panStartScrollLeft = vp.scrollLeft;
                panStartScrollTop = vp.scrollTop;
            }
            return;
        }

        // Pan mode: smooth mouse click-drag scrolling (touch scrolls natively via CSS touch-action!)
        if (tool === "pan") {
            if (e.pointerType === "mouse") {
                const vp = getViewportEl();
                if (vp) {
                    isPanningViewport = true;
                    panStartClientX = e.clientX;
                    panStartClientY = e.clientY;
                    panStartScrollLeft = vp.scrollLeft;
                    panStartScrollTop = vp.scrollTop;
                    vp.classList.add("book-cursor-grabbing");
                    if (e.preventDefault) e.preventDefault();
                }
            }
            return;
        }

        if (e.preventDefault) e.preventDefault();

        // Commit open inline text editor if clicking outside
        if (_activeInlineTextEditor) {
            closeBookInlineTextEditor(true);
            if (tool === "text") return;
        }

        const coords = getCoords(e);
        startX = coords.x;
        startY = coords.y;
        lastX = coords.x;
        lastY = coords.y;
        lastTime = performance.now();
        lastMoveAnchor = { x: coords.x, y: coords.y };
        snappedPreviewShape = null;

        // Direct Inline Text Tool
        if (tool === "text") {
            const page = bookState.currentPage;
            const annList = bookState.annotations[page] || [];
            for (let i = annList.length - 1; i >= 0; i--) {
                const a = annList[i];
                if ((a.type === "text" || a.type === "note" || a.type === "sticker") && hitTestAnnotation(a, coords, 6)) {
                    openBookInlineTextEditor({ existingIndex: i, x: a.x || coords.x, y: a.y || coords.y });
                    return;
                }
            }
            openBookInlineTextEditor({ x: coords.x, y: coords.y });
            return;
        }

        // Select / Move Tool
        if (tool === "select") {
            const page = bookState.currentPage;
            const annList = bookState.annotations[page] || [];
            let hitIdx = null;
            for (let i = annList.length - 1; i >= 0; i--) {
                if (annList[i].type === "eraser") continue;
                if (hitTestAnnotation(annList[i], coords, 10)) {
                    hitIdx = i;
                    break;
                }
            }
            if (hitIdx !== null) {
                bookState.selectedAnnotationIndex = hitIdx;
                isDraggingSelection = true;
                selectionMoved = false;
                selectionHistorySaved = false;
                if (e.pointerId !== undefined && animCanvas.setPointerCapture) {
                    try { animCanvas.setPointerCapture(e.pointerId); } catch (err) {}
                }
                renderBookSelectionUI();
            } else {
                clearBookSelectionUI();
            }
            return;
        }

        if (e.pointerId !== undefined && animCanvas.setPointerCapture) {
            try { animCanvas.setPointerCapture(e.pointerId); } catch (err) {}
        }

        // Pro Laser Tool
        if (tool === "laser") {
            laserDots.push({ x: coords.x, y: coords.y, time: performance.now() });
            ensureLaserLoopRunning();
            isDrawing = true;
            return;
        }

        const page = bookState.currentPage;
        if (!bookState.annotations[page]) bookState.annotations[page] = [];

        if (tool === "eraser") {
            eraserHistorySaved = false;
            eraserDidDelete = false;
            isDrawing = true;
            drawEraserCursorRing(coords);
            if ((bookState.eraserMode || "stroke") === "stroke") {
                applyStrokeEraserAt(coords);
            } else {
                saveHistoryState(page);
                currentStroke = {
                    type: "eraser",
                    size: bookState.eraserSize || 22,
                    points: [{ x: coords.x, y: coords.y }]
                };
            }
            return;
        }

        if (tool === "pen" || tool === "highlighter") {
            const isHL = tool === "highlighter";
            const size = isHL ? (bookState.highlighterSize || 20) : (bookState.penSize || 2.5);
            const color = getBookToolColor(tool);
            currentStroke = {
                type: tool,
                color,
                size,
                points: [{ x: coords.x, y: coords.y }]
            };
            if (isHL) {
                currentStroke.opacity = bookState.highlighterOpacity || 0.60;
            } else if (bookState.penStyle === "fountain") {
                currentStroke.penStyle = "fountain";
                currentStroke.widths = [computeFountainWidth(e, coords, lastTime)];
            }
            isDrawing = true;
            renderActiveLiveStroke();
            scheduleHoldToShape();
            return;
        }

        if (tool === "underline" || tool === "shape") {
            isDrawing = true;
            const sType = tool === "underline" ? "underline" : (bookState.shapeType || "arrow");
            currentStroke = {
                type: sType,
                color: getBookToolColor(tool),
                size: tool === "underline" ? (bookState.strokeSize || 3) : (bookState.shapeSize || 2.5),
                x: startX,
                y: startY,
                toX: startX,
                toY: startY,
                width: 0,
                height: 0
            };
            renderActiveLiveStroke();
        }
    };

    const drawMove = (e) => {
        if (window._isPinching) return;

        // Viewport mouse-pan or palm-rejection touch-scroll
        if (isPanningViewport) {
            const vp = getViewportEl();
            if (vp) {
                vp.scrollLeft = panStartScrollLeft - (e.clientX - panStartClientX);
                vp.scrollTop = panStartScrollTop - (e.clientY - panStartClientY);
            }
            if (e.preventDefault) e.preventDefault();
            return;
        }

        const tool = bookState.activeTool || "pan";

        // Laser hover dot on desktop when in dot mode
        if (tool === "laser" && !isDrawing) {
            if (bookState.laserMode === "dot" && e.pointerType === "mouse") {
                const hoverPt = getCoords(e);
                laserDots = [{ x: hoverPt.x, y: hoverPt.y, time: performance.now() }];
                ensureLaserLoopRunning();
            }
            return;
        }

        // Eraser hover ring cursor
        if (tool === "eraser" && !isDrawing) {
            drawEraserCursorRing(getCoords(e));
            return;
        }

        // Select / Move drag
        if (isDraggingSelection && tool === "select") {
            const coords = getCoords(e);
            const dx = coords.x - lastX;
            const dy = coords.y - lastY;
            if (Math.hypot(dx, dy) > 0.5) {
                const page = bookState.currentPage;
                const ann = (bookState.annotations[page] || [])[bookState.selectedAnnotationIndex];
                if (ann) {
                    if (!selectionHistorySaved) {
                        saveHistoryState(page);
                        selectionHistorySaved = true;
                    }
                    translateAnnotation(ann, dx, dy);
                    selectionMoved = true;
                    redrawCurrentPageAnnotations();
                }
                lastX = coords.x;
                lastY = coords.y;
            }
            if (e.preventDefault) e.preventDefault();
            return;
        }

        if (!isDrawing || tool === "pan") return;
        if (e.preventDefault) e.preventDefault();

        const coalesced = (typeof e.getCoalescedEvents === "function") ? e.getCoalescedEvents() : [e];
        const sampleEvents = (coalesced && coalesced.length > 0) ? coalesced : [e];

        if (tool === "laser") {
            const now = performance.now();
            sampleEvents.forEach(ev => {
                const pt = getCoordsFromClient(ev.clientX, ev.clientY);
                laserDots.push({ x: pt.x, y: pt.y, time: now });
            });
            ensureLaserLoopRunning();
            return;
        }

        if (tool === "eraser") {
            sampleEvents.forEach(ev => {
                const pt = getCoordsFromClient(ev.clientX, ev.clientY);
                drawEraserCursorRing(pt);
                if ((bookState.eraserMode || "stroke") === "stroke") {
                    applyStrokeEraserAt(pt);
                } else if (currentStroke) {
                    currentStroke.points.push(pt);
                    // Live erase preview directly on annotation canvas
                    const ctx = animCanvas.getContext("2d");
                    const dpr = window.devicePixelRatio || 1.5;
                    ctx.save();
                    ctx.scale((bookState.zoom || 1.0) * dpr, (bookState.zoom || 1.0) * dpr);
                    ctx.beginPath();
                    ctx.moveTo(lastX, lastY);
                    ctx.lineTo(pt.x, pt.y);
                    ctx.globalCompositeOperation = "destination-out";
                    ctx.lineWidth = currentStroke.size || 22;
                    ctx.lineCap = "round";
                    ctx.stroke();
                    ctx.restore();
                    lastX = pt.x;
                    lastY = pt.y;
                }
            });
            return;
        }

        if (tool === "pen" || tool === "highlighter") {
            if (!currentStroke || !currentStroke.points) return;

            // If user already snapped to a line/shape, allow smoothly resizing endpoint!
            if (snappedPreviewShape && (snappedPreviewShape.type === "line" || snappedPreviewShape.type === "highlighter")) {
                const coords = getCoords(e);
                if (snappedPreviewShape.type === "highlighter") {
                    const p0 = snappedPreviewShape.points[0];
                    const angleDeg = Math.abs(Math.atan2(coords.y - p0.y, coords.x - p0.x) * 180 / Math.PI);
                    const y2 = (angleDeg < 10 || angleDeg > 170) ? p0.y : coords.y;
                    snappedPreviewShape.points = [p0, { x: coords.x, y: y2 }];
                } else {
                    const angleDeg = Math.abs(Math.atan2(coords.y - snappedPreviewShape.y, coords.x - snappedPreviewShape.x) * 180 / Math.PI);
                    snappedPreviewShape.toX = Math.abs(angleDeg - 90) < 7 ? snappedPreviewShape.x : coords.x;
                    snappedPreviewShape.toY = (angleDeg < 7 || angleDeg > 173) ? snappedPreviewShape.y : coords.y;
                }
                renderActiveLiveStroke();
                return;
            }

            const now = performance.now();
            sampleEvents.forEach(ev => {
                const pt = getCoordsFromClient(ev.clientX, ev.clientY);
                if (Math.hypot(pt.x - lastX, pt.y - lastY) < 0.8) return;
                currentStroke.points.push(pt);
                if (currentStroke.penStyle === "fountain" && currentStroke.widths) {
                    currentStroke.widths.push(computeFountainWidth(ev, pt, now));
                }
                if (!lastMoveAnchor || Math.hypot(pt.x - lastMoveAnchor.x, pt.y - lastMoveAnchor.y) > 4) {
                    lastMoveAnchor = pt;
                    scheduleHoldToShape();
                }
                lastX = pt.x;
                lastY = pt.y;
                lastTime = now;
            });

            renderActiveLiveStroke();
            return;
        }

        if (tool === "underline" && currentStroke) {
            const coords = getCoords(e);
            currentStroke.toX = coords.x;
            currentStroke.toY = startY;
            lastX = coords.x;
            lastY = startY;
            renderActiveLiveStroke();
            return;
        }

        if (tool === "shape" && currentStroke) {
            const coords = getCoords(e);
            if (currentStroke.type === "rectangle" || currentStroke.type === "circle") {
                currentStroke.x = Math.min(startX, coords.x);
                currentStroke.y = Math.min(startY, coords.y);
                currentStroke.width = Math.abs(coords.x - startX);
                currentStroke.height = Math.abs(coords.y - startY);
            } else {
                currentStroke.toX = coords.x;
                currentStroke.toY = coords.y;
            }
            lastX = coords.x;
            lastY = coords.y;
            renderActiveLiveStroke();
        }
    };

    const stopDraw = (e) => {
        cancelHoldShapeTimer();

        if (isPanningViewport) {
            isPanningViewport = false;
            const vp = getViewportEl();
            if (vp) vp.classList.remove("book-cursor-grabbing");
            return;
        }

        if (isDraggingSelection) {
            isDraggingSelection = false;
            if (selectionMoved) {
                saveBookPageAnnotationToCloud(bookState.currentPage);
                selectionMoved = false;
            }
            return;
        }

        if (!isDrawing) return;
        isDrawing = false;

        const tool = bookState.activeTool || "pen";
        if (tool === "laser" || tool === "pan") return;

        const page = bookState.currentPage;
        if (!bookState.annotations[page]) bookState.annotations[page] = [];

        if (tool === "eraser") {
            if ((bookState.eraserMode || "stroke") === "stroke") {
                if (eraserDidDelete) {
                    saveBookPageAnnotationToCloud(page);
                    eraserDidDelete = false;
                }
            } else if (currentStroke && currentStroke.points && currentStroke.points.length > 0) {
                currentStroke.points = simplifyPointsRDP(currentStroke.points, 1.2);
                bookState.annotations[page].push(currentStroke);
                currentStroke = null;
                saveBookPageAnnotationToCloud(page);
                redrawCurrentPageAnnotations();
            }
            return;
        }

        if (tool === "underline" || tool === "shape") {
            if (currentStroke) {
                const movedDist = (currentStroke.type === "rectangle" || currentStroke.type === "circle")
                    ? Math.hypot(currentStroke.width || 0, currentStroke.height || 0)
                    : Math.hypot((currentStroke.toX || startX) - startX, (currentStroke.toY || startY) - startY);
                if (movedDist > 4) {
                    saveHistoryState(page);
                    bookState.annotations[page].push(currentStroke);
                    saveBookPageAnnotationToCloud(page);
                }
                currentStroke = null;
                clearBookLiveCanvas();
                redrawCurrentPageAnnotations();
            }
            return;
        }

        if (tool === "pen" || tool === "highlighter") {
            if (snappedPreviewShape) {
                saveHistoryState(page);
                bookState.annotations[page].push(snappedPreviewShape);
                snappedPreviewShape = null;
                currentStroke = null;
                clearBookLiveCanvas();
                saveBookPageAnnotationToCloud(page);
                redrawCurrentPageAnnotations();
                return;
            }

            if (currentStroke && currentStroke.points && currentStroke.points.length > 0) {
                saveHistoryState(page);
                if (tool === "highlighter") {
                    // Smart horizontal straighten when dragging mostly horizontally
                    const first = currentStroke.points[0];
                    const last = currentStroke.points[currentStroke.points.length - 1];
                    const dx = Math.abs(last.x - first.x);
                    const dy = Math.abs(last.y - first.y);
                    let maxYDelta = 0;
                    for (let i = 0; i < currentStroke.points.length; i++) {
                        const d = Math.abs(currentStroke.points[i].y - first.y);
                        if (d > maxYDelta) maxYDelta = d;
                    }
                    if (bookState.highlighterStraightSnap !== false && dx > 24 && dy < 16 && maxYDelta < 18) {
                        const avgY = currentStroke.points.reduce((a, p) => a + p.y, 0) / currentStroke.points.length;
                        const sy = Math.round(avgY * 2) / 2;
                        currentStroke.points = [
                            { x: Math.round(first.x * 2) / 2, y: sy },
                            { x: Math.round(last.x * 2) / 2, y: sy }
                        ];
                    } else {
                        currentStroke.points = simplifyPointsRDP(currentStroke.points, 1.0);
                    }
                } else {
                    if (currentStroke.penStyle === "fountain" && currentStroke.widths && currentStroke.widths.length === currentStroke.points.length) {
                        // Gentle sub-sampling for fountain strokes (keep widths aligned)
                        if (currentStroke.points.length > 60) {
                            const newPts = [];
                            const newW = [];
                            for (let i = 0; i < currentStroke.points.length; i++) {
                                if (i === 0 || i === currentStroke.points.length - 1 || i % 2 === 0) {
                                    newPts.push({ x: Math.round(currentStroke.points[i].x * 2) / 2, y: Math.round(currentStroke.points[i].y * 2) / 2 });
                                    newW.push(currentStroke.widths[i]);
                                }
                            }
                            currentStroke.points = newPts;
                            currentStroke.widths = newW;
                        } else {
                            currentStroke.points = currentStroke.points.map(p => ({ x: Math.round(p.x * 2) / 2, y: Math.round(p.y * 2) / 2 }));
                        }
                    } else {
                        currentStroke.points = simplifyPointsRDP(currentStroke.points, 0.65);
                    }
                }
                bookState.annotations[page].push(currentStroke);
                currentStroke = null;
                clearBookLiveCanvas();
                saveBookPageAnnotationToCloud(page);
                redrawCurrentPageAnnotations();
            }
        }
    };

    // Double click opens the Direct Inline Text Editor (no native prompt()!)
    animCanvas.addEventListener("dblclick", (e) => {
        const coords = getCoords(e);
        const page = bookState.currentPage;
        const annList = bookState.annotations[page] || [];

        for (let i = annList.length - 1; i >= 0; i--) {
            const a = annList[i];
            if (a.type === "text" || a.type === "sticker" || a.type === "note") {
                if (hitTestAnnotation(a, coords, 6)) {
                    openBookInlineTextEditor({ existingIndex: i, x: a.x || coords.x, y: a.y || coords.y });
                    break;
                }
            }
        }
    });

    // Pure Pointer Events ONLY (no duplicate mousedown/mousemove/mouseup!)
    animCanvas.addEventListener("pointerdown", startDraw);
    animCanvas.addEventListener("pointermove", drawMove);
    animCanvas.addEventListener("pointerup", stopDraw);
    animCanvas.addEventListener("pointercancel", stopDraw);
    animCanvas.addEventListener("pointerleave", (e) => {
        if ((bookState.activeTool === "eraser" || (bookState.activeTool === "laser" && bookState.laserMode === "dot")) && !isDrawing) {
            if (laserDots.length === 0) clearBookLiveCanvas();
        }
        if (e.buttons === 0) stopDraw(e);
    });

    // Multi-Touch Pinch-to-Zoom Gesture Engine (Mobile & Tablet touchscreens)
    const stack = document.getElementById("book-canvas-stack");
    if (stack && !stack.dataset.pinchBound) {
        stack.dataset.pinchBound = "true";
        let pinchStartDist = 0;
        let pinchStartZoom = 1.0;
        let currentPinchRatio = 1.0;

        stack.addEventListener("touchstart", (e) => {
            if (e.touches && e.touches.length === 2) {
                window._isPinching = true;
                cancelHoldShapeTimer();
                isDrawing = false;
                currentStroke = null;
                snappedPreviewShape = null;
                clearBookLiveCanvas();
                pinchStartDist = Math.hypot(
                    e.touches[0].clientX - e.touches[1].clientX,
                    e.touches[0].clientY - e.touches[1].clientY
                );
                pinchStartZoom = bookState.zoom || 1.0;
                currentPinchRatio = 1.0;
                stack.style.transition = "none";
                stack.style.transformOrigin = "center top";
            }
        }, { passive: true });

        stack.addEventListener("touchmove", (e) => {
            if (e.touches && e.touches.length === 2 && pinchStartDist > 0) {
                if (e.cancelable) e.preventDefault();
                const dist = Math.hypot(
                    e.touches[0].clientX - e.touches[1].clientX,
                    e.touches[0].clientY - e.touches[1].clientY
                );
                const rawRatio = dist / pinchStartDist;
                currentPinchRatio = 1 + (rawRatio - 1) * 0.65;
                const boundedScale = Math.min(1.8, Math.max(0.75, currentPinchRatio));
                stack.style.transform = `scale(${boundedScale})`;

                const zoomPctEl = document.getElementById("book-zoom-percentage");
                if (zoomPctEl) {
                    const approxPct = Math.round((pinchStartZoom * boundedScale) * 100);
                    zoomPctEl.innerText = `${approxPct}%`;
                }
            }
        }, { passive: false });

        const finishPinch = () => {
            if (window._isPinching) {
                window._isPinching = false;
                pinchStartDist = 0;
                const boundedScale = Math.min(1.8, Math.max(0.75, currentPinchRatio));
                let newZoom = Math.round(pinchStartZoom * boundedScale * 10) / 10;
                newZoom = Math.min(2.2, Math.max(0.6, newZoom));
                stack.style.transition = "transform 0.1s ease-out";
                stack.style.transform = "none";
                bookState.zoom = newZoom;
                bookState.userCustomZoom = true;
                const zoomPctEl = document.getElementById("book-zoom-percentage");
                if (zoomPctEl) zoomPctEl.innerText = `${Math.round(bookState.zoom * 100)}%`;
                redrawBookCanvas();
            }
        };

        stack.addEventListener("touchend", (e) => {
            if (!e.touches || e.touches.length < 2) finishPinch();
        });
        stack.addEventListener("touchcancel", () => finishPinch());
    }
}

function getAnnotationBBox(a) {
    if (a.type === "sticker") return { x: a.x || 100, y: a.y || 120, width: a.width || 140, height: a.height || 38 };
    if (a.type === "note") return { x: a.x || 140, y: a.y || 140, width: a.width || 180, height: a.height || 140 };
    if (a.type === "text") {
        const fs = a.size || 17;
        const lines = String(a.text || "").split("\n");
        const maxChars = Math.max(4, ...lines.map(l => l.length));
        return { x: a.x || 50, y: (a.y || 50) - fs, width: Math.max(60, maxChars * fs * 0.58), height: Math.max(fs + 8, lines.length * fs * 1.4) };
    }
    if (a.type === "rectangle" || a.type === "circle") {
        const x1 = a.x || 0, y1 = a.y || 0;
        const w = a.width || 50, h = a.height || 50;
        return { x: w >= 0 ? x1 : x1 + w, y: h >= 0 ? y1 : y1 + h, width: Math.abs(w), height: Math.abs(h) };
    }
    if (a.type === "line" || a.type === "arrow" || a.type === "underline" || a.type === "strikethrough") {
        const x1 = a.x || a.fromX || 0;
        const y1 = a.y || a.fromY || 0;
        const x2 = a.toX !== undefined ? a.toX : x1 + 40;
        const y2 = (a.type === "underline" || a.type === "strikethrough") ? y1 : (a.toY !== undefined ? a.toY : y1);
        return {
            x: Math.min(x1, x2) - 6,
            y: Math.min(y1, y2) - 6,
            width: Math.abs(x2 - x1) + 12,
            height: Math.abs(y2 - y1) + 12
        };
    }
    if (a.points && a.points.length > 0) {
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        const pad = Math.max(5, (a.size || 3) / 2 + 2);
        a.points.forEach(p => {
            if (p.x < minX) minX = p.x;
            if (p.y < minY) minY = p.y;
            if (p.x > maxX) maxX = p.x;
            if (p.y > maxY) maxY = p.y;
        });
        return { x: minX - pad, y: minY - pad, width: (maxX - minX) + pad * 2, height: (maxY - minY) + pad * 2 };
    }
    return { x: (a.x || a.fromX || 0) - 10, y: (a.y || a.fromY || 0) - 10, width: Math.abs((a.toX || 50) - (a.fromX || 0)) + 20, height: Math.abs((a.toY || 50) - (a.fromY || 0)) + 20 };
}

function drawSmoothBezierPath(ctx, points) {
    if (!points || points.length === 0) return;
    if (points.length === 1) {
        ctx.arc(points[0].x, points[0].y, 0.5, 0, Math.PI * 2);
        return;
    }
    if (points.length === 2) {
        ctx.moveTo(points[0].x, points[0].y);
        ctx.lineTo(points[1].x, points[1].y);
        return;
    }
    ctx.moveTo(points[0].x, points[0].y);
    const mid0x = (points[0].x + points[1].x) / 2;
    const mid0y = (points[0].y + points[1].y) / 2;
    ctx.lineTo(mid0x, mid0y);
    for (let i = 1; i < points.length - 1; i++) {
        const midX = (points[i].x + points[i + 1].x) / 2;
        const midY = (points[i].y + points[i + 1].y) / 2;
        ctx.quadraticCurveTo(points[i].x, points[i].y, midX, midY);
    }
    const last = points[points.length - 1];
    ctx.lineTo(last.x, last.y);
}

function drawSingleStroke(ctx, s) {
    if (!s) return;
    ctx.save();

    if (s.type === "highlighter") {
        ctx.beginPath();
        if (s.points && s.points.length > 0) {
            drawSmoothBezierPath(ctx, s.points);
        } else if (s.fromX !== undefined) {
            ctx.moveTo(s.fromX, s.fromY);
            ctx.lineTo(s.toX, s.toY);
        }
        const vividMap = {
            "#fde047": "#ffea00",
            "#86efac": "#00e676",
            "#f9a8d4": "#ff3d8b",
            "#7dd3fc": "#00b8ff",
            "#fdba74": "#ff7300"
        };
        const rawColor = (s.color || "#ffea00").toLowerCase();
        ctx.strokeStyle = vividMap[rawColor] || s.color || "#ffea00";
        const effOp = (!s.opacity || s.opacity === 0.38) ? 0.60 : s.opacity;
        ctx.globalAlpha = effOp;
        ctx.lineWidth = s.size || 20;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.stroke();

    } else if (s.type === "eraser") {
        ctx.beginPath();
        if (s.points && s.points.length > 0) {
            drawSmoothBezierPath(ctx, s.points);
        } else if (s.fromX !== undefined) {
            ctx.moveTo(s.fromX, s.fromY);
            ctx.lineTo(s.toX, s.toY);
        }
        ctx.globalCompositeOperation = "destination-out";
        ctx.lineWidth = s.size || 22;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.stroke();

    } else if (s.type === "pen" || !s.type) {
        const pts = s.points || (s.fromX !== undefined ? [{ x: s.fromX, y: s.fromY }, { x: s.toX, y: s.toY }] : []);
        ctx.strokeStyle = s.color || "#2563eb";
        ctx.fillStyle = s.color || "#2563eb";
        ctx.globalAlpha = 1.0;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";

        if (s.penStyle === "fountain" && s.widths && s.widths.length === pts.length && pts.length >= 2) {
            for (let i = 1; i < pts.length; i++) {
                ctx.beginPath();
                ctx.moveTo(pts[i - 1].x, pts[i - 1].y);
                ctx.lineTo(pts[i].x, pts[i].y);
                ctx.lineWidth = Math.max(0.7, (s.widths[i - 1] + s.widths[i]) / 2);
                ctx.stroke();
            }
        } else if (pts.length === 1) {
            ctx.beginPath();
            ctx.arc(pts[0].x, pts[0].y, Math.max(1, (s.size || 2.5) / 2), 0, Math.PI * 2);
            ctx.fill();
        } else {
            ctx.beginPath();
            drawSmoothBezierPath(ctx, pts);
            ctx.lineWidth = s.size || 2.5;
            ctx.stroke();
        }

    } else if (s.type === "line") {
        ctx.beginPath();
        ctx.moveTo(s.x, s.y);
        ctx.lineTo(s.toX, s.toY);
        ctx.strokeStyle = s.color || "#2563eb";
        ctx.lineWidth = s.size || 2.5;
        ctx.lineCap = "round";
        ctx.stroke();

    } else if (s.type === "underline") {
        ctx.beginPath();
        ctx.moveTo(s.x, s.y);
        ctx.lineTo(s.toX, s.y);
        ctx.strokeStyle = s.color || "#2563eb";
        ctx.lineWidth = s.size || 3;
        ctx.lineCap = "round";
        ctx.stroke();

    } else if (s.type === "strikethrough") {
        ctx.beginPath();
        ctx.moveTo(s.x, s.y);
        ctx.lineTo(s.toX, s.y);
        ctx.strokeStyle = s.color || "#ef4444";
        ctx.lineWidth = s.size || 3;
        ctx.lineCap = "round";
        ctx.stroke();

    } else if (s.type === "rectangle") {
        ctx.beginPath();
        ctx.rect(s.x, s.y, s.width, s.height);
        ctx.strokeStyle = s.color || "#2563eb";
        ctx.lineWidth = s.size || 2.5;
        ctx.lineJoin = "round";
        ctx.stroke();

    } else if (s.type === "circle") {
        ctx.beginPath();
        const radiusX = Math.abs(s.width) / 2;
        const radiusY = Math.abs(s.height) / 2;
        const centerX = s.x + s.width / 2;
        const centerY = s.y + s.height / 2;
        ctx.ellipse(centerX, centerY, Math.max(1, radiusX), Math.max(1, radiusY), 0, 0, 2 * Math.PI);
        ctx.strokeStyle = s.color || "#2563eb";
        ctx.lineWidth = s.size || 2.5;
        ctx.stroke();

    } else if (s.type === "arrow") {
        drawCanvasArrow(ctx, s.x, s.y, s.toX, s.toY, s.color || "#2563eb", s.size || 2.5);

    } else if (s.type === "text") {
        const fs = s.size || 17;
        ctx.fillStyle = s.color || "#0f172a";
        ctx.font = `600 ${fs}px "Cairo", "Outfit", "Inter", sans-serif`;
        ctx.textBaseline = "alphabetic";
        const lines = String(s.text || "").split("\n");
        const isRtl = /[\u0600-\u06FF]/.test(s.text || "");
        ctx.direction = isRtl ? "rtl" : "ltr";
        ctx.textAlign = "left";
        lines.forEach((line, idx) => {
            ctx.fillText(line, s.x, s.y + idx * fs * 1.38);
        });

    } else if (s.type === "sticker") {
        const w = s.width || 140;
        const h = s.height || 38;
        const radius = 19;
        const color = s.color || "#ef4444";

        ctx.save();
        ctx.translate(s.x, s.y);

        ctx.beginPath();
        ctx.roundRect(0, 0, w, h, radius);
        ctx.fillStyle = color;
        ctx.shadowColor = "rgba(0, 0, 0, 0.15)";
        ctx.shadowBlur = 8;
        ctx.shadowOffsetY = 3;
        ctx.fill();

        ctx.lineWidth = 1.5;
        ctx.strokeStyle = "rgba(255, 255, 255, 0.6)";
        ctx.stroke();

        ctx.fillStyle = "#ffffff";
        ctx.font = "900 12px Inter, sans-serif";
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText((s.badgeType || s.text || "STICKER").toUpperCase(), 14, h / 2);

        if (s.note && s.note !== "Double-click to edit note...") {
            ctx.fillStyle = "rgba(255, 255, 255, 0.85)";
            ctx.font = "500 10px Inter, sans-serif";
            ctx.fillText(s.note.substring(0, 12), 85, h / 2);
        }
        ctx.restore();

    } else if (s.type === "note") {
        const w = s.width || 180;
        const h = s.height || 140;
        const bg = s.color || "#fef08a";

        ctx.save();
        ctx.translate(s.x, s.y);

        ctx.fillStyle = bg;
        ctx.shadowColor = "rgba(0, 0, 0, 0.18)";
        ctx.shadowBlur = 12;
        ctx.shadowOffsetY = 4;
        ctx.fillRect(0, 0, w, h);
        ctx.shadowColor = "transparent";

        ctx.fillStyle = "rgba(0, 0, 0, 0.06)";
        ctx.fillRect(0, 0, w, 24);

        ctx.beginPath();
        ctx.arc(w / 2, 12, 4, 0, 2 * Math.PI);
        ctx.fillStyle = "#ef4444";
        ctx.fill();

        ctx.fillStyle = "#1e293b";
        ctx.font = "500 13px 'Cairo', Outfit, sans-serif";
        ctx.textAlign = "left";
        ctx.textBaseline = "top";

        const lines = (s.text || "Double-click to add clinical note...").split("\n");
        lines.forEach((line, idx) => {
            if (idx < 6) ctx.fillText(line, 12, 32 + idx * 18);
        });
        ctx.restore();
    }
    ctx.restore();
}

function drawCanvasArrow(ctx, fromx, fromy, tox, toy, color, lineWidth = 2.5) {
    const headlen = Math.max(10, lineWidth * 4.2);
    const angle = Math.atan2(toy - fromy, tox - fromx);
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.lineCap = "round";

    ctx.beginPath();
    ctx.moveTo(fromx, fromy);
    ctx.lineTo(tox - headlen * 0.55 * Math.cos(angle), toy - headlen * 0.55 * Math.sin(angle));
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(tox, toy);
    ctx.lineTo(tox - headlen * Math.cos(angle - Math.PI / 6), toy - headlen * Math.sin(angle - Math.PI / 6));
    ctx.lineTo(tox - headlen * Math.cos(angle + Math.PI / 6), toy - headlen * Math.sin(angle + Math.PI / 6));
    ctx.closePath();
    ctx.fill();
}

function makeWidgetDraggable(elmnt) {
    let pos1 = 0, pos2 = 0, pos3 = 0, pos4 = 0;
    elmnt.onmousedown = dragMouseDown;

    function dragMouseDown(e) {
        e.preventDefault();
        pos3 = e.clientX;
        pos4 = e.clientY;
        document.onmouseup = closeDragElement;
        document.onmousemove = elementDrag;
    }

    function elementDrag(e) {
        e.preventDefault();
        pos1 = pos3 - e.clientX;
        pos2 = pos4 - e.clientY;
        pos3 = e.clientX;
        pos4 = e.clientY;
        elmnt.style.top = (elmnt.offsetTop - pos2) + "px";
        elmnt.style.left = (elmnt.offsetLeft - pos1) + "px";
    }

    function closeDragElement() {
        document.onmouseup = null;
        document.onmousemove = null;
    }
}

// Drawer Sub-tabs
function bindDrawerSubtabs() {
    const btnThumbs = document.getElementById("btn-drawer-tab-thumbs");
    const btnToc = document.getElementById("btn-drawer-tab-toc");
    const btnBookmarks = document.getElementById("btn-drawer-tab-bookmarks");

    const paneThumbs = document.getElementById("drawer-pane-thumbs");
    const paneToc = document.getElementById("drawer-pane-toc");
    const paneBookmarks = document.getElementById("drawer-pane-bookmarks");

    if (btnThumbs && !btnThumbs.dataset.bound) {
        btnThumbs.dataset.bound = "true";
        btnThumbs.onclick = () => {
            btnThumbs.classList.add("active");
            if (btnToc) btnToc.classList.remove("active");
            if (btnBookmarks) btnBookmarks.classList.remove("active");

            if (paneThumbs) paneThumbs.classList.remove("hidden");
            if (paneToc) paneToc.classList.add("hidden");
            if (paneBookmarks) paneBookmarks.classList.add("hidden");

            renderBookDrawerThumbnails();
        };
    }

    if (btnToc && !btnToc.dataset.bound) {
        btnToc.dataset.bound = "true";
        btnToc.onclick = () => {
            btnToc.classList.add("active");
            if (btnThumbs) btnThumbs.classList.remove("active");
            if (btnBookmarks) btnBookmarks.classList.remove("active");

            if (paneToc) paneToc.classList.remove("hidden");
            if (paneThumbs) paneThumbs.classList.add("hidden");
            if (paneBookmarks) paneBookmarks.classList.add("hidden");

            renderBookDrawerToc();
        };
    }

    if (btnBookmarks && !btnBookmarks.dataset.bound) {
        btnBookmarks.dataset.bound = "true";
        btnBookmarks.onclick = () => {
            btnBookmarks.classList.add("active");
            if (btnThumbs) btnThumbs.classList.remove("active");
            if (btnToc) btnToc.classList.remove("active");

            if (paneBookmarks) paneBookmarks.classList.remove("hidden");
            if (paneThumbs) paneThumbs.classList.add("hidden");
            if (paneToc) paneToc.classList.add("hidden");

            renderBookDrawerBookmarks();
        };
    }
}

function renderBookDrawerThumbnails() {
    const pane = document.getElementById("drawer-pane-thumbs");
    if (!pane) return;
    pane.innerHTML = "";

    const pagesToRender = Math.min(bookState.numPages, 30);
    for (let p = 1; p <= pagesToRender; p++) {
        const card = document.createElement("div");
        card.className = `book-thumbnail-card ${p === bookState.currentPage ? 'active' : ''}`;
        card.innerHTML = `
            <div style="font-size: 0.7rem; color: var(--text-muted); margin-bottom: 2px;">Page ${p}</div>
            <div style="height: 70px; background: #ffffff; border-radius: 4px; border: 1px solid var(--border-color); display: flex; align-items: center; justify-content: center; font-size: 0.65rem; color: #000;">
                Hawari p.${p}
            </div>
        `;
        card.onclick = () => {
            bookState.currentPage = p;
            redrawBookCanvas();
        };
        pane.appendChild(card);
    }
}

function renderBookDrawerToc() {
    const ul = document.getElementById("book-toc-list");
    if (!ul) return;
    ul.innerHTML = `
        <li style="padding: 6px 0; border-bottom: 1px solid var(--border-color); cursor: pointer;" onclick="bookState.currentPage=1; redrawBookCanvas();">
            <strong style="color: var(--primary-color);">Chapter 1:</strong> Infection Control Principles (p. 1)
        </li>
        <li style="padding: 6px 0; border-bottom: 1px solid var(--border-color); cursor: pointer;" onclick="bookState.currentPage=5; redrawBookCanvas();">
            <strong style="color: var(--primary-color);">Chapter 2:</strong> General Bacteriology & Virology (p. 5)
        </li>
        <li style="padding: 6px 0; border-bottom: 1px solid var(--border-color); cursor: pointer;" onclick="bookState.currentPage=12; redrawBookCanvas();">
            <strong style="color: var(--primary-color);">Chapter 3:</strong> Clinical Dermatology Lesions (p. 12)
        </li>
        <li style="padding: 6px 0; border-bottom: 1px solid var(--border-color); cursor: pointer;" onclick="bookState.currentPage=25; redrawBookCanvas();">
            <strong style="color: var(--primary-color);">Chapter 4:</strong> High-Yield Past Exam Board MCQs (p. 25)
        </li>
    `;
}

function renderBookDrawerBookmarks() {
    const listEl = document.getElementById("book-bookmarks-list");
    if (!listEl) return;
    listEl.innerHTML = "";

    if (bookState.bookmarks.length === 0) {
        listEl.innerHTML = `<span class="text-muted" style="font-size: 0.8rem; text-align: center; display: block; padding: 10px;">No bookmarked pages yet.</span>`;
        return;
    }

    bookState.bookmarks.forEach(p => {
        const item = document.createElement("div");
        item.style.cssText = "display: flex; align-items: center; justify-content: space-between; background: var(--bg-primary); padding: 6px 10px; border-radius: 6px; border: 1px solid var(--border-color); font-size: 0.82rem; cursor: pointer;";
        item.innerHTML = `
            <span><i class="fa-solid fa-bookmark text-warning"></i> Page ${p}</span>
            <button class="btn btn-secondary" style="padding: 2px 6px; font-size: 0.7rem;">Go</button>
        `;
        item.onclick = () => {
            bookState.currentPage = p;
            redrawBookCanvas();
        };
        listEl.appendChild(item);
    });
}

function redrawHighlighterLayer(activeHighlightStroke = null) {
    const hlCanvas = document.getElementById("book-highlighter-canvas");
    if (!hlCanvas) return;
    const hctx = hlCanvas.getContext("2d");
    hctx.clearRect(0, 0, hlCanvas.width, hlCanvas.height);

    const dpr = window.devicePixelRatio || 1.5;
    const renderScale = (bookState.zoom || 1.0) * dpr;

    hctx.save();
    hctx.scale(renderScale, renderScale);
    const annList = bookState.annotations[bookState.currentPage] || [];
    annList.forEach(stroke => {
        if (stroke && stroke.type === "highlighter") {
            drawSingleStroke(hctx, stroke);
        }
    });
    if (activeHighlightStroke) {
        drawSingleStroke(hctx, activeHighlightStroke);
    }
    hctx.restore();
}

function redrawCurrentPageAnnotations() {
    const animCanvas = document.getElementById("book-annotation-canvas");
    if (!animCanvas) return;
    const ctx = animCanvas.getContext("2d");
    ctx.clearRect(0, 0, animCanvas.width, animCanvas.height);

    const hlCanvas = document.getElementById("book-highlighter-canvas");
    const hasSeparateHL = Boolean(hlCanvas);
    if (hasSeparateHL) {
        redrawHighlighterLayer(null);
    }

    const dpr = window.devicePixelRatio || 1.5;
    const renderScale = (bookState.zoom || 1.0) * dpr;

    ctx.save();
    ctx.scale(renderScale, renderScale);

    const page = bookState.currentPage;
    const annList = bookState.annotations[page] || [];
    annList.forEach((stroke) => {
        if (!stroke) return;
        if (hasSeparateHL && stroke.type === "highlighter") return;
        drawSingleStroke(ctx, stroke);
    });

    ctx.restore();

    if (bookState.selectedAnnotationIndex !== null && bookState.selectedAnnotationIndex !== undefined) {
        renderBookSelectionUI();
    } else if (laserDots.length === 0) {
        clearBookLiveCanvas();
    }
}

function drawSelectionBox(ctx, bounds) {
    if (!bounds) return;
    ctx.save();
    ctx.strokeStyle = "#3b82f6";
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 4]);
    ctx.strokeRect(bounds.x - 4, bounds.y - 4, bounds.width + 8, bounds.height + 8);
    ctx.restore();
}

// Redraw canvas pages & overlays
async function redrawBookCanvas() {
    saveUserBookProgress();

    const pageNumInput = document.getElementById("book-goto-page-input");
    const totalPagesEl = document.getElementById("book-total-pages-num");
    const zoomPctEl = document.getElementById("book-zoom-percentage");
    const lockOverlay = document.getElementById("book-page-lock-overlay");

    const accessInfo = getBookAccessLevel(state.currentUser);
    const maxPage = accessInfo.isFullGrant ? (bookState.numPages || 9999) : Math.min(10, bookState.numPages || 10);

    // Enforce maxPage bounds strictly
    if (bookState.currentPage > maxPage) {
        bookState.currentPage = maxPage;
        showToast("معاينة مجانية", "تم الوصول للحد الأقصى للمعاينة المجانية (10 صفحات). يرجى طلب الوصول الكامل من المشرف.", "warning");
    }

    rebuildBookVirtualPages();
    if (pageNumInput) pageNumInput.value = bookState.currentPage;
    if (totalPagesEl) totalPagesEl.innerText = bookState.numPages;
    if (pageNumInput) pageNumInput.max = bookState.numPages;
    if (zoomPctEl) zoomPctEl.innerText = `${Math.round(bookState.zoom * 100)}%`;

    const curVirtualEarly = bookState.virtualPageMap && bookState.virtualPageMap[bookState.currentPage - 1];
    const btnDeleteBlank = document.getElementById("btn-delete-blank-page");
    if (btnDeleteBlank) {
        if (curVirtualEarly && curVirtualEarly.type === "blank") {
            btnDeleteBlank.classList.remove("hidden");
        } else {
            btnDeleteBlank.classList.add("hidden");
        }
    }
    if (curVirtualEarly && curVirtualEarly.type === "blank") {
        if (lockOverlay) lockOverlay.classList.add("hidden");
        renderBlankScratchpadCanvas(curVirtualEarly);
        redrawCurrentPageAnnotations();
        return;
    }

    // Show lock overlay if normal student exceeds page 10
    if (bookState.currentPage >= 10 && !accessInfo.isFullGrant) {
        if (lockOverlay) lockOverlay.classList.remove("hidden");
    } else {
        if (lockOverlay) lockOverlay.classList.add("hidden");
    }

    updateBookmarkIcon();

    const pdfCanvas = document.getElementById("book-pdf-canvas");
    const animCanvas = document.getElementById("book-annotation-canvas");
    const stack = document.getElementById("book-canvas-stack");

    if (!pdfCanvas || !animCanvas) return;

    // Apply strict copy & screenshot protection on canvas stack
    if (stack && !stack.dataset.protected) {
        stack.dataset.protected = "true";
        stack.style.userSelect = "none";
        stack.style.webkitUserSelect = "none";
        stack.style.webkitTouchCallout = "none";
        
        stack.addEventListener("contextmenu", e => e.preventDefault());
        stack.addEventListener("dragstart", e => e.preventDefault());
        stack.addEventListener("selectstart", e => e.preventDefault());
        
        window.addEventListener("keydown", e => {
            const viewerVisible = !document.getElementById("book-viewer-workspace")?.classList.contains("hidden");
            if (viewerVisible) {
                if ((e.ctrlKey || e.metaKey) && ['s', 'p', 'u', 'c'].includes(e.key.toLowerCase())) {
                    e.preventDefault();
                    showToast("حماية المحتوى", "نسخ أو طباعة كتاب Hawari غير متاح لحماية حقوق الطبع.", "warning");
                }
            }
        });
    }

    // Load PDF Document if not loaded yet
    if (!bookState.pdfDoc && bookState.activeBookFile) {
        await loadRealBookPdfDocument(bookState.activeBookFile);
        if (totalPagesEl && bookState.pdfDoc) {
            rebuildBookVirtualPages();
            totalPagesEl.innerText = bookState.numPages;
        }
        if (pageNumInput && bookState.pdfDoc) {
            pageNumInput.max = bookState.numPages;
        }
    }

    if (bookState.pdfDoc) {
        try {
            rebuildBookVirtualPages();
            if (totalPagesEl) totalPagesEl.innerText = bookState.numPages;
            if (pageNumInput) pageNumInput.max = bookState.numPages;

            const curVirtual = bookState.virtualPageMap && bookState.virtualPageMap[bookState.currentPage - 1];
            if (curVirtual && curVirtual.type === "blank") {
                if (lockOverlay) lockOverlay.classList.add("hidden");
                renderBlankScratchpadCanvas(curVirtual);
                redrawCurrentPageAnnotations();
                return;
            }

            const pageNum = curVirtual ? curVirtual.pdfPage : Math.max(1, Math.min(bookState.currentPage, bookState.pdfDoc.numPages));
            
            // SECURITY GUARD: If page exceeds maxPage for normal student, DO NOT render PDF page
            if (pageNum > maxPage) {
                console.warn("[PDFViewer] Page access blocked beyond maxPage:", maxPage);
                return;
            }

            const page = await bookState.pdfDoc.getPage(pageNum);
            const basePageViewport = page.getViewport({ scale: 1.0 });

            const viewportEl = document.getElementById("book-canvas-viewport");
            const availWidth = viewportEl ? Math.max(260, viewportEl.clientWidth - 16) : (window.innerWidth - 20);

            let effectiveZoom = bookState.zoom || 1.0;
            // On mobile devices (< 768px), auto-fit to container width seamlessly
            if (window.innerWidth < 768 && (!bookState.userCustomZoom || bookState.zoom === 1.0)) {
                effectiveZoom = Math.min(1.0, availWidth / basePageViewport.width);
                bookState.zoom = effectiveZoom;
                if (zoomPctEl) zoomPctEl.innerText = `${Math.round(bookState.zoom * 100)}%`;
            }

            const dpr = window.devicePixelRatio || 1.5;
            const scale = effectiveZoom * dpr;
            const displayScale = effectiveZoom;
            const viewport = page.getViewport({ scale: scale });
            const displayViewport = page.getViewport({ scale: displayScale });

            syncBookOverlayCanvasSizes(viewport.width, viewport.height, displayViewport.width, displayViewport.height);

            const pdfCtx = pdfCanvas.getContext("2d");
            pdfCtx.clearRect(0, 0, viewport.width, viewport.height);

            await page.render({ canvasContext: pdfCtx, viewport: viewport }).promise;
            console.log(`[PDFViewer] Rendered REAL PDF page ${pageNum} / ${bookState.pdfDoc.numPages}`);

            redrawCurrentPageAnnotations();
        } catch (renderErr) {
            console.error("[PDFViewer] Error rendering real PDF page:", renderErr);
        }
    } else {
        const baseWidth = 720;
        const baseHeight = 980;
        const scaledWidth = Math.round(baseWidth * bookState.zoom);
        const scaledHeight = Math.round(baseHeight * bookState.zoom);

        syncBookOverlayCanvasSizes(scaledWidth, scaledHeight, scaledWidth, scaledHeight);

        const pdfCtx = pdfCanvas.getContext("2d");
        pdfCtx.fillStyle = "#ffffff";
        pdfCtx.fillRect(0, 0, scaledWidth, scaledHeight);
        pdfCtx.fillStyle = "#475569";
        pdfCtx.font = "bold 16px Outfit, sans-serif";
        pdfCtx.fillText("جاري تحميل مستند الـ PDF الأصلي...", 40, 50);
    }
}





window.testRealSupabaseSession = async function() {
    console.log("=== Running testRealSupabaseSession ===");
    let session = window.supabaseSession;
    if (!session) {
        try {
            const raw = localStorage.getItem("hawari_supabase_session");
            if (raw) session = JSON.parse(raw);
        } catch (e) {}
    }
    const hasSession = !!session;
    const token = session ? session.access_token : (state.currentUser ? (state.currentUser.token || state.currentUser.access_token) : null);
    const hasToken = !!token;
    console.log("[AUTH-TEST] Session:", hasSession);
    console.log("[AUTH-TEST] Token:", hasToken);

    if (!token) {
        console.error("[AUTH-TEST] Failed: No active Supabase access_token");
        return false;
    }

    const decoded = parseJwtPayload(token);
    if (decoded) {
        console.log("[AUTH-TEST] JWT role:", decoded.role);
        console.log("[AUTH-TEST] JWT email:", decoded.email);
        console.log("[AUTH-TEST] JWT sub:", decoded.sub);
        console.log("[AUTH-TEST] JWT aud:", decoded.aud);
        console.log("[AUTH-TEST] JWT exp:", new Date(decoded.exp * 1000).toISOString());
    }

    const url = SUPABASE_CONFIG.url;
    const anonKey = SUPABASE_CONFIG.anonKey;
    try {
        const restRes = await fetch(`${url.replace(/\/$/, '')}/rest/v1/hawari_users?select=email&limit=1`, {
            headers: {
                "apikey": anonKey,
                "Authorization": `Bearer ${token}`
            }
        });
        console.log("[AUTH-TEST] Authenticated REST request status:", restRes.status);
        return restRes.status === 200;
    } catch (e) {
        console.error("[AUTH-TEST] Exception:", e);
        return false;
    }
};


function renderAdminBookAccessManager() {
    fetchGrantedUsersList();

    const accessForm = document.getElementById("admin-book-access-form");
    if (accessForm && !accessForm.getAttribute("data-bound")) {
        accessForm.setAttribute("data-bound", "true");
        accessForm.onsubmit = async function(e) {
            e.preventDefault();
            const emailInput = document.getElementById("admin-book-access-email");
            if (!emailInput) return;
            const email = emailInput.value.trim();
            if (!email) return;
            const ok = await grantBookAccess(email);
            if (ok) emailInput.value = "";
        };
    }
}
window.renderAdminBookAccessManager = renderAdminBookAccessManager;

// ==========================================
// HAWARI ABOUT US & PRIVACY POLICY MODAL CONTROLLER
// Author: Hashem Hawari | Assistant: Mustafa Imam
// ==========================================
function openHawariAboutModal(initialTab = 'about') {
    const modal = document.getElementById("hawari-about-modal");
    if (!modal) return;

    // Dynamically adjust branding & icons based on active track
    const activeTrack = (state.activeGroup || "infection").toLowerCase().trim();
    const icon = document.getElementById("about-modal-icon");
    const title = document.getElementById("about-modal-title");
    const subtitle = document.getElementById("about-modal-subtitle");
    const logoWrapper = document.getElementById("about-modal-logo-wrapper");

    if (activeTrack === "dermatology") {
        if (icon) icon.className = "fa-solid fa-hand-dots";
        if (title) title.innerText = "Hawari Dermatology Platform";
        if (subtitle) subtitle.innerText = "Next-Generation Clinical Dermatology Suite for Undergraduate Medics";
        if (logoWrapper) {
            logoWrapper.style.background = "rgba(14, 165, 233, 0.12)";
            logoWrapper.style.color = "#0ea5e9";
            logoWrapper.style.boxShadow = "0 8px 20px rgba(14, 165, 233, 0.15)";
        }
    } else if (activeTrack === "git") {
        if (icon) icon.className = "fa-solid fa-stethoscope";
        if (title) title.innerText = "Hawari GIT Platform";
        if (subtitle) subtitle.innerText = "Next-Generation Gastroenterology & Hepatology Suite for Undergraduate Medics";
        if (logoWrapper) {
            logoWrapper.style.background = "rgba(16, 185, 129, 0.14)";
            logoWrapper.style.color = "#10b981";
            logoWrapper.style.boxShadow = "0 8px 20px rgba(16, 185, 129, 0.18)";
        }
    } else {
        if (icon) icon.className = "fa-solid fa-virus-covid";
        if (title) title.innerText = "Hawari Infection Platform";
        if (subtitle) subtitle.innerText = "Next-Generation Clinical Infection Suite for Undergraduate Medics";
        if (logoWrapper) {
            logoWrapper.style.background = "rgba(124, 58, 237, 0.12)";
            logoWrapper.style.color = "var(--primary-color)";
            logoWrapper.style.boxShadow = "0 8px 20px rgba(124, 58, 237, 0.15)";
        }
    }

    switchHawariAboutTab(initialTab);

    modal.classList.remove("hidden");
    requestAnimationFrame(() => {
        modal.style.opacity = "1";
        const card = modal.querySelector(".about-modal-card");
        if (card) card.style.transform = "scale(1) translateY(0)";
    });
}
window.openHawariAboutModal = openHawariAboutModal;

function closeHawariAboutModal() {
    const modal = document.getElementById("hawari-about-modal");
    if (!modal) return;
    modal.style.opacity = "0";
    const card = modal.querySelector(".about-modal-card");
    if (card) card.style.transform = "scale(0.95) translateY(15px)";
    setTimeout(() => {
        modal.classList.add("hidden");
    }, 250);
}
window.closeHawariAboutModal = closeHawariAboutModal;

function switchHawariAboutTab(tab) {
    const aboutTab = document.getElementById("about-tab-content-about");
    const privacyTab = document.getElementById("about-tab-content-privacy");
    const btnAbout = document.getElementById("tab-btn-about");
    const btnPrivacy = document.getElementById("tab-btn-privacy");

    if (tab === 'privacy') {
        if (aboutTab) aboutTab.style.display = "none";
        if (privacyTab) privacyTab.style.display = "block";
        if (btnAbout) {
            btnAbout.style.background = "transparent";
            btnAbout.style.color = "var(--text-secondary)";
        }
        if (btnPrivacy) {
            btnPrivacy.style.background = "var(--primary-color)";
            btnPrivacy.style.color = "#ffffff";
        }
    } else {
        if (aboutTab) aboutTab.style.display = "block";
        if (privacyTab) privacyTab.style.display = "none";
        if (btnAbout) {
            btnAbout.style.background = "var(--primary-color)";
            btnAbout.style.color = "#ffffff";
        }
        if (btnPrivacy) {
            btnPrivacy.style.background = "transparent";
            btnPrivacy.style.color = "var(--text-secondary)";
        }
    }
}
window.switchHawariAboutTab = switchHawariAboutTab;

// Close on backdrop click and Escape key
document.addEventListener("click", (e) => {
    const modal = document.getElementById("hawari-about-modal");
    if (modal && !modal.classList.contains("hidden") && e.target === modal) {
        closeHawariAboutModal();
    }
});
document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
        closeHawariAboutModal();
    }
});

