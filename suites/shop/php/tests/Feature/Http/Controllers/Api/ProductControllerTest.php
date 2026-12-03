<?php

use App\Models\Product;
use Illuminate\Database\Eloquent\Factories\Sequence;

/**
 * Products 1..$count: product i is named "Product i", costs 100 + i cents and has
 * 1000 + i in stock. They are inserted in descending id order, so a list that forgets
 * its ORDER BY comes back in that (wrong) order.
 */
function createNumberedProducts(int $count): void
{
    Product::factory()
        ->count($count)
        ->state(new Sequence(fn (Sequence $sequence): array => [
            'id' => $count - $sequence->index,
            'name' => 'Product '.($count - $sequence->index),
            'price_cents' => 100 + $count - $sequence->index,
            'stock' => 1000 + $count - $sequence->index,
        ]))
        ->create();

    resetIdSequences();
}

describe('index', function () {
    it('returns the 20 lowest ids in ascending order on page 1 when page is absent', function () {
        createNumberedProducts(25);

        $response = $this->getJson('/api/products');

        $response->assertOk()
            ->assertJsonPath('page', 1)
            ->assertJsonPath('per_page', 20)
            ->assertJsonPath('data.0', ['id' => 1, 'name' => 'Product 1', 'price_cents' => 101, 'stock' => 1001])
            ->assertJsonPath('data.19', ['id' => 20, 'name' => 'Product 20', 'price_cents' => 120, 'stock' => 1020]);
        expect(array_keys($response->json()))->toBe(['data', 'page', 'per_page'])
            ->and(array_column($response->json('data'), 'id'))
            ->toBe([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20]);
    });

    it('returns the 5 highest ids in ascending order on page 2', function () {
        createNumberedProducts(25);

        $response = $this->getJson('/api/products?page=2');

        $response->assertOk()->assertExactJson([
            'data' => [
                ['id' => 21, 'name' => 'Product 21', 'price_cents' => 121, 'stock' => 1021],
                ['id' => 22, 'name' => 'Product 22', 'price_cents' => 122, 'stock' => 1022],
                ['id' => 23, 'name' => 'Product 23', 'price_cents' => 123, 'stock' => 1023],
                ['id' => 24, 'name' => 'Product 24', 'price_cents' => 124, 'stock' => 1024],
                ['id' => 25, 'name' => 'Product 25', 'price_cents' => 125, 'stock' => 1025],
            ],
            'page' => 2,
            'per_page' => 20,
        ]);
    });

    it('returns 200 with an empty data array and echoes the page beyond the data', function () {
        createNumberedProducts(25);

        $response = $this->getJson('/api/products?page=3');

        $response->assertOk()->assertExactJson(['data' => [], 'page' => 3, 'per_page' => 20]);
    });

    it('accepts the highest allowed page, 10000', function () {
        createNumberedProducts(1);

        $response = $this->getJson('/api/products?page=10000');

        $response->assertOk()->assertExactJson(['data' => [], 'page' => 10000, 'per_page' => 20]);
    });

    it('returns 422 with errors only on page for an invalid page', function (string $page) {
        createNumberedProducts(1);

        $response = $this->getJson('/api/products?page='.$page);

        $response->assertUnprocessable()->assertOnlyJsonValidationErrors(['page']);
        expect(array_keys($response->json()))->toBe(['message', 'errors']);
    })->with([
        'zero' => ['0'],
        'negative' => ['-1'],
        'not a number' => ['abc'],
        'above 10000' => ['10001'],
    ]);
});

describe('show', function () {
    it('returns 200 with the product', function () {
        createNumberedProducts(3);

        $response = $this->getJson('/api/products/2');

        $response->assertOk()
            ->assertHeader('Content-Type', 'application/json')
            ->assertExactJson(['id' => 2, 'name' => 'Product 2', 'price_cents' => 102, 'stock' => 1002]);
    });

    it('returns 404 with a JSON message for an id that names no product', function (string $id) {
        createNumberedProducts(3);

        $response = $this->getJson('/api/products/'.$id);

        $response->assertNotFound()
            ->assertHeader('Content-Type', 'application/json')
            ->assertExactJson(['message' => 'Not found.']);
    })->with([
        'unknown id' => ['999999'],
        'zero' => ['0'],
        'not digits' => ['abc'],
    ]);
});
