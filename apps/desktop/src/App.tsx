import { invoke } from '@tauri-apps/api/core'
import { getCurrentWindow } from '@tauri-apps/api/window'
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
const FILTER = 'core.filter'
const PREVIEW = 'core.preview'
const META = 'core.meta'
const SIMILAR = 'core.similar'
const REL = 'core.rel'

const VIEWS: [string, string][] = [
	[GRID, 'Asset grid'],
	[SETS, 'Asset sets'],
	[FILTER, 'Filter'],
	[PREVIEW, 'Preview'],
	[META, 'Metadata'],
	[SIMILAR, 'Similarity'],
	[REL, 'Relations'],
]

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
	onHeaderDrag,
	onSplitV,
	onSplitH,
	count,
}: {
	area: Area
	sets: SetInfo[]
	query: unknown
	bump: number
	activeAsset: string | null
	focused: boolean
	onPickSet: (uuid: string | null) => void
	onPickAsset: (item: GridItem) => void
	onToggleMode: () => void
	onFocus: () => void
	onClose: () => void
	onToggleMax: () => void
	onHeaderDrag: (e: React.PointerEvent) => void
	onSplitV: () => void
	onSplitH: () => void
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
			<div className="area-head" onPointerDown={onHeaderDrag}>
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
				<button type="button" title="Split left/right" onClick={onSplitV}>
					▥
				</button>
				<button type="button" title="Split top/bottom" onClick={onSplitH}>
					▤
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
							onPointerDown={() => onPickAsset(box.item)}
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

type PaneShellProps = {
	area: Area
	title: string
	focused: boolean
	onFocus: () => void
	onHeaderDrag: (e: React.PointerEvent) => void
	onPickView: (view: string) => void
	onClose: () => void
	onToggleMax: () => void
	onSplitV: () => void
	onSplitH: () => void
	children: React.ReactNode
}

function PaneShell({
	area,
	title,
	focused,
	onFocus,
	onHeaderDrag,
	onPickView,
	onClose,
	onToggleMax,
	onSplitV,
	onSplitH,
	children,
}: PaneShellProps) {
	return (
		<div className={`area ${focused ? 'focus' : ''}`} onPointerDown={onFocus}>
			<div className="area-head" onPointerDown={onHeaderDrag}>
				<select
					aria-label="View"
					value={area.view}
					onChange={(e) => onPickView(e.target.value)}
				>
					{VIEWS.map(([value, label]) => (
						<option key={value} value={value}>
							{label}
						</option>
					))}
				</select>
				<span className="count">{title}</span>
				<button type="button" title="Split left/right" onClick={onSplitV}>
					▥
				</button>
				<button type="button" title="Split top/bottom" onClick={onSplitH}>
					▤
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
			<div className="area-scroll">{children}</div>
		</div>
	)
}

function FilterPane({
	minRating,
	setMinRating,
	flagFilter,
	setFlagFilter,
	tagFilter,
	setTagFilter,
	tags,
	children,
}: {
	minRating: number
	setMinRating: (n: number) => void
	flagFilter: string
	setFlagFilter: (v: string) => void
	tagFilter: string
	setTagFilter: (v: string) => void
	tags: { name: string; count: number }[]
	children?: React.ReactNode
}) {
	return (
		<>
			<div className="filter-group">
				<span className="mute">Minimum rating</span>
				<div className="chips">
					{[0, 1, 2, 3, 4, 5].map((n) => (
						<button
							key={n}
							type="button"
							className={`chip ${minRating === n ? 'on' : ''}`}
							onClick={() => setMinRating(n)}
						>
							{n === 0 ? 'Any' : `${n}★`}
						</button>
					))}
				</div>
			</div>
			<div className="filter-group">
				<span className="mute">Flag</span>
				<div className="chips">
					{[
						['', 'Any'],
						['pick', 'Pick'],
						['reject', 'Reject'],
						['none', 'None'],
					].map(([value, label]) => (
						<button
							key={value}
							type="button"
							className={`chip ${flagFilter === value ? 'on' : ''}`}
							onClick={() => setFlagFilter(value)}
						>
							{label}
						</button>
					))}
				</div>
			</div>
			<div className="filter-group">
				<span className="mute">Tag</span>
				<div className="chips">
					<button
						type="button"
						className={`chip ${tagFilter === '' ? 'on' : ''}`}
						onClick={() => setTagFilter('')}
					>
						Any
					</button>
					{tags.map((t) => (
						<button
							key={t.name}
							type="button"
							className={`chip ${tagFilter === t.name ? 'on' : ''}`}
							onClick={() => setTagFilter(t.name)}
						>
							{t.name} {t.count}
						</button>
					))}
				</div>
			</div>
			{children}
		</>
	)
}

function PreviewPane({ item }: { item: GridItem | null }) {
	if (!item) return <p className="mute">Select an asset to preview it.</p>
	return (
		<div className="preview-pane">
			{item.thumb ? (
				<img src={item.thumb} alt="" />
			) : (
				<div className="preview-ph" />
			)}
			<div className="preview-name">{baseName(item.path)}</div>
		</div>
	)
}

function MetaPane({ item, sets }: { item: GridItem | null; sets: SetInfo[] }) {
	if (!item) return <p className="mute">No asset selected.</p>
	const set = sets.find((s) =>
		item.path.replace(/\\/g, '/').startsWith(`${s.path.replace(/\\/g, '/')}/`),
	)
	const rows: [string, string][] = [
		['FileName', baseName(item.path)],
		['Kind', item.kind ?? 'file'],
		['Size', `${item.width ?? '?'} × ${item.height ?? '?'}`],
		['Rating', '★'.repeat(item.rating) + '☆'.repeat(5 - item.rating)],
		['Flag', item.flag],
		['Asset set', set ? set.name : '—'],
		['Hash', item.hash.slice(0, 19) + '…'],
		['Path', item.path],
	]
	return (
		<div className="meta-rows">
			{rows.map(([k, v]) => (
				<div key={k} className="meta-row">
					<span className="mute">{k}</span>
					<span title={v}>{v}</span>
				</div>
			))}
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

	function closeInDraft(draft: Workspace, id: string) {
		if (draft.areas.length <= 1) return
		const gone = draft.areas.find((a) => a.id === id)
		if (!gone) return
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
	}

	function splitInDraft(
		draft: Workspace,
		id: string,
		axis: 'v' | 'h',
	): Area | null {
		const src = draft.areas.find((a) => a.id === id)
		if (!src) return null
		const s = axis === 'v' ? 'w' : 'h'
		if (src[s] < 2 * MIN) return null
		const first = Math.round(src[s] / 2)
		const copy: Area = {
			...src,
			state: { ...src.state },
			id: `a${openCount()}`,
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
		return copy
	}

	function openCount() {
		return `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`
	}

	function joinable(a: Area, b: Area) {
		return (
			(a.y === b.y &&
				a.h === b.h &&
				(a.x + a.w === b.x || b.x + b.w === a.x)) ||
			(a.x === b.x && a.w === b.w && (a.y + a.h === b.y || b.y + b.h === a.y))
		)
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
		const move = (ev: PointerEvent) => {
			const o = areaAt(ev.clientX, ev.clientY)
			if (!o || o.id === id) {
				setHint(null)
				return
			}
			const z = zoneAt(o, ev.clientX, ev.clientY, box)
			const r = rectPx(o, box)
			const half =
				z === 'c'
					? r
					: z === 'l'
						? { left: r.left, top: r.top, width: r.width / 2, height: r.height }
						: z === 'r'
							? {
									left: r.left + r.width / 2,
									top: r.top,
									width: r.width / 2,
									height: r.height,
								}
							: z === 't'
								? {
										left: r.left,
										top: r.top,
										width: r.width,
										height: r.height / 2,
									}
								: {
										left: r.left,
										top: r.top + r.height / 2,
										width: r.width,
										height: r.height / 2,
									}
			setHint({ label: z === 'c' ? 'Swap' : 'Dock', ...half })
		}
		const up = (ev: PointerEvent) => {
			window.removeEventListener('pointermove', move)
			window.removeEventListener('pointerup', up)
			setHint(null)
			const o = areaAt(ev.clientX, ev.clientY)
			if (!o || o.id === id) return
			dockInto(id, o.id, zoneAt(o, ev.clientX, ev.clientY, box))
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
		const move = (ev: PointerEvent) => {
			const src = wsRef.current?.areas.find((a) => a.id === id)
			if (!src) return
			const other = areaAt(ev.clientX, ev.clientY)
			if (other && other.id !== id && joinable(src, other)) {
				setHint({ label: 'Merge', ...rectPx(other, box) })
			} else {
				setHint(null)
			}
		}
		const up = (ev: PointerEvent) => {
			window.removeEventListener('pointermove', move)
			window.removeEventListener('pointerup', up)
			setHint(null)
			const src = wsRef.current?.areas.find((a) => a.id === id)
			if (!src) return
			const other = areaAt(ev.clientX, ev.clientY)
			if (other && other.id !== id && joinable(src, other)) {
				joinInto(id, other.id)
				return
			}
			const dx = ((ev.clientX - startX) * 1000) / box.width
			const dy = ((ev.clientY - startY) * 1000) / box.height
			if (Math.max(Math.abs(dx), Math.abs(dy)) < 40) return
			if (Math.abs(dx) >= Math.abs(dy)) splitArea(id, 'v', (src.w + dx) / src.w)
			else splitArea(id, 'h', (src.h + dy) / src.h)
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
			<header className="bar" data-tauri-drag-region>
				<div className="bar-left">
					<span className="logo" />
					<select
						aria-label="Workspace preset"
						value={ws.preset}
						onChange={(e) => applyPreset(e.target.value)}
					>
						<option value="browse">Browse</option>
						<option value="cull">Cull</option>
						<option value="ver">Version</option>
						<option value="mine">My layout</option>
					</select>
					<div className="scan">
						<input
							value={root}
							onChange={(e) => setRoot(e.target.value)}
							onKeyDown={(e) => {
								if (e.key === 'Enter') scan()
							}}
							placeholder="Asset root"
						/>
						<button type="button" onClick={scan}>
							Scan
						</button>
					</div>
					<button
						type="button"
						onClick={exportJsonl}
						title="Export .assetx.jsonl"
					>
						Export
					</button>
				</div>
				<div className="bar-mid">
					<input
						ref={searchRef}
						value={text}
						onChange={(e) => setText(e.target.value)}
						placeholder="Search (Ctrl+F)"
					/>
				</div>
				<div className="bar-right">
					{summary && <span className="summary">{summary}</span>}
					<span className="spacer" />
					<button
						type="button"
						title="Minimize"
						onClick={() => getCurrentWindow().minimize()}
					>
						—
					</button>
					<button
						type="button"
						title="Maximize"
						onClick={() => getCurrentWindow().toggleMaximize()}
					>
						▢
					</button>
					<button
						type="button"
						title="Close"
						onClick={() => getCurrentWindow().close()}
					>
						×
					</button>
				</div>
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
								<div
									className="area-head"
									onPointerDown={(e) => startHeaderDrag(area.id, e)}
								>
									<span className="count">Asset sets</span>
								</div>
								<div className="area-scroll sets">
									{activeItem && (
										<div className="selected-asset">
											<div className="mute">{baseName(activeItem.path)}</div>
											<div className="chips">
												{[0, 1, 2, 3, 4, 5].map((n) => (
													<button
														key={n}
														type="button"
														className={`chip ${activeItem.rating === n ? 'on' : ''}`}
														onClick={() => rate(n)}
													>
														{n}
													</button>
												))}
											</div>
											<div className="chips">
												{[
													['pick', 'Pick'],
													['reject', 'Reject'],
													['none', 'Clear'],
												].map(([value, label]) => (
													<button
														key={value}
														type="button"
														className={`chip ${activeItem.flag === value ? 'on' : ''}`}
														onClick={() => flag(value)}
													>
														{label}
													</button>
												))}
											</div>
											<input
												value={tagInput}
												onChange={(e) => setTagInput(e.target.value)}
												onKeyDown={(e) => {
													if (e.key === 'Enter') addTag()
												}}
												placeholder="Add tag + Enter"
											/>
										</div>
									)}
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
					if (area.view !== GRID) {
						const title = VIEWS.find(([v]) => v === area.view)?.[1] ?? area.view
						return (
							<div key={area.id} style={style} className="area-wrap">
								<PaneShell
									area={area}
									title={title}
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
											flagFilter={flagFilter}
											setFlagFilter={setFlagFilter}
											tagFilter={tagFilter}
											setTagFilter={setTagFilter}
											tags={tags}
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
								count={sets.reduce((sum, s) => sum + s.count, 0)}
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
