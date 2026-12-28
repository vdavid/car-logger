// Shown only by builds without ui/dist.
window.car = {
	receive(state) {
		const lines = [`${state.link.phase} ${state.link.detail ?? ''}`, `${state.upload.pending} to upload ${state.upload.error ?? ''}`, ''];
		for (const [key, s] of Object.entries(state.signals)) {
			const age = Math.round((state.now - s.ts) / 1000);
			lines.push(`${key}: ${s.text ?? s.num} (${age} s ago)`);
		}
		document.getElementById('out').textContent = lines.join('\n');
	}
};
window.CarNative?.ready();
