<?php

use App\Models\Post;
use App\Models\User;
use Illuminate\Database\Eloquent\Factories\Sequence;
use Illuminate\Support\Carbon;

/**
 * Users 1 (Alice) and 2 (Bob), and posts 1..$count: odd ids by Alice, even ids by Bob,
 * post i has body "Post i" and was created at 2026-03-04 05:06:00 plus i seconds.
 */
function createAlternatingPosts(int $count): void
{
    $alice = User::factory()->create(['id' => 1, 'name' => 'Alice', 'username' => 'alice']);
    $bob = User::factory()->create(['id' => 2, 'name' => 'Bob', 'username' => 'bob']);

    Post::factory()
        ->count($count)
        ->state(new Sequence(fn (Sequence $sequence): array => [
            'id' => $sequence->index + 1,
            'user_id' => $sequence->index % 2 === 0 ? $alice->id : $bob->id,
            'body' => 'Post '.($sequence->index + 1),
            'created_at' => Carbon::parse('2026-03-04 05:06:00')->addSeconds($sequence->index + 1),
            'updated_at' => Carbon::parse('2026-03-04 05:06:00')->addSeconds($sequence->index + 1),
        ]))
        ->create();

    resetIdSequences();
}

describe('index', function () {
    it('returns the 20 highest ids in descending order on page 1 when page is absent', function () {
        createAlternatingPosts(25);

        $response = $this->getJson('/api/posts');

        $response->assertOk()
            ->assertJsonPath('page', 1)
            ->assertJsonPath('per_page', 20);
        expect(array_keys($response->json()))->toBe(['data', 'page', 'per_page'])
            ->and(array_column($response->json('data'), 'id'))
            ->toBe([25, 24, 23, 22, 21, 20, 19, 18, 17, 16, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6]);
    });

    it('returns the remaining posts with their authors and UTC second timestamps on page 2', function () {
        createAlternatingPosts(25);

        $response = $this->getJson('/api/posts?page=2');

        $response->assertOk()->assertExactJson([
            'data' => [
                ['id' => 5, 'body' => 'Post 5', 'created_at' => '2026-03-04T05:06:05Z', 'user' => ['id' => 1, 'name' => 'Alice', 'username' => 'alice']],
                ['id' => 4, 'body' => 'Post 4', 'created_at' => '2026-03-04T05:06:04Z', 'user' => ['id' => 2, 'name' => 'Bob', 'username' => 'bob']],
                ['id' => 3, 'body' => 'Post 3', 'created_at' => '2026-03-04T05:06:03Z', 'user' => ['id' => 1, 'name' => 'Alice', 'username' => 'alice']],
                ['id' => 2, 'body' => 'Post 2', 'created_at' => '2026-03-04T05:06:02Z', 'user' => ['id' => 2, 'name' => 'Bob', 'username' => 'bob']],
                ['id' => 1, 'body' => 'Post 1', 'created_at' => '2026-03-04T05:06:01Z', 'user' => ['id' => 1, 'name' => 'Alice', 'username' => 'alice']],
            ],
            'page' => 2,
            'per_page' => 20,
        ]);
    });

    it('returns 200 with an empty data array and echoes the page beyond the data', function () {
        createAlternatingPosts(25);

        $response = $this->getJson('/api/posts?page=3');

        $response->assertOk()->assertExactJson(['data' => [], 'page' => 3, 'per_page' => 20]);
    });

    it('accepts the highest allowed page, 10000', function () {
        createAlternatingPosts(1);

        $response = $this->getJson('/api/posts?page=10000');

        $response->assertOk()->assertExactJson(['data' => [], 'page' => 10000, 'per_page' => 20]);
    });

    it('returns 422 with errors only on page for an invalid page', function (string $page) {
        createAlternatingPosts(1);

        $response = $this->getJson('/api/posts?page='.$page);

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
    it('returns 200 with the post and its author', function () {
        createAlternatingPosts(3);

        $response = $this->getJson('/api/posts/2');

        $response->assertOk()
            ->assertHeader('Content-Type', 'application/json')
            ->assertExactJson([
                'id' => 2,
                'body' => 'Post 2',
                'created_at' => '2026-03-04T05:06:02Z',
                'user' => ['id' => 2, 'name' => 'Bob', 'username' => 'bob'],
            ]);
    });

    it('returns 404 with a JSON message for an id that names no post', function (string $id) {
        createAlternatingPosts(3);

        $response = $this->getJson('/api/posts/'.$id);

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
    it('returns 201 with the created post, stored as returned and listed first', function () {
        createAlternatingPosts(3);
        $this->travelTo(Carbon::parse('2026-05-06 07:08:09.654321'));
        $expected = [
            'id' => 4,
            'body' => 'Hello world',
            'created_at' => '2026-05-06T07:08:09Z',
            'user' => ['id' => 2, 'name' => 'Bob', 'username' => 'bob'],
        ];

        $response = $this->postJson('/api/posts', ['user_id' => 2, 'body' => 'Hello world']);

        $response->assertCreated()->assertExactJson($expected);
        $this->assertDatabaseHas('posts', ['id' => 4, 'user_id' => 2, 'body' => 'Hello world', 'created_at' => '2026-05-06 07:08:09']);
        $this->getJson('/api/posts/4')->assertOk()->assertExactJson($expected);
        $this->getJson('/api/posts')->assertOk()->assertJsonPath('data.0', $expected);
    });

    it('returns 422 with errors only on user_id for an invalid user_id', function (array $payload) {
        createAlternatingPosts(3);

        $response = $this->postJson('/api/posts', $payload);

        $response->assertUnprocessable()->assertOnlyJsonValidationErrors(['user_id']);
        $this->assertDatabaseCount('posts', 3);
    })->with([
        'absent' => [['body' => 'Hello']],
        'null' => [['user_id' => null, 'body' => 'Hello']],
        'a string' => [['user_id' => 'abc', 'body' => 'Hello']],
        'naming no user' => [['user_id' => 999999, 'body' => 'Hello']],
    ]);

    it('returns 422 with errors only on body for an invalid body', function (array $payload) {
        createAlternatingPosts(3);

        $response = $this->postJson('/api/posts', $payload);

        $response->assertUnprocessable()->assertOnlyJsonValidationErrors(['body']);
        $this->assertDatabaseCount('posts', 3);
    })->with([
        'absent' => [['user_id' => 1]],
        'null' => [['user_id' => 1, 'body' => null]],
        'empty' => [['user_id' => 1, 'body' => '']],
        'only spaces' => [['user_id' => 1, 'body' => '   ']],
        'only ASCII whitespace' => [['user_id' => 1, 'body' => " \t\n\r "]],
        '281 characters' => [['user_id' => 1, 'body' => str_repeat('a', 281)]],
        'not a string' => [['user_id' => 1, 'body' => 42]],
    ]);

    it('accepts a body of exactly 280 two-byte characters and returns it unchanged', function () {
        createAlternatingPosts(3);
        $body = str_repeat('é', 280);

        $response = $this->postJson('/api/posts', ['user_id' => 1, 'body' => $body]);

        $response->assertCreated()->assertJsonPath('body', $body);
        expect(strlen($body))->toBe(560);
        $this->assertDatabaseHas('posts', ['id' => 4, 'body' => $body]);
    });

    it('stores and returns the body with its surrounding spaces', function () {
        createAlternatingPosts(3);

        $response = $this->postJson('/api/posts', ['user_id' => 1, 'body' => '  hi  ']);

        $response->assertCreated()->assertJsonPath('body', '  hi  ');
        $this->assertDatabaseHas('posts', ['id' => 4, 'body' => '  hi  ']);
    });

    it('returns 422 with errors on exactly user_id and body for an empty object', function () {
        createAlternatingPosts(3);

        $response = $this->call('POST', '/api/posts', server: [
            'CONTENT_TYPE' => 'application/json',
            'HTTP_ACCEPT' => 'application/json',
        ], content: '{}');

        $response->assertUnprocessable()->assertOnlyJsonValidationErrors(['user_id', 'body']);
        $this->assertDatabaseCount('posts', 3);
    });

    it('ignores an unknown id key and assigns the next id', function () {
        createAlternatingPosts(3);

        $response = $this->postJson('/api/posts', ['id' => 99, 'user_id' => 1, 'body' => 'Hi']);

        $response->assertCreated()->assertJsonPath('id', 4);
        $this->assertDatabaseMissing('posts', ['id' => 99]);
    });
});
