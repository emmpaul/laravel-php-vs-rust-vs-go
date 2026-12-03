<?php

namespace App\Http\Controllers\Api;

use App\Actions\ListProducts;
use App\Http\Controllers\Controller;
use App\Http\Requests\ListPageRequest;
use App\Http\Resources\ProductCollection;
use App\Http\Resources\ProductResource;
use App\Models\Product;

class ProductController extends Controller
{
    /**
     * List the products, one page at a time.
     */
    public function index(ListPageRequest $request, ListProducts $listProducts): ProductCollection
    {
        $page = $request->page();

        return new ProductCollection($listProducts->handle($page), $page);
    }

    /**
     * Show one product.
     */
    public function show(Product $product): ProductResource
    {
        return new ProductResource($product);
    }
}
