import e18ePlugin from '@e18e/eslint-plugin';
import typescriptPlugin from '@typescript-eslint/eslint-plugin';
import eslintCommentsPlugin from '@eslint-community/eslint-plugin-eslint-comments';
import functionalPlugin from 'eslint-plugin-functional';
import githubPlugin from 'eslint-plugin-github';
import jsdocPlugin from 'eslint-plugin-jsdoc';
import nPlugin from 'eslint-plugin-n';
import promisePlugin from 'eslint-plugin-promise';
import sonarjsPlugin from 'eslint-plugin-sonarjs';
import unusedImportsPlugin from 'eslint-plugin-unused-imports';
import tslopPlugin from './plugins/tslop/index.js';
import { fieldOf } from './utilities.js';
import type { ESLint, Linter } from 'eslint';

interface HardenedLibrary {
  namespace: string;
  plugin: ESLint.Plugin;
  /** Rules left off, each with the reason. Every other rule is an error. */
  excluded: Record<string, string>;
}

/**
 * The JSDoc rules about types in comments. TypeScript files must not repeat
 * types in JSDoc, while JavaScript files must state them there.
 */
const JSDOC_TYPE_TAGS = [
  'require-next-type',
  'require-param-type',
  'require-property-type',
  'require-returns-type',
  'require-throws-type',
  'require-yields-type',
];

/**
 * The per-language settings for the JSDoc type rules, applied over the
 * general rule set.
 */
export const jsdocTypeRules = {
  ts: {
    ...Object.fromEntries(
      JSDOC_TYPE_TAGS.map((tag) => [`jsdoc/${tag}`, 'off' as const]),
    ),
    'jsdoc/no-undefined-types': 'off' as const,
  },
  js: { 'jsdoc/no-types': 'off' as const },
};

/** Rules that need type information and so only run on TypeScript files. */
interface HardenedRules {
  untyped: Linter.RulesRecord;
  typed: Linter.RulesRecord;
}

const NEEDS_OPTIONS = 'Matches nothing without options, so it is only noise.';

/**
 * Every JSDoc rule with the shared reason for being off. The JSDoc library
 * lists its own reasons after it, which take over for the rules they name.
 */
const JSDOC_TEMPORARILY_OFF: Record<string, string> = Object.fromEntries(
  Object.keys(jsdocPlugin.rules ?? {}).map((name) => [
    name,
    'Temporarily off while the repositories are brought to a clean baseline; to be switched back on later.',
  ]),
);

const LIBRARIES: HardenedLibrary[] = [
  {
    namespace: 'promise',
    // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment -- the plugin ships no types, so its value is any
    plugin: promisePlugin,
    excluded: {
      'avoid-new':
        'Bans every new Promise(), including correct wrappers around callback APIs and timers.',
      'no-native':
        'Only relevant to ES5 environments without a native Promise.',
      'prefer-await-to-then': 'We allow .then().',
    },
  },
  {
    namespace: 'sonarjs',
    plugin: sonarjsPlugin,
    excluded: {
      'file-name-differ-from-class':
        'Clashes with framework-fixed file names and with our own file naming convention.',
      'no-duplicate-string':
        'Flags repeated messages, headers and fixture data, where a constant hurts readability.',
      'cyclomatic-complexity':
        'Needs a large refactor across the repos; to be enabled later.',
      'cognitive-complexity':
        'Needs a large refactor across the repos; to be enabled later.',
      'no-reference-error':
        'TypeScript already reports undefined names (error 2304), and this rule cannot see types from lib.dom or the Cloudflare packages.',
      'no-implicit-dependencies':
        'knip already reports unlisted dependencies, without needing per-repo options for built-ins and subpath imports.',

      'arrow-function-convention': 'Fights Prettier.',
      'file-header':
        'Kept off by choice: we do not want licence headers in files.',
      'shorthand-property-grouping':
        'Kept off by choice: too trivial to enforce.',
    },
  },
  {
    namespace: 'jsdoc',
    plugin: jsdocPlugin,
    excluded: {
      ...JSDOC_TEMPORARILY_OFF,
      'require-example':
        'Kept off by choice: an @example on every function would be generated, untested and go stale.',
      'require-file-overview':
        'Kept off by choice: a file overview on every file, tests included, would mostly repeat the file name.',
      'no-unnecessary-type-assertion':
        'Needs the typescript-eslint parser with type information, and our plain JavaScript files sit outside any tsconfig.',
      'match-name': NEEDS_OPTIONS,
      'no-missing-syntax': NEEDS_OPTIONS,
      'no-restricted-syntax': NEEDS_OPTIONS,
      'require-tags': NEEDS_OPTIONS,
      'check-examples':
        'Deprecated and broken on ESLint 8 and later; the plugin points to its JSDoc processor instead.',
      'text-escaping':
        'Errors on every comment unless escapeHTML or escapeMarkdown is chosen, and escaping descriptions is a style choice we have not made.',
    },
  },
  {
    namespace: 'github',
    // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment -- the plugin ships no types, so its value is any
    plugin: githubPlugin,
    excluded: {
      'no-dataset':
        'We follow unicorn/dom-node-dataset (.dataset); the two rules contradict each other.',

      'unescaped-html-literal':
        'Flags every string containing markup, which HTML-generating code needs.',
      'array-foreach': 'Duplicates unicorn/no-array-for-each, which is on.',

      'filenames-match-regex': 'Would force every file to be renamed.',
      'no-then': 'We allow .then().',
    },
  },
  {
    namespace: '@eslint-community/eslint-comments',
    plugin: eslintCommentsPlugin,
    excluded: {
      'no-use':
        'Bans every directive comment, which the other rules already police.',
    },
  },
  {
    namespace: 'e18e',
    plugin: e18ePlugin,
    excluded: {
      'prefer-spread-syntax':
        'The same as unicorn/prefer-spread: it asks for spread where Array.from(text) is a string walk that @typescript-eslint/no-misused-spread rejects when spread, and its concat form collides with the other spread rules.',
      'no-spread-in-reduce':
        'Contradicts functional/immutable-data: a reduce that builds a value must either spread its accumulator (this rule) or mutate it (that rule), so no spelling satisfies both, and the code ends with a suppression either way; immutability wins, and the quadratic cost only matters on large inputs.',
      'prefer-array-fill':
        'Contradicts unicorn/no-array-from-fill: its fix writes Array.from({ length: n }).fill(1), which that rule rejects. The callback form that rule keeps is also the safe one for objects, since .fill({}) shares one object between every slot.',
      'prefer-get-or-insert':
        'Map.prototype.getOrInsert does not exist on Node 24, so the auto-fix would break the code at runtime. Switch it on once the supported Node versions have it.',
      'prefer-inline-equality':
        'Rewrites [1, 2, 3].includes(x) as chained === checks. The rule has no option for a size limit, so it also rewrites longer lists, and the code gets longer and harder to read for a negligible speed gain.',
      'prefer-slice-over-split-index':
        'Replaces the one-line split(sep)[0] with two lines (indexOf, then slice with an explicit fallback for a missing separator) for a negligible speed gain on short strings.',
      'prefer-string-fromcharcode':
        'Contradicts unicorn/prefer-code-point, which wants String.fromCodePoint; the two would undo each other.',
      'prefer-timer-args':
        'setTimeout(fn, ms, arg) reads the argument when the timer is set rather than when it fires, a subtle change in behaviour for a negligible gain.',
      'no-delete-property':
        'Its suggestion turns delete obj.key into obj.key = undefined, which changes the result of in, Object.keys and Object.hasOwn.',
      'no-indexof-equality':
        'Needs type information but does not declare it, so it crashes on files without it, and its type-aware pass runs out of memory on large projects.',
    },
  },
  {
    namespace: 'functional',
    plugin: functionalPlugin,
    // Only no-let, immutable-data and no-loop-statements are on (issues #121, #122, #123 and #124):
    // they remove mutable variables, mutation after creation and imperative loops. Everything else
    // in this plugin enforces the rest of the functional-programming paradigm, which we do not adopt.
    excluded: {
      'functional-parameters':
        'Part of the functional-programming paradigm we do not adopt: it bans rest parameters and the arguments object and demands at least one parameter, which rejects ordinary zero-argument functions and variadic helpers.',
      'no-classes':
        'Part of the functional-programming paradigm we do not adopt: classes are used on purpose (NestJS, Durable Objects, errors, framework contracts).',
      'no-class-inheritance':
        'Part of the functional-programming paradigm we do not adopt: extending Error, framework base classes and Durable Object classes is required by the platforms we build on.',
      'no-conditional-statements':
        'Part of the functional-programming paradigm we do not adopt: it bans if and switch statements, which is far beyond what code needs to be readable and safe.',
      'no-expression-statements':
        'Part of the functional-programming paradigm we do not adopt: it bans every statement that is only a call, which rejects logging, awaiting, DOM updates and every test assertion.',
      'no-mixed-types':
        'Part of the functional-programming paradigm we do not adopt: it forbids a type that mixes data and function members, which is how interfaces of services and React props are normally written.',
      'no-promise-reject':
        'Part of the functional-programming paradigm we do not adopt: Promise.reject is a normal way to fail, and @typescript-eslint/prefer-promise-reject-errors already checks what it is called with.',
      'no-return-void':
        'Part of the functional-programming paradigm we do not adopt: functions that run for their effect, such as handlers, callbacks and hooks, legitimately return nothing.',
      'no-this-expressions':
        'Part of the functional-programming paradigm we do not adopt: it follows no-classes, and classes are used on purpose.',
      'no-throw-statements':
        'Part of the functional-programming paradigm we do not adopt: throwing is how our code reports errors, with @typescript-eslint/only-throw-error checking what is thrown.',
      'no-try-statements':
        'Part of the functional-programming paradigm we do not adopt: try and catch is how our code handles failures.',
      'prefer-immutable-types':
        'Part of the functional-programming paradigm we do not adopt: it demands deeply readonly parameter and return types, the same demand as @typescript-eslint/prefer-readonly-parameter-types, which is off for its thousands of findings.',
      'prefer-property-signatures':
        'A style opinion of the functional-programming paradigm (property versus method signature), with no safety benefit; @typescript-eslint/method-signature-style is off for the same reason.',
      'prefer-tacit':
        'Part of the functional-programming paradigm we do not adopt: point-free style (passing a function instead of wrapping it in an arrow) is a style opinion that often hurts readability.',
      'readonly-type':
        'Part of the functional-programming paradigm we do not adopt: it requires readonly on every property and array type, which no repository follows.',
      'type-declaration-immutability':
        'Part of the functional-programming paradigm we do not adopt: it requires every type declaration to be named after and declared with its immutability level, a naming convention no repository follows.',
    },
  },
  {
    namespace: 'tslop',
    // The rules are ESLint ports of rules from two MIT-licensed Oxlint projects,
    // anti-slop (Dillon Mulroy) and ai-deslop (maharshi365); see
    // src/plugins/tslop/LICENSE-THIRD-PARTY.md.
    plugin: tslopPlugin,
    excluded: {
      'no-conditional-empty-object-spread':
        'Ported, enabled later: about 300 findings across the repositories, to be fixed before the rule is switched on.',
      'no-chained-type-assertions':
        'Ported, enabled later: about 320 findings across the repositories, to be fixed before the rule is switched on.',
      'no-runtime-typeof':
        'Ported, enabled later: about 760 findings across the repositories, to be fixed before the rule is switched on.',
      'no-unsafe-dictionary-type':
        'Ported, enabled later: about 590 findings across the repositories, to be fixed before the rule is switched on.',
      'require-safety-comment-for-type-assertion':
        'Ported, enabled later: thousands of findings across the repositories, and each needs a written safety comment, so it is a project of its own.',
      'no-unknown-parameters':
        'Ported, enabled later: about 480 findings across the repositories. The rule is narrowed so it no longer conflicts with @typescript-eslint/use-unknown-in-catch-callback-variable.',
      'no-reexports-outside-entrypoints':
        'Ported, enabled later: contradicts unicorn/prefer-export-from, which is on: a renamed re-export of an imported name (export { X as Y }) is reported by one rule when written as a const and by the other when written as a re-export, so it cannot satisfy both.',
      'no-reduce-accumulator-copy':
        'The same as e18e/no-spread-in-reduce: it forbids copying the accumulator, and functional/immutable-data forbids mutating it, so a reduce that builds a value cannot satisfy both.',
      'no-reflect-apply':
        'Ported, enabled later: contradicts unicorn/prefer-reflect-apply, and no narrowing of the rule removes the conflict.',
      'max-boolean-conditions':
        'Ported, enabled later: duplicates sonarjs/expression-complexity, which is on.',
      'no-duplicate-consts':
        'Ported, enabled later: it keeps state across files in the lint process, so its result depends on the order files are linted in and breaks with --cache and concurrent workers.',
      'no-duplicate-types':
        'Ported, enabled later: it keeps state across files in the lint process, so its result depends on the order files are linted in and breaks with --cache and concurrent workers.',
    },
  },
  {
    namespace: 'unused-imports',
    plugin: unusedImportsPlugin,
    excluded: {},
  },
  {
    namespace: 'n',
    plugin: nPlugin,
    excluded: {
      'no-extraneous-import': 'Cannot follow workspace and nested manifests.',
      'no-extraneous-require': 'Cannot follow workspace and nested manifests.',
      'file-extension-in-import':
        'TypeScript ESM requires .js extensions on relative imports and extensions on JSON imports, which the rule would strip or forbid.',
      'no-process-env':
        'Reading process.env is our standard way to take configuration, together with a plain .env file.',
      'no-top-level-await':
        'Only matters for published CommonJS-compatible libraries; every hit is a worker entry, build script, bin file or test, none of them published library code.',
      'no-missing-import':
        'Cannot resolve TypeScript paths; knip and import/no-unresolved already check imports.',
    },
  },
];

/**
 * The rules left off for each plugin namespace, with the reason.
 */
export const hardenedExclusions: Record<
  string,
  Record<string, string>
> = Object.fromEntries(
  LIBRARIES.map(({ namespace, excluded }) => [namespace, excluded]),
);

/**
 * Every plugin of the hardened rule set, keyed by the namespace its rules
 * are written under.
 */
export const hardenedPlugins: Record<string, ESLint.Plugin> =
  Object.fromEntries(
    LIBRARIES.map(({ namespace, plugin }) => [namespace, plugin]),
  );

/** Settings the hardened rules read. */
export const hardenedSettings: Linter.Config['settings'] = {
  jsdoc: { mode: 'typescript' },
};

/**
 * Options for the functional rules that are on. hardenedRules() turns the
 * rules on as plain errors; these are applied after it and carry the options.
 */
export const functionalRuleSettings: Linter.RulesRecord = {
  // Every let is reported, including the one in a for loop: loops are
  // reported by no-loop-statements anyway, so allowing the loop's let would
  // only hide one of two findings that disappear together with the loop.
  'functional/no-let': 'error',
  'functional/no-loop-statements': 'error',
};

/** The functional rule that needs type information, with its options. */
export const functionalTypedRuleSettings: Linter.RulesRecord = {
  // ignoreClasses: 'fieldsOnly' allows `this.field = value` (a constructor or
  // a method that sets its own field) but still reports mutating the array or
  // object a field holds. ignoreImmediateMutation (the default, written out)
  // allows mutating a value in the expression that creates it, such as
  // [...items].sort(), so a copy-then-sort passes while items.sort() is reported.
  // Building an object in a variable and returning it right away is not allowed
  // by any option of this rule: build it in one expression instead.
  'functional/immutable-data': [
    'error',
    { ignoreClasses: 'fieldsOnly', ignoreImmediateMutation: true },
  ],
};

/**
 * Whether a rule needs type information, which its metadata says.
 * @param rule - The rule definition of a plugin.
 * @returns True when the rule cannot run without a TypeScript project.
 */
function needsTypes(rule: unknown): boolean {
  return Boolean(
    fieldOf(fieldOf(fieldOf(rule, 'meta'), 'docs'), 'requiresTypeChecking'),
  );
}

/**
 * Turns on, as errors, every rule of the library that is neither deprecated
 * nor excluded. New rules shipped by a plugin are therefore on by default.
 * @param library - The plugin and the rules to leave off.
 * @returns The rules split by whether they need type information.
 */
function rulesOf(library: HardenedLibrary): HardenedRules {
  const live = Object.entries(library.plugin.rules ?? {})
    .map(([name, rule]) => ({
      name,
      deprecated: Boolean(fieldOf(fieldOf(rule, 'meta'), 'deprecated')),
      needsTypes: needsTypes(rule),
    }))
    .filter(
      ({ name, deprecated }) => !deprecated && !(name in library.excluded),
    );
  const errorsFor = (typed: boolean): Linter.RulesRecord =>
    Object.fromEntries(
      live
        .filter((rule) => rule.needsTypes === typed)
        .map(({ name }) => [`${library.namespace}/${name}`, 'error' as const]),
    );
  return { untyped: errorsFor(false), typed: errorsFor(true) };
}

/**
 * Builds the hardened rule set: every rule of every plugin on as an error,
 * minus the exclusions listed above.
 * @returns The rules for any file and the ones that also need type information.
 */
export function hardenedRules(): HardenedRules {
  const all = LIBRARIES.map((library) => rulesOf(library));
  return {
    untyped: Object.fromEntries(
      all.flatMap((rules) => Object.entries(rules.untyped)),
    ),
    typed: Object.fromEntries(
      all.flatMap((rules) => Object.entries(rules.typed)),
    ),
  };
}

/**
 * Core ESLint rules switched on for every code file, beyond `recommended`.
 */
export const bannedApiRuleSettings: Linter.RulesRecord = {
  // Dialogs from window.alert, confirm and prompt block the main thread, cannot
  // be styled, trap no focus and are suppressed in embedded browsers (#104).
  // Use the shared Dialog and ConfirmDialog components or a native <dialog>.
  'no-alert': 'error',
  // One entry for every restricted property. Each is allowed in the one place
  // that implements the shared helper by an inline disable that states why.
  'no-restricted-properties': [
    'error',
    {
      property: 'toFixed',
      message:
        'toFixed ignores the locale and cannot group digits or express units and percentages: format text a person reads with Intl.NumberFormat (#99). For machine output (ids, ETags, cache keys, CSV, JSON), disable this line with the reason.',
    },
    {
      property: 'localeCompare',
      message:
        'localeCompare without a fixed locale orders text differently on the server and in the browser: use the shared compareText, which is built on Intl.Collator (#100). For ids and keys, disable this line with the reason.',
    },
    ...['toLocaleString', 'toLocaleDateString', 'toLocaleTimeString'].map(
      (property) => ({
        property,
        message: `${property} uses the runtime default locale, or scatters one inline locale over many call sites: use the Intl formatters of the shared module with an explicit locale (#101).`,
      }),
    ),
  ],
};

/**
 * Globals that only a test file may use: a describe, it or test outside a
 * test file is never run by the test runner (#18).
 */
export const testOnlyGlobals: { name: string; message: string }[] = [
  'describe',
  'it',
  'test',
].map((name) => ({
  name,
  message: `${name} outside a test file is never run: move the test to a test file, or import ${name} from your test library if this file is a test helper.`,
}));

/**
 * The unicorn rules left off. Unicorn is enabled through its own `all`
 * config, so these are switched off after it.
 */
export const unicornExclusions = {
  'catch-error-name':
    'It wants the catch binding called error, and renames it to error_ when error is already in scope (an unrenamed import of a core error, a nested catch), which sonarjs/variable-name rejects with no fixer, so the two cannot both be satisfied; the binding name is left to the author, and unicorn/prevent-abbreviations still bans e.',
  'prefer-iterator-concat':
    'Rewrites [...a, ...b] and new Set([...a, ...b]) into Iterator.concat(...), which exists neither in Node 22 nor in the TypeScript lib, so the fixed code fails tsc and at runtime.',
  'prefer-spread':
    'Rewrites Array.from(text) into [...text], which @typescript-eslint/no-misused-spread reports on a string (it splits at code points, cutting characters that are several of them), and a.concat(b) forms collide with the spread rules; the bug-finding rule wins, and no-useless-spread still removes needless spreads.',
  'consistent-function-scoping':
    'Kept off by choice: it reports almost only code that is fine as written, such as a small formatter next to its only use or a React event handler inside its component, and most hits are in tests.',
  'try-complexity':
    'Kept off by choice: fixing the existing code is a large refactor for little gain, and an oversized try block is caught in review. If the code is ever cleaned up, max: 5 is the setting to start with.',
  'no-null':
    'null is required by JSON, the DOM, databases (a missing column is null, and binding undefined drops the value) and React refs, and the rule cannot tell where. Enabling it is tracked in mridang/eslint-defaults#157.',
  'no-array-reduce':
    'Kept off by choice: it reports 85 reductions and its auto-fix repairs only one of them, so enabling it means rewriting the rest by hand.',
  'number-literal-case':
    'Conflicts with Prettier, which writes hex digits in lower case.',
  'no-nested-ternary':
    'Conflicts with Prettier, which formats nested ternaries itself.',
  'empty-brace-spaces':
    'Conflicts with Prettier, which owns the spacing inside braces.',
  'template-indent':
    'Conflicts with Prettier, which owns the indentation of template literals.',
};

/**
 * The abbreviations unicorn/prevent-abbreviations leaves alone. They are
 * conventional and read clearly here. The list is deliberately short: single
 * letters (i, j, e) and ambiguous words (doc, docs, rel, str) are still reported.
 */
const ALLOWED_ABBREVIATIONS = [
  'req',
  'res',
  'db',
  'ctx',
  'err',
  'env',
  'args',
  'params',
  'props',
  'opts',
  'idx',
  'arg',
  'tmp',
  'pkg',
  'fn',
  'acc',
  'ref',
  'src',
  'msg',
  'dir',
];

/**
 * Unicorn rules that run with options, or that unicorn's own `all` config
 * leaves off but we switch on. They are applied after `all` and the exclusions.
 */
export const unicornRuleSettings: Linter.RulesRecord = {
  // Arrow bodies such as .catch(() => undefined) are clearer than () => {}.
  // A function that returns a value on some paths needs an explicit return
  // type, which makes this rule leave `return undefined` alone and satisfies
  // sonarjs/no-inconsistent-returns.
  // checkArguments: false keeps the explicit `undefined` argument of a call: the rule's fixer
  // deletes the initial value of reduce<T | undefined>(fn, undefined), which sonarjs/reduce-initial-value
  // then needs and which the code no longer type checks without.
  'unicorn/no-useless-undefined': [
    'error',
    { checkArrowFunctionBody: false, checkArguments: false },
  ],
  'unicorn/prevent-abbreviations': [
    'error',
    {
      replacements: Object.fromEntries(
        ALLOWED_ABBREVIATIONS.map((word) => [word, false]),
      ),
    },
  ],
  // Switched off in unicorn's `all` config; there are no findings in any repository.
  'unicorn/no-negated-condition': 'error',
};

/**
 * Options for the tslop rules that are on. The rule set is built from the
 * exclusions above; these are applied after it.
 */
export const tslopRuleSettings: Linter.RulesRecord = {
  // A test replaces a module only when the code under test imports it
  // directly and it can load only inside its runtime (a Next request, the
  // Next font loader, the Cloudflare Worker adapter, the nuqs Next adapter), so
  // no parameter can take a stand-in. Every other module is still reported.
  'tslop/no-module-mocking': [
    'error',
    {
      allow: [
        'next/headers',
        'next/font/google',
        'next/font/local',
        '@opennextjs/cloudflare',
        'nuqs/adapters/next/app',
      ],
    },
  ],
};

/**
 * typescript-eslint rules switched on in addition to its `recommended` set,
 * decided one by one against 34 repositories (mridang/eslint-defaults#139).
 * Rules without options run with their defaults. A rule listed with options
 * says in a comment why it needs them.
 */
export const typescriptRuleSettings: Linter.RulesRecord = {
  // No findings in any repository today: they only guard new code.
  '@typescript-eslint/adjacent-overload-signatures': 'error',
  '@typescript-eslint/ban-tslint-comment': 'error',
  '@typescript-eslint/consistent-type-assertions': 'error',
  '@typescript-eslint/consistent-type-exports': 'error',
  '@typescript-eslint/no-array-delete': 'error',
  '@typescript-eslint/no-confusing-non-null-assertion': 'error',
  '@typescript-eslint/no-for-in-array': 'error',
  '@typescript-eslint/no-implied-eval': 'error',
  '@typescript-eslint/no-meaningless-void-operator': 'error',
  '@typescript-eslint/no-mixed-enums': 'error',
  '@typescript-eslint/no-non-null-asserted-nullish-coalescing': 'error',
  '@typescript-eslint/no-unnecessary-parameter-property-assignment': 'error',
  '@typescript-eslint/no-unnecessary-qualifier': 'error',
  '@typescript-eslint/no-unsafe-unary-minus': 'error',
  '@typescript-eslint/no-useless-empty-export': 'error',
  '@typescript-eslint/prefer-find': 'error',
  '@typescript-eslint/prefer-for-of': 'error',
  '@typescript-eslint/prefer-literal-enum-member': 'error',
  '@typescript-eslint/prefer-reduce-type-parameter': 'error',
  '@typescript-eslint/prefer-regexp-exec': 'error',
  '@typescript-eslint/prefer-return-this-type': 'error',
  '@typescript-eslint/related-getter-setter-pairs': 'error',
  '@typescript-eslint/require-array-sort-compare': 'error',
  '@typescript-eslint/restrict-plus-operands': 'error',

  // An auto-fix or only a handful of findings.
  '@typescript-eslint/await-thenable': 'error',
  '@typescript-eslint/consistent-generic-constructors': 'error',
  '@typescript-eslint/consistent-type-imports': 'error',
  '@typescript-eslint/default-param-last': 'error',
  '@typescript-eslint/dot-notation': 'error',
  '@typescript-eslint/no-duplicate-type-constituents': 'error',
  '@typescript-eslint/no-generated-empty-object-type': 'error',
  '@typescript-eslint/no-import-type-side-effects': 'error',
  '@typescript-eslint/no-inferrable-types': 'error',
  '@typescript-eslint/no-redundant-type-constituents': 'error',
  '@typescript-eslint/no-unnecessary-boolean-literal-compare': 'error',
  '@typescript-eslint/no-unnecessary-template-expression': 'error',
  '@typescript-eslint/no-unnecessary-type-arguments': 'error',
  '@typescript-eslint/no-unnecessary-type-assertion': 'error',
  '@typescript-eslint/no-useless-constructor': 'error',
  '@typescript-eslint/no-useless-default-assignment': 'error',
  '@typescript-eslint/non-nullable-type-assertion-style': 'error',
  '@typescript-eslint/prefer-function-type': 'error',
  '@typescript-eslint/prefer-includes': 'error',
  '@typescript-eslint/prefer-optional-chain': 'error',
  '@typescript-eslint/prefer-readonly': 'error',
  '@typescript-eslint/prefer-string-starts-ends-with': 'error',
  '@typescript-eslint/promise-function-async': 'error',
  '@typescript-eslint/return-await': 'error',
  '@typescript-eslint/use-unknown-in-catch-callback-variable': 'error',

  // Rules that catch real bugs, reviewed one at a time.
  '@typescript-eslint/no-base-to-string': 'error',
  // A static method cannot lose `this`, so it is not reported.
  '@typescript-eslint/unbound-method': ['error', { ignoreStatic: true }],
  '@typescript-eslint/no-misused-promises': 'error',
  '@typescript-eslint/no-misused-spread': 'error',
  '@typescript-eslint/no-unnecessary-type-conversion': 'error',
  '@typescript-eslint/restrict-template-expressions': 'error',
  // Passing an error on as it arrived (typed any or unknown) is fine; a string
  // or an object literal is still reported.
  '@typescript-eslint/prefer-promise-reject-errors': [
    'error',
    { allowThrowingAny: true, allowThrowingUnknown: true },
  ],
  // At its default strictness the rule reports a missing case even when the
  // switch has a default branch. This reports only a switch over a union that
  // has no default and misses a value, for example after a member is added.
  '@typescript-eslint/switch-exhaustiveness-check': [
    'error',
    { considerDefaultExhaustiveForUnions: true },
  ],
  // The Chrome typings mark part of the `chrome` global as the deprecated
  // Chrome Apps platform, which does not apply to browser extensions. The
  // package form of the allow ({ from: 'package', package: '@types/chrome' })
  // only matches a value whose type is declared in that package, so it covers
  // `chrome.runtime.sendMessage(...)` but not the namespace in a type position
  // such as `chrome.tabs.Tab`, where the identifier has no type to look up. A
  // plain name matches the identifier itself, in both positions. Only
  // identifiers named `chrome` are allowed; deprecated members such as
  // `chrome.tabs.executeScript` are still reported on their own name.
  '@typescript-eslint/no-deprecated': ['error', { allow: ['chrome'] }],
  // The apps throw an HTTP Response on purpose to end a request handler. Any
  // other value that is not an Error is still reported. A project with the
  // DOM library declares Response in the lib; a Node-only project gets it from
  // the types that ship with Node.
  '@typescript-eslint/only-throw-error': [
    'error',
    {
      allow: [
        { from: 'lib', name: 'Response' },
        { from: 'package', package: 'undici-types', name: 'Response' },
      ],
    },
  ],
  // A cast that narrows `unknown` or widens a type is a claim the compiler
  // cannot check; it hides the bug at the cast and shows up far away.
  '@typescript-eslint/no-unsafe-type-assertion': 'error',
  // Reports a check TypeScript knows is always true or false: a dead branch,
  // or a null check on a value that cannot be null (usually a stale type).
  '@typescript-eslint/no-unnecessary-condition': 'error',
  // `return handler()` or `x = handler()` of a void call hides that nothing
  // is returned. The arrow shorthand `onClick={() => handler(x)}` is how event
  // handlers are written everywhere, so it is allowed.
  '@typescript-eslint/no-confusing-void-expression': [
    'error',
    { ignoreArrowShorthand: true },
  ],
  // `count || 0` turns a real 0 into the default; `??` replaces only null and
  // undefined. For strings `title || url` deliberately falls back on an empty
  // string too, so string operands are not reported.
  '@typescript-eslint/prefer-nullish-coalescing': [
    'error',
    { ignorePrimitives: { string: true } },
  ],
  // A shadowed variable is read for the wrong one. The base rule does not
  // understand TypeScript (types, enums, overloads), so this one replaces it.
  // hoist 'functions' reports shadowing of a function declared later, which is
  // hoisted and usable, but not of a const declared later (not usable yet).
  '@typescript-eslint/no-shadow': ['error', { hoist: 'functions' }],
  // `any` leaking into typed code. Most findings come from a few untyped
  // imports; type those once and the rest follows.
  '@typescript-eslint/no-unsafe-argument': 'error',
  '@typescript-eslint/no-unsafe-assignment': 'error',
  '@typescript-eslint/no-unsafe-call': 'error',
  '@typescript-eslint/no-unsafe-enum-assignment': 'error',
  '@typescript-eslint/no-unsafe-enum-comparison': 'error',
  '@typescript-eslint/no-unsafe-member-access': 'error',
  '@typescript-eslint/no-unsafe-return': 'error',
};

/**
 * The typescript-eslint rules left off, with the reason. Every rule of the
 * plugin is either on (its `recommended` set or the settings above) or listed
 * here, and a test enforces that.
 */
export const typescriptExclusions = {
  'no-unsafe-class-instance-assignment':
    'New in typescript-eslint 8.73: not yet measured across the repositories, so it is left off until the rule-impact run has counted its findings.',
  // Judged and kept off.
  'no-magic-numbers':
    'Reports every bare number, including 0, 1, 2 and HTTP status codes: 29,067 findings across the repositories, 72% of them in tests, and no auto-fix. Making it useful means ignoring most of what it checks.',
  'naming-convention':
    'Needs a configuration per repository: API payloads and database columns use snake_case, and about 11,800 names would have to be listed or renamed.',
  'prefer-readonly-parameter-types':
    'Demands readonly types on every parameter: about 6,600 findings, no auto-fix, and little gain over what TypeScript already checks.',
  'explicit-function-return-type':
    'TypeScript infers return types, and requiring them everywhere is about 3,800 findings of upkeep.',
  'explicit-module-boundary-types':
    'Overlaps explicit-function-return-type, which is off for the same reason.',
  'explicit-member-accessibility':
    'Forces a public keyword on every class member (about 1,900 findings) for no safety gain.',
  'strict-boolean-expressions':
    'Bans ordinary truthiness checks such as if (value); far too strict, about 1,600 findings.',
  'no-non-null-assertion':
    'The ! operator is a deliberate escape hatch used in about 900 places; the no-unsafe-* rules cover the real risks.',
  'max-params': 'An arbitrary limit.',
  'method-signature-style':
    'A style opinion (method versus property signature) with no safety benefit.',
  'no-use-before-define':
    'TypeScript already reports use before definition, and function and class order is a style matter.',
  'member-ordering':
    'The order of class members is handled by the perfectionist plugin.',
  'parameter-properties':
    'Bans the constructor parameter-property shorthand that our classes and NestJS use.',
  'class-methods-use-this':
    'Noisy for methods that implement an interface or a framework contract.',
  'prefer-destructuring': 'A style opinion.',
  'no-empty-function':
    'No-op callbacks such as () => {} are common and intentional.',
  'consistent-indexed-object-style':
    'A style opinion (Record versus index signature).',
  'array-type': 'A style opinion (T[] versus Array<T>).',
  'no-dynamic-delete':
    'delete obj[key] on a dictionary is a normal operation, and the rule only flags the dynamic key.',
  'consistent-return':
    'Duplicates sonarjs/no-inconsistent-returns, which is on.',
  'consistent-type-definitions':
    'A style opinion (interface versus type alias).',
  'no-extraneous-class':
    'Flags classes with only static members, which are used on purpose.',
  'no-unnecessary-type-parameters': 'Noisy for generic helpers.',
  'unified-signatures': 'A style opinion.',
  'no-invalid-void-type': 'A style opinion.',
  'no-unused-private-class-members':
    'Duplicates the base ESLint rule of the same name, which is on.',
  'no-dupe-class-members':
    'TypeScript and the base ESLint rule already report duplicate class members.',
  'no-redeclare':
    'TypeScript and the base ESLint rule already report redeclared variables.',
  'no-invalid-this':
    'TypeScript already reports an invalid this with noImplicitThis.',
  'init-declarations':
    'Forces initialisation at the declaration, which clashes with a let that is assigned inside a try.',
  'no-restricted-types': 'Matches nothing without options.',
  'class-literal-property-style':
    'A style opinion with no benefit that justifies it.',
  'prefer-enum-initializers':
    'A style opinion with no benefit that justifies it.',

  // Judged and kept off, with the measurement behind each.
  'require-await':
    'Contradicts @typescript-eslint/promise-function-async, which is on: one requires async on a function that returns a promise, the other reports an async function without await; its only fix drops async, which breaks types and raises await-thenable (measured: chowdown tsc errors 4 to 421, broadsheet 0 to 235).',
  'strict-void-return':
    'Its only fix adds void, which no-void and sonarjs/void-use then report; the one real hazard, an async callback, is already reported by no-misused-promises; 85% of its findings are returned unsubscribe functions and mocks in tests.',
};

/**
 * The rules of typescriptRuleSettings that need type information, which
 * cannot run on files outside a tsconfig.
 * @returns The rule names, with the plugin prefix.
 */
export function typescriptTypedRules(): string[] {
  const typed = new Set(
    Object.entries(typescriptPlugin.rules)
      .filter(([, rule]) => needsTypes(rule))
      .map(([name]) => name),
  );
  return Object.keys(typescriptRuleSettings).filter((name) =>
    typed.has(name.replace('@typescript-eslint/', '')),
  );
}
