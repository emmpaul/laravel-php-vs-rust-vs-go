<?php

namespace App\Actions;

use App\Models\User;
use Illuminate\Support\Facades\DB;

class FollowUser
{
    /**
     * Make the follower follow the given user. Following twice is a no-op, enforced
     * by the database (on conflict do nothing) so concurrent requests cannot collide.
     */
    public function handle(int $followerId, User $followed): void
    {
        DB::table('follows')->insertOrIgnore([
            'follower_id' => $followerId,
            'followed_id' => $followed->id,
        ]);
    }
}
