<?php

namespace App\Http\Requests;

use Illuminate\Contracts\Validation\ValidationRule;
use Illuminate\Foundation\Http\FormRequest;

class ListPageRequest extends FormRequest
{
    /**
     * Get the validation rules that apply to the request.
     *
     * A query string value is always a string, so `page` uses the non-strict integer rule.
     *
     * @return array<string, ValidationRule|array<mixed>|string>
     */
    public function rules(): array
    {
        return [
            'page' => ['bail', 'filled', 'integer', 'min:1', 'max:10000'],
        ];
    }

    /**
     * The requested page, 1 when absent.
     */
    public function page(): int
    {
        return $this->integer('page', 1);
    }
}
