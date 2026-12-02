<?php

use Illuminate\Support\Facades\Route;

Route::inertia('/', 'feed', ['stack' => 'PHP'])->name('home');
