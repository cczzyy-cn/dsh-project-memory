/**
 * dsh-project-memory 客户端半边（浏览器）：输入框工具栏的「记忆」按钮与浏览面板。
 *
 * bundle 形态：DSH 的客户端模块系统把本包 `exports["./client"]` 当**经典脚本**
 * 直接送进浏览器，脚本必须调用 `window.__ModuleLoader__.load({ id, factory })`
 * 注册工厂；`id` 必须等于包名（`dsh-project-memory`）。factory 里只能用模块表
 * 提供的 `require`（此处仅 `react`），因此这里手写 `react.createElement`，
 * 不引入 JSX 与打包器。
 *
 * 数据来自**本插件自己的宿主半边**注册的路由（见 lib/index.js）：
 *   GET  /project-memory/list?sessionId=…            → { memories: [...] }
 *   GET  /project-memory/entry?sessionId=…&id=…      → { memory: {...} }
 *   POST /project-memory/forget?sessionId=…&id=…     → { message }
 *
 * 组合里没有 web 服务器（如 headless）时，宿主半边不会注册这些路由；
 * 面板会显示明确的不可用提示，而不是静默空白。
 *
 * 客户端只使用 DSH 的标准 slot props：`sessionId`、`t`、`useTheme`、
 * `useDocumentPortal`。面板通过 document portal 挂到 body，避免被 docked
 * composer 的布局盒裁剪。
 */
window.__ModuleLoader__.load({
  id: 'dsh-project-memory',
  factory: (require) => {
    const module = { exports: {} }
    const exports = module.exports
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })

    const react = require('react')
    const h = react.createElement

    const NS = 'projectMemory'
    const cls = (name) => `pmem-${name}`

    const LIST_PATH = '/project-memory/list'
    const ENTRY_PATH = '/project-memory/entry'
    const FORGET_PATH = '/project-memory/forget'

    const KIND_KEY = {
      user: 'kind.user',
      feedback: 'kind.feedback',
      project: 'kind.project',
      reference: 'kind.reference',
      pitfall: 'kind.pitfall',
    }

    /** Tier name as the user reads it: the panel's own vocabulary, not the store's. */
    const TIER_KEY = {
      repo: 'tier.repo',
      global: 'tier.global',
    }

    const STRINGS = {
      zh: {
        'button': '记忆',
        'buttonTitle': '记忆：浏览项目与全局已保存的记忆',
        'title': '记忆',
        'back': '← 返回列表',
        'loading': '加载中…',
        'noData': '暂无数据',
        'unbound': ' · 未绑定会话',
        'noSession': ' · 无会话',
        'globalNote': ' · 全局记忆（所有仓库通用）',
        'unscoped': ' · 全局',
        'archive': '归档这条记忆',
        'busy': '处理中…',
        'kind.user': '用户',
        'kind.feedback': '纠正',
        'kind.project': '项目',
        'kind.reference': '参考',
        'kind.pitfall': '踩坑',
        'tier.repo': '项目',
        'tier.global': '全局',
        'origin.user-confirmed': '用户确认',
        'origin.agent-observed': 'agent 观察',
        'origin.unknown': '来源未标注',
        'confidence.low': '低置信',
        'confidence.medium': '中置信',
        'confidence.high': '高置信',
        'stale': '待复核',
        'reviewAfter': '复核日期',
        'expiresAt': '过期时间',
        'originLabel': '来源',
        'confidenceLabel': '置信度',
        'empty.global': '全局还没有记忆。跨仓库通用的经验（踩过的坑、解决它的方法）可以写成 `kind: pitfall` 存到这里。',
        'empty.unbound': '面板还没有绑定到本会话，无法确定是哪个仓库（刚重启、或本会话还没发过消息时如此）。在本会话里发一条消息后重开面板。',
        'empty.repo': '这个仓库还没有记忆。让 agent 记住一件事，或直接对它说「记住…」。',
      },
      en: {
        'button': 'Memory',
        'buttonTitle': 'Memory: browse saved project and global memories',
        'title': 'Memory',
        'back': '← Back to list',
        'loading': 'Loading…',
        'noData': 'No data',
        'unbound': ' · session unbound',
        'noSession': ' · no session',
        'globalNote': ' · Global memory (shared by every repository)',
        'unscoped': ' · all paths',
        'archive': 'Archive this memory',
        'busy': 'Working…',
        'kind.user': 'User',
        'kind.feedback': 'Feedback',
        'kind.project': 'Project',
        'kind.reference': 'Reference',
        'kind.pitfall': 'Pitfall',
        'tier.repo': 'Project',
        'tier.global': 'Global',
        'origin.user-confirmed': 'User confirmed',
        'origin.agent-observed': 'Agent observed',
        'origin.unknown': 'Origin unmarked',
        'confidence.low': 'Low confidence',
        'confidence.medium': 'Medium confidence',
        'confidence.high': 'High confidence',
        'stale': 'Needs review',
        'reviewAfter': 'Review after',
        'expiresAt': 'Expires',
        'originLabel': 'Origin',
        'confidenceLabel': 'Confidence',
        'empty.global': 'No global memories yet. Cross-repository lessons (a pitfall and the method that solved it) can be saved here with `kind: pitfall`.',
        'empty.unbound': 'This panel is not bound to the current session, so it cannot tell which repository to show (this happens right after a restart or before the session has sent a message). Send a message in this session, then reopen the panel.',
        'empty.repo': 'No memories for this repository yet. Ask the agent to remember something, or say “remember this…”.',
      },
    }

    /* ------------------------------------------------------------- styles -- */

    // Colours come from the host's published theme tokens; the fallbacks only
    // cover a composition that has not installed the theme stylesheets.
    const CSS = `
.${cls('wrap')} { position: relative; display: inline-flex; z-index: 9999; }
.${cls('button')} {
  box-sizing: border-box;
  display: inline-flex; align-items: center; justify-content: center; gap: 4px;
  height: 28px; padding: 0 10px;
  border: none; border-radius: var(--dsw-radius-sm, 6px);
  background: transparent; color: var(--dsw-alias-label-primary, #1f2328);
  cursor: pointer; font-size: 12px; line-height: 18px;
}
.${cls('button')}:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover, rgba(128,128,128,.12)); }
.${cls('button')}:active:not(:disabled) { background: var(--dsw-alias-interactive-bg-active, rgba(128,128,128,.2)); }
.${cls('button')}[data-open="true"] { background: var(--dsw-alias-interactive-bg-active, rgba(128,128,128,.2)); }
.${cls('count')} {
  min-width: 16px; padding: 0 4px; border-radius: 8px;
  background: var(--dsw-alias-interactive-bg-active, rgba(128,128,128,.2));
  font-size: 10px; text-align: center;
}
.${cls('panel')} {
  position: fixed; z-index: 10000;
  display: flex; flex-direction: column;
  max-height: 60vh; overflow: hidden;
  padding: 4px;
  border: 1px solid var(--dsw-alias-border-l1, rgba(0,0,0,.12));
  border-radius: var(--dsw-radius-lg, 12px);
  background: var(--dsw-alias-bg-overlay, #ffffff);
  backdrop-filter: blur(24px) saturate(140%);
  -webkit-backdrop-filter: blur(24px) saturate(140%);
  box-shadow: 0 6px 24px rgba(0,0,0,.18);
  color: var(--dsw-alias-label-primary, #1f2328);
  font-size: 13px; text-align: left;
}
.${cls('list')} { overflow: auto; min-height: 0; }
.${cls('head')} {
  display: flex; align-items: center; justify-content: space-between;
  gap: 8px; padding: 6px 8px; margin-top: 6px;
  border-top: 1px solid var(--dsw-alias-border-l1, rgba(0,0,0,.12));
}
.${cls('title')} { font-weight: 600; }
.${cls('meta')} { color: var(--dsw-alias-label-secondary, #6b7280); font-size: 11px; }
.${cls('empty')} { color: var(--dsw-alias-label-secondary, #6b7280); padding: 10px 8px; }
.${cls('error')} { color: var(--dsw-alias-state-error-primary, #c0392b); padding: 8px; white-space: pre-wrap; }
.${cls('row')} {
  display: block; width: 100%; text-align: left; cursor: pointer;
  border: 0; background: transparent; color: var(--dsw-alias-label-primary, #1f2328);
  padding: 6px 8px; border-radius: var(--dsw-radius-md, 8px);
  font-size: 13px;
}
.${cls('row')}:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(128,128,128,.12)); }
.${cls('rowTitle')} { display: block; }
.${cls('rowMeta')} { display: block; color: var(--dsw-alias-label-secondary, #6b7280); font-size: 11px; margin-top: 2px; }
.${cls('badge')} {
  display: inline-block; padding: 0 4px; margin-right: 4px;
  border-radius: var(--dsw-radius-sm, 6px);
  background: var(--dsw-alias-interactive-bg-active, rgba(128,128,128,.2)); font-size: 10px;
}
.${cls('tabs')} {
  display: inline-flex; gap: 4px; margin-left: 2px; margin-right: auto;
}
.${cls('tab')} {
  border: 1px solid transparent; background: transparent;
  color: var(--dsw-alias-label-secondary, #6b7280);
  border-radius: var(--dsw-radius-sm, 6px); padding: 2px 8px; cursor: pointer;
  font-size: 11px; line-height: 16px;
}
.${cls('tab')}:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(128,128,128,.12)); }
.${cls('tab')}[data-active='true'] {
  border-color: var(--dsw-alias-border-l1, rgba(0,0,0,.12));
  background: var(--dsw-alias-interactive-bg-active, rgba(128,128,128,.2));
  color: var(--dsw-alias-label-primary, #1f2328);
}
.${cls('detail')} { padding: 8px; }
.${cls('body')} {
  white-space: pre-wrap; word-break: break-word; margin: 6px 0 8px;
  max-height: 220px; overflow: auto;
}
.${cls('danger')} {
  border: 1px solid var(--dsw-alias-state-error-primary, #c0392b);
  background: transparent; color: var(--dsw-alias-state-error-primary, #c0392b);
  border-radius: var(--dsw-radius-sm, 6px); padding: 3px 8px; cursor: pointer; font-size: 11px;
}
.${cls('danger')}:disabled { opacity: .5; cursor: default; }
.${cls('back')} {
  border: 0; background: transparent;
  color: var(--dsw-alias-label-secondary, #6b7280); cursor: pointer;
  font-size: 11px; padding: 0;
}
`

    /* --------------------------------------------------------------- data -- */

    async function getJson(path, params) {
      const query = params === undefined ? '' : `?${new URLSearchParams(params).toString()}`
      const response = await fetch(`${path}${query}`, { headers: { accept: 'application/json' } })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(payload.message ?? `${path} failed with ${response.status}`)
      return payload
    }

    async function postJson(path, params) {
      const query = new URLSearchParams(params).toString()
      const response = await fetch(`${path}?${query}`, {
        method: 'POST',
        headers: { accept: 'application/json' },
      })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(payload.message ?? `${path} failed with ${response.status}`)
      return payload
    }

    /* ---------------------------------------------------------- components -- */

    /**
     * Input-toolbar button plus its drop-up panel.
     * @param props - standard slot props plus locale translation `t`.
     */
    function MemoryButton(props) {
      const sessionId = props?.sessionId
      const t = props.t
      const colorScheme = props.useTheme((snapshot) => snapshot.active.colorScheme)
      const Portal = props.useDocumentPortal()
      const [open, setOpen] = react.useState(false)
      const [list, setList] = react.useState(null)
      const [detail, setDetail] = react.useState(null)
      const [error, setError] = react.useState(null)
      const [busy, setBusy] = react.useState(false)
      // Which tier the list shows. Kept across opens on purpose: someone reading
      // global lessons is usually still reading global lessons next time.
      const [tier, setTier] = react.useState('repo')
      const [panelStyle, setPanelStyle] = react.useState(null)

      // Dismiss like every other popover in the app: a press outside the widget,
      // or Escape, closes it. The panel is portaled to the document body, so it
      // needs its own containment check in addition to the button wrapper's.
      const wrapRef = react.useRef(null)
      const panelRef = react.useRef(null)
      react.useEffect(() => {
        if (!open) return undefined
        const onPointerDown = (event) => {
          const buttonNode = wrapRef.current
          const panelNode = panelRef.current
          if (buttonNode !== null && buttonNode.contains(event.target)) return
          if (panelNode !== null && panelNode.contains(event.target)) return
          setOpen(false)
        }
        const onKeyDown = (event) => {
          if (event.key === 'Escape') setOpen(false)
        }
        document.addEventListener('pointerdown', onPointerDown, true)
        document.addEventListener('keydown', onKeyDown, true)
        return () => {
          document.removeEventListener('pointerdown', onPointerDown, true)
          document.removeEventListener('keydown', onKeyDown, true)
        }
      }, [open])

      // Place the portaled panel against the button that opened it, staying
      // inside the viewport on resize or scroll.
      react.useLayoutEffect(() => {
        if (!open) {
          setPanelStyle(null)
          return undefined
        }
        const update = () => {
          const rect = wrapRef.current?.getBoundingClientRect()
          if (rect === undefined) return
          const viewportWidth = window.innerWidth
          const viewportHeight = window.innerHeight
          const width = Math.min(380, viewportWidth - 16)
          const left = Math.min(Math.max(8, rect.right - width), Math.max(8, viewportWidth - width - 8))
          const bottom = Math.max(8, viewportHeight - rect.top + 8)
          const maxHeight = Math.max(140, Math.min(viewportHeight * 0.6, rect.top - 16))
          setPanelStyle({ left: `${left}px`, bottom: `${bottom}px`, width: `${width}px`, maxHeight: `${maxHeight}px` })
        }
        update()
        window.addEventListener('resize', update)
        window.addEventListener('scroll', update, true)
        return () => {
          window.removeEventListener('resize', update)
          window.removeEventListener('scroll', update, true)
        }
      }, [open])

      const load = react.useCallback(async () => {
        setBusy(true)
        setError(null)
        try {
          setList(await getJson(LIST_PATH, sessionId ? { sessionId } : undefined))
        } catch (failure) {
          setError(String(failure?.message ?? failure))
          setList(null)
        } finally {
          setBusy(false)
        }
      }, [sessionId])

      // Refetch on every open so the panel never shows a stale index.
      react.useEffect(() => {
        if (!open) return
        setDetail(null)
        load()
      }, [open, load])

      const openEntry = react.useCallback(async (memory) => {
        setBusy(true)
        setError(null)
        try {
          const payload = await getJson(ENTRY_PATH, {
            id: memory.id,
            // A row knows its own tier; the host must not have to guess which of the
            // two stores holds an id that both tiers could carry.
            ...(memory.tier ? { target: memory.tier } : {}),
            ...(sessionId ? { sessionId } : {}),
          })
          setDetail(payload.memory)
        } catch (failure) {
          setError(String(failure?.message ?? failure))
        } finally {
          setBusy(false)
        }
      }, [sessionId])

      const forget = react.useCallback(async (memory) => {
        setBusy(true)
        setError(null)
        try {
          await postJson(FORGET_PATH, {
            id: memory.id,
            reason: 'archived from the memory panel',
            ...(memory.tier ? { target: memory.tier } : {}),
            ...(sessionId ? { sessionId } : {}),
          })
          setDetail(null)
          await load()
        } catch (failure) {
          setError(String(failure?.message ?? failure))
        } finally {
          setBusy(false)
        }
      }, [sessionId, load])

      const memories = list?.memories ?? []
      /**
       * Whether the host could really place this session.
       *
       * `resolved: false` means the panel asked without a session the host can
       * locate — right after a restart, before any session has run a step — and
       * the index it is showing belongs to *some* repository, not necessarily
       * this one.
       */
      const unbound = list !== null && list.resolved === false
      const bindingNote = sessionId ? (unbound ? t('unbound') : '') : t('noSession')
      /** Counts per tier, so a global row can never be read as this repository's. */
      const tierCounts = list?.tiers ?? undefined
      /** Rows of the selected tier. */
      const shown = memories.filter((memory) => (memory.tier ?? 'repo') === tier)
      const tabs = list === null
        ? null
        : h(
          'span',
          { className: cls('tabs'), role: 'tablist' },
          ...[
            ['repo', t(TIER_KEY.repo), tierCounts?.repo ?? memories.filter((memory) => (memory.tier ?? 'repo') === 'repo').length],
            ['global', t(TIER_KEY.global), tierCounts?.global ?? memories.filter((memory) => memory.tier === 'global').length],
          ].map(([value, label, count]) => h(
            'button',
            {
              key: value,
              type: 'button',
              role: 'tab',
              className: cls('tab'),
              'data-active': String(tier === value),
              'aria-selected': String(tier === value),
              onClick: () => {
                setTier(value)
                setDetail(null)
              },
            },
            `${label} ${count}`,
          )),
        )
      const button = h(
        'button',
        {
          type: 'button',
          className: cls('button'),
          'data-open': String(open),
          title: t('buttonTitle'),
          'aria-expanded': String(open),
          onClick: () => setOpen((value) => !value),
        },
        t('button'),
        list !== null ? h('span', { className: cls('count') }, String(memories.length)) : null,
      )

      if (!open) {
        return h(
          react.Fragment,
          null,
          h('style', null, CSS),
          h('span', { className: cls('wrap'), 'data-theme': colorScheme, ref: wrapRef }, button),
        )
      }

      const head = h(
        'div',
        { className: cls('head') },
        h('span', { className: cls('title') }, detail === null ? t('title') : detail.id),
        // The tiers belong to the list, so they sit in the bar and vanish once an
        // entry is open.
        detail === null ? tabs : null,
        h(
          'span',
          { className: cls('meta') },
          detail === null
            ? (list === null
                ? ''
                : `${String(list.projectKey ?? '').slice(0, 8)}${bindingNote}`)
            : h('button', { type: 'button', className: cls('back'), onClick: () => setDetail(null) }, t('back')),
        ),
      )

      let body
      if (error !== null) {
        body = h('div', { className: cls('error') }, error)
      } else if (detail !== null) {
        body = h(
          'div',
          { className: cls('detail') },
          h(
            'div',
            { className: cls('meta') },
            `${t(KIND_KEY[detail.kind] ?? detail.kind)} · ${t('originLabel')} ${t(`origin.${detail.origin ?? 'unknown'}`)} · ${t('confidenceLabel')} ${t(`confidence.${detail.confidence ?? 'medium'}`)}`,
            detail.reviewAfter ? ` · ${t('reviewAfter')} ${String(detail.reviewAfter).slice(0, 10)}` : '',
            detail.expiresAt ? ` · ${t('expiresAt')} ${String(detail.expiresAt).slice(0, 10)}` : '',
            detail.stale ? ` · ${t('stale')}${detail.reasons?.length ? ` (${detail.reasons.join(', ')})` : ''}` : '',
            detail.tier === 'global' ? t('globalNote') : '',
            detail.scope ? ` · scope ${detail.scope}` : (detail.tier === 'global' ? '' : t('unscoped')),
            detail.tags?.length ? ` · ${detail.tags.join(' ')}` : '',
          ),
          h('div', { className: cls('body') }, detail.body),
          h(
            'button',
            {
              type: 'button',
              className: cls('danger'),
              // Unbound only blocks a *repository* archive; a global row belongs to
              // no repository, so the host accepts it either way.
              disabled: busy || (unbound && detail.tier !== 'global'),
              onClick: () => forget(detail),
            },
            busy ? t('busy') : t('archive'),
          ),
        )
      } else if (list === null) {
        body = h('div', { className: cls('empty') }, busy ? t('loading') : t('noData'))
      } else if (shown.length === 0) {
        body = h(
          'div',
          { className: cls('empty') },
          tier === 'global'
            ? t('empty.global')
            : (unbound ? t('empty.unbound') : t('empty.repo')),
        )
      } else {
        body = h(
          'div',
          { className: cls('list') },
          ...shown.map((memory) => h(
            'button',
            {
              key: `${memory.tier ?? 'repo'}:${memory.id}`,
              type: 'button',
              className: cls('row'),
              onClick: () => openEntry(memory),
            },
            h('span', { className: cls('rowTitle') }, memory.title),
            h(
              'span',
              { className: cls('rowMeta') },
              h('span', { className: cls('badge') }, t(KIND_KEY[memory.kind] ?? memory.kind)),
              memory.id,
              ` · ${t('originLabel')} ${t(`origin.${memory.origin ?? 'unknown'}`)}`,
              ` · ${t('confidenceLabel')} ${t(`confidence.${memory.confidence ?? 'medium'}`)}`,
              memory.stale ? ` · ${t('stale')}` : '',
              memory.scope ? ` · ${memory.scope}` : '',
              memory.modified ? ` · ${String(memory.modified).slice(0, 10)}` : '',
            ),
          )),
        )
      }

      const panel = h(
        'div',
        {
          ref: panelRef,
          className: cls('panel'),
          role: 'dialog',
          'aria-label': t('title'),
          'data-theme': colorScheme,
          style: panelStyle === null ? { visibility: 'hidden' } : panelStyle,
        },
        body,
        head,
      )

      return h(
        react.Fragment,
        null,
        h('style', null, CSS),
        h('span', { className: cls('wrap'), 'data-theme': colorScheme, ref: wrapRef }, button),
        h(Portal, null, panel),
      )
    }

    /* ---------------------------------------------------------- lifecycle -- */

    /**
     * 客户端插件体：注册词典并把「记忆」按钮挂到输入框右侧。
     * @param ctx - 客户端根上下文。
     */
    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, { zh: STRINGS.zh, en: STRINGS.en }), 'project-memory: locale dictionaries')
      ctx.slots.inject('conversation.input.right', () => ctx.slots.register(
        {
          name: 'conversation.input.right',
          id: 'project-memory-browser',
          order: 20,
          locale: NS,
        },
        MemoryButton,
      ))
    }

    exports.apply = apply
    exports.inject = ['slots', 'locale', 'theme']
    return module.exports
  },
})
