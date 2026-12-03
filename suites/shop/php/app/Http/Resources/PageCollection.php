<?php

namespace App\Http\Resources;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\ResourceCollection;

/**
 * The list envelope: `{"data": [...], "page": N, "per_page": N}`, with no total count.
 */
abstract class PageCollection extends ResourceCollection
{
    /**
     * Create a new list envelope for the given page of models.
     */
    public function __construct(mixed $resource, private readonly int $page, private readonly int $perPage)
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
            'per_page' => $this->perPage,
        ];
    }
}
