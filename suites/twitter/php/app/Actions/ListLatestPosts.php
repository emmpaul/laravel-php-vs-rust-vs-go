<?php

namespace App\Actions;

use App\Models\Post;
use Illuminate\Database\Eloquent\Collection;

class ListLatestPosts
{
    /**
     * Get one page of the latest posts, newest first, with their authors.
     *
     * @return Collection<int, Post>
     */
    public function handle(int $page): Collection
    {
        return Post::query()
            ->with('user:id,name,username')
            ->orderByDesc('id')
            ->forPage($page, Post::PER_PAGE)
            ->get();
    }
}
