package feature_test

import (
	"testing"

	"app/tests"
)

// B-HEALTH-01
func TestHealthReportsOKWithoutTouchingTheDatabase(t *testing.T) {
	queries := &queryLog{}
	client := tests.New(t, queries)

	ran := queries.during(func() {
		res := client.GetJSON("/api/health").AssertOK().AssertExactJSON(map[string]any{"status": "ok"})
		assertJSONContentType(t, res)
	})

	assertQueries(t, ran, nil)
}
