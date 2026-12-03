<?php

namespace App\Actions;

use App\Models\Product;
use Illuminate\Database\Eloquent\Collection;

class ListProducts
{
    /**
     * Get one page of products, in ascending id order.
     *
     * @return Collection<int, Product>
     */
    public function handle(int $page): Collection
    {
        return Product::query()
            ->orderBy('id')
            ->forPage($page, Product::PER_PAGE)
            ->get();
    }
}
