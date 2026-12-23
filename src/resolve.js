// Links references to the symbols they most likely mean. Reads the index, never writes.
import { getMeta } from './store.js';

const FAMILY = { typescript: 'js', tsx: 'js', javascript: 'js', go: 'go', python: 'python', java: 'java' };
const JS_SUFFIXES = ['', '.ts', '.tsx', '.d.ts', '.mts', '.js', '.jsx', '.mjs', '.cjs', '/index.ts', '/index.tsx', '/index.js', '/index.jsx', '/index.mjs'];
const TYPES = new Set(['class', 'interface', 'struct', 'enum', 'type']);
// Methods of built-in types. A lone `map` in a repository is not what `list.map()` means.
const COMMON = new Set(('add all any append apply at bind call catch clear close concat contains copy count delete each emit end entries equals error every exec execute '
  + 'exists extend filter find finally first flush forEach format get has hashCode includes index indexOf insert is isEmpty items iterator join json keys last len length '
  + 'list log lower map match next of on open parse pop post push put read reduce remove replace reset resolve reverse run search send set shift size slice some sort splice '
  + 'split start startsWith stop stream strip sub test text then toString trim update upper value values warn write').split(' '));

const dirOf = (path) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');

function joinPath(dir, rel) {
  const parts = dir ? dir.split('/') : [];
  for (const p of rel.split('/')) {
    if (p === '..') { if (!parts.length) return null; parts.pop(); } else if (p && p !== '.') parts.push(p);
  }
  return parts.join('/');
}

export class Graph {
  constructor(db) {
    this.db = db;
    this.files = new Map();
    this.paths = new Map();
    this.dirs = new Map();
    for (const f of db.prepare('SELECT id, path, lang, lines, is_test, hash FROM files ORDER BY path').all()) {
      f.dir = dirOf(f.path);
      f.family = FAMILY[f.lang];
      // Java tests and sources share a package but not a directory.
      f.pkg = f.family === 'java' ? f.dir.replace(/^.*?(^|\/)java(\/|$)/, 'java/') : f.dir;
      this.files.set(f.id, f);
      this.paths.set(f.path, f);
      if (!this.dirs.has(f.pkg)) this.dirs.set(f.pkg, []);
      this.dirs.get(f.pkg).push(f);
    }
    this.goModules = JSON.parse(getMeta(db, 'go_modules') ?? '[]');
    this.modules = new Map();
    this.symbols = new Map();
    this.names = new Map();
    // Always read in path and line order: row ids depend on what was indexed first.
    this.sql = {
      symbol: db.prepare('SELECT * FROM symbols WHERE id = ?'),
      named: db.prepare('SELECT s.* FROM symbols s JOIN files f ON f.id = s.file_id WHERE s.name = ? COLLATE NOCASE ORDER BY f.path, s.id'),
      inFile: db.prepare('SELECT * FROM symbols WHERE file_id = ? ORDER BY start_line, id'),
      refsNamed: db.prepare("SELECT r.* FROM refs r JOIN files f ON f.id = r.file_id WHERE r.name = ? AND r.kind NOT IN ('import', 'reexport') ORDER BY f.path, r.id"),
      refsFrom: db.prepare("SELECT * FROM refs WHERE from_id = ? AND kind NOT IN ('import', 'reexport') ORDER BY id"),
      refsTop: db.prepare("SELECT * FROM refs WHERE file_id = ? AND from_id IS NULL AND kind NOT IN ('import', 'reexport') ORDER BY id"),
      imports: db.prepare("SELECT * FROM refs WHERE file_id = ? AND kind IN ('import', 'reexport') ORDER BY id"),
      aliases: db.prepare("SELECT DISTINCT qualifier FROM refs WHERE name = ? AND kind = 'reexport' AND qualifier IS NOT NULL ORDER BY qualifier"),
      bases: db.prepare("SELECT * FROM refs WHERE from_id = ? AND kind = 'inherit' ORDER BY id"),
    };
  }

  symbol(id) {
    if (!this.symbols.has(id)) this.symbols.set(id, this.sql.symbol.get(id));
    return this.symbols.get(id);
  }

  /** Symbols with exactly this name, in index order. */
  named(name) {
    if (!this.names.has(name)) this.names.set(name, this.sql.named.all(name).filter((s) => s.name === name));
    return this.names.get(name);
  }

  symbolsIn(fileId) { return this.sql.inFile.all(fileId); }

  members(symbol) {
    if (!TYPES.has(symbol.kind)) return [];
    const files = this.files.get(symbol.file_id).family === 'go' ? this.package(symbol.file_id) : [symbol.file_id];
    return files.flatMap((f) => this.symbolsIn(f)).filter((s) => s.parent === symbol.name && s.id !== symbol.id);
  }

  package(fileId) { return this.dirs.get(this.files.get(fileId).pkg).filter((f) => f.family === this.files.get(fileId).family).map((f) => f.id); }

  /** Files that an import refers to. Empty when it points outside the repository. */
  moduleFiles(source, fileId) {
    const from = this.files.get(fileId);
    const key = `${from.family}|${from.dir}|${source}`;
    if (!this.modules.has(key)) this.modules.set(key, this.findModule(source, from).map((f) => f.id));
    return this.modules.get(key);
  }

  findModule(source, from) {
    const first = (candidates) => {
      for (const c of candidates) if (this.paths.has(c)) return [this.paths.get(c)];
      return [];
    };
    if (from.family === 'js') {
      const tries = (base) => [...JS_SUFFIXES.map((s) => base + s), ...['.ts', '.tsx', '.mts'].map((s) => base.replace(/\.[mc]?jsx?$/, s))];
      if (source.startsWith('.')) {
        const base = joinPath(from.dir, source);
        if (base === null) return [];
        return first(base === '' ? JS_SUFFIXES.filter((s) => s.startsWith('/')).map((s) => s.slice(1)) : tries(base));
      }
      // `@/x` and `~/x` conventionally mean the source folder nearest to the importing file.
      const alias = /^[@~]\/(.+)$/.exec(source);
      if (!alias) return [];
      for (let dir = from.dir; ; dir = dirOf(dir)) {
        const hit = first([`${dir ? `${dir}/` : ''}src/${alias[1]}`, `${dir ? `${dir}/` : ''}${alias[1]}`].flatMap(tries));
        if (hit.length || !dir) return hit;
      }
    }
    if (from.family === 'go') {
      for (const { dir, module } of this.goModules) {
        if (source !== module && !source.startsWith(`${module}/`)) continue;
        const target = joinPath(dir, source.slice(module.length));
        return (this.dirs.get(target) ?? []).filter((f) => f.family === 'go' && !f.is_test);
      }
      return [];
    }
    if (from.family === 'python') {
      const dots = /^\.*/.exec(source)[0].length;
      const rest = source.slice(dots).replaceAll('.', '/');
      const at = (dir) => {
        const base = [dir, rest].filter(Boolean).join('/');
        return first([...(rest ? [`${base}.py`] : []), base ? `${base}/__init__.py` : '__init__.py']);
      };
      let dir = from.dir;
      if (dots) {
        for (let i = 1; i < dots; i++) dir = dirOf(dir);
        return at(dir);
      }
      for (; ; dir = dirOf(dir)) {
        const hit = [...at(dir), ...at(dir ? `${dir}/src` : 'src')];
        if (hit.length || !dir) return hit.slice(0, 1);
      }
    }
    // Java: a class file, or a package for wildcard imports.
    const path = source.replaceAll('.', '/');
    return this.dirs.get(`java/${path}`) ?? this.javaFile(path);
  }

  javaFile(path) {
    const f = this.dirs.get(`java/${dirOf(path)}`)?.find((x) => x.path.endsWith(`/${path}.java`));
    return f ? [f] : [];
  }

  /** A top-level name as seen from outside a module, following re-exports. */
  exported(files, name, depth = 0) {
    const inFiles = new Set(files);
    if (name === 'default') {
      for (const f of files) {
        const hit = this.symbolsIn(f).find((s) => s.is_default);
        if (hit) return hit;
      }
    } else {
      const hits = this.named(name).filter((s) => inFiles.has(s.file_id));
      const hit = hits.find((s) => !s.parent) ?? (this.files.get(files[0])?.family === 'java' ? hits[0] : null);
      if (hit) return hit;
    }
    if (depth > 4) return null;
    for (const f of files) {
      for (const r of this.sql.imports.all(f)) {
        if ((r.qualifier ?? r.name) !== name && r.name !== '*') continue;
        if (r.kind !== 'reexport' && (this.files.get(f).family === 'js' || r.name === '*')) continue;
        const next = r.source === '' ? [f] : this.moduleFiles(r.source, f).filter((x) => !inFiles.has(x));
        const hit = next.length ? this.exported(next, r.name === '*' ? name : r.name, depth + 1) : null;
        if (hit) return hit;
      }
    }
    return null;
  }

  /** Find `name` on a type or on the types it extends. */
  memberOf(type, name, depth = 0, skipOwn = false) {
    const own = skipOwn ? null : this.members(type).find((s) => s.name === name);
    if (own || depth > 4) return own ?? null;
    for (const base of this.sql.bases.all(type.id)) {
      const target = this.resolve(base);
      const hit = target?.id && target.id !== type.id ? this.memberOf(this.symbol(target.id), name, depth + 1) : null;
      if (hit) return hit;
    }
    return null;
  }

  /** The type that encloses a reference, for `this.x` and inherited calls. */
  enclosingType(ref) {
    const from = ref.from_id && this.symbol(ref.from_id);
    if (!from) return null;
    if (!from.parent) return TYPES.has(from.kind) ? from : null;
    const files = new Set(this.files.get(ref.file_id).family === 'go' ? this.package(ref.file_id) : [ref.file_id]);
    return this.named(from.parent).find((s) => files.has(s.file_id) && TYPES.has(s.kind)) ?? null;
  }

  /** Guess a method from its name and the variable it is called on. */
  guess(ref, family) {
    const candidates = this.named(ref.name).filter((s) => s.parent && this.files.get(s.file_id).family === family && s.kind !== 'const');
    const hint = (ref.qualifier ?? '').replace(/\W|_/g, '').toLowerCase();
    if (hint.length > 2) {
      const exact = candidates.filter((s) => s.parent.toLowerCase() === hint);
      const fits = exact.length ? exact : candidates.filter((s) => s.parent.toLowerCase().endsWith(hint));
      if (new Set(fits.map((s) => `${s.file_id}.${s.parent}`)).size === 1) return { id: fits[0].id, likely: true };
    }
    if (COMMON.has(ref.name) || !candidates.length) return null;
    const owners = new Set(candidates.map((s) => `${s.file_id}.${s.parent}`));
    return owners.size === 1 ? { id: candidates[0].id, likely: true } : { ambiguous: true };
  }

  /** A member of a known type. Interfaces in Go and TypeScript lead to whoever implements them. */
  onType(type, ref, family) {
    const hit = this.memberOf(type, ref.name);
    if (hit) return { id: hit.id };
    return type.kind === 'interface' || type.kind === 'type' ? this.guess(ref, family) : null;
  }

  /** @returns {{id: number, likely?: boolean} | {ambiguous: true} | null} */
  resolve(ref) {
    const file = this.files.get(ref.file_id);
    const sure = (s) => (s ? { id: s.id } : null);
    if (ref.qualifier === 'this' || ref.qualifier === 'super') {
      const type = this.enclosingType(ref);
      return type ? sure(this.memberOf(type, ref.name, 0, ref.qualifier === 'super')) : null;
    }
    if (ref.source) {
      const files = this.moduleFiles(ref.source, ref.file_id);
      if (!files.length) return null;
      if (!ref.qualifier) return sure(this.exported(files, ref.name));
      const owner = this.exported(files, ref.qualifier.replace(/^:/, ''));
      if (owner && TYPES.has(owner.kind)) return this.onType(owner, ref, file.family);
      if (ref.qualifier.startsWith(':')) return null;
      if (owner) return this.guess(ref, file.family);
      if (file.family === 'python') { // from package import module
        const dots = /^\.*$/.test(ref.source) ? ref.source : `${ref.source}.`;
        const inner = this.moduleFiles(dots + ref.qualifier, ref.file_id);
        if (inner.length) return sure(this.exported(inner, ref.name));
      }
      return this.guess(ref, file.family);
    }
    const near = (name) => {
      const hits = this.named(name).filter((s) => !s.parent || file.family === 'java');
      const own = hits.find((s) => s.file_id === file.id);
      if (own || (file.family !== 'go' && file.family !== 'java')) return own;
      const pkg = new Set(this.package(file.id));
      return hits.find((s) => pkg.has(s.file_id) && !s.parent);
    };
    if (ref.qualifier) {
      if (/^:?\w/.test(ref.qualifier)) {
        const owner = near(ref.qualifier.replace(/^:/, ''));
        if (owner && TYPES.has(owner.kind)) return this.onType(owner, ref, file.family);
        if (ref.qualifier.startsWith(':')) return null; // a type from outside the repository
      }
      return this.guess(ref, file.family);
    }
    if (file.family === 'java' && (ref.kind === 'call' || ref.kind === 'use')) { // perhaps an inherited method
      const type = this.enclosingType(ref);
      const hit = type && this.memberOf(type, ref.name);
      if (hit && hit.kind !== 'constructor') return sure(hit);
    }
    const hit = near(ref.name);
    if (hit) return sure(hit);
    for (const r of this.sql.imports.all(file.id)) {
      if (r.name !== '*' || (file.family === 'js')) continue;
      const files = this.moduleFiles(r.source, file.id);
      const found = files.length ? this.exported(files, ref.name) : null;
      if (found) return sure(found);
    }
    return null;
  }

  /** Links into a symbol: `{ref, from, likely}`, where `from` is null for file-level code. */
  incoming(symbol) {
    const own = this.directIncoming(symbol);
    const type = symbol.parent && this.enclosingType({ from_id: symbol.id, file_id: symbol.file_id });
    if (!type) return own;
    // Code that calls the interface may well reach this implementation.
    for (const base of this.sql.bases.all(type.id)) {
      const target = this.resolve(base);
      const method = target?.id && this.members(this.symbol(target.id)).find((s) => s.name === symbol.name);
      if (!method || method.kind === 'constructor') continue;
      const seen = new Set(own.links.map((l) => l.ref.id));
      for (const l of this.directIncoming(method).links) if (!seen.has(l.ref.id)) own.links.push({ ...l, likely: true });
    }
    return own;
  }

  directIncoming(symbol) {
    const names = new Set(symbol.is_default ? [symbol.name, 'default'] : [symbol.name]);
    // Visits names added along the way too, so an alias of an alias is found.
    if (!symbol.parent) for (const name of names) for (const { qualifier } of this.sql.aliases.all(name)) names.add(qualifier);
    const links = [];
    let ambiguous = 0;
    for (const ref of [...names].flatMap((n) => this.sql.refsNamed.all(n))) {
      const to = this.resolve(ref);
      if (to?.id === symbol.id) links.push({ ref, from: ref.from_id ? this.symbol(ref.from_id) : null, likely: Boolean(to.likely) });
      else if (to?.ambiguous && symbol.parent) ambiguous++;
    }
    return { links, ambiguous };
  }

  /** Links out of a symbol, or out of a file's top level: `{ref, to, likely}`. */
  outgoing({ symbol, fileId }) {
    const links = [];
    for (const ref of symbol ? this.sql.refsFrom.all(symbol.id) : this.sql.refsTop.all(fileId)) {
      const to = this.resolve(ref);
      if (to?.id) links.push({ ref, to: this.symbol(to.id), likely: Boolean(to.likely) });
    }
    return links;
  }

  /** Files that import this one, or only those that import one of `names` from it: `{file, line}`. */
  importers(fileId, names = null) {
    this.importRefs ??= this.db.prepare("SELECT r.file_id, r.source, r.name, min(r.line) line FROM refs r JOIN files f ON f.id = r.file_id WHERE r.kind IN ('import', 'reexport') GROUP BY f.path, r.source, r.name ORDER BY f.path, line, r.source, r.name").all();
    const found = new Map();
    for (const r of this.importRefs) {
      if (r.file_id === fileId || found.has(r.file_id) || !this.importTargets(r).includes(fileId)) continue;
      const module = ['*', ''].includes(r.name) || !this.moduleFiles(r.source, r.file_id).includes(fileId);
      if (!names || module || names.includes(r.name)) {
        found.set(r.file_id, { file: this.files.get(r.file_id), line: r.line });
      }
    }
    return [...found.values()];
  }

  /** A Go or Java import names a package, so narrow it to the file when a name is given. */
  importTargets(r) {
    const files = this.moduleFiles(r.source, r.file_id);
    const { family } = this.files.get(r.file_id);
    if (files.length < 2) {
      if (family === 'python' && r.name && r.name !== '*') {
        return [...files, ...this.moduleFiles(/^\.*$/.test(r.source) ? r.source + r.name : `${r.source}.${r.name}`, r.file_id)];
      }
      return files;
    }
    if (family === 'java' && r.name !== '*') return this.javaFile(`${r.source.replaceAll('.', '/')}/${r.name}`).map((f) => f.id);
    return family === 'go' ? [] : files; // a Go import says nothing about which file is used
  }
}
