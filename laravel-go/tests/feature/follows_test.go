package feature_test

import (
	"sync"
	"testing"

	"go.laravel.com/db"

	"app/tests"
)

func TestFollowingAUserAddsTheirPostsToTheTimeline(t *testing.T) {
	client := tests.New(t)
	insertUsers(t, client, 1, 2)
	insertPost(t, client, 1, 2)

	client.PostJSON("/api/users/2/follow", map[string]any{"follower_id": 1}).AssertNoContent()

	client.AssertDatabaseHas("follows", db.Values{"follower_id": 1, "followed_id": 2})
	assertIDs(t, client.GetJSON("/api/users/1/timeline").AssertOK().JSON[postList]().ids(), []int64{1})
}

func TestFollowingTwiceKeepsOneFollow(t *testing.T) {
	client := tests.New(t)
	insertUsers(t, client, 1, 2)

	client.PostJSON("/api/users/2/follow", map[string]any{"follower_id": 1}).AssertNoContent()
	client.PostJSON("/api/users/2/follow", map[string]any{"follower_id": 1}).AssertNoContent()

	client.AssertDatabaseCount("follows", 1)
}

func TestConcurrentIdenticalFollowsAllSucceed(t *testing.T) {
	client := tests.New(t)
	insertUsers(t, client, 1, 2)

	var wg sync.WaitGroup
	for range 10 {
		wg.Go(func() {
			client.PostJSON("/api/users/2/follow", map[string]any{"follower_id": 1}).AssertNoContent()
		})
	}
	wg.Wait()

	client.AssertDatabaseCount("follows", 1)
}

func TestFollowingAMissingUserIsNotFound(t *testing.T) {
	for _, tc := range []struct {
		name string
		path string
		body map[string]any
	}{
		{"unknown id", "/api/users/999999/follow", map[string]any{"follower_id": 1}},
		{"zero", "/api/users/0/follow", map[string]any{"follower_id": 1}},
		{"not a number", "/api/users/abc/follow", map[string]any{"follower_id": 1}},
		{"unknown id with an invalid follower", "/api/users/999999/follow", map[string]any{"follower_id": "abc"}},
		{"unknown id without a follower", "/api/users/999999/follow", map[string]any{}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			client := tests.New(t)
			insertUsers(t, client, 1)

			assertJSONNotFound(t, client.PostJSON(tc.path, tc.body))
			client.AssertDatabaseEmpty("follows")
		})
	}
}

func TestFollowingRejectsAnInvalidFollower(t *testing.T) {
	for _, tc := range []struct {
		name string
		body map[string]any
	}{
		{"absent", map[string]any{}},
		{"null", map[string]any{"follower_id": nil}},
		{"a string", map[string]any{"follower_id": "abc"}},
		{"naming no user", map[string]any{"follower_id": 999999}},
		{"the followed user", map[string]any{"follower_id": 2}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			client := tests.New(t)
			insertUsers(t, client, 1, 2)

			assertErrorKeys(t, client.PostJSON("/api/users/2/follow", tc.body), "follower_id")
			client.AssertDatabaseEmpty("follows")
		})
	}
}
