/**
 * The car's license plates, drawn at runtime, so the number is never in the model file: a Swedish EU plate, black on
 * white, with the blue band, the stars, and the S on the left. Adapted from PersonalCRM's `web/src/lib/car/plate.ts`.
 */
import {
	BoxGeometry,
	CanvasTexture,
	Mesh,
	MeshStandardMaterial,
	PlaneGeometry,
	SRGBColorSpace
} from 'three';
import { formatPlate } from './plateText';

/** The standard long plate, in meters. */
const [width, height] = [0.52, 0.11];
const pixelsPerMeter = 3000;
const depth = 0.03;

/** Roboto on the phone. */
const font = '600 100px Roboto, "Helvetica Neue", Arial, sans-serif';

/** Without a number, the plate stays all white. */
function draw(canvas: HTMLCanvasElement, text: string) {
	const context = canvas.getContext('2d')!;
	const mm = pixelsPerMeter / 1000;
	context.setTransform(mm, 0, 0, mm, 0, 0);

	context.fillStyle = '#111111';
	context.fillRect(0, 0, 520, 110);
	context.fillStyle = '#f7f7f4';
	context.beginPath();
	context.roundRect(2.5, 2.5, 515, 105, 6);
	context.fill();
	if (!text) return;

	context.save();
	context.clip();
	context.fillStyle = '#0b3f9c';
	context.fillRect(0, 0, 44, 110);
	context.restore();
	context.fillStyle = '#ffcc00';
	for (let i = 0; i < 12; i++) {
		const angle = (i * Math.PI) / 6;
		star(context, 23.5 + Math.sin(angle) * 13, 34 - Math.cos(angle) * 13, 2.7);
	}
	context.textAlign = 'center';
	context.textBaseline = 'alphabetic';
	context.fillStyle = '#ffffff';
	write(context, 'S', 23.5, 94, 25, 40);

	context.fillStyle = '#111111';
	write(context, text, 281, 91, 73, 420);
}

/** Text with capitals `capHeight` tall, standing on `y`, centered on `x`, and no wider than `widest`. */
function write(
	context: CanvasRenderingContext2D,
	text: string,
	x: number,
	y: number,
	capHeight: number,
	widest: number
) {
	context.save();
	context.font = font;
	context.letterSpacing = text.length > 1 ? '6px' : '0px';
	const scale = capHeight / context.measureText('H').actualBoundingBoxAscent;
	// Plate letters are narrower than a text font's.
	const narrow = Math.min(0.86, widest / (context.measureText(text).width * scale));
	context.translate(x, y);
	context.scale(scale * narrow, scale);
	context.fillText(text, 0, 0);
	context.restore();
}

function star(context: CanvasRenderingContext2D, x: number, y: number, radius: number) {
	context.beginPath();
	for (let i = 0; i < 10; i++) {
		const angle = (i * Math.PI) / 5;
		const r = i % 2 === 0 ? radius : radius * 0.4;
		context.lineTo(x + Math.sin(angle) * r, y - Math.cos(angle) * r);
	}
	context.fill();
}

/** Both plates in their holders, placed for a closed car. The caller hangs the rear one on the tailgate. */
export function createPlates(text: string, anisotropy: number) {
	const canvas = document.createElement('canvas');
	canvas.width = Math.round(width * pixelsPerMeter);
	canvas.height = Math.round(height * pixelsPerMeter);
	draw(canvas, formatPlate(text));
	const texture = new CanvasTexture(canvas);
	texture.colorSpace = SRGBColorSpace;
	texture.anisotropy = anisotropy;

	const face = new MeshStandardMaterial({ map: texture, roughness: 0.8 });
	const holder = new MeshStandardMaterial({ color: '#0c0c0c', roughness: 0.8 });
	const plane = new PlaneGeometry(width, height);
	const box = new BoxGeometry(width + 0.015, height + 0.015, depth);
	const plate = (y: number, z: number, lean: number, turn: number) => {
		const back = new Mesh(box, holder);
		back.position.set(0, y, z);
		back.rotation.set(-lean, turn, 0);
		const front = new Mesh(plane, face);
		front.position.z = depth / 2 + 0.001;
		back.add(front);
		return back;
	};
	return {
		front: plate(0.488, 2.323, 0.06, 0),
		rear: plate(0.877, -2.172, 0, Math.PI),
		owned: [texture, face, holder, plane, box]
	};
}
