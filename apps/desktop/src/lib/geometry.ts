// Pure geometry: waterfall lane packing, virtual-scroll lookup, split lines.

import type { Area, Box, GridItem } from './types'

export const MIN = 120
export const COL_TARGET = 220
export const GAP = 8
export const OVERSCAN = 600

export function layout(items: GridItem[], width: number, square: boolean) {
	const cols = Math.max(1, Math.floor((width + GAP) / (COL_TARGET + GAP)))
	const colWidth = (width - GAP * (cols - 1)) / cols
	const heights = new Array<number>(cols).fill(0)
	const boxes: Box[] = []
	let maxHeight = 0
	for (const item of items) {
		let col = 0
		for (let i = 1; i < cols; i++) if (heights[i] < heights[col]) col = i
		const ratio = square ? 1 : (item.height ?? 3) / (item.width ?? 4)
		const h = Math.max(60, Math.round(colWidth * ratio))
		if (h > maxHeight) maxHeight = h
		boxes.push({
			item,
			x: col * (colWidth + GAP),
			y: heights[col],
			w: colWidth,
			h,
		})
		heights[col] += h + GAP
	}
	return { boxes, height: Math.max(0, ...heights), maxHeight }
}

export function firstVisible(sorted: Box[], target: number) {
	let lo = 0
	let hi = sorted.length
	while (lo < hi) {
		const mid = (lo + hi) >> 1
		if (sorted[mid].y < target) lo = mid + 1
		else hi = mid
	}
	return lo
}

export type Line = {
	axis: 'v' | 'h'
	at: number
	from: number
	to: number
	before: Area[]
	after: Area[]
}

export function splitLines(areas: Area[]): Line[] {
	const out: Line[] = []
	for (const axis of ['v', 'h'] as const) {
		const p: 'x' | 'y' = axis === 'v' ? 'x' : 'y'
		const s: 'w' | 'h' = axis === 'v' ? 'w' : 'h'
		const q: 'x' | 'y' = axis === 'v' ? 'y' : 'x'
		const t: 'w' | 'h' = axis === 'v' ? 'h' : 'w'
		const bounds = [
			...new Set(
				areas.map((a) => a[p] + a[s]).filter((v) => v > 0 && v < 1000),
			),
		]
		for (const at of bounds) {
			const before = areas.filter((a) => a[p] + a[s] === at)
			const after = areas.filter((a) => a[p] === at)
			if (!before.length || !after.length) continue
			const all = [...before, ...after]
			const from = Math.min(...all.map((a) => a[q]))
			const to = Math.max(...all.map((a) => a[q] + a[t]))
			const covers = (list: Area[]) =>
				list.some((a) => a[q] === from) &&
				list.every((a) => a[q] + a[t] <= to) &&
				list.reduce((sum, a) => sum + a[t], 0) >= to - from
			if (covers(before) && covers(after))
				out.push({ axis, at, from, to, before, after })
		}
	}
	return out
}
