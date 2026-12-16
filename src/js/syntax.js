// Syntax tokenizer used inside the diff worker (lazy-loaded chunk).
import './prism-pre.js';
import Prism from './prism-setup.js';
import 'prismjs/components/prism-markup.js';
import 'prismjs/components/prism-css.js';
import 'prismjs/components/prism-clike.js';
import 'prismjs/components/prism-javascript.js';
import 'prismjs/components/prism-typescript.js';
import 'prismjs/components/prism-jsx.js';
import 'prismjs/components/prism-tsx.js';
import 'prismjs/components/prism-json.js';
import 'prismjs/components/prism-yaml.js';
import 'prismjs/components/prism-markdown.js';
import 'prismjs/components/prism-python.js';
import 'prismjs/components/prism-java.js';
import 'prismjs/components/prism-c.js';
import 'prismjs/components/prism-cpp.js';
import 'prismjs/components/prism-csharp.js';
import 'prismjs/components/prism-go.js';
import 'prismjs/components/prism-rust.js';
import 'prismjs/components/prism-markup-templating.js';
import 'prismjs/components/prism-php.js';
import 'prismjs/components/prism-ruby.js';
import 'prismjs/components/prism-swift.js';
import 'prismjs/components/prism-kotlin.js';
import 'prismjs/components/prism-sql.js';
import 'prismjs/components/prism-bash.js';
import 'prismjs/components/prism-powershell.js';
import 'prismjs/components/prism-toml.js';
import 'prismjs/components/prism-ini.js';
import 'prismjs/components/prism-docker.js';
import 'prismjs/components/prism-scss.js';
import 'prismjs/components/prism-diff.js';
import 'prismjs/components/prism-lua.js';
import 'prismjs/components/prism-dart.js';

// Prism token type -> compact colour class id (see .k1 ... .k12 in CSS)
const C = {
  comment: 1,
  prolog: 1,
  doctype: 1,
  cdata: 1,
  shebang: 1,
  string: 2,
  char: 2,
  'attr-value': 2,
  'template-string': 2,
  'triple-quoted-string': 2,
  'string-literal': 2,
  regex: 3,
  important: 3,
  url: 3,
  keyword: 4,
  atrule: 4,
  rule: 4,
  directive: 4,
  boolean: 5,
  number: 5,
  constant: 5,
  symbol: 5,
  unit: 5,
  function: 6,
  'function-variable': 6,
  macro: 6,
  'class-name': 7,
  builtin: 7,
  namespace: 7,
  'maybe-class-name': 7,
  tag: 8,
  selector: 8,
  title: 8,
  section: 8,
  'attr-name': 9,
  property: 9,
  key: 9,
  variable: 9,
  parameter: 9,
  operator: 10,
  entity: 10,
  punctuation: 11,
  inserted: 12,
  deleted: 13,
  bold: 4,
  code: 2,
  interpolation: 0,
};

function classOf(tok, inherited) {
  let c = C[tok.type];
  if (c === undefined && tok.alias) {
    const al = Array.isArray(tok.alias) ? tok.alias : [tok.alias];
    for (const a of al) {
      if (C[a] !== undefined) {
        c = C[a];
        break;
      }
    }
  }
  return c === undefined ? inherited : c;
}

function flatten(tokens, cls, out, pos) {
  for (let i = 0; i < tokens.length; i++) {
    const tk = tokens[i];
    if (typeof tk === 'string') {
      if (cls) out.push(pos, pos + tk.length, cls);
      pos += tk.length;
    } else {
      const c = classOf(tk, cls);
      if (typeof tk.content === 'string') {
        if (c) out.push(pos, pos + tk.content.length, c);
        pos += tk.content.length;
      } else if (Array.isArray(tk.content)) {
        pos = flatten(tk.content, c, out, pos);
      } else if (tk.content) {
        pos = flatten([tk.content], c, out, pos);
      }
    }
  }
  return pos;
}

export function hasLanguage(lang) {
  return !!Prism.languages[lang];
}

/**
 * Tokenize lines and return per-line colour spans.
 * @param {string[]} lines
 * @param {string} lang Prism language id
 * @returns {{off:Int32Array,tok:Int32Array}|null} tok holds [start,end,class] triples
 *          relative to the line start; off[i]..off[i+1] are the triples of line i.
 */
export function highlight(lines, lang) {
  const grammar = Prism.languages[lang];
  if (!grammar) return null;
  const text = lines.join('\n');
  const spans = [];
  flatten(Prism.tokenize(text, grammar), 0, spans, 0);
  const n = lines.length;
  const off = new Int32Array(n + 1);
  const starts = new Int32Array(n + 1);
  let p = 0;
  for (let i = 0; i < n; i++) {
    starts[i] = p;
    p += lines[i].length + 1;
  }
  starts[n] = p;
  const tok = [];
  let line = 0;
  const advanceTo = (l) => {
    while (line < l) {
      line++;
      off[line] = tok.length / 3;
    }
  };
  for (let k = 0; k < spans.length && n > 0; k += 3) {
    let s = spans[k];
    const e = spans[k + 1];
    const c = spans[k + 2];
    let l = line;
    while (l < n - 1 && s >= starts[l + 1]) l++;
    advanceTo(l);
    while (s < e) {
      const lineEnd = starts[line] + lines[line].length;
      const segEnd = Math.min(e, lineEnd);
      if (segEnd > s) tok.push(s - starts[line], segEnd - starts[line], c);
      if (e <= lineEnd + 1 || line >= n - 1) break;
      advanceTo(line + 1);
      s = starts[line];
    }
  }
  for (let l = line + 1; l <= n; l++) off[l] = tok.length / 3;
  return { off, tok: Int32Array.from(tok) };
}
