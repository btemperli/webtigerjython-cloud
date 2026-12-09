<?php

namespace App\Model\V2;

use Illuminate\Database\Eloquent\Model;

class ShareV2 extends Model
{
    protected $table = 'v2_shares';

    protected $fillable = [
        'share_code',
        'parent_share_id',
        'blob_id',
        'creator_uuid',
        'editor_type',
        'markers',
        'telemetry',
        'suspicion_level',
    ];

    protected $casts = [
        'markers' => 'array',
        'telemetry' => 'array',
        'suspicion_level' => 'integer',
    ];

    public function blob()
    {
        return $this->belongsTo(CodeBlobV2::class, 'blob_id');
    }

    public function parent()
    {
        return $this->belongsTo(ShareV2::class, 'parent_share_id');
    }

    public function replies()
    {
        return $this->hasMany(ShareV2::class, 'parent_share_id');
    }

    public function visits()
    {
        return $this->hasMany(VisitV2::class, 'share_id');
    }

    public function getUrlAttribute(): string
    {
        if ($this->parent_share_id && $this->parent) {
            return '/' . $this->parent->share_code . '/' . $this->share_code;
        }

        return '/' . $this->share_code;
    }
}
