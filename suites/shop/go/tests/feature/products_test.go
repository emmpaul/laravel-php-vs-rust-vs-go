package feature_test

import (
	"testing"

	"go.laravel.com/laraveltest"

	"app/tests"
)

// seedTwentyFiveProducts inserts products 1..25, product N priced 100 + N cents with 1000 + N in stock.
// It inserts them from the highest id down, so only an ORDER BY id lists them in id order.
func seedTwentyFiveProducts(t *testing.T, client *laraveltest.Client) {
	t.Helper()

	for id := int64(25); id >= 1; id-- {
		insertProduct(t, client, id, 100+int(id), 1000+int(id))
	}
}

// B-PLIST-01
func TestListingProductsWithoutAPageReturnsTheTwentyLowestIDs(t *testing.T) {
	client := tests.New(t)
	seedTwentyFiveProducts(t, client)

	res := client.GetJSON("/api/products").AssertOK()
	assertJSONContentType(t, res)

	list := res.JSON[idList]()
	assertIDs(t, list.ids(), []int64{1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20})
	if list.Page != 1 || list.PerPage != 20 {
		t.Errorf("page = %d, per_page = %d, want 1 and 20", list.Page, list.PerPage)
	}
	res.AssertJSONPath("data.0", map[string]any{"id": 1, "name": "Product 1", "price_cents": 101, "stock": 1001})
	res.AssertJSONPath("data.19", map[string]any{"id": 20, "name": "Product 20", "price_cents": 120, "stock": 1020})
}

// B-PLIST-02
func TestListingTheSecondPageOfProductsReturnsTheHighestIDs(t *testing.T) {
	client := tests.New(t)
	seedTwentyFiveProducts(t, client)

	list := client.GetJSON("/api/products?page=2").AssertOK().JSON[idList]()

	assertIDs(t, list.ids(), []int64{21, 22, 23, 24, 25})
	if list.Page != 2 || list.PerPage != 20 {
		t.Errorf("page = %d, per_page = %d, want 2 and 20", list.Page, list.PerPage)
	}
}

// B-PLIST-03
func TestListingAPageBeyondTheProductsReturnsAnEmptyList(t *testing.T) {
	client := tests.New(t)
	seedTwentyFiveProducts(t, client)

	client.GetJSON("/api/products?page=3").AssertOK().AssertExactJSON(map[string]any{
		"data":     []any{},
		"page":     3,
		"per_page": 20,
	})
}

// B-PLIST-04
func TestListingProductsRejectsAnInvalidPage(t *testing.T) {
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

			assertErrorKeys(t, client.GetJSON("/api/products?page="+tc.page), "page")
		})
	}
}

func TestListingProductsAcceptsTheLastAllowedPage(t *testing.T) {
	client := tests.New(t)

	client.GetJSON("/api/products?page=10000").AssertOK().AssertExactJSON(map[string]any{
		"data":     []any{},
		"page":     10000,
		"per_page": 20,
	})
}

// B-PSHOW-01
func TestShowingAProductReturnsItsResource(t *testing.T) {
	client := tests.New(t)
	insertProduct(t, client, 7, 500, 5)
	insertProduct(t, client, 8, 900, 9)

	res := client.GetJSON("/api/products/7").AssertOK().AssertExactJSON(map[string]any{
		"id":          7,
		"name":        "Product 7",
		"price_cents": 500,
		"stock":       5,
	})
	assertJSONContentType(t, res)
}

// B-PSHOW-02
func TestShowingAMissingProductIsNotFound(t *testing.T) {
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
			insertProduct(t, client, 1, 100, 1)

			assertJSONNotFound(t, client.GetJSON("/api/products/"+tc.id))
		})
	}
}
