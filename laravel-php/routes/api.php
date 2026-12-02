<?php

use App\Http\Controllers\Api\FollowController;
use App\Http\Controllers\Api\HealthController;
use App\Http\Controllers\Api\PostController;
use App\Http\Controllers\Api\TimelineController;
use Illuminate\Support\Facades\Route;

Route::get('/health', HealthController::class)->name('health');

Route::get('/posts', [PostController::class, 'index'])->name('posts.index');
Route::post('/posts', [PostController::class, 'store'])->name('posts.store');
Route::get('/posts/{post}', [PostController::class, 'show'])->whereNumber('post')->name('posts.show');

Route::get('/users/{user}/timeline', TimelineController::class)->whereNumber('user')->name('users.timeline');
Route::post('/users/{user}/follow', FollowController::class)->whereNumber('user')->name('users.follow');
