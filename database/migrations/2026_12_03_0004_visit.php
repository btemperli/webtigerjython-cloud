<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('v2_visits', function (Blueprint $table) {
            $table->id();
            $table->foreignId('share_id')
                ->constrained('v2_shares')
                ->cascadeOnDelete();

            $table->uuid('uuid');
            $table->foreign('uuid')
                ->references('uuid')
                ->on('v2_uuids')
                ->restrictOnDelete();

            $table->boolean('is_creator')->default(false);
            $table->string('ip_address', 45)->nullable();
            $table->string('user_agent', 512)->nullable();
            $table->string('screen_res', 32)->nullable();
            $table->timestamp('created_at')->useCurrent();

            // Entscheidend für schnelles COUNT(DISTINCT uuid) bei 500 Einträgen im Dashboard
            $table->index(['share_id', 'uuid']);
            $table->index(['share_id', 'created_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('v2_visits');
    }
};
