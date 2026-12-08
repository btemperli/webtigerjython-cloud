<?php

namespace App\Model\V2;

use Illuminate\Database\Eloquent\Model;

class CodeBlobV2 extends Model
{
    protected $table = 'v2_code_blobs';
    public $timestamps = false; // Tabelle hat nur created_at

    protected $fillable = ['exact_hash', 'normalized_hash', 'content', 'char_length'];

    public function shares()
    {
        return $this->hasMany(ShareV2::class, 'blob_id');
    }
}
