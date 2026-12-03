<?php

namespace App\Http\Requests;

use Illuminate\Contracts\Validation\ValidationRule;
use Illuminate\Foundation\Http\FormRequest;

class StorePostRequest extends FormRequest
{
    /**
     * Get the validation rules that apply to the request.
     *
     * The required rule also rejects a body made only of whitespace, and max counts
     * Unicode code points, not bytes.
     *
     * @return array<string, ValidationRule|array<mixed>|string>
     */
    public function rules(): array
    {
        return [
            'user_id' => ['bail', 'required', 'integer:strict', 'exists:users,id'],
            'body' => ['bail', 'required', 'string', 'max:280'],
        ];
    }
}
