<?php

use App\Models\Order;
use App\Models\Product;
use Illuminate\Support\Carbon;

/*
 * The checkout transaction (PlaceOrder), driven through POST /api/orders against the shop
 * from createShop(): its exact statement sequence, the stock rules and its atomicity.
 */

describe('statements', function () {
    it('runs the user check, then one transaction that locks, updates, inserts and commits, then the 4 read queries', function () {
        createShop();
        $this->travelTo(Carbon::parse('2026-05-06 07:08:09'));
        $statements = recordStatements();

        $this->postJson('/api/orders', ['user_id' => 2, 'items' => [
            ['product_id' => 3, 'quantity' => 3],
            ['product_id' => 1, 'quantity' => 2],
        ]])->assertCreated();

        expect(statementKinds($statements))->toBe([
            'select users',
            'begin',
            'select products',
            'update products',
            'update products',
            'insert orders',
            'insert order_items',
            'commit',
            'select orders',
            'select users',
            'select order_items',
            'select products',
        ])
            ->and($statements[2]['sql'])->toBe('select * from "products" where "id" in (?, ?) order by "id" asc for update')
            ->and($statements[2]['bindings'])->toBe([3, 1])
            ->and($statements[3]['sql'])->toBe('update "products" set "stock" = "stock" - 2, "updated_at" = ? where "id" = ?')
            ->and($statements[3]['bindings'])->toBe(['2026-05-06 07:08:09', 1])
            ->and($statements[4]['sql'])->toBe('update "products" set "stock" = "stock" - 3, "updated_at" = ? where "id" = ?')
            ->and($statements[4]['bindings'])->toBe(['2026-05-06 07:08:09', 3])
            ->and($statements[5]['sql'])->toEndWith('returning "id"')
            ->and($statements[6]['sql'])->toBe('insert into "order_items" ("order_id", "product_id", "quantity", "unit_price_cents") values (?, ?, ?, ?), (?, ?, ?, ?)');
    });

    it('rolls back after the locking select when the stock is short', function () {
        createShop();
        $statements = recordStatements();

        $this->postJson('/api/orders', ['user_id' => 1, 'items' => [['product_id' => 13, 'quantity' => 6]]])->assertConflict();

        expect(statementKinds($statements))->toBe(['select users', 'begin', 'select products', 'rollback']);
    });

    it('rolls back after the locking select when a product does not exist', function () {
        createShop();
        $statements = recordStatements();

        $this->postJson('/api/orders', ['user_id' => 1, 'items' => [['product_id' => 999999, 'quantity' => 1]]])->assertUnprocessable();

        expect(statementKinds($statements))->toBe(['select users', 'begin', 'select products', 'rollback']);
    });

    it('opens no transaction when validation fails, even with an unknown product in the request', function () {
        createShop();
        $statements = recordStatements();

        $response = $this->postJson('/api/orders', ['user_id' => 1, 'items' => [
            ['product_id' => 1, 'quantity' => 0],
            ['product_id' => 999999, 'quantity' => 1],
        ]]);

        $response->assertUnprocessable()->assertOnlyJsonValidationErrors(['items.0.quantity']);
        expect(statementKinds($statements))->toBe(['select users']);
        expectShopUnchanged();
    });
});

describe('stock', function () {
    it('returns 409 with a message and no errors when a quantity exceeds the stock, and writes nothing', function (int $productId, int $quantity, string $message) {
        createShop();

        $response = $this->postJson('/api/orders', ['user_id' => 1, 'items' => [['product_id' => $productId, 'quantity' => $quantity]]]);

        $response->assertConflict()
            ->assertHeader('Content-Type', 'application/json')
            ->assertExactJson(['message' => $message]);
        expectShopUnchanged();
    })->with([
        'one of a product with no stock' => [14, 1, 'Not enough stock for product 14.'],
        'six of a product with five in stock' => [13, 6, 'Not enough stock for product 13.'],
    ]);

    it('returns 409 and leaves the stock of the item that fits unchanged when another item does not fit', function () {
        createShop();

        $response = $this->postJson('/api/orders', ['user_id' => 1, 'items' => [
            ['product_id' => 2, 'quantity' => 1],
            ['product_id' => 14, 'quantity' => 1],
        ]]);

        $response->assertConflict();
        expect(Product::query()->find(2)->stock)->toBe(50);
        expectShopUnchanged();
    });

    it('sells exactly the remaining stock, leaving 0, then returns 409 for one more', function () {
        createShop();
        Product::factory()->create(['id' => 15, 'name' => 'Last three', 'price_cents' => 300, 'stock' => 3]);

        $first = $this->postJson('/api/orders', ['user_id' => 1, 'items' => [['product_id' => 15, 'quantity' => 3]]]);
        $second = $this->postJson('/api/orders', ['user_id' => 2, 'items' => [['product_id' => 15, 'quantity' => 1]]]);

        $first->assertCreated()->assertJsonPath('id', 3)->assertJsonPath('total_cents', 900);
        $second->assertConflict();
        expect(Product::query()->find(15)->stock)->toBe(0)
            ->and(Order::query()->orderBy('id')->pluck('id')->all())->toBe([1, 2, 3]);
    });

    it('returns 422 on the unknown product, not 409, when the request also lacks stock', function () {
        createShop();

        $response = $this->postJson('/api/orders', ['user_id' => 1, 'items' => [
            ['product_id' => 14, 'quantity' => 1],
            ['product_id' => 999999, 'quantity' => 1],
        ]]);

        $response->assertUnprocessable()->assertOnlyJsonValidationErrors(['items.1.product_id']);
        expectShopUnchanged();
    });
});

describe('atomicity', function () {
    it('keeps none of its writes when it fails after the stock updates', function () {
        createShop();
        Order::created(function (): void {
            throw new RuntimeException('Simulated failure after the stock updates and the order insert.');
        });

        expect(fn () => $this->withoutExceptionHandling()->postJson('/api/orders', ['user_id' => 2, 'items' => [
            ['product_id' => 3, 'quantity' => 3],
            ['product_id' => 1, 'quantity' => 2],
        ]]))->toThrow(RuntimeException::class, 'Simulated failure after the stock updates and the order insert.');

        expectShopUnchanged();
    });
});
