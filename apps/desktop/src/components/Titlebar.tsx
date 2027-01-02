import { getCurrentWindow } from '@tauri-apps/api/window'
import type * as React from 'react'
import { ICONS, Icon } from '../lib/icons'

type TitlebarProps = {
	preset: string
	onPreset: (name: string) => void
	/** Rescan every asset set folder (whitepaper 10.1 "refresh index"). */
	onRefresh: () => void
	onExport: () => void
	text: string
	onText: (value: string) => void
	searchRef: React.RefObject<HTMLInputElement | null>
	summary: string
}

/**
 * Single-row topbar that doubles as the window titlebar (whitepaper 10.1):
 * left = logo, back, forward, refresh, preset, export; middle = global search;
 * right = tasks & history, minimize, maximize, close. Empty space drags the
 * window.
 */
export function Titlebar({
	preset,
	onPreset,
	onRefresh,
	onExport,
	text,
	onText,
	searchRef,
	summary,
}: TitlebarProps) {
	function startDrag(e: React.PointerEvent) {
		if (e.button !== 0) return
		const el = e.target as HTMLElement
		if (el.closest('button,input,select,textarea,label')) return
		void getCurrentWindow().startDragging()
	}

	return (
		<header className="bar" data-tauri-drag-region onPointerDown={startDrag}>
			<div className="bar-left">
				<span className="logo" />
				<button type="button" title="Back" disabled>
					<Icon d={ICONS.back} />
				</button>
				<button type="button" title="Forward" disabled>
					<Icon d={ICONS.fwd} />
				</button>
				<button type="button" title="Refresh index" onClick={onRefresh}>
					<Icon d={ICONS.ref} />
				</button>
				<select
					aria-label="Workspace preset"
					value={preset}
					onChange={(e) => onPreset(e.target.value)}
				>
					<option value="browse">Browse</option>
					<option value="cull">Cull</option>
					<option value="ver">Version</option>
					<option value="mine">My layout</option>
				</select>
				<button type="button" onClick={onExport} title="Export .assetx.jsonl">
					Export
				</button>
			</div>
			<div className="bar-mid">
				<label className="search">
					<Icon d={ICONS.search} />
					<input
						ref={searchRef}
						value={text}
						onChange={(e) => onText(e.target.value)}
						placeholder="Search (Ctrl+F)"
					/>
				</label>
			</div>
			<div className="bar-right">
				{summary && <span className="summary">{summary}</span>}
				<span className="spacer" />
				<button type="button" title="Tasks & history" disabled>
					<Icon d={ICONS.clock} />
				</button>
				<button
					type="button"
					title="Minimize"
					onClick={() => getCurrentWindow().minimize()}
				>
					<Icon d={ICONS.min} />
				</button>
				<button
					type="button"
					title="Maximize"
					onClick={() => getCurrentWindow().toggleMaximize()}
				>
					<Icon d={ICONS.max} />
				</button>
				<button
					type="button"
					className="win-close"
					title="Close"
					onClick={() => getCurrentWindow().close()}
				>
					<Icon d={ICONS.x} />
				</button>
			</div>
		</header>
	)
}
