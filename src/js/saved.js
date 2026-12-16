// Saved comparisons, stored locally in IndexedDB.
import { t, h, icon, idb, toast, openDialog, fmt } from './util.js';

const KEY = 'saved';
const MAX_ITEMS = 50;

async function list() {
  const v = await idb.get(KEY);
  return Array.isArray(v) ? v : [];
}

export async function openSaved(ctx) {
  const { S, replaceBoth } = ctx;
  let items = await list();
  const ul = h('ul', { class: 'saved' });
  const name = h('input', {
    type: 'text',
    class: 'in',
    maxlength: '80',
    placeholder: t('saved.name'),
    'aria-label': t('saved.name'),
    value: S.nameB || S.nameA || '',
  });
  let dlg;
  const draw = () => {
    ul.replaceChildren();
    if (!items.length) ul.append(h('li', { class: 'hint' }, t('saved.none')));
    for (const it of items) {
      const when = new Date(it.ts).toLocaleString(document.documentElement.lang);
      ul.append(
        h(
          'li',
          null,
          h(
            'button',
            {
              type: 'button',
              class: 'saved-open',
              onclick: () => {
                dlg.close();
                replaceBoth(it.a, it.b, it.na || '', it.nb || '');
              },
            },
            h('b', null, it.title),
            h('small', null, `${when} · ${t('count', { l: fmt(it.a.split('\n').length + it.b.split('\n').length), c: fmt(it.a.length + it.b.length) })}`)
          ),
          h('button', {
            type: 'button',
            class: 'ib',
            'aria-label': t('saved.delete', { name: it.title }),
            html: icon('trash'),
            onclick: async () => {
              const before = items;
              const at = items.indexOf(it);
              items = items.filter((x) => x.id !== it.id);
              await idb.set(KEY, items);
              draw();
              // keep keyboard focus in the list, and let the delete be undone
              const next = ul.querySelectorAll('.saved-open')[Math.min(at, items.length - 1)];
              (next || name).focus();
              toast(t('saved.deleted'), {
                action: t('undo'),
                undo: true,
                onAction: async () => {
                  items = before;
                  await idb.set(KEY, items);
                  if (ul.isConnected) draw();
                },
              });
            },
          })
        )
      );
    }
  };
  const save = async () => {
    if (!S.a && !S.b) {
      toast(t('share.empty'));
      return;
    }
    const title = name.value.trim() || new Date().toLocaleString(document.documentElement.lang);
    items = [
      { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), title, ts: Date.now(), a: S.a, b: S.b, na: S.nameA, nb: S.nameB },
      ...items,
    ].slice(0, MAX_ITEMS);
    await idb.set(KEY, items);
    const check = await list();
    if (check.length !== items.length) toast(t('saved.fail'), { error: true });
    else toast(t('saved.ok'));
    draw();
  };
  draw();
  dlg = openDialog({
    title: t('saved.title'),
    body: [
      h('p', { class: 'note' }, t('saved.note')),
      h(
        'form',
        {
          class: 'row',
          onsubmit: (e) => {
            e.preventDefault();
            save();
          },
        },
        name,
        h('button', { type: 'submit', class: 'btn pri' }, h('span', { html: icon('bookmark') }), t('saved.save'))
      ),
      ul,
    ],
  });
}
