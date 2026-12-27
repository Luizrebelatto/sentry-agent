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

## Tools
- list_issues: list and search errors on project
- get_issue: error summary: status, events, users, data
- get_latest_event: Exception, stack trace, tags, and breadcrumbs for the most recent event

## How it works

The **model** decides what to do next, but it cannot execute anything. The **harness** is the code around it: it keeps the history, runs the tools and sends the results back.

```mermaid
flowchart TB
    user(["👤 You"])

    subgraph harness["⚙️ Harness"]
        direction TB
        cli["<b>index.ts</b><br/>Question or chat"]
        loop["<b>agent/loop.ts</b><br/>Up to 10 steps"]
        instructions["<b>INSTRUCTIONS</b><br/>Role, rules, format"]
        history[("<b>History</b><br/>Questions, answers,<br/>tool calls, results")]
        llm["<b>llm/openai.ts</b><br/>One model call"]
        tools["<b>tools/index.ts</b><br/>list_issues<br/>get_issue<br/>get_latest_event"]
        client["<b>sentry/client.ts</b><br/>Read-only,<br/>returns summaries"]
        ui["<b>ui/render.ts</b><br/>Formats the answer"]
    end

    openai{{"🧠 OpenAI Responses API"}}
    sentry[("🐞 Sentry API")]

    user -->|"question"| cli
    cli --> loop
    instructions --> loop
    loop <--> history
    loop -->|"instructions + history"| llm
    llm <-->|"tool calls or text"| openai
    tools -.->|"names, descriptions, schemas"| llm
    loop <-->|"tool call / result"| tools
    tools <--> client
    client <-->|"GET + token"| sentry
    loop -->|"final answer"| ui
    ui -->|"formatted answer"| user

    classDef person fill:#ede9fe,stroke:#7c3aed,color:#2e1065
    classDef core fill:#dbeafe,stroke:#2563eb,color:#172554
    classDef data fill:#fef3c7,stroke:#d97706,color:#451a03
    classDef external fill:#dcfce7,stroke:#16a34a,color:#052e16
    class user person
    class cli,loop,llm,tools,client,ui core
    class instructions,history data
    class openai,sentry external
```

`config/env.ts` is not shown: it validates `.env` at startup and supplies the keys and settings to the OpenAI and Sentry clients.

### One question, step by step

```mermaid
sequenceDiagram
    autonumber
    actor You
    participant Agent as Agent loop
    participant AI as OpenAI
    participant Tools
    participant Sentry as Sentry API

    You->>Agent: "Explain the latest error"

    rect rgba(37, 99, 235, 0.10)
        Note over Agent,Sentry: Step 1: find the error
        Agent->>AI: Instructions + question + tool list
        AI-->>Agent: Tool call: list_issues
        Agent->>Tools: Run list_issues
        Tools->>Tools: Validate arguments with Zod
        Tools->>Sentry: GET /issues/
        Sentry-->>Tools: Issues as JSON
        Tools-->>Agent: Short summary
    end

    rect rgba(217, 119, 6, 0.10)
        Note over Agent,Sentry: Step 2: read the stack trace
        Agent->>AI: Full history + result
        AI-->>Agent: Tool call: get_latest_event
        Agent->>Tools: Run get_latest_event
        Tools->>Sentry: GET /issues/{id}/events/latest/
        Sentry-->>Tools: Event as JSON
        Tools-->>Agent: Exception, frames, breadcrumbs
    end

    rect rgba(22, 163, 74, 0.10)
        Note over Agent,AI: Step 3: answer
        Agent->>AI: Full history + result
        AI-->>Agent: Text, no tool call
    end

    Agent-->>You: Formatted explanation
```

## Demo

https://github.com/user-attachments/assets/f10633a6-a461-40ed-b25b-4fa5064e90d7


