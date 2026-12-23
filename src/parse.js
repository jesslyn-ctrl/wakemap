// Turns one source file into symbols and references. Knows nothing about storage.
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Parser, Language } from '../vendor/web-tree-sitter.js';
import * as js from './lang/javascript.js';
import * as go from './lang/go.js';
import * as python from './lang/python.js';
import * as java from './lang/java.js';

const HANDLERS = { typescript: js, tsx: js, javascript: js, go, python, java };
const parsers = new Map();
let ready;

async function parserFor(lang) {
  if (!parsers.has(lang)) {
    await (ready ??= Parser.init());
    const file = fileURLToPath(new URL(`../vendor/tree-sitter-${lang}.wasm`, import.meta.url));
    const parser = new Parser();
    parser.setLanguage(await Language.load(file));
    parsers.set(lang, parser);
  }
  return parsers.get(lang);
}

export const hashText = (text) => createHash('sha1').update(text).digest('hex').slice(0, 16);

/**
 * Collects what a language handler finds.
 *
 * A scope is `{from, container, self}`: the index of the enclosing symbol, the
 * enclosing type's name, and the name of the receiver variable.
 */
class Collector {
  constructor(handler) {
    this.handler = handler;
    this.symbols = [];
    this.refs = [];
    this.imports = new Map(); // local name -> {source, name}; name '*' is a whole module
    this.star = false;
    this.exportedNames = new Set();
    this.defaultName = null;
  }

  /** Add a symbol and return its index. `range` is the node whose lines are reported. */
  symbol({ node, range = node, name, kind, parent = null, exported = false, isDefault = false, body }) {
    const bodyNode = body === undefined ? node.childForFieldName('body') : body;
    let signature = node.text;
    if (bodyNode && bodyNode.startIndex > node.startIndex) {
      signature = signature.slice(0, bodyNode.startIndex - node.startIndex);
    }
    signature = signature.replace(/\s+/g, ' ').trim().replace(/\s*(=>|[{:=])$/, '');
    if (signature.length > 160) signature = signature.slice(0, 157) + '...';
    this.symbols.push({
      name, kind, parent, exported, isDefault, signature,
      start: range.startPosition.row + 1, end: range.endPosition.row + 1, hash: hashText(range.text),
    });
    return this.symbols.length - 1;
  }

  ref(node, scope, kind, name, qualifier = null, source = null) {
    this.refs.push({ from: scope.from, name, qualifier, kind, line: node.startPosition.row + 1, source });
  }

  /** Record an import binding. `local` is null for side-effect and star imports. */
  import(node, source, name, local, kind = 'import') {
    if (local && kind === 'import') this.imports.set(local, { source, name });
    if (name === '*' && !local && kind === 'import') this.star = true;
    this.refs.push({ from: null, name, qualifier: null, kind, line: node.startPosition.row + 1, source });
  }

  visit(node, scope) {
    const next = this.handler.enter(node, scope, this);
    if (next === false) return;
    this.children(node, next ?? scope);
  }

  children(node, scope, skip = null) {
    for (const child of node.namedChildren) if (child && child.id !== skip?.id) this.visit(child, scope);
  }

  /** Replace local names with what they were imported as, and drop names that cannot resolve. */
  finish() {
    for (const s of this.symbols) {
      if (!s.parent && this.exportedNames.has(s.name)) s.exported = true;
      if (!s.parent && s.name === this.defaultName) s.exported = s.isDefault = true;
    }
    const local = new Set(this.symbols.filter((s) => !s.parent).map((s) => s.name));
    const seen = new Set();
    this.refs = this.refs.filter((r) => {
      if (r.kind !== 'import' && r.kind !== 'reexport') {
        const bound = this.imports.get(r.qualifier ?? r.name);
        if (bound) {
          r.source = bound.source;
          if (!r.qualifier) r.name = bound.name;
          else r.qualifier = bound.name === '*' ? null : bound.name;
        } else if (r.kind === 'use' && !(r.qualifier ? this.handler.looseUses : local.has(r.name))) {
          return false;
        } else if (!r.qualifier && !local.has(r.name) && !this.star && !this.handler.packageScope) {
          return false;
        }
      }
      const key = `${r.from}|${r.kind}|${r.qualifier}|${r.name}|${r.source}`;
      return !seen.has(key) && seen.add(key);
    });
  }
}

/** @returns {Promise<{symbols: object[], refs: object[], partial: boolean}>} */
export async function parse(text, lang, path = '') {
  const parser = await parserFor(lang);
  const tree = parser.parse(text);
  try {
    const out = new Collector(HANDLERS[lang]);
    out.path = path;
    out.children(tree.rootNode, { from: null, container: null, self: null });
    out.finish();
    return { symbols: out.symbols, refs: out.refs, partial: tree.rootNode.hasError };
  } finally {
    tree.delete();
  }
}

/** Describe a call target or value such as `a`, `this.b` or `x.y.z` as `[name, qualifier]`. */
export function member(out, object, property, self) {
  const text = object.text;
  if (self.includes(text)) return [property.text, 'this'];
  if (/^super(\(.*\))?$/.test(text)) return [property.text, 'super'];
  if (/^\w+$/.test(text) || out.imports.has(text)) return [property.text, text];
  // `this.orders.create()` keeps `.orders`, a hint about the receiver's type.
  return [property.text, `.${/(\w+)$/.exec(text)?.[1] ?? ''}`];
}
