import { invoke } from '@tauri-apps/api/core'
import type * as React from 'react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { firstVisible, layout, OVERSCAN } from '../lib/geometry'
import { ICONS, Icon } from '../lib/icons'
import { baseName } from '../lib/paths'
import type { Area, Box, GridItem, SetInfo } from '../lib/types'
import { VIEWS } from '../lib/views'

export function GridArea({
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
	onPickView,
	onEditSummary,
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
	onPickView: (view: string) => void
	onEditSummary: (s: SetInfo) => void
}) {
	const setId = area.state.set ?? null
	const setInfo = sets.find((s) => s.uuid === setId) ?? null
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
					aria-label="Plugin"
					value={area.view}
					onChange={(e) => onPickView(e.target.value)}
				>
					{VIEWS.map(([value, label]) => (
						<option key={value} value={value}>
							{label}
						</option>
					))}
				</select>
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
				<span className="hd-space" />
				<button
					type="button"
					data-mode
					title={square ? 'Switch to waterfall' : 'Switch to square'}
					onClick={onToggleMode}
				>
					<Icon d={square ? ICONS.wf : ICONS.sq} />
				</button>
				<button type="button" title="Split left/right" onClick={onSplitV}>
					<Icon d={ICONS.splitV} />
				</button>
				<button type="button" title="Split top/bottom" onClick={onSplitH}>
					<Icon d={ICONS.splitH} />
				</button>
				<button
					type="button"
					title="Maximize (Ctrl+Space)"
					onClick={onToggleMax}
				>
					<Icon d={ICONS.focus} />
				</button>
				<button type="button" title="Close" onClick={onClose}>
					<Icon d={ICONS.x} />
				</button>
			</div>
			<div
				className="area-scroll"
				ref={scrollRef}
				onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
			>
				{setId === null || setInfo ? (
					<div className="sum">
						<h3>
							<span>
								{setInfo ? setInfo.name : 'All assets'}{' '}
								<span className="lk">
									{setInfo ? `${setInfo.count} items` : ''}
								</span>
							</span>
							{setInfo && (
								<button
									type="button"
									className="lk"
									onClick={() => onEditSummary(setInfo)}
								>
									Edit summary
								</button>
							)}
						</h3>
						<p>
							{setInfo
								? setInfo.summary || 'No summary yet.'
								: 'Every asset in the library. Pick an asset set to see its summary.'}
						</p>
					</div>
				) : null}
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
