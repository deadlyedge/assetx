// Path helpers shared by panes.

export function baseName(path: string) {
	const parts = path.split(/[\\/]/)
	return parts[parts.length - 1] || path
}
