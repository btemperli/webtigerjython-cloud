<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('v2_shares', function (Blueprint $table) {
            $table->id();
            $table->char('share_code', 8)->unique();
            $table->foreignId('parent_share_id')
                ->nullable()
                ->constrained('v2_shares')
                ->nullOnDelete();

            $table->foreignId('blob_id')
                ->constrained('v2_code_blobs')
                ->restrictOnDelete();

            $table->uuid('creator_uuid');
            $table->foreign('creator_uuid')
                ->references('uuid')
                ->on('v2_uuids')
                ->restrictOnDelete();

            $table->string('editor_type', 16)->default('wtj')->index(); // 'wtj', 'wtp', etc.
            $table->json('markers')->nullable();   // [{"type": "teacher_diff"|"external_paste", ...}]
            $table->json('telemetry')->nullable(); // {"keystrokes": 120, "runs": 5, "tab_switches": [...]}
            $table->unsignedTinyInteger('suspicion_level')->default(0)->index(); // 0=Grün, 1=Gelb, 2=Rot

            $table->timestamps();

            // Index für schnelles Paging im Admin-Dashboard (neueste zuerst)
            $table->index(['created_at', 'id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('v2_shares');
    }
};
