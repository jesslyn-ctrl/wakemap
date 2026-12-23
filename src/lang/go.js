import { member } from '../parse.js';

export const looseUses = true; // handlers such as `h.Create` are often passed as values
export const packageScope = true;
export const bareFields = false;

const BUILTIN = new Set(('append cap clear close complex copy delete imag len make max min new panic print println real recover '
  + 'any bool byte comparable complex64 complex128 error float32 float64 int int8 int16 int32 int64 rune string uint uint8 uint16 uint32 uint64 uintptr nil true false').split(' '));
const exported = (name) => /^\p{Lu}/u.test(name);

function target(out, node, scope, kind) {
  if (node?.type === 'identifier') {
    if (!BUILTIN.has(node.text)) out.ref(node, scope, kind, node.text);
  } else if (node?.type === 'selector_expression') {
    const self = scope.self ? [scope.self] : [];
    out.ref(node, scope, kind, ...member(out, node.childForFieldName('operand'), node.childForFieldName('field'), self));
  }
}

const typeName = (node) => (node ? /([\p{L}_][\p{L}\p{N}_]*)(\[.*\])?\)?$/u.exec(node.text)?.[1] : null);

function embed(node, scope, out) {
  const type = node.type === 'field_declaration' ? node.childForFieldName('type') : node.namedChild(0);
  if (type?.type === 'type_identifier' && !BUILTIN.has(type.text)) out.ref(node, scope, 'inherit', type.text);
  else if (type?.type === 'qualified_type') {
    out.ref(node, scope, 'inherit', type.childForFieldName('name').text, type.childForFieldName('package').text);
  }
}

export function enter(node, scope, out) {
  const top = scope.from === null;
  const name = node.childForFieldName('name');
  switch (node.type) {
    case 'comment': return false;
    case 'import_spec': {
      const source = node.childForFieldName('path').text.slice(1, -1);
      const last = source.replace(/\/v\d+$/, '').split('/').pop();
      if (name?.text === '_') out.import(node, source, '', null);
      else out.import(node, source, '*', name?.text === '.' ? null : name?.text ?? last);
      return false;
    }
    case 'type_spec':
    case 'type_alias': {
      if (!top) return undefined;
      const type = node.childForFieldName('type');
      const kind = { struct_type: 'struct', interface_type: 'interface' }[type?.type] ?? 'type';
      const only = node.parent.namedChildren.length === 1;
      const from = out.symbol({ node, range: only ? node.parent : node, name: name.text, kind, exported: exported(name.text), body: kind === 'type' ? null : type.namedChild(0) });
      out.children(node, { ...scope, from, container: name.text }, name);
      return false;
    }
    case 'field_declaration':
      if (!name) embed(node, scope, out);
      for (const n of node.childrenForFieldName('name')) out.field(scope.container, n.text, node.childForFieldName('type').text);
      return undefined;
    case 'parameter_declaration':
      for (const n of node.childrenForFieldName('name')) out.variable(scope, n.text, node.childForFieldName('type').text);
      return undefined;
    case 'short_var_declaration': {
      const [left, right] = [node.childForFieldName('left'), node.childForFieldName('right')];
      if (left.namedChildren.length === 1 && right.namedChildren.length === 1) {
        const value = right.namedChild(0).type === 'unary_expression' ? right.namedChild(0).childForFieldName('operand') : right.namedChild(0);
        if (value?.type === 'composite_literal') out.variable(scope, left.text, value.childForFieldName('type').text);
      }
      return undefined;
    }
    case 'type_elem':
      if (node.namedChildren.length === 1) embed(node, scope, out);
      return undefined;
    case 'const_spec':
    case 'var_spec': {
      for (const n of node.childrenForFieldName('name')) out.variable(scope, n.text, node.childForFieldName('type')?.text);
      if (!top) return undefined;
      let from = null;
      const names = node.childrenForFieldName('name').filter((n) => n.type === 'identifier' && n.text !== '_');
      for (const n of names) {
        const index = out.symbol({ node, name: n.text, kind: node.type === 'const_spec' ? 'const' : 'var', exported: exported(n.text), body: null });
        from ??= index;
      }
      for (const c of node.namedChildren) if (!names.some((n) => n.id === c.id)) out.visit(c, { ...scope, from });
      return false;
    }
    case 'function_declaration': {
      const from = out.symbol({ node, name: name.text, kind: 'function', exported: exported(name.text) });
      out.children(node, { ...scope, from }, name);
      return false;
    }
    case 'method_declaration': {
      const receiver = node.childForFieldName('receiver');
      const param = receiver.namedChildren.find((c) => c.type === 'parameter_declaration');
      const parent = typeName(param?.childForFieldName('type'));
      const from = out.symbol({ node, name: name.text, kind: 'method', parent, exported: exported(name.text) });
      out.children(node, { from, container: parent, self: param?.childForFieldName('name')?.text ?? null }, receiver);
      return false;
    }
    case 'call_expression': target(out, node.childForFieldName('function'), scope, 'call'); return undefined;
    case 'argument_list':
      for (const a of node.namedChildren) target(out, a, scope, 'use');
      return undefined;
    case 'qualified_type':
      out.ref(node, scope, 'type', name.text, node.childForFieldName('package').text);
      return false;
    case 'type_identifier':
      if (!BUILTIN.has(node.text)) out.ref(node, scope, 'type', node.text);
      return false;
    default: return undefined;
  }
}
