/**
 * The hybrid battery's model file, and the only place that knows where it lives. Whatever replaces it keeps the nodes `block-1` to `block-8`, with
 * `cell-<block>-<n>` in them: ui/model/CLAUDE.md, "The hybrid battery".
 */
import url from '../../model/battery/battery.glb?url';
import type { Group, Mesh, MeshStandardMaterial, Object3D } from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/** What lies over the cells. */
const covers = ['case-top', 'case-front', 'case-sides', 'air-channels', 'busbars', 'wiring'];

export interface BatteryModel {
	group: Group;
	/** Each block's node and its cells' own material, by its number from 1. */
	blocks: Map<number, { node: Object3D; material: MeshStandardMaterial }>;
	dispose(): void;
}

const isMesh = (node: Object3D): node is Mesh => 'isMesh' in node;

export async function loadBattery(): Promise<BatteryModel> {
	const { scene } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(url);
	for (const name of covers) {
		const cover = scene.getObjectByName(name);
		if (cover) cover.visible = false;
	}
	const blocks: BatteryModel['blocks'] = new Map();
	const own: MeshStandardMaterial[] = [];
	for (let block = 1; ; block++) {
		const node = scene.getObjectByName(`block-${block}`);
		if (!node) break;
		let material: MeshStandardMaterial | undefined;
		node.traverse((part) => {
			if (!isMesh(part) || !part.name.startsWith(`cell-${block}-`)) return;
			// All cells in the file share one. A block's cells only ever have one color, since the car tells no more.
			if (!material) {
				material = (part.material as MeshStandardMaterial).clone();
				material.metalness = 0.2;
				own.push(material);
			}
			part.material = material;
		});
		if (material) blocks.set(block, { node, material });
	}
	return {
		group: scene,
		blocks,
		dispose() {
			for (const material of own) material.dispose();
			scene.traverse((part) => {
				if (!isMesh(part)) return;
				part.geometry.dispose();
				for (const material of [part.material].flat()) material.dispose();
			});
		}
	};
}

/** The block that a hit thing belongs to. */
export function blockOf(node: Object3D | null): number | undefined {
	for (let at = node; at; at = at.parent) {
		const found = /^block-(\d+)$/.exec(at.name);
		if (found) return Number(found[1]);
	}
	return undefined;
}
