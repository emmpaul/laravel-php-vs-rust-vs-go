<?php

namespace App\Http\Controllers\Api;

use App\Actions\PlaceOrder;
use App\Http\Controllers\Controller;
use App\Http\Requests\PlaceOrderRequest;
use App\Http\Resources\OrderResource;
use App\Models\Order;
use Illuminate\Http\JsonResponse;

class OrderController extends Controller
{
    /**
     * Show one order with its user and its items.
     */
    public function show(Order $order): OrderResource
    {
        return new OrderResource($order->loadDetails());
    }

    /**
     * Place an order on behalf of the given user.
     */
    public function store(PlaceOrderRequest $request, PlaceOrder $placeOrder): JsonResponse
    {
        $order = $placeOrder->handle($request->integer('user_id'), $request->orderItems());

        return (new OrderResource($order))->response()->setStatusCode(201);
    }
}
