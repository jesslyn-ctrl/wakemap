// TypeScript, TSX and JavaScript.
import { member } from '../parse.js';

export const looseUses = false;
export const packageScope = false;
export const bareFields = false;

const FUNCTION_VALUES = new Set(['arrow_function', 'function_expression', 'generator_function']);
const unquote = (node) => node.text.slice(1, -1);

function target(out, node, scope, kind) {
  if (!node) return;
  if (node.type === 'identifier' || node.type === 'type_identifier') out.ref(node, scope, kind, node.text);
  else if (node.type === 'member_expression') {
    const object = node.childForFieldName('object');
    const property = node.childForFieldName('property');
    if (object && property) out.ref(node, scope, kind, ...member(out, object, property, ['this']));
  } else if (node.type === 'generic_type') target(out, node.childForFieldName('name'), scope, kind);
}

function requireSource(node) {
  if (node?.type !== 'call_expression' || node.childForFieldName('function')?.text !== 'require') return null;
  const arg = node.childForFieldName('arguments')?.namedChild(0);
  return arg?.type === 'string' ? unquote(arg) : null;
}

function importStatement(node, out) {
  const sourceNode = node.childForFieldName('source');
  if (!sourceNode) return;
  const source = unquote(sourceNode);
  const clause = node.namedChildren.find((c) => c.type === 'import_clause');
  if (!clause) return out.import(node, source, '', null);
  for (const c of clause.namedChildren) {
    if (c.type === 'identifier') out.import(node, source, 'default', c.text);
    else if (c.type === 'namespace_import') out.import(node, source, '*', c.namedChild(0).text);
    else for (const s of c.namedChildren) {
      const name = s.childForFieldName('name');
      if (name) out.import(node, source, name.text, (s.childForFieldName('alias') ?? name).text);
    }
  }
}

function exportStatement(node, scope, out) {
  const sourceNode = node.childForFieldName('source');
  const clause = node.namedChildren.find((c) => c.type === 'export_clause');
  if (sourceNode) {
    const source = unquote(sourceNode);
    if (!clause) out.import(node, source, '*', null, 'reexport');
    else for (const s of clause.namedChildren) {
      const name = s.childForFieldName('name');
      if (name) out.import(node, source, name.text, null, 'reexport', s.childForFieldName('alias')?.text);
    }
    return;
  }
  if (clause) {
    for (const s of clause.namedChildren) {
      const name = s.childForFieldName('name')?.text;
      const alias = s.childForFieldName('alias')?.text;
      if (alias === 'default') out.defaultName = name;
      else if (name) out.exportedNames.add(name);
      if (alias && alias !== 'default') out.import(node, '', name, null, 'reexport', alias); // from this very file
    }
    return;
  }
  const isDefault = node.children.some((c) => c.type === 'default');
  const declaration = node.childForFieldName('declaration');
  if (declaration) return out.visit(declaration, { ...scope, exported: node, isDefault });
  const value = node.childForFieldName('value');
  if (!value) return out.children(node, scope);
  if (value.type === 'identifier') out.defaultName = value.text;
  else {
    const from = out.symbol({ node, name: 'default', kind: FUNCTION_VALUES.has(value.type) ? 'function' : 'const', exported: true, isDefault: true, body: value.childForFieldName('body') });
    out.visit(value, { ...scope, from });
  }
}

function heritage(node, scope, out) {
  for (const c of node.namedChildren) {
    if (c.type === 'extends_clause' || c.type === 'implements_clause') heritage(c, scope, out);
    else target(out, c, scope, 'inherit');
  }
}

function variables(node, scope, out) {
  const single = node.namedChildren.filter((c) => c.type === 'variable_declarator').length === 1;
  for (const d of node.namedChildren) {
    if (d.type !== 'variable_declarator') continue;
    const name = d.childForFieldName('name');
    const value = d.childForFieldName('value');
    const source = requireSource(value);
    if (source !== null) {
      if (name.type === 'identifier') out.import(node, source, '*', name.text);
      else for (const p of name.namedChildren) {
        const key = p.type === 'pair_pattern' ? p.childForFieldName('key') : p;
        const local = p.type === 'pair_pattern' ? p.childForFieldName('value') : p;
        out.import(node, source, key.text, local.text);
      }
      continue;
    }
    let from = scope.from;
    if (name.type === 'identifier') {
      const isFunction = value && FUNCTION_VALUES.has(value.type);
      from = out.symbol({
        node: d, range: single ? scope.exported ?? node : d, name: name.text,
        kind: isFunction ? 'function' : value?.type === 'class' ? 'class' : 'const',
        exported: Boolean(scope.exported), body: value?.childForFieldName('body') ?? null,
      });
    }
    declared(d, { ...scope, from: null }, out);
    out.children(d, { from, container: scope.container, self: null }, name);
  }
}

const newType = (value) => (value?.type === 'new_expression' ? value.childForFieldName('constructor').text : null);

/** Note the type of `const x: T` or `const x = new T()`. */
function declared(node, scope, out) {
  const type = node.childForFieldName('type')?.text ?? newType(node.childForFieldName('value'));
  out.variable(scope, node.childForFieldName('name').text, type);
}

export function enter(node, scope, out) {
  const top = scope.from === null && !scope.nested;
  const range = scope.exported ?? node;
  const name = () => node.childForFieldName('name');
  const declare = (kind, extra = {}) => {
    const from = out.symbol({ node, range, name: name()?.text ?? 'default', kind, exported: Boolean(scope.exported), isDefault: scope.isDefault, ...extra });
    return { from, container: scope.container, self: null };
  };
  switch (node.type) {
    case 'comment': return false;
    case 'import_statement': importStatement(node, out); return false;
    case 'export_statement': exportStatement(node, scope, out); return false;
    case 'function_declaration':
    case 'generator_function_declaration':
      if (!top) return undefined;
      out.children(node, declare('function'), name());
      return false;
    case 'function_signature':
      if (top && out.path.endsWith('.d.ts')) declare('function');
      return false;
    case 'class_declaration':
    case 'abstract_class_declaration': {
      if (!top) return undefined;
      const inner = declare('class');
      inner.container = name()?.text ?? 'default';
      for (const c of node.namedChildren) {
        if (c.type === 'class_heritage') heritage(c, inner, out);
        else if (c.id !== name()?.id) out.visit(c, inner);
      }
      return false;
    }
    case 'interface_declaration': {
      if (!top) return undefined;
      const inner = declare('interface');
      for (const c of node.namedChildren) {
        if (c.type === 'extends_type_clause') heritage(c, inner, out);
        else if (c.id !== name().id) out.visit(c, inner);
      }
      return false;
    }
    case 'type_alias_declaration':
    case 'enum_declaration':
      if (!top) return undefined;
      out.children(node, declare(node.type === 'enum_declaration' ? 'enum' : 'type', { body: node.childForFieldName('body') ?? node.childForFieldName('value') }), name());
      return false;
    case 'method_definition':
    case 'abstract_method_signature': {
      // Object-literal methods have no container and stay part of the enclosing symbol.
      if (!scope.container || node.parent.type !== 'class_body') return undefined;
      const from = out.symbol({ node, name: name().text, kind: 'method', parent: scope.container });
      out.children(node, { ...scope, from }, name());
      return false;
    }
    case 'public_field_definition':
    case 'field_definition': {
      const key = name() ?? node.childForFieldName('property');
      const value = node.childForFieldName('value');
      out.field(scope.container, key?.text, node.childForFieldName('type')?.text ?? newType(value));
      if (!scope.container || !key || !value || !FUNCTION_VALUES.has(value.type)) return undefined;
      const from = out.symbol({ node, name: key.text, kind: 'method', parent: scope.container, body: value.childForFieldName('body') });
      out.children(node, { ...scope, from }, key);
      return false;
    }
    case 'lexical_declaration':
    case 'variable_declaration':
      if (!top) return undefined;
      variables(node, scope, out);
      return false;
    case 'arrow_function':
    case 'function_expression':
    case 'statement_block': return top ? { ...scope, nested: true } : undefined;
    case 'assignment_expression': { // exports.a = function () {}, res.send = function () {}
      const left = node.childForFieldName('left');
      const value = node.childForFieldName('right');
      if (!top || left?.type !== 'member_expression' || !FUNCTION_VALUES.has(value?.type)) return undefined;
      const owner = left.childForFieldName('object').text.replace(/\.prototype$/, '');
      const parent = /^(module\.)?exports$/.test(owner) || !/^\w+$/.test(owner) ? null : owner;
      const from = out.symbol({ node, name: left.childForFieldName('property').text, kind: parent ? 'method' : 'function', parent, exported: !parent, body: value.childForFieldName('body') });
      out.visit(value, { from, container: parent, self: null });
      return false;
    }
    case 'required_parameter':
    case 'optional_parameter': {
      const type = node.childForFieldName('type')?.text;
      const pattern = node.childForFieldName('pattern')?.text;
      out.variable(scope, pattern, type);
      // constructor(private orders: OrderStore) also declares a field.
      if (/^(private|public|protected|readonly)\b/.test(node.text)) out.field(scope.container, pattern, type);
      return undefined;
    }
    case 'variable_declarator': {
      declared(node, scope, out);
      const source = requireSource(node.childForFieldName('value'));
      if (source !== null) out.import(node, source, '*', name().type === 'identifier' ? name().text : null);
      return undefined;
    }
    case 'call_expression': {
      const fn = node.childForFieldName('function');
      const args = node.childForFieldName('arguments');
      if (fn?.type === 'import' || requireSource(node) !== null) {
        const arg = args?.namedChild(0);
        if (arg?.type === 'string') out.ref(node, scope, 'import', '*', null, unquote(arg));
      } else target(out, fn, scope, 'call');
      return undefined;
    }
    case 'new_expression': target(out, node.childForFieldName('constructor'), scope, 'call'); return undefined;
    case 'arguments':
      for (const a of node.namedChildren) if (a.type === 'identifier' || a.type === 'member_expression') target(out, a, scope, 'use');
      return undefined;
    case 'jsx_opening_element':
    case 'jsx_self_closing_element':
      if (name() && /^[A-Z]|\./.test(name().text)) target(out, name(), scope, 'call');
      return undefined;
    case 'jsx_expression': // onClick={handler}
      target(out, node.namedChild(0), scope, 'use');
      return undefined;
    case 'shorthand_property_identifier': out.ref(node, scope, 'use', node.text); return false;
    case 'type_identifier': out.ref(node, scope, 'type', node.text); return false;
    case 'nested_type_identifier':
      out.ref(node, scope, 'type', name().text, node.childForFieldName('module').text);
      return false;
    default: return undefined;
  }
}
