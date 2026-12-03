<?php

use App\Models\Order;
use App\Models\OrderItem;
use App\Models\Product;
use App\Models\User;
use Illuminate\Support\Carbon;
use Illuminate\Testing\TestResponse;

/**
 * Users 1 (Alice) and 2 (Bob); products 1 Mug (100 cents), 2 Pen (200), 3 Lamp (350, it cost
 * 300 when ordered); order 7 by Alice, created 2026-03-04 05:06:07, with items 10 (2 x Lamp),
 * 11 (1 x Mug) and 12 (3 x Pen); order 8 by Bob with item 13 (1 x Mug). The items of order 7
 * are inserted in the order 12, 10, 11, and their item ids do not follow their product ids,
 * so neither the physical row order nor the product order matches the item id order.
 */
function createOrderWithShuffledItems(): void
{
    User::factory()->create(['id' => 1, 'name' => 'Alice', 'username' => 'alice']);
    User::factory()->create(['id' => 2, 'name' => 'Bob', 'username' => 'bob']);
    Product::factory()->create(['id' => 1, 'name' => 'Mug', 'price_cents' => 100, 'stock' => 10]);
    Product::factory()->create(['id' => 2, 'name' => 'Pen', 'price_cents' => 200, 'stock' => 20]);
    Product::factory()->create(['id' => 3, 'name' => 'Lamp', 'price_cents' => 350, 'stock' => 30]);
    Order::factory()->create(['id' => 7, 'user_id' => 1, 'total_cents' => 1300, 'created_at' => '2026-03-04 05:06:07', 'updated_at' => '2026-03-04 05:06:07']);
    Order::factory()->create(['id' => 8, 'user_id' => 2, 'total_cents' => 100, 'created_at' => '2026-03-04 05:06:08', 'updated_at' => '2026-03-04 05:06:08']);
    OrderItem::factory()->create(['id' => 12, 'order_id' => 7, 'product_id' => 2, 'quantity' => 3, 'unit_price_cents' => 200]);
    OrderItem::factory()->create(['id' => 10, 'order_id' => 7, 'product_id' => 3, 'quantity' => 2, 'unit_price_cents' => 300]);
    OrderItem::factory()->create(['id' => 11, 'order_id' => 7, 'product_id' => 1, 'quantity' => 1, 'unit_price_cents' => 100]);
    OrderItem::factory()->create(['id' => 13, 'order_id' => 8, 'product_id' => 1, 'quantity' => 1, 'unit_price_cents' => 100]);

    resetIdSequences();
}

/**
 * A request body sent as JSON exactly as given (not re-encoded from a PHP array).
 */
function postOrderJson(string $body): TestResponse
{
    return test()->call('POST', '/api/orders', server: [
        'CONTENT_TYPE' => 'application/json',
        'HTTP_ACCEPT' => 'application/json',
    ], content: $body);
}

describe('show', function () {
    it('returns 200 with the order, its user, and its items in ascending item id order with their products', function () {
        createOrderWithShuffledItems();

        $response = $this->getJson('/api/orders/7');

        $response->assertOk()
            ->assertHeader('Content-Type', 'application/json')
            ->assertExactJson([
                'id' => 7,
                'total_cents' => 1300,
                'created_at' => '2026-03-04T05:06:07Z',
                'user' => ['id' => 1, 'name' => 'Alice', 'username' => 'alice'],
                'items' => [
                    ['id' => 10, 'quantity' => 2, 'unit_price_cents' => 300, 'product' => ['id' => 3, 'name' => 'Lamp', 'price_cents' => 350]],
                    ['id' => 11, 'quantity' => 1, 'unit_price_cents' => 100, 'product' => ['id' => 1, 'name' => 'Mug', 'price_cents' => 100]],
                    ['id' => 12, 'quantity' => 3, 'unit_price_cents' => 200, 'product' => ['id' => 2, 'name' => 'Pen', 'price_cents' => 200]],
                ],
            ]);
        expect(array_column($response->json('items'), 'id'))->toBe([10, 11, 12]);
    });

    it('runs exactly 4 queries: the order, its user, its items in id order, their products', function () {
        createOrderWithShuffledItems();
        $statements = recordStatements();

        $this->getJson('/api/orders/7')->assertOk();

        expect(statementKinds($statements))->toBe(['select orders', 'select users', 'select order_items', 'select products'])
            ->and($statements[2]['sql'])->toEndWith('order by "id" asc');
    });

    it('returns 404 with a JSON message for an id that names no order', function (string $id) {
        createOrderWithShuffledItems();

        $response = $this->getJson('/api/orders/'.$id);

        $response->assertNotFound()
            ->assertHeader('Content-Type', 'application/json')
            ->assertExactJson(['message' => 'Not found.']);
    })->with([
        'unknown id' => ['999999'],
        'zero' => ['0'],
        'not digits' => ['abc'],
    ]);
});

describe('store', function () {
    it('returns 201 with the order built from the database, items in the order sent, readable afterwards', function () {
        createShop();
        $this->travelTo(Carbon::parse('2026-05-06 07:08:09.654321'));
        $expected = [
            'id' => 3,
            'total_cents' => 1111,
            'created_at' => '2026-05-06T07:08:09Z',
            'user' => ['id' => 2, 'name' => 'Bob', 'username' => 'bob'],
            'items' => [
                ['id' => 3, 'quantity' => 3, 'unit_price_cents' => 303, 'product' => ['id' => 3, 'name' => 'Product 3', 'price_cents' => 303]],
                ['id' => 4, 'quantity' => 2, 'unit_price_cents' => 101, 'product' => ['id' => 1, 'name' => 'Product 1', 'price_cents' => 101]],
            ],
        ];

        $response = $this->postJson('/api/orders', ['user_id' => 2, 'items' => [
            ['product_id' => 3, 'quantity' => 3],
            ['product_id' => 1, 'quantity' => 2],
        ]]);

        $response->assertCreated()
            ->assertHeader('Content-Type', 'application/json')
            ->assertExactJson($expected);
        $this->assertDatabaseHas('orders', ['id' => 3, 'user_id' => 2, 'total_cents' => 1111, 'created_at' => '2026-05-06 07:08:09', 'updated_at' => '2026-05-06 07:08:09']);
        expect(OrderItem::query()->where('order_id', 3)->orderBy('id')->get(['id', 'product_id', 'quantity', 'unit_price_cents'])->toArray())->toBe([
            ['id' => 3, 'product_id' => 3, 'quantity' => 3, 'unit_price_cents' => 303],
            ['id' => 4, 'product_id' => 1, 'quantity' => 2, 'unit_price_cents' => 101],
        ]);
        $this->getJson('/api/orders/3')->assertOk()->assertExactJson($expected);
        $this->getJson('/api/users/2/orders')->assertOk()->assertJsonPath('data.0', $expected);
    });

    it('lowers the stock of each ordered product by its quantity and touches no other product', function () {
        createShop();
        $this->travelTo(Carbon::parse('2026-05-06 07:08:09'));

        $response = $this->postJson('/api/orders', ['user_id' => 2, 'items' => [
            ['product_id' => 3, 'quantity' => 3],
            ['product_id' => 1, 'quantity' => 2],
        ]]);

        $response->assertCreated();
        expect(Product::query()->orderBy('id')->pluck('stock', 'id')->all())->toBe([
            1 => 48, 2 => 50, 3 => 47, 4 => 50, 5 => 50, 6 => 50, 7 => 50,
            8 => 50, 9 => 50, 10 => 50, 11 => 50, 12 => 50, 13 => 5, 14 => 0,
        ])
            ->and(Product::query()->where('updated_at', '2026-05-06 07:08:09')->orderBy('id')->pluck('id')->all())->toBe([1, 3]);
        $this->getJson('/api/products/2')->assertOk()->assertJsonPath('stock', 50);
    });

    it('returns 422 with errors only on user_id for an invalid user_id and writes nothing', function (array $payload) {
        createShop();

        $response = $this->postJson('/api/orders', $payload);

        $response->assertUnprocessable()->assertOnlyJsonValidationErrors(['user_id']);
        expect(array_keys($response->json()))->toBe(['message', 'errors']);
        expectShopUnchanged();
    })->with([
        'absent' => [['items' => [['product_id' => 1, 'quantity' => 1]]]],
        'null' => [['user_id' => null, 'items' => [['product_id' => 1, 'quantity' => 1]]]],
        'a string' => [['user_id' => 'abc', 'items' => [['product_id' => 1, 'quantity' => 1]]]],
        'naming no user' => [['user_id' => 999999, 'items' => [['product_id' => 1, 'quantity' => 1]]]],
    ]);

    it('returns 422 with errors only on items for an invalid items and writes nothing', function (array $payload) {
        createShop();

        $response = $this->postJson('/api/orders', $payload);

        $response->assertUnprocessable()->assertOnlyJsonValidationErrors(['items']);
        expectShopUnchanged();
    })->with([
        'absent' => [['user_id' => 1]],
        'null' => [['user_id' => 1, 'items' => null]],
        'empty' => [['user_id' => 1, 'items' => []]],
        'a string' => [['user_id' => 1, 'items' => 'abc']],
        '11 valid items' => [['user_id' => 1, 'items' => [
            ['product_id' => 1, 'quantity' => 1], ['product_id' => 2, 'quantity' => 1], ['product_id' => 3, 'quantity' => 1],
            ['product_id' => 4, 'quantity' => 1], ['product_id' => 5, 'quantity' => 1], ['product_id' => 6, 'quantity' => 1],
            ['product_id' => 7, 'quantity' => 1], ['product_id' => 8, 'quantity' => 1], ['product_id' => 9, 'quantity' => 1],
            ['product_id' => 10, 'quantity' => 1], ['product_id' => 11, 'quantity' => 1],
        ]]],
    ]);

    it('accepts exactly 10 items', function () {
        createShop();

        $response = $this->postJson('/api/orders', ['user_id' => 1, 'items' => [
            ['product_id' => 1, 'quantity' => 1], ['product_id' => 2, 'quantity' => 1], ['product_id' => 3, 'quantity' => 1],
            ['product_id' => 4, 'quantity' => 1], ['product_id' => 5, 'quantity' => 1], ['product_id' => 6, 'quantity' => 1],
            ['product_id' => 7, 'quantity' => 1], ['product_id' => 8, 'quantity' => 1], ['product_id' => 9, 'quantity' => 1],
            ['product_id' => 10, 'quantity' => 1],
        ]]);

        $response->assertCreated()
            ->assertJsonPath('id', 3)
            ->assertJsonPath('total_cents', 5555);
        expect(array_column($response->json('items'), 'id'))->toBe([3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
            ->and(Product::query()->orderBy('id')->pluck('stock', 'id')->all())->toBe([
                1 => 49, 2 => 49, 3 => 49, 4 => 49, 5 => 49, 6 => 49, 7 => 49,
                8 => 49, 9 => 49, 10 => 49, 11 => 50, 12 => 50, 13 => 5, 14 => 0,
            ]);
    });

    it('returns 422 with errors only on items.0.quantity for an invalid quantity and writes nothing', function (array $badItem) {
        createShop();

        $response = $this->postJson('/api/orders', ['user_id' => 1, 'items' => [
            $badItem,
            ['product_id' => 2, 'quantity' => 1],
        ]]);

        $response->assertUnprocessable()->assertOnlyJsonValidationErrors(['items.0.quantity']);
        expectShopUnchanged();
    })->with([
        'absent' => [['product_id' => 1]],
        'null' => [['product_id' => 1, 'quantity' => null]],
        'a string' => [['product_id' => 1, 'quantity' => 'abc']],
        'zero' => [['product_id' => 1, 'quantity' => 0]],
        'negative' => [['product_id' => 1, 'quantity' => -1]],
        'above 10' => [['product_id' => 1, 'quantity' => 11]],
    ]);

    it('accepts a quantity of exactly 10', function () {
        createShop();

        $response = $this->postJson('/api/orders', ['user_id' => 1, 'items' => [['product_id' => 5, 'quantity' => 10]]]);

        $response->assertCreated()
            ->assertJsonPath('total_cents', 5050)
            ->assertJsonPath('items.0.quantity', 10);
        expect(Product::query()->find(5)->stock)->toBe(40);
    });

    it('returns 422 with errors only on items.1.product_id for an invalid product_id and writes nothing', function (array $badItem) {
        createShop();

        $response = $this->postJson('/api/orders', ['user_id' => 1, 'items' => [
            ['product_id' => 2, 'quantity' => 1],
            $badItem,
        ]]);

        $response->assertUnprocessable()->assertOnlyJsonValidationErrors(['items.1.product_id']);
        expectShopUnchanged();
    })->with([
        'absent' => [['quantity' => 1]],
        'null' => [['product_id' => null, 'quantity' => 1]],
        'a string' => [['product_id' => 'abc', 'quantity' => 1]],
    ]);

    it('returns 422 on every item that shares a product_id and writes nothing', function () {
        createShop();

        $response = $this->postJson('/api/orders', ['user_id' => 1, 'items' => [
            ['product_id' => 3, 'quantity' => 1],
            ['product_id' => 4, 'quantity' => 1],
            ['product_id' => 3, 'quantity' => 2],
        ]]);

        $response->assertUnprocessable()->assertOnlyJsonValidationErrors(['items.0.product_id', 'items.2.product_id']);
        expectShopUnchanged();
    });

    it('reports a null product_id once, for its type, without matching a product_id of 0', function () {
        createShop();

        $response = $this->postJson('/api/orders', ['user_id' => 1, 'items' => [
            ['product_id' => 0, 'quantity' => 1],
            ['product_id' => null, 'quantity' => 1],
        ]]);

        $response->assertUnprocessable()->assertOnlyJsonValidationErrors(['items.1.product_id']);
        expectShopUnchanged();
    });

    it('returns 422 with errors only on items.1.product_id for an item naming no product and writes nothing', function () {
        createShop();

        $response = $this->postJson('/api/orders', ['user_id' => 1, 'items' => [
            ['product_id' => 2, 'quantity' => 1],
            ['product_id' => 999999, 'quantity' => 1],
        ]]);

        $response->assertUnprocessable()
            ->assertOnlyJsonValidationErrors(['items.1.product_id'])
            ->assertJsonPath('errors', ['items.1.product_id' => ['The selected items.1.product_id is invalid.']]);
        expectShopUnchanged();
    });

    it('returns 422 on every item naming no product, not only the first', function () {
        createShop();

        $response = $this->postJson('/api/orders', ['user_id' => 1, 'items' => [
            ['product_id' => 999998, 'quantity' => 1],
            ['product_id' => 2, 'quantity' => 1],
            ['product_id' => 999999, 'quantity' => 1],
        ]]);

        $response->assertUnprocessable()->assertOnlyJsonValidationErrors(['items.0.product_id', 'items.2.product_id']);
        expectShopUnchanged();
    });

    it('returns 422 with errors on exactly user_id and items for an empty object', function () {
        createShop();

        $response = postOrderJson('{}');

        $response->assertUnprocessable()->assertOnlyJsonValidationErrors(['user_id', 'items']);
        expectShopUnchanged();
    });

    it('ignores the id, total_cents and unit_price_cents sent by the client', function () {
        createShop();
        $this->travelTo(Carbon::parse('2026-05-06 07:08:09'));

        $response = postOrderJson('{"id": 99, "user_id": 1, "total_cents": 1, "items": [{"product_id": 4, "quantity": 2, "unit_price_cents": 1}]}');

        $response->assertCreated()->assertExactJson([
            'id' => 3,
            'total_cents' => 808,
            'created_at' => '2026-05-06T07:08:09Z',
            'user' => ['id' => 1, 'name' => 'Alice', 'username' => 'alice'],
            'items' => [
                ['id' => 3, 'quantity' => 2, 'unit_price_cents' => 404, 'product' => ['id' => 4, 'name' => 'Product 4', 'price_cents' => 404]],
            ],
        ]);
        $this->assertDatabaseMissing('orders', ['id' => 99]);
        $this->assertDatabaseHas('order_items', ['id' => 3, 'order_id' => 3, 'product_id' => 4, 'quantity' => 2, 'unit_price_cents' => 404]);
    });
});
