package actions

import (
	"cmp"
	"context"
	"fmt"
	"net/http"
	"slices"
	"time"

	"go.laravel.com/date"
	"go.laravel.com/db"
	"go.laravel.com/model"
	"go.laravel.com/validation"
	"go.laravel.com/web"

	"app/models"
)

// An OrderLine asks for a quantity of one product. The lines of an order name
// distinct products.
type OrderLine struct {
	ProductID int64
	Quantity  int
}

// PlaceOrder sells the lines to the user in one transaction and returns the
// stored order with its user and items. It locks the products in id order,
// so concurrent orders queue on the rows they share and never deadlock. An
// unknown product is a 422 on its item, and a line asking for more than the
// stock is a 409; both leave the database untouched.
func PlaceOrder(ctx context.Context, userID int64, lines []OrderLine) (models.Order, error) {
	orderID, err := db.TransactionValue(ctx, func(ctx context.Context) (int64, error) {
		products, err := lockProducts(ctx, lines)
		if err != nil {
			return 0, err
		}

		if err := checkAvailability(lines, products); err != nil {
			return 0, err
		}

		return storeOrder(ctx, userID, lines, products)
	})
	if err != nil {
		return models.Order{}, err
	}

	order, err := model.Query[models.Order]().With("user").Scope(models.WithItems).Find(ctx, orderID)
	if err != nil {
		return models.Order{}, fmt.Errorf("reading back order %d: %w", orderID, err)
	}

	return order, nil
}

// lockProducts returns the products the lines name, by id, locked until the
// transaction ends.
func lockProducts(ctx context.Context, lines []OrderLine) (map[int64]models.Product, error) {
	ids := make([]int64, len(lines))
	for i, line := range lines {
		ids[i] = line.ProductID
	}

	locked, err := model.Query[models.Product]().
		WhereIn("id", ids).
		OrderBy("id").
		LockForUpdate().
		Get(ctx)
	if err != nil {
		return nil, fmt.Errorf("locking the ordered products: %w", err)
	}

	products := make(map[int64]models.Product, len(locked))
	for _, product := range locked {
		products[product.ID] = product
	}

	return products, nil
}

// checkAvailability reports every line whose product doesn't exist, and
// otherwise the first line asking for more than its product's stock.
func checkAvailability(lines []OrderLine, products map[int64]models.Product) error {
	var unknown validation.Errors
	for i, line := range lines {
		if _, ok := products[line.ProductID]; !ok {
			field := fmt.Sprintf("items.%d.product_id", i)
			unknown.Add(field, "The selected "+field+" is invalid.")
		}
	}
	if len(unknown) > 0 {
		return &web.InputError{Fields: unknown}
	}

	for _, line := range lines {
		if product := products[line.ProductID]; line.Quantity > product.Stock {
			return web.Errorf(http.StatusConflict, "Product %d has only %d left in stock.", product.ID, product.Stock)
		}
	}

	return nil
}

// storeOrder takes the lines out of stock in ascending product id order,
// then stores the order and its items at the prices just read, and returns
// the order's id. The stock updates and the order share one timestamp.
func storeOrder(ctx context.Context, userID int64, lines []OrderLine, products map[int64]models.Product) (int64, error) {
	// Decrement would stamp updated_at itself, at the connection's time
	// precision, which the test harness's connection doesn't share...
	now := date.Now(ctx).UTC().Truncate(time.Second)
	ascending := slices.SortedFunc(slices.Values(lines), func(a, b OrderLine) int {
		return cmp.Compare(a.ProductID, b.ProductID)
	})
	for _, line := range ascending {
		_, err := model.Query[models.Product]().
			WhereEq("id", line.ProductID).
			Update(ctx, db.Values{"stock": db.Raw("stock - ?", line.Quantity), "updated_at": now})
		if err != nil {
			return 0, fmt.Errorf("taking product %d out of stock: %w", line.ProductID, err)
		}
	}

	total := 0
	for _, line := range lines {
		total += line.Quantity * products[line.ProductID].PriceCents
	}

	orderID, err := db.Table("orders").InsertGetID(ctx, db.Values{
		"user_id":     userID,
		"total_cents": total,
		"created_at":  now,
		"updated_at":  now,
	})
	if err != nil {
		return 0, fmt.Errorf("storing an order for user %d: %w", userID, err)
	}

	items := make([]db.Values, len(lines))
	for i, line := range lines {
		items[i] = db.Values{
			"order_id":         orderID,
			"product_id":       line.ProductID,
			"quantity":         line.Quantity,
			"unit_price_cents": products[line.ProductID].PriceCents,
		}
	}
	if err := db.Table("order_items").Insert(ctx, items...); err != nil {
		return 0, fmt.Errorf("storing the items of order %d: %w", orderID, err)
	}

	return orderID, nil
}
