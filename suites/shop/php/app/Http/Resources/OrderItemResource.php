<?php

namespace App\Http\Resources;

use App\Models\OrderItem;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * @mixin OrderItem
 */
class OrderItemResource extends JsonResource
{
    /**
     * Transform the resource into an array.
     *
     * `unit_price_cents` is the price paid; the nested product shows its current price
     * and no stock.
     *
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'quantity' => $this->quantity,
            'unit_price_cents' => $this->unit_price_cents,
            'product' => [
                'id' => $this->product->id,
                'name' => $this->product->name,
                'price_cents' => $this->product->price_cents,
            ],
        ];
    }
}
