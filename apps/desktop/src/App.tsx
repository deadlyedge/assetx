import { invoke } from '@tauri-apps/api/core'
import type * as React from 'react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import './App.css'
import { GridArea } from './components/GridArea'
import {
	FilterPane,
	MetaPane,
	PaneShell,
	PreviewPane,
} from './components/panes'
import { Titlebar } from './components/Titlebar'
import { type Line, MIN, splitLines } from './lib/geometry'
import type { Area, Editing, GridItem, SetInfo, Workspace } from './lib/types'
import { FILTER, GRID, META, PREVIEW, REL, SETS, SIMILAR } from './lib/views'
import {
	closeInDraft,
	joinable,
	openCount,
	splitInDraft,
} from './lib/workspace-ops'

function App() {
	const [ws, setWs] = useState<Workspace | null>(null)
	const [sets, setSets] = useState<SetInfo[]>([])
	const [root, setRoot] = useState('')
	const [error, setError] = useState('')
	const [toast, setToast] = useState('')
	const [bump, setBump] = useState(0)
	const [activeItem, setActiveItem] = useState<GridItem | null>(null)
	const activeAsset = activeItem?.id ?? null
	const [focusId, setFocusId] = useState<string | null>(null)
	const [maxId, setMaxId] = useState<string | null>(null)
	const [hint, setHint] = useState<{
		label: string
		left: number
		top: number
		width: number
		height: number
	} | null>(null)
	const [editing, setEditing] = useState<Editing | null>(null)
	const [delUuid, setDelUuid] = useState<string | null>(null)
	const [text, setText] = useState('')
	const [minRating, setMinRating] = useState(0)
	const [summary, setSummary] = useState('')
	const searchRef = useRef<HTMLInputElement | null>(null)
	const wsRef = useRef<Workspace | null>(null)
	const saveTimer = useRef<number | null>(null)
	const flashTimer = useRef<number | null>(null)
	const renameRef = useRef<HTMLInputElement | null>(null)
	const summaryRef = useRef<HTMLTextAreaElement | null>(null)

	wsRef.current = ws

	const flash = useCallback((message: string) => {
		setToast(message)
		if (flashTimer.current) window.clearTimeout(flashTimer.current)
		flashTimer.current = window.setTimeout(() => setToast(''), 2000)
	}, [])

	const refreshSets = useCallback(async () => {
		try {
			setSets(await invoke<SetInfo[]>('list_sets'))
		} catch (e) {
			setError(String(e))
		}
	}, [])

	useEffect(() => {
		invoke<Workspace>('load_workspace')
			.then((loaded) => {
				setWs(loaded)
				const first = loaded.areas.find((a) => a.view === GRID)
				setFocusId(first?.id ?? loaded.areas[0]?.id ?? null)
			})
			.catch((e) => setError(String(e)))
		refreshSets()
	}, [refreshSets])

	// Persist the layout whenever it changes (local settings, never `.assetx.jsonl`).
	useEffect(() => {
		if (!ws) return
		if (saveTimer.current) window.clearTimeout(saveTimer.current)
		saveTimer.current = window.setTimeout(() => {
			invoke('save_workspace', { workspace: ws }).catch((e) =>
				setError(String(e)),
			)
		}, 300)
	}, [ws])

	const ast = useMemo(() => {
		const parts: Record<string, unknown>[] = []
		if (text.trim())
			parts.push({ field: 'text', op: 'matches', value: text.trim() })
		if (minRating > 0)
			parts.push({ field: 'rating', op: 'gte', value: minRating })
		if (parts.length === 0) return null
		return parts.length === 1 ? parts[0] : { and: parts }
	}, [text, minRating])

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

	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.ctrlKey && (e.key === 'f' || e.key === 'k')) {
				e.preventDefault()
				searchRef.current?.focus()
			}
			if (e.ctrlKey && e.code === 'Space') {
				e.preventDefault()
				setFocusId((id) => {
					if (id) setMaxId((m) => (m === id ? null : id))
					return id
				})
			}
		}
		window.addEventListener('keydown', onKey)
		return () => window.removeEventListener('keydown', onKey)
	}, [])

	// Rating and flag shortcuts on the selected asset: 1-5 stars, P pick, X reject, 0 clear.
	// biome-ignore lint/correctness/useExhaustiveDependencies: rate/flag close over the current selection.
	useEffect(() => {
		if (!activeItem) return
		const onKey = (e: KeyboardEvent) => {
			const t = e.target as HTMLElement | null
			if (t?.closest('input,textarea,select')) return
			if (e.ctrlKey || e.metaKey || e.altKey) return
			if (e.key >= '1' && e.key <= '5') {
				e.preventDefault()
				void rate(Number(e.key))
			} else if (e.key === '0') {
				void flag('none')
			} else if (e.key === 'p' || e.key === 'P') {
				void flag('pick')
			} else if (e.key === 'x' || e.key === 'X') {
				void flag('reject')
			}
		}
		window.addEventListener('keydown', onKey)
		return () => window.removeEventListener('keydown', onKey)
	}, [activeItem])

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

	function applyPreset(name: string) {
		if (name === 'browse' || name === 'cull' || name === 'ver') {
			pickPreset(name)
			return
		}
		if (name === 'browse' || name === 'cull') {
			invoke<Workspace>('load_workspace')
				.catch(() => null)
				.then(() => {
					// Presets keep the currently selected sets, in order.
					mutate((draft) => {
						const current = draft.areas
							.filter((a) => a.view === GRID)
							.map((a) => a.state.set ?? null)
						const template =
							name === 'cull'
								? {
										ver: 1,
										preset: 'cull',
										areas: [
											{
												id: 'left',
												view: GRID,
												x: 0,
												y: 0,
												w: 500,
												h: 1000,
												state: { set: current[0] ?? null, mode: 'square' },
											},
											{
												id: 'right',
												view: GRID,
												x: 500,
												y: 0,
												w: 500,
												h: 1000,
												state: { set: current[1] ?? null, mode: 'waterfall' },
											},
										],
									}
								: {
										ver: 1,
										preset: 'browse',
										areas: [
											{
												id: 'sets',
												view: SETS,
												x: 0,
												y: 0,
												w: 200,
												h: 1000,
												state: {},
											},
											{
												id: 'grid',
												view: GRID,
												x: 200,
												y: 0,
												w: 800,
												h: 1000,
												state: { set: current[0] ?? null, mode: 'waterfall' },
											},
										],
									}
						draft.preset = template.preset
						draft.areas = template.areas as Area[]
					})
					setMaxId(null)
				})
		}
	}

	async function pickPreset(name: string) {
		try {
			const p = await invoke<Workspace>('preset_workspace', { name })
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
			setError(String(e))
		}
	}

	async function scan() {
		setError('')
		try {
			const s = await invoke<{
				files_seen: number
				added: number
				moved: number
				edited: number
				thumbs_generated: number
			}>('scan_library', { root })
			setSummary(
				`Seen ${s.files_seen} · added ${s.added} · moved ${s.moved} · edited ${s.edited} · thumbs ${s.thumbs_generated}`,
			)
			await refreshSets()
			setBump((v) => v + 1)
		} catch (e) {
			setError(String(e))
		}
	}

	async function submitEdit() {
		if (!editing) return
		const { kind, uuid, value } = editing
		setEditing(null)
		try {
			if (kind === 'summary')
				await invoke('edit_summary', { uuid, summary: value })
			else await invoke('rename_set', { uuid, name: value })
			await refreshSets()
			setBump((v) => v + 1)
		} catch (e) {
			setError(String(e))
		}
	}

	async function exportJsonl() {
		try {
			const r = await invoke<{ folders: number; assets: number }>(
				'export_library',
			)
			flash(`Exported ${r.folders} folders, ${r.assets} assets`)
		} catch (e) {
			setError(String(e))
		}
	}

	async function rate(value: number) {
		if (!activeAsset) return
		try {
			await invoke('rate_assets', { ids: [activeAsset], rating: value })
			setActiveItem((prev) => (prev ? { ...prev, rating: value } : prev))
			setBump((v) => v + 1)
		} catch (e) {
			setError(String(e))
		}
	}

	async function flag(value: string) {
		if (!activeAsset) return
		try {
			await invoke('flag_assets', { ids: [activeAsset], flag: value })
			setActiveItem((prev) => (prev ? { ...prev, flag: value } : prev))
			setBump((v) => v + 1)
		} catch (e) {
			setError(String(e))
		}
	}

	const workspaceRef = useRef<HTMLDivElement | null>(null)

	async function removeSet(uuid: string) {
		try {
			await invoke('remove_set', { uuid })
			setDelUuid(null)
			mutate((draft) => {
				for (const a of draft.areas) {
					if (a.state.set === uuid) a.state.set = null
				}
			})
			await refreshSets()
			setBump((v) => v + 1)
			flash('Asset set removed from the library')
		} catch (e) {
			setError(String(e))
		}
	}

	function startSplitter(line: Line, e: React.PointerEvent) {
		e.preventDefault()
		const box = workspaceRef.current?.getBoundingClientRect()
		if (!box) return
		const size = line.axis === 'v' ? box.width : box.height
		const p = line.axis === 'v' ? 'x' : 'y'
		const s = line.axis === 'v' ? 'w' : 'h'
		const min = (MIN * 1000) / size
		const lo = Math.max(...line.before.map((a) => a[p] + min))
		const hi = Math.min(...line.after.map((a) => a[p] + a[s] - min))
		if (lo > hi) return
		const move = (ev: PointerEvent) => {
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
		}
		const up = () => {
			window.removeEventListener('pointermove', move)
			window.removeEventListener('pointerup', up)
		}
		window.addEventListener('pointermove', move)
		window.addEventListener('pointerup', up)
	}

	function rectPx(a: Area, box: DOMRect) {
		return {
			left: (a.x / 1000) * box.width,
			top: (a.y / 1000) * box.height,
			width: (a.w / 1000) * box.width,
			height: (a.h / 1000) * box.height,
		}
	}

	function areaAt(x: number, y: number): Area | null {
		const box = workspaceRef.current?.getBoundingClientRect()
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

	function zoneAt(
		a: Area,
		x: number,
		y: number,
		box: DOMRect,
	): 'l' | 'r' | 't' | 'b' | 'c' {
		const r = rectPx(a, box)
		const rx = (x - box.left - r.left) / r.width
		const ry = (y - box.top - r.top) / r.height
		const d = { l: rx, r: 1 - rx, t: ry, b: 1 - ry }
		const keys = Object.keys(d) as ('l' | 'r' | 't' | 'b')[]
		const best = keys.sort((p, q) => d[p] - d[q])[0]
		return d[best] < 0.28 ? best : 'c'
	}

	function dockInto(
		srcId: string,
		targetId: string,
		zone: 'l' | 'r' | 't' | 'b' | 'c',
	) {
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
			const me = { view: src.view, state: src.state }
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

	function startHeaderDrag(id: string, e: React.PointerEvent) {
		const el = e.target as HTMLElement
		if (el.closest('select,button,input,textarea')) return
		e.preventDefault()
		const box = workspaceRef.current?.getBoundingClientRect()
		if (!box) return
		const sx = e.clientX
		const sy = e.clientY
		let act: (() => void) | null = null
		const move = (ev: PointerEvent) => {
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
		}
		const up = () => {
			window.removeEventListener('pointermove', move)
			window.removeEventListener('pointerup', up)
			setHint(null)
			act?.()
		}
		window.addEventListener('pointermove', move)
		window.addEventListener('pointerup', up)
	}

	function startCorner(id: string, e: React.PointerEvent) {
		e.preventDefault()
		e.stopPropagation()
		const box = workspaceRef.current?.getBoundingClientRect()
		if (!box) return
		const sx = e.clientX
		const sy = e.clientY
		let act: (() => void) | null = null
		const move = (ev: PointerEvent) => {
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
		}
		const up = () => {
			window.removeEventListener('pointermove', move)
			window.removeEventListener('pointerup', up)
			setHint(null)
			act?.()
		}
		window.addEventListener('pointermove', move)
		window.addEventListener('pointerup', up)
	}

	if (!ws) {
		return (
			<main className="app">
				<p className="summary">Loading workspace…</p>
			</main>
		)
	}

	const lines = maxId ? [] : splitLines(ws.areas)
	const shown = maxId ? ws.areas.filter((a) => a.id === maxId) : ws.areas

	return (
		<main className="app">
			<Titlebar
				preset={ws.preset}
				onPreset={applyPreset}
				onExport={exportJsonl}
				text={text}
				onText={setText}
				searchRef={searchRef}
				summary={summary}
			/>
			{error && <p className="error">{error}</p>}
			<div className="workspace" ref={workspaceRef}>
				{shown.map((area) => {
					const style = maxId
						? { left: '0%', top: '0%', width: '100%', height: '100%' }
						: {
								left: `${area.x / 10}%`,
								top: `${area.y / 10}%`,
								width: `${area.w / 10}%`,
								height: `${area.h / 10}%`,
							}
					if (area.view === SETS) {
						const grid = ws.areas.find((a) => a.view === GRID)
						return (
							<div key={area.id} style={style} className="area-wrap">
								<PaneShell
									area={area}
									focused={focusId === area.id}
									onFocus={() => setFocusId(area.id)}
									onHeaderDrag={(e) => startHeaderDrag(area.id, e)}
									onSplitV={() => splitArea(area.id, 'v', 0.5)}
									onSplitH={() => splitArea(area.id, 'h', 0.5)}
									onPickView={(view) =>
										mutate((draft) => {
											const a = draft.areas.find((x) => x.id === area.id)
											if (a) a.view = view
										})
									}
									onClose={() => closeArea(area.id)}
									onToggleMax={() =>
										setMaxId(maxId === area.id ? null : area.id)
									}
								>
									<div className="sets">
										<div className="set-add">
											<input
												value={root}
												onChange={(e) => setRoot(e.target.value)}
												onKeyDown={(e) => {
													if (e.key === 'Enter') scan()
												}}
												placeholder="Add folder path"
											/>
											<button type="button" onClick={scan}>
												Add
											</button>
										</div>
										<button
											type="button"
											className={`set ${!grid?.state.set ? 'on' : ''}`}
											onClick={() => assignSet(null, false)}
										>
											<span className="set-name">All assets</span>
										</button>
										{sets.map((s) => {
											const renaming =
												editing?.kind === 'rename' && editing.uuid === s.uuid
											const on = ws.areas.some((a) => a.state.set === s.uuid)
											return (
												<div key={s.uuid} className={`set ${on ? 'on' : ''}`}>
													{renaming ? (
														<input
															ref={renameRef}
															value={editing.value}
															onChange={(e) =>
																setEditing({
																	...editing,
																	value: e.target.value,
																})
															}
															onBlur={submitEdit}
															onKeyDown={(e) => {
																if (e.key === 'Enter') submitEdit()
																if (e.key === 'Escape') setEditing(null)
															}}
														/>
													) : (
														<button
															type="button"
															className="set-pick"
															onClick={(e) =>
																assignSet(s.uuid, e.ctrlKey || e.metaKey)
															}
														>
															<span className="set-name">
																{s.name}{' '}
																<span className="count">{s.count}</span>
															</span>
														</button>
													)}
													{on && (
														<div className="set-summary">
															{s.summary || 'No summary yet.'}
														</div>
													)}
													{on && !renaming && (
														<div className="set-actions">
															<button
																type="button"
																onClick={() => {
																	setEditing({
																		kind: 'rename',
																		uuid: s.uuid,
																		value: s.name,
																	})
																	requestAnimationFrame(() => {
																		renameRef.current?.focus()
																		renameRef.current?.select()
																	})
																}}
															>
																Rename
															</button>
															<button
																type="button"
																onClick={() => {
																	if (delUuid === s.uuid) void removeSet(s.uuid)
																	else setDelUuid(s.uuid)
																}}
															>
																{delUuid === s.uuid
																	? 'Confirm delete'
																	: 'Delete'}
															</button>
														</div>
													)}
												</div>
											)
										})}
									</div>
								</PaneShell>
								{['tl', 'bl', 'br'].map((pos) => (
									<button
										key={pos}
										type="button"
										className={`corner ${pos}`}
										title="Drag inward to split"
										onPointerDown={(e) => startCorner(area.id, e)}
									/>
								))}
							</div>
						)
					}
					if (area.view !== GRID) {
						return (
							<div key={area.id} style={style} className="area-wrap">
								<PaneShell
									area={area}
									focused={focusId === area.id}
									onFocus={() => setFocusId(area.id)}
									onHeaderDrag={(e) => startHeaderDrag(area.id, e)}
									onSplitV={() => splitArea(area.id, 'v', 0.5)}
									onSplitH={() => splitArea(area.id, 'h', 0.5)}
									onPickView={(view) =>
										mutate((draft) => {
											const a = draft.areas.find((x) => x.id === area.id)
											if (a) a.view = view
										})
									}
									onClose={() => closeArea(area.id)}
									onToggleMax={() =>
										setMaxId(maxId === area.id ? null : area.id)
									}
								>
									{area.view === FILTER && (
										<FilterPane
											minRating={minRating}
											setMinRating={setMinRating}
										/>
									)}
									{area.view === PREVIEW && <PreviewPane item={activeItem} />}
									{area.view === META && (
										<MetaPane item={activeItem} sets={sets} />
									)}
									{area.view === SIMILAR && (
										<p className="mute">Similarity groups arrive in M4.</p>
									)}
									{area.view === REL && (
										<p className="mute">Version relations arrive in M4.</p>
									)}
								</PaneShell>
								{['tl', 'bl', 'br'].map((pos) => (
									<button
										key={pos}
										type="button"
										className={`corner ${pos}`}
										title="Drag inward to split"
										onPointerDown={(e) => startCorner(area.id, e)}
									/>
								))}
							</div>
						)
					}
					return (
						<div key={area.id} style={style} className="area-wrap">
							<GridArea
								area={area}
								sets={sets}
								query={ast}
								bump={bump}
								activeAsset={activeAsset}
								focused={focusId === area.id}
								onPickSet={(uuid) => {
									mutate((draft) => {
										const a = draft.areas.find((x) => x.id === area.id)
										if (a) a.state.set = uuid
									})
								}}
								onPickAsset={setActiveItem}
								onToggleMode={() => {
									mutate((draft) => {
										const a = draft.areas.find((x) => x.id === area.id)
										if (a)
											a.state.mode =
												a.state.mode === 'square' ? 'waterfall' : 'square'
									})
								}}
								onFocus={() => setFocusId(area.id)}
								onClose={() => closeArea(area.id)}
								onToggleMax={() => setMaxId(maxId === area.id ? null : area.id)}
								onHeaderDrag={(e) => startHeaderDrag(area.id, e)}
								onSplitV={() => splitArea(area.id, 'v', 0.5)}
								onSplitH={() => splitArea(area.id, 'h', 0.5)}
								onPickView={(view) =>
									mutate((draft) => {
										const a = draft.areas.find((x) => x.id === area.id)
										if (a) a.view = view
									})
								}
								onEditSummary={(s) => {
									setEditing({
										kind: 'summary',
										uuid: s.uuid,
										value: s.summary,
									})
									requestAnimationFrame(() => summaryRef.current?.focus())
								}}
							/>
							{['tl', 'bl', 'br'].map((pos) => (
								<button
									key={pos}
									type="button"
									className={`corner ${pos}`}
									title="Drag inward to split"
									onPointerDown={(e) => startCorner(area.id, e)}
								/>
							))}
						</div>
					)
				})}
				{lines.map((line) => (
					<div
						key={`${line.axis}:${line.at}:${line.from}`}
						className={`splitter ${line.axis}`}
						style={
							line.axis === 'v'
								? {
										left: `${line.at / 10}%`,
										top: `${line.from / 10}%`,
										height: `${(line.to - line.from) / 10}%`,
									}
								: {
										top: `${line.at / 10}%`,
										left: `${line.from / 10}%`,
										width: `${(line.to - line.from) / 10}%`,
									}
						}
						onPointerDown={(e) => startSplitter(line, e)}
					/>
				))}
				{hint && (
					<div
						className="drop-hint"
						style={{
							left: hint.left,
							top: hint.top,
							width: hint.width,
							height: hint.height,
						}}
					>
						{hint.label}
					</div>
				)}
			</div>
			<div className="foot">
				Asset sets: Ctrl+click two to compare · Drag a header to dock or swap ·
				Drag a corner inward to split, drop on a neighbor to merge · Drag edges
				to resize · Ctrl+Space to maximize
			</div>
			{editing?.kind === 'summary' && (
				<div className="overlay">
					<div className="dialog">
						<h3>Edit summary</h3>
						<textarea
							ref={summaryRef}
							value={editing.value}
							onChange={(e) =>
								setEditing({ ...editing, value: e.target.value })
							}
						/>
						<div className="dialog-actions">
							<button type="button" onClick={() => setEditing(null)}>
								Cancel
							</button>
							<button type="button" onClick={submitEdit}>
								Save
							</button>
						</div>
					</div>
				</div>
			)}
			{toast && <div className="toast">{toast}</div>}
		</main>
	)
}

export default App
