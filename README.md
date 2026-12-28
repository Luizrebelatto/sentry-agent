# Sentry Agent

Describe a bug in plain language. The agent finds the matching error in Sentry, reads the stack trace, explains the likely cause and, if you approve, opens a GitHub issue.

It is a command-line AI agent with its own ***harness, written from scratch in TypeScript***. There is no agent framework, so you can follow every step from the question to the answer.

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

## Functions

- **Chat about errors:** ask questions and get answers based on your Sentry data.
- **Diagnose a bug:** match a description to a Sentry error, with facts kept apart from guesses.
- **Open a GitHub issue:** without duplicates, and only after you confirm.
- **Write a fix:** in a separate copy of the repository, with a test that reproduces the bug.
- **Open the pull request:** linked to the issue and assigned to you, after you review the diff.

## Components Arquitecture
<img width="1115" height="1807" alt="agent-sentry" src="https://github.com/user-attachments/assets/edab01de-49b1-471f-bc70-0bf23dc37d50" />

#### Workflow

The fixed path from bug to pull request. The model cannot skip a step, change the order or publish anything. It only supplies content, such as the diagnosis and the fix, and the code checks it before moving on.

- **Diagnosis:** turns the model's answer into a validated report, and lets you choose when several errors match.
- **Issue:** drafts the issue, removes sensitive data, looks for duplicates and asks for approval.
- **Fix:** asks the model for a fix, then runs the tests itself, with and without it.
- **Pull request:** shows the diff, asks for approval, pushes the branch, opens the pull request and assigns it.

#### Harness

The code around the model. A model only produces text: it cannot search Sentry or edit a file by itself. The harness sends it the history, runs the tools it asks for, returns the results and repeats until there is an answer or the step limit is reached.

- **Agent loop:** runs that cycle and keeps the history.
- **Model client:** makes one OpenAI call. Tests replace it with a fake model.
- **Sentry tools:** what the model may use to investigate. Read-only.
- **Code tools:** what the model may use to fix the bug: read, search, edit and run the tests.

The chat and the diagnosis only get the Sentry tools, and the fix only gets the code tools.

#### Adapters

The connections to everything outside the agent. Each one hides the details of a service, so the other layers can ask for "create an issue" without knowing how GitHub works.

- **Sentry client:** connects to the Sentry MCP server.
- **GitHub client:** logs in and makes every write to GitHub.
- **Workspace:** a temporary copy of the repository. It blocks paths the model may not touch.
- **Sandbox:** runs the test command in a Docker container.


## Demo

https://github.com/user-attachments/assets/f10633a6-a461-40ed-b25b-4fa5064e90d7


