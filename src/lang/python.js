import { member } from '../parse.js';

export const looseUses = false;
export const packageScope = false;
export const bareFields = false;

function target(out, node, scope, kind) {
  if (node?.type === 'identifier') out.ref(node, scope, kind, node.text);
  else if (node?.type === 'attribute') {
    const self = scope.container ? ['self', 'cls'] : [];
    out.ref(node, scope, kind, ...member(out, node.childForFieldName('object'), node.childForFieldName('attribute'), self));
  }
}

export function enter(node, scope, out) {
  const top = scope.from === null;
  const name = node.childForFieldName('name');
  switch (node.type) {
    case 'comment': return false;
    case 'import_statement':
      for (const c of node.namedChildren) {
        const module = c.type === 'aliased_import' ? c.childForFieldName('name').text : c.text;
        out.import(node, module, '*', c.childForFieldName('alias')?.text ?? module);
      }
      return false;
    case 'import_from_statement': {
      const module = node.childForFieldName('module_name');
      if (node.namedChildren.some((c) => c.type === 'wildcard_import')) out.import(node, module.text, '*', null);
      for (const c of node.childrenForFieldName('name')) {
        const imported = c.type === 'aliased_import' ? c.childForFieldName('name').text : c.text;
        out.import(node, module.text, imported, c.childForFieldName('alias')?.text ?? imported);
      }
      return false;
    }
    case 'decorated_definition': return { ...scope, range: node };
    case 'decorator': target(out, node.namedChild(0), scope, 'use'); return undefined;
    case 'class_definition': {
      if (!top) return undefined;
      const from = out.symbol({ node, range: scope.range, name: name.text, kind: 'class', exported: !name.text.startsWith('_') });
      const inner = { from, container: name.text, self: null, classBody: true };
      for (const base of node.childForFieldName('superclasses')?.namedChildren ?? []) target(out, base, inner, 'inherit');
      out.children(node.childForFieldName('body'), inner);
      return false;
    }
    case 'function_definition': {
      if (!top && !scope.classBody) return { ...scope, range: undefined };
      const parent = scope.classBody ? scope.container : null;
      const from = out.symbol({ node, range: scope.range, name: name.text, kind: parent ? 'method' : 'function', parent, exported: !name.text.startsWith('_') });
      out.children(node, { from, container: scope.container, self: null }, name);
      return false;
    }
    case 'typed_parameter':
    case 'typed_default_parameter':
      out.variable(scope, (name ?? node.namedChild(0)).text, node.childForFieldName('type').text);
      return undefined;
    case 'assignment': {
      const left = node.childForFieldName('left');
      const right = node.childForFieldName('right');
      const made = right?.type === 'call' && /(^|\.)[A-Z]\w*$/.test(right.childForFieldName('function').text) ? right.childForFieldName('function').text : null;
      const type = node.childForFieldName('type')?.text ?? made;
      if (left?.type === 'identifier') {
        if (scope.classBody) out.field(scope.container, left.text, type);
        else out.variable(scope, left.text, type);
      } else if (/^self\.\w+$/.test(left?.text)) out.field(scope.container, left.text.slice(5), type);
      if (!top || left?.type !== 'identifier' || node.parent.parent?.type !== 'module') return undefined;
      const from = out.symbol({ node, name: left.text, kind: 'const', exported: !left.text.startsWith('_'), body: null });
      out.children(node, { ...scope, from }, left);
      return false;
    }
    case 'call': target(out, node.childForFieldName('function'), scope, 'call'); return undefined;
    case 'argument_list':
      for (const a of node.namedChildren) {
        target(out, a.type === 'keyword_argument' ? a.childForFieldName('value') : a, scope, 'use');
      }
      return undefined;
    case 'type':
      for (const id of node.descendantsOfType('identifier')) {
        if (id.parent.type !== 'attribute') out.ref(id, scope, 'type', id.text);
      }
      for (const a of node.descendantsOfType('attribute')) target(out, a, scope, 'type');
      return false;
    default: return undefined;
  }
}
