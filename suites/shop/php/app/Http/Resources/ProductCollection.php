<?php

namespace App\Http\Resources;

use App\Models\Product;

class ProductCollection extends PageCollection
{
    /**
     * The resource that this resource collects.
     *
     * @var string
     */
    public $collects = ProductResource::class;

    /**
     * Create a new list envelope for the given page of products.
     */
    public function __construct(mixed $resource, int $page)
    {
        parent::__construct($resource, $page, Product::PER_PAGE);
    }
}
