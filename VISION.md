# The vision for AiderDesk

AiderDesk is a desktop IDE with its own AI coding agent. Our goal is to make improving the development environment as natural as improving the software you build with it.

A developer should be able to open a project, connect a model and get useful work done. When they notice a step they keep repeating, they should be able to describe it to the agent, review what it builds and use the new capability on their next task. They shouldn't have to fork AiderDesk or wait for us to ship their workflow.

## Who we build for

We build primarily for software engineers who delegate much of the implementation to agents. Their work is deciding what to build, guiding technical choices and judging whether the result is worth shipping. AiderDesk should help them do that across several tasks and projects at once.

Developers who still write much of the code themselves should be able to work alongside their existing editor and decide how much to delegate, one task at a time.

## What the product should make easy

- **Direct work across projects.** Organize the workspace around projects, tasks and subtasks. A conversation is one part of a task. When developers return, they should see what changed, what is still running and which decisions need them.
- **Choose how to work.** Let developers choose models, tools and levels of supervision to suit the task. Make it clear what the agent can do without asking, what context it uses and what it has done.
- **Judge the result.** A passing test suite doesn't tell you whether an interaction feels right. Make it easy to try the change, inspect a diff, request a second opinion and send feedback from the same task. Leave the decision to ship with the developer.
- **Improve the environment as you work.** Help developers find existing capabilities and use the agent to create, test and refine missing ones. A useful customization should be easy to keep in one project or share with others.

## Where a feature belongs

**Prefer extensions for new capabilities. Keep the core responsible for the foundations they share.** Start with the problem a developer faces, then choose the first option below that solves it well.

1. **Reuse what exists.** Check existing features and extensions. If the capability is hard to find, improve discovery. If it's broken, fix it where it lives.
2. **Use configuration, a skill, a command or an agent profile.** A review checklist can be a skill. A reviewer with read-only tools can be a profile. Neither needs a new application mode.
3. **Build an extension.** Choose this when the workflow needs executable logic, tools, event handlers, integrations or UI. Keep repository conventions in a project extension. If the capability is useful across projects, make it reusable and consider sharing it through the [marketplace](https://aiderdesk.dev/extensions).
4. **Fill a specific gap in the extension API.** If the extension needs something the host doesn't expose, identify the smallest useful addition. For example, expose a place for extensions to add actions to a task awaiting review. Keep the choice of review actions in the extension.
5. **Change the core when the responsibility belongs to the host.** Examples include task lifecycle, agent execution, enforcing approval decisions and keeping the base workspace usable without optional extensions. Explain why an extension or a small API addition would be insufficient.

Popularity alone doesn't justify moving a feature into core. An extension can be officially maintained or included by default. Existing code in core is not a precedent for putting similar features there.

### Examples of the boundary

- **Launch a development instance.** The host exposes the task's working directory. A project-specific `/run-dev` command chooses a free port and starts the right application. Other projects shouldn't inherit those launch settings.
- **Review a change.** The host provides access to the diff and supports creating subtasks. An optional review extension can start an independent review with fresh context or offer a project's own verification steps. Opening the diff should stay a direct action.
- **Implement a Jira ticket.** Use an existing MCP server for ticket access where possible. An extension can connect scoping, review and implementation. The team's status names, ticket templates and approval sequence belong with the project.

## Design for the first task and the hundredth

Keep the desktop experience useful without a setup project of its own. Provide sensible defaults and reveal advanced choices where they become relevant. Put review actions near the result and explain permissions where developers choose how much autonomy to grant.

Prefer consistent interactions across projects, even when the available actions differ. Avoid adding a global setting for a decision that belongs to a single project or task. Someone who never enables a capability shouldn't have to learn it to use the rest of AiderDesk.

We aren't trying to recreate every feature of a traditional editor, bundle every integration or prescribe one development process. The goal is to give developers a strong starting point and the means to change it.

## Before proposing or implementing a feature

Use these questions in the [contribution process](CONTRIBUTING.md) and in agent implementation plans:

- What is the developer trying to do, and where does the current experience get in the way?
- What is the smallest change that would make that work easier next time?
- Who needs it: one project, many projects or every installation?
- If it needs core changes, what specifically prevents an extension from solving it today?
- What will someone who doesn't use this feature have to configure, understand or dismiss?
- How will the developer inspect the result, correct it or opt out?
