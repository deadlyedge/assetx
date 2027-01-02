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
}

type SetInfo = {
	uuid: string
	name: string
	path: string
	summary: string
	count: number
}

type ScanSummary = {
	files_seen: number
	unchanged: number
	added: number
	moved: number
	copied: number
	edited: number
	missing: number
	thumbs_generated: number
}

type Box = { item: GridItem; x: number; y: number; w: number; h: number }
type Editing = { kind: 'summary' | 'rename'; uuid: string; value: string }

const COL_TARGET = 220
const GAP = 8
const OVERSCAN = 600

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

/// First index whose `y` is >= target (boxes are sorted by `y`).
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

type PaneProps = {
	set: SetInfo | null
	sets: SetInfo[]
	square: boolean
	bump: number
	query: unknown
	activeAsset: string | null
	onPickSet: (uuid: string | null) => void
	onPickAsset: (id: string) => void
	onEditSummary: (set: SetInfo) => void
}

function Pane({
	set,
	sets,
	square,
	bump,
	query,
	activeAsset,
	onPickSet,
	onPickAsset,
	onEditSummary,
}: PaneProps) {
	const [items, setItems] = useState<GridItem[]>([])
	const [width, setWidth] = useState(0)
	const [viewportHeight, setViewportHeight] = useState(0)
	const [scrollTop, setScrollTop] = useState(0)
	const [canvasTop, setCanvasTop] = useState(0)
	const scrollRef = useRef<HTMLDivElement | null>(null)
	const canvasRef = useRef<HTMLDivElement | null>(null)

	const setId = set?.uuid ?? null
	useEffect(() => {
		let alive = true
		// `bump` is the refresh signal after scans, renames and summary edits.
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
		<section className="pane">
			<div className="pane-head">
				<select
					aria-label="Asset set"
					value={set?.uuid ?? ''}
					onChange={(e) => onPickSet(e.target.value || null)}
				>
					<option value="">All assets</option>
					{sets.map((s) => (
						<option key={s.uuid} value={s.uuid}>
							{s.name}
						</option>
					))}
				</select>
				<span className="count">{items.length} items</span>
			</div>
			<div
				className="pane-scroll"
				ref={scrollRef}
				onScroll={(e) => {
					setScrollTop(e.currentTarget.scrollTop)
					setCanvasTop(canvasRef.current?.offsetTop ?? 0)
				}}
			>
				{set && (
					<div className="intro">
						<h2>
							{set.name} <span className="count">{set.count} items</span>
						</h2>
						<p>{set.summary || 'No summary yet.'}</p>
						<button type="button" onClick={() => onEditSummary(set)}>
							Edit summary
						</button>
					</div>
				)}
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
							<span className="name">{baseName(box.item.path)}</span>
						</div>
					))}
				</div>
			</div>
		</section>
	)
}

function App() {
	const [root, setRoot] = useState('')
	const [summary, setSummary] = useState<ScanSummary | null>(null)
	const [error, setError] = useState('')
	const [sets, setSets] = useState<SetInfo[]>([])
	const [picked, setPicked] = useState<string[]>([])
	const [square, setSquare] = useState(false)
	const [bump, setBump] = useState(0)
	const [activeAsset, setActiveAsset] = useState<string | null>(null)
	const [text, setText] = useState('')
	const [minRating, setMinRating] = useState(0)
	const [flagFilter, setFlagFilter] = useState('')
	const [tagFilter, setTagFilter] = useState('')
	const [tags, setTags] = useState<{ name: string; count: number }[]>([])
	const [tagInput, setTagInput] = useState('')
	const searchRef = useRef<HTMLInputElement | null>(null)
	const [toast, setToast] = useState('')
	const [editing, setEditing] = useState<Editing | null>(null)
	const toastTimer = useRef<number | null>(null)
	const renameRef = useRef<HTMLInputElement | null>(null)
	const summaryRef = useRef<HTMLTextAreaElement | null>(null)

	const flash = useCallback((message: string) => {
		setToast(message)
		if (toastTimer.current) window.clearTimeout(toastTimer.current)
		toastTimer.current = window.setTimeout(() => setToast(''), 2000)
	}, [])

	const refreshSets = useCallback(async () => {
		try {
			setSets(await invoke<SetInfo[]>('list_sets'))
			setError('')
		} catch (e) {
			setError(String(e))
		}
	}, [])

	useEffect(() => {
		refreshSets()
	}, [refreshSets])

	const refreshTags = useCallback(async () => {
		try {
			setTags(await invoke<{ name: string; count: number }[]>('list_tags'))
		} catch (e) {
			setError(String(e))
		}
	}, [])

	useEffect(() => {
		refreshTags()
	}, [refreshTags])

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

	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.ctrlKey && (e.key === 'f' || e.key === 'k')) {
				e.preventDefault()
				searchRef.current?.focus()
			}
		}
		window.addEventListener('keydown', onKey)
		return () => window.removeEventListener('keydown', onKey)
	}, [])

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
			await refreshTags()
			setBump((v) => v + 1)
		} catch (e) {
			setError(String(e))
		}
	}

	async function scan() {
		setError('')
		try {
			setSummary(await invoke<ScanSummary>('scan_library', { root }))
			await refreshSets()
			setBump((v) => v + 1)
		} catch (e) {
			setError(String(e))
		}
	}

	function pickSet(uuid: string | null, multi: boolean) {
		if (uuid === null) {
			setPicked([])
			return
		}
		if (!multi) {
			setPicked([uuid])
			return
		}
		if (picked.includes(uuid)) {
			setPicked(picked.filter((u) => u !== uuid))
			return
		}
		if (picked.length >= 2) {
			flash('At most two asset sets can be selected')
			return
		}
		setPicked([...picked, uuid])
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

	const panes: (SetInfo | null)[] =
		picked.length === 0
			? [null]
			: picked.map((uuid) => sets.find((s) => s.uuid === uuid) ?? null)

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
				{summary && (
					<span className="summary">
						Seen {summary.files_seen} · added {summary.added} · moved{' '}
						{summary.moved} · edited {summary.edited} · thumbs{' '}
						{summary.thumbs_generated}
					</span>
				)}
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
				<button type="button" onClick={() => setSquare((v) => !v)}>
					{square ? 'Waterfall' : 'Square'}
				</button>
			</header>
			{error && <p className="error">{error}</p>}
			<div className="body">
				<aside className="sets">
					<button
						type="button"
						className={`set ${picked.length === 0 ? 'on' : ''}`}
						onClick={() => pickSet(null, false)}
					>
						<span className="set-name">All assets</span>
					</button>
					{sets.map((s) => {
						const on = picked.includes(s.uuid)
						const renaming =
							editing?.kind === 'rename' && editing.uuid === s.uuid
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
										onClick={(e) => pickSet(s.uuid, e.ctrlKey || e.metaKey)}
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
				</aside>
				<div className="panes">
					{panes.map((set) => (
						<Pane
							key={set?.uuid ?? 'all'}
							set={set}
							sets={sets}
							square={square}
							bump={bump}
							query={ast}
							activeAsset={activeAsset}
							onPickSet={(uuid) => pickSet(uuid, false)}
							onPickAsset={setActiveAsset}
							onEditSummary={(s) => {
								setEditing({ kind: 'summary', uuid: s.uuid, value: s.summary })
								requestAnimationFrame(() => summaryRef.current?.focus())
							}}
						/>
					))}
				</div>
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
			{toast && <div className="toast">{toast}</div>}
		</main>
	)
}

export default App
