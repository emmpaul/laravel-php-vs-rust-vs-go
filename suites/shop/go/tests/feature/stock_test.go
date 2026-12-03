package feature_test

import (
	"testing"

	"go.laravel.com/db"

	"app/tests"
)

// B-STOCK-01
func TestOrderingMoreThanTheStockIsAConflict(t *testing.T) {
	for _, tc := range []struct {
		name      string
		productID int64
		quantity  int
		stock     int
	}{
		{"sold out", 10002, 1, 0},
		{"one more than the stock", 10001, 6, 5},
	} {
		t.Run(tc.name, func(t *testing.T) {
			queries := &queryLog{}
			client := tests.New(t, queries)
			seedCatalog(t, client)

			ran := queries.during(func() {
				assertConflict(t, client.PostJSON("/api/orders", order(1001, line(tc.productID, tc.quantity))))
			})

			assertNoOrders(t, client)
			assertUntouched(t, client, tc.productID, tc.stock)
			assertQueries(t, ran, []string{
				`select 1 from "users" where "users"."id" = $1 limit 1`,
				`savepoint laravel_2`,
				`select "products".* from "products" where "products"."id" in ($1) order by "products"."id" asc for update`,
				`rollback to savepoint laravel_2`,
			})
		})
	}
}

// B-STOCK-02
func TestAnOrderThatDoesNotFitEntirelyTakesNothingOutOfStock(t *testing.T) {
	client := tests.New(t)
	seedCatalog(t, client)

	assertConflict(t, client.PostJSON("/api/orders", order(1001, line(2, 1), line(10002, 1))))

	assertNoOrders(t, client)
	assertUntouched(t, client, 2, 50)
	assertUntouched(t, client, 10002, 0)
}

// B-STOCK-03
func TestOrderingTheWholeStockEmptiesItAndTheNextOrderConflicts(t *testing.T) {
	client := tests.New(t)
	seedCatalog(t, client)

	client.PostJSON("/api/orders", order(1001, line(30, 3))).AssertCreated()
	assertStock(t, client, 30, 0)

	assertConflict(t, client.PostJSON("/api/orders", order(1001, line(30, 1))))
	assertStock(t, client, 30, 0)
	client.AssertDatabaseCount("orders", 1)
}

// B-STOCK-06
func TestAnUnknownProductOutranksAShortage(t *testing.T) {
	client := tests.New(t)
	seedCatalog(t, client)

	res := client.PostJSON("/api/orders", order(1001, line(10002, 1), line(999999, 1)))

	assertErrorKeys(t, res, "items.1.product_id")
	assertNoOrders(t, client)
	assertUntouched(t, client, 10002, 0)
}

// The schema refuses a negative stock, a safety net that correct checkouts never trip.
func TestStockCannotGoNegative(t *testing.T) {
	client := tests.New(t)
	seedCatalog(t, client)

	_, err := db.Table("products").WhereEq("id", 10001).Update(client.Context(), db.Values{"stock": -1})

	if failure := db.FailureOf(err); failure != db.CheckViolation {
		t.Errorf("setting a stock of -1 gave %v (%v), want a check violation", failure, err)
	}
	assertStock(t, client, 10001, 5)
}
