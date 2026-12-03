<?php

use App\Models\Post;
use App\Models\User;
use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Support\Facades\DB;

/**
 * Users 1 (follower) and 2 (target); posts 1 and 2 are by user 2.
 */
function createFollowFixture(): void
{
    User::factory()->create(['id' => 1, 'name' => 'Follower', 'username' => 'follower']);
    $target = User::factory()->create(['id' => 2, 'name' => 'Target', 'username' => 'target']);
    Post::factory()->for($target)->create(['id' => 1, 'body' => 'First']);
    Post::factory()->for($target)->create(['id' => 2, 'body' => 'Second']);
}

it('returns 204 with an empty body and puts the followed user posts in the timeline', function () {
    createFollowFixture();

    $response = $this->postJson('/api/users/2/follow', ['follower_id' => 1]);

    $response->assertNoContent();
    expect($response->getContent())->toBe('');
    $this->assertDatabaseHas('follows', ['follower_id' => 1, 'followed_id' => 2]);
    expect(array_column($this->getJson('/api/users/1/timeline')->json('data'), 'id'))->toBe([2, 1]);
});

it('returns 204 again for a repeated follow and keeps exactly one row', function () {
    createFollowFixture();

    $first = $this->postJson('/api/users/2/follow', ['follower_id' => 1]);
    $second = $this->postJson('/api/users/2/follow', ['follower_id' => 1]);

    $first->assertNoContent();
    $second->assertNoContent();
    $this->assertDatabaseCount('follows', 1);
});

it('inserts the follow with on conflict do nothing so concurrent duplicates cannot fail', function () {
    createFollowFixture();
    $statements = [];
    DB::listen(function (QueryExecuted $query) use (&$statements) {
        $statements[] = $query->sql;
    });

    $this->postJson('/api/users/2/follow', ['follower_id' => 1])->assertNoContent();

    $inserts = array_values(array_filter($statements, fn (string $sql) => str_starts_with($sql, 'insert')));
    expect($inserts)->toBe(['insert into "follows" ("follower_id", "followed_id") values (?, ?) on conflict do nothing']);
});

it('returns 404 for a target that names no user, even when follower_id is invalid', function (string $url, array $payload) {
    createFollowFixture();

    $response = $this->postJson($url, $payload);

    $response->assertNotFound()->assertExactJson(['message' => 'Not found.']);
    $this->assertDatabaseCount('follows', 0);
})->with([
    'unknown id, valid follower' => ['/api/users/999999/follow', ['follower_id' => 1]],
    'unknown id, follower absent' => ['/api/users/999999/follow', []],
    'unknown id, follower a string' => ['/api/users/999999/follow', ['follower_id' => 'abc']],
    'zero' => ['/api/users/0/follow', ['follower_id' => 1]],
    'not digits' => ['/api/users/abc/follow', ['follower_id' => 1]],
]);

it('returns 422 with errors only on follower_id for an invalid follower_id', function (array $payload) {
    createFollowFixture();

    $response = $this->postJson('/api/users/2/follow', $payload);

    $response->assertUnprocessable()->assertOnlyJsonValidationErrors(['follower_id']);
    $this->assertDatabaseCount('follows', 0);
})->with([
    'absent' => [['other' => 1]],
    'null' => [['follower_id' => null]],
    'a string' => [['follower_id' => 'abc']],
    'naming no user' => [['follower_id' => 999999]],
]);

it('returns 422 with errors only on follower_id when a user follows themself', function () {
    createFollowFixture();

    $response = $this->postJson('/api/users/2/follow', ['follower_id' => 2]);

    $response->assertUnprocessable()->assertOnlyJsonValidationErrors(['follower_id']);
    $this->assertDatabaseCount('follows', 0);
});
