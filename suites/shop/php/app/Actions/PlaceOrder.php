<?php

namespace App\Actions;

use App\Exceptions\InsufficientStockException;
use App\Models\Order;
use App\Models\OrderItem;
use App\Models\Product;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

class PlaceOrder
{
    /**
     * Place an order in one transaction, then read it back as the order resource shows it.
     *
     * The transaction locks the requested products in ascending id order (so two checkouts
     * can never deadlock), rejects unknown products (422) then short stock (409), decrements
     * each product's stock in ascending id order, inserts the order with the total computed
     * from the locked prices, and inserts its items in one statement, in the order sent.
     *
     * @param  list<array{product_id: int, quantity: int}>  $items
     *
     * @throws ValidationException when an item names no product
     * @throws InsufficientStockException when an item asks for more than its product's stock
     */
    public function handle(int $userId, array $items): Order
    {
        $orderId = DB::transaction(function () use ($userId, $items): int {
            $products = Product::query()
                ->whereIn('id', array_column($items, 'product_id'))
                ->orderBy('id')
                ->lockForUpdate()
                ->get()
                ->keyBy('id');

            $this->ensureEveryProductExists($items, $products);
            $this->ensureEveryProductHasStock($items, $products);

            $quantities = array_column($items, 'quantity', 'product_id');

            foreach ($products as $product) {
                $product->decrement('stock', $quantities[$product->id]);
            }

            $order = Order::query()->create([
                'user_id' => $userId,
                'total_cents' => array_sum(array_map(
                    fn (array $item): int => $item['quantity'] * $products[$item['product_id']]->price_cents,
                    $items,
                )),
            ]);

            OrderItem::query()->insert(array_map(fn (array $item): array => [
                'order_id' => $order->id,
                'product_id' => $item['product_id'],
                'quantity' => $item['quantity'],
                'unit_price_cents' => $products[$item['product_id']]->price_cents,
            ], $items));

            return $order->id;
        });

        return Order::query()->findOrFail($orderId)->loadDetails();
    }

    /**
     * Reject the order with a 422 naming every item whose product does not exist.
     *
     * @param  list<array{product_id: int, quantity: int}>  $items
     * @param  Collection<int, Product>  $products  the locked products, keyed by id
     *
     * @throws ValidationException
     */
    private function ensureEveryProductExists(array $items, Collection $products): void
    {
        $errors = [];

        foreach ($items as $index => $item) {
            if (! $products->has($item['product_id'])) {
                $attribute = "items.{$index}.product_id";
                $errors[$attribute] = __('validation.exists', ['attribute' => $attribute]);
            }
        }

        if ($errors !== []) {
            throw ValidationException::withMessages($errors);
        }
    }

    /**
     * Reject the order with a 409 when an item asks for more than its product's stock.
     *
     * @param  list<array{product_id: int, quantity: int}>  $items
     * @param  Collection<int, Product>  $products  the locked products, keyed by id
     *
     * @throws InsufficientStockException
     */
    private function ensureEveryProductHasStock(array $items, Collection $products): void
    {
        foreach ($items as $item) {
            if ($item['quantity'] > $products[$item['product_id']]->stock) {
                throw InsufficientStockException::forProduct($item['product_id']);
            }
        }
    }
}
