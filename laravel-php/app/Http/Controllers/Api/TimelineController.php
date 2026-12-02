<?php

namespace App\Http\Controllers\Api;

use App\Actions\ListTimelinePosts;
use App\Http\Controllers\Controller;
use App\Http\Requests\ListPostsRequest;
use App\Http\Resources\PostCollection;
use App\Models\User;

class TimelineController extends Controller
{
    /**
     * List the posts written by the users the given user follows.
     */
    public function __invoke(ListPostsRequest $request, User $user, ListTimelinePosts $listTimelinePosts): PostCollection
    {
        $page = $request->page();

        return new PostCollection($listTimelinePosts->handle($user, $page), $page);
    }
}
