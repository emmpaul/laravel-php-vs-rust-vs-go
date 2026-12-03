<?php

namespace App\Http\Resources;

use App\Models\Post;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\ResourceCollection;

class PostCollection extends ResourceCollection
{
    /**
     * The resource that this resource collects.
     *
     * @var string
     */
    public $collects = PostResource::class;

    /**
     * Create a new list envelope for the given page of posts.
     */
    public function __construct(mixed $resource, private readonly int $page)
    {
        parent::__construct($resource);
    }

    /**
     * Get the pagination fields returned next to the data.
     *
     * @return array{page: int, per_page: int}
     */
    public function with(Request $request): array
    {
        return [
            'page' => $this->page,
            'per_page' => Post::PER_PAGE,
        ];
    }
}
