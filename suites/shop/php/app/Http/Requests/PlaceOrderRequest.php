<?php

namespace App\Http\Requests;

use Illuminate\Contracts\Validation\ValidationRule;
use Illuminate\Foundation\Http\FormRequest;

class PlaceOrderRequest extends FormRequest
{
    /**
     * Get the validation rules that apply to the request.
     *
     * The existence of each product is not a rule: the checkout establishes it with the
     * locking select (PlaceOrder). distinct:strict compares only the product ids that
     * passed integer:strict, so an absent, null or non-integer id is reported once, for
     * its type, and never matches another item (a loose comparison would match null to 0).
     *
     * @return array<string, ValidationRule|array<mixed>|string>
     */
    public function rules(): array
    {
        return [
            'user_id' => ['bail', 'required', 'integer:strict', 'exists:users,id'],
            'items' => ['bail', 'required', 'array', 'list', 'min:1', 'max:10'],
            'items.*.product_id' => ['bail', 'required', 'integer:strict', 'distinct:strict'],
            'items.*.quantity' => ['bail', 'required', 'integer:strict', 'min:1', 'max:10'],
        ];
    }

    /**
     * The validated items in the order they were sent, without any other key the client sent.
     *
     * @return list<array{product_id: int, quantity: int}>
     */
    public function orderItems(): array
    {
        /** @var list<array{product_id: int, quantity: int}> $items */
        $items = $this->validated('items');

        return array_map(fn (array $item): array => [
            'product_id' => $item['product_id'],
            'quantity' => $item['quantity'],
        ], $items);
    }
}
