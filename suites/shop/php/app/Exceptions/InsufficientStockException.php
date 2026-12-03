<?php

namespace App\Exceptions;

use Illuminate\Contracts\Debug\ShouldntReport;
use Illuminate\Http\JsonResponse;
use RuntimeException;

/**
 * An order asks for more units of a product than it has in stock. A conflict with the
 * current state of the data, answered 409 and not logged.
 */
class InsufficientStockException extends RuntimeException implements ShouldntReport
{
    /**
     * Create the exception for the first product that lacks stock.
     */
    public static function forProduct(int $productId): self
    {
        return new self("Not enough stock for product {$productId}.");
    }

    /**
     * Render the exception as a 409 JSON response.
     */
    public function render(): JsonResponse
    {
        return new JsonResponse(['message' => $this->getMessage()], 409);
    }
}
