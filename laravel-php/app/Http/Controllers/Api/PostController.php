<?php

namespace App\Http\Controllers\Api;

use App\Actions\CreatePost;
use App\Actions\ListLatestPosts;
use App\Http\Controllers\Controller;
use App\Http\Requests\ListPostsRequest;
use App\Http\Requests\StorePostRequest;
use App\Http\Resources\PostCollection;
use App\Http\Resources\PostResource;
use App\Models\Post;
use Illuminate\Http\JsonResponse;

class PostController extends Controller
{
    /**
     * List the latest posts, one page at a time.
     */
    public function index(ListPostsRequest $request, ListLatestPosts $listLatestPosts): PostCollection
    {
        $page = $request->page();

        return new PostCollection($listLatestPosts->handle($page), $page);
    }

    /**
     * Show one post with its author.
     */
    public function show(Post $post): PostResource
    {
        return new PostResource($post->load('user:id,name,username'));
    }

    /**
     * Create a post on behalf of the given user.
     */
    public function store(StorePostRequest $request, CreatePost $createPost): JsonResponse
    {
        $post = $createPost->handle($request->integer('user_id'), $request->string('body')->value());

        return (new PostResource($post))->response()->setStatusCode(201);
    }
}
