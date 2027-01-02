// Composition root: it wires the hooks to the panes, owns the pane placement
// and the modal dialogs; pointer gestures live in `hooks/useGestures`.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import './App.css'
import { ActivityLog } from './components/ActivityLog'
import { GridArea } from './components/GridArea'
import {
	FilterPane,
	MetaPane,
	PaneShell,
	PreviewPane,
} from './components/panes'
import { SetsPane } from './components/SetsPane'
import { Titlebar } from './components/Titlebar'
import { type Hint, useGestures } from './hooks/useGestures'
import { useLibrary } from './hooks/useLibrary'
import { useLogs } from './hooks/useLogs'
import { useWorkspace } from './hooks/useWorkspace'
import { api } from './lib/api'
import { splitLines } from './lib/geometry'
import type { Editing } from './lib/types'
import { FILTER, GRID, META, PREVIEW, REL, SETS, SIMILAR } from './lib/views'

function App() {
	const [error, setError] = useState('')
	const [toast, setToast] = useState('')
	const [text, setText] = useState('')
	const [minRating, setMinRating] = useState(0)
	const [summary, setSummary] = useState('')
	const [editing, setEditing] = useState<Editing | null>(null)
	const [delUuid, setDelUuid] = useState<string | null>(null)
	const [hint, setHint] = useState<Hint | null>(null)
	const [logsOpen, setLogsOpen] = useState(false)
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

	const { logs, log } = useLogs()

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
	} = useWorkspace({ flash, onError, log })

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
	} = useLibrary({ onError, log })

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

	// Interim "sync": there is no file watcher yet, so after every change the
	// library folders are rescanned and `.assetx.jsonl` is written back.
	const setsRef = useRef(sets)
	setsRef.current = sets
	const syncTimer = useRef<number | null>(null)
	// biome-ignore lint/correctness/useExhaustiveDependencies: one sync per change bump.
	useEffect(() => {
		if (bump === 0) return
		if (syncTimer.current) window.clearTimeout(syncTimer.current)
		syncTimer.current = window.setTimeout(() => {
			void (async () => {
				try {
					let changed = 0
					for (const s of setsRef.current) {
						const r = await api.scanLibrary(s.path)
						changed += r.added + r.moved + r.edited
					}
					const r = await api.exportLibrary()
					setSummary(`Synced · ${r.folders} folders · ${r.assets} assets`)
					log(`sync: wrote ${r.folders} folders, ${r.assets} assets`)
					if (changed > 0) {
						await refreshSets()
						bumpGrids()
					}
				} catch (e) {
					onError(e)
				}
			})()
		}, 600)
	}, [bump])

	/** Adds a folder to the library: scanning it registers the folder as an asset set. */
	async function addFolder(path: string) {
		setError('')
		try {
			const s = await api.scanLibrary(path)
			setSummary(
				`Seen ${s.files_seen} · added ${s.added} · moved ${s.moved} · edited ${s.edited} · thumbs ${s.thumbs_generated}`,
			)
			log(
				`scan ${path} → seen ${s.files_seen}, added ${s.added}, moved ${s.moved}, edited ${s.edited}`,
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
		setDelUuid(null)
		if (kind === 'summary') await editSummary(uuid, value)
		else await renameSet(uuid, value)
	}

	/** Refresh index: rescan every registered asset set folder. */
	async function refreshIndex() {
		setError('')
		try {
			let seen = 0
			let added = 0
			for (const s of sets) {
				const r = await api.scanLibrary(s.path)
				seen += r.files_seen
				added += r.added
			}
			setSummary(
				`Rescanned ${sets.length} folders · seen ${seen} · added ${added}`,
			)
			log(
				`refresh index → ${sets.length} folders, seen ${seen}, added ${added}`,
			)
			await refreshSets()
			bumpGrids()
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

	const { startSplitter, startHeaderDrag, startCorner } = useGestures({
		wsRef,
		boxRef: workspaceRef,
		mutate,
		splitArea,
		dockInto,
		joinInto,
		setHint,
	})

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
				onRefresh={refreshIndex}
				onToggleLogs={() => setLogsOpen(true)}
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
			{logsOpen && (
				<ActivityLog logs={logs} onClose={() => setLogsOpen(false)} />
			)}
			{toast && <div className="toast">{toast}</div>}
		</main>
	)
}

export default App
