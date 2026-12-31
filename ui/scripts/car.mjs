/**
 * Puts the detailed car into `ui/car/`, for a build of the owner's own: `node scripts/car.mjs [--from <checkout>] [--ref origin/main]`. It's in a
 * repo of its own next to this one, all rights reserved, so everybody else gets the plain car, and the app is whole with that too.
 *
 * ❌ Nothing in `ui/car/` may ever be committed here. This script only copies that repo's `app/`, as it's committed there, and runs its build.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const ui = resolve(import.meta.dirname, '..');
const option = (name, usual) => {
	const at = process.argv.indexOf(`--${name}`);
	return at < 0 ? usual : process.argv[at + 1];
};
// From a worktree too, the other repo is next to the main clone.
const git = ['rev-parse', '--path-format=absolute', '--git-common-dir'];
const main = dirname(execFileSync('git', git, { cwd: ui, encoding: 'utf8' }).trim());
const from = resolve(option('from', join(main, '../prius-v-model')));
const ref = option('ref', 'origin/main');
if (!existsSync(from)) {
	console.log(`There’s no ${from}, so the app gets the plain car.`);
	process.exit();
}

const car = join(ui, 'car');
const app = execFileSync('git', ['archive', ref, 'app'], { cwd: from, maxBuffer: 1e8 });
rmSync(car, { recursive: true, force: true });
mkdirSync(car);
execFileSync('tar', ['x', '-C', car], { input: app });
const build = [join(car, 'app/build.mjs'), '--from', from, '--ref', ref];
execFileSync('node', build, { stdio: 'inherit' });
