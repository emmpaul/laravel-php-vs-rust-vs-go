<?php

namespace App\Actions;

use App\Models\Post;

class CreatePost
{
    /**
     * Store a post for the given user and return it with its author.
     */
    public function handle(int $userId, string $body): Post
    {
        $post = Post::query()->create([
            'user_id' => $userId,
            'body' => $body,
        ]);

        return $post->load('user:id,name,username');
    }
}
