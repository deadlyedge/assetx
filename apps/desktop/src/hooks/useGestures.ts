// Pointer gestures on the workspace: edge resize, titlebar dock/swap, corner
// split/merge. Behaviour mirrors the layout prototype; everything here only
// converts pointer positions into workspace mutations.

import type * as React from 'react'
import { type Line, MIN } from '../lib/geometry'
import type { Area, Workspace } from '../lib/types'
import { joinable } from '../lib/workspace-ops'

export type Hint = {
	label: string
	left: number
	top: number
	width: number
	height: number
}

type Zone = 'l' | 'r' | 't' | 'b' | 'c'

type Options = {
	wsRef: React.RefObject<Workspace | null>
	/** The workspace element the coordinates are measured against. */
	boxRef: React.RefObject<HTMLDivElement | null>
	mutate: (fn: (draft: Workspace) => void) => void
	splitArea: (id: string, axis: 'v' | 'h', ratio: number) => void
	dockInto: (srcId: string, targetId: string, zone: Zone) => void
	joinInto: (id: string, otherId: string) => void
	setHint: (hint: Hint | null) => void
}

export function useGestures({
	wsRef,
	boxRef,
	mutate,
	splitArea,
	dockInto,
	joinInto,
	setHint,
}: Options) {
	function rectPx(a: Area, box: DOMRect) {
		return {
			left: (a.x / 1000) * box.width,
			top: (a.y / 1000) * box.height,
			width: (a.w / 1000) * box.width,
			height: (a.h / 1000) * box.height,
		}
	}

	function areaAt(x: number, y: number): Area | null {
		const box = boxRef.current?.getBoundingClientRect()
		if (!box || !wsRef.current) return null
		const mx = ((x - box.left) * 1000) / box.width
		const my = ((y - box.top) * 1000) / box.height
		if (mx < 0 || my < 0 || mx > 1000 || my > 1000) return null
		return (
			wsRef.current.areas.find(
				(a) => mx >= a.x && mx <= a.x + a.w && my >= a.y && my <= a.y + a.h,
			) ?? null
		)
	}

	function zoneAt(a: Area, x: number, y: number, box: DOMRect): Zone {
		const r = rectPx(a, box)
		const rx = (x - box.left - r.left) / r.width
		const ry = (y - box.top - r.top) / r.height
		const d = { l: rx, r: 1 - rx, t: ry, b: 1 - ry }
		const keys = Object.keys(d) as ('l' | 'r' | 't' | 'b')[]
		const best = keys.sort((p, q) => d[p] - d[q])[0]
		return d[best] < 0.28 ? best : 'c'
	}

	function drag(onMove: (ev: PointerEvent) => void, onUp: () => void) {
		const up = () => {
			window.removeEventListener('pointermove', onMove)
			window.removeEventListener('pointerup', up)
			onUp()
		}
		window.addEventListener('pointermove', onMove)
		window.addEventListener('pointerup', up)
	}

	/** Drag a splitter edge: the pointer position becomes the new boundary. */
	function startSplitter(line: Line, e: React.PointerEvent) {
		e.preventDefault()
		const box = boxRef.current?.getBoundingClientRect()
		if (!box) return
		const size = line.axis === 'v' ? box.width : box.height
		const p = line.axis === 'v' ? 'x' : 'y'
		const s = line.axis === 'v' ? 'w' : 'h'
		const min = (MIN * 1000) / size
		const lo = Math.max(...line.before.map((a) => a[p] + min))
		const hi = Math.min(...line.after.map((a) => a[p] + a[s] - min))
		if (lo > hi) return
		drag(
			(ev) => {
				const pos =
					line.axis === 'v' ? ev.clientX - box.left : ev.clientY - box.top
				const v = Math.round(Math.max(lo, Math.min(hi, (pos * 1000) / size)))
				mutate((draft) => {
					for (const a of draft.areas) {
						if (line.before.some((b) => b.id === a.id)) a[s] = v - a[p]
						else if (line.after.some((b) => b.id === a.id)) {
							a[s] += a[p] - v
							a[p] = v
						}
					}
				})
			},
			() => {},
		)
	}

	/** Drag a pane header onto another pane: edge docks, centre swaps. */
	function startHeaderDrag(id: string, e: React.PointerEvent) {
		const el = e.target as HTMLElement
		if (el.closest('select,button,input,textarea')) return
		e.preventDefault()
		const box = boxRef.current?.getBoundingClientRect()
		if (!box) return
		const sx = e.clientX
		const sy = e.clientY
		let act: (() => void) | null = null
		drag(
			(ev) => {
				act = null
				if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 6) {
					setHint(null)
					return
				}
				const o = areaAt(ev.clientX, ev.clientY)
				if (!o || o.id === id) {
					setHint(null)
					return
				}
				const z = zoneAt(o, ev.clientX, ev.clientY, box)
				const r = rectPx(o, box)
				if (z === 'c') {
					setHint({ label: 'Swap', ...r })
					act = () => dockInto(id, o.id, 'c')
					return
				}
				const v = z === 'l' || z === 'r'
				setHint({
					label: 'Dock',
					left: r.left + (z === 'r' ? r.width / 2 : 0),
					top: r.top + (z === 'b' ? r.height / 2 : 0),
					width: v ? r.width / 2 : r.width,
					height: v ? r.height : r.height / 2,
				})
				act = () => dockInto(id, o.id, z)
			},
			() => {
				setHint(null)
				act?.()
			},
		)
	}

	/** Drag a corner inward to split it, or onto a neighbor to merge. */
	function startCorner(id: string, e: React.PointerEvent) {
		e.preventDefault()
		e.stopPropagation()
		const box = boxRef.current?.getBoundingClientRect()
		if (!box) return
		const sx = e.clientX
		const sy = e.clientY
		let act: (() => void) | null = null
		drag(
			(ev) => {
				act = null
				setHint(null)
				const src = wsRef.current?.areas.find((a) => a.id === id)
				if (!src) return
				const other = areaAt(ev.clientX, ev.clientY)
				if (!other) return
				if (other.id !== id) {
					if (joinable(src, other)) {
						setHint({ label: 'Merge', ...rectPx(other, box) })
						act = () => joinInto(id, other.id)
					}
					return
				}
				const dx = Math.abs(ev.clientX - sx)
				const dy = Math.abs(ev.clientY - sy)
				if (Math.max(dx, dy) < 24) return
				const axis: 'v' | 'h' = dx > dy ? 'v' : 'h'
				const r = rectPx(src, box)
				if (axis === 'v') {
					const ratio = (ev.clientX - box.left - r.left) / r.width
					setHint({
						label: '',
						left: ev.clientX - box.left - 1,
						top: r.top,
						width: 3,
						height: r.height,
					})
					act = () => splitArea(id, 'v', ratio)
				} else {
					const ratio = (ev.clientY - box.top - r.top) / r.height
					setHint({
						label: '',
						left: r.left,
						top: ev.clientY - box.top - 1,
						width: r.width,
						height: 3,
					})
					act = () => splitArea(id, 'h', ratio)
				}
			},
			() => {
				setHint(null)
				act?.()
			},
		)
	}

	return { startSplitter, startHeaderDrag, startCorner }
}
