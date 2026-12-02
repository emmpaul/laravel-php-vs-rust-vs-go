// Canonical Mini Twitter page. Copied unchanged into each app's Inertia pages
// directory and rendered from GET / with a single prop, `stack`.
// Only React, Tailwind classes and fetch: no other import.
import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';

type Author = { id: number; name: string; username: string };

type Post = { id: number; body: string; created_at: string; user: Author };

type PostList = { data: Post[]; page: number; per_page: number };

type FieldErrors = Record<string, string[]>;

type Tab = 'latest' | 'timeline';

type FollowState = 'pending' | 'done' | 'error';

type ListState =
    | { kind: 'loading' }
    | { kind: 'ready'; posts: Post[] }
    | { kind: 'error'; message: string };

const MAX_LENGTH = 280;
const PER_PAGE = 20;

const JSON_HEADERS = { Accept: 'application/json' } as const;
const JSON_POST_HEADERS = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
} as const;

const AVATAR_COLORS = [
    'bg-sky-500',
    'bg-violet-500',
    'bg-emerald-500',
    'bg-amber-500',
    'bg-rose-500',
    'bg-indigo-500',
    'bg-teal-500',
    'bg-fuchsia-500',
] as const;

const STACK_BADGES: Record<string, string> = {
    PHP: 'bg-indigo-100 text-indigo-700 ring-indigo-600/20 dark:bg-indigo-500/15 dark:text-indigo-300 dark:ring-indigo-400/30',
    Go: 'bg-cyan-100 text-cyan-700 ring-cyan-600/20 dark:bg-cyan-500/15 dark:text-cyan-300 dark:ring-cyan-400/30',
    Rust: 'bg-orange-100 text-orange-700 ring-orange-600/20 dark:bg-orange-500/15 dark:text-orange-300 dark:ring-orange-400/30',
};

const DEFAULT_BADGE =
    'bg-zinc-100 text-zinc-700 ring-zinc-600/20 dark:bg-zinc-500/15 dark:text-zinc-300 dark:ring-zinc-400/30';

const dateFormat = new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
});

function codePointLength(text: string): number {
    return Array.from(text).length;
}

function formatDate(iso: string): string {
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? iso : dateFormat.format(date);
}

function initials(name: string): string {
    const letters = name
        .split(/\s+/)
        .filter((part) => part !== '')
        .map((part) => part.charAt(0).toUpperCase());
    return letters.slice(0, 2).join('') || '?';
}

function avatarColor(userId: number): string {
    return AVATAR_COLORS[userId % AVATAR_COLORS.length] ?? 'bg-zinc-500';
}

function parseUserId(value: string): number | null {
    if (!/^\d+$/.test(value)) {
        return null;
    }
    const id = Number(value);
    return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isPost(value: unknown): value is Post {
    return (
        isRecord(value) &&
        typeof value.id === 'number' &&
        typeof value.body === 'string' &&
        typeof value.created_at === 'string' &&
        isRecord(value.user) &&
        typeof value.user.id === 'number' &&
        typeof value.user.name === 'string' &&
        typeof value.user.username === 'string'
    );
}

function isPostList(value: unknown): value is PostList {
    return (
        isRecord(value) && Array.isArray(value.data) && value.data.every(isPost)
    );
}

function extractFieldErrors(value: unknown): FieldErrors {
    const result: FieldErrors = {};
    if (!isRecord(value) || !isRecord(value.errors)) {
        return result;
    }
    for (const [field, messages] of Object.entries(value.errors)) {
        if (Array.isArray(messages)) {
            result[field] = messages.filter(
                (m): m is string => typeof m === 'string',
            );
        }
    }
    return result;
}

function extractMessage(value: unknown): string | null {
    return isRecord(value) && typeof value.message === 'string'
        ? value.message
        : null;
}

async function readJson(response: Response): Promise<unknown> {
    try {
        return await response.json();
    } catch {
        return null;
    }
}

export default function Feed({ stack }: { stack: string }) {
    const [actingInput, setActingInput] = useState('1');
    const actingUserId = parseUserId(actingInput);

    const [tab, setTab] = useState<Tab>('latest');
    const [page, setPage] = useState(1);
    const [list, setList] = useState<ListState>({ kind: 'loading' });
    const [reloadKey, setReloadKey] = useState(0);

    const [body, setBody] = useState('');
    const [posting, setPosting] = useState(false);
    const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
    const [composeError, setComposeError] = useState<string | null>(null);

    const [follows, setFollows] = useState<Record<number, FollowState>>({});

    const remaining = MAX_LENGTH - codePointLength(body);

    // Follow state belongs to the acting user; reset it when they change.
    useEffect(() => {
        setFollows({});
    }, [actingUserId]);

    const listUrl =
        tab === 'latest'
            ? `/api/posts?page=${page}`
            : actingUserId === null
              ? null
              : `/api/users/${actingUserId}/timeline?page=${page}`;

    useEffect(() => {
        if (listUrl === null) {
            setList({
                kind: 'error',
                message: 'Enter a valid user id to see a timeline.',
            });
            return;
        }

        const isTimeline = tab === 'timeline';
        const controller = new AbortController();
        setList({ kind: 'loading' });

        fetch(listUrl, { headers: JSON_HEADERS, signal: controller.signal })
            .then(async (response) => {
                const payload = await readJson(response);
                if (response.status === 404 && isTimeline) {
                    setList({ kind: 'error', message: 'User not found' });
                } else if (!response.ok) {
                    const message = extractMessage(payload);
                    setList({
                        kind: 'error',
                        message: `Could not load posts (HTTP ${response.status})${message ? `: ${message}` : ''}`,
                    });
                } else if (!isPostList(payload)) {
                    setList({
                        kind: 'error',
                        message: 'Unexpected response from the server.',
                    });
                } else {
                    setList({ kind: 'ready', posts: payload.data });
                }
            })
            .catch((error: unknown) => {
                if (!controller.signal.aborted) {
                    setList({
                        kind: 'error',
                        message:
                            error instanceof Error
                                ? `Network error: ${error.message}`
                                : 'Network error',
                    });
                }
            });

        return () => controller.abort();
    }, [listUrl, tab, reloadKey]);

    function switchTab(next: Tab) {
        if (next !== tab) {
            setTab(next);
            setPage(1);
        }
    }

    async function submitPost(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (posting) {
            return;
        }
        setPosting(true);
        setFieldErrors({});
        setComposeError(null);

        try {
            const response = await fetch('/api/posts', {
                method: 'POST',
                headers: JSON_POST_HEADERS,
                body: JSON.stringify({ user_id: actingUserId, body }),
            });
            const payload = await readJson(response);

            if (response.status === 201 && isPost(payload)) {
                setBody('');
                if (tab === 'latest' && page === 1 && list.kind === 'ready') {
                    setList({
                        kind: 'ready',
                        posts: [payload, ...list.posts].slice(0, PER_PAGE),
                    });
                } else if (tab === 'latest' && page === 1) {
                    setReloadKey((key) => key + 1);
                } else {
                    setTab('latest');
                    setPage(1);
                }
            } else if (response.status === 422) {
                const errors = extractFieldErrors(payload);
                setFieldErrors(errors);
                if (Object.keys(errors).length === 0) {
                    setComposeError(
                        extractMessage(payload) ?? 'The post is invalid.',
                    );
                }
            } else {
                setComposeError(`Could not publish (HTTP ${response.status}).`);
            }
        } catch (error: unknown) {
            setComposeError(
                error instanceof Error
                    ? `Network error: ${error.message}`
                    : 'Network error',
            );
        } finally {
            setPosting(false);
        }
    }

    async function follow(authorId: number) {
        setFollows((current) => ({ ...current, [authorId]: 'pending' }));
        try {
            const response = await fetch(`/api/users/${authorId}/follow`, {
                method: 'POST',
                headers: JSON_POST_HEADERS,
                body: JSON.stringify({ follower_id: actingUserId }),
            });
            setFollows((current) => ({
                ...current,
                [authorId]: response.status === 204 ? 'done' : 'error',
            }));
        } catch {
            setFollows((current) => ({ ...current, [authorId]: 'error' }));
        }
    }

    const errorMessages = Object.entries(fieldErrors).flatMap(
        ([field, messages]) =>
            messages.map((message) => ({
                key: `${field}:${message}`,
                message,
            })),
    );
    const posts = list.kind === 'ready' ? list.posts : [];
    const nextDisabled = list.kind !== 'ready' || posts.length < PER_PAGE;
    const prevDisabled = list.kind === 'loading' || page <= 1;

    return (
        <div className="min-h-screen bg-zinc-50 text-zinc-900 antialiased dark:bg-zinc-950 dark:text-zinc-100">
            <header className="sticky top-0 z-10 border-b border-zinc-200 bg-white/80 backdrop-blur dark:border-zinc-800 dark:bg-zinc-900/80">
                <div className="mx-auto flex max-w-2xl flex-wrap items-center justify-between gap-3 px-4 py-3">
                    <div className="flex items-center gap-3">
                        <h1 className="text-xl font-bold tracking-tight">
                            Mini Twitter
                        </h1>
                        <span
                            className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${STACK_BADGES[stack] ?? DEFAULT_BADGE}`}
                        >
                            {stack}
                        </span>
                    </div>
                    <label className="flex items-center gap-2 text-sm text-zinc-600 dark:text-zinc-400">
                        Acting as user
                        <input
                            type="number"
                            min={1}
                            inputMode="numeric"
                            value={actingInput}
                            onChange={(event) =>
                                setActingInput(event.target.value)
                            }
                            className={`w-24 rounded-md border bg-white px-2 py-1 text-zinc-900 shadow-sm outline-none focus:ring-2 focus:ring-sky-500 dark:bg-zinc-800 dark:text-zinc-100 ${
                                actingUserId === null
                                    ? 'border-rose-400 dark:border-rose-500'
                                    : 'border-zinc-300 dark:border-zinc-700'
                            }`}
                        />
                    </label>
                </div>
            </header>

            <main className="mx-auto max-w-2xl px-4 py-6">
                <form
                    onSubmit={submitPost}
                    className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-900"
                >
                    <textarea
                        value={body}
                        onChange={(event) => setBody(event.target.value)}
                        rows={3}
                        placeholder="What's happening?"
                        aria-label="Post body"
                        aria-invalid={errorMessages.length > 0}
                        className="block w-full resize-none rounded-lg border-0 bg-transparent p-1 text-base placeholder:text-zinc-400 focus:ring-0 focus:outline-none dark:placeholder:text-zinc-500"
                    />
                    {(errorMessages.length > 0 || composeError !== null) && (
                        <ul className="mt-2 space-y-1 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">
                            {errorMessages.map(({ key, message }) => (
                                <li key={key}>{message}</li>
                            ))}
                            {composeError !== null && <li>{composeError}</li>}
                        </ul>
                    )}
                    <div className="mt-3 flex items-center justify-end gap-4 border-t border-zinc-100 pt-3 dark:border-zinc-800">
                        <span
                            className={`text-sm tabular-nums ${
                                remaining < 0
                                    ? 'font-semibold text-rose-600 dark:text-rose-400'
                                    : remaining <= 20
                                      ? 'text-amber-600 dark:text-amber-400'
                                      : 'text-zinc-500 dark:text-zinc-400'
                            }`}
                        >
                            {remaining} / {MAX_LENGTH}
                        </span>
                        <button
                            type="submit"
                            disabled={posting}
                            className="rounded-full bg-sky-500 px-5 py-1.5 text-sm font-semibold text-white shadow-sm transition hover:bg-sky-600 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                            {posting ? 'Posting…' : 'Post'}
                        </button>
                    </div>
                </form>

                <nav
                    className="mt-6 flex border-b border-zinc-200 dark:border-zinc-800"
                    aria-label="Feeds"
                >
                    {(['latest', 'timeline'] as const).map((value) => (
                        <button
                            key={value}
                            type="button"
                            onClick={() => switchTab(value)}
                            aria-current={tab === value ? 'page' : undefined}
                            className={`-mb-px flex-1 border-b-2 px-4 py-2.5 text-sm font-semibold transition ${
                                tab === value
                                    ? 'border-sky-500 text-zinc-900 dark:text-zinc-100'
                                    : 'border-transparent text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200'
                            }`}
                        >
                            {value === 'latest' ? 'Latest' : 'Timeline'}
                        </button>
                    ))}
                </nav>

                <section className="mt-4" aria-live="polite">
                    {list.kind === 'loading' && (
                        <ul className="space-y-3" aria-label="Loading">
                            {[0, 1, 2].map((i) => (
                                <li
                                    key={i}
                                    className="flex animate-pulse gap-3 rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900"
                                >
                                    <div className="size-10 shrink-0 rounded-full bg-zinc-200 dark:bg-zinc-800" />
                                    <div className="flex-1 space-y-2 py-1">
                                        <div className="h-3 w-1/3 rounded bg-zinc-200 dark:bg-zinc-800" />
                                        <div className="h-3 w-5/6 rounded bg-zinc-200 dark:bg-zinc-800" />
                                    </div>
                                </li>
                            ))}
                        </ul>
                    )}

                    {list.kind === 'error' && (
                        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-center text-sm font-medium text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
                            {list.message}
                        </div>
                    )}

                    {list.kind === 'ready' && posts.length === 0 && (
                        <div className="rounded-2xl border border-dashed border-zinc-300 p-10 text-center text-sm text-zinc-500 dark:border-zinc-700 dark:text-zinc-400">
                            No posts yet
                        </div>
                    )}

                    {list.kind === 'ready' && posts.length > 0 && (
                        <ul className="space-y-3">
                            {posts.map((post) => {
                                const followState = follows[post.user.id];
                                const isOwn =
                                    actingUserId !== null &&
                                    post.user.id === actingUserId;
                                return (
                                    <li
                                        key={post.id}
                                        className="flex gap-3 rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-900"
                                    >
                                        <div
                                            className={`flex size-10 shrink-0 items-center justify-center rounded-full text-sm font-semibold text-white ${avatarColor(post.user.id)}`}
                                            aria-hidden="true"
                                        >
                                            {initials(post.user.name)}
                                        </div>
                                        <div className="min-w-0 flex-1">
                                            <div className="flex items-start justify-between gap-2">
                                                <div className="min-w-0 text-sm leading-5">
                                                    <span className="font-semibold">
                                                        {post.user.name}
                                                    </span>{' '}
                                                    <span className="text-zinc-500 dark:text-zinc-400">
                                                        @{post.user.username}
                                                    </span>
                                                    <span className="text-zinc-400 dark:text-zinc-600">
                                                        {' '}
                                                        ·{' '}
                                                    </span>
                                                    <time
                                                        dateTime={
                                                            post.created_at
                                                        }
                                                        className="text-zinc-500 dark:text-zinc-400"
                                                    >
                                                        {formatDate(
                                                            post.created_at,
                                                        )}
                                                    </time>
                                                </div>
                                                {!isOwn && (
                                                    <FollowButton
                                                        state={followState}
                                                        disabled={
                                                            actingUserId ===
                                                            null
                                                        }
                                                        onFollow={() =>
                                                            follow(post.user.id)
                                                        }
                                                    />
                                                )}
                                            </div>
                                            <p className="mt-1 text-[15px] leading-6 break-words whitespace-pre-wrap">
                                                {post.body}
                                            </p>
                                        </div>
                                    </li>
                                );
                            })}
                        </ul>
                    )}
                </section>

                <div className="mt-6 flex items-center justify-between">
                    <button
                        type="button"
                        onClick={() => setPage((p) => Math.max(1, p - 1))}
                        disabled={prevDisabled}
                        className="rounded-full border border-zinc-300 bg-white px-4 py-1.5 text-sm font-medium transition hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-zinc-700 dark:bg-zinc-900 dark:hover:bg-zinc-800"
                    >
                        ← Previous
                    </button>
                    <span className="text-sm text-zinc-500 tabular-nums dark:text-zinc-400">
                        Page {page}
                    </span>
                    <button
                        type="button"
                        onClick={() => setPage((p) => p + 1)}
                        disabled={nextDisabled}
                        className="rounded-full border border-zinc-300 bg-white px-4 py-1.5 text-sm font-medium transition hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-zinc-700 dark:bg-zinc-900 dark:hover:bg-zinc-800"
                    >
                        Next →
                    </button>
                </div>
            </main>
        </div>
    );
}

function FollowButton({
    state,
    disabled,
    onFollow,
}: {
    state: FollowState | undefined;
    disabled: boolean;
    onFollow: () => void;
}) {
    if (state === 'done') {
        return (
            <span className="shrink-0 rounded-full border border-zinc-300 px-3 py-1 text-xs font-semibold text-zinc-600 dark:border-zinc-700 dark:text-zinc-300">
                Following
            </span>
        );
    }

    return (
        <button
            type="button"
            onClick={onFollow}
            disabled={disabled || state === 'pending'}
            title={
                state === 'error' ? 'Follow failed, click to retry' : undefined
            }
            className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${
                state === 'error'
                    ? 'bg-rose-100 text-rose-700 hover:bg-rose-200 dark:bg-rose-500/15 dark:text-rose-300'
                    : 'bg-zinc-900 text-white hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300'
            }`}
        >
            {state === 'pending'
                ? 'Following…'
                : state === 'error'
                  ? 'Retry follow'
                  : 'Follow'}
        </button>
    );
}
