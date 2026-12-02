package feature_test

import (
	"testing"

	"app/tests"
)

func TestHealthReportsOK(t *testing.T) {
	client := tests.New(t)

	res := client.GetJSON("/api/health").AssertOK().AssertExactJSON(map[string]any{"status": "ok"})
	assertJSONContentType(t, res)
}
