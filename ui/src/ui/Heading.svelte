<script lang="ts">
	let { text, age }: { text: string; age?: string } = $props();
</script>

<!-- Over something from the CRM. `age` is there only when the copy is old enough to matter. -->
<h2>
	{text}{#if age}<span>{age}</span>{/if}
</h2>

<style>
	h2 {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: 0 16px;
		padding: 26px 0 10px;
		color: var(--quiet);
		font-size: 15px;
	}
	span {
		color: var(--soon);
	}
</style>
