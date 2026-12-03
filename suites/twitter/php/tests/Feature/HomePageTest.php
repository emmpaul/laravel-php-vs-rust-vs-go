<?php

use Inertia\Testing\AssertableInertia as Assert;

it('renders the feed page with the PHP stack prop', function () {
    $this->withoutVite();

    $response = $this->get('/');

    $response->assertOk()
        ->assertHeader('Content-Type', 'text/html; charset=utf-8')
        ->assertInertia(fn (Assert $page) => $page
            ->component('feed')
            ->where('stack', 'PHP'));
});
