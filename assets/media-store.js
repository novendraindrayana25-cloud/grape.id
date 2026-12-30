(function (window) {
    'use strict';

    var STORAGE_KEY = 'grapeid_cameras_v1';
    var INCIDENTS_KEY = 'grapeid_incidents_v1';
    var DB_NAME = 'grapeid_media_db';
    var STORE_NAME = 'videos';
    var HLS_CDN = 'https://cdn.jsdelivr.net/npm/hls.js@1.5.17/dist/hls.min.js';

    var DEFAULT_CAMERAS = [
        {
            id: 'cctv-01',
            name: 'CCTV 01',
            location: 'Stasiun Tugu · Jogja',
            bg: '#2B1650',
            status: 'normal',
            sourceType: 'youtube',
            url: 'https://www.youtube.com/live/q71AvIzFCIk',
            fileName: '',
            fileSize: 0,
            isDefault: true,
            createdAt: 1
        },
        {
            id: 'cctv-03',
            name: 'CCTV 03',
            location: 'Simpang Tiga',
            bg: '#33205C',
            status: 'alert',
            alertLabel: 'Indikasi kekerasan',
            sourceType: 'demo',
            url: '',
            fileName: '',
            fileSize: 0,
            isDefault: true,
            createdAt: 2
        },
        {
            id: 'cctv-04',
            name: 'CCTV 04',
            location: 'Plaza Malioboro · Jogja',
            bg: '#281A47',
            status: 'normal',
            sourceType: 'youtube',
            url: 'https://www.youtube.com/live/30dXMUUDaHc',
            fileName: '',
            fileSize: 0,
            isDefault: true,
            createdAt: 3
        },
        {
            id: 'cctv-06',
            name: 'CCTV 06',
            location: 'Simpang Tanjung Raya · Pontianak',
            bg: '#2F1D55',
            status: 'normal',
            sourceType: 'youtube',
            url: 'https://www.youtube.com/live/yx_v8tBjTkM',
            fileName: '',
            fileSize: 0,
            isDefault: true,
            createdAt: 4
        },
        {
            id: 'cctv-07',
            name: 'CCTV 07',
            location: 'Pasar',
            bg: '#33205C',
            status: 'normal',
            sourceType: 'demo',
            url: '',
            fileName: '',
            fileSize: 0,
            isDefault: true,
            createdAt: 5
        },
        {
            id: 'cctv-09',
            name: 'CCTV 09',
            location: 'Parkir Timur',
            bg: '#2B1650',
            status: 'normal',
            sourceType: 'demo',
            url: '',
            fileName: '',
            fileSize: 0,
            isDefault: true,
            createdAt: 6
        }
    ];

    var DEFAULT_INCIDENTS = [
        { id: 'INS-001', camId: 'cctv-03', time: '13 Des 2026, 09.12', camera: 'CCTV 03', location: 'Simpang Tiga', threat: 'Tinggi', status: 'Menunggu' },
        { id: 'INS-002', camId: 'cctv-07', time: '13 Des 2026, 08.40', camera: 'CCTV 07', location: 'Pasar', threat: 'Tinggi', status: 'Terverifikasi' },
        { id: 'INS-003', camId: 'cctv-06', time: '13 Des 2026, 07.55', camera: 'CCTV 06', location: 'Simpang Tanjung Raya · Pontianak', threat: 'Sedang', status: 'Bukan kekerasan' },
        { id: 'INS-004', camId: 'cctv-01', time: '12 Des 2026, 21.30', camera: 'CCTV 01', location: 'Stasiun Tugu · Jogja', threat: 'Tinggi', status: 'Terverifikasi' },
        { id: 'INS-005', camId: 'cctv-09', time: '12 Des 2026, 18.05', camera: 'CCTV 09', location: 'Parkir Timur', threat: 'Sedang', status: 'Bukan kekerasan' },
        { id: 'INS-006', camId: 'cctv-04', time: '11 Des 2026, 22.18', camera: 'CCTV 04', location: 'Plaza Malioboro · Jogja', threat: 'Tinggi', status: 'Terverifikasi' }
    ];

    var memoryBlobs = new Map();
    var activeCleanups = new WeakMap();
    var hlsPromise = null;
    var dbPromise = null;

    function escapeHtml(str) {
        return String(str == null ? '' : str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function formatBytes(bytes) {
        if (!bytes || bytes <= 0) return '0 B';
        var units = ['B', 'KB', 'MB', 'GB'];
        var idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
        return (bytes / Math.pow(1024, idx)).toFixed(idx === 0 ? 0 : 1) + ' ' + units[idx];
    }

    function uid(prefix) {
        return (prefix || 'cam') + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
    }

    function formatTimeNow() {
        var now = new Date();
        var months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
        var hh = String(now.getHours()).padStart(2, '0');
        var mm = String(now.getMinutes()).padStart(2, '0');
        return now.getDate() + ' ' + months[now.getMonth()] + ' ' + now.getFullYear() + ', ' + hh + '.' + mm;
    }

    /* ---------------- IndexedDB Blob Storage ---------------- */
    function openDB() {
        if (dbPromise) return dbPromise;
        dbPromise = new Promise(function (resolve, reject) {
            if (!window.indexedDB) {
                reject(new Error('IndexedDB tidak tersedia'));
                return;
            }
            try {
                var req = window.indexedDB.open(DB_NAME, 1);
                req.onupgradeneeded = function (e) {
                    var db = e.target.result;
                    if (!db.objectStoreNames.contains(STORE_NAME)) {
                        db.createObjectStore(STORE_NAME);
                    }
                };
                req.onsuccess = function (e) { resolve(e.target.result); };
                req.onerror = function () { reject(req.error || new Error('Gagal membuka IndexedDB')); };
            } catch (err) {
                reject(err);
            }
        });
        return dbPromise;
    }

    function saveVideoBlob(camId, blob) {
        memoryBlobs.set(camId, blob);
        return openDB().then(function (db) {
            return new Promise(function (resolve, reject) {
                var tx = db.transaction(STORE_NAME, 'readwrite');
                tx.objectStore(STORE_NAME).put(blob, camId);
                tx.oncomplete = function () { resolve({ persisted: true }); };
                tx.onerror = function () { reject(tx.error || new Error('Gagal menyimpan video')); };
            });
        }).catch(function () {
            return { persisted: false };
        });
    }

    function getVideoBlob(camId) {
        if (memoryBlobs.has(camId)) {
            return Promise.resolve(memoryBlobs.get(camId));
        }
        return openDB().then(function (db) {
            return new Promise(function (resolve) {
                var tx = db.transaction(STORE_NAME, 'readonly');
                var req = tx.objectStore(STORE_NAME).get(camId);
                req.onsuccess = function () {
                    var val = req.result || null;
                    if (val) memoryBlobs.set(camId, val);
                    resolve(val);
                };
                req.onerror = function () { resolve(null); };
            });
        }).catch(function () { return null; });
    }

    function deleteVideoBlob(camId) {
        memoryBlobs.delete(camId);
        return openDB().then(function (db) {
            return new Promise(function (resolve) {
                var tx = db.transaction(STORE_NAME, 'readwrite');
                tx.objectStore(STORE_NAME).delete(camId);
                tx.oncomplete = function () { resolve(); };
                tx.onerror = function () { resolve(); };
            });
        }).catch(function () { });
    }

    /* ---------------- localStorage CRUD ---------------- */
    function getCameras() {
        try {
            var raw = window.localStorage.getItem(STORAGE_KEY);
            if (!raw) return DEFAULT_CAMERAS.map(function (c) { return Object.assign({}, c); });
            var parsed = JSON.parse(raw);
            if (!Array.isArray(parsed) || parsed.length === 0) {
                return DEFAULT_CAMERAS.map(function (c) { return Object.assign({}, c); });
            }
            var defaultById = {};
            DEFAULT_CAMERAS.forEach(function (dc) {
                if (dc.sourceType && dc.sourceType !== 'demo') defaultById[dc.id] = dc;
            });
            return parsed.map(function (c) {
                if (c && c.sourceType === 'demo' && defaultById[c.id]) {
                    return Object.assign({}, defaultById[c.id]);
                }
                return c;
            });
        } catch (err) {
            return DEFAULT_CAMERAS.map(function (c) { return Object.assign({}, c); });
        }
    }

    function saveCameras(list) {
        try {
            window.localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
        } catch (err) {
            console.warn('Gagal menyimpan daftar kamera:', err);
        }
    }

    function getCameraById(id) {
        return getCameras().find(function (c) { return c.id === id; }) || null;
    }

    function upsertCamera(cam) {
        var list = getCameras();
        var idx = list.findIndex(function (c) { return c.id === cam.id; });
        if (idx >= 0) {
            list[idx] = Object.assign({}, list[idx], cam);
        } else {
            list.unshift(cam);
        }
        saveCameras(list);
        return list;
    }

    function removeCamera(id) {
        var list = getCameras().filter(function (c) { return c.id !== id; });
        saveCameras(list);
        return deleteVideoBlob(id).then(function () { return list; });
    }

    function resetDemoCameras() {
        var existing = getCameras();
        var cleanups = existing.filter(function (c) { return c.sourceType === 'upload'; })
            .map(function (c) { return deleteVideoBlob(c.id); });
        var fresh = DEFAULT_CAMERAS.map(function (c) { return Object.assign({}, c); });
        saveCameras(fresh);
        return Promise.all(cleanups).then(function () { return fresh; });
    }

    function getIncidents() {
        try {
            var raw = window.localStorage.getItem(INCIDENTS_KEY);
            if (!raw) return DEFAULT_INCIDENTS.map(function (i) { return Object.assign({}, i); });
            var parsed = JSON.parse(raw);
            if (!Array.isArray(parsed) || parsed.length === 0) {
                return DEFAULT_INCIDENTS.map(function (i) { return Object.assign({}, i); });
            }
            return parsed;
        } catch (err) {
            return DEFAULT_INCIDENTS.map(function (i) { return Object.assign({}, i); });
        }
    }

    function saveIncidents(list) {
        try {
            window.localStorage.setItem(INCIDENTS_KEY, JSON.stringify(list));
        } catch (err) { }
    }

    function recordVerification(cam, newStatus) {
        var list = getIncidents();
        var idx = list.findIndex(function (item) {
            return item.camId === cam.id && item.status === 'Menunggu';
        });
        if (idx >= 0) {
            list[idx].status = newStatus;
            list[idx].time = formatTimeNow();
        } else {
            var num = list.length + 1;
            var idStr = 'INS-' + String(num).padStart(3, '0');
            list.unshift({
                id: idStr,
                camId: cam.id,
                time: formatTimeNow(),
                camera: cam.name,
                location: cam.location,
                threat: cam.status === 'alert' ? 'Tinggi' : 'Sedang',
                status: newStatus
            });
        }
        saveIncidents(list);
        return list;
    }

    /* ---------------- URL Detection & YouTube Parser ---------------- */
    function extractYouTubeId(rawUrl) {
        if (!rawUrl) return null;
        try {
            var u = new URL(rawUrl.trim());
            var host = u.hostname.replace(/^www\./, '').toLowerCase();
            if (host === 'youtu.be') {
                return u.pathname.replace('/', '').split('/')[0] || null;
            }
            if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtube-nocookie.com') {
                if (u.searchParams.get('v')) return u.searchParams.get('v');
                var parts = u.pathname.split('/').filter(Boolean);
                if (parts[0] === 'embed' || parts[0] === 'live' || parts[0] === 'shorts') {
                    return parts[1] || null;
                }
            }
        } catch (e) {
            return null;
        }
        return null;
    }

    function detectSourceType(rawUrl) {
        var url = String(rawUrl || '').trim();
        if (!url) return 'unknown';
        var lower = url.toLowerCase();
        if (lower.startsWith('rtsp://') || lower.startsWith('rtsps://')) return 'rtsp';
        if (extractYouTubeId(url)) return 'youtube';
        if (/\.m3u8(\?|#|$)/i.test(lower)) return 'hls';
        if (/\.(mp4|webm|ogg|ogv|mov|m4v)(\?|#|$)/i.test(lower)) return 'video';
        if (/\.(mjpeg|mjpg|jpg|jpeg|png|gif|webp)(\?|#|$)/i.test(lower) || /mjpg|mjpeg|snapshot|cgi-bin\/faststream|nphmotionjpeg/i.test(lower)) {
            return 'mjpeg';
        }
        if (/^https?:\/\//i.test(lower)) return 'iframe';
        return 'unknown';
    }

    function getSourceMeta(type) {
        var map = {
            upload: { label: 'Upload Video', badge: 'VIDEO', cls: 'upload', badgeCls: 'is-upload' },
            video: { label: 'Direct Video', badge: 'VIDEO', cls: 'video', badgeCls: 'is-link' },
            hls: { label: 'HLS Stream (.m3u8)', badge: 'HLS', cls: 'hls', badgeCls: 'is-link' },
            youtube: { label: 'YouTube / Live', badge: 'YOUTUBE', cls: 'youtube', badgeCls: 'is-link' },
            mjpeg: { label: 'MJPEG / Snapshot', badge: 'MJPEG', cls: 'mjpeg', badgeCls: 'is-link' },
            iframe: { label: 'Embed Web / Iframe', badge: 'WEB CCTV', cls: 'iframe', badgeCls: 'is-link' },
            rtsp: { label: 'RTSP (Perlu Proxy)', badge: 'RTSP', cls: 'rtsp', badgeCls: 'is-rtsp' },
            demo: { label: 'Simulasi', badge: 'LIVE', cls: 'demo', badgeCls: '' }
        };
        return map[type] || map.demo;
    }

    function ensureHlsJs() {
        if (window.Hls) return Promise.resolve(window.Hls);
        if (hlsPromise) return hlsPromise;
        hlsPromise = new Promise(function (resolve, reject) {
            var s = document.createElement('script');
            s.src = HLS_CDN;
            s.async = true;
            s.onload = function () {
                if (window.Hls) resolve(window.Hls);
                else reject(new Error('hls.js gagal dimuat'));
            };
            s.onerror = function () {
                hlsPromise = null;
                reject(new Error('Tidak dapat memuat hls.js dari CDN (cek koneksi internet).'));
            };
            document.head.appendChild(s);
        });
        return hlsPromise;
    }

    /* ---------------- Media Mounting & Cleanup ---------------- */
    function cleanupMedia(container) {
        if (!container) return;
        var fn = activeCleanups.get(container);
        if (typeof fn === 'function') {
            try { fn(); } catch (e) { }
            activeCleanups.delete(container);
        }
    }

    function renderFallback(container, title, message, codeText, actionHref, actionLabel) {
        var html = '<div class="cam-fallback">' +
            '<strong>' + escapeHtml(title) + '</strong>' +
            '<p>' + escapeHtml(message) + '</p>' +
            (codeText ? '<div class="cam-fallback-code" title="' + escapeHtml(codeText) + '">' + escapeHtml(codeText) + '</div>' : '') +
            (actionHref ? '<a class="cam-fallback-btn" href="' + escapeHtml(actionHref) + '" target="_blank" rel="noopener noreferrer">' + escapeHtml(actionLabel || 'Buka tautan') + '</a>' : '') +
            '</div>';
        container.innerHTML = html;
    }

    function renderDemoPlaceholder(container, isAlert, alertLabel) {
        var alertHtml = isAlert
            ? '<div class="alarm" style="position:absolute;left:22%;top:20%;width:38%;height:62%;border:3px solid #EF4444;border-radius:6px;pointer-events:none"></div>' +
              (alertLabel ? '<span style="position:absolute;right:10px;bottom:10px;background:#DC2626;color:#fff;font-size:11px;font-weight:700;padding:3px 8px;border-radius:6px;z-index:3">' + escapeHtml(alertLabel) + '</span>' : '')
            : '';
        container.innerHTML =
            '<div style="position:absolute;left:0;right:0;bottom:0;height:30%;background:rgba(0,0,0,.2)"></div>' +
            '<div style="position:absolute;left:28%;bottom:24%;width:22px;height:54px;border-radius:11px 11px 4px 4px;background:#7A6AA0"></div>' +
            '<div style="position:absolute;left:calc(28% + 3px);bottom:calc(24% + 56px);width:16px;height:16px;border-radius:50%;background:#7A6AA0"></div>' +
            '<div style="position:absolute;left:52%;bottom:24%;width:22px;height:54px;border-radius:11px 11px 4px 4px;background:#6B5A8F"></div>' +
            '<div style="position:absolute;left:calc(52% + 3px);bottom:calc(24% + 56px);width:16px;height:16px;border-radius:50%;background:#6B5A8F"></div>' +
            '<div style="position:absolute;left:70%;bottom:24%;width:22px;height:54px;border-radius:11px 11px 4px 4px;background:#8B7BB0"></div>' +
            '<div style="position:absolute;left:calc(70% + 3px);bottom:calc(24% + 56px);width:16px;height:16px;border-radius:50%;background:#8B7BB0"></div>' +
            alertHtml;
    }

    function mountMedia(container, cam, options) {
        options = options || {};
        cleanupMedia(container);
        container.innerHTML = '';

        var controls = Boolean(options.controls);
        var muted = options.muted !== false;
        var loop = options.loop !== false;
        var autoplay = options.autoplay !== false;
        var contain = Boolean(options.contain);
        var onVideoReady = typeof options.onVideoReady === 'function' ? options.onVideoReady : null;

        var layer = document.createElement('div');
        layer.className = 'cam-media-layer' + (contain ? ' contain' : '');
        container.appendChild(layer);

        var type = cam.sourceType || 'demo';

        if (type === 'demo') {
            layer.remove();
            renderDemoPlaceholder(container, cam.status === 'alert', options.hideAlertTag ? '' : cam.alertLabel);
            return;
        }

        if (type === 'rtsp') {
            renderFallback(
                layer,
                'Stream RTSP tidak bisa diputar langsung di browser',
                'Browser modern hanya mendukung HTTP/HLS (.m3u8), MP4/WebM, MJPEG, atau YouTube. Konversi RTSP ke HLS/WebRTC menggunakan MediaMTX, go2rtc, atau FFmpeg.',
                cam.url,
                '',
                ''
            );
            return;
        }

        if (type === 'upload') {
            renderFallback(layer, 'Memuat video...', 'Mengambil file video dari penyimpanan browser.', cam.fileName || '', '', '');
            var cancelled = false;
            var objUrl = null;
            activeCleanups.set(container, function () {
                cancelled = true;
                if (objUrl) {
                    URL.revokeObjectURL(objUrl);
                    objUrl = null;
                }
            });

            var blobPromise = options.previewBlob ? Promise.resolve(options.previewBlob) : getVideoBlob(cam.id);
            blobPromise.then(function (blob) {
                if (cancelled) return;
                if (!blob) {
                    renderFallback(
                        layer,
                        'File video tidak ditemukan',
                        'Video ini mungkin tersimpan di browser/perangkat lain atau terhapus dari cache. Silakan upload ulang.',
                        cam.fileName || '',
                        '',
                        ''
                    );
                    return;
                }
                objUrl = URL.createObjectURL(blob);
                var video = document.createElement('video');
                video.src = objUrl;
                video.playsInline = true;
                video.muted = muted;
                video.loop = loop;
                video.autoplay = autoplay;
                video.controls = controls;
                video.preload = 'metadata';
                video.onerror = function () {
                    renderFallback(
                        layer,
                        'Format video tidak didukung',
                        'Coba gunakan file MP4 (H.264) atau WebM agar dapat diputar di semua browser.',
                        cam.fileName || '',
                        '',
                        ''
                    );
                };
                layer.innerHTML = '';
                layer.appendChild(video);
                if (autoplay) {
                    video.play().catch(function () { });
                }
                if (onVideoReady) onVideoReady(video);
            });
            return;
        }

        if (type === 'video') {
            var video = document.createElement('video');
            video.src = cam.url;
            video.playsInline = true;
            video.muted = muted;
            video.loop = loop;
            video.autoplay = autoplay;
            video.controls = controls;
            video.crossOrigin = 'anonymous';
            video.onerror = function () {
                renderFallback(
                    layer,
                    'Video gagal dimuat',
                    'Pastikan link mengarah langsung ke file video (.mp4/.webm) dan server mengizinkan pemutaran eksternal.',
                    cam.url,
                    cam.url,
                    'Buka URL video'
                );
            };
            layer.appendChild(video);
            if (autoplay) video.play().catch(function () { });
            if (onVideoReady) onVideoReady(video);
            activeCleanups.set(container, function () {
                video.pause();
                video.removeAttribute('src');
                video.load();
            });
            return;
        }

        if (type === 'hls') {
            var hlsVideo = document.createElement('video');
            hlsVideo.playsInline = true;
            hlsVideo.muted = muted;
            hlsVideo.loop = loop;
            hlsVideo.autoplay = autoplay;
            hlsVideo.controls = controls;
            layer.appendChild(hlsVideo);

            var hlsInstance = null;
            var disposed = false;

            if (hlsVideo.canPlayType('application/vnd.apple.mpegurl')) {
                hlsVideo.src = cam.url;
                hlsVideo.onerror = function () {
                    renderFallback(layer, 'Stream HLS gagal dimuat', 'Cek kembali link .m3u8 atau izin CORS dari server CCTV.', cam.url, cam.url, 'Buka link .m3u8');
                };
                if (autoplay) hlsVideo.play().catch(function () { });
                if (onVideoReady) onVideoReady(hlsVideo);
            } else {
                ensureHlsJs().then(function (Hls) {
                    if (disposed) return;
                    if (!Hls.isSupported()) {
                        renderFallback(layer, 'Browser tidak mendukung HLS', 'Gunakan Chrome, Edge, Firefox, atau Safari terbaru.', cam.url, cam.url, 'Buka link .m3u8');
                        return;
                    }
                    hlsInstance = new Hls({ enableWorker: true, lowLatencyMode: true });
                    hlsInstance.loadSource(cam.url);
                    hlsInstance.attachMedia(hlsVideo);
                    hlsInstance.on(Hls.Events.MANIFEST_PARSED, function () {
                        if (autoplay) hlsVideo.play().catch(function () { });
                        if (onVideoReady) onVideoReady(hlsVideo);
                    });
                    hlsInstance.on(Hls.Events.ERROR, function (event, data) {
                        if (data && data.fatal) {
                            hlsInstance.destroy();
                            hlsInstance = null;
                            renderFallback(
                                layer,
                                'Stream HLS tidak dapat diputar',
                                'Server CCTV mungkin offline, memblokir CORS, atau link .m3u8 sudah kedaluwarsa.',
                                cam.url,
                                cam.url,
                                'Buka link langsung'
                            );
                        }
                    });
                }).catch(function (err) {
                    if (disposed) return;
                    renderFallback(layer, 'Gagal memuat pemutar HLS', err.message || 'Cek koneksi internet Anda.', cam.url, cam.url, 'Buka link langsung');
                });
            }

            activeCleanups.set(container, function () {
                disposed = true;
                if (hlsInstance) {
                    hlsInstance.destroy();
                    hlsInstance = null;
                }
                hlsVideo.pause();
                hlsVideo.removeAttribute('src');
                hlsVideo.load();
            });
            return;
        }

        if (type === 'youtube') {
            var ytId = extractYouTubeId(cam.url);
            if (!ytId) {
                renderFallback(layer, 'Link YouTube tidak valid', 'Gunakan format youtube.com/watch?v=..., youtube.com/live/..., atau youtu.be/...', cam.url, cam.url, 'Buka tautan');
                return;
            }
            var iframe = document.createElement('iframe');
            var params = 'autoplay=' + (autoplay ? '1' : '0') + '&mute=' + (muted ? '1' : '0') + '&rel=0&playsinline=1&controls=' + (controls ? '1' : '0');
            iframe.src = 'https://www.youtube.com/embed/' + encodeURIComponent(ytId) + '?' + params;
            iframe.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
            iframe.allowFullscreen = true;
            iframe.referrerPolicy = 'strict-origin-when-cross-origin';
            iframe.title = cam.name || 'YouTube CCTV';
            layer.appendChild(iframe);
            activeCleanups.set(container, function () {
                iframe.src = 'about:blank';
            });
            return;
        }

        if (type === 'mjpeg') {
            var img = document.createElement('img');
            img.alt = cam.name || 'Stream MJPEG';
            img.src = cam.url;
            img.onerror = function () {
                renderFallback(
                    layer,
                    'Stream MJPEG / Gambar gagal dimuat',
                    'Pastikan URL gambar/MJPEG aktif dan dapat diakses dari browser ini.',
                    cam.url,
                    cam.url,
                    'Buka URL gambar'
                );
            };
            layer.appendChild(img);
            return;
        }

        if (type === 'iframe') {
            var webFrame = document.createElement('iframe');
            webFrame.src = cam.url;
            webFrame.allow = 'autoplay; fullscreen; picture-in-picture';
            webFrame.allowFullscreen = true;
            webFrame.loading = 'lazy';
            webFrame.title = cam.name || 'Embed CCTV';
            webFrame.sandbox = 'allow-scripts allow-same-origin allow-forms allow-popups allow-presentation';
            layer.appendChild(webFrame);
            activeCleanups.set(container, function () {
                webFrame.src = 'about:blank';
            });
            return;
        }

        renderFallback(layer, 'Sumber media tidak dikenali', 'Silakan edit kamera dan pilih jenis stream yang sesuai.', cam.url, '', '');
    }

    /* ---------------- Toast ---------------- */
    function showToast(msg, kind) {
        var old = document.querySelector('.gtoast');
        if (old) old.remove();
        var el = document.createElement('div');
        el.className = 'gtoast' + (kind ? ' ' + kind : '');
        el.textContent = msg;
        document.body.appendChild(el);
        window.setTimeout(function () {
            el.style.opacity = '0';
            el.style.transform = 'translateY(8px)';
            window.setTimeout(function () { el.remove(); }, 280);
        }, 3200);
    }

    /* ---------------- Upload / Add CCTV Link Modal ---------------- */
    function openCameraModal(opts) {
        opts = opts || {};
        var editing = opts.camera || null;
        var initialTab = opts.tab || (editing && editing.sourceType && editing.sourceType !== 'upload' && editing.sourceType !== 'demo' ? 'link' : 'upload');
        var onSaved = typeof opts.onSaved === 'function' ? opts.onSaved : function () { };

        var selectedFile = null;
        var activeTab = initialTab;

        var backdrop = document.createElement('div');
        backdrop.className = 'gmodal-backdrop';
        backdrop.setAttribute('role', 'dialog');
        backdrop.setAttribute('aria-modal', 'true');

        backdrop.innerHTML =
            '<div class="gmodal">' +
                '<div class="gmodal-head">' +
                    '<div>' +
                        '<h2>' + (editing ? 'Ganti / Edit Sumber Kamera' : 'Tambah Video atau Link CCTV') + '</h2>' +
                        '<p>Upload file rekaman lokal atau tempel link stream CCTV langsung ke GRAPE.ID.</p>' +
                    '</div>' +
                    '<button type="button" class="gmodal-close" aria-label="Tutup">&times;</button>' +
                '</div>' +
                '<div class="gmodal-tabs" role="tablist">' +
                    '<button type="button" class="gmodal-tab" data-tab="upload">Upload Video</button>' +
                    '<button type="button" class="gmodal-tab" data-tab="link">Link CCTV / Stream</button>' +
                '</div>' +
                '<div id="gpane-upload">' +
                    '<div class="gdrop" id="gdrop-zone" tabindex="0" role="button">' +
                        '<strong>Klik atau seret file video ke sini</strong>' +
                        '<span>Mendukung MP4, WebM, MOV, OGG (disarankan MP4 H.264)</span>' +
                        '<input type="file" id="gfile-input" accept="video/*,.mp4,.webm,.mov,.ogg" hidden>' +
                    '</div>' +
                    '<div id="gfile-info" class="ghint" style="margin-top:10px;display:none"></div>' +
                '</div>' +
                '<div id="gpane-link" style="display:none">' +
                    '<div class="gfield">' +
                        '<label for="gurl-input">URL / Link CCTV</label>' +
                        '<input id="gurl-input" class="in" type="url" placeholder="Contoh: https://.../stream.m3u8 atau link YouTube Live / MP4">' +
                    '</div>' +
                    '<div class="ggrid-2" style="margin-top:12px">' +
                        '<div class="gfield">' +
                            '<label for="gtype-select">Jenis Stream</label>' +
                            '<select id="gtype-select" class="in">' +
                                '<option value="auto">Deteksi otomatis</option>' +
                                '<option value="hls">HLS Stream (.m3u8)</option>' +
                                '<option value="video">Direct Video (.mp4 / .webm)</option>' +
                                '<option value="youtube">YouTube / YouTube Live</option>' +
                                '<option value="mjpeg">MJPEG / Gambar Snapshot</option>' +
                                '<option value="iframe">Halaman Web / Iframe</option>' +
                                '<option value="rtsp">RTSP (Simpan info saja)</option>' +
                            '</select>' +
                        '</div>' +
                        '<div class="gfield">' +
                            '<label>Status Deteksi Link</label>' +
                            '<div id="gdetect-hint" class="ghint" style="min-height:44px;display:flex;align-items:center">Tempel link untuk mendeteksi format.</div>' +
                        '</div>' +
                    '</div>' +
                    '<div class="ghint" style="margin-top:10px">Tips: Link publik <strong>.m3u8 (HLS)</strong>, <strong>.mp4</strong>, <strong>MJPEG</strong>, dan <strong>YouTube Live</strong> bisa diputar langsung di browser. Link <strong>rtsp://</strong> tetap tersimpan, tetapi perlu dikonversi ke HLS/WebRTC lewat MediaMTX/go2rtc agar tampil di browser.</div>' +
                '</div>' +
                '<div class="ggrid-2">' +
                    '<div class="gfield">' +
                        '<label for="gname-input">Nama Kamera</label>' +
                        '<input id="gname-input" class="in" type="text" placeholder="Misal: CCTV 10 atau Uji Video 01" value="' + escapeHtml(editing ? editing.name : '') + '">' +
                    '</div>' +
                    '<div class="gfield">' +
                        '<label for="gloc-input">Lokasi</label>' +
                        '<input id="gloc-input" class="in" type="text" placeholder="Misal: Alun-Alun / Simpang Lima" value="' + escapeHtml(editing ? editing.location : '') + '">' +
                    '</div>' +
                '</div>' +
                '<div class="gfield">' +
                    '<label for="gstatus-select">Status Simulasi Deteksi</label>' +
                    '<select id="gstatus-select" class="in">' +
                        '<option value="normal"' + (editing && editing.status === 'alert' ? '' : ' selected') + '>Normal (Aman)</option>' +
                        '<option value="alert"' + (editing && editing.status === 'alert' ? ' selected' : '') + '>Perlu perhatian (Indikasi kekerasan)</option>' +
                    '</select>' +
                '</div>' +
                '<div id="gpreview-wrap" style="display:none">' +
                    '<div style="font-size:13px;font-weight:700;color:#2B1650;margin-bottom:6px">Pratinjau</div>' +
                    '<div class="gpreview-box" id="gpreview-box"></div>' +
                '</div>' +
                '<div id="gmodal-err" class="ghint err" style="display:none"></div>' +
                '<div class="gmodal-foot">' +
                    '<button type="button" class="btn gbtn-soft" id="gbtn-cancel">Batal</button>' +
                    '<button type="button" class="btn gbtn-primary" id="gbtn-save">Simpan ke Pusat Pantauan</button>' +
                '</div>' +
            '</div>';

        document.body.appendChild(backdrop);

        var closeBtn = backdrop.querySelector('.gmodal-close');
        var cancelBtn = backdrop.querySelector('#gbtn-cancel');
        var saveBtn = backdrop.querySelector('#gbtn-save');
        var tabs = backdrop.querySelectorAll('.gmodal-tab');
        var paneUpload = backdrop.querySelector('#gpane-upload');
        var paneLink = backdrop.querySelector('#gpane-link');
        var dropZone = backdrop.querySelector('#gdrop-zone');
        var fileInput = backdrop.querySelector('#gfile-input');
        var fileInfo = backdrop.querySelector('#gfile-info');
        var urlInput = backdrop.querySelector('#gurl-input');
        var typeSelect = backdrop.querySelector('#gtype-select');
        var detectHint = backdrop.querySelector('#gdetect-hint');
        var nameInput = backdrop.querySelector('#gname-input');
        var locInput = backdrop.querySelector('#gloc-input');
        var statusSelect = backdrop.querySelector('#gstatus-select');
        var previewWrap = backdrop.querySelector('#gpreview-wrap');
        var previewBox = backdrop.querySelector('#gpreview-box');
        var errBox = backdrop.querySelector('#gmodal-err');

        if (editing && editing.url) {
            urlInput.value = editing.url;
        }
        if (editing && editing.sourceType && editing.sourceType !== 'upload' && editing.sourceType !== 'demo') {
            typeSelect.value = editing.sourceType;
        }
        if (editing && editing.sourceType === 'upload' && editing.fileName) {
            fileInfo.style.display = 'block';
            fileInfo.className = 'ghint ok';
            fileInfo.textContent = 'File saat ini: ' + editing.fileName + (editing.fileSize ? ' (' + formatBytes(editing.fileSize) + ')' : '') + '. Pilih file baru untuk mengganti.';
        }

        function showErr(msg) {
            if (!msg) {
                errBox.style.display = 'none';
                errBox.textContent = '';
            } else {
                errBox.style.display = 'block';
                errBox.textContent = msg;
            }
        }

        function close() {
            cleanupMedia(previewBox);
            document.removeEventListener('keydown', onKey);
            backdrop.remove();
        }

        function onKey(e) {
            if (e.key === 'Escape') close();
        }
        document.addEventListener('keydown', onKey);

        function updateLinkHint() {
            var raw = urlInput.value.trim();
            if (!raw) {
                detectHint.className = 'ghint';
                detectHint.textContent = 'Tempel link untuk mendeteksi format.';
                previewWrap.style.display = 'none';
                cleanupMedia(previewBox);
                return;
            }
            var chosen = typeSelect.value === 'auto' ? detectSourceType(raw) : typeSelect.value;
            if (chosen === 'unknown') {
                detectHint.className = 'ghint warn';
                detectHint.textContent = 'Gunakan URL berawalan https://, http://, atau rtsp://.';
                previewWrap.style.display = 'none';
                cleanupMedia(previewBox);
                return;
            }
            var meta = getSourceMeta(chosen);
            detectHint.className = chosen === 'rtsp' ? 'ghint warn' : 'ghint ok';
            detectHint.textContent = 'Terdeteksi: ' + meta.label;
            previewWrap.style.display = 'block';
            mountMedia(previewBox, {
                id: 'preview-tmp',
                name: nameInput.value.trim() || 'Pratinjau CCTV',
                sourceType: chosen,
                url: raw
            }, { controls: true, muted: true, autoplay: true });
        }

        function switchTab(tab) {
            activeTab = tab;
            showErr('');
            tabs.forEach(function (t) {
                t.classList.toggle('on', t.dataset.tab === tab);
            });
            paneUpload.style.display = tab === 'upload' ? 'block' : 'none';
            paneLink.style.display = tab === 'link' ? 'block' : 'none';
            if (tab === 'upload') {
                if (selectedFile) {
                    previewWrap.style.display = 'block';
                    mountMedia(previewBox, { id: 'preview-upload', sourceType: 'upload', fileName: selectedFile.name }, {
                        previewBlob: selectedFile,
                        controls: true,
                        muted: true,
                        autoplay: true
                    });
                } else {
                    previewWrap.style.display = 'none';
                    cleanupMedia(previewBox);
                }
            } else {
                updateLinkHint();
            }
        }

        tabs.forEach(function (t) {
            t.addEventListener('click', function () { switchTab(t.dataset.tab); });
        });

        function handleFile(file) {
            if (!file) return;
            if (!file.type.startsWith('video/') && !/\.(mp4|webm|mov|ogg|m4v)$/i.test(file.name)) {
                showErr('File yang dipilih bukan format video. Pilih MP4, WebM, MOV, atau OGG.');
                return;
            }
            showErr('');
            selectedFile = file;
            var sizeNote = file.size > 120 * 1024 * 1024
                ? ' · File cukup besar, pastikan ruang penyimpanan browser mencukupi.'
                : '';
            fileInfo.style.display = 'block';
            fileInfo.className = file.size > 120 * 1024 * 1024 ? 'ghint warn' : 'ghint ok';
            fileInfo.textContent = 'Siap diupload: ' + file.name + ' (' + formatBytes(file.size) + ')' + sizeNote;

            if (!nameInput.value.trim()) {
                var baseName = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
                nameInput.value = baseName.slice(0, 28) || 'Video Upload';
            }
            if (!locInput.value.trim()) {
                locInput.value = 'Upload Lokal';
            }
            previewWrap.style.display = 'block';
            mountMedia(previewBox, { id: 'preview-upload', sourceType: 'upload', fileName: file.name }, {
                previewBlob: file,
                controls: true,
                muted: true,
                autoplay: true
            });
        }

        dropZone.addEventListener('click', function () { fileInput.click(); });
        dropZone.addEventListener('keydown', function (e) {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                fileInput.click();
            }
        });
        fileInput.addEventListener('change', function () {
            if (fileInput.files && fileInput.files[0]) handleFile(fileInput.files[0]);
        });
        ['dragenter', 'dragover'].forEach(function (evt) {
            dropZone.addEventListener(evt, function (e) {
                e.preventDefault();
                dropZone.classList.add('drag');
            });
        });
        ['dragleave', 'drop'].forEach(function (evt) {
            dropZone.addEventListener(evt, function (e) {
                e.preventDefault();
                dropZone.classList.remove('drag');
            });
        });
        dropZone.addEventListener('drop', function (e) {
            if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]) {
                handleFile(e.dataTransfer.files[0]);
            }
        });

        var previewTimer = null;
        urlInput.addEventListener('input', function () {
            showErr('');
            window.clearTimeout(previewTimer);
            previewTimer = window.setTimeout(updateLinkHint, 380);
        });
        typeSelect.addEventListener('change', updateLinkHint);

        closeBtn.addEventListener('click', close);
        cancelBtn.addEventListener('click', close);
        backdrop.addEventListener('click', function (e) {
            if (e.target === backdrop) close();
        });

        saveBtn.addEventListener('click', function () {
            showErr('');
            var name = nameInput.value.trim();
            var location = locInput.value.trim();
            var status = statusSelect.value;

            if (activeTab === 'upload') {
                if (!selectedFile && !(editing && editing.sourceType === 'upload')) {
                    showErr('Silakan pilih file video terlebih dahulu.');
                    return;
                }
                if (!name) name = selectedFile ? selectedFile.name.replace(/\.[^.]+$/, '') : 'Video Upload';
                if (!location) location = 'Upload Lokal';

                var id = editing ? editing.id : uid('vid');
                var nextCam = {
                    id: id,
                    name: name,
                    location: location,
                    bg: editing ? editing.bg : '#2B1650',
                    status: status,
                    alertLabel: status === 'alert' ? 'Indikasi kekerasan' : '',
                    sourceType: 'upload',
                    url: '',
                    fileName: selectedFile ? selectedFile.name : editing.fileName,
                    fileSize: selectedFile ? selectedFile.size : editing.fileSize,
                    isDefault: editing ? Boolean(editing.isDefault) : false,
                    createdAt: editing ? editing.createdAt : Date.now()
                };

                saveBtn.disabled = true;
                saveBtn.textContent = 'Menyimpan...';

                var persistPromise = selectedFile
                    ? saveVideoBlob(id, selectedFile)
                    : Promise.resolve({ persisted: true });

                persistPromise.then(function (res) {
                    upsertCamera(nextCam);
                    if (status === 'alert') {
                        recordVerification(nextCam, 'Menunggu');
                    }
                    close();
                    if (res && res.persisted === false) {
                        showToast('Video ditambahkan untuk sesi ini (browser membatasi IndexedDB).', '');
                    } else {
                        showToast('Video "' + name + '" berhasil disimpan!', 'ok');
                    }
                    onSaved(nextCam);
                }).catch(function () {
                    saveBtn.disabled = false;
                    saveBtn.textContent = 'Simpan ke Pusat Pantauan';
                    showErr('Gagal menyimpan video ke browser.');
                });
                return;
            }

            // Link CCTV tab
            var rawUrl = urlInput.value.trim();
            if (!rawUrl) {
                showErr('Silakan tempel URL / link CCTV terlebih dahulu.');
                return;
            }
            var detected = typeSelect.value === 'auto' ? detectSourceType(rawUrl) : typeSelect.value;
            if (detected === 'unknown') {
                showErr('URL tidak valid. Pastikan dimulai dengan https://, http://, atau rtsp://.');
                return;
            }
            if (!name) name = 'CCTV ' + (getCameras().length + 1);
            if (!location) location = 'Stream Eksternal';

            var camId = editing ? editing.id : uid('cctv');
            var linkCam = {
                id: camId,
                name: name,
                location: location,
                bg: editing ? editing.bg : '#2B1650',
                status: status,
                alertLabel: status === 'alert' ? 'Indikasi kekerasan' : '',
                sourceType: detected,
                url: rawUrl,
                fileName: '',
                fileSize: 0,
                isDefault: editing ? Boolean(editing.isDefault) : false,
                createdAt: editing ? editing.createdAt : Date.now()
            };

            if (editing && editing.sourceType === 'upload') {
                deleteVideoBlob(camId);
            }
            upsertCamera(linkCam);
            if (status === 'alert') {
                recordVerification(linkCam, 'Menunggu');
            }
            close();
            showToast('Link CCTV "' + name + '" berhasil ditambahkan!', 'ok');
            onSaved(linkCam);
        });

        switchTab(initialTab);
    }

    /* ---------------- Large Preview / Fullscreen Monitor Modal ---------------- */
    function openPreviewModal(cam, opts) {
        opts = opts || {};
        var onEdit = typeof opts.onEdit === 'function' ? opts.onEdit : null;
        var onDelete = typeof opts.onDelete === 'function' ? opts.onDelete : null;
        var meta = getSourceMeta(cam.sourceType);

        var backdrop = document.createElement('div');
        backdrop.className = 'gmodal-backdrop';
        backdrop.setAttribute('role', 'dialog');
        backdrop.setAttribute('aria-modal', 'true');

        var sourceDetail = cam.sourceType === 'upload'
            ? (cam.fileName || 'File lokal') + (cam.fileSize ? ' · ' + formatBytes(cam.fileSize) : '')
            : (cam.url || 'Mode simulasi bawaan GRAPE.ID');

        backdrop.innerHTML =
            '<div class="gmodal is-wide">' +
                '<div class="gmodal-head">' +
                    '<div>' +
                        '<h2>' + escapeHtml(cam.name) + ' · ' + escapeHtml(cam.location) + '</h2>' +
                        '<p>' + escapeHtml(meta.label) + ' · ' + escapeHtml(sourceDetail) + '</p>' +
                    '</div>' +
                    '<button type="button" class="gmodal-close" aria-label="Tutup">&times;</button>' +
                '</div>' +
                '<div class="gmodal-preview-large" id="gmodal-big-player"></div>' +
                '<div class="gmodal-foot" style="justify-content:space-between">' +
                    '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
                        '<a class="btn gbtn-purple" href="detail.html?cam=' + encodeURIComponent(cam.id) + '">Buka di Verifikasi</a>' +
                        (onEdit ? '<button type="button" class="btn gbtn-soft" id="gbig-edit">Ganti Video / Link</button>' : '') +
                        (onDelete ? '<button type="button" class="btn gbtn-danger" id="gbig-del">Hapus</button>' : '') +
                    '</div>' +
                    '<button type="button" class="btn gbtn-soft" id="gbig-close">Tutup</button>' +
                '</div>' +
            '</div>';

        document.body.appendChild(backdrop);

        var playerEl = backdrop.querySelector('#gmodal-big-player');
        mountMedia(playerEl, cam, { controls: true, muted: false, autoplay: true, contain: true });

        function close() {
            cleanupMedia(playerEl);
            document.removeEventListener('keydown', onKey);
            backdrop.remove();
        }
        function onKey(e) {
            if (e.key === 'Escape') close();
        }
        document.addEventListener('keydown', onKey);

        backdrop.querySelector('.gmodal-close').addEventListener('click', close);
        backdrop.querySelector('#gbig-close').addEventListener('click', close);
        backdrop.addEventListener('click', function (e) {
            if (e.target === backdrop) close();
        });

        var editBtn = backdrop.querySelector('#gbig-edit');
        if (editBtn && onEdit) {
            editBtn.addEventListener('click', function () {
                close();
                onEdit(cam);
            });
        }
        var delBtn = backdrop.querySelector('#gbig-del');
        if (delBtn && onDelete) {
            delBtn.addEventListener('click', function () {
                close();
                onDelete(cam);
            });
        }
    }

    window.GrapeMedia = {
        DEFAULT_CAMERAS: DEFAULT_CAMERAS,
        escapeHtml: escapeHtml,
        formatBytes: formatBytes,
        getCameras: getCameras,
        getCameraById: getCameraById,
        upsertCamera: upsertCamera,
        removeCamera: removeCamera,
        resetDemoCameras: resetDemoCameras,
        getIncidents: getIncidents,
        recordVerification: recordVerification,
        detectSourceType: detectSourceType,
        extractYouTubeId: extractYouTubeId,
        getSourceMeta: getSourceMeta,
        mountMedia: mountMedia,
        cleanupMedia: cleanupMedia,
        openCameraModal: openCameraModal,
        openPreviewModal: openPreviewModal,
        showToast: showToast
    };
})(window);
