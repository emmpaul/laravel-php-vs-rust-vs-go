<?php

use App\Models\Order;
use App\Models\OrderItem;
use App\Models\Product;
use App\Models\User;
use Illuminate\Database\Eloquent\Factories\Sequence;
use Illuminate\Support\Carbon;

/**
 * Users 1 (Alice), 2 (Bob) and 3 (Carol, no orders); products 1 Mug (100 cents) and 2 Pen
 * (200 cents); orders 1..50, odd ids by Alice (25 orders), even ids by Bob, inserted in
 * ascending id order. Order i was created at 2026-03-04 05:06:00 plus i seconds and has
 * item i: (i % 3) + 1 x Mug at 90 cents, total (i % 3 + 1) * 90. Order 1 also has item 51:
 * 1 x Pen at 200 cents, so its total is 380.
 */
function createOrdersOfTwoUsers(): void
{
    User::factory()->create(['id' => 1, 'name' => 'Alice', 'username' => 'alice']);
    User::factory()->create(['id' => 2, 'name' => 'Bob', 'username' => 'bob']);
    User::factory()->create(['id' => 3, 'name' => 'Carol', 'username' => 'carol']);
    Product::factory()->create(['id' => 1, 'name' => 'Mug', 'price_cents' => 100, 'stock' => 10]);
    Product::factory()->create(['id' => 2, 'name' => 'Pen', 'price_cents' => 200, 'stock' => 20]);

    Order::factory()
        ->count(50)
        ->state(new Sequence(fn (Sequence $sequence): array => [
            'id' => $sequence->index + 1,
            'user_id' => $sequence->index % 2 === 0 ? 1 : 2,
            'total_cents' => (($sequence->index + 1) % 3 + 1) * 90 + ($sequence->index === 0 ? 200 : 0),
            'created_at' => Carbon::parse('2026-03-04 05:06:00')->addSeconds($sequence->index + 1),
            'updated_at' => Carbon::parse('2026-03-04 05:06:00')->addSeconds($sequence->index + 1),
        ]))
        ->create();
    OrderItem::factory()
        ->count(50)
        ->state(new Sequence(fn (Sequence $sequence): array => [
            'id' => $sequence->index + 1,
            'order_id' => $sequence->index + 1,
            'product_id' => 1,
            'quantity' => ($sequence->index + 1) % 3 + 1,
            'unit_price_cents' => 90,
        ]))
        ->create();
    OrderItem::factory()->create(['id' => 51, 'order_id' => 1, 'product_id' => 2, 'quantity' => 1, 'unit_price_cents' => 200]);

    resetIdSequences();
}

it('returns the 20 highest order ids of the user in descending order on page 1 when page is absent', function () {
    createOrdersOfTwoUsers();

    $response = $this->getJson('/api/users/1/orders');

    $response->assertOk()
        ->assertJsonPath('page', 1)
        ->assertJsonPath('per_page', 20);
    expect(array_keys($response->json()))->toBe(['data', 'page', 'per_page'])
        ->and(array_column($response->json('data'), 'id'))
        ->toBe([49, 47, 45, 43, 41, 39, 37, 35, 33, 31, 29, 27, 25, 23, 21, 19, 17, 15, 13, 11]);
});

it('returns the remaining 5 orders of the user as full order resources on page 2', function () {
    createOrdersOfTwoUsers();
    $alice = ['id' => 1, 'name' => 'Alice', 'username' => 'alice'];
    $mug = ['id' => 1, 'name' => 'Mug', 'price_cents' => 100];

    $response = $this->getJson('/api/users/1/orders?page=2');

    $response->assertOk()->assertExactJson([
        'data' => [
            ['id' => 9, 'total_cents' => 90, 'created_at' => '2026-03-04T05:06:09Z', 'user' => $alice, 'items' => [
                ['id' => 9, 'quantity' => 1, 'unit_price_cents' => 90, 'product' => $mug],
            ]],
            ['id' => 7, 'total_cents' => 180, 'created_at' => '2026-03-04T05:06:07Z', 'user' => $alice, 'items' => [
                ['id' => 7, 'quantity' => 2, 'unit_price_cents' => 90, 'product' => $mug],
            ]],
            ['id' => 5, 'total_cents' => 270, 'created_at' => '2026-03-04T05:06:05Z', 'user' => $alice, 'items' => [
                ['id' => 5, 'quantity' => 3, 'unit_price_cents' => 90, 'product' => $mug],
            ]],
            ['id' => 3, 'total_cents' => 90, 'created_at' => '2026-03-04T05:06:03Z', 'user' => $alice, 'items' => [
                ['id' => 3, 'quantity' => 1, 'unit_price_cents' => 90, 'product' => $mug],
            ]],
            ['id' => 1, 'total_cents' => 380, 'created_at' => '2026-03-04T05:06:01Z', 'user' => $alice, 'items' => [
                ['id' => 1, 'quantity' => 2, 'unit_price_cents' => 90, 'product' => $mug],
                ['id' => 51, 'quantity' => 1, 'unit_price_cents' => 200, 'product' => ['id' => 2, 'name' => 'Pen', 'price_cents' => 200]],
            ]],
        ],
        'page' => 2,
        'per_page' => 20,
    ]);
});

it('returns 200 with an empty data array and echoes the page beyond the user\'s orders', function () {
    createOrdersOfTwoUsers();

    $response = $this->getJson('/api/users/1/orders?page=3');

    $response->assertOk()->assertExactJson(['data' => [], 'page' => 3, 'per_page' => 20]);
});

it('runs exactly 4 queries: the user, the page of orders, their items, their products', function () {
    createOrdersOfTwoUsers();
    $statements = recordStatements();

    $this->getJson('/api/users/1/orders')->assertOk();

    expect(statementKinds($statements))->toBe(['select users', 'select orders', 'select order_items', 'select products'])
        ->and($statements[2]['sql'])->toEndWith('order by "id" asc');
});

it('returns 200 with an empty data array for a user with no orders', function () {
    createOrdersOfTwoUsers();

    $response = $this->getJson('/api/users/3/orders');

    $response->assertOk()->assertExactJson(['data' => [], 'page' => 1, 'per_page' => 20]);
});

it('returns 404 with a JSON message for a user that does not exist, before validating page', function (string $path) {
    createOrdersOfTwoUsers();

    $response = $this->getJson($path);

    $response->assertNotFound()
        ->assertHeader('Content-Type', 'application/json')
        ->assertExactJson(['message' => 'Not found.']);
})->with([
    'unknown id' => ['/api/users/999999/orders'],
    'not digits' => ['/api/users/abc/orders'],
    'unknown id with an invalid page' => ['/api/users/999999/orders?page=abc'],
]);

it('returns 422 with errors only on page for an invalid page', function (string $page) {
    createOrdersOfTwoUsers();

    $response = $this->getJson('/api/users/1/orders?page='.$page);

    $response->assertUnprocessable()->assertOnlyJsonValidationErrors(['page']);
    expect(array_keys($response->json()))->toBe(['message', 'errors']);
})->with([
    'zero' => ['0'],
    'negative' => ['-1'],
    'not a number' => ['abc'],
    'above 10000' => ['10001'],
]);
