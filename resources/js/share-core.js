class ShareCoreV2 {
    constructor(adapter, config = {}) {
        this.adapter = adapter;

        const baseUrl = typeof adapter.getBaseUrl === 'function'
            ? adapter.getBaseUrl()
            : '';

        this.config = {
            apiBase: config.apiBase || `${baseUrl}/api/v2`,
            shareCode: config.shareCode || null,
            returnCode: config.returnCode || null,
            initialCode: config.initialCode || '',
            markers: Array.isArray(config.markers) ? config.markers : [],
            isAdmin: Boolean(config.isAdmin),
            pasteMinLength: config.pasteMinLength ?? 10,
        };

        this.uuid = this.loadOrCreateUuid();
        this.internalClipboard = [];
        this.blurTimestamp = null;
        this.externalPasteMarkers = [];

        this.telemetry = {
            keystrokes: 0,
            runs: 0,
            tab_switches: [],
            started_at: Date.now(),
        };

        this.charOrigins = [];
        this.pasteCounter = 0;
        this.pendingPasteId = null;
    }

    init() {
        this.bindEditorEvents();
        this.bindChangeTracking();
        this.bindVisibilityEvents();

        if (typeof this.adapter.onRun === 'function') {
            this.adapter.onRun(() => {
                this.telemetry.runs += 1;
            });
        }

        if (this.config.initialCode) {
            this.adapter.setCode(this.config.initialCode);
        }

        if (this.config.markers.length > 0) {
            this.adapter.applyMarkers(this.config.markers);
        }

        const activeCode = this.config.returnCode || this.config.shareCode;
        if (activeCode && !this.config.isAdmin) {
            this.recordVisit(activeCode);
        }

        if (typeof this.adapter.mountUI === 'function') {
            this.adapter.mountUI(this);
        }
    }

    /* -------------------------------------------------------------------------
     * 1. Redundante Browser-UUID (localStorage + Cookie)
     * ---------------------------------------------------------------------- */
    loadOrCreateUuid() {
        const key = 'wtj_v2_uuid';
        let uuid = null;

        try {
            uuid = localStorage.getItem(key);
        } catch {
            // Ignorieren, falls Storage blockiert ist
        }

        if (!uuid) {
            uuid = this.getCookie(key);
        }

        if (!uuid) {
            uuid = (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function')
                ? crypto.randomUUID()
                : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
                    const r = Math.random() * 16 | 0;
                    return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
                });
        }

        this.persistUuid(key, uuid);
        return uuid;
    }

    persistUuid(key, uuid) {
        try {
            localStorage.setItem(key, uuid);
        } catch {
            // Ignorieren
        }
        document.cookie = `${key}=${encodeURIComponent(uuid)}; max-age=31536000; path=/; SameSite=Lax`;
    }

    getCookie(name) {
        const match = document.cookie.match(new RegExp('(^| )' + name + '=([^;]+)'));
        return match ? decodeURIComponent(match[2]) : null;
    }

    /* -------------------------------------------------------------------------
     * 2. Copy-Paste, Drag-and-Drop & Keystrokes
     * ---------------------------------------------------------------------- */
    bindEditorEvents() {
        const el = this.adapter.getEditorElement();
        if (!el) return;

        // Tastendrücke zählen (nur inhaltliche Eingaben)
        el.addEventListener('keydown', (e) => {
            if (e.ctrlKey || e.metaKey || e.altKey) return;
            if (e.key.length === 1 || e.key === 'Enter' || e.key === 'Backspace' || e.key === 'Tab') {
                this.telemetry.keystrokes += 1;
            }
        });

        // Internes Clipboard merken, um eigenes Verschieben nicht falsch zu markieren
        const rememberInternalCopy = () => {
            const selected = (typeof this.adapter.getSelectedText === 'function'
                ? this.adapter.getSelectedText()
                : '') || window.getSelection()?.toString() || '';

            const trimmed = selected.trim();
            if (trimmed) {
                this.internalClipboard.unshift(trimmed);
                if (this.internalClipboard.length > 5) {
                    this.internalClipboard.pop();
                }
            }
        };

        el.addEventListener('copy', rememberInternalCopy);
        el.addEventListener('cut', rememberInternalCopy);

        // Externes Einfügen via Paste (Capture-Phase: feuert VOR dem Ace-Editor)
        el.addEventListener('paste', (e) => {
            const text = (e.clipboardData || window.clipboardData)?.getData('text') || '';
            this.handlePotentialExternalInsert(text, 'paste');
        }, true);

        // Externes Einfügen via Drag & Drop (ebenfalls Capture-Phase)
        el.addEventListener('drop', (e) => {
            const text = e.dataTransfer?.getData('text') || '';
            this.handlePotentialExternalInsert(text, 'drop');
        }, true);
    }

    bindChangeTracking() {
        if (typeof this.adapter.onChange !== 'function') return;

        this.adapter.onChange((delta, doc) => {
            const nl = doc.getNewLineCharacter();
            const startIndex = doc.positionToIndex(delta.start);
            const textLength = delta.lines.join(nl).length;
            const currentDocLength = doc.getValue().length;

            const expectedPrevLength = delta.action === 'insert'
                ? currentDocLength - textLength
                : currentDocLength + textLength;

            if (this.charOrigins.length !== expectedPrevLength) {
                this.charOrigins = new Array(Math.max(0, expectedPrevLength)).fill(0);
            }

            if (delta.action === 'remove') {
                this.charOrigins.splice(startIndex, textLength);
            } else if (delta.action === 'insert') {
                const originId = this.pendingPasteId || 0;
                this.charOrigins.splice(startIndex, 0, ...new Array(textLength).fill(originId));
            }
        });
    }
    handlePotentialExternalInsert(text, source) {
        const trimmed = text.trim();
        if (trimmed.length < this.config.pasteMinLength) return;

        const isInternal = this.internalClipboard.some((item) => item === trimmed);
        if (isInternal) return;

        this.pasteCounter += 1;
        const currentId = this.pasteCounter;
        this.pendingPasteId = currentId;

        // Erst nach dem aktuellen Event-Loop-Tick zurücksetzen (fängt auch mehrteilige Ace-Inserts ab)
        setTimeout(() => {
            if (this.pendingPasteId === currentId) {
                this.pendingPasteId = null;
            }
        }, 0);
    }

    extractExternalPasteMarkers() {
        // Exakt denselben String wie doc.getValue() verwenden (inkl. allfälliger \r\n)
        const rawCode = this.adapter.getCode() || '';
        const markers = [];

        let line = 1;
        let col = 0;
        let activeMarker = null;

        for (let i = 0; i < rawCode.length; i++) {
            const isCrlf = rawCode[i] === '\r' && rawCode[i + 1] === '\n';
            const originId = isCrlf
                ? ((this.charOrigins[i] || 0) || (this.charOrigins[i + 1] || 0))
                : (this.charOrigins[i] || 0);

            if (originId > 0) {
                if (!activeMarker) {
                    activeMarker = {
                        type: 'external_paste',
                        source: 'paste',
                        startLine: line,
                        startCol: col,
                        endLine: line,
                        endCol: col,
                        length: 0,
                    };
                }
                activeMarker.length += 1;
            } else if (activeMarker) {
                activeMarker.endLine = line;
                activeMarker.endCol = col;
                markers.push(activeMarker);
                activeMarker = null;
            }

            if (isCrlf) {
                line += 1;
                col = 0;
                i += 1; // \n von \r\n überspringen
            } else if (rawCode[i] === '\n') {
                line += 1;
                col = 0;
            } else {
                col += 1;
            }
        }

        if (activeMarker) {
            activeMarker.endLine = line;
            activeMarker.endCol = col;
            markers.push(activeMarker);
        }

        return markers;
    }

    /* -------------------------------------------------------------------------
     * 3. Fokus- & Tab-Wechsel (inkl. hasFocus-Fallback & Flush vor dem Teilen)
     * ---------------------------------------------------------------------- */
    bindVisibilityEvents() {
        const markAway = (reason = 'blur') => {
            if (!this.blurTimestamp) {
                this.blurTimestamp = Date.now();
                this.blurReason = reason;
            }
        };

        const markBack = () => {
            this.flushPendingBlur();
        };

        document.addEventListener('visibilitychange', () => {
            if (document.hidden) {
                markAway('tab_hidden');
            } else {
                markBack();
            }
        });

        window.addEventListener('blur', () => markAway('window_blur'));
        window.addEventListener('focus', markBack);

        // Sicherheitsnetz für Browser/OS-Konstellationen, bei denen blur/focus verzögert feuert
        setInterval(() => {
            if (document.hidden || !document.hasFocus()) {
                markAway(document.hidden ? 'tab_hidden' : 'window_blur');
            } else if (this.blurTimestamp) {
                markBack();
            }
        }, 500);
    }

    flushPendingBlur() {
        if (!this.blurTimestamp) return;

        const durationMs = Date.now() - this.blurTimestamp;
        const reason = this.blurReason || 'blur';
        this.blurTimestamp = null;
        this.blurReason = null;

        // Ab 800 ms Abwesenheit protokollieren
        if (durationMs >= 800) {
            this.telemetry.tab_switches.push({
                at: Date.now(),
                duration_ms: durationMs,
                reason: reason,
            });
        }
    }

    /* -------------------------------------------------------------------------
     * 4. Diff-Erkennung für Lehrer-Antworten (jsdiff)
     * ---------------------------------------------------------------------- */
    computeTeacherDiffMarkers(originalCode, newCode) {
        if (typeof Diff === 'undefined') {
            console.warn('jsdiff ist nicht geladen – keine Diff-Marker erstellt.');
            return [];
        }

        const normOld = (originalCode || '').replace(/\r\n/g, '\n');
        const normNew = (newCode || '').replace(/\r\n/g, '\n');
        const changes = Diff.diffChars(normOld, normNew);

        const markers = [];
        let line = 1;
        let col = 0;

        for (const part of changes) {
            if (part.removed) {
                continue;
            }

            const startLine = line;
            const startCol = col;

            const lines = part.value.split('\n');
            if (lines.length === 1) {
                col += lines[0].length;
            } else {
                line += lines.length - 1;
                col = lines[lines.length - 1].length;
            }

            if (part.added) {
                markers.push({
                    type: 'teacher_diff',
                    startLine: startLine,
                    startCol: startCol,
                    endLine: line,
                    endCol: col,
                });
            }
        }

        return markers;
    }

    /* -------------------------------------------------------------------------
     * 5. API-Aufrufe (Teilen, Antworten, Besuch)
     * ---------------------------------------------------------------------- */
    async postJson(endpoint, payload) {
        const res = await fetch(`${this.config.apiBase}${endpoint}`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Accept': 'application/json',
            },
            body: JSON.stringify(payload),
        });

        if (!res.ok) {
            throw new Error(`HTTP ${res.status}`);
        }

        return await res.json();
    }

    getScreenResolution() {
        return `${window.screen.width}x${window.screen.height}`;
    }

    async shareCode() {
        this.flushPendingBlur();
        const payload = {
            code: this.adapter.getCode(),
            editor_type: this.adapter.editorType,
            uuid: this.uuid,
            screen_res: this.getScreenResolution(),
            markers: this.extractExternalPasteMarkers(),
            telemetry: {
                ...this.telemetry,
                duration_ms: Date.now() - this.telemetry.started_at,
            },
        };

        const data = await this.postJson('/share', payload);
        if (data.uuid) {
            this.uuid = data.uuid;
            this.persistUuid('wtj_v2_uuid', this.uuid);
        }
        return data; // { share_code, uuid }
    }

    async replyToCode() {
        const newCode = this.adapter.getCode();
        const diffMarkers = this.computeTeacherDiffMarkers(this.config.initialCode, newCode);

        const payload = {
            code: newCode,
            editor_type: this.adapter.editorType,
            uuid: this.uuid,
            parent_share_code: this.config.shareCode,
            screen_res: this.getScreenResolution(),
            markers: diffMarkers,
        };

        const data = await this.postJson('/share', payload);
        if (data.uuid) {
            this.uuid = data.uuid;
            this.persistUuid('wtj_v2_uuid', this.uuid);
        }
        return data; // { share_code, return_code, uuid }
    }

    async recordVisit(activeShareCode) {
        try {
            const data = await this.postJson('/visit', {
                share_code: activeShareCode,
                uuid: this.uuid,
                screen_res: this.getScreenResolution(),
            });
            if (data.uuid) {
                this.uuid = data.uuid;
                this.persistUuid('wtj_v2_uuid', this.uuid);
            }
        } catch (err) {
            console.warn('Visit-Tracking fehlgeschlagen:', err);
        }
    }
}
