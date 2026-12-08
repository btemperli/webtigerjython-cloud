<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('v2_code_blobs', function (Blueprint $table) {
            $table->id();
            $table->char('exact_hash', 64)->unique();       // SHA-256 des rohen Codes
            $table->char('normalized_hash', 64)->index();   // SHA-256 ohne Kommentare/Whitespace
            $table->mediumText('content');                  // Roher Code ohne Double-Escaping
            $table->unsignedInteger('char_length');         // Für schnelles Tipp-Verhältnis im Dashboard
            $table->timestamp('created_at')->useCurrent();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('v2_code_blobs');
    }
};
