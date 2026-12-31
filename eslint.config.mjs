// ESLint's recommended rules, listed here so the check needs no installed package:
// `npm run lint` fetches a pinned ESLint with npx, and the package keeps zero dependencies.

const list = names => Object.fromEntries(names.map(name => [name, 'readonly']));
const shared = [
  'console', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask', 'structuredClone',
  'URL', 'URLSearchParams', 'TextEncoder', 'TextDecoder', 'AbortController', 'AbortSignal', 'fetch', 'performance',
  'atob', 'btoa', 'SharedArrayBuffer', 'Atomics',
];
const node = list([...shared, 'process', 'Buffer', 'setImmediate', 'clearImmediate']);
const browser = list([
  ...shared, 'window', 'document', 'location', 'history', 'navigator', 'localStorage', 'sessionStorage', 'innerWidth',
  'innerHeight', 'devicePixelRatio', 'requestAnimationFrame', 'cancelAnimationFrame', 'EventSource', 'Image',
  'FileReader', 'Blob', 'File', 'HTMLElement', 'ResizeObserver', 'matchMedia', 'getComputedStyle', 'addEventListener',
  'removeEventListener', 'alert', 'confirm', 'prompt', 'open', 'scrollTo', 'Event', 'CustomEvent', 'DOMParser',
  // three.js and its glTF exporter are plain scripts in app/vendor: they set a global
  'THREE',
]);

const rules = Object.fromEntries([
  'constructor-super', 'for-direction', 'getter-return', 'no-async-promise-executor', 'no-case-declarations',
  'no-class-assign', 'no-compare-neg-zero', 'no-cond-assign', 'no-const-assign', 'no-constant-binary-expression',
  'no-constant-condition', 'no-control-regex', 'no-debugger', 'no-delete-var', 'no-dupe-args', 'no-dupe-class-members',
  'no-dupe-else-if', 'no-dupe-keys', 'no-duplicate-case', 'no-empty', 'no-empty-character-class', 'no-empty-pattern',
  'no-empty-static-block', 'no-ex-assign', 'no-extra-boolean-cast', 'no-fallthrough', 'no-func-assign',
  'no-global-assign', 'no-import-assign', 'no-invalid-regexp', 'no-irregular-whitespace', 'no-loss-of-precision',
  'no-misleading-character-class', 'no-new-native-nonconstructor', 'no-nonoctal-decimal-escape', 'no-obj-calls',
  'no-octal', 'no-prototype-builtins', 'no-redeclare', 'no-regex-spaces', 'no-self-assign', 'no-setter-return',
  'no-shadow-restricted-names', 'no-sparse-arrays', 'no-this-before-super', 'no-undef', 'no-unexpected-multiline',
  'no-unreachable', 'no-unsafe-finally', 'no-unsafe-negation', 'no-unsafe-optional-chaining', 'no-unused-labels',
  'no-unused-private-class-members', 'no-unused-vars', 'no-useless-backreference', 'no-useless-catch',
  'no-useless-escape', 'no-with', 'require-yield', 'use-isnan', 'valid-typeof',
].map(rule => [rule, 'error']));
rules['no-unused-vars'] = ['error', { ignoreRestSiblings: true, caughtErrors: 'none' }];

const base = { ecmaVersion: 'latest', sourceType: 'module' };
export default [
  { ignores: ['app/vendor/**', 'node_modules/**', 'out/**', '.local/**'] },
  {
    files: ['**/*.js', '**/*.mjs'],
    languageOptions: { ...base, globals: node },
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    rules,
  },
  // the pages run in the browser; the core (core.js and the files it gathers) runs in both
  { files: ['app/**/*.js'], languageOptions: { ...base, globals: browser } },
];
