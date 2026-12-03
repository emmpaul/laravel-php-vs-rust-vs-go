package feature_test

import (
	"testing"

	"go.laravel.com/laraveltest"
	"go.laravel.com/webtest"

	"app/tests"
)

// seedFiftyOrders inserts users 1, 2 and 3 and orders 1..50: odd ids belong to
// user 1 (25 orders), even ids to user 2, and user 3 has none. Order N holds
// one item, id N, of 2 × product 1 bought at 100 cents; product 1 now costs 150.
func seedFiftyOrders(t *testing.T, client *laraveltest.Client) {
	t.Helper()

	insertUsers(t, client, 1, 2, 3)
	insertProduct(t, client, 1, 150, 10)
	for id := int64(1); id <= 50; id++ {
		insertOrder(t, client, id, 2-id%2, item{id: id, productID: 1, quantity: 2, unitPrice: 100})
	}
}

// B-ULIST-01
func TestListingAUsersOrdersReturnsTheirTwentyNewestFirst(t *testing.T) {
	queries := &queryLog{}
	client := tests.New(t, queries)
	seedFiftyOrders(t, client)

	var res *webtest.Response
	ran := queries.during(func() {
		res = client.GetJSON("/api/users/1/orders").AssertOK()
	})
	assertJSONContentType(t, res)

	list := res.JSON[idList]()
	assertIDs(t, list.ids(), []int64{49, 47, 45, 43, 41, 39, 37, 35, 33, 31, 29, 27, 25, 23, 21, 19, 17, 15, 13, 11})
	if list.Page != 1 || list.PerPage != 20 {
		t.Errorf("page = %d, per_page = %d, want 1 and 20", list.Page, list.PerPage)
	}
	res.AssertJSONPath("data.0", map[string]any{
		"id":          49,
		"total_cents": 200,
		"created_at":  "2026-01-01T00:00:49Z",
		"user":        map[string]any{"id": 1, "name": "User 1", "username": "user1"},
		"items": []any{map[string]any{
			"id": 49, "quantity": 2, "unit_price_cents": 100,
			"product": map[string]any{"id": 1, "name": "Product 1", "price_cents": 150},
		}},
	})

	assertQueries(t, ran, []string{
		`select "users".* from "users" where "users"."id" = $1 limit 1`,
		`select "orders".* from "orders" where "orders"."user_id" = $1 order by "orders"."id" desc limit 20`,
		`select "order_items".*, "order_items"."order_id" as "laravel_parent" from "order_items" where "order_items"."order_id" in ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20) order by "order_items"."id" asc`,
		`select "products".*, "products"."id" as "laravel_parent" from "products" where "products"."id" in ($1)`,
	})
}

// B-ULIST-01
func TestListingTheSecondPageOfAUsersOrdersReturnsTheirOldest(t *testing.T) {
	client := tests.New(t)
	seedFiftyOrders(t, client)

	res := client.GetJSON("/api/users/1/orders?page=2").AssertOK()

	list := res.JSON[idList]()
	assertIDs(t, list.ids(), []int64{9, 7, 5, 3, 1})
	if list.Page != 2 || list.PerPage != 20 {
		t.Errorf("page = %d, per_page = %d, want 2 and 20", list.Page, list.PerPage)
	}
	res.AssertJSONPath("data.4", map[string]any{
		"id":          1,
		"total_cents": 200,
		"created_at":  "2026-01-01T00:00:01Z",
		"user":        map[string]any{"id": 1, "name": "User 1", "username": "user1"},
		"items": []any{map[string]any{
			"id": 1, "quantity": 2, "unit_price_cents": 100,
			"product": map[string]any{"id": 1, "name": "Product 1", "price_cents": 150},
		}},
	})
}

// B-ULIST-01
func TestListingAPageBeyondAUsersOrdersReturnsAnEmptyList(t *testing.T) {
	client := tests.New(t)
	seedFiftyOrders(t, client)

	client.GetJSON("/api/users/1/orders?page=3").AssertOK().AssertExactJSON(map[string]any{
		"data":     []any{},
		"page":     3,
		"per_page": 20,
	})
}

// B-ULIST-02
func TestListingTheOrdersOfAUserWithoutOrdersReturnsAnEmptyList(t *testing.T) {
	client := tests.New(t)
	seedFiftyOrders(t, client)

	client.GetJSON("/api/users/3/orders").AssertOK().AssertExactJSON(map[string]any{
		"data":     []any{},
		"page":     1,
		"per_page": 20,
	})
}

// B-ULIST-03
func TestListingTheOrdersOfAMissingUserIsNotFound(t *testing.T) {
	for _, tc := range []struct {
		name string
		path string
	}{
		{"unknown id", "/api/users/999999/orders"},
		{"not a number", "/api/users/abc/orders"},
		{"unknown id with an invalid page", "/api/users/999999/orders?page=abc"},
		{"not a number with an invalid page", "/api/users/abc/orders?page=abc"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			client := tests.New(t)
			insertUsers(t, client, 1)

			assertJSONNotFound(t, client.GetJSON(tc.path))
		})
	}
}

// B-ULIST-04
func TestListingAUsersOrdersRejectsAnInvalidPage(t *testing.T) {
	for _, tc := range []struct {
		name string
		page string
	}{
		{"zero", "0"},
		{"negative", "-1"},
		{"not a number", "abc"},
		{"above the last allowed page", "10001"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			client := tests.New(t)
			insertUsers(t, client, 1)

			assertErrorKeys(t, client.GetJSON("/api/users/1/orders?page="+tc.page), "page")
		})
	}
}
