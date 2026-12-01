/**
 * Client half of the context-limit reminder bundle.
 *
 * Contributes one `conversation.input.dock` entry: a standalone dock card in
 * the composer stack, directly above the input card and beside the shipped
 * todo, goal, and queue cards. The card stays hidden while the session's
 * context is small, appears once usage reaches `warnRatio` of the effective
 * limit, and switches to the error tone once the limit is reached.
 *
 * The card carries the same two remedies the text advises: start a new
 * session, or compact this one. "Compact context" runs the shipped `/compact`
 * human command through the Client command RPC
 * (`remote.commands.execute(sessionId, '/compact', [])`) — the exact path the
 * composer's `/` menu uses — and reports the Host's own outcome text, including
 * the busy, cancelled, and no-history cases. Nothing is written to the session
 * log here; the Host command owns its lifecycle.
 *
 * Usage comes from the `contextPressure` session projection published by
 * `@deepseek-ai/dsh-token-meter`: `projectedTokens` (what the next request's
 * prompt would cost) is preferred over the last provider-reported
 * `pressureTokens`.
 *
 * Thresholds are not hard-coded here: the Host half resolves them from the
 * plugin's `config` (or its `config.json`) and publishes them as an inert JSON
 * data block in the page index, which this module reads at load time.
 */

/** Thresholds used when the page carries no published configuration. */
const DEFAULTS = { limitTokens: 180000, warnRatio: 0.85 }

/** Marker attribute of the data block the Host half injects into the index. */
const DATA_SELECTOR = 'script[type="application/json"][data-dsh-context-limit-reminder]'

/** Locale namespace owning the card's copy. */
const NS = 'context-limit-reminder'

/**
 * Marker the reminder sentence is split on, so the inline action keeps each
 * locale's own word order ("… or compact this context." / "…或压缩上下文。").
 * The shipped composer meter splits its occupancy headline the same way.
 */
const ACTION_SLOT = '\u0000'

const EN = {
  warn: 'Context is at ~{used} of the {limit}-token budget. Start a new session, or \u0000.',
  critical: 'Context is over the {limit}-token budget at ~{used}. Start a new session, or \u0000.',
  'action.compact': 'compact this context',
  'action.compacting': 'compacting…',
  'compact.noChannel': 'This page has no command channel (remote.commands); reload the page.',
  'compact.missing': 'The host command directory has no /compact. Registered: {names}',
  'compact.transport': 'The command could not be sent: {reason}',
  'announce.warn': 'The context is approaching its budget.',
  'announce.critical': 'The context is over its budget.',
}

const ZH = {
  warn: '上下文已用约 {used}（建议上限 {limit}），建议新建会话，或\u0000。',
  critical: '上下文已用约 {used}，已超过建议上限 {limit}，建议新建会话，或\u0000。',
  'action.compact': '压缩上下文',
  'action.compacting': '压缩中…',
  'compact.noChannel': '当前页面没拿到命令通道（remote.commands），请刷新页面。',
  'compact.missing': '宿主命令目录里没有 /compact。已注册：{names}',
  'compact.transport': '命令发送失败：{reason}',
  'announce.warn': '上下文接近建议上限。',
  'announce.critical': '上下文已超过建议上限。',
}

/**
 * Geometry copies the shipped standalone dock card (`TodoPanel.module.css`
 * `.root`): the composer stack owns the vertical rhythm through its 6px gap,
 * so the card adds no margin, and its width subtracts both side clearances and
 * four dock insets from the same axis the input card rides.
 *
 * Surface and elevation ride the shipped dock-card recipe
 * (`--dsw-specific-menu`, `--dsw-elevation-panel`, `--dsw-radius-lg`); the left
 * accent is the only state deviation. Every rule is scoped under the `clr-`
 * prefix, and every token has a neutral fallback so a renamed token degrades
 * instead of collapsing both tones into one.
 */
const STYLES = `
.clr-card {
  box-sizing: border-box;
  display: flex;
  flex: none;
  align-items: flex-start;
  gap: 8px;
  width: calc(
    100% -
    var(--dsh-composer-side-clearance, 16px) -
    var(--dsh-composer-side-clearance, 16px) -
    var(--dsh-composer-dock-inset, 8px) -
    var(--dsh-composer-dock-inset, 8px) -
    var(--dsh-composer-dock-inset, 8px) -
    var(--dsh-composer-dock-inset, 8px)
  );
  max-width: calc(
    var(--dsh-composer-card-max-width, 800px) -
    var(--dsh-composer-dock-inset, 8px) -
    var(--dsh-composer-dock-inset, 8px) -
    var(--dsh-composer-dock-inset, 8px) -
    var(--dsh-composer-dock-inset, 8px)
  );
  margin: 0 auto;
  padding: 7px 11px;
  border: 0;
  border-left: 2px solid var(--dsw-alias-border-l2, currentColor);
  border-radius: var(--dsw-radius-lg, 12px);
  background: var(--dsw-specific-menu, var(--dsw-alias-bg-layer-1));
  backdrop-filter: var(--dsw-menu-backdrop-filter, none);
  box-shadow: var(--dsw-elevation-panel, none);
  color: var(--dsw-alias-label-secondary, var(--dsw-alias-label-primary));
  font-size: 12px;
  line-height: 18px;
}
.clr-warn {
  border-left-color: var(--dsw-alias-state-warn-primary, var(--dsw-alias-border-l2, currentColor));
}
.clr-critical {
  border-left-color: var(--dsw-alias-state-error-primary, var(--dsw-alias-border-l2, currentColor));
}
.clr-dot {
  flex: none;
  width: 6px;
  height: 6px;
  margin-top: 6px;
  border-radius: 50%;
}
.clr-warn .clr-dot {
  background: var(--dsw-alias-state-warn-primary, var(--dsw-alias-label-secondary));
}
.clr-critical .clr-dot {
  background: var(--dsw-alias-state-error-primary, var(--dsw-alias-label-secondary));
}
.clr-body {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.clr-line {
  min-width: 0;
}
.clr-action {
  margin: 0 0 0 6px;
  padding: 0;
  border: 0;
  background: none;
  color: var(--dsw-alias-label-primary, currentColor);
  font: inherit;
  text-decoration: underline;
  text-underline-offset: 2px;
  cursor: pointer;
}
.clr-action:hover {
  text-decoration-thickness: 2px;
}
.clr-action:focus-visible {
  outline: 2px solid var(--dsw-alias-border-l1, currentColor);
  outline-offset: 2px;
  border-radius: 3px;
}
.clr-action[disabled] {
  color: var(--dsw-alias-label-secondary, currentColor);
  text-decoration: none;
  cursor: default;
}
.clr-note {
  min-width: 0;
  overflow-wrap: anywhere;
}
.clr-note-error {
  color: var(--dsw-alias-state-error-primary, var(--dsw-alias-label-secondary));
}
.clr-sr {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
  border: 0;
}
`

/**
 * Compact a token count for the card: `182345` becomes `182K`. Both figures
 * round down, so the warning tone never states the full budget.
 * @param value - token count.
 * @returns the count with one decimal below 100K, whole thousands above.
 */
function formatTokens(value) {
  if (value < 1000) return String(value)
  const thousands = value / 1000
  return `${thousands >= 100 ? Math.floor(thousands) : Math.floor(thousands * 10) / 10}K`
}

/**
 * Merge the published configuration over the defaults, ignoring unusable
 * fields so a hand-edited payload cannot break the card.
 * @param source - parsed page payload.
 * @returns the effective thresholds.
 */
function resolveConfig(source) {
  const input = source !== null && typeof source === 'object' ? source : {}
  const limitTokens = typeof input.limitTokens === 'number' && Number.isFinite(input.limitTokens) && input.limitTokens > 0
    ? Math.round(input.limitTokens)
    : DEFAULTS.limitTokens
  const warnRatio = typeof input.warnRatio === 'number' && Number.isFinite(input.warnRatio) && input.warnRatio > 0 && input.warnRatio <= 1
    ? input.warnRatio
    : DEFAULTS.warnRatio
  return { limitTokens, warnRatio }
}

/**
 * Read the thresholds the Host half published into the page index.
 * @returns the effective thresholds, or the defaults when nothing was published.
 */
function readPublishedConfig() {
  try {
    if (typeof document === 'undefined') return { ...DEFAULTS }
    const block = document.querySelector(DATA_SELECTOR)
    if (block === null) return { ...DEFAULTS }
    return resolveConfig(JSON.parse(block.textContent ?? ''))
  } catch {
    return { ...DEFAULTS }
  }
}

/** Effective thresholds, resolved once per page load. */
const CONFIG = readPublishedConfig()

/** The Client command RPC face, captured from the `remote.commands` service. */
let COMMANDS = null

/**
 * Run the shipped `/compact` command for one session.
 *
 * The `remote.commands.execute` contract: an unanswered RPC reports
 * `{ ok: false, error }`; an unknown or malformed line answers `ok` with an
 * `undefined` value; an admitted line answers `ok` with the Host command's own
 * `{ kind, text }` result. Host handler failures arrive as `kind: 'error'`
 * with human-readable text, so the card shows that text instead of inventing
 * a cause.
 * @param sessionId - the session whose agent runs the command.
 * @returns a normalized outcome for the card.
 */
async function requestCompaction(sessionId) {
  const commands = COMMANDS
  if (commands === null || typeof commands.execute !== 'function') return { kind: 'no-channel' }
  let result
  try {
    result = await commands.execute(sessionId, '/compact', [])
  } catch (error) {
    return { kind: 'transport', reason: error instanceof Error ? error.message : String(error) }
  }
  if (result === null || typeof result !== 'object' || result.ok !== true) {
    const failure = result !== null && typeof result === 'object' && result.error !== null && typeof result.error === 'object'
      ? result.error
      : {}
    return { kind: 'transport', reason: failure.message ?? failure.code ?? 'unknown error' }
  }
  const value = result.value
  if (value === null || typeof value !== 'object' || value.result === undefined) {
    // The Host admitted the call but resolved no command. Ask its catalog what it
    // does offer, so the card can name the actual reason instead of guessing.
    let names = []
    try {
      const listed = await commands.list(sessionId)
      const items = listed !== null && typeof listed === 'object' && listed.ok === true ? listed.value : []
      names = (Array.isArray(items) ? items : [])
        .map(item => (item !== null && typeof item === 'object' ? item.name : item))
        .filter(name => typeof name === 'string' && name.length > 0)
    } catch {
      names = []
    }
    return { kind: 'missing', names }
  }
  const outcome = value.result
  const text = typeof outcome?.text === 'string' && outcome.text.length > 0 ? outcome.text : ''
  return { kind: outcome?.kind === 'error' ? 'error' : 'done', text }
}

window.__ModuleLoader__.load({
  id: 'dsh-context-limit-reminder',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    /**
     * Resolve the budget this session is reminded against: the configured
     * limit, capped by the routed model's capacity when that capacity is
     * smaller.
     * @param capacity - the session's routed context window, when known.
     * @returns the effective limit in tokens.
     */
    function effectiveLimit(capacity) {
      return capacity !== undefined && capacity > 0
        ? Math.min(CONFIG.limitTokens, capacity)
        : CONFIG.limitTokens
    }

    /**
     * The dock entry: renders nothing until the session approaches its budget.
     * The visible card is not a live region — its figures change as the
     * estimate is repriced — so a visually hidden status seat announces the
     * tone once per warn/critical transition instead; the compaction outcome
     * gets its own visible status line.
     * @param props - standard slot props plus the entry's locale seat.
     * @returns the reminder card, or null.
     */
    function ContextLimitReminder({ useProjection, t, sessionId }) {
      const pressure = useProjection('contextPressure')
      // `null` = idle; `{ running, note, tone }` = a compaction attempt or its outcome.
      const [action, setAction] = React.useState(null)

      const used = pressure?.projectedTokens ?? pressure?.pressureTokens
      if (used === undefined || typeof t !== 'function') return null

      const limit = effectiveLimit(pressure?.contextWindow)
      if (used < limit * CONFIG.warnRatio) return null

      const critical = used >= limit
      const running = action !== null && action.running === true
      const params = { used: formatTokens(used), limit: formatTokens(limit) }

      /** Ask the Host to compact this session, then show its own verdict. */
      const compact = () => {
        if (running) return
        setAction({ running: true, note: '', tone: '' })
        void requestCompaction(sessionId).then(
          (outcome) => {
            if (outcome.kind === 'done') {
              setAction({ running: false, note: outcome.text, tone: 'info' })
            } else if (outcome.kind === 'error') {
              setAction({ running: false, note: outcome.text, tone: 'error' })
            } else if (outcome.kind === 'transport') {
              setAction({ running: false, note: t('compact.transport', { reason: outcome.reason }), tone: 'error' })
            } else if (outcome.kind === 'missing') {
              setAction({
                running: false,
                note: t('compact.missing', { names: outcome.names.length > 0 ? outcome.names.slice(0, 8).join(', ') : '—' }),
                tone: 'error',
              })
            } else {
              setAction({ running: false, note: t('compact.noChannel'), tone: 'error' })
            }
          },
          (error) => {
            setAction({
              running: false,
              note: t('compact.transport', { reason: error instanceof Error ? error.message : String(error) }),
              tone: 'error',
            })
          },
        )
      }

      // The localized sentence decides where the action sits; a dictionary that
      // forgot the slot still renders its text with the action appended.
      const [head = '', tail = ''] = t(critical ? 'critical' : 'warn', params).split(ACTION_SLOT)
      const note = running ? t('action.compacting') : (action?.note ?? '')
      const noteError = !running && action?.tone === 'error'

      return h(React.Fragment, null,
        h('style', { key: 'style' }, STYLES),
        h('div', {
          key: 'card',
          className: critical ? 'clr-card clr-critical' : 'clr-card clr-warn',
        },
          h('span', { className: 'clr-dot', 'aria-hidden': true }),
          h('div', { className: 'clr-body' },
            h('span', { className: 'clr-line' },
              head,
              h('button', {
                type: 'button',
                className: 'clr-action',
                disabled: running,
                'aria-busy': running ? 'true' : undefined,
                onClick: compact,
              }, t('action.compact')),
              tail,
            ),
            note === ''
              ? null
              : h('span', {
                className: noteError ? 'clr-note clr-note-error' : 'clr-note',
                role: 'status',
              }, note),
            h('span', { className: 'clr-sr', role: 'status' },
              t(critical ? 'announce.critical' : 'announce.warn')),
          ),
        ),
      )
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(
          () => ctx.locale.register(NS, 'en', EN),
          'context-limit-reminder: English copy',
        )
        ctx.effect(
          () => ctx.locale.register(NS, 'zh', ZH),
          'context-limit-reminder: Chinese copy',
        )
        // The command RPC is optional: without it the card still warns, and the
        // action reports that this installation cannot compact.
        ctx.effect(() => {
          COMMANDS = null
          const dispose = ctx.inject(['remote.commands'], (remoteCtx) => {
            const face = remoteCtx.remote ?? remoteCtx.get('remote')
            COMMANDS = face?.commands ?? null
          })
          return () => {
            COMMANDS = null
            if (typeof dispose === 'function') dispose()
          }
        }, 'context-limit-reminder: command remote')
        ctx.effect(
          () => ctx.slots.inject('conversation.input.dock', () => ctx.slots.register({
            name: 'conversation.input.dock',
            id: 'context-limit-reminder',
            order: 10,
            locale: NS,
          }, ContextLimitReminder)),
          'context-limit-reminder: composer dock entry',
        )
      },
    }
  },
})
