<?php

namespace App\Actions;

use App\Models\Order;
use App\Models\User;
use Illuminate\Database\Eloquent\Collection;

class ListUserOrders
{
    /**
     * Get one page of the user's orders, newest (highest id) first, with their items and
     * products. Each order's user is set to the given user (chaperone), not queried again.
     *
     * @return Collection<int, Order>
     */
    public function handle(User $user, int $page): Collection
    {
        return $user->orders()
            ->chaperone()
            ->with('items.product')
            ->orderByDesc('id')
            ->forPage($page, Order::PER_PAGE)
            ->get();
    }
}
