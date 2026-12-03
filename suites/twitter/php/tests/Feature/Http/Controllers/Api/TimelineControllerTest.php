<?php

use App\Models\Post;
use App\Models\User;
use Illuminate\Database\Eloquent\Factories\Sequence;

/**
 * Users 1 (A), 2 (B), 3 (C), 4 (D). A follows B and C; D follows A.
 * Posts 1..40: every fourth id goes to A (4, 12, 20, 28, 36) or D (8, 16, 24, 32, 40);
 * the other 30 ids alternate between B and C, 15 each.
 */
function createTimelineFixture(): void
{
    $a = User::factory()->create(['id' => 1, 'name' => 'A', 'username' => 'a']);
    $b = User::factory()->create(['id' => 2, 'name' => 'B', 'username' => 'b']);
    $c = User::factory()->create(['id' => 3, 'name' => 'C', 'username' => 'c']);
    $d = User::factory()->create(['id' => 4, 'name' => 'D', 'username' => 'd']);
    $a->following()->attach([$b->id, $c->id]);
    $d->following()->attach([$a->id]);

    $authors = [];
    $followedTurn = 0;
    foreach (range(1, 40) as $id) {
        if ($id % 4 === 0) {
            $authors[] = $id % 8 === 0 ? $d->id : $a->id;
        } else {
            $authors[] = $followedTurn++ % 2 === 0 ? $b->id : $c->id;
        }
    }

    Post::factory()
        ->count(40)
        ->state(new Sequence(fn (Sequence $sequence): array => [
            'id' => $sequence->index + 1,
            'user_id' => $authors[$sequence->index],
            'body' => 'Post '.($sequence->index + 1),
        ]))
        ->create();
}

it('returns the 20 highest ids written by followed users on page 1', function () {
    createTimelineFixture();

    $response = $this->getJson('/api/users/1/timeline');

    $response->assertOk()
        ->assertJsonPath('page', 1)
        ->assertJsonPath('per_page', 20);
    expect(array_column($response->json('data'), 'id'))
        ->toBe([39, 38, 37, 35, 34, 33, 31, 30, 29, 27, 26, 25, 23, 22, 21, 19, 18, 17, 15, 14]);
});

it('returns the remaining 10 followed posts on page 2 and an empty page 3', function () {
    createTimelineFixture();

    $second = $this->getJson('/api/users/1/timeline?page=2');
    $third = $this->getJson('/api/users/1/timeline?page=3');

    $second->assertOk()->assertJsonPath('page', 2);
    expect(array_column($second->json('data'), 'id'))->toBe([13, 11, 10, 9, 7, 6, 5, 3, 2, 1]);
    $third->assertOk()->assertExactJson(['data' => [], 'page' => 3, 'per_page' => 20]);
});

it('does not include posts by the user or by users they do not follow', function () {
    createTimelineFixture();

    $authorIds = collect([1, 2])
        ->flatMap(fn (int $page) => $this->getJson('/api/users/1/timeline?page='.$page)->json('data'))
        ->pluck('user.id')
        ->unique()
        ->sort()
        ->values()
        ->all();

    expect($authorIds)->toBe([2, 3]);
});

it('returns each timeline item with its author', function () {
    createTimelineFixture();
    Post::query()->whereKey(39)->update(['created_at' => '2026-07-08 09:10:11']);

    $response = $this->getJson('/api/users/1/timeline');

    $response->assertJsonPath('data.0', [
        'id' => 39,
        'body' => 'Post 39',
        'created_at' => '2026-07-08T09:10:11Z',
        'user' => ['id' => 3, 'name' => 'C', 'username' => 'c'],
    ]);
});

it('returns 200 with an empty data array for a user who follows nobody', function () {
    createTimelineFixture();

    $response = $this->getJson('/api/users/2/timeline');

    $response->assertOk()->assertExactJson(['data' => [], 'page' => 1, 'per_page' => 20]);
});

it('returns 404 with a JSON message for a user id that names no user', function (string $url) {
    createTimelineFixture();

    $response = $this->getJson($url);

    $response->assertNotFound()->assertExactJson(['message' => 'Not found.']);
})->with([
    'unknown id' => ['/api/users/999999/timeline'],
    'zero' => ['/api/users/0/timeline'],
    'not digits' => ['/api/users/abc/timeline'],
    'unknown id with an invalid page' => ['/api/users/999999/timeline?page=abc'],
]);

it('returns 422 with errors only on page for an invalid page', function (string $page) {
    createTimelineFixture();

    $response = $this->getJson('/api/users/1/timeline?page='.$page);

    $response->assertUnprocessable()->assertOnlyJsonValidationErrors(['page']);
})->with([
    'zero' => ['0'],
    'negative' => ['-1'],
    'not a number' => ['abc'],
    'above 10000' => ['10001'],
]);
