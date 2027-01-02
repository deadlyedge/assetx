// Workspace state: the layout document, its persistence and every structural
// edit (split, close, join, dock, assign set, apply preset). The layout is
// stored locally, never in `.assetx.jsonl`.

import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../lib/api'
import { MIN } from '../lib/geometry'
import type { Area, Workspace } from '../lib/types'
import { GRID } from '../lib/views'
import { closeInDraft, openCount, splitInDraft } from '../lib/workspace-ops'

type Options = {
	flash: (message: string) => void
	onError: (e: unknown) => void
}

export type Zone = 'l' | 'r' | 't' | 'b' | 'c'

export function useWorkspace({ flash, onError }: Options) {
	const [ws, setWs] = useState<Workspace | null>(null)
	const [focusId, setFocusId] = useState<string | null>(null)
	const [maxId, setMaxId] = useState<string | null>(null)
	const wsRef = useRef<Workspace | null>(null)
	const saveTimer = useRef<number | null>(null)
	wsRef.current = ws

	useEffect(() => {
		api
			.loadWorkspace()
			.then((loaded) => {
				setWs(loaded)
				const first = loaded.areas.find((a) => a.view === GRID)
				setFocusId(first?.id ?? loaded.areas[0]?.id ?? null)
			})
			.catch(onError)
	}, [onError])

	// Persist the layout whenever it changes.
	useEffect(() => {
		if (!ws) return
		if (saveTimer.current) window.clearTimeout(saveTimer.current)
		saveTimer.current = window.setTimeout(() => {
			api.saveWorkspace(ws).catch(onError)
		}, 300)
	}, [ws, onError])

	const mutate = useCallback((fn: (draft: Workspace) => void) => {
		setWs((prev) => {
			if (!prev) return prev
			const next: Workspace = {
				...prev,
				preset: 'mine',
				areas: prev.areas.map((a) => ({ ...a, state: { ...a.state } })),
			}
			fn(next)
			return next
		})
	}, [])

	function assignSet(uuid: string | null, multi: boolean) {
		mutate((draft) => {
			const grids = draft.areas.filter((a) => a.view === GRID)
			if (!grids.length) return
			const target = grids.find((a) => a.id === focusId) ?? grids[0]
			if (uuid === null) {
				target.state.set = null
				return
			}
			if (!multi) {
				target.state.set = uuid
				return
			}
			const other = grids.find((a) => a.id !== target.id)
			if (!other) {
				flash('Split a grid area first (drag its corner) to compare two sets')
				return
			}
			if (target.state.set === uuid) {
				target.state.set = other.state.set ?? null
				other.state.set = uuid
				return
			}
			other.state.set = uuid
		})
	}

	function splitArea(id: string, axis: 'v' | 'h', ratio: number) {
		mutate((draft) => {
			const src = draft.areas.find((a) => a.id === id)
			if (!src) return
			const s = axis === 'v' ? 'w' : 'h'
			const min = MIN
			if (src[s] < 2 * min) return
			const first = Math.round(
				Math.max(min, Math.min(src[s] - min, src[s] * ratio)),
			)
			const copy: Area = {
				...src,
				id: `a${openCount()}`,
				state: { ...src.state },
			}
			if (axis === 'v') {
				copy.x = src.x + first
				copy.w = src.w - first
				src.w = first
			} else {
				copy.y = src.y + first
				copy.h = src.h - first
				src.h = first
			}
			draft.areas.push(copy)
		})
	}

	function closeArea(id: string) {
		mutate((draft) => {
			if (draft.areas.length <= 1) return
			const idx = draft.areas.findIndex((a) => a.id === id)
			if (idx < 0) return
			const gone = draft.areas[idx]
			const neighbor =
				draft.areas.find(
					(b) =>
						b.id !== id &&
						b.y === gone.y &&
						b.h === gone.h &&
						(b.x + b.w === gone.x || gone.x + gone.w === b.x),
				) ??
				draft.areas.find(
					(b) =>
						b.id !== id &&
						b.x === gone.x &&
						b.w === gone.w &&
						(b.y + b.h === gone.y || gone.y + gone.h === b.y),
				)
			if (neighbor) {
				if (neighbor.x + neighbor.w === gone.x) {
					neighbor.w += gone.w
				} else if (gone.x + gone.w === neighbor.x) {
					neighbor.x = gone.x
					neighbor.w += gone.w
				} else if (neighbor.y + neighbor.h === gone.y) {
					neighbor.h += gone.h
				} else {
					neighbor.y = gone.y
					neighbor.h += gone.h
				}
			}
			draft.areas = draft.areas.filter((a) => a.id !== id)
		})
		if (maxId === id) setMaxId(null)
	}

	/** Drop the dragged pane into `targetId`; `c` swaps the two panes instead. */
	function dockInto(srcId: string, targetId: string, zone: Zone) {
		if (srcId === targetId) return
		mutate((draft) => {
			const src = draft.areas.find((a) => a.id === srcId)
			const target = draft.areas.find((a) => a.id === targetId)
			if (!src || !target) return
			if (zone === 'c') {
				const me = { view: src.view, state: src.state }
				src.view = target.view
				src.state = target.state
				target.view = me.view
				target.state = me.state
				return
			}
			const axis: 'v' | 'h' = zone === 'l' || zone === 'r' ? 'v' : 'h'
			if (target[axis === 'v' ? 'w' : 'h'] < 2 * MIN) return
			const me = { view: src.view, state: { ...src.state } }
			closeInDraft(draft, srcId)
			const t = draft.areas.find((a) => a.id === targetId)
			if (!t) return
			const n = splitInDraft(draft, targetId, axis)
			if (!n) return
			if (zone === 'l' || zone === 't') {
				const them = { view: t.view, state: t.state }
				t.view = me.view
				t.state = me.state
				n.view = them.view
				n.state = them.state
			} else {
				n.view = me.view
				n.state = me.state
			}
		})
	}

	function joinInto(id: string, otherId: string) {
		mutate((draft) => {
			const a = draft.areas.find((x) => x.id === id)
			const b = draft.areas.find((x) => x.id === otherId)
			if (!a || !b) return
			const x = Math.min(a.x, b.x)
			const y = Math.min(a.y, b.y)
			const w = Math.max(a.x + a.w, b.x + b.w) - x
			const h = Math.max(a.y + a.h, b.y + b.h) - y
			Object.assign(a, { x, y, w, h })
			draft.areas = draft.areas.filter((z) => z.id !== otherId)
		})
	}

	/** Named presets come from the core; the current asset sets are kept in order. */
	async function pickPreset(name: string) {
		try {
			const p = await api.presetWorkspace(name)
			mutate((draft) => {
				const current = draft.areas
					.filter((a) => a.view === GRID)
					.map((a) => a.state.set ?? null)
				let i = 0
				for (const a of p.areas) {
					if (a.view === GRID) {
						a.state = { ...a.state, set: current[i] ?? null }
						i += 1
					}
				}
				draft.preset = p.preset
				draft.areas = p.areas
			})
			setMaxId(null)
		} catch (e) {
			onError(e)
		}
	}

	function applyPreset(name: string) {
		if (name === 'mine') return
		void pickPreset(name)
	}

	return {
		ws,
		mutate,
		wsRef,
		focusId,
		setFocusId,
		maxId,
		setMaxId,
		assignSet,
		splitArea,
		closeArea,
		dockInto,
		joinInto,
		applyPreset,
	}
}
