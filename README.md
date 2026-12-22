# Sentry Agent

Ask a question in plain language, and it queries the Sentry API, reads the stack trace and explains what went wrong.

It is also a small **agent harness written from scratch**, with no agent framework, so you can see how each part works.

```console
$ npm run dev -- "explain the error NODE-1"

  → get_issue {"issue":"NODE-1"}
  → get_latest_event {"issue":"NODE-1"}

What happened
  The app threw a TypeError while loading a user profile.

Where
  • File: src/profile.ts, line 42
  • Function: loadProfile
```
