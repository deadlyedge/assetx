import { getCurrentWindow } from '@tauri-apps/api/window'
import type * as React from 'react'
import { ICONS, Icon } from '../lib/icons'

type TitlebarProps = {
	preset: string
	onPreset: (name: string) => void
	onExport: () => void
	text: string
	onText: (value: string) => void
	searchRef: React.RefObject<HTMLInputElement | null>
	summary: string
}

/** Custom window chrome (the window runs with `decorations: false`). */
export function Titlebar({
	preset,
	onPreset,
	onExport,
	text,
	onText,
	searchRef,
	summary,
}: TitlebarProps) {
	return (
		<header className="bar" data-tauri-drag-region>
			<div className="bar-left">
				<span className="logo" />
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
