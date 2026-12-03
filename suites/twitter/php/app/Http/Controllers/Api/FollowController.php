<?php

namespace App\Http\Controllers\Api;

use App\Actions\FollowUser;
use App\Http\Controllers\Controller;
use App\Http\Requests\FollowUserRequest;
use App\Models\User;
use Illuminate\Http\Response;

class FollowController extends Controller
{
    /**
     * Make the follower in the body follow the user in the path.
     */
    public function __invoke(FollowUserRequest $request, User $user, FollowUser $followUser): Response
    {
        $followUser->handle($request->integer('follower_id'), $user);

        return response()->noContent();
    }
}
