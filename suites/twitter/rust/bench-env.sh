# Benchmark-mode environment shared by bench-migrate.sh and bench-start.sh (sourced, not executed).
# Process variables take precedence over .env, so no hand edits to .env are needed.
export APP_ENV=production
export APP_DEBUG=false
export APP_URL=http://127.0.0.1:8003
export SERVER_HOST=127.0.0.1
export SERVER_PORT=8003
export DB_CONNECTION=postgres
export DATABASE_URL=postgres://bench:bench@127.0.0.1:54329/mt_rust
export DB_MAX_CONNECTIONS=20
export LOG_LEVEL=error
export OTEL_SDK_DISABLED=true
export INERTIA_SSR=false
unset RUST_LOG

bench_binary="target/release/laravel-rust"

bench_build_binary() {
    cargo build --release --locked
}

# The web group encrypts cookies, so the server needs a key even when no .env exists...
bench_ensure_app_key() {
    if [[ -z "${APP_KEY:-}" ]] && ! grep -qE '^APP_KEY=.+' .env 2>/dev/null; then
        APP_KEY="$("$bench_binary" key:generate --show)"
        export APP_KEY
    fi
}
