<?php

namespace App\Model\V2;

use Illuminate\Database\Eloquent\Model;

class UuidV2 extends Model
{
    protected $table = 'v2_uuids';
    protected $primaryKey = 'uuid';
    public $incrementing = false;
    protected $keyType = 'string';

    protected $fillable = ['uuid', 'ip_address', 'user_agent', 'screen_res'];
}
