<?php

namespace App\Http\Resources;

use App\Models\Order;

class OrderCollection extends PageCollection
{
    /**
     * The resource that this resource collects.
     *
     * @var string
     */
    public $collects = OrderResource::class;

    /**
     * Create a new list envelope for the given page of orders.
     */
    public function __construct(mixed $resource, int $page)
    {
        parent::__construct($resource, $page, Order::PER_PAGE);
    }
}
