<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('v2_uuids', function (Blueprint $table) {
            $table->uuid('uuid')->primary();
            $table->string('ip_address', 45)->nullable(); // IPv4 & IPv6
            $table->string('user_agent', 512)->nullable();
            $table->string('screen_res', 32)->nullable(); // z. B. "1920x1080"
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('v2_uuids');
    }
};
