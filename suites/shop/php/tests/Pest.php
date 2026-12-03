<?php

use App\Models\Order;
use App\Models\OrderItem;
use App\Models\Product;
use App\Models\User;
use Illuminate\Database\Eloquent\Factories\Sequence;
use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Database\Events\TransactionBeginning;
use Illuminate\Database\Events\TransactionCommitted;
use Illuminate\Database\Events\TransactionRolledBack;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Tests\TestCase;

/*
|--------------------------------------------------------------------------
| Test Case
|--------------------------------------------------------------------------
|
| The closure you provide to your test functions is always bound to a specific PHPUnit test
| case class. By default, that class is "PHPUnit\Framework\TestCase". Of course, you may
| need to change it using the "pest()" function to bind different classes or traits.
|
*/

pest()->extend(TestCase::class)
    ->use(RefreshDatabase::class)
    ->in('Feature');

/*
|--------------------------------------------------------------------------
| Expectations
|--------------------------------------------------------------------------
|
| When you're writing tests, you often need to check that values meet certain conditions. The
| "expect()" function gives you access to a set of "expectations" methods that you can use
| to assert different things. Of course, you may extend the Expectation API at any time.
|
*/

expect()->extend('toBeOne', function () {
    return $this->toBe(1);
});

/*
|--------------------------------------------------------------------------
| Functions
|--------------------------------------------------------------------------
|
| While Pest is very powerful out-of-the-box, you may have some testing code specific to your
| project that you don't want to repeat in every file. Here you can also expose helpers as
| global functions to help you to reduce the number of lines of code in your test files.
|
*/

/**
 * Move the id sequences of the four shop tables past the highest id, so fixtures can use
 * explicit ids and a row inserted afterwards gets a predictable one.
 */
function resetIdSequences(): void
{
    foreach (['users', 'products', 'orders', 'order_items'] as $table) {
        DB::statement(
            "select setval(pg_get_serial_sequence('{$table}', 'id'), coalesce(max(id), 0) + 1, false) from {$table}"
        );
    }
}

/**
 * Record, in order, every statement the default connection runs from now on. A query is
 * recorded as "<verb> <table>" (for example "select users" or "insert order_items") with
 * its SQL and bindings; a transaction boundary as "begin", "commit" or "rollback". The
 * boundaries come from the connection's transaction events, because the query log does
 * not hold BEGIN or COMMIT (and inside RefreshDatabase's transaction they are savepoints).
 *
 * @return ArrayObject<int, array{kind: string, sql: string|null, bindings: array<int, mixed>}>
 */
function recordStatements(): ArrayObject
{
    /** @var ArrayObject<int, array{kind: string, sql: string|null, bindings: array<int, mixed>}> $statements */
    $statements = new ArrayObject;

    DB::listen(function (QueryExecuted $query) use ($statements): void {
        $statements[] = ['kind' => statementKind($query->sql), 'sql' => $query->sql, 'bindings' => $query->bindings];
    });
    Event::listen(TransactionBeginning::class, function () use ($statements): void {
        $statements[] = ['kind' => 'begin', 'sql' => null, 'bindings' => []];
    });
    Event::listen(TransactionCommitted::class, function () use ($statements): void {
        $statements[] = ['kind' => 'commit', 'sql' => null, 'bindings' => []];
    });
    Event::listen(TransactionRolledBack::class, function () use ($statements): void {
        $statements[] = ['kind' => 'rollback', 'sql' => null, 'bindings' => []];
    });

    return $statements;
}

/**
 * The verb and the first table of an SQL statement: `update "products" set ...` gives
 * "update products", `select count(*) as aggregate from "users" ...` gives "select users".
 */
function statementKind(string $sql): string
{
    if (preg_match('/^(select|insert|update|delete)\b(?:.*?\b(?:from|into))?\s+"(\w+)"/is', $sql, $matches) !== 1) {
        return $sql;
    }

    return strtolower($matches[1]).' '.$matches[2];
}

/**
 * The kinds of the recorded statements, in order.
 *
 * @param  ArrayObject<int, array{kind: string, sql: string|null, bindings: array<int, mixed>}>  $statements
 * @return list<string>
 */
function statementKinds(ArrayObject $statements): array
{
    return array_column($statements->getArrayCopy(), 'kind');
}

/**
 * The shop the checkout tests start from, all rows created and updated at 2026-01-01 00:00:00:
 * - users 1 (Alice, alice) and 2 (Bob, bob);
 * - products 1..12 named "Product i", priced 101 * i cents, with 50 in stock each;
 * - product 13 "Limited product", 500 cents, 5 in stock; product 14 "Sold out product", 700 cents, none in stock;
 * - order 1 by Alice (item 1: 1 x product 2 at 202) and order 2 by Bob (item 2: 2 x product 2 at 202).
 */
function createShop(): void
{
    $createdAt = Carbon::parse('2026-01-01 00:00:00');

    User::factory()->create(['id' => 1, 'name' => 'Alice', 'username' => 'alice']);
    User::factory()->create(['id' => 2, 'name' => 'Bob', 'username' => 'bob']);

    Product::factory()
        ->count(12)
        ->state(new Sequence(fn (Sequence $sequence): array => [
            'id' => $sequence->index + 1,
            'name' => 'Product '.($sequence->index + 1),
            'price_cents' => 101 * ($sequence->index + 1),
            'stock' => 50,
        ]))
        ->create(['created_at' => $createdAt, 'updated_at' => $createdAt]);
    Product::factory()->create(['id' => 13, 'name' => 'Limited product', 'price_cents' => 500, 'stock' => 5, 'created_at' => $createdAt, 'updated_at' => $createdAt]);
    Product::factory()->create(['id' => 14, 'name' => 'Sold out product', 'price_cents' => 700, 'stock' => 0, 'created_at' => $createdAt, 'updated_at' => $createdAt]);

    Order::factory()->create(['id' => 1, 'user_id' => 1, 'total_cents' => 202, 'created_at' => '2026-01-01 00:00:01', 'updated_at' => '2026-01-01 00:00:01']);
    Order::factory()->create(['id' => 2, 'user_id' => 2, 'total_cents' => 404, 'created_at' => '2026-01-01 00:00:02', 'updated_at' => '2026-01-01 00:00:02']);
    OrderItem::factory()->create(['id' => 1, 'order_id' => 1, 'product_id' => 2, 'quantity' => 1, 'unit_price_cents' => 202]);
    OrderItem::factory()->create(['id' => 2, 'order_id' => 2, 'product_id' => 2, 'quantity' => 2, 'unit_price_cents' => 202]);

    resetIdSequences();
}

/**
 * Assert that the shop is exactly as createShop() left it: the same orders and items,
 * and every product with its original stock and updated_at.
 */
function expectShopUnchanged(): void
{
    expect(Order::query()->orderBy('id')->pluck('id')->all())->toBe([1, 2])
        ->and(OrderItem::query()->orderBy('id')->pluck('id')->all())->toBe([1, 2])
        ->and(Product::query()->orderBy('id')->pluck('stock', 'id')->all())->toBe([
            1 => 50, 2 => 50, 3 => 50, 4 => 50, 5 => 50, 6 => 50, 7 => 50,
            8 => 50, 9 => 50, 10 => 50, 11 => 50, 12 => 50, 13 => 5, 14 => 0,
        ])
        ->and(Product::query()->where('updated_at', '!=', '2026-01-01 00:00:00')->pluck('id')->all())->toBe([]);
}
