<?php

namespace App\Actions;

use App\Models\Post;
use App\Models\User;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Database\Query\Builder;

class ListTimelinePosts
{
    /**
     * Get one page of the posts written by the users the given user follows,
     * newest first, with their authors.
     *
     * @return Collection<int, Post>
     */
    public function handle(User $user, int $page): Collection
    {
        return Post::query()
            ->whereIn('user_id', fn (Builder $follows) => $follows
                ->select('followed_id')
                ->from('follows')
                ->where('follower_id', $user->id))
            ->with('user:id,name,username')
            ->orderByDesc('id')
            ->forPage($page, Post::PER_PAGE)
            ->get();
    }
}
