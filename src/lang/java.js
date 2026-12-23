import { member } from '../parse.js';

export const looseUses = false;
export const packageScope = true;
export const bareFields = true;

const KINDS = {
  class_declaration: 'class', interface_declaration: 'interface', enum_declaration: 'enum',
  record_declaration: 'class', annotation_type_declaration: 'interface',
};
const modifiers = (node) => node.namedChildren.find((c) => c.type === 'modifiers')?.text ?? '';
const simpleType = (node) => (node?.type === 'generic_type' ? node.namedChild(0) : node);

function inherit(node, scope, out) {
  for (const c of node.namedChildren) {
    if (c.type === 'type_list') inherit(c, scope, out);
    else if (simpleType(c).type === 'type_identifier') out.ref(c, scope, 'inherit', simpleType(c).text);
  }
}

export function enter(node, scope, out) {
  const name = node.childForFieldName('name');
  switch (node.type) {
    case 'line_comment':
    case 'block_comment':
    case 'package_declaration': return false;
    case 'import_declaration': {
      const path = node.namedChildren.find((c) => c.type !== 'asterisk').text;
      if (node.namedChildren.some((c) => c.type === 'asterisk')) out.import(node, path, '*', null);
      else {
        const dot = path.lastIndexOf('.');
        out.import(node, path.slice(0, dot), path.slice(dot + 1), path.slice(dot + 1));
      }
      return false;
    }
    case 'class_declaration':
    case 'interface_declaration':
    case 'enum_declaration':
    case 'record_declaration':
    case 'annotation_type_declaration': {
      const from = out.symbol({ node, name: name.text, kind: KINDS[node.type], parent: scope.container, exported: /\bpublic\b/.test(modifiers(node)) });
      const inner = { from, container: name.text, self: null };
      for (const c of node.namedChildren) {
        if (['superclass', 'super_interfaces', 'extends_interfaces'].includes(c.type)) inherit(c, inner, out);
        else if (c.id !== name.id) out.visit(c, inner);
      }
      return false;
    }
    case 'method_declaration':
    case 'constructor_declaration':
    case 'compact_constructor_declaration': {
      if (!scope.container) return undefined;
      const from = out.symbol({ node, name: name.text, kind: node.type === 'method_declaration' ? 'method' : 'constructor', parent: scope.container, exported: /\bpublic\b/.test(modifiers(node)) });
      out.children(node, { ...scope, from }, name);
      return false;
    }
    case 'formal_parameter':
      out.variable(scope, name?.text, node.childForFieldName('type').text);
      return undefined;
    case 'local_variable_declaration':
      for (const d of node.childrenForFieldName('declarator')) {
        const value = d.childForFieldName('value');
        const type = node.childForFieldName('type').text;
        out.variable(scope, d.childForFieldName('name').text, type !== 'var' ? type : value?.type === 'object_creation_expression' ? value.childForFieldName('type').text : null);
      }
      return undefined;
    case 'field_declaration':
      for (const d of node.childrenForFieldName('declarator')) out.field(scope.container, d.childForFieldName('name').text, node.childForFieldName('type').text);
      if (/\bstatic\b/.test(modifiers(node)) && /\bfinal\b/.test(modifiers(node))) {
        for (const d of node.childrenForFieldName('declarator')) {
          out.symbol({ node, name: d.childForFieldName('name').text, kind: 'const', parent: scope.container, exported: /\bpublic\b/.test(modifiers(node)), body: null });
        }
      }
      return undefined;
    case 'method_invocation': {
      const object = node.childForFieldName('object');
      if (object) out.ref(node, scope, 'call', ...member(out, object, name, ['this']));
      else out.ref(node, scope, 'call', name.text);
      return undefined;
    }
    case 'object_creation_expression': {
      const type = simpleType(node.childForFieldName('type'));
      if (type?.type === 'type_identifier') out.ref(node, scope, 'call', type.text);
      return undefined;
    }
    case 'method_reference': {
      const [object, method] = [node.namedChild(0), node.namedChild(1)];
      if (object && method) out.ref(node, scope, 'call', ...member(out, object, method, ['this']));
      return undefined;
    }
    case 'marker_annotation':
    case 'annotation': out.ref(node, scope, 'type', name.text); return undefined;
    case 'type_identifier': out.ref(node, scope, 'type', node.text); return false;
    default: return undefined;
  }
}
