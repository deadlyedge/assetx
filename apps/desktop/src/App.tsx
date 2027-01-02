import { invoke } from '@tauri-apps/api/core'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import './App.css'

type GridItem = {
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

type Area = {
	id: string
	view: string
	x: number
	y: number
	w: number
	h: number
	state: { set?: string | null; mode?: string }
}

type Workspace = { ver: number; preset: string; areas: Area[] }
type SetInfo = {
	uuid: string
	name: string
	path: string
	summary: string
	count: number
}
type Editing = { kind: 'summary' | 'rename'; uuid: string; value: string }
type Box = { item: GridItem; x: number; y: number; w: number; h: number }

const MIN = 120
const COL_TARGET = 220
const GAP = 8
const OVERSCAN = 600
const GRID = 'core.grid'
const SETS = 'core.sets'

function baseName(path: string) {
	const parts = path.split(/[\\/]/)
	return parts[parts.length - 1] || path
}

function layout(items: GridItem[], width: number, square: boolean) {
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

function firstVisible(sorted: Box[], target: number) {
	let lo = 0
	let hi = sorted.length
	while (lo < hi) {
		const mid = (lo + hi) >> 1
		if (sorted[mid].y < target) lo = mid + 1
		else hi = mid
	}
	return lo
}

type Line = {
	axis: 'v' | 'h'
	at: number
	from: number
	to: number
	before: Area[]
	after: Area[]
}

function splitLines(areas: Area[]): Line[] {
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

function GridArea({
	area,
	sets,
	query,
	bump,
	activeAsset,
	focused,
	onPickSet,
	onPickAsset,
	onToggleMode,
	onFocus,
	onClose,
	onToggleMax,
	count,
}: {
	area: Area
	sets: SetInfo[]
	query: unknown
	bump: number
	activeAsset: string | null
	focused: boolean
	onPickSet: (uuid: string | null) => void
	onPickAsset: (id: string) => void
	onToggleMode: () => void
	onFocus: () => void
	onClose: () => void
	onToggleMax: () => void
	count: number
}) {
	const setId = area.state.set ?? null
	const square = area.state.mode === 'square'
	const [items, setItems] = useState<GridItem[]>([])
	const [width, setWidth] = useState(0)
	const [viewportHeight, setViewportHeight] = useState(0)
	const [scrollTop, setScrollTop] = useState(0)
	const scrollRef = useRef<HTMLDivElement | null>(null)
	const canvasRef = useRef<HTMLDivElement | null>(null)
	const canvasTop = canvasRef.current?.offsetTop ?? 0

	useEffect(() => {
		let alive = true
		void bump
		invoke<GridItem[]>('search_assets', { query, set: setId }).then((rows) => {
			if (alive) setItems(rows)
		})
		return () => {
			alive = false
		}
	}, [setId, bump, query])

	useEffect(() => {
		const el = scrollRef.current
		if (!el) return
		const ro = new ResizeObserver(() => {
			setWidth(el.clientWidth - 16)
			setViewportHeight(el.clientHeight)
		})
		ro.observe(el)
		setWidth(el.clientWidth - 16)
		setViewportHeight(el.clientHeight)
		return () => ro.disconnect()
	}, [])

	const { boxes, height, maxHeight } = useMemo(
		() => layout(items, Math.max(1, width), square),
		[items, width, square],
	)
	const sorted = useMemo(() => [...boxes].sort((a, b) => a.y - b.y), [boxes])
	const visible = useMemo(() => {
		const offset = scrollTop - canvasTop
		const top = Math.max(0, offset - OVERSCAN - maxHeight)
		const bottom = offset + viewportHeight + OVERSCAN
		const start = firstVisible(sorted, top)
		const out: Box[] = []
		for (let i = start; i < sorted.length; i++) {
			if (sorted[i].y > bottom) break
			out.push(sorted[i])
		}
		return out
	}, [sorted, scrollTop, viewportHeight, maxHeight, canvasTop])

	return (
		<div className={`area ${focused ? 'focus' : ''}`} onPointerDown={onFocus}>
			<div className="area-head">
				<select
					aria-label="Asset set"
					value={setId ?? ''}
					onChange={(e) => onPickSet(e.target.value || null)}
				>
					<option value="">All assets</option>
					{sets.map((s) => (
						<option key={s.uuid} value={s.uuid}>
							{s.name}
						</option>
					))}
				</select>
				<span className="count">
					{items.length} / {count} items
				</span>
				<button type="button" onClick={onToggleMode}>
					{square ? 'Waterfall' : 'Square'}
				</button>
				<button
					type="button"
					title="Maximize (Ctrl+Space)"
					onClick={onToggleMax}
				>
					⤢
				</button>
				<button type="button" title="Close" onClick={onClose}>
					×
				</button>
			</div>
			<div
				className="area-scroll"
				ref={scrollRef}
				onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
			>
				<div className="canvas" ref={canvasRef} style={{ height }}>
					{visible.map((box) => (
						<div
							key={`${box.item.id}:${box.item.path}`}
							className={`tile ${box.item.id === activeAsset ? 'selected' : ''}`}
							style={{ left: box.x, top: box.y, width: box.w, height: box.h }}
							onPointerDown={() => onPickAsset(box.item.id)}
						>
							{box.item.thumb ? (
								<img
									src={box.item.thumb}
									alt=""
									loading="lazy"
									decoding="async"
								/>
							) : (
								<span className="placeholder">{box.item.kind ?? 'file'}</span>
							)}
							<span className="name">
								{box.item.rating > 0 ? `${'★'.repeat(box.item.rating)} ` : ''}
								{baseName(box.item.path)}
							</span>
						</div>
					))}
				</div>
			</div>
		</div>
	)
}

function App() {
	const [ws, setWs] = useState<Workspace | null>(null)
	const [sets, setSets] = useState<SetInfo[]>([])
	const [tags, setTags] = useState<{ name: string; count: number }[]>([])
	const [root, setRoot] = useState('')
	const [error, setError] = useState('')
	const [toast, setToast] = useState('')
	const [bump, setBump] = useState(0)
	const [activeAsset, setActiveAsset] = useState<string | null>(null)
	const [focusId, setFocusId] = useState<string | null>(null)
	const [maxId, setMaxId] = useState<string | null>(null)
	const [editing, setEditing] = useState<Editing | null>(null)
	const [text, setText] = useState('')
	const [minRating, setMinRating] = useState(0)
	const [flagFilter, setFlagFilter] = useState('')
	const [tagFilter, setTagFilter] = useState('')
	const [tagInput, setTagInput] = useState('')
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
			setTags(await invoke<{ name: string; count: number }[]>('list_tags'))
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
		if (flagFilter) parts.push({ field: 'flag', op: 'eq', value: flagFilter })
		if (tagFilter) parts.push({ field: 'tag', op: 'in', value: [tagFilter] })
		if (parts.length === 0) return null
		return parts.length === 1 ? parts[0] : { and: parts }
	}, [text, minRating, flagFilter, tagFilter])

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
				id: `a${Date.now().toString(36)}`,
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

	async function rate(value: number) {
		if (!activeAsset) return
		try {
			await invoke('rate_assets', { ids: [activeAsset], rating: value })
			setBump((v) => v + 1)
		} catch (e) {
			setError(String(e))
		}
	}

	async function flag(value: string) {
		if (!activeAsset) return
		try {
			await invoke('flag_assets', { ids: [activeAsset], flag: value })
			setBump((v) => v + 1)
		} catch (e) {
			setError(String(e))
		}
	}

	async function addTag() {
		const name = tagInput.trim()
		if (!activeAsset || !name) return
		setTagInput('')
		try {
			await invoke('tag_assets_add', { ids: [activeAsset], tag: name })
			await refreshSets()
			setBump((v) => v + 1)
		} catch (e) {
			setError(String(e))
		}
	}

	const workspaceRef = useRef<HTMLDivElement | null>(null)

	function startSplitter(line: Line, e: React.PointerEvent) {
		e.preventDefault()
		const box = workspaceRef.current?.getBoundingClientRect()
		if (!box) return
		const size = line.axis === 'v' ? box.width : box.height
		const start = line.axis === 'v' ? e.clientX : e.clientY
		const p = line.axis === 'v' ? 'x' : 'y'
		const s = line.axis === 'v' ? 'w' : 'h'
		const move = (ev: PointerEvent) => {
			const d = Math.round(
				(((line.axis === 'v' ? ev.clientX : ev.clientY) - start) * 1000) / size,
			)
			mutate((draft) => {
				const before = draft.areas.filter((a) =>
					line.before.some((b) => b.id === a.id),
				)
				const after = draft.areas.filter((a) =>
					line.after.some((b) => b.id === a.id),
				)
				const lo = Math.max(...before.map((a) => MIN - a[s]))
				const hi = Math.min(...after.map((a) => a[s] - MIN))
				const clamped = Math.max(lo, Math.min(hi, d))
				for (const a of before) a[s] += clamped
				for (const a of after) {
					a[p] += clamped
					a[s] -= clamped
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

	function startCorner(id: string, e: React.PointerEvent) {
		e.preventDefault()
		e.stopPropagation()
		const box = workspaceRef.current?.getBoundingClientRect()
		if (!box) return
		const startX = e.clientX
		const startY = e.clientY
		const up = (ev: PointerEvent) => {
			window.removeEventListener('pointerup', up)
			const dx = ((ev.clientX - startX) * 1000) / box.width
			const dy = ((ev.clientY - startY) * 1000) / box.height
			if (Math.max(Math.abs(dx), Math.abs(dy)) < 40) return
			const src = wsRef.current?.areas.find((a) => a.id === id)
			if (!src) return
			if (Math.abs(dx) >= Math.abs(dy)) splitArea(id, 'v', (src.w + dx) / src.w)
			else splitArea(id, 'h', (src.h + dy) / src.h)
		}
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
			<header className="bar">
				<h1>assetX</h1>
				<div className="scan">
					<input
						value={root}
						onChange={(e) => setRoot(e.target.value)}
						onKeyDown={(e) => {
							if (e.key === 'Enter') scan()
						}}
						placeholder="D:\Assets"
					/>
					<button type="button" onClick={scan}>
						Scan
					</button>
				</div>
				<input
					ref={searchRef}
					value={text}
					onChange={(e) => setText(e.target.value)}
					placeholder="Search (Ctrl+F)"
				/>
				<div className="spacer" />
				{summary && <span className="summary">{summary}</span>}
				<select
					aria-label="Min rating"
					value={minRating}
					onChange={(e) => setMinRating(Number(e.target.value))}
				>
					{[0, 1, 2, 3, 4, 5].map((n) => (
						<option key={n} value={n}>
							{n === 0 ? 'Any rating' : `${n}+ stars`}
						</option>
					))}
				</select>
				<select
					aria-label="Flag"
					value={flagFilter}
					onChange={(e) => setFlagFilter(e.target.value)}
				>
					<option value="">Any flag</option>
					<option value="pick">Pick</option>
					<option value="reject">Reject</option>
					<option value="none">No flag</option>
				</select>
				<select
					aria-label="Tag"
					value={tagFilter}
					onChange={(e) => setTagFilter(e.target.value)}
				>
					<option value="">Any tag</option>
					{tags.map((t) => (
						<option key={t.name} value={t.name}>
							{t.name} ({t.count})
						</option>
					))}
				</select>
				<select
					aria-label="Workspace preset"
					value={ws.preset}
					onChange={(e) => applyPreset(e.target.value)}
				>
					<option value="browse">Browse</option>
					<option value="cull">Cull (compare)</option>
					<option value="mine">My layout</option>
				</select>
			</header>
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
							<div
								key={area.id}
								className={`area ${focusId === area.id ? 'focus' : ''}`}
								style={style}
								onPointerDown={() => setFocusId(area.id)}
							>
								<div className="area-head">
									<span className="count">Asset sets</span>
								</div>
								<div className="area-scroll sets">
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
															setEditing({ ...editing, value: e.target.value })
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
															{s.name} <span className="count">{s.count}</span>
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
																	kind: 'summary',
																	uuid: s.uuid,
																	value: s.summary,
																})
																requestAnimationFrame(() =>
																	summaryRef.current?.focus(),
																)
															}}
														>
															Edit summary
														</button>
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
													</div>
												)}
											</div>
										)
									})}
								</div>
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
								count={sets.reduce((sum, s) => sum + s.count, 0)}
								onPickSet={(uuid) => {
									mutate((draft) => {
										const a = draft.areas.find((x) => x.id === area.id)
										if (a) a.state.set = uuid
									})
								}}
								onPickAsset={setActiveAsset}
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
							/>
							<button
								type="button"
								className="corner"
								title="Drag inward to split"
								onPointerDown={(e) => startCorner(area.id, e)}
							/>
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
			</div>
			{activeAsset && (
				<div className="toolbar">
					<span>Rating</span>
					{[0, 1, 2, 3, 4, 5].map((n) => (
						<button key={n} type="button" onClick={() => rate(n)}>
							{n}
						</button>
					))}
					<button type="button" onClick={() => flag('pick')}>
						Pick
					</button>
					<button type="button" onClick={() => flag('reject')}>
						Reject
					</button>
					<button type="button" onClick={() => flag('none')}>
						Clear
					</button>
					<input
						value={tagInput}
						onChange={(e) => setTagInput(e.target.value)}
						onKeyDown={(e) => {
							if (e.key === 'Enter') addTag()
						}}
						placeholder="Add tag"
					/>
				</div>
			)}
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
