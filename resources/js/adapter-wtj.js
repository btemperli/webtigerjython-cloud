window.ShareAdapter = {
    editorType: 'wtj',

    getBaseUrl() {
        const addon = window.location.pathname.startsWith('/web') ? '/web' : '';
        return `${window.location.protocol}//${window.location.hostname}${addon}`;
    },

    getAceEditor() {
        return window.editor; // Globale Ace-Instanz von WebTigerJython
    },

    getEditorElement() {
        return this.getAceEditor()?.container || document.querySelector('.ace_editor');
    },

    getCode() {
        const ed = this.getAceEditor();
        return ed ? ed.getValue() : (sessionStorage.getItem('WebTJ-program') || '');
    },

    setCode(code) {
        const ed = this.getAceEditor();
        if (ed && ed.getValue() !== code) {
            ed.setValue(code, -1);
        }
    },

    getSelectedText() {
        return this.getAceEditor()?.getSelectedText() || '';
    },

    getCursorLine() {
        const ed = this.getAceEditor();
        if (!ed) return 1;
        return ed.getSelectionRange().start.row + 1;
    },

    onChange(callback) {
        const ed = this.getAceEditor();
        if (ed && ed.session) {
            ed.session.on('change', (delta) => callback(delta, ed.session.doc));
        }
    },

    applyMarkers(markers) {
        const ed = this.getAceEditor();
        if (!ed || typeof ace === 'undefined') return;

        const Range = ace.require('ace/range').Range;

        markers.forEach((m) => {
            const cssClass = (m.type === 'external_paste')
                ? 'marker-external-paste'
                : 'ace-new-code';

            const startRow = Math.max(0, (m.startLine || 1) - 1);
            const endRow = Math.max(startRow, (m.endLine || m.startLine || 1) - 1);
            const hasCols = (m.startCol !== undefined && m.endCol !== undefined);

            if (!hasCols) {
                ed.session.addMarker(new Range(startRow, 0, endRow, 1), cssClass, 'fullLine', true);
                return;
            }

            // Mehrzeilige Zeichen-Marker pro Zeile aufteilen, damit kein Balken bis zum rechten Rand entsteht
            for (let row = startRow; row <= endRow; row++) {
                const lineLength = ed.session.getLine(row).length;
                const colStart = (row === startRow) ? Math.min(m.startCol, lineLength) : 0;
                const colEnd = (row === endRow) ? Math.min(m.endCol, lineLength) : lineLength;

                if (colEnd > colStart) {
                    ed.session.addMarker(new Range(row, colStart, row, colEnd), cssClass, 'text', true);
                }
            }
        });

        ed.selection.setRange(new Range(0, 0, 0, 0));
    },

    onRun(callback) {
        // Run-Button von WebTigerJython (analog zu stop-button-hover)
        const runBtn = document.querySelector('[data-translate="start-button-hover"]');
        if (runBtn) {
            runBtn.addEventListener('click', callback);
        }
    },

    /* -------------------------------------------------------------------------
     * UI-Injektion: 3 Toolbar-Buttons + Modal-Dialog (wie in v1)
     * ---------------------------------------------------------------------- */
    mountUI(core) {
        const isShared = Boolean(core.config.shareCode && !core.config.returnCode);
        const isReturned = Boolean(core.config.returnCode);

        // Bei einer Antwort Editor wie in v1 schreibgeschützt setzen
        if (isReturned && this.getAceEditor()) {
            this.getAceEditor().setReadOnly(true);
        }

        // Modal-Elemente verdrahten
        const wrapper = document.getElementById('share-wtj');
        const loader = document.getElementById('share-loader');
        const form = wrapper?.querySelector('form');
        const urlBox = document.getElementById('share-wtj-url');
        const copyBtn = document.getElementById('share-wtj-copy');
        const closeBtn = document.getElementById('share-wtj-close');
        const loaderText = document.getElementById('share-loader-text');
        const minDelay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

        const openLoader = (text = 'Share-Code wird erstellt...') => {
            if (loaderText) loaderText.textContent = text;
            form.classList.add('hidden');
            loader.classList.remove('hidden');
            wrapper.classList.remove('hidden');
        };

        const showSuccess = (shareUrl) => {
            window.history.pushState({}, '', shareUrl);
            urlBox.value = shareUrl;
            loader.classList.add('hidden');
            form.classList.remove('hidden', '-fail');
        };

        const showError = (msg) => {
            urlBox.value = msg;
            loader.classList.add('hidden');
            form.classList.remove('hidden');
            form.classList.add('-fail');
        };

        closeBtn?.addEventListener('click', () => wrapper.classList.add('hidden'));
        copyBtn?.addEventListener('click', async (e) => {
            e.preventDefault();
            try {
                await navigator.clipboard.writeText(urlBox.value);
                copyBtn.textContent = 'Kopiert!';
                setTimeout(() => (copyBtn.textContent = 'Kopieren'), 1500);
            } catch {
                urlBox.select();
                document.execCommand('copy');
            }
        });

        // Aktionen für die 3 Buttons
        const buttonsData = [
            {
                id: 'new',
                icon: 'icon-file.svg',
                text: 'neustart',
                mouseover: 'Neustart mit leerem Code',
                active: isShared || isReturned,
                click: () => { window.location.href = this.getBaseUrl() + '/'; }
            },
            {
                id: 'return',
                icon: 'icon-return.svg',
                text: 'Antwort',
                mouseover: 'Erstelle Link mit den markierten Änderungen',
                active: isShared,
                click: async () => {
                    const diffMarkers = core.computeTeacherDiffMarkers(core.config.initialCode, this.getCode());
                    if (diffMarkers.length === 0) {
                        openLoader();
                        showError('Keine Änderungen gefunden');
                        return;
                    }
                    this.applyMarkers(diffMarkers);
                    openLoader('Antwort-Link wird erstellt...');
                    await new Promise((r) => requestAnimationFrame(r));
                    try {
                        const [data] = await Promise.all([core.replyToCode(), minDelay(500)]);
                        showSuccess(`${this.getBaseUrl()}/${data.share_code}/${data.return_code}`);
                    } catch {
                        showError('Fehler! Bitte nochmals versuchen.');
                    }
                }
            },
            {
                id: 'share',
                icon: 'icon-share.svg',
                text: 'Teilen',
                mouseover: 'Erstelle Link zu diesem Code',
                active: true,
                click: async () => {
                    openLoader('Share-Code wird erstellt...');
                    await new Promise((r) => requestAnimationFrame(r));
                    try {
                        const [data] = await Promise.all([core.shareCode(), minDelay(500)]);
                        showSuccess(`${this.getBaseUrl()}/${data.share_code}`);
                    } catch {
                        showError('Fehler! Bitte nochmals versuchen.');
                    }
                }
            }
        ];

        // Buttons direkt nach dem Stop-Button einfügen
        const anchor = document.querySelector('[data-translate="stop-button-hover"]');
        if (!anchor || !anchor.parentNode) return;

        for (const btn of buttonsData) {
            const li = document.createElement('li');
            li.id = `${btn.id}-button-wrapper`;
            li.className = 'button-container-wrapper' + (btn.active ? '' : ' -inactive');

            const container = document.createElement('div');
            container.id = `${btn.id}-button`;
            container.title = btn.mouseover;
            container.className = 'button-container' + (btn.active ? '' : ' -inactive');

            const img = document.createElement('img');
            img.src = `/assets/images/${btn.icon}`;
            img.className = 'img';

            const label = document.createElement('div');
            label.className = 'button-text';
            label.textContent = btn.text;

            container.appendChild(img);
            li.appendChild(container);
            li.appendChild(label);
            li.addEventListener('click', btn.click);

            anchor.parentNode.insertBefore(li, anchor.nextSibling);
        }
    }
};
