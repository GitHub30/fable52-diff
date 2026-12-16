// App shell: theme, language, tool tabs, PWA install/update, fullscreen.
import { $, $$, t, store, toast, initDropdowns, closeDd, CFG } from './util.js';
import { initText, setBoth, saveDraft, fileToText } from './text-tool.js';

const TOOLS = ['text', 'images', 'tables', 'folders'];
const IMAGE_EXT = /\.(png|jpe?g|gif|webp|avif|bmp|ico|svg)$/i;
const mounted = {};
let current = 'text';

// --------------------------------------------------------------- theme ----

function isDark() {
  const forced = document.documentElement.dataset.theme;
  return forced ? forced === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches;
}

function syncTheme() {
  const dark = isDark();
  $('#btn-theme').setAttribute('aria-pressed', String(dark));
  if (document.documentElement.dataset.theme) {
    for (const m of $$('meta[name="theme-color"]')) m.setAttribute('content', dark ? CFG.themeDark : CFG.themeLight);
  }
}

function initTheme() {
  $('#btn-theme').addEventListener('click', () => {
    const next = isDark() ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    store.set('theme', next);
    syncTheme();
  });
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', syncTheme);
  syncTheme();
}

// ------------------------------------------------------------ language ----

function initLang() {
  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a[data-lang]');
    if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey) return;
    store.set('lang', a.dataset.lang);
    if (a.getAttribute('aria-current') === 'true') {
      e.preventDefault();
      closeDd(true);
      return;
    }
    // keep the current tool and unsaved text across the language switch
    e.preventDefault();
    const go = () => {
      location.href = a.href + (current === 'text' ? '' : '#' + current);
    };
    Promise.race([saveDraft(), new Promise((r) => setTimeout(r, 800))]).then(go, go);
  });
}

// --------------------------------------------------------------- tools ----

const loaders = {
  images: () => import('./image-tool.js'),
  tables: () => import('./table-tool.js'),
  folders: () => import('./folder-tool.js'),
};

const api = {
  async openFiles(fa, fb, path) {
    if (IMAGE_EXT.test(path)) {
      await showTool('images');
      const mod = await loaders.images();
      await mod.setImages(fa, fb);
      return;
    }
    try {
      const [a, b] = await Promise.all([fa ? fileToText(fa) : '', fb ? fileToText(fb) : '']);
      setBoth(a, b, fa ? path : '', fb ? path : '');
      await showTool('text');
      $('#dbar').scrollIntoView({ block: 'start' });
    } catch (err) {
      toast(t('err.file', { name: path }) + ' ' + ((err && err.message) || ''), { error: true });
    }
  },
};

async function showTool(name, updateHash = true) {
  if (!TOOLS.includes(name)) name = 'text';
  current = name;
  for (const k of TOOLS) {
    $('#tool-' + k).hidden = k !== name;
    const tab = $(`.tab[data-tool="${k}"]`);
    if (k === name) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  }
  if (updateHash) {
    const want = name === 'text' ? '' : '#' + name;
    if (location.hash !== want) history.replaceState(null, '', location.pathname + location.search + want);
  }
  if (name !== 'text' && !mounted[name]) {
    mounted[name] = true;
    try {
      const mod = await loaders[name]();
      mod.mount($('#tool-' + name), api);
    } catch (err) {
      mounted[name] = false;
      toast(t('err.load'), { error: true });
      console.error(err);
    }
  }
}

function initTools() {
  $('.tabs').addEventListener('click', (e) => {
    const a = e.target.closest('a[data-tool]');
    if (!a) return;
    e.preventDefault();
    showTool(a.dataset.tool);
  });
  window.addEventListener('hashchange', () => {
    const name = location.hash.slice(1);
    if (TOOLS.includes(name) && name !== current) showTool(name, false);
  });
  const initial = location.hash.slice(1);
  if (TOOLS.includes(initial) && initial !== 'text') showTool(initial, false);
}

// ----------------------------------------------------------------- PWA ----

function initPwa() {
  const btn = $('#btn-install');
  let deferred = null;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e;
    btn.hidden = false;
  });
  btn.addEventListener('click', async () => {
    if (!deferred) return;
    deferred.prompt();
    try {
      await deferred.userChoice;
    } catch {
      /* dismissed */
    }
    deferred = null;
    btn.hidden = true;
  });
  window.addEventListener('appinstalled', () => {
    btn.hidden = true;
  });

  if (!('serviceWorker' in navigator) || !CFG.sw) return;
  const register = async () => {
    try {
      const reg = await navigator.serviceWorker.register(CFG.root + 'sw.js', { scope: CFG.root });
      if (!reg) return;
      const offer = (sw) => {
        if (!sw || !navigator.serviceWorker.controller) return;
        toast(t('pwa.update'), {
          action: t('pwa.reload'),
          ms: 30000,
          onAction: () => sw.postMessage({ type: 'SKIP_WAITING' }),
        });
      };
      if (reg.waiting) offer(reg.waiting);
      reg.addEventListener('updatefound', () => {
        const sw = reg.installing;
        if (!sw) return;
        sw.addEventListener('statechange', () => {
          if (sw.state === 'installed') offer(sw);
        });
      });
      let reloaded = false;
      const hadController = !!navigator.serviceWorker.controller;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (reloaded || !hadController) return;
        reloaded = true;
        saveDraft().finally(() => location.reload());
      });
    } catch (err) {
      console.warn('Offline support is unavailable:', err); // the app works without it
    }
  };
  // an installed app should read PDFs offline too: fetch the reader in the background
  const standalone = window.matchMedia('(display-mode: standalone), (display-mode: fullscreen), (display-mode: minimal-ui)').matches;
  if (standalone && !(navigator.connection && navigator.connection.saveData)) {
    setTimeout(() => {
      if (!navigator.serviceWorker.controller) return;
      for (const f of ['pdf.min.mjs', 'pdf.worker.min.mjs']) fetch(CFG.root + 'vendor/pdfjs/' + f).catch(() => {});
    }, 8000);
  }
  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register, { once: true });
}

function initFullscreen() {
  const btn = $('#btn-fs');
  const root = document.documentElement;
  if (!document.fullscreenEnabled || !root.requestFullscreen) {
    btn.hidden = true;
    return;
  }
  btn.addEventListener('click', () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else root.requestFullscreen().catch(() => {});
  });
  document.addEventListener('fullscreenchange', () => {
    const on = !!document.fullscreenElement;
    root.classList.toggle('is-fs', on);
    btn.setAttribute('aria-pressed', String(on));
  });
}

// start-up is split into short tasks so the page stays responsive while it loads
const pause = () => new Promise((resolve) => setTimeout(resolve, 0));
(async () => {
  initDropdowns();
  initTheme();
  initLang();
  initFullscreen();
  await pause();
  initText();
  await pause();
  initTools();
  initPwa();
})();
