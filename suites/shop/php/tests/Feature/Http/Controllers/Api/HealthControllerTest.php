<?php

use Illuminate\Support\Facades\DB;

it('returns 200 with exactly status ok and no database query', function () {
    DB::enableQueryLog();

    $response = $this->getJson('/api/health');

    $response->assertOk()
        ->assertHeader('Content-Type', 'application/json')
        ->assertExactJson(['status' => 'ok']);
    expect(DB::getQueryLog())->toBe([]);
});
