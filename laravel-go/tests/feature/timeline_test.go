package feature_test

import (
	"testing"

	"go.laravel.com/laraveltest"

	"app/tests"
)

// seedTimeline makes user 1 follow users 2 and 3, who wrote posts 11..40
// (2 the odd ids, 3 the even ids). User 1 wrote post 41, and user 4, whom
// nobody follows, wrote posts 1..10 and 42.
func seedTimeline(t *testing.T, client *laraveltest.Client) {
	t.Helper()

	insertUsers(t, client, 1, 2, 3, 4)
	for id := int64(1); id <= 10; id++ {
		insertPost(t, client, id, 4)
	}
	for id := int64(11); id <= 40; id++ {
		insertPost(t, client, id, 2+id%2)
	}
	insertPost(t, client, 41, 1)
	insertPost(t, client, 42, 4)
	insertFollow(t, client, 1, 2)
	insertFollow(t, client, 1, 3)
}

func TestTheTimelineListsPostsOfFollowedUsersNewestFirst(t *testing.T) {
	client := tests.New(t)
	seedTimeline(t, client)

	first := client.GetJSON("/api/users/1/timeline").AssertOK().JSON[postList]()
	assertIDs(t, first.ids(), []int64{40, 39, 38, 37, 36, 35, 34, 33, 32, 31, 30, 29, 28, 27, 26, 25, 24, 23, 22, 21})
	if first.Page != 1 || first.PerPage != 20 {
		t.Errorf("page = %d, per_page = %d, want 1 and 20", first.Page, first.PerPage)
	}

	second := client.GetJSON("/api/users/1/timeline?page=2").AssertOK().JSON[postList]()
	assertIDs(t, second.ids(), []int64{20, 19, 18, 17, 16, 15, 14, 13, 12, 11})

	client.GetJSON("/api/users/1/timeline?page=3").AssertOK().AssertExactJSON(map[string]any{
		"data":     []any{},
		"page":     3,
		"per_page": 20,
	})
}

func TestTheTimelineItemsCarryTheirAuthor(t *testing.T) {
	client := tests.New(t)
	seedTimeline(t, client)

	client.GetJSON("/api/users/1/timeline").AssertOK().AssertJSONPath("data.1", map[string]any{
		"id":         39,
		"body":       "Post 39",
		"created_at": "2026-01-01T00:00:39Z",
		"user":       map[string]any{"id": 3, "name": "User 3", "username": "user3"},
	})
}

func TestTheTimelineLeavesOutTheUsersOwnAndUnfollowedPosts(t *testing.T) {
	client := tests.New(t)
	seedTimeline(t, client)

	for _, path := range []string{"/api/users/1/timeline", "/api/users/1/timeline?page=2"} {
		for _, id := range client.GetJSON(path).AssertOK().JSON[postList]().ids() {
			if id <= 10 || id >= 41 {
				t.Errorf("%s lists post %d, which no followed user wrote", path, id)
			}
		}
	}
}

func TestTheTimelineOfAUserWhoFollowsNobodyIsEmpty(t *testing.T) {
	client := tests.New(t)
	seedTimeline(t, client)

	client.GetJSON("/api/users/4/timeline").AssertOK().AssertExactJSON(map[string]any{
		"data":     []any{},
		"page":     1,
		"per_page": 20,
	})
}

func TestTheTimelineOfAMissingUserIsNotFound(t *testing.T) {
	for _, tc := range []struct {
		name string
		path string
	}{
		{"unknown id", "/api/users/999999/timeline"},
		{"zero", "/api/users/0/timeline"},
		{"not a number", "/api/users/abc/timeline"},
		{"unknown id with an invalid page", "/api/users/999999/timeline?page=abc"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			client := tests.New(t)
			seedTimeline(t, client)

			assertJSONNotFound(t, client.GetJSON(tc.path))
		})
	}
}

func TestTheTimelineRejectsAnInvalidPage(t *testing.T) {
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
			seedTimeline(t, client)

			assertErrorKeys(t, client.GetJSON("/api/users/1/timeline?page="+tc.page), "page")
		})
	}
}
