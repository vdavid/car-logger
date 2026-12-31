/** Where the car stands: what its paint mirrors, and the floor under it. */
import {
	BoxGeometry,
	CanvasTexture,
	Color,
	Mesh,
	MeshBasicMaterial,
	PlaneGeometry,
	PMREMGenerator,
	Scene,
	type WebGLRenderer
} from 'three';

/** A dark photo studio with long soft lights: a black car is drawn by what it reflects. */
export function createStudio(renderer: WebGLRenderer) {
	const room = new Scene();
	const box = new BoxGeometry();
	const made: MeshBasicMaterial[] = [];
	const add = (color: string, power: number, size: number[], at: number[]) => {
		const material = new MeshBasicMaterial({ color: new Color(color).multiplyScalar(power) });
		material.side = 2;
		made.push(material);
		const mesh = new Mesh(box, material);
		mesh.scale.fromArray(size);
		mesh.position.fromArray(at);
		room.add(mesh);
	};
	add('#1c2126', 1, [24, 12, 24], [0, 4, 0]);
	add('#0c0e10', 1, [24, 0.1, 24], [0, -1.9, 0]);
	// Two long strips over the car draw its shoulders and roof, the low ones its flanks and both ends.
	add('#ffffff', 9, [1.1, 0.1, 11], [3.4, 7.5, 0]);
	add('#ffffff', 9, [1.1, 0.1, 11], [-3.4, 7.5, 0]);
	add('#dfeaff', 5, [0.1, 1.1, 14], [11, 2.6, 0]);
	add('#dfeaff', 5, [0.1, 1.1, 14], [-11, 2.6, 0]);
	// Seen from above, upright panels mirror what's below the horizon: without these the flanks are a black hole.
	add('#c8d6e6', 1.1, [0.1, 1.7, 16], [10, -0.9, 0]);
	add('#c8d6e6', 1.1, [0.1, 1.7, 16], [-10, -0.9, 0]);
	add('#c8d6e6', 0.8, [14, 1.7, 0.1], [0, -0.9, 10]);
	add('#c8d6e6', 0.8, [14, 1.7, 0.1], [0, -0.9, -10]);
	add('#ffffff', 5, [9, 1.2, 0.1], [0, 3, 11]);
	add('#ffffff', 5, [9, 1.2, 0.1], [0, 3, -11]);
	const pmrem = new PMREMGenerator(renderer);
	const target = pmrem.fromScene(room, 0.02);
	pmrem.dispose();
	box.dispose();
	for (const material of made) material.dispose();
	return target;
}

/** A pool of light on the floor, so a black car has an outline, and a soft shadow under it. */
export function createGround() {
	const patch = (
		width: number,
		length: number,
		color: string,
		stops: [number, number][],
		order: number
	) => {
		const canvas = document.createElement('canvas');
		canvas.width = canvas.height = 256;
		const context = canvas.getContext('2d')!;
		const gradient = context.createRadialGradient(128, 128, 0, 128, 128, 128);
		for (const [at, alpha] of stops) gradient.addColorStop(at, `rgb(255 255 255 / ${alpha})`);
		context.fillStyle = gradient;
		context.fillRect(0, 0, 256, 256);
		const map = new CanvasTexture(canvas);
		const geometry = new PlaneGeometry(width, length);
		const material = new MeshBasicMaterial({
			map,
			color,
			transparent: true,
			depthWrite: false,
			toneMapped: false
		});
		const mesh = new Mesh(geometry, material);
		mesh.rotation.x = -Math.PI / 2;
		mesh.position.y = 0.001 * order;
		mesh.renderOrder = order - 10;
		return { mesh, owned: [map, geometry, material] };
	};
	const pool = patch(
		9,
		11,
		'#56616b',
		[
			[0, 0.75],
			[0.45, 0.42],
			[0.75, 0.12],
			[1, 0]
		],
		1
	);
	const shadow = patch(
		2.9,
		5.9,
		'#000000',
		[
			[0, 0.95],
			[0.6, 0.75],
			[1, 0]
		],
		2
	);
	const own = pool.mesh.material.color.clone();
	const paint = (color?: string) => {
		if (color) pool.mesh.material.color.set(color);
		else pool.mesh.material.color.copy(own);
	};
	return { paint, meshes: [pool.mesh, shadow.mesh], owned: [...pool.owned, ...shadow.owned] };
}
