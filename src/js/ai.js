// AI summary of the current diff using Google Gemini.
// Free tier: requests go through our proxy (fixed model, shared quota).
// Own key: requests go straight from the browser to Google.
import { $, t, h, icon, esc, store, toast, copyText, openDialog, CFG, LANG } from './util.js';
import { buildRequest, FREE_MAX_DIFF_CHARS, OWN_MAX_DIFF_CHARS } from './ai-prompt.js';
import { unifiedPatch } from './diff-core.js';

const FREE_LABEL = 'Gemini 3.5 Flash Lite';
const DEFAULT_OWN_MODEL = 'gemini-flash-latest';
const MODEL_SUGGESTIONS = ['gemini-flash-latest', 'gemini-flash-lite-latest', 'gemini-pro-latest', 'gemini-3.5-flash-lite', 'gemini-3.5-flash'];
const RE_MODEL = /^[A-Za-z0-9._-]{1,80}$/;

let box;
let out;
let runBtn;
let stopBtn;
let copyBtn;
let modelEl;
let ctrl = null;
let text = '';
let ctxRef;

function ownKey() {
  const k = store.get('gkey', '');
  return typeof k === 'string' ? k.trim() : '';
}
function ownModel() {
  const m = store.get('gmodel', DEFAULT_OWN_MODEL);
  return typeof m === 'string' && RE_MODEL.test(m) ? m : DEFAULT_OWN_MODEL;
}

/** Minimal, safe Markdown renderer (input is escaped first). */
export function md(src) {
  const inline = (s) =>
    esc(s)
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[\s(])\*([^*\s][^*]*)\*(?=[\s).,;:!?]|$)/g, '$1<em>$2</em>');
  const lines = src.replace(/\r/g, '').split('\n');
  let html = '';
  let list = '';
  let code = null;
  let para = [];
  const flushPara = () => {
    if (para.length) html += '<p>' + para.map(inline).join('<br>') + '</p>';
    para = [];
  };
  const closeList = () => {
    if (list) html += `</${list}>`;
    list = '';
  };
  for (const line of lines) {
    if (code !== null) {
      if (/^\s*```/.test(line)) {
        html += '<pre><code>' + esc(code.join('\n')) + '</code></pre>';
        code = null;
      } else code.push(line);
      continue;
    }
    if (/^\s*```/.test(line)) {
      flushPara();
      closeList();
      code = [];
      continue;
    }
    let m;
    if ((m = /^(#{1,6})\s+(.*)$/.exec(line))) {
      flushPara();
      closeList();
      html += '<h3>' + inline(m[2].replace(/\s*#+\s*$/, '')) + '</h3>';
    } else if ((m = /^(\s*)(?:[-*•]|(\d+)[.)])\s+(.*)$/.exec(line))) {
      flushPara();
      const kind = m[2] ? 'ol' : 'ul';
      if (list !== kind && !(list && m[1].length >= 2)) {
        closeList();
        html += `<${kind}>`;
        list = kind;
      }
      html += `<li${m[1].length >= 2 ? ' class="l1"' : ''}>` + inline(m[3]) + '</li>';
    } else if (!line.trim()) {
      flushPara();
      closeList();
    } else {
      closeList();
      para.push(line);
    }
  }
  if (code !== null) html += '<pre><code>' + esc(code.join('\n')) + '</code></pre>';
  flushPara();
  closeList();
  return html;
}

async function* sse(resp) {
  const reader = resp.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let idx;
    while ((idx = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, idx).replace(/\r$/, '');
      buf = buf.slice(idx + 1);
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (!data || data === '[DONE]') continue;
      try {
        yield JSON.parse(data);
      } catch {
        /* ignore malformed chunk */
      }
    }
  }
}

let paintId = 0;
function paint() {
  cancelAnimationFrame(paintId);
  paintId = 0;
  if (text) out.innerHTML = md(text);
}
/** Streamed chunks are drawn at most once per frame. */
function paintSoon() {
  if (!paintId) paintId = requestAnimationFrame(paint);
}

function closePanel(focus) {
  if (ctrl) ctrl.abort();
  box.hidden = true;
  const btn = $('#btn-ai');
  btn.setAttribute('aria-expanded', 'false');
  if (focus) btn.focus();
}

function setRunning(on) {
  runBtn.hidden = on;
  stopBtn.hidden = !on;
  copyBtn.hidden = on || !text;
  box.setAttribute('aria-busy', String(on));
  // announce the finished summary once instead of every streamed fragment
  out.setAttribute('aria-live', on ? 'off' : 'polite');
}

function showMessage(msg, withKeyButton) {
  out.replaceChildren(h('p', { class: 'hint warn' }, msg));
  if (withKeyButton) {
    out.append(h('button', { type: 'button', class: 'btn', onclick: openSettings }, h('span', { html: icon('key') }), t('ai.useKey')));
  }
}

function refreshBadge() {
  modelEl.textContent = ownKey() ? t('ai.own', { model: ownModel() }) : t('ai.free', { model: FREE_LABEL });
}

async function run() {
  const { S } = ctxRef;
  const m = S.model;
  if (!m || !m.hunks.length) {
    showMessage(t('ai.nodiff'));
    return;
  }
  const key = ownKey();
  const max = key ? OWN_MAX_DIFF_CHARS : FREE_MAX_DIFF_CHARS;
  let diff = unifiedPatch(m.A, m.B, m.rows, m.hunks, S.nameA || 'original', S.nameB || 'changed');
  const truncated = diff.length > max;
  if (truncated) diff = diff.slice(0, max);
  const lang = LANG.split('-')[0];
  const payload = { diff, lang, nameA: S.nameA, nameB: S.nameB, truncated };
  ctrl = new AbortController();
  text = '';
  out.replaceChildren(h('p', { class: 'hint' }, t('ai.thinking')));
  setRunning(true);
  let blocked = false;
  try {
    let resp;
    if (key) {
      resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(ownModel())}:streamGenerateContent?alt=sse`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
          body: JSON.stringify(buildRequest(payload)),
          signal: ctrl.signal,
          referrerPolicy: 'no-referrer',
        }
      );
    } else {
      resp = await fetch(CFG.api + '/v1/summarize', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
        signal: ctrl.signal,
      });
    }
    if (!resp.ok) {
      if (resp.status === 429) showMessage(t(key ? 'ai.err.quotaOwn' : 'ai.err.quota'), !key);
      else if (key && (resp.status === 400 || resp.status === 401 || resp.status === 403 || resp.status === 404)) showMessage(t('ai.err.key'), true);
      else if (resp.status === 413) showMessage(t('ai.err.big'));
      else showMessage(t('ai.err.generic', { code: resp.status }), !key);
      return;
    }
    for await (const j of sse(resp)) {
      if (j.error) throw new Error(j.error.message || 'error');
      const cand = j.candidates && j.candidates[0];
      if (!cand) {
        if (j.promptFeedback && j.promptFeedback.blockReason) blocked = true;
        continue;
      }
      const parts = (cand.content && cand.content.parts) || [];
      let add = '';
      for (const p of parts) if (!p.thought && typeof p.text === 'string') add += p.text;
      if (add) {
        text += add;
        paintSoon();
      }
      if (cand.finishReason && !/^(STOP|MAX_TOKENS)$/.test(cand.finishReason)) blocked = true;
    }
    paint();
    if (!text) showMessage(t(blocked ? 'ai.err.blocked' : 'ai.err.empty'));
    else if (truncated) out.append(h('p', { class: 'hint warn' }, t('ai.truncated')));
  } catch (err) {
    paint();
    if (err && err.name === 'AbortError') {
      if (!text) out.replaceChildren(h('p', null, t('ai.intro')));
    } else if (text) out.append(h('p', { class: 'hint warn' }, t('ai.err.cut')));
    else showMessage(t('ai.err.net'), !key);
  } finally {
    ctrl = null;
    setRunning(false);
  }
}

function openSettings() {
  const keyIn = h('input', {
    type: 'password',
    class: 'in',
    autocomplete: 'off',
    spellcheck: 'false',
    placeholder: 'AIza… / AQ.…',
    value: ownKey(),
  });
  const modelIn = h('input', { type: 'text', class: 'in', list: 'ai-models', spellcheck: 'false', value: ownModel(), maxlength: '80' });
  const list = h('datalist', { id: 'ai-models' }, MODEL_SUGGESTIONS.map((m) => h('option', { value: m })));
  let dlg;
  const save = (e) => {
    e.preventDefault();
    const k = keyIn.value.trim();
    const m = modelIn.value.trim();
    if (m && !RE_MODEL.test(m)) {
      modelIn.setAttribute('aria-invalid', 'true');
      return;
    }
    if (k) store.set('gkey', k);
    else store.del('gkey');
    store.set('gmodel', m || DEFAULT_OWN_MODEL);
    refreshBadge();
    dlg.close();
    toast(t(k ? 'ai.keySaved' : 'ai.keyRemoved'));
  };
  dlg = openDialog({
    title: t('ai.settings'),
    body: h(
      'form',
      { class: 'form', onsubmit: save },
      h('p', { class: 'note' }, t('ai.settingsNote', { model: FREE_LABEL })),
      h('label', null, t('ai.keyLabel'), keyIn),
      h('label', null, t('ai.modelLabel'), modelIn),
      list,
      h(
        'p',
        { class: 'hint' },
        t('ai.keyHint') + ' ',
        h('a', { href: 'https://aistudio.google.com/apikey', target: '_blank', rel: 'noopener noreferrer' }, t('ai.getKey'))
      ),
      h(
        'div',
        { class: 'row' },
        h('button', { type: 'submit', class: 'btn pri' }, t('save')),
        h(
          'button',
          {
            type: 'button',
            class: 'btn',
            onclick: () => {
              keyIn.value = '';
              store.del('gkey');
              refreshBadge();
              dlg.close();
              toast(t('ai.keyRemoved'));
            },
          },
          t('ai.removeKey')
        )
      )
    ),
  });
}

function build() {
  box = $('#ai');
  modelEl = h('span', { class: 'ai-model' });
  out = h('div', { class: 'ai-out', id: 'ai-out', 'aria-live': 'polite' });
  runBtn = h('button', { type: 'button', class: 'btn ai', onclick: run }, h('span', { html: icon('sparkles') }), t('ai.run'));
  stopBtn = h('button', { type: 'button', class: 'btn', hidden: true, onclick: () => ctrl && ctrl.abort() }, h('span', { html: icon('stop') }), t('ai.stop'));
  copyBtn = h(
    'button',
    { type: 'button', class: 'btn', hidden: true, onclick: async () => toast((await copyText(text)) ? t('copied') : t('err.copy')) },
    h('span', { html: icon('copy') }),
    t('p.copy')
  );
  box.replaceChildren(
    h(
      'div',
      { class: 'ai-h' },
      h('h2', { id: 'ai-t', html: icon('sparkles') + esc(t('p.ai')) }),
      modelEl,
      h('span', { class: 'grow' }),
      h('button', { type: 'button', class: 'ib', 'aria-label': t('ai.settings'), title: t('ai.settings'), html: icon('key'), onclick: openSettings }),
      h('button', {
        type: 'button',
        class: 'ib',
        'aria-label': t('close'),
        html: icon('x'),
        onclick: () => closePanel(true),
      })
    ),
    out,
    h('div', { class: 'ai-f' }, h('p', { class: 'hint' }, t('ai.privacy')), runBtn, stopBtn, copyBtn)
  );
}

export function toggleAi(ctx) {
  ctxRef = ctx;
  if (!box) build();
  const btn = $('#btn-ai');
  btn.setAttribute('aria-controls', 'ai');
  if (!box.hidden) {
    closePanel(false);
    return;
  }
  box.hidden = false;
  btn.setAttribute('aria-expanded', 'true');
  refreshBadge();
  box.scrollIntoView({ block: 'nearest' });
  // nothing is sent until "Summarize" is pressed, every time
  if (!text && !ctrl) out.replaceChildren(h('p', null, t('ai.intro')));
}
