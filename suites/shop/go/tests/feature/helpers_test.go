package feature_test

import (
	"context"
	"fmt"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	laravel "go.laravel.com"
	"go.laravel.com/db"
	"go.laravel.com/laraveltest"
	"go.laravel.com/webtest"
)

var epoch = time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)

// insertUsers inserts users with explicit ids, named "User N" and "userN".
func insertUsers(t *testing.T, client *laraveltest.Client, ids ...int64) {
	t.Helper()

	rows := make([]db.Values, len(ids))
	for i, id := range ids {
		rows[i] = db.Values{
			"id":         id,
			"name":       fmt.Sprintf("User %d", id),
			"username":   fmt.Sprintf("user%d", id),
			"created_at": epoch,
			"updated_at": epoch,
		}
	}

	if err := db.Table("users").Insert(client.Context(), rows...); err != nil {
		t.Fatal(err)
	}
}

// insertProduct inserts product id, named "Product N", stamped 2026-01-01.
func insertProduct(t *testing.T, client *laraveltest.Client, id int64, priceCents, stock int) {
	t.Helper()

	err := db.Table("products").Insert(client.Context(), db.Values{
		"id":          id,
		"name":        fmt.Sprintf("Product %d", id),
		"price_cents": priceCents,
		"stock":       stock,
		"created_at":  epoch,
		"updated_at":  epoch,
	})
	if err != nil {
		t.Fatal(err)
	}
}

type item struct {
	id, productID       int64
	quantity, unitPrice int
}

// insertOrder inserts order id of userID, created id seconds after 2026-01-01,
// with its items in the order given and a total computed by the fixture.
func insertOrder(t *testing.T, client *laraveltest.Client, id, userID int64, items ...item) {
	t.Helper()

	total := 0
	for _, it := range items {
		total += it.quantity * it.unitPrice
	}
	createdAt := epoch.Add(time.Duration(id) * time.Second)
	err := db.Table("orders").Insert(client.Context(), db.Values{
		"id":          id,
		"user_id":     userID,
		"total_cents": total,
		"created_at":  createdAt,
		"updated_at":  createdAt,
	})
	if err != nil {
		t.Fatal(err)
	}

	for _, it := range items {
		err := db.Table("order_items").Insert(client.Context(), db.Values{
			"id":               it.id,
			"order_id":         id,
			"product_id":       it.productID,
			"quantity":         it.quantity,
			"unit_price_cents": it.unitPrice,
		})
		if err != nil {
			t.Fatal(err)
		}
	}
}

// assertStock checks a product's stock, and that its updated_at is still the
// fixture's when the stock is the fixture's.
func assertStock(t *testing.T, client *laraveltest.Client, productID int64, stock int) {
	t.Helper()

	client.AssertDatabaseHas("products", db.Values{"id": productID, "stock": stock})
}

// assertUntouched checks that a product still holds the fixture's stock and
// updated_at, so no UPDATE reached it.
func assertUntouched(t *testing.T, client *laraveltest.Client, productID int64, stock int) {
	t.Helper()

	client.AssertDatabaseHas("products", db.Values{"id": productID, "stock": stock, "updated_at": epoch})
}

// assertNoOrders checks that no order and no order item exist.
func assertNoOrders(t *testing.T, client *laraveltest.Client) {
	t.Helper()

	client.AssertDatabaseEmpty("orders")
	client.AssertDatabaseEmpty("order_items")
}

func assertIDs(t *testing.T, got, want []int64) {
	t.Helper()

	if !slices.Equal(got, want) {
		t.Errorf("ids = %v, want %v", got, want)
	}
}

type idList struct {
	Data []struct {
		ID int64 `json:"id"`
	} `json:"data"`
	Page    int `json:"page"`
	PerPage int `json:"per_page"`
}

func (l idList) ids() []int64 {
	ids := []int64{}
	for _, row := range l.Data {
		ids = append(ids, row.ID)
	}

	return ids
}

func assertJSONContentType(t *testing.T, res *webtest.Response) {
	t.Helper()

	if got := res.Header.Get("Content-Type"); !strings.HasPrefix(got, "application/json") {
		t.Errorf("Content-Type = %q, want application/json", got)
	}
}

// assertErrorKeys checks a 422 whose errors name exactly the given fields.
func assertErrorKeys(t *testing.T, res *webtest.Response, want ...string) {
	t.Helper()

	res.AssertUnprocessable()
	assertJSONContentType(t, res)

	body := res.JSON[struct {
		Message *string             `json:"message"`
		Errors  map[string][]string `json:"errors"`
	}]()
	if body.Message == nil {
		t.Error("the 422 body has no message")
	}

	got := []string{}
	for field, messages := range body.Errors {
		got = append(got, field)
		if len(messages) == 0 {
			t.Errorf("errors.%s has no message", field)
		}
	}
	slices.Sort(got)
	slices.Sort(want)
	if !slices.Equal(got, want) {
		t.Errorf("error keys = %v, want %v", got, want)
	}
}

// assertJSONNotFound checks a 404 in the contract's error shape.
func assertJSONNotFound(t *testing.T, res *webtest.Response) {
	t.Helper()

	res.AssertNotFound()
	assertJSONContentType(t, res)

	body := res.JSON[map[string]any]()
	if _, ok := body["message"].(string); !ok {
		t.Errorf("the 404 body %v has no message", body)
	}
}

// assertConflict checks a 409 that carries a message and no errors.
func assertConflict(t *testing.T, res *webtest.Response) {
	t.Helper()

	res.AssertStatus(409)
	assertJSONContentType(t, res)

	body := res.JSON[map[string]any]()
	if _, ok := body["message"].(string); !ok {
		t.Errorf("the 409 body %v has no message", body)
	}
	if _, ok := body["errors"]; ok {
		t.Errorf("the 409 body %v has an errors key", body)
	}
}

// queryLog records the SQL the application runs, placeholders included, so a
// test can compare it with the statements the spec fixes. The test harness's
// own per-statement savepoints bypass the listener and never show up.
type queryLog struct {
	mu  sync.Mutex
	sql []string
}

func (l *queryLog) Install(_ testing.TB, options *laravel.Options) {
	options.QueryListener = func(_ context.Context, q db.ExecutedQuery) {
		l.mu.Lock()
		defer l.mu.Unlock()
		l.sql = append(l.sql, q.SQL)
	}
}

// during returns the SQL that fn runs.
func (l *queryLog) during(fn func()) []string {
	l.mu.Lock()
	l.sql = nil
	l.mu.Unlock()

	fn()

	l.mu.Lock()
	defer l.mu.Unlock()

	return slices.Clone(l.sql)
}

func assertQueries(t *testing.T, got, want []string) {
	t.Helper()

	if !slices.Equal(got, want) {
		t.Errorf("queries:\n  %s\nwant:\n  %s", strings.Join(got, "\n  "), strings.Join(want, "\n  "))
	}
}

func itoa(id int64) string {
	return fmt.Sprint(id)
}
