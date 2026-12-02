package feature_test

import (
	"fmt"
	"slices"
	"strings"
	"testing"
	"time"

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

// insertPost inserts post id by userID, with body "Post N", created N seconds after 2026-01-01.
func insertPost(t *testing.T, client *laraveltest.Client, id, userID int64) {
	t.Helper()

	createdAt := epoch.Add(time.Duration(id) * time.Second)
	err := db.Table("posts").Insert(client.Context(), db.Values{
		"id":         id,
		"user_id":    userID,
		"body":       fmt.Sprintf("Post %d", id),
		"created_at": createdAt,
		"updated_at": createdAt,
	})
	if err != nil {
		t.Fatal(err)
	}
}

func insertFollow(t *testing.T, client *laraveltest.Client, followerID, followedID int64) {
	t.Helper()

	err := db.Table("follows").Insert(client.Context(), db.Values{"follower_id": followerID, "followed_id": followedID})
	if err != nil {
		t.Fatal(err)
	}
}

type postList struct {
	Data []struct {
		ID int64 `json:"id"`
	} `json:"data"`
	Page    int `json:"page"`
	PerPage int `json:"per_page"`
}

func (l postList) ids() []int64 {
	ids := []int64{}
	for _, post := range l.Data {
		ids = append(ids, post.ID)
	}

	return ids
}

func assertIDs(t *testing.T, got, want []int64) {
	t.Helper()

	if !slices.Equal(got, want) {
		t.Errorf("ids = %v, want %v", got, want)
	}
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

func itoa(id int64) string {
	return fmt.Sprint(id)
}
