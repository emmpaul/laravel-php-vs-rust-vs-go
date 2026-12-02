package feature_test

import (
	"strings"
	"testing"
	"time"

	"go.laravel.com/db"
	"go.laravel.com/laraveltest"

	"app/tests"
)

// seedTwentyFivePosts inserts users 1 and 2 and posts 1..25, post i by user ((i-1)%2)+1.
func seedTwentyFivePosts(t *testing.T, client *laraveltest.Client) {
	t.Helper()

	insertUsers(t, client, 1, 2)
	for id := int64(1); id <= 25; id++ {
		insertPost(t, client, id, (id-1)%2+1)
	}
}

func TestListingPostsWithoutAPageReturnsTheTwentyNewest(t *testing.T) {
	client := tests.New(t)
	seedTwentyFivePosts(t, client)

	res := client.GetJSON("/api/posts").AssertOK()
	assertJSONContentType(t, res)

	list := res.JSON[postList]()
	assertIDs(t, list.ids(), []int64{25, 24, 23, 22, 21, 20, 19, 18, 17, 16, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6})
	if list.Page != 1 || list.PerPage != 20 {
		t.Errorf("page = %d, per_page = %d, want 1 and 20", list.Page, list.PerPage)
	}
}

func TestListingTheSecondPageReturnsTheOldestPosts(t *testing.T) {
	client := tests.New(t)
	seedTwentyFivePosts(t, client)

	list := client.GetJSON("/api/posts?page=2").AssertOK().JSON[postList]()

	assertIDs(t, list.ids(), []int64{5, 4, 3, 2, 1})
	if list.Page != 2 || list.PerPage != 20 {
		t.Errorf("page = %d, per_page = %d, want 2 and 20", list.Page, list.PerPage)
	}
}

func TestListingAPageBeyondThePostsReturnsAnEmptyList(t *testing.T) {
	client := tests.New(t)
	seedTwentyFivePosts(t, client)

	client.GetJSON("/api/posts?page=3").AssertOK().AssertExactJSON(map[string]any{
		"data":     []any{},
		"page":     3,
		"per_page": 20,
	})
}

func TestListedPostsCarryTheirAuthorAndTimestamp(t *testing.T) {
	client := tests.New(t)
	seedTwentyFivePosts(t, client)

	client.GetJSON("/api/posts").AssertOK().AssertJSONPath("data.0", map[string]any{
		"id":         25,
		"body":       "Post 25",
		"created_at": "2026-01-01T00:00:25Z",
		"user":       map[string]any{"id": 1, "name": "User 1", "username": "user1"},
	})
}

func TestListingPostsRejectsAnInvalidPage(t *testing.T) {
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

			assertErrorKeys(t, client.GetJSON("/api/posts?page="+tc.page), "page")
		})
	}
}

func TestListingPostsAcceptsTheLastAllowedPage(t *testing.T) {
	client := tests.New(t)

	client.GetJSON("/api/posts?page=10000").AssertOK().AssertExactJSON(map[string]any{
		"data":     []any{},
		"page":     10000,
		"per_page": 20,
	})
}

func TestShowingAPostReturnsItWithItsAuthor(t *testing.T) {
	client := tests.New(t)
	insertUsers(t, client, 7)
	insertPost(t, client, 3, 7)

	res := client.GetJSON("/api/posts/3").AssertOK().AssertExactJSON(map[string]any{
		"id":         3,
		"body":       "Post 3",
		"created_at": "2026-01-01T00:00:03Z",
		"user":       map[string]any{"id": 7, "name": "User 7", "username": "user7"},
	})
	assertJSONContentType(t, res)
}

func TestShowingAMissingPostIsNotFound(t *testing.T) {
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
			insertPost(t, client, 1, 1)

			assertJSONNotFound(t, client.GetJSON("/api/posts/"+tc.id))
		})
	}
}

type createdPost struct {
	ID        int64  `json:"id"`
	Body      string `json:"body"`
	CreatedAt string `json:"created_at"`
	User      struct {
		ID       int64  `json:"id"`
		Name     string `json:"name"`
		Username string `json:"username"`
	} `json:"user"`
}

func TestCreatingAPostReturnsTheStoredPost(t *testing.T) {
	client := tests.New(t)
	insertUsers(t, client, 4)
	older, err := db.Table("posts").InsertGetID(client.Context(), db.Values{
		"user_id": 4, "body": "Older", "created_at": epoch, "updated_at": epoch,
	})
	if err != nil {
		t.Fatal(err)
	}
	client.TravelTo(time.Date(2026, 3, 4, 5, 6, 7, 890_000_000, time.UTC))

	res := client.PostJSON("/api/posts", map[string]any{"user_id": 4, "body": "Hello"}).AssertCreated()
	assertJSONContentType(t, res)
	created := res.JSON[createdPost]()

	res.AssertJSON(map[string]any{
		"body":       "Hello",
		"created_at": "2026-03-04T05:06:07Z",
		"user":       map[string]any{"id": 4, "name": "User 4", "username": "user4"},
	})
	if created.ID == older {
		t.Fatalf("the new post reuses id %d", older)
	}

	shown := client.GetJSON("/api/posts/" + itoa(created.ID)).AssertOK().JSON[createdPost]()
	if shown != created {
		t.Errorf("GET returned %+v, want the 201 body %+v", shown, created)
	}

	list := client.GetJSON("/api/posts").AssertOK().JSON[postList]()
	assertIDs(t, list.ids(), []int64{created.ID, older})
	client.AssertDatabaseHas("posts", db.Values{"id": created.ID, "user_id": 4, "body": "Hello"})
}

func TestCreatingAPostRejectsAnInvalidUserID(t *testing.T) {
	for _, tc := range []struct {
		name string
		body map[string]any
	}{
		{"absent", map[string]any{"body": "Hello"}},
		{"null", map[string]any{"user_id": nil, "body": "Hello"}},
		{"a string", map[string]any{"user_id": "abc", "body": "Hello"}},
		{"naming no user", map[string]any{"user_id": 999999, "body": "Hello"}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			client := tests.New(t)
			insertUsers(t, client, 1)

			assertErrorKeys(t, client.PostJSON("/api/posts", tc.body), "user_id")
			client.AssertDatabaseEmpty("posts")
		})
	}
}

func TestCreatingAPostRejectsAnInvalidBody(t *testing.T) {
	for _, tc := range []struct {
		name string
		body map[string]any
	}{
		{"absent", map[string]any{"user_id": 1}},
		{"null", map[string]any{"user_id": 1, "body": nil}},
		{"empty", map[string]any{"user_id": 1, "body": ""}},
		{"only spaces", map[string]any{"user_id": 1, "body": "   "}},
		{"only ASCII whitespace", map[string]any{"user_id": 1, "body": " \t\n\r"}},
		{"281 characters", map[string]any{"user_id": 1, "body": strings.Repeat("a", 281)}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			client := tests.New(t)
			insertUsers(t, client, 1)

			assertErrorKeys(t, client.PostJSON("/api/posts", tc.body), "body")
			client.AssertDatabaseEmpty("posts")
		})
	}
}

func TestCreatingAPostCountsCharactersNotBytes(t *testing.T) {
	client := tests.New(t)
	insertUsers(t, client, 1)
	body := strings.Repeat("é", 280)

	created := client.PostJSON("/api/posts", map[string]any{"user_id": 1, "body": body}).AssertCreated().JSON[createdPost]()

	if created.Body != body {
		t.Errorf("body has %d bytes, want the 560 bytes sent", len(created.Body))
	}
	client.AssertDatabaseHas("posts", db.Values{"id": created.ID, "body": body})
}

func TestCreatingAPostKeepsSurroundingSpaces(t *testing.T) {
	client := tests.New(t)
	insertUsers(t, client, 1)

	res := client.PostJSON("/api/posts", map[string]any{"user_id": 1, "body": "  hi  "}).AssertCreated()
	res.AssertJSONPath("body", "  hi  ")

	client.AssertDatabaseHas("posts", db.Values{"id": res.JSON[createdPost]().ID, "body": "  hi  "})
}

func TestCreatingAPostFromAnEmptyObjectReportsEveryField(t *testing.T) {
	client := tests.New(t)

	assertErrorKeys(t, client.PostJSON("/api/posts", map[string]any{}), "user_id", "body")
}

func TestCreatingAPostIgnoresUnknownKeys(t *testing.T) {
	client := tests.New(t)
	insertUsers(t, client, 1)

	created := client.PostJSON("/api/posts", map[string]any{"id": 99, "user_id": 1, "body": "Hello"}).AssertCreated().JSON[createdPost]()

	if created.ID == 99 {
		t.Error("the new post took the id 99 from the request")
	}
	client.AssertDatabaseMissing("posts", db.Values{"id": 99})
}
