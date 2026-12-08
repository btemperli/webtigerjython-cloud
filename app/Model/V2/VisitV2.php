<?php

namespace App\Model\V2;

use Illuminate\Database\Eloquent\Model;

class VisitV2 extends Model
{
    protected $table = 'v2_visits';
    public $timestamps = false;

    protected $fillable = [
        'share_id',
        'uuid',
        'is_creator',
        'ip_address',
        'user_agent',
        'screen_res',
    ];

    protected $casts = [
        'is_creator' => 'boolean',
        'created_at' => 'datetime',
    ];

    public function share()
    {
        return $this->belongsTo(ShareV2::class, 'share_id');
    }
}
