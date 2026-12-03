package feature_test

import (
	"testing"

	"app/tests"
)

func TestTheHomePageRendersTheFeedForTheGoStack(t *testing.T) {
	client := tests.New(t)

	client.Get("/").AssertOK().AssertInertia("Feed").AssertProp("stack", "Go")
}
