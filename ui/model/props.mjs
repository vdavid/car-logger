/**
 * Cuts what isn't the car itself out of `prius-plus.glb`, for the detailed car, which brings all else: the person with the belt's two ways,
 * jacks, stands, and the marks of the jack points. `node props.mjs` after a build.
 */
import { NodeIO, PropertyType } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { prune } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
	'meshopt.decoder': MeshoptDecoder,
	'meshopt.encoder': MeshoptEncoder
});
const document = await io.read(new URL('prius-plus.glb', import.meta.url).pathname);
const root = document.getRoot();
const props = /^(person|jack-(stand|point)-|floor-jack-)/;
const kept = root.listNodes().filter((node) => props.test(node.getName()));
const [scene] = root.listScenes();
for (const child of scene.listChildren()) scene.removeChild(child);
for (const node of kept) scene.addChild(node);
const below = new Set();
for (const node of kept) node.traverse((it) => below.add(it));
for (const node of root.listNodes()) if (!below.has(node)) node.dispose();
document.createExtension(EXTMeshoptCompression).setRequired(true);
await document.transform(
	prune({ keepExtras: true, propertyTypes: Object.values(PropertyType).filter((it) => it !== PropertyType.ROOT) })
);
await io.write(new URL('props.glb', import.meta.url).pathname, document);
console.log(`${kept.length} props`);
