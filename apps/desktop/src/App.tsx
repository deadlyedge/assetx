// Composition root: it wires the workspace + library hooks to the panes and owns
// the pointer gestures (titlebar dock/swap, corner split/merge, edge resize).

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
import { SetsPane } from './components/SetsPane'
import { Titlebar } from './components/Titlebar'
import { useLibrary } from './hooks/useLibrary'
import { useWorkspace } from './hooks/useWorkspace'
import { api } from './lib/api'
import { type Line, MIN, splitLines } from './lib/geometry'
import type { Area, Editing } from './lib/types'
import { FILTER, GRID, META, PREVIEW, REL, SETS, SIMILAR } from './lib/views'
import { joinable } from './lib/workspace-ops'

type Hint = {
	label: string
	left: number
	top: number
	width: number
	height: number
}

function App() {
	const [error, setError] = useState('')
	const [toast, setToast] = useState('')
	const [text, setText] = useState('')
	const [minRating, setMinRating] = useState(0)
	const [summary, setSummary] = useState('')
	const [editing, setEditing] = useState<Editing | null>(null)
	const [delUuid, setDelUuid] = useState<string | null>(null)
	const [hint, setHint] = useState<Hint | null>(null)
	const searchRef = useRef<HTMLInputElement | null>(null)
	const renameRef = useRef<HTMLInputElement | null>(null)
	const summaryRef = useRef<HTMLTextAreaElement | null>(null)
	const flashTimer = useRef<number | null>(null)
	const workspaceRef = useRef<HTMLDivElement | null>(null)

	const onError = useCallback((e: unknown) => setError(String(e)), [])

	const flash = useCallback((message: string) => {
		setToast(message)
		if (flashTimer.current) window.clearTimeout(flashTimer.current)
		flashTimer.current = window.setTimeout(() => setToast(''), 2000)
	}, [])

	const {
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
	} = useWorkspace({ flash, onError })

	const {
		sets,
		refreshSets,
		activeItem,
		setActiveItem,
		activeAsset,
		bump,
		bumpGrids,
		rate,
		flag,
		editSummary,
		renameSet,
		removeSet: dropSet,
	} = useLibrary({ onError })

	const ast = useMemo(() => {
		const parts: Record<string, unknown>[] = []
		if (text.trim())
			parts.push({ field: 'text', op: 'matches', value: text.trim() })
		if (minRating > 0)
			parts.push({ field: 'rating', op: 'gte', value: minRating })
		if (parts.length === 0) return null
		return parts.length === 1 ? parts[0] : { and: parts }
	}, [text, minRating])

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
	}, [setFocusId, setMaxId])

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

	/** Adds a folder to the library: scanning it registers the folder as an asset set. */
	async function addFolder(path: string) {
		setError('')
		try {
			const s = await api.scanLibrary(path)
			setSummary(
				`Seen ${s.files_seen} · added ${s.added} · moved ${s.moved} · edited ${s.edited} · thumbs ${s.thumbs_generated}`,
			)
			await refreshSets()
			bumpGrids()
		} catch (e) {
			onError(e)
		}
	}

	async function submitEdit() {
		if (!editing) return
		const { kind, uuid, value } = editing
		setEditing(null)
		if (kind === 'summary') await editSummary(uuid, value)
		else await renameSet(uuid, value)
	}

	async function exportJsonl() {
		try {
			const r = await api.exportLibrary()
			flash(`Exported ${r.folders} folders, ${r.assets} assets`)
		} catch (e) {
			onError(e)
		}
	}

	async function removeSet(uuid: string) {
		await dropSet(uuid)
		setDelUuid(null)
		mutate((draft) => {
			for (const a of draft.areas) {
				if (a.state.set === uuid) a.state.set = null
			}
		})
		flash('Asset set removed from the library')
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
	const gridSet = ws.areas.find((a) => a.view === GRID)?.state.set ?? null
	const usedSets = ws.areas
		.filter((a) => a.state.set)
		.map((a) => a.state.set as string)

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
									<SetsPane
										sets={sets}
										activeSet={gridSet}
										usedSets={usedSets}
										editing={editing}
										delUuid={delUuid}
										renameRef={renameRef}
										onEditingChange={setEditing}
										onSubmitEdit={submitEdit}
										onPick={(uuid, multi) => assignSet(uuid, multi)}
										onAddFolder={addFolder}
										onDelete={removeSet}
										onDelUuidChange={setDelUuid}
									/>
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
