# dsh-context-limit-reminder

A DeepSeek Harness plugin that reminds you to start a new session before the
current one fills its context.

It draws a small card directly above the message composer. The card stays
hidden while the session is small, turns amber when usage reaches 85% of your
budget, and turns red once the budget is spent — so you can carry the
essentials into a new session while you still have room to think.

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

| Effective budget | Amber from | Red from |
|---|---|---|
| 180K default (window ≥ 180K) | ~153K | 180K |
| 128K model window (capped) | ~109K | 128K |

## Where it appears

As a standalone dock card in the composer stack, above the input card and in
the same rhythm as the shipped todo, goal, and queue cards: same surface,
width axis, and elevation, with a warn/error left accent as the only state cue.
It exists in the Web GUI only.

There is no dismiss button and no action button — the shell already owns the
new-session control, and the card stays until usage drops below the budget
again (a new session, or compaction).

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

## Limits and risks

- The numbers are the token meter's estimate anchored on provider usage, not a
  billing record; the card says "~" for that reason. CJK text and large JSON
  schemas are underpriced by the fixed heuristic, so real usage can be higher
  than shown.
- It makes no model request, adds no prompt text, writes no session event, and
  keeps no state of its own.
- Stock CLI and ACP carriers have no browser page, so nothing is displayed
  there and the defaults apply.
- Turning the plugin off removes the card; nothing else changes.

## Compatibility

Developed against DeepSeek Harness `0.2.2-rc.5` using the public plugin surface:
slot registration (`conversation.input.dock`), the Client locale service, the
`contextPressure` session projection, and `webServer.tapIndex`. Not affiliated
with or endorsed by DeepSeek.

## License

MIT — see [LICENSE](LICENSE).
