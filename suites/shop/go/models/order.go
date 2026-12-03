package models

import (
	"encoding/json"
	"time"

	"go.laravel.com/model"
)

type Order struct {
	ID         int64     `json:"id"`
	UserID     int64     `json:"-"`
	TotalCents int       `json:"total_cents"`
	CreatedAt  time.Time `json:"created_at"`
	UpdatedAt  time.Time `json:"-"`

	User  *User       `json:"user,omitzero" model:"belongs_to"`
	Items []OrderItem `json:"items,omitzero" model:"has_many"`
}

type OrderItem struct {
	ID             int64 `json:"id"`
	OrderID        int64 `json:"-"`
	ProductID      int64 `json:"-"`
	Quantity       int   `json:"quantity"`
	UnitPriceCents int   `json:"unit_price_cents"`

	Product *Product `json:"product,omitzero" model:"belongs_to"`
}

// WithItems loads each order's items in the order they were stored, each with its product.
func WithItems(q *model.Builder[Order]) *model.Builder[Order] {
	return q.WithQuery("items", func(items *model.Builder[OrderItem]) *model.Builder[OrderItem] {
		return items.OrderBy("id").With("product")
	})
}

// The contract's timestamps are whole seconds in UTC with a literal Z...
const timestampLayout = "2006-01-02T15:04:05Z"

func (o Order) MarshalJSON() ([]byte, error) {
	return json.Marshal(struct {
		ID         int64       `json:"id"`
		TotalCents int         `json:"total_cents"`
		CreatedAt  string      `json:"created_at"`
		User       *User       `json:"user,omitzero"`
		Items      []OrderItem `json:"items,omitzero"`
	}{
		ID:         o.ID,
		TotalCents: o.TotalCents,
		CreatedAt:  o.CreatedAt.UTC().Format(timestampLayout),
		User:       o.User,
		Items:      o.Items,
	})
}

// An item shows its product's current price but not its stock, which the
// order resource leaves to the product resource...
func (i OrderItem) MarshalJSON() ([]byte, error) {
	type itemProduct struct {
		ID         int64  `json:"id"`
		Name       string `json:"name"`
		PriceCents int    `json:"price_cents"`
	}

	var product *itemProduct
	if i.Product != nil {
		product = &itemProduct{ID: i.Product.ID, Name: i.Product.Name, PriceCents: i.Product.PriceCents}
	}

	return json.Marshal(struct {
		ID             int64        `json:"id"`
		Quantity       int          `json:"quantity"`
		UnitPriceCents int          `json:"unit_price_cents"`
		Product        *itemProduct `json:"product,omitzero"`
	}{
		ID:             i.ID,
		Quantity:       i.Quantity,
		UnitPriceCents: i.UnitPriceCents,
		Product:        product,
	})
}
