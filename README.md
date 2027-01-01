# Herdr configuration

[ushiradineth/herdr-config](https://github.com/ushiradineth/herdr-config) contains a Herdr layout,
mods and the `factory` command for managing project agents in Herdr terminals.

- `home/`: the `herdr-factory` layout, `factory-*` mods, theme, keys and settings.
- `factory/`: the command, its configuration and agent prompts.
- `default.nix`: the Home Manager module exported by this flake.

## Home Manager

Clone this repository to `~/herdr-config`. Add the flake to the owner's configuration:

```nix
inputs.herdr-config.url = "github:ushiradineth/herdr-config";
```

Import and enable its module in Home Manager:

```nix
{
  imports = [ inputs.herdr-config.homeManagerModules.default ];
  programs.herdr-config.enable = true;
  # Optional: an absolute path to a different checkout.
  # programs.herdr-config.checkout = "${config.home.homeDirectory}/herdr-config";
}
```

Activation links `~/.config/herdr-app` to `<checkout>/home`, `~/.config/factory` to
`<checkout>/factory`, and `~/.local/bin/factory` to `<checkout>/factory/factory.mjs`. These are
forced links to the writable checkout, outside the Nix store. Herdr writes into this folder and
reloads edits immediately. Once linked, editing a mod changes the running app without rebuilding.
The module is disabled by default.

The module only creates links; install Herdr and Node.js separately and put `~/.local/bin` on
`PATH`. Jiyu works in `~/jiyu`. Moving an existing Jiyu session to that folder is a separate
migration. Factory state remains in `~/.local/state/factory`, so sessions using older copies of the
command share the same state format.

## Local configuration

This repository is public. Keep personal paths, sectors and other personal values in the optional,
ignored `factory/config.local.json`, next to `config.json`. For example:

```json
{
  "maxWorkers": 2,
  "roles": { "manager": { "effort": "high" } },
  "sectors": { "projects": "Projects" }
}
```

Objects merge recursively by key. `sectors` replaces the whole object, preserving the local order;
it must contain at least one entry. A stored sector absent from the configuration appears under the
first configured sector. `factory config` prints the merged configuration as JSON; the board and
status mods use that command too. An invalid local file stops the command with an error naming it.
`FACTORY_CONFIG` selects another base configuration; its local file is read from the same directory.

The root `.gitignore` allows named root files, `licenses/`, `home/`, and only `config.json`,
`factory.mjs` and `prompts/` inside `factory/`. Add a root allow rule for a new root file or a new
entry directly in `factory/`. `home/.gitignore` controls `home/`, including files in our mods and
layouts. Unknown files directly in `home/`, `home/data/` and local configuration stay ignored.

`"pushes": ["my-project"]` lets the managers of the listed projects run exactly
`git push origin main` in the project's repository without a permission prompt. Every other push
still asks, as do workers, reviewers and Jiyu. A running manager gets an added project at its next
start; a removed one asks again at once.

## Checks and mod development

Run the repository checks with:

```sh
nix flake check
```

Checks cover Nix formatting and linting, Markdown/JSON/YAML formatting, spelling, JavaScript syntax
for every `.mjs` and mod `main.js`, and JSON validity. Both `aarch64-darwin` and `x86_64-linux` have
check outputs; each host runs its native checks. `nix fmt` formats Nix and Markdown/JSON/YAML.
Formatting and spelling leave `home/` and `factory/` alone because Herdr rewrites configuration
files and mods keep their own style. Syntax and JSON checks still cover them.

After changing a mod, run Herdr's checker from `home/`:

```sh
cd home
herdr-app check mods/factory-board
```

Use the name of each changed mod. Herdr may generate ignored support files. `where.js` is copied
into several mods because a mod cannot import another mod's files: change matching copies together.

The layout started as [realtonypark/herdr-factory](https://github.com/realtonypark/herdr-factory)
(MIT, see `licenses/`). Icon attribution is in `home/program-icons/LICENSES.md`.

## Usage limits

- New work stops at the lines in `factory/config.json` (`stopAt`): 80% of the 5-hour and 90% of the
  weekly limit. Reviews and rework stop at 100%. `--anyway` goes ahead.
- Claude's reading comes from the status line of every session factory starts. Each is recorded in
  `~/.local/state/factory-limits`, beside the state folder, because the `home/` mods watch that one
  recursively and would reload at each write.
- Codex's reading comes from its own session logs, so it is only as new as the last Codex run on
  this machine.
- A reading at or past a line blocks until its window resets, however old. One below a line shows as
  unknown after 30 minutes and blocks nothing.
- A cut-off is read from the agent's own session log. A refused request leaves a rate-limit error
  there. An agent stopped mid-task leaves only the notice "Usage limit reached": if a Claude Code
  update rewords it, that agent looks finished again.

## Work hours

Optional `work` settings reserve AI usage for work while a handed Home ticket has an unfinished
holder in the work sector. Days are 1 (Monday) through 7 (Sunday); times use the named zone.

```json
{
  "sectors": { "work": "Work", "projects": "Projects" },
  "work": {
    "sector": "work",
    "days": [1, 2, 3, 4, 5],
    "from": "07:30",
    "to": "15:30",
    "zone": "Asia/Dubai",
    "others": { "seven_day": 70, "before": { "from": "05:30", "five_hour": 40 } }
  }
}
```

Other projects keep one held start, submit, review, rework or sync per task. It starts by itself
when work hours end, the last open work ticket ends, or the project is let through. Running agents
finish as usual. Stop, archive, edit, or closing or holding the task's issue drops its held command;
after edit the manager starts it again. Commands accepted after an issue was closed or held still
wait and run. Finishing a task drops its held command; a task command that passes the hold replaces
the older one. Each manager gets a summary of its own released commands. Digs, new projects,
adoption and hiring are refused during the hold. `--anyway` only passes usage limits.

`factory work` shows the rule, ticket, held commands and exceptions. For a broken live service, the
person or Jiyu can run `factory work let blog "Restore the live service"`;
`factory work let blog --none` removes it. An exception expires at that day's work end. Outside
projects also use the lower weekly line at all times and the lower 5-hour line before work on listed
days. Reviews and rework keep their 100% lines. With no `work` setting, the existing limits and
starts apply.

## Free model (trial)

The `free` role runs a task on OpenCode 2 with a free model, for small tasks in public repositories
only: free models may train on what they see. factory refuses a model for OpenCode whose id doesn't
end in `-free`, and no account or login is used. No plan limits apply to it. macOS only.

No project may use it until you name it. Put your public projects in `factory/config.local.json`:

```json
{ "roles": { "free": { "projects": ["my-public-project"] } } }
```

Any role can carry such a `projects` list: only those projects can use it, and a role without one is
open to all. The local list replaces the one in `config.json`. A project that isn't listed is
refused at `add`, `edit`, `start` and `rework`, and its manager isn't told of the role; a running
manager sees a change to the list when it is next started. Taking a project off doesn't stop its
running agents: use `factory stop`. A listed project's attached repositories are included.

The whole agent runs under one `sandbox-exec` profile (`fenced` in `factory.mjs`). It writes only
its worktree and a private temp and home folder (`~/.local/state/factory-fence/<project>/<task>`,
removed on merge or drop). It reads those, the repository's `.git` and system folders. Its
environment is built from nothing: no ssh agent, credentials or `hc`. So it can't report "ready";
`factory wait` and `status` see it stop.

The fence doesn't cover:

- The internet is open. The agent can send anything it can read: the worktree, all of `.git`
  (unpushed branches, stashes, remote addresses), and the Nix store and `/etc`, which hold some of
  your settings.
- On this Mac, your TCP servers that listen when the agent starts are refused. Servers started
  later, other users' servers and other machines aren't.
- What it writes is read and run outside the fence, by the reviewer and the merge check. Review is
  the gate.
- Don't `hc keep` its terminal: a kept terminal restarts with a command the program in it supplies,
  outside the fence.
- It can't make or change a `.git`, so tests that run `git init` fail there. Nix doesn't work there
  either.
- Apple has deprecated `sandbox-exec`. Probe again after a macOS or OpenCode update.

## Questions on Home

`factory ask`, `raise` and a manager's `chat` accept `--questions <file|->`: a JSON file or stdin.
Jiyu uses the same option on `home say`, `home propose` and `home reply --needs`. Text beside the
option is an optional introduction. Plain text commands still work.

```json
[
  {
    "id": "push",
    "question": "Push the 3 commits up to abc123 to example/repo?",
    "approval": true
  },
  {
    "id": "color",
    "question": "Which color for the marker?",
    "options": [
      { "id": "a", "label": "Orange", "then": "Same as Send" },
      { "id": "b", "label": "Blue", "then": "Stands apart", "suggested": true }
    ],
    "multiple": false
  }
]
```

A set has 1 to 8 questions. Question and option ids use 1 to 32 characters from `[a-z0-9-]`, unique
within the set or question. Question text is 1 to 300 characters. Leave out options for an open
question, or give 2 to 4 options with labels of 1 to 60 characters and optional `then` text of up
to 120. One option may be suggested; `multiple: true` allows several suggestions and picks. Unknown
keys are refused. Approval text needs at least four words; prompts require it to name the action and
target. Approvals take no options or suggestions; the program supplies `yes` and `no`, with one pick
allowed.

`ask` gives Jiyu the ids and options in its terminal, keeping the set out of the person's chat until
raised or delivery fails. After 30 minutes unanswered with Jiyu, it passes to the person unchanged;
time while its issue is on hold or the Mac is asleep does not count. The clock lives only in the
delivery process and starts again from zero if that process restarts. It refuses another question
while one is open. `factory answer` still settles it with text. `raise` passes the set to the person
unchanged, or replaces it with its own `--questions` file. The message keeps a unique `card` id and
`questions`, plus readable text for terminals and the board. `factory status --all` and
`factory home` include the full records as JSON for the screen card.

Only the person can run `factory home answer <card> --answers <file|->`, supplying the whole set. An
unknown caller or failed caller lookup is refused:

```json
{ "color": { "picks": ["b"], "text": "but lighter" }, "push": { "picks": ["no"] } }
```

Answers may contain picks, text, or both. Omitted or empty answers count as skipped; an approval
without a pick counts as no. The asker receives one message with every question and answer,
including skips and the exact approval text. The original message stores `answers` and `answeredAt`.
The answer is stored before it is delivered, to a manager's mail or to Jiyu's inbox, as typed
replies are. A typed reply, `factory answer`, a replacement set in that conversation, or an issue's
Done, Reject or `home complete` closes the card with `closedAt`. An answered or closed card refuses
another answer.

## Digs

`factory dig --project p "<question>"` (the person or Jiyu) returns at once. A small Claude model
(`dig` in the configuration) reads the project, and its answer, cut at 4000 characters, comes to
Jiyu as news. It gets only Read, Grep and Glob, over the project's repository, attached
repositories, worktrees and state folder. `.env*`, `*.pem`, `*.key`, `id_*` and `secrets` folders
are denied. These are Claude Code's own permission rules, not an operating system sandbox.

Three can run at once. One stops after 10 minutes. A dig is lost if its process or the Mac dies, and
new digs follow the same usage lines as new work.

## Messages to managers

A message to a manager is stored in the project's state (`mail`, per manager) before it is typed
into its terminal, and leaves only once `hc send` took it. This covers `factory tell`, `send`,
`answer`, the person's chat and card answers on Home, notices about issues and another manager's
finish. A manager that is working takes it; one at a permission prompt, starting or not running gets
it later. The command succeeds either way and says which.
`factory send <project>[/<manager>] "<text>"` is how managers write to each other. `hc send` still
works, but keeps nothing.

The person's words arrive as their own message, starting `From Home: the person`. All others start
with whose they are, such as `From shop's manager:` or `From Jiyu:`. None carries an `<hc from>`
tag.

During work hours, the person's chat, plain answers and card answers to other projects' managers,
and notices handing issues to them, wait until work ends. The command says `Waits until 15:30.`
using the configured zone; a card counts as answered immediately. Mail is marked by kind when
stored, so a hold also applies to messages that were already waiting. Other mail, including `tell`,
`send`, reports and notices stopping work, goes past these messages. Jiyu's messages and inbox
continue as usual. A message already being typed finishes.

`factory status --all` adds `held: "<mail id>"` to waiting chat entries. `factory home` adds
`held: [{project, manager, id}]` to issues whose handover notices wait. The person or Jiyu can run
`factory home send <id>` to send just that message now; repeating it cannot send it twice. If the
manager is blocked or absent, it stays stored with that exception. Stopping an issue or moving it
away removes its waiting handover notice and keeps the person's words. Letting the project through
or ending the hold releases the remaining messages in order, one at a time.

The process that delivers Jiyu's news also delivers this mail. It tries every few seconds while a
running agent has something waiting, then ends; any `factory` command starts it again. Held mail
keeps it alive with a 15-second pause, including when the manager is absent. `factory status` and
`overview` show mail that has waited more than a minute, excluding mail held for work hours.
Delivery is at least once: a process killed between `hc send` and saving the state sends that
message again. Messages from workers and reviewers are not kept.

## Who is calling

`factory` identifies the caller from its parent processes once per run. Home actions, sector changes
(including `--sector`), `allow`, `deny`, `chat`, `tell`, `send`, `raise`, `take`, `report`, `ask`,
`answer`, `verdict` and `dig` use that identity. Home, sectors and digs are for the person and Jiyu;
Home card answers and command approvals are for the person; chat is for the person and that
project's managers. The other messaging commands keep their existing rights, but refuse an agent
claiming another identity through `HC_TERMINAL_ID`, including clearing it to claim to be the person.

A direct child of Herdr.app is the person. When `herdr-core` is in the ancestry, only the nearest
terminal reported by `hc` determines the caller; a shell without an agent is the person. An app
above the core cannot establish identity. Without a core ancestor, a terminal known to `hc` still
takes precedence; otherwise an ordinary `.app` ancestor establishes the person, even when `hc`
cannot be reached.

Lookup allows three seconds per attempt and retries once. An unknown caller is refused with "Can't
tell who is calling. Run it from its own terminal." Nothing changes. Other commands, including
background delivery, do not perform this lookup. Only refusals about caller identity or permissions
record the time, command, claimed and found identities in `${stateDir}-callers/log.jsonl` (default
`~/.local/state/factory-callers/log.jsonl`), limited to the last 1000 lines. Usage errors do not
enter that log.

`factory repo <id> <folder>` attaches another repository to a project; `factory repo <id> --detach`
gives it up, once its tasks are done or archived, so that another project can adopt it.

## Team repositories

`factory uploads --base dev --pattern '^ABC-[0-9]+$' --message '^ABC-[0-9]+: '` (the person or Jiyu)
makes a project upload reviewed work to a branch on `origin`; nothing merges here. `factory uploads`
shows the rules. Factory works in its own clone at `<workspacesDir>/<project>/_repo` (attached
repositories: `_repo-<id>`). Your checkout can be anywhere, on any branch, with work in progress;
factory only reads it. The clone uses its origin, resolved Git identity and SSH command, fetches the
base from the host, and disables ordinary push. Factory skips hooks in its clones. These are
accident guards, not a security boundary.

With uploads on, `factory uploads --from <folder> [--repo <id>] --project p` (the person or Jiyu)
switches a repository to a clone of that checkout, with the same origin. Tasks, dirty worktrees,
upload records and manager sessions carry over. Agents stop; the lead reopens unless `--no-open`.
For an attached repository, only its task agents stop. The previous folder is kept; replacing an own
clone keeps the previous one beside it as `_repo*-old-<id>`. Retry the same command after an
interrupted switch; it resumes or gives a recovery instruction. Existing projects using a clone in
`projectsDir` keep working until switched. `--none` turns uploads off, restores push addresses and
leaves the project in its current repository; it drops the branch and base of unfinished tasks.

Each task has one branch, the only one it can push:

1. `factory add abc-12 --issue <n> --branch ABC-12 ...`: it must match the pattern and not be the
   base. `factory edit` can change it until the task starts.
2. `factory start` uses the branch if this project uploaded it and nobody moved it since, or else
   the fetched base. It refuses a branch of that name that isn't ours.
3. After review the manager runs `factory ask` with task, branch, message and summary. After the
   person's yes, Jiyu runs `factory upload abc-12 --message "ABC-12: add search"` (`--dry`
   previews): one commit with your Git identity, without `.factory-report.md`.

If an upload conflicts with an earlier upload of the branch, run
`factory add <new task> --replaces <old task> --branch <same>`; if it conflicts with the base,
`factory sync <task>`. A task from before uploads were on has no branch: add it again.
