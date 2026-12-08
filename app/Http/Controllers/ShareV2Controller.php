<?php

namespace App\Http\Controllers;

use App\Model\V2\CodeBlobV2;
use App\Model\V2\ShareV2;
use App\Model\V2\UuidV2;
use App\Model\V2\VisitV2;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class ShareV2Controller extends Controller
{
    // Erlaubte Frontends -> Mapping auf Blade-Views
    private const EDITOR_VIEWS = [
        'wtj' => 'v2/webtigerjython',
        'wtp' => 'v2/webtigerpython',
    ];

    /**
     * Normalisiert Python-Code für die Duplikat-Erkennung:
     * Entfernt einzeilige Kommentare (#...), Leerzeilen und überflüssigen Whitespace.
     */
    private function normalizeCode(string $code): string
    {
        $code = str_replace(["\r\n", "\r"], "\n", $code);
        $lines = explode("\n", $code);
        $cleaned = [];

        foreach ($lines as $line) {
            // Einfache Kommentar-Entfernung (ignoriert # innerhalb von Strings nicht perfekt,
            // reicht aber für Schüler-Duplikate in 99 % der Fälle aus)
            $line = preg_replace('/#.*$/', '', $line);
            $line = preg_replace('/\s+/', '', $line);

            if ($line !== '') {
                $cleaned[] = $line;
            }
        }

        return implode("\n", $cleaned);
    }

    /**
     * Sucht einen bestehenden Code-Blob anhand des exakten Hashs oder erstellt ihn neu.
     */
    private function findOrCreateBlob(string $rawCode): CodeBlobV2
    {
        $exactHash = hash('sha256', $rawCode);
        $normalizedHash = hash('sha256', $this->normalizeCode($rawCode));

        return CodeBlobV2::firstOrCreate(
            ['exact_hash' => $exactHash],
            [
                'normalized_hash' => $normalizedHash,
                'content' => $rawCode,
                'char_length' => mb_strlen($rawCode),
            ]
        );
    }

    /**
     * Generiert einen kryptografisch zufälligen, eindeutigen 8-Zeichen-Code.
     */
    private function generateUniqueShareCode(): string
    {
        // Alphabet ohne leicht verwechselbare Zeichen (0/O, 1/l/I)
        $alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
        $max = strlen($alphabet) - 1;

        do {
            $code = '';
            for ($i = 0; $i < 8; $i++) {
                $code .= $alphabet[random_int(0, $max)];
            }
        } while (ShareV2::where('share_code', $code)->exists());

        return $code;
    }

    /**
     * Berechnet den Verdachts-Indikator (0 = Grün, 1 = Gelb, 2 = Rot).
     */
    private function calculateSuspicionLevel(?array $markers, ?array $telemetry, int $charLength): int
    {
        $level = 0;

        // 1. Externe Pastes prüfen
        $externalPastes = collect($markers ?? [])->where('type', 'external_paste');
        if ($externalPastes->isNotEmpty()) {
            $maxPasteChars = $externalPastes->max('length') ?? 0;
            $level = max($level, $maxPasteChars >= 80 ? 2 : 1);
        }

        // 2. Verhältnis Keystrokes zu Code-Länge prüfen (ab 100 Zeichen relevant)
        $keystrokes = $telemetry['keystrokes'] ?? null;
        if ($charLength >= 100 && is_numeric($keystrokes)) {
            if ($keystrokes < ($charLength * 0.25)) {
                $level = 2; // Extrem wenig getippt für viel Code
            } elseif ($keystrokes < ($charLength * 0.5)) {
                $level = max($level, 1);
            }
        }

        return $level;
    }

    /**
     * Prüft, ob der aktuelle Request über ein gültiges signiertes Admin-Cookie verfügt.
     */
    private function isAdmin(Request $request): bool
    {
        $cookie = $request->cookie('wtj_admin_token');
        $secret = env('ADMIN_LOG_PASSWORD');

        if (!$cookie || !$secret) {
            return false;
        }

        return hash_equals(hash_hmac('sha256', 'admin_session_v2', $secret), $cookie);
    }

    /**
     * Speichert ein neues Programm oder eine Antwort (via parent_share_code).
     */
    public function store(Request $request)
    {
        $this->validate($request, [
            'code' => 'required|string',
            'editor_type' => 'nullable|string|in:wtj,wtp',
            'uuid' => 'nullable|uuid',
            'parent_share_code' => 'nullable|string|size:8',
            'markers' => 'nullable|array',
            'telemetry' => 'nullable|array',
            'screen_res' => 'nullable|string|max:32',
        ]);

        // UUID anlegen oder aktualisieren
        $uuidValue = $request->input('uuid') ?: (string) Str::uuid();
        UuidV2::updateOrCreate(
            ['uuid' => $uuidValue],
            [
                'ip_address' => $request->ip(),
                'user_agent' => substr((string) $request->userAgent(), 0, 512),
                'screen_res' => $request->input('screen_res'),
            ]
        );

        $rawCode = $request->input('code');
        $blob = $this->findOrCreateBlob($rawCode);

        $parentId = null;
        if ($request->filled('parent_share_code')) {
            $parentId = ShareV2::where('share_code', $request->input('parent_share_code'))->value('id');
        }

        $markers = $request->input('markers', []);
        $telemetry = $request->input('telemetry', []);

        $share = ShareV2::create([
            'share_code' => $this->generateUniqueShareCode(),
            'parent_share_id' => $parentId,
            'blob_id' => $blob->id,
            'creator_uuid' => $uuidValue,
            'editor_type' => $request->input('editor_type', 'wtj'),
            'markers' => $markers,
            'telemetry' => $telemetry,
            'suspicion_level' => $this->calculateSuspicionLevel($markers, $telemetry, $blob->char_length),
        ]);

        // Creator-Besuch direkt protokollieren
        VisitV2::create([
            'share_id' => $share->id,
            'uuid' => $uuidValue,
            'is_creator' => true,
            'ip_address' => $request->ip(),
            'user_agent' => substr((string) $request->userAgent(), 0, 512),
            'screen_res' => $request->input('screen_res'),
        ]);

        return response()->json([
            'share_code' => $share->share_code,
            'uuid' => $uuidValue,
        ]);
    }

    /**
     * Lädt ein gespeichertes Programm im passenden Frontend (WTJ oder WTP).
     */
    public function show(Request $request, string $shareCode, ?string $returnCode = null)
    {
        if ($returnCode !== null) {
            $share = ShareV2::with('blob')
                ->where('share_code', $returnCode)
                ->whereHas('parent', fn ($q) => $q->where('share_code', $shareCode))
                ->first();
        } else {
            $share = ShareV2::with('blob')
                ->where('share_code', $shareCode)
                ->whereNull('parent_share_id')
                ->first();
        }

        if (!$share) {
            $displayCode = $returnCode ? "$shareCode/$returnCode" : $shareCode;
            return response('<h1>Code nicht gefunden</h1><p>Der Code <b>' . e($displayCode) . '</b> existiert nicht.</p>', 404);
        }

        $isAdmin = $this->isAdmin($request);

        $visibleMarkers = collect($share->markers ?? [])
            ->filter(fn ($m) => $isAdmin || (($m['type'] ?? '') === 'teacher_diff'))
            ->values()
            ->all();

        $viewName = self::EDITOR_VIEWS[$share->editor_type] ?? self::EDITOR_VIEWS['wtj'];

        return view($viewName, [
            'share_code' => $shareCode,
            'return_code' => $returnCode,
            'is_return' => $returnCode !== null,
            'editor_type' => $share->editor_type,
            'code' => $share->blob->content,
            'markers' => $visibleMarkers,
            'is_admin' => $isAdmin,
            'telemetry' => $isAdmin ? $share->telemetry : null,
            'visits' => $isAdmin ? $share->visits()->orderBy('created_at')->get() : null,
        ]);
    }

    /**
     * Protokolliert einen Besuch vom Frontend (nachdem die UUID aus localStorage/Cookie geladen wurde).
     */
    public function recordVisit(Request $request)
    {
        $this->validate($request, [
            'share_code' => 'required|string|size:8',
            'uuid' => 'nullable|uuid',
            'screen_res' => 'nullable|string|max:32',
        ]);

        $share = ShareV2::where('share_code', $request->input('share_code'))->firstOrFail();
        $uuidValue = $request->input('uuid') ?: (string) Str::uuid();

        UuidV2::updateOrCreate(
            ['uuid' => $uuidValue],
            [
                'ip_address' => $request->ip(),
                'user_agent' => substr((string) $request->userAgent(), 0, 512),
                'screen_res' => $request->input('screen_res'),
            ]
        );

        VisitV2::create([
            'share_id' => $share->id,
            'uuid' => $uuidValue,
            'is_creator' => ($share->creator_uuid === $uuidValue),
            'ip_address' => $request->ip(),
            'user_agent' => substr((string) $request->userAgent(), 0, 512),
            'screen_res' => $request->input('screen_res'),
        ]);

        return response()->json(['uuid' => $uuidValue]);
    }

    /**
     * Admin-Dashboard: Letzte 500 Programme inkl. eindeutiger Besucher und Duplikat-Zähler.
     */
    public function adminDashboard(Request $request)
    {
        if (!$this->isAdmin($request)) {
            return response('Zugriff verweigert.', 403);
        }

        $shares = ShareV2::query()
            ->select('v2_shares.*')
            ->with(['blob:id,normalized_hash,char_length'])
            // Anzahl eindeutiger Browser-UUIDs (nutzt Index share_id + uuid)
            ->withCount([
                'visits as total_visits_count',
                'visits as unique_visitors_count' => function ($query) {
                    $query->select(DB::raw('COUNT(DISTINCT uuid)'));
                },
            ])
            // Anzahl anderer Ersteller mit exakt demselben Code-Blob
            ->selectSub(function ($query) {
                $query->from('v2_shares as s2')
                    ->selectRaw('COUNT(DISTINCT s2.creator_uuid)')
                    ->whereColumn('s2.blob_id', 'v2_shares.blob_id')
                    ->whereColumn('s2.creator_uuid', '!=', 'v2_shares.creator_uuid');
            }, 'other_creators_exact_count')
            ->orderByDesc('v2_shares.created_at')
            ->paginate(500);

        return view('v2/admin', [
            'shares' => $shares,
        ]);
    }
}
