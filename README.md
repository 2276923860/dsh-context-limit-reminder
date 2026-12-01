# dsh-context-limit-reminder

A DeepSeek Harness plugin that reminds you to start a new session before the
current one fills its context.

It draws a small card directly above the message composer. The card stays
hidden while the session is small, turns amber when usage reaches 85% of your
budget, and turns red once the budget is spent — so you can carry the
essentials into a new session while you still have room to think.

The card offers the same two remedies its text names: start a new session, or
compact this one. The words **compact this context** in that sentence are the
action: clicking them runs the shipped `/compact` command, so the older history
becomes one summary and the current session keeps going.

## What it does

- Reads the `contextPressure` session projection that
  `@deepseek-ai/dsh-token-meter` already publishes for the open session:
  `projectedTokens` (what the next request would cost) is preferred, with the
  last provider-reported `pressureTokens` as the fallback.
- Renders nothing while the session is small, an amber card once usage reaches
  `warnRatio` of the effective budget, and the same card in the error tone once
  the budget is reached.
- Caps the budget at the routed model's context window when that window is
  smaller, so a 128K model is still reminded instead of never.
- Runs `/compact` for the open session from the card and reports the Host's own
  outcome text below the reminder.

| Effective budget | Amber from | Red from |
|---|---|---|
| 180K default (window ≥ 180K) | ~153K | 180K |
| 128K model window (capped) | ~109K | 128K |

## Where it appears

As a standalone dock card in the composer stack, above the input card and in
the same rhythm as the shipped todo, goal, and queue cards: same surface,
width axis, and elevation, with a warn/error left accent as the only state cue.
It exists in the Web GUI only.

The card has one control and no dismiss button: the action is the words
**compact this context** (`压缩上下文` in Chinese), inline in the reminder
sentence, so the sentence itself is what you click. The shell already owns the
new-session control, and the card stays until usage drops below the budget
again (a new session, or compaction).

## Compact from the card

Clicking **compact this context** sends `/compact` for the current session
through the Client command RPC
(`remote.commands.execute(sessionId, '/compact', [])`) — the same path the
composer's `/` menu uses. Builds that expose no `remote` service on the Client
Context fall back to the session facade (`ISession.command('/compact')`), which
uses the same Host command and reports only that it matched, so the condensed
counts appear in the conversation's own compaction card instead. Nothing is
reimplemented here: the command package owns the whole operation, and its
lifecycle stays in the session log.

What you see after a click:

| Host outcome | Card shows |
|---|---|
| Older span condensed | `Compacted N history items (~T tokens).` |
| Nothing to condense yet | `No compactable history yet.` |
| Agent mid-turn, or a compaction already running | the Host's `Compaction is unavailable because …` text |
| `/compact` not mounted in this profile | `This installation has no /compact command.` |
| The RPC itself failed | `The command could not be sent: …` |

While the request is in flight a `compacting…` line appears under the sentence
and the action is disabled. Failed attempts re-enable it, so a busy session can
be retried once its turn ends. The result line is a live region; the reminder
sentence itself still announces tone changes only.

## Install

The bundle is a plain package directory: no build step, no dependencies.

1. Open **Settings → Plugins → Add plugin** and choose this directory.
2. Refresh the browser page so the Client half loads.

From an agent or a tooling session, the same step is one `plugin_manager`
`install_bundle` call with the absolute directory as `target`.

## Configure the thresholds

Two numbers drive everything:

| Key | Meaning | Default |
|---|---|---|
| `limitTokens` | suggested token budget (whole number > 0) | `180000` |
| `warnRatio` | fraction of the effective budget that shows the card, in `(0, 1]` | `0.85` |

Sources are merged field by field, later wins:

1. built-in defaults (`DEFAULTS` in `index.js` and `client.js`);
2. `config.json` in this directory;
3. the row's `config:` in `cordis.patch.yml`, which takes precedence when your
   profile passes row config to a bundle that declares no `Config` schema.

The usual change is `config.json`:

```json
{
  "limitTokens": 150000,
  "warnRatio": 0.9
}
```

Or per profile, in the patch layer:

```yaml
- insert:
    - id: context-limit-reminder
      name: dsh-context-limit-reminder
      config:
        limitTokens: 150000
        warnRatio: 0.9
```

Invalid values are ignored and fall through to the next source, so a typo can
never make the reminder silently disappear. Reload the page after a change:
the Host half publishes the resolved numbers into the page index as one inert
JSON data block, and the Client half reads it at load time.

## How it decides

- The effective budget is `min(limitTokens, contextWindow)`.
- Figures round down, so the amber state never states the full budget.
- The visible card is not a live region (its figures are repriced as the
  estimate changes); a visually hidden status seat announces the tone once per
  amber/red transition.
- The inline action has its own state machine: idle → `compacting…` →
  the Host's verdict. It never invents a result and never holds the click
  after a failure.

## Limits and risks

- The numbers are the token meter's estimate anchored on provider usage, not a
  billing record; the card says "~" for that reason. CJK text and large JSON
  schemas are underpriced by the fixed heuristic, so real usage can be higher
  than shown.
- The card itself makes no model request, adds no prompt text, and keeps no
  state of its own. Compaction is different: a click runs `/compact`, whose
  summary costs one auxiliary model request, replaces the older span with a
  checkpoint, and cannot be undone. Read the summary before you keep working.
- `/compact` only runs while the agent is idle; mid-turn clicks report the
  Host's busy message instead of queueing.
- Stock CLI and ACP carriers have no browser page, so nothing is displayed
  there and the defaults apply.
- Turning the plugin off removes the card; nothing else changes.

## Compatibility

Developed against DeepSeek Harness `0.2.2-rc.5` using the public plugin
surface: slot registration (`conversation.input.dock`), the Client locale
service, the `contextPressure` session projection, `webServer.tapIndex`, and
the Client command RPC (`remote.commands.execute`) that the `/` menu itself
uses. It needs a DSH that mounts `dsh-command-compact` for the compact action;
the shipped `dsh-base` bundle does. Not affiliated with or endorsed by
DeepSeek.

## License

MIT — see [LICENSE](LICENSE).
