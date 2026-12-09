const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const esbuild = require('esbuild');

console.log('---------------------------------------');
console.log('Build, minify and version web/assets/');
console.log('---------------------------------------');

if (fs.existsSync('web/assets')) {
    fs.rmSync('web/assets', { recursive: true, force: true });
}

const hash = crypto.createHash('sha256');

/**
 * Kopiert ein Verzeichnis rekursiv und minifiziert .js sowie .css Dateien.
 */
function processDirectory(srcDir, destDir, minifyAssets = false) {
    if (!fs.existsSync(srcDir)) return;
    fs.mkdirSync(destDir, { recursive: true });

    for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
        const srcPath = path.join(srcDir, entry.name);
        const destPath = path.join(destDir, entry.name);

        if (entry.isDirectory()) {
            processDirectory(srcPath, destPath, minifyAssets);
            continue;
        }

        const ext = path.extname(entry.name).toLowerCase();
        const isAlreadyMinified = entry.name.endsWith('.min.js') || entry.name.endsWith('.min.css');

        if (minifyAssets && (ext === '.js' || ext === '.css') && !isAlreadyMinified) {
            const rawCode = fs.readFileSync(srcPath, 'utf8');
            const result = esbuild.transformSync(rawCode, {
                loader: ext === '.js' ? 'js' : 'css',
                minify: true,
                target: 'es2020',
            });

            fs.writeFileSync(destPath, result.code, 'utf8');
            hash.update(result.code);
        } else {
            fs.copyFileSync(srcPath, destPath);
            if (minifyAssets) {
                hash.update(fs.readFileSync(srcPath));
            }
        }
    }
}

// 1. Assets verarbeiten
processDirectory('resources/js', 'web/assets/js', true);
processDirectory('resources/css', 'web/assets/css', true);
processDirectory('resources/wtj', 'web/assets/wtj', false);
processDirectory('resources/images', 'web/assets/images', false);

// 2. Kurzen Content-Hash erzeugen (ändert sich nur bei echten Datei-Änderungen)
const version = hash.digest('hex').slice(0, 8);

// 3. Cache-Busting (?v=...) in den Twig-Templates aktualisieren
const twigFiles = [
    'resources/views/include/wtj-head.twig',
    'resources/views/include/wtj-last.twig',
];

for (const file of twigFiles) {
    if (!fs.existsSync(file)) continue;

    let twig = fs.readFileSync(file, 'utf8');
    twig = twig.replace(
        /(\/assets\/(?:js|css)\/[^"?]+\.(?:js|css))(?:\?v=[a-zA-Z0-9_-]+)?/g,
        `$1?v=${version}`
    );
    fs.writeFileSync(file, twig, 'utf8');
}

console.log(`Fertig! Aktuelle Asset-Version: ?v=${version}`);
