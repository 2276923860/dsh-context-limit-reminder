/**
 * Client half of the context-limit reminder bundle.
 *
 * Contributes one `conversation.input.dock` entry: a standalone dock card in
 * the composer stack, directly above the input card and beside the shipped
 * todo, goal, and queue cards. The card stays hidden while the session's
 * context is small, appears once usage reaches `warnRatio` of the effective
 * limit, and switches to the error tone once the limit is reached.
 *
 * Usage comes from the `contextPressure` session projection published by
 * `@deepseek-ai/dsh-token-meter`: `projectedTokens` (what the next request's
 * prompt would cost) is preferred over the last provider-reported
 * `pressureTokens`. This plugin makes no model request and writes nothing to
 * the session log.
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

const EN = {
  warn: 'Context is at ~{used} of the {limit}-token budget. Start a new session and carry the essentials over.',
  critical: 'Context is over the {limit}-token budget at ~{used}. Start a new session to keep working reliably.',
  'announce.warn': 'The context is approaching its budget.',
  'announce.critical': 'The context is over its budget.',
}

const ZH = {
  warn: '上下文已用约 {used}（建议上限 {limit}），建议新建会话，把要点带过去再继续。',
  critical: '上下文已用约 {used}，已超过建议上限 {limit}，建议新建会话后再继续。',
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
.clr-text {
  min-width: 0;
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
     * tone once per warn/critical transition instead.
     * @param props - standard slot props plus the entry's locale seat.
     * @returns the reminder card, or null.
     */
    function ContextLimitReminder({ useProjection, t }) {
      const pressure = useProjection('contextPressure')
      const used = pressure?.projectedTokens ?? pressure?.pressureTokens
      if (used === undefined || typeof t !== 'function') return null

      const limit = effectiveLimit(pressure?.contextWindow)
      if (used < limit * CONFIG.warnRatio) return null

      const critical = used >= limit
      const params = { used: formatTokens(used), limit: formatTokens(limit) }

      return h(React.Fragment, null,
        h('style', { key: 'style' }, STYLES),
        h('div', {
          key: 'card',
          className: critical ? 'clr-card clr-critical' : 'clr-card clr-warn',
        },
          h('span', { className: 'clr-dot', 'aria-hidden': true }),
          h('span', { className: 'clr-text' }, t(critical ? 'critical' : 'warn', params)),
          h('span', { className: 'clr-sr', role: 'status' },
            t(critical ? 'announce.critical' : 'announce.warn')),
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
