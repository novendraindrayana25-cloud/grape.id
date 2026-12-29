(function (window) {
    'use strict';

    var TFJS_CDN = 'https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@4.20.0/dist/tf.min.js';
    var COCO_CDN = 'https://cdn.jsdelivr.net/npm/@tensorflow-models/coco-ssd@2.2.3/dist/coco-ssd.min.js';
    var POSE_CDN = 'https://cdn.jsdelivr.net/npm/@tensorflow-models/pose-detection@2.1.3/dist/pose-detection.min.js';

    var RISK_OBJECTS = {
        'knife': 'Pisau / benda tajam',
        'scissors': 'Gunting',
        'baseball bat': 'Tongkat pemukul'
    };

    var SKELETON_PAIRS = [
        [5, 6], [5, 7], [7, 9], [6, 8], [8, 10],
        [5, 11], [6, 12], [11, 12],
        [11, 13], [13, 15], [12, 14], [14, 16],
        [0, 5], [0, 6]
    ];

    var WRIST_ELBOW_INDICES = { 7: true, 8: true, 9: true, 10: true };

    var loadedScripts = {};
    var cocoModel = null;
    var poseDetector = null;
    var modelLoadingPromise = null;

    function loadScript(src) {
        if (loadedScripts[src]) return loadedScripts[src];
        loadedScripts[src] = new Promise(function (resolve, reject) {
            var s = document.createElement('script');
            s.src = src;
            s.async = true;
            s.crossOrigin = 'anonymous';
            s.onload = function () { resolve(); };
            s.onerror = function () {
                delete loadedScripts[src];
                reject(new Error('Gagal memuat skrip AI dari CDN: ' + src));
            };
            document.head.appendChild(s);
        });
        return loadedScripts[src];
    }

    function ensureModels(onStatus) {
        if (cocoModel) return Promise.resolve({ coco: cocoModel, pose: poseDetector });
        if (modelLoadingPromise) return modelLoadingPromise;

        var notify = typeof onStatus === 'function' ? onStatus : function () { };
        modelLoadingPromise = Promise.resolve()
            .then(function () {
                notify('Memuat engine TensorFlow.js...');
                return loadScript(TFJS_CDN);
            })
            .then(function () {
                if (window.tf && window.tf.ready) return window.tf.ready();
            })
            .then(function () {
                notify('Memuat model deteksi orang (COCO-SSD)...');
                return loadScript(COCO_CDN);
            })
            .then(function () {
                return window.cocoSsd.load({ base: 'lite_mobilenet_v2' });
            })
            .then(function (model) {
                cocoModel = model;
                notify('Memuat model kerangka tubuh (MoveNet)...');
                return loadScript(POSE_CDN)
                    .then(function () {
                        if (!window.poseDetection) return null;
                        return window.poseDetection.createDetector(
                            window.poseDetection.SupportedModels.MoveNet,
                            { modelType: window.poseDetection.movenet.modelType.MULTIPOSE_LIGHTNING }
                        );
                    })
                    .then(function (detector) {
                        poseDetector = detector;
                    })
                    .catch(function (err) {
                        console.warn('MoveNet tidak tersedia, lanjut dengan COCO-SSD saja:', err);
                        poseDetector = null;
                    });
            })
            .then(function () {
                return { coco: cocoModel, pose: poseDetector };
            })
            .catch(function (err) {
                modelLoadingPromise = null;
                throw err;
            });

        return modelLoadingPromise;
    }

    /* Compute rendered video rect inside a container when using object-fit: contain */
    function getVideoContentRect(video, container) {
        var cw = container.clientWidth || 1;
        var ch = container.clientHeight || 1;
        var vw = video.videoWidth || cw;
        var vh = video.videoHeight || ch;
        var containerRatio = cw / ch;
        var videoRatio = vw / vh;

        var rw, rh, ox, oy;
        if (videoRatio > containerRatio) {
            rw = cw;
            rh = cw / videoRatio;
            ox = 0;
            oy = (ch - rh) / 2;
        } else {
            rh = ch;
            rw = ch * videoRatio;
            ox = (cw - rw) / 2;
            oy = 0;
        }
        return {
            ox: ox,
            oy: oy,
            rw: rw,
            rh: rh,
            sx: rw / vw,
            sy: rh / vh,
            vw: vw,
            vh: vh,
            cw: cw,
            ch: ch
        };
    }

    function computeBoxIoU(a, b) {
        var x1 = Math.max(a[0], b[0]);
        var y1 = Math.max(a[1], b[1]);
        var x2 = Math.min(a[0] + a[2], b[0] + b[2]);
        var y2 = Math.min(a[1] + a[3], b[1] + b[3]);
        var inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
        var union = (a[2] * a[3]) + (b[2] * b[3]) - inter;
        return union > 0 ? inter / union : 0;
    }

    function computeProximityStats(persons) {
        var closePairs = 0;
        var maxProximityScore = 0;
        var closeSet = {};

        for (var i = 0; i < persons.length; i++) {
            for (var j = i + 1; j < persons.length; j++) {
                var a = persons[i].bbox;
                var b = persons[j].bbox;
                var acx = a[0] + a[2] / 2;
                var acy = a[1] + a[3] / 2;
                var bcx = b[0] + b[2] / 2;
                var bcy = b[1] + b[3] / 2;
                var dx = acx - bcx;
                var dy = acy - bcy;
                var dist = Math.sqrt(dx * dx + dy * dy);
                var avgH = (a[3] + b[3]) / 2 || 1;
                var iou = computeBoxIoU(a, b);
                var normDist = dist / avgH;

                if (iou > 0.05 || normDist < 0.75) {
                    closePairs++;
                    closeSet[i] = true;
                    closeSet[j] = true;
                    var s = Math.min(1, Math.max(iou * 2.2, (0.85 - normDist) / 0.65));
                    if (s > maxProximityScore) maxProximityScore = s;
                }
            }
        }
        return {
            closePairs: closePairs,
            proximityScore: Math.max(0, maxProximityScore),
            closeSet: closeSet
        };
    }

    function estimatePoseMotion(poses, prevPoints, dtSec, refHeight) {
        if (!poses || poses.length === 0 || dtSec <= 0.01) {
            return { motionScore: 0, nextPoints: [], activeBurst: false };
        }
        var nextPoints = [];
        var maxSpeed = 0;
        var safeH = refHeight || 200;

        poses.forEach(function (pose) {
            if (!pose || !pose.keypoints) return;
            var kps = pose.keypoints;
            // Track wrists, elbows, and shoulders (indices 5..10)
            var tracked = {};
            [5, 6, 7, 8, 9, 10].forEach(function (idx) {
                var kp = kps[idx];
                if (kp && (kp.score == null || kp.score > 0.25)) {
                    tracked[idx] = { x: kp.x, y: kp.y };
                }
            });
            nextPoints.push(tracked);

            // Match to nearest previous pose by shoulder midpoint
            var midX = tracked[5] && tracked[6] ? (tracked[5].x + tracked[6].x) / 2
                : (tracked[5] ? tracked[5].x : (tracked[6] ? tracked[6].x : null));
            var midY = tracked[5] && tracked[6] ? (tracked[5].y + tracked[6].y) / 2
                : (tracked[5] ? tracked[5].y : (tracked[6] ? tracked[6].y : null));
            if (midX == null) return;

            var bestPrev = null;
            var bestDist = Infinity;
            prevPoints.forEach(function (pp) {
                var px = pp[5] && pp[6] ? (pp[5].x + pp[6].x) / 2
                    : (pp[5] ? pp[5].x : (pp[6] ? pp[6].x : null));
                var py = pp[5] && pp[6] ? (pp[5].y + pp[6].y) / 2
                    : (pp[5] ? pp[5].y : (pp[6] ? pp[6].y : null));
                if (px == null) return;
                var d = Math.hypot(midX - px, midY - py);
                if (d < bestDist && d < safeH * 0.9) {
                    bestDist = d;
                    bestPrev = pp;
                }
            });
            if (!bestPrev) return;

            // Emphasize wrist/elbow speed normalized by frame reference height per second
            [7, 8, 9, 10].forEach(function (idx) {
                if (tracked[idx] && bestPrev[idx]) {
                    var step = Math.hypot(tracked[idx].x - bestPrev[idx].x, tracked[idx].y - bestPrev[idx].y);
                    var normSpeed = (step / safeH) / dtSec;
                    if (normSpeed > maxSpeed) maxSpeed = normSpeed;
                }
            });
        });

        // Typical calm walking/waving < 0.5; rapid swing/shove/punch often > 1.0..2.2
        var score = Math.min(1, Math.max(0, (maxSpeed - 0.35) / 1.4));
        return {
            motionScore: score,
            nextPoints: nextPoints,
            activeBurst: maxSpeed > 0.95
        };
    }

    function createSession(container, video, opts) {
        opts = opts || {};
        var onUpdate = typeof opts.onUpdate === 'function' ? opts.onUpdate : function () { };
        var onAlert = typeof opts.onAlert === 'function' ? opts.onAlert : function () { };
        var onError = typeof opts.onError === 'function' ? opts.onError : function () { };
        var onStatus = typeof opts.onStatus === 'function' ? opts.onStatus : function () { };
        var getSensitivity = typeof opts.getSensitivity === 'function' ? opts.getSensitivity : function () { return 1.0; };

        var canvas = document.createElement('canvas');
        canvas.className = 'ai-overlay-canvas';
        container.appendChild(canvas);
        var ctx = canvas.getContext('2d');

        var running = false;
        var rafId = null;
        var busy = false;
        var lastInferTs = 0;
        var lastAlertTs = 0;
        var prevPosePoints = [];
        var smoothRisk = 0;
        var frameCount = 0;
        var fpsWindowStart = performance.now();
        var currentFps = 0;

        function resizeCanvas() {
            var dpr = Math.min(window.devicePixelRatio || 1, 2);
            var w = container.clientWidth || 1;
            var h = container.clientHeight || 1;
            if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
                canvas.width = Math.round(w * dpr);
                canvas.height = Math.round(h * dpr);
                canvas.style.width = w + 'px';
                canvas.style.height = h + 'px';
            }
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        }

        function drawLabel(text, x, y, bgColor) {
            ctx.font = '700 12px Lato, Arial, sans-serif';
            var padX = 7;
            var h = 20;
            var w = ctx.measureText(text).width + padX * 2;
            var drawY = Math.max(2, y - h - 2);
            ctx.fillStyle = bgColor;
            ctx.beginPath();
            if (ctx.roundRect) {
                ctx.roundRect(x, drawY, w, h, 5);
            } else {
                ctx.rect(x, drawY, w, h);
            }
            ctx.fill();
            ctx.fillStyle = '#FFFFFF';
            ctx.fillText(text, x + padX, drawY + 14);
        }

        function drawOverlay(rect, persons, riskObjs, poses, prox, level) {
            resizeCanvas();
            ctx.clearRect(0, 0, rect.cw, rect.ch);

            // Draw pose skeletons first (behind labels)
            if (poses && poses.length > 0) {
                poses.forEach(function (pose) {
                    var kps = pose.keypoints || [];
                    ctx.lineWidth = 2.5;
                    ctx.strokeStyle = level === 'danger' ? 'rgba(248, 113, 113, 0.92)' : 'rgba(167, 139, 218, 0.92)';
                    SKELETON_PAIRS.forEach(function (pair) {
                        var a = kps[pair[0]];
                        var b = kps[pair[1]];
                        if (a && b && (a.score == null || a.score > 0.25) && (b.score == null || b.score > 0.25)) {
                            ctx.beginPath();
                            ctx.moveTo(rect.ox + a.x * rect.sx, rect.oy + a.y * rect.sy);
                            ctx.lineTo(rect.ox + b.x * rect.sx, rect.oy + b.y * rect.sy);
                            ctx.stroke();
                        }
                    });
                    kps.forEach(function (kp, idx) {
                        if (!kp || (kp.score != null && kp.score <= 0.25)) return;
                        ctx.beginPath();
                        ctx.fillStyle = WRIST_ELBOW_INDICES[idx] ? '#F59E0B' : '#FFFFFF';
                        ctx.arc(rect.ox + kp.x * rect.sx, rect.oy + kp.y * rect.sy, WRIST_ELBOW_INDICES[idx] ? 4.5 : 3, 0, Math.PI * 2);
                        ctx.fill();
                    });
                });
            }

            // Draw person bounding boxes
            persons.forEach(function (p, i) {
                var bx = rect.ox + p.bbox[0] * rect.sx;
                var by = rect.oy + p.bbox[1] * rect.sy;
                var bw = p.bbox[2] * rect.sx;
                var bh = p.bbox[3] * rect.sy;
                var isClose = Boolean(prox.closeSet[i]);

                var color = '#22C55E';
                var label = 'Orang #' + (i + 1) + ' · ' + Math.round((p.score || 0) * 100) + '%';
                if (level === 'danger' && (isClose || persons.length >= 1)) {
                    color = '#EF4444';
                    label = 'Indikasi Agresif · #' + (i + 1);
                } else if (isClose || level === 'warn') {
                    color = '#F59E0B';
                    label = (isClose ? 'Jarak Dekat' : 'Waspada') + ' · #' + (i + 1);
                }

                ctx.strokeStyle = color;
                ctx.lineWidth = level === 'danger' ? 3 : 2.2;
                ctx.strokeRect(bx, by, bw, bh);
                drawLabel(label, bx, by, color);
            });

            // Draw risk objects (knife, scissors, baseball bat)
            riskObjs.forEach(function (obj) {
                var bx = rect.ox + obj.bbox[0] * rect.sx;
                var by = rect.oy + obj.bbox[1] * rect.sy;
                var bw = obj.bbox[2] * rect.sx;
                var bh = obj.bbox[3] * rect.sy;
                var name = RISK_OBJECTS[obj.class] || obj.class;

                ctx.strokeStyle = '#DC2626';
                ctx.lineWidth = 3;
                ctx.setLineDash([6, 4]);
                ctx.strokeRect(bx, by, bw, bh);
                ctx.setLineDash([]);
                drawLabel('Objek: ' + name, bx, by, '#DC2626');
            });
        }

        function tick(now) {
            if (!running) return;
            rafId = window.requestAnimationFrame(tick);

            if (busy || !video || video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) return;
            // TensorFlow.js / MoveNet need explicit video width/height attributes matching stream dimensions
            if (video.width !== video.videoWidth || video.height !== video.videoHeight) {
                video.width = video.videoWidth;
                video.height = video.videoHeight;
            }
            // Throttle inference (~10-12 FPS max to keep browser smooth)
            if (now - lastInferTs < 95) return;

            var dtSec = lastInferTs > 0 ? Math.min(1, (now - lastInferTs) / 1000) : 0.1;
            lastInferTs = now;
            busy = true;

            var objPromise = cocoModel.detect(video, 15, 0.3);
            var posePromise = poseDetector
                ? poseDetector.estimatePoses(video, { flipHorizontal: false }).catch(function (err) {
                    console.warn('Pose error:', err);
                    return [];
                })
                : Promise.resolve([]);

            Promise.all([objPromise, posePromise])
                .then(function (results) {
                    if (!running) return;
                    var preds = results[0] || [];
                    var poses = results[1] || [];

                    var persons = preds.filter(function (p) { return p.class === 'person'; });
                    var riskObjs = preds.filter(function (p) { return Boolean(RISK_OBJECTS[p.class]); });

                    var prox = computeProximityStats(persons);
                    var refH = persons.length > 0
                        ? persons.reduce(function (sum, p) { return sum + p.bbox[3]; }, 0) / persons.length
                        : (video.videoHeight * 0.45);
                    var motion = estimatePoseMotion(poses, prevPosePoints, dtSec, refH);
                    prevPosePoints = motion.nextPoints;

                    var sensitivity = getSensitivity();
                    var rawScore = (prox.proximityScore * 45) + (motion.motionScore * 60);
                    if (persons.length >= 2 && motion.activeBurst) rawScore += 25;
                    if (riskObjs.length > 0) rawScore += 70;
                    rawScore = Math.min(100, Math.max(0, rawScore * sensitivity));

                    smoothRisk = (smoothRisk * 0.65) + (rawScore * 0.35);
                    var riskScore = Math.round(smoothRisk);

                    var level = 'safe';
                    if (riskScore >= 65 || riskObjs.length > 0) level = 'danger';
                    else if (riskScore >= 35 || prox.closePairs > 0) level = 'warn';

                    var rect = getVideoContentRect(video, container);
                    drawOverlay(rect, persons, riskObjs, poses, prox, level);

                    frameCount++;
                    if (now - fpsWindowStart >= 1000) {
                        currentFps = Math.round((frameCount * 1000) / (now - fpsWindowStart));
                        frameCount = 0;
                        fpsWindowStart = now;
                    }

                    onUpdate({
                        fps: currentFps,
                        personCount: persons.length,
                        poseCount: poses.length,
                        closePairs: prox.closePairs,
                        motionPercent: Math.round(motion.motionScore * 100),
                        riskObjects: riskObjs.map(function (o) { return RISK_OBJECTS[o.class] || o.class; }),
                        riskScore: riskScore,
                        level: level
                    });

                    if (level === 'danger' && (now - lastAlertTs > 15000)) {
                        lastAlertTs = now;
                        onAlert({
                            riskScore: riskScore,
                            personCount: persons.length,
                            riskObjects: riskObjs.map(function (o) { return RISK_OBJECTS[o.class] || o.class; }),
                            closePairs: prox.closePairs
                        });
                    }
                })
                .catch(function (err) {
                    var msg = (err && err.message) ? err.message : String(err);
                    if (/tainted|cross-origin|security/i.test(msg)) {
                        stop();
                        onError('Browser memblokir pembacaan piksel dari link video eksternal (CORS). Gunakan file Upload Video (.mp4/.webm) atau Webcam untuk Deteksi AI.');
                    } else {
                        console.warn('AI frame error:', err);
                        onStatus('Kendala frame AI: ' + msg);
                    }
                })
                .finally(function () {
                    busy = false;
                });
        }

        function start() {
            if (running) return Promise.resolve();
            onStatus('Menyiapkan model Edge AI...');
            return ensureModels(onStatus).then(function () {
                if (video.paused && !video.srcObject) {
                    video.play().catch(function () { });
                }
                running = true;
                lastInferTs = 0;
                fpsWindowStart = performance.now();
                frameCount = 0;
                onStatus(poseDetector ? 'Deteksi AI aktif (COCO-SSD + MoveNet Pose)' : 'Deteksi AI aktif (COCO-SSD)');
                rafId = window.requestAnimationFrame(tick);
            }).catch(function (err) {
                onError(err && err.message ? err.message : 'Gagal memuat model AI.');
                throw err;
            });
        }

        function stop() {
            running = false;
            if (rafId != null) {
                window.cancelAnimationFrame(rafId);
                rafId = null;
            }
            ctx.clearRect(0, 0, canvas.width, canvas.height);
        }

        function destroy() {
            stop();
            canvas.remove();
        }

        return {
            start: start,
            stop: stop,
            destroy: destroy,
            isRunning: function () { return running; }
        };
    }

    window.GrapeAI = {
        ensureModels: ensureModels,
        createSession: createSession,
        computeBoxIoU: computeBoxIoU,
        computeProximityStats: computeProximityStats
    };
})(window);
