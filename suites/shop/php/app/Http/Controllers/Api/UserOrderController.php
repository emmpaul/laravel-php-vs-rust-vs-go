<?php

namespace App\Http\Controllers\Api;

use App\Actions\ListUserOrders;
use App\Http\Controllers\Controller;
use App\Http\Requests\ListPageRequest;
use App\Http\Resources\OrderCollection;
use App\Models\User;

class UserOrderController extends Controller
{
    /**
     * List the orders the given user placed, newest first.
     */
    public function __invoke(ListPageRequest $request, User $user, ListUserOrders $listUserOrders): OrderCollection
    {
        $page = $request->page();

        return new OrderCollection($listUserOrders->handle($user, $page), $page);
    }
}
