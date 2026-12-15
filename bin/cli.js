#!/usr/bin/env node
// CLI of ai-floorplan-3d: the way in for AIs and scripts. Commands live in src/commands/*.js
// (one file per subject, each exporting a list of { name, group, usage, help, run }).
// Every change goes through src/house.js: atomic write, scenario version and a copy in the history.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { openFromConfig, ROOT, fail } from '../src/house.js';

export async function loadCommands() {
  const dir = path.join(ROOT, 'src', 'commands'),
    m = new Map();
  for (const f of fs
    .readdirSync(dir)
    .filter(f => f.endsWith('.js'))
    .sort()) {
    for (const c of (await import(pathToFileURL(path.join(dir, f)).href)).default) {
      if (m.has(c.name)) throw new Error(`duplicate command: ${c.name} (${f})`);
      m.set(c.name, { ...c, file: f });
    }
  }
  return m;
}

function parse(argv) {
  const o = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2),
        v = argv[i + 1];
      if (v === undefined || v.startsWith('--')) o[k] = true;
      else {
        o[k] = v;
        i++;
      }
    } else o._.push(a);
  }
  return o;
}

const ORDER = ['Read', 'Change', 'Scenarios and history', 'Photos', 'See (JPEG image)', 'Houses'];
function help(cmds) {
  const groups = new Map();
  for (const c of cmds.values()) {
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
    `\n\nChanges save a new version of the scenario and keep the previous one in the history. Recipes: RECIPES.md.`
  );
}

export async function main(argv = process.argv.slice(2), print = console.log) {
  const o = parse(argv),
    [name, ...a] = o._,
    json = !!o.json,
    cmds = await loadCommands();
  if (!name || name === 'help' || o.help) return print(help(cmds));
  const c = cmds.get(name);
  if (!c) throw fail(`unknown command: ${name}. Run ai-floorplan-3d with no arguments for the list.`);
  let house = null;
  const H = () => house || (house = openFromConfig({ folder: o.folder, house: o.house }));
  const sid = () => o.scenario || H().defaultScenario();
  const out = (txt, obj) => print(json ? JSON.stringify(obj === undefined ? txt : obj, null, 1) : txt);
  const ctx = {
    o,
    a,
    json,
    print,
    out,
    H,
    sid,
    change: (fn, origin = 'cli') => H().change(sid(), fn, { origin }),
    done: (msg, r) =>
      out(`${msg}${r && r.changed === false ? ' (nothing changed)' : r ? ` · version ${r.version}` : ''}`, {
        ok: true,
        msg,
        version: r ? r.version : undefined,
      }),
  };
  return c.run(ctx);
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
  main().catch(e => {
    console.error('error: ' + e.message);
    process.exit(e.status === 404 ? 3 : e.status === 409 ? 4 : 1);
  });
