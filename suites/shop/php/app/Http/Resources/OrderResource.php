<?php

namespace App\Http\Resources;

use App\Models\Order;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * @mixin Order
 */
class OrderResource extends JsonResource
{
    /**
     * A single order is returned as the top-level object, without a data wrapper.
     *
     * @var string|null
     */
    public static $wrap = null;

    /**
     * Transform the resource into an array. Expects the user and the items with their
     * products to be loaded.
     *
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'total_cents' => $this->total_cents,
            'created_at' => $this->created_at?->format('Y-m-d\TH:i:s\Z'),
            'user' => new UserResource($this->user),
            'items' => OrderItemResource::collection($this->items),
        ];
    }
}
