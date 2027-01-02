// Shared model types mirrored from the Rust core DTOs.

export type GridItem = {
	id: string
	hash: string
	kind: string | null
	width: number | null
	height: number | null
	path: string
	thumb: string | null
	rating: number
	flag: string
}

export type Area = {
	id: string
	view: string
	x: number
	y: number
	w: number
	h: number
	state: { set?: string | null; mode?: string; auto?: boolean }
}

export type Workspace = { ver: number; preset: string; areas: Area[] }
export type SetInfo = {
	uuid: string
	name: string
	path: string
	summary: string
	count: number
}
export type Editing = {
	kind: 'summary' | 'rename'
	uuid: string
	value: string
}
export type Box = { item: GridItem; x: number; y: number; w: number; h: number }
