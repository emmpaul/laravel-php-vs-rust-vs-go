package feature_test

import (
	"testing"

	"app/tests"
)

// B-OSHOW-01
func TestShowingAnOrderReturnsItWithItsUserAndItsItemsInIDOrder(t *testing.T) {
	queries := &queryLog{}
	client := tests.New(t, queries)
	insertUsers(t, client, 7, 8)
	insertProduct(t, client, 3, 450, 10)
	insertProduct(t, client, 8, 1000, 10)
	insertProduct(t, client, 11, 260, 10)
	// The items go in out of id order, so only an ORDER BY id lists them as the contract wants...
	insertOrder(t, client, 12, 7,
		item{id: 31, productID: 11, quantity: 3, unitPrice: 250},
		item{id: 29, productID: 3, quantity: 1, unitPrice: 400},
		item{id: 30, productID: 8, quantity: 2, unitPrice: 1000},
	)
	insertOrder(t, client, 13, 8, item{id: 32, productID: 3, quantity: 1, unitPrice: 450})

	ran := queries.during(func() {
		res := client.GetJSON("/api/orders/12").AssertOK().AssertExactJSON(map[string]any{
			"id":          12,
			"total_cents": 3150,
			"created_at":  "2026-01-01T00:00:12Z",
			"user":        map[string]any{"id": 7, "name": "User 7", "username": "user7"},
			"items": []any{
				map[string]any{
					"id": 29, "quantity": 1, "unit_price_cents": 400,
					"product": map[string]any{"id": 3, "name": "Product 3", "price_cents": 450},
				},
				map[string]any{
					"id": 30, "quantity": 2, "unit_price_cents": 1000,
					"product": map[string]any{"id": 8, "name": "Product 8", "price_cents": 1000},
				},
				map[string]any{
					"id": 31, "quantity": 3, "unit_price_cents": 250,
					"product": map[string]any{"id": 11, "name": "Product 11", "price_cents": 260},
				},
			},
		})
		assertJSONContentType(t, res)
	})

	assertQueries(t, ran, []string{
		`select "orders".* from "orders" where "orders"."id" = $1 limit 1`,
		`select "users".*, "users"."id" as "laravel_parent" from "users" where "users"."id" in ($1)`,
		`select "order_items".*, "order_items"."order_id" as "laravel_parent" from "order_items" where "order_items"."order_id" in ($1) order by "order_items"."id" asc`,
		`select "products".*, "products"."id" as "laravel_parent" from "products" where "products"."id" in ($1, $2, $3)`,
	})
}

// B-OSHOW-02
func TestShowingAMissingOrderIsNotFound(t *testing.T) {
	for _, tc := range []struct {
		name string
		id   string
	}{
		{"unknown id", "999999"},
		{"zero", "0"},
		{"not a number", "abc"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			client := tests.New(t)
			insertUsers(t, client, 1)
			insertProduct(t, client, 1, 100, 1)
			insertOrder(t, client, 1, 1, item{id: 1, productID: 1, quantity: 1, unitPrice: 100})

			assertJSONNotFound(t, client.GetJSON("/api/orders/"+tc.id))
		})
	}
}
