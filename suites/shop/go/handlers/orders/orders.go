package orders

import (
	"context"
	"math"

	"go.laravel.com/model"
	"go.laravel.com/validation"
	"go.laravel.com/validation/rule"
	"go.laravel.com/web"

	"app/actions"
	"app/models"
)

type StoreOrder struct {
	UserID int64            `json:"user_id"`
	Items  []StoreOrderItem `json:"items"`
}

func (f *StoreOrder) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.UserID, rule.Bail, rule.Required, model.Exists[models.User]()),
		rule.Field(&f.Items, rule.Required, rule.Max(10)),
	)
}

// A StoreOrderItem names its product only by id: the checkout's locking
// select finds out whether the product exists...
type StoreOrderItem struct {
	ProductID int64 `json:"product_id"`
	Quantity  int   `json:"quantity"`
}

func (i *StoreOrderItem) Rules() validation.Rules {
	return validation.For(i,
		rule.Field(&i.ProductID, rule.Required, rule.Func(isOrderedOnce)),
		rule.Field(&i.Quantity, rule.Required, rule.Between(1, 10)),
	)
}

// isOrderedOnce fails a product id that another item of the request also
// names. rule.Distinct only compares values inside one item, so the rule reads
// every item's product_id from the input, counting only JSON integers...
func isOrderedOnce(_ context.Context, field validation.Field) error {
	id, ok := field.Value.(int64)
	if !ok {
		return nil
	}

	items, _ := field.Input()["items"].([]any)
	named := 0
	for _, item := range items {
		values, _ := item.(map[string]any)
		if other, ok := jsonInteger(values["product_id"]); ok && other == id {
			named++
		}
	}
	if named > 1 {
		return field.Fail("The :attribute field has a duplicate value.")
	}

	return nil
}

// jsonInteger returns a decoded JSON number as an int64 when it is a whole
// number that fits. The request decoder reads numbers as float64, and as int64
// past 2^53...
func jsonInteger(value any) (int64, bool) {
	switch number := value.(type) {
	case int64:
		return number, true
	case float64:
		if number == math.Trunc(number) && number >= math.MinInt64 && number < math.MaxInt64 {
			return int64(number), true
		}
	}

	return 0, false
}

func Store(r *web.Request) *web.Response {
	form, err := r.Validate[StoreOrder]()
	if err != nil {
		return web.Fail(err)
	}

	lines := make([]actions.OrderLine, len(form.Items))
	for i, item := range form.Items {
		lines[i] = actions.OrderLine{ProductID: item.ProductID, Quantity: item.Quantity}
	}

	order, err := actions.PlaceOrder(r, form.UserID, lines)
	if err != nil {
		return web.Fail(err)
	}

	return web.Created(order)
}

func Show(r *web.Request) *web.Response {
	order, err := model.Query[models.Order]().With("user").Scope(models.WithItems).FromRoute(r, "order")
	if err != nil {
		return web.Fail(err)
	}

	return web.JSON(order)
}
