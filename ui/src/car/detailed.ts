/**
 * A more detailed car, if there is one. It comes from a private repo, and nothing of it is in this one: not its shapes, not its code, and not the
 * names of its parts. `scripts/car.mjs` puts it into the gitignored `ui/car/`. All that this side knows is that `car/app/scene.ts` makes a
 * `CarScene`. Without it, the app builds and works with the plain car.
 */
import type { CarScene, Options } from './scene';

interface Detailed {
	createDetailedScene(options: Options): Promise<CarScene>;
}
const [load] = Object.values(import.meta.glob<Detailed>('../../car/app/scene.ts'));

export const detailed = load !== undefined;
export const createDetailedScene = async (options: Options) =>
	(await load()).createDetailedScene(options);
