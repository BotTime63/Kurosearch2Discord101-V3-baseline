<script lang="ts">
	let { children } = $props();
</script>

<div class="new-version">
	{@render children()}
</div>

<style>
	.new-version {
		min-height: 100vh;
		background: #111318;
		color: #ffffff;
		font-family: Arial, sans-serif;
	}
</style>
