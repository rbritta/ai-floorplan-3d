#!/usr/bin/env node
// CLI of ai-floorplan-3d: the way in for AIs and scripts. Commands live in src/commands/*.js
// (one file per subject, each exporting a list of { name, group, usage, help, args, options, run, writes, globals }:
// `writes` says the command changes something, so it takes --if-version and --note; `globals` lists the options of
// every command it uses, when it does not use them all).
// Every change goes through src/house.js: a lock, an atomic write, the scenario version and a copy in the history.
//
// Exit codes: 0 done; 1 error (bad arguments, invalid value); 2 validate found errors, or a change brought one;
// 3 not found; 4 conflict; 5 busy (another process held the file too long).
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { openFromConfig, ROOT, fail } from '../src/house.js';
import { suggest, validate, houseFor, checkItem, buildLevels, fmt } from '../src/core.js';

/** Options every command takes. --if-version and --note go with every command that changes something. */
export const GLOBAL = {
  house: 'text',
  scenario: 'text',
  folder: 'text',
  json: 'bool',
  help: 'bool',
  'if-version': 'number',
  note: 'text',
};
const EVERY = 'every command: --house ID, --scenario ID, --folder DIR, --json; changes: --if-version N, --note "..."';
const PLACE = ['house', 'scenario', 'folder'];

export async function loadCommands() {
  const dir = path.join(ROOT, 'src', 'commands'),
    commands = new Map();
  for (const f of fs
    .readdirSync(dir)
    .filter(f => f.endsWith('.js'))
    .sort()) {
    for (const c of (await import(pathToFileURL(path.join(dir, f)).href)).default) {
      if (commands.has(c.name)) throw new Error(`duplicate command: ${c.name} (${f})`);
      commands.set(c.name, { args: [0, 0], options: {}, ...c, file: f });
    }
  }
  return commands;
}

/** The command name: the first word that is not an option or the value of one. */
function commandName(argv) {
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--') return argv[i + 1];
    if (a.startsWith('--')) {
      const k = a.slice(2).split('=')[0];
      if (!a.includes('=') && GLOBAL[k] && GLOBAL[k] !== 'bool') i++;
      continue;
    }
    return a;
  }
  return undefined;
}

/**
 * Splits argv by the options the command declares. A boolean option never takes the next word;
 * an unknown option is an error, with the closest known one.
 */
export function parse(argv, options) {
  const opts = {},
    args = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--') {
      args.push(...argv.slice(i + 1));
      break;
    }
    if (!a.startsWith('--') || a === '--') {
      args.push(a);
      continue;
    }
    const eq = a.indexOf('='),
      key = eq > 0 ? a.slice(2, eq) : a.slice(2),
      kind = options[key];
    if (!kind) {
      const near = suggest(key, Object.keys(options));
      throw fail(`unknown option --${key}${near ? ` (did you mean --${near}?)` : ''}`);
    }
    if (kind === 'bool') {
      if (eq < 0) opts[key] = true;
      else if (/^(true|yes|1)$/i.test(a.slice(eq + 1))) opts[key] = true;
      else if (/^(false|no|0)$/i.test(a.slice(eq + 1))) opts[key] = false;
      else throw fail(`--${key} is a switch: --${key} or --${key}=false`);
      continue;
    }
    let value = eq > 0 ? a.slice(eq + 1) : argv[++i];
    if (value === undefined || (eq < 0 && value.startsWith('--') && value.length > 2))
      throw fail(`--${key} needs a value`);
    if (kind === 'number') {
      const n = Number(String(value).replace(',', '.'));
      if (!Number.isFinite(n) || value === '') throw fail(`--${key} must be a number (got "${value}")`);
      value = n;
    }
    opts[key] = value;
  }
  return { opts, args };
}

const ORDER = ['Read', 'Change', 'House', 'Scenarios and history', 'Photos', 'See (JPEG image)', 'Export', 'Houses'];
function help(commands) {
  const groups = new Map();
  for (const c of commands.values()) {
    if (!groups.has(c.group)) groups.set(c.group, []);
    groups.get(c.group).push(c);
  }
  const pos = g => {
    const i = ORDER.indexOf(g);
    return i < 0 ? 99 : i;
  };
  const line = c =>
    c.usage.length <= 36 ? `  ${c.usage.padEnd(38)}${c.help}` : `  ${c.usage}\n  ${''.padEnd(38)}${c.help}`;
  return (
    `ai-floorplan-3d <command> [arguments] [--house ID] [--scenario ID] [--folder DIR] [--json]\n` +
    [...groups]
      .sort((p, q) => pos(p[0]) - pos(q[0]))
      .map(([g, l]) => `\n${g}\n` + l.map(line).join('\n'))
      .join('\n') +
    `\n\nhelp <command> shows one command. Changes save a new version of what they change (the scenario, house.json or the` +
    `\nphoto catalog) and keep the previous one in the history; --note "..." says why (history shows it; without it,` +
    `\nthe command itself is noted) and --if-version N refuses if that version is no longer N.` +
    `\nExit codes: 0 done, 1 error, 2 validate found errors (or a change brought one), 3 not found, 4 conflict,` +
    `\n5 busy. Recipes: RECIPES.md.`
  );
}
function helpFor(c) {
  const opts = Object.entries(c.options).map(([k, v]) => `--${k}${v === 'bool' ? '' : ` <${v}>`}`);
  const takes = c.globals
    ? c.globals.length
      ? `also: ${c.globals.map(k => `--${k}`).join(', ')}`
      : ''
    : c.writes
      ? EVERY
      : 'every command: --house ID, --scenario ID, --folder DIR, --json';
  return (
    `ai-floorplan-3d ${c.usage}\n  ${c.help}` +
    (c.more ? `\n\n${c.more}` : '') +
    (opts.length ? `\n\noptions: ${opts.join(' ')}` : '') +
    (takes ? `\n${takes}` : '')
  );
}

/** Runs one command line. Returns the exit code (0, or 2 when validate finds errors); throws on errors. */
export async function main(argv = process.argv.slice(2), print = console.log) {
  const commands = await loadCommands(),
    name = commandName(argv);
  if (!name || name === 'help') {
    const { args } = parse(argv, GLOBAL),
      topic = args[1] && commands.get(args[1]);
    if (args[1] && !topic) throw fail(`unknown command: ${args[1]}`);
    print(topic ? helpFor(topic) : help(commands));
    return 0;
  }
  const command = commands.get(name);
  if (!command) {
    const near = suggest(name, [...commands.keys()]);
    throw fail(
      `unknown command: ${name}${near ? ` (did you mean ${near}?)` : ''}. Run ai-floorplan-3d help for the list.`,
    );
  }
  const { opts, args: all } = parse(argv, { ...GLOBAL, ...command.options }),
    args = all.slice(1);
  if (opts['if-version'] != null && !(Number.isInteger(opts['if-version']) && opts['if-version'] >= 0))
    throw fail('--if-version is a version number (see scenarios)');
  // an option the command would not use is an error, not something quietly ignored
  if (!command.writes && (opts['if-version'] != null || opts.note != null))
    throw fail(`${name} changes nothing: --if-version and --note go with commands that change something`);
  if (command.globals)
    for (const k of Object.keys(GLOBAL))
      if (opts[k] != null && k !== 'help' && !command.globals.includes(k))
        throw fail(
          `${name} does not take --${k}${PLACE.includes(k) ? ': it works on the config, not on one house' : ''}`,
        );
  if (opts.help) {
    print(helpFor(command));
    return 0;
  }
  const [min, max] = command.args;
  if (args.length < min || args.length > max)
    throw fail(
      `${args.length < min ? 'missing arguments' : 'too many arguments'}. Usage: ai-floorplan-3d ${command.usage}`,
    );
  const json = !!opts.json;
  let opened = null;
  const house = () => opened || (opened = openFromConfig({ folder: opts.folder, house: opts.house }));
  const scenarioId = () => opts.scenario || house().defaultScenario();
  const out = (text, obj) => print(json ? JSON.stringify(obj === undefined ? text : obj) : text);
  // without --note, a change is noted by the command that made it
  const own = Object.entries(opts)
      .filter(([k]) => !(k in GLOBAL))
      .map(([k, v]) => (v === true ? `--${k}` : `--${k} ${v}`)),
    autoNote = [name, ...args, ...own].join(' ').slice(0, 200);
  const guard = ({ auto = true } = {}) => ({
    ifVersion: opts['if-version'] ?? null,
    note: opts.note || (auto ? autoNote : null),
  });
  // errors a change brings (not the ones already there): a room bigger than the lot is a size in centimetres, so
  // that change is refused; any other is saved and said, with exit code 2, so a script does not go on unaware
  let brought = [],
    moved = [];
  const errorsOf = c =>
    new Map(
      validate(houseFor(house().house, c), c.items)
        .filter(p => p.level === 'error')
        .map(p => [`${p.id} ${p.code}`, p]),
    );
  const insideOf = c => Object.assign({}, ...buildLevels(houseFor(house().house, c), c.items).map(b => b.inside));
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const ctx = {
    args,
    opts,
    json,
    print,
    out,
    house,
    scenarioId,
    exitCode: 0,
    guard,
    change: (fn, origin = 'cli') =>
      house().change(
        scenarioId(),
        c => {
          const was = errorsOf(c),
            items = new Map(c.items.map(i => [i.id, JSON.stringify(i)])),
            inside = insideOf(c),
            r = fn(c);
          // every item the command touched meets the same checks as set (move and edge write fields directly)
          const touched = c.items.filter(i => items.get(i.id) !== JSON.stringify(i));
          for (const i of touched) {
            const p = checkItem(i);
            if (p.length) throw fail(`${i.id}: ${p.map(q => q.msg).join('; ')}`);
          }
          brought = [...errorsOf(c)].filter(([k]) => !was.has(k)).map(([, p]) => p);
          const big = brought.find(p => p.code === 'bigger-than-lot');
          if (big) throw fail(`${big.id}: ${big.msg}`);
          // a room the command did not touch whose inside measure changed: its walls moved with its neighbours
          const now = insideOf(c),
            mine = new Set(touched.map(i => i.id));
          moved = Object.keys(now)
            .filter(id => !mine.has(id) && inside[id] && now[id] && !same(inside[id], now[id]))
            .map(id => ({ id, was: inside[id], now: now[id] }));
          return r;
        },
        { origin, ...guard() },
      ),
    done: (msg, result, extra = {}) => {
      if (brought.length) ctx.exitCode = 2;
      out(
        `${msg}${result && result.changed === false ? ' (nothing changed)' : result && result.version ? ` · version ${result.version}` : ''}` +
          moved
            .map(
              m =>
                `\n${m.id} inside is now ${fmt(m.now[0])} × ${fmt(m.now[1])} (was ${fmt(m.was[0])} × ${fmt(m.was[1])}): a wall it shares moved`,
            )
            .join('') +
          brought.map(p => `\nerror ${p.id}: ${p.msg} (saved; this change brought it)`).join(''),
        {
          ok: true,
          msg,
          changed: result ? result.changed !== false : undefined,
          version: result ? result.version : undefined,
          ...(brought.length ? { problems: brought } : {}),
          ...(moved.length ? { insideChanged: moved } : {}),
          ...extra,
        },
      );
    },
  };
  await command.run(ctx);
  return ctx.exitCode;
}

// running as a program (node bin/cli.js, the npm bin, or pm2, which gives the path in pm_exec_path), not imported by the tests
const isThis = f => {
  try {
    return !!f && import.meta.url.toLowerCase() === pathToFileURL(fs.realpathSync(f)).href.toLowerCase();
  } catch {
    return false;
  }
};
if (isThis(process.argv[1]) || isThis(process.env.pm_exec_path))
  main().then(
    code => {
      if (code) process.exitCode = code;
    },
    e => {
      const status = e.status || 1,
        code = status === 404 ? 3 : status === 409 ? 4 : status === 423 ? 5 : 1;
      if (process.argv.some(a => /^--json(=(true|yes|1))?$/i.test(a)))
        console.log(JSON.stringify({ ok: false, error: e.message, status: e.status || null }));
      else console.error('error: ' + e.message);
      if (!e.status && process.env.FLOORPLAN3D_DEBUG) console.error(e.stack);
      process.exitCode = code;
    },
  );
