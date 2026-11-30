import vm from 'node:vm';
import { parse } from 'acorn';
import { transform } from 'esbuild';

/**
 * Escenas «libres»: una animación en TSX escrita por la IA. Antes de usarla se compila y se revisa:
 * - Solo puede usar sus propias variables y unas pocas cosas permitidas (Math, interpolate,
 *   spring…). Nada de red (fetch, WebSocket), disco (require, process), eval ni Function.
 * - Sin `this`, `import`, clases ni acceso a constructor/prototipos (por ahí se llega a Function).
 * - Todo acceso con corchetes pasa por un guardián que bloquea esas llaves en vivo.
 * - Se prueba en una caja aislada de Node, con tiempo límite, en el primer, el del medio y el último
 *   cuadro. En el render (Free.tsx) además solo dibuja etiquetas sin enlaces ni archivos externos.
 *
 * La escena debe definir `function Escena({ frame, fps, dur, width, height, u, colors, fonts, title, text, items })`.
 */

const GLOBALS = new Set(['Math', 'Number', 'String', 'Array', 'Boolean', 'Object', 'JSON', 'Map', 'Set', 'parseInt', 'parseFloat', 'isNaN', 'isFinite', 'Infinity', 'NaN', 'undefined', 'h', 'Fragment', '__k', 'interpolate', 'spring', 'Easing', 'random']);
const BAD_PROPS = new Set(['constructor', '__proto__', 'prototype', 'caller', 'callee', 'arguments', 'call', 'apply', 'bind', 'defineProperty', 'defineProperties', 'getPrototypeOf', 'setPrototypeOf', 'getOwnPropertyDescriptor', 'getOwnPropertyDescriptors', '__defineGetter__', '__defineSetter__', '__lookupGetter__', '__lookupSetter__', 'fromCharCode', 'raw']);
const BAD_NODES = new Set(['ThisExpression', 'ImportExpression', 'MetaProperty', 'WithStatement', 'ClassDeclaration', 'ClassExpression', 'Super', 'TaggedTemplateExpression', 'DebuggerStatement', 'AwaitExpression', 'YieldExpression', 'ImportDeclaration', 'ExportNamedDeclaration', 'ExportDefaultDeclaration', 'ExportAllDeclaration']);

export class FreeSceneError extends Error {}

type N = { type: string; start: number; end: number; [k: string]: any };

function walk(node: N, fn: (n: N, parent: N | null, key: string) => void, parent: N | null = null, key = '') {
  fn(node, parent, key);
  for (const [k, v] of Object.entries(node)) {
    if (k === 'type' || k === 'start' || k === 'end') continue;
    if (Array.isArray(v)) v.forEach((c) => c && typeof c.type === 'string' && walk(c, fn, node, k));
    else if (v && typeof v === 'object' && typeof v.type === 'string') walk(v, fn, node, k);
  }
}

/** Nombres que el código declara (variables, funciones, parámetros, desestructuración). */
function declared(ast: N): Set<string> {
  const out = new Set<string>();
  const pattern = (p: N | null) => {
    if (!p) return;
    if (p.type === 'Identifier') out.add(p.name);
    else if (p.type === 'ObjectPattern') p.properties.forEach((q: N) => pattern(q.type === 'RestElement' ? q.argument : q.value));
    else if (p.type === 'ArrayPattern') p.elements.forEach((q: N | null) => pattern(q));
    else if (p.type === 'RestElement') pattern(p.argument);
    else if (p.type === 'AssignmentPattern') pattern(p.left);
  };
  walk(ast, (n) => {
    if (n.type === 'VariableDeclarator') pattern(n.id);
    if (n.type === 'FunctionDeclaration' || n.type === 'FunctionExpression' || n.type === 'ArrowFunctionExpression') {
      if (n.id) out.add(n.id.name);
      n.params.forEach(pattern);
    }
    if (n.type === 'CatchClause') pattern(n.param);
  });
  return out;
}

/** Compila y revisa el TSX. Devuelve el JS listo para Free.tsx o lanza un error explicando qué falta. */
export async function compileFreeScene(code: string): Promise<string> {
  if (!code?.trim()) throw new FreeSceneError('La escena libre no tiene código.');
  if (code.length > 12000) throw new FreeSceneError('El código de la escena libre es demasiado largo (máx. 12 000 caracteres).');
  if (/(^|[^\w$.])(import|require)\s*[\s({'"*]/m.test(code)) throw new FreeSceneError('La escena libre no es segura: no se permite import ni require.');
  const src = code.replace(/^\s*export\s+default\s+/gm, '').replace(/^\s*export\s+/gm, '');
  let js: string;
  try {
    js = (await transform(src, { loader: 'tsx', jsx: 'transform', jsxFactory: 'h', jsxFragment: 'Fragment', target: 'es2020', legalComments: 'none' })).code;
  } catch (e) {
    throw new FreeSceneError(`No compila: ${e instanceof Error ? e.message.split('\n').slice(0, 3).join(' ') : e}`);
  }
  let ast: N;
  try {
    ast = parse(js, { ecmaVersion: 2022, sourceType: 'script' }) as unknown as N;
  } catch (e) {
    throw new FreeSceneError(`No se pudo leer: ${e instanceof Error ? e.message : e}`);
  }
  const names = declared(ast);
  if (!names.has('Escena')) throw new FreeSceneError('Falta la función «Escena».');
  const problems: string[] = [];
  const guards: { start: number; end: number }[] = [];
  walk(ast, (n, parent, key) => {
    if (BAD_NODES.has(n.type)) problems.push(`no se permite ${n.type}`);
    if ((n.type === 'FunctionDeclaration' || n.type === 'FunctionExpression' || n.type === 'ArrowFunctionExpression') && (n.async || n.generator)) problems.push('no se permiten funciones async ni generadores');
    if (n.type === 'NewExpression' && !(n.callee.type === 'Identifier' && ['Array', 'Map', 'Set'].includes(n.callee.name))) problems.push('solo se permite new Array, Map o Set');
    if (n.type === 'MemberExpression') {
      if (!n.computed && BAD_PROPS.has(n.property.name)) problems.push(`no se permite .${n.property.name}`);
      if (n.computed) {
        if (n.property.type === 'Literal' && typeof n.property.value === 'string' && BAD_PROPS.has(n.property.value)) problems.push(`no se permite ["${n.property.value}"]`);
        if (!(n.property.type === 'Literal' && typeof n.property.value === 'number')) guards.push({ start: n.property.start, end: n.property.end });
      }
    }
    if ((n.type === 'Property' || n.type === 'MethodDefinition') && !n.computed && n.key?.type === 'Identifier' && (n.key.name === '__proto__' || n.kind === 'get' || n.kind === 'set')) problems.push('no se permiten getters, setters ni __proto__');
    if (n.type === 'Identifier') {
      const isKey = (parent?.type === 'MemberExpression' && key === 'property' && !parent.computed)
        || (parent?.type === 'Property' && key === 'key' && !parent.computed)
        || ((parent?.type === 'LabeledStatement' || parent?.type === 'BreakStatement' || parent?.type === 'ContinueStatement') && key === 'label');
      if (!isKey && !names.has(n.name) && !GLOBALS.has(n.name)) problems.push(`no se permite usar «${n.name}»`);
    }
    if (n.type === 'Literal' && typeof n.value === 'string' && /https?:|\/\/|url\(\s*['"]?(?!#)|javascript:/i.test(n.value)) problems.push('no se permiten enlaces ni archivos externos');
    if (n.type === 'TemplateElement' && /https?:|\/\/|url\(\s*['"]?(?!#)|javascript:/i.test(n.value.raw)) problems.push('no se permiten enlaces ni archivos externos');
  });
  if (problems.length) throw new FreeSceneError(`La escena libre no es segura: ${[...new Set(problems)].slice(0, 6).join('; ')}.`);
  // Cada acceso con corchetes pasa por __k (bloquea «constructor» y compañía armados en vivo).
  let out = js;
  for (const g of guards.sort((a, b) => b.start - a.start)) out = `${out.slice(0, g.start)}__k(${out.slice(g.start, g.end)})${out.slice(g.end)}`;
  await testFreeScene(out);
  return out;
}

/** Prueba la escena en una caja aislada (sin red, disco ni eval) en tres cuadros. */
export async function testFreeScene(compiled: string): Promise<void> {
  const h = (type: unknown, props: unknown, ...children: unknown[]) => ({ type: typeof type === 'function' ? (type as (p: unknown) => unknown)({ ...(props as object), children }) : type, props, children });
  const interpolate = (x: number, inp: number[], outp: number[], o: { extrapolateLeft?: string; extrapolateRight?: string; easing?: (t: number) => number } = {}) => {
    if (!Array.isArray(inp) || !Array.isArray(outp) || inp.length !== outp.length || inp.length < 2) throw new Error('interpolate: rangos inválidos');
    let i = 1;
    while (i < inp.length - 1 && x > inp[i]) i++;
    let t = (x - inp[i - 1]) / (inp[i] - inp[i - 1] || 1);
    if (o.extrapolateLeft === 'clamp' && t < 0) t = 0;
    if (o.extrapolateRight === 'clamp' && t > 1) t = 1;
    if (o.easing) t = o.easing(t);
    return outp[i - 1] + (outp[i] - outp[i - 1]) * t;
  };
  const spring = ({ frame, fps }: { frame: number; fps: number }) => { const t = Math.max(0, frame / (fps || 30)); return 1 - Math.exp(-6 * t) * Math.cos(8 * t); };
  const lin = (t: number) => t;
  const Easing = { linear: lin, ease: lin, quad: lin, cubic: lin, sin: lin, exp: lin, circle: lin, bezier: () => lin, in: () => lin, out: () => lin, inOut: () => lin, elastic: () => lin, back: () => lin, bounce: lin };
  const __k = (k: unknown) => { if (typeof k === 'number' || (typeof k === 'string' && !BAD_PROPS.has(k))) return k; throw new Error('Acceso no permitido.'); };
  const random = (s: number) => { const x = Math.sin(s * 12.9898) * 43758.5453; return x - Math.floor(x); };
  const sandbox = { h, Fragment: 'fragment', __k, interpolate, spring, Easing, random, out: null as unknown };
  const ctx = vm.createContext(sandbox, { codeGeneration: { strings: false, wasm: false } });
  const props = (frame: number) => ({ frame, fps: 30, dur: 90, width: 1080, height: 1920, u: 1, colors: { bg: '#000000', bg2: '#111111', primary: '#ff0000', secondary: '#00ff00', text: '#ffffff', muted: '#999999' }, fonts: { heading: 'Inter', body: 'Inter' }, title: 'Título', text: 'Texto de prueba', items: ['uno', 'dos', 'tres'] });
  for (const f of [0, 45, 89]) {
    try {
      vm.runInContext(`${compiled}\nout = Escena(${JSON.stringify(props(f))});`, ctx, { timeout: 800 });
    } catch (e) {
      throw new FreeSceneError(`La escena libre falla en el cuadro ${f}: ${e instanceof Error ? e.message : String(e)}`);
    }
    if (sandbox.out == null || typeof sandbox.out !== 'object') throw new FreeSceneError(`La escena libre no dibuja nada en el cuadro ${f}.`);
  }
}
