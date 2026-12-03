package feature_test

import (
	"testing"
	"time"

	"go.laravel.com/db"
	"go.laravel.com/laraveltest"

	"app/tests"
)

// seedCatalog inserts user 1001 and the products the checkout tests order,
// priced and stocked as in the suite's seed where the seed has them:
//
//	1: 137 cents, 100 in stock    100..110: 1000 cents, 100 in stock
//	2: 250 cents, 50 in stock     10001: 500 cents, 5 in stock
//	20: 840 cents, 100 in stock   10002: 700 cents, sold out
//	30: 300 cents, 3 in stock
func seedCatalog(t *testing.T, client *laraveltest.Client) {
	t.Helper()

	insertUsers(t, client, 1001)
	insertProduct(t, client, 1, 137, 100)
	insertProduct(t, client, 2, 250, 50)
	insertProduct(t, client, 20, 840, 100)
	insertProduct(t, client, 30, 300, 3)
	for id := int64(100); id <= 110; id++ {
		insertProduct(t, client, id, 1000, 100)
	}
	insertProduct(t, client, 10001, 500, 5)
	insertProduct(t, client, 10002, 700, 0)
}

func line(productID, quantity any) map[string]any {
	return map[string]any{"product_id": productID, "quantity": quantity}
}

func order(userID any, items ...any) map[string]any {
	return map[string]any{"user_id": userID, "items": items}
}

// B-ORDER-01
func TestPlacingAnOrderReturnsTheStoredOrder(t *testing.T) {
	client := tests.New(t)
	seedCatalog(t, client)
	older, err := db.Table("orders").InsertGetID(client.Context(), db.Values{
		"user_id": 1001, "total_cents": 137, "created_at": epoch, "updated_at": epoch,
	})
	if err != nil {
		t.Fatal(err)
	}
	err = db.Table("order_items").Insert(client.Context(), db.Values{
		"order_id": older, "product_id": 1, "quantity": 1, "unit_price_cents": 137,
	})
	if err != nil {
		t.Fatal(err)
	}
	client.TravelTo(time.Date(2026, 3, 4, 5, 6, 7, 890_000_000, time.UTC))

	res := client.PostJSON("/api/orders", order(1001, line(20, 3), line(1, 2))).AssertCreated()
	assertJSONContentType(t, res)

	res.AssertJSONPath("total_cents", 2794).
		AssertJSONPath("created_at", "2026-03-04T05:06:07Z").
		AssertJSONPath("user", map[string]any{"id": 1001, "name": "User 1001", "username": "user1001"}).
		AssertJSONCount("items", 2).
		AssertJSONPath("items.0.quantity", 3).
		AssertJSONPath("items.0.unit_price_cents", 840).
		AssertJSONPath("items.0.product", map[string]any{"id": 20, "name": "Product 20", "price_cents": 840}).
		AssertJSONPath("items.1.quantity", 2).
		AssertJSONPath("items.1.unit_price_cents", 137).
		AssertJSONPath("items.1.product", map[string]any{"id": 1, "name": "Product 1", "price_cents": 137})
	placed := res.JSON[struct {
		ID    int64 `json:"id"`
		Items []struct {
			ID int64 `json:"id"`
		} `json:"items"`
	}]()
	if placed.ID == older {
		t.Fatalf("the new order reuses id %d", older)
	}
	if placed.Items[0].ID >= placed.Items[1].ID {
		t.Errorf("item ids = %d, %d, want them ascending in the order sent", placed.Items[0].ID, placed.Items[1].ID)
	}

	client.GetJSON("/api/orders/" + itoa(placed.ID)).AssertOK().AssertExactJSON(res.JSON[map[string]any]())

	list := client.GetJSON("/api/users/1001/orders").AssertOK().JSON[idList]()
	assertIDs(t, list.ids(), []int64{placed.ID, older})

	client.AssertDatabaseHas("orders", db.Values{"id": placed.ID, "user_id": 1001, "total_cents": 2794})
	client.AssertDatabaseHas("order_items", db.Values{
		"id": placed.Items[0].ID, "order_id": placed.ID, "product_id": 20, "quantity": 3, "unit_price_cents": 840,
	})
	client.AssertDatabaseHas("order_items", db.Values{
		"id": placed.Items[1].ID, "order_id": placed.ID, "product_id": 1, "quantity": 2, "unit_price_cents": 137,
	})
}

// B-ORDER-01: the checkout runs exactly the statements the spec lists. The test
// harness runs each test in a transaction, so the checkout's BEGIN and COMMIT
// show up as a savepoint and its release.
func TestPlacingAnOrderRunsTheCheckoutStatementsInOrder(t *testing.T) {
	queries := &queryLog{}
	client := tests.New(t, queries)
	seedCatalog(t, client)

	ran := queries.during(func() {
		client.PostJSON("/api/orders", order(1001, line(20, 3), line(1, 2))).AssertCreated()
	})

	assertQueries(t, ran, []string{
		`select 1 from "users" where "users"."id" = $1 limit 1`,
		`savepoint laravel_2`,
		`select "products".* from "products" where "products"."id" in ($1, $2) order by "products"."id" asc for update`,
		`update "products" set "stock" = stock - $1, "updated_at" = $2 where "products"."id" = $3`,
		`update "products" set "stock" = stock - $1, "updated_at" = $2 where "products"."id" = $3`,
		`insert into "orders" ("created_at", "total_cents", "updated_at", "user_id") values ($1, $2, $3, $4) returning "id"`,
		`insert into "order_items" ("order_id", "product_id", "quantity", "unit_price_cents") values ($1, $2, $3, $4), ($5, $6, $7, $8)`,
		`release savepoint laravel_2`,
		`select "orders".* from "orders" where "orders"."id" = $1 limit 1`,
		`select "users".*, "users"."id" as "laravel_parent" from "users" where "users"."id" in ($1)`,
		`select "order_items".*, "order_items"."order_id" as "laravel_parent" from "order_items" where "order_items"."order_id" in ($1) order by "order_items"."id" asc`,
		`select "products".*, "products"."id" as "laravel_parent" from "products" where "products"."id" in ($1, $2)`,
	})
}

// B-ORDER-02
func TestPlacingAnOrderTakesExactlyTheOrderedQuantitiesOutOfStock(t *testing.T) {
	client := tests.New(t)
	seedCatalog(t, client)
	client.TravelTo(time.Date(2026, 3, 4, 5, 6, 7, 890_000_000, time.UTC))

	client.PostJSON("/api/orders", order(1001, line(20, 3), line(1, 2))).AssertCreated()

	stockedAt := time.Date(2026, 3, 4, 5, 6, 7, 0, time.UTC)
	client.AssertDatabaseHas("products", db.Values{"id": 1, "stock": 98, "updated_at": stockedAt})
	client.AssertDatabaseHas("products", db.Values{"id": 20, "stock": 97, "updated_at": stockedAt})
	assertUntouched(t, client, 2, 50)
	assertUntouched(t, client, 100, 100)
}

// The checkout updates the stock in ascending product id order, whatever the
// order the items are sent in. The query log holds no bound values, but the
// test runs in one transaction, where each row version keeps the command id
// (cmin) of the statement that wrote it, so ordering the rows by cmin gives
// the order of the updates...
func TestPlacingAnOrderUpdatesTheStockInAscendingProductOrder(t *testing.T) {
	client := tests.New(t)
	seedCatalog(t, client)

	client.PostJSON("/api/orders", order(1001, line(20, 3), line(1, 2), line(2, 1))).AssertCreated()

	type product struct {
		ID int64
	}
	updated, err := db.Table("products").
		Select("id").
		WhereIn("id", []int64{1, 2, 20}).
		OrderByRaw("cmin::text::bigint").
		Get[product](client.Context())
	if err != nil {
		t.Fatal(err)
	}
	assertIDs(t, []int64{updated[0].ID, updated[1].ID, updated[2].ID}, []int64{1, 2, 20})
}

// B-ORDER-03
func TestPlacingAnOrderRejectsAnInvalidUserID(t *testing.T) {
	for _, tc := range []struct {
		name string
		body map[string]any
	}{
		{"absent", map[string]any{"items": []any{line(100, 1)}}},
		{"null", order(nil, line(100, 1))},
		{"a string", order("abc", line(100, 1))},
		{"naming no user", order(999999, line(100, 1))},
	} {
		t.Run(tc.name, func(t *testing.T) {
			client := tests.New(t)
			seedCatalog(t, client)

			assertErrorKeys(t, client.PostJSON("/api/orders", tc.body), "user_id")
			assertNoOrders(t, client)
			assertUntouched(t, client, 100, 100)
		})
	}
}

// B-ORDER-04
func TestPlacingAnOrderRejectsInvalidItems(t *testing.T) {
	eleven := []any{}
	for id := 100; id <= 110; id++ {
		eleven = append(eleven, line(id, 1))
	}

	for _, tc := range []struct {
		name string
		body map[string]any
	}{
		{"absent", map[string]any{"user_id": 1001}},
		{"null", map[string]any{"user_id": 1001, "items": nil}},
		{"empty", map[string]any{"user_id": 1001, "items": []any{}}},
		{"a string", map[string]any{"user_id": 1001, "items": "abc"}},
		{"eleven valid items", map[string]any{"user_id": 1001, "items": eleven}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			client := tests.New(t)
			seedCatalog(t, client)

			assertErrorKeys(t, client.PostJSON("/api/orders", tc.body), "items")
			assertNoOrders(t, client)
			assertUntouched(t, client, 100, 100)
		})
	}
}

// B-ORDER-04
func TestPlacingAnOrderAcceptsTenItems(t *testing.T) {
	client := tests.New(t)
	seedCatalog(t, client)
	ten := []any{}
	for id := 100; id <= 109; id++ {
		ten = append(ten, line(id, 1))
	}

	client.PostJSON("/api/orders", order(1001, ten...)).
		AssertCreated().
		AssertJSONCount("items", 10).
		AssertJSONPath("total_cents", 10000)

	client.AssertDatabaseCount("order_items", 10)
	assertStock(t, client, 100, 99)
	assertStock(t, client, 109, 99)
	assertUntouched(t, client, 110, 100)
}

// B-ORDER-05
func TestPlacingAnOrderRejectsAnInvalidQuantity(t *testing.T) {
	for _, tc := range []struct {
		name string
		item map[string]any
	}{
		{"absent", map[string]any{"product_id": 100}},
		{"null", line(100, nil)},
		{"a string", line(100, "abc")},
		{"zero", line(100, 0)},
		{"negative", line(100, -1)},
		{"above ten", line(100, 11)},
	} {
		t.Run(tc.name, func(t *testing.T) {
			client := tests.New(t)
			seedCatalog(t, client)

			assertErrorKeys(t, client.PostJSON("/api/orders", order(1001, tc.item, line(101, 1))), "items.0.quantity")
			assertNoOrders(t, client)
			assertUntouched(t, client, 100, 100)
			assertUntouched(t, client, 101, 100)
		})
	}
}

// B-ORDER-05
func TestPlacingAnOrderAcceptsAQuantityOfTen(t *testing.T) {
	client := tests.New(t)
	seedCatalog(t, client)

	client.PostJSON("/api/orders", order(1001, line(100, 10), line(101, 1))).
		AssertCreated().
		AssertJSONPath("items.0.quantity", 10).
		AssertJSONPath("total_cents", 11000)

	assertStock(t, client, 100, 90)
}

// B-ORDER-06
func TestPlacingAnOrderRejectsAnInvalidProductID(t *testing.T) {
	for _, tc := range []struct {
		name string
		item map[string]any
	}{
		{"absent", map[string]any{"quantity": 1}},
		{"null", line(nil, 1)},
		{"a string", line("abc", 1)},
	} {
		t.Run(tc.name, func(t *testing.T) {
			client := tests.New(t)
			seedCatalog(t, client)

			assertErrorKeys(t, client.PostJSON("/api/orders", order(1001, line(100, 1), tc.item)), "items.1.product_id")
			assertNoOrders(t, client)
			assertUntouched(t, client, 100, 100)
		})
	}
}

// B-ORDER-07
func TestPlacingAnOrderRejectsAProductOrderedTwice(t *testing.T) {
	client := tests.New(t)
	seedCatalog(t, client)

	res := client.PostJSON("/api/orders", order(1001, line(100, 1), line(101, 1), line(100, 2)))

	assertErrorKeys(t, res, "items.0.product_id", "items.2.product_id")
	assertNoOrders(t, client)
	assertUntouched(t, client, 100, 100)
	assertUntouched(t, client, 101, 100)
}

// B-ORDER-07: an item whose product_id isn't an integer takes no part in the
// comparison, so a null doesn't count as product 0.
func TestPlacingAnOrderComparesOnlyIntegerProductIDs(t *testing.T) {
	client := tests.New(t)
	seedCatalog(t, client)

	res := client.PostJSON("/api/orders", order(1001, line(0, 1), line(nil, 1)))

	assertErrorKeys(t, res, "items.1.product_id")
	assertNoOrders(t, client)
}

// A request that fails validation opens no transaction.
func TestPlacingAnInvalidOrderStopsAtValidation(t *testing.T) {
	queries := &queryLog{}
	client := tests.New(t, queries)
	seedCatalog(t, client)

	ran := queries.during(func() {
		res := client.PostJSON("/api/orders", order(1001, line(100, 11), line(999999, 1)))
		assertErrorKeys(t, res, "items.0.quantity")
	})

	assertQueries(t, ran, []string{`select 1 from "users" where "users"."id" = $1 limit 1`})
}

// B-ORDER-08
func TestPlacingAnOrderRejectsAnUnknownProduct(t *testing.T) {
	queries := &queryLog{}
	client := tests.New(t, queries)
	seedCatalog(t, client)

	var ran []string
	ran = queries.during(func() {
		res := client.PostJSON("/api/orders", order(1001, line(2, 1), line(999999, 1)))
		assertErrorKeys(t, res, "items.1.product_id")
	})

	assertNoOrders(t, client)
	assertUntouched(t, client, 2, 50)
	assertQueries(t, ran, []string{
		`select 1 from "users" where "users"."id" = $1 limit 1`,
		`savepoint laravel_2`,
		`select "products".* from "products" where "products"."id" in ($1, $2) order by "products"."id" asc for update`,
		`rollback to savepoint laravel_2`,
	})
}

// B-ORDER-09
func TestPlacingAnOrderFromAnEmptyObjectReportsEveryField(t *testing.T) {
	client := tests.New(t)

	assertErrorKeys(t, client.PostJSON("/api/orders", map[string]any{}), "user_id", "items")
}

// B-ORDER-10
func TestPlacingAnOrderIgnoresUnknownKeys(t *testing.T) {
	client := tests.New(t)
	seedCatalog(t, client)
	body := map[string]any{
		"id":          99,
		"user_id":     1001,
		"total_cents": 1,
		"items": []any{
			map[string]any{"product_id": 100, "quantity": 2, "unit_price_cents": 1},
		},
	}

	res := client.PostJSON("/api/orders", body).
		AssertCreated().
		AssertJSONPath("total_cents", 2000).
		AssertJSONPath("items.0.unit_price_cents", 1000)

	if id := res.JSON[struct {
		ID int64 `json:"id"`
	}]().ID; id == 99 {
		t.Error("the new order took the id 99 from the request")
	}
	client.AssertDatabaseMissing("orders", db.Values{"id": 99})
	client.AssertDatabaseHas("order_items", db.Values{"product_id": 100, "quantity": 2, "unit_price_cents": 1000})
}
