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

const COL_TARGET = 220
const GAP = 8
const OVERSCAN = 600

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

function App() {
	const [root, setRoot] = useState('')
	const [summary, setSummary] = useState<ScanSummary | null>(null)
	const [error, setError] = useState('')
	const [items, setItems] = useState<GridItem[]>([])
	const [square, setSquare] = useState(false)
	const [width, setWidth] = useState(0)
	const [viewportHeight, setViewportHeight] = useState(0)
	const [scrollTop, setScrollTop] = useState(0)
	const viewportRef = useRef<HTMLDivElement | null>(null)

	const refresh = useCallback(async () => {
		try {
			setItems(await invoke<GridItem[]>('list_grid_items'))
			setError('')
		} catch (e) {
			setError(String(e))
		}
	}, [])

	useEffect(() => {
		refresh()
	}, [refresh])

	useEffect(() => {
		const el = viewportRef.current
		if (!el) return
		const ro = new ResizeObserver(() => {
			setWidth(el.clientWidth)
			setViewportHeight(el.clientHeight)
		})
		ro.observe(el)
		setWidth(el.clientWidth)
		setViewportHeight(el.clientHeight)
		return () => ro.disconnect()
	}, [])

	async function scan() {
		setError('')
		try {
			setSummary(await invoke<ScanSummary>('scan_library', { root }))
			await refresh()
		} catch (e) {
			setError(String(e))
		}
	}

	const { boxes, height, maxHeight } = useMemo(
		() => layout(items, width, square),
		[items, width, square],
	)

	const sorted = useMemo(() => [...boxes].sort((a, b) => a.y - b.y), [boxes])

	const visible = useMemo(() => {
		const top = Math.max(0, scrollTop - OVERSCAN - maxHeight)
		const bottom = scrollTop + viewportHeight + OVERSCAN
		const start = firstVisible(sorted, top)
		const out: Box[] = []
		for (let i = start; i < sorted.length; i++) {
			const box = sorted[i]
			if (box.y > bottom) break
			out.push(box)
		}
		return out
	}, [sorted, scrollTop, viewportHeight, maxHeight])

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
				<div className="spacer" />
				<button type="button" onClick={() => setSquare((v) => !v)}>
					{square ? 'Waterfall' : 'Square'}
				</button>
				<span className="count">{items.length} items</span>
			</header>
			{error && <p className="error">{error}</p>}
			{summary && (
				<p className="summary">
					Seen {summary.files_seen} · added {summary.added} · moved{' '}
					{summary.moved} · edited {summary.edited} · thumbs{' '}
					{summary.thumbs_generated}
				</p>
			)}
			<div
				className="viewport"
				ref={viewportRef}
				onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
			>
				<div className="canvas" style={{ height }}>
					{visible.map((box) => (
						<div
							key={`${box.item.id}:${box.item.path}`}
							className="tile"
							style={{ left: box.x, top: box.y, width: box.w, height: box.h }}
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
						</div>
					))}
				</div>
			</div>
		</main>
	)
}

export default App
