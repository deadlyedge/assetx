import { getCurrentWindow } from '@tauri-apps/api/window'
import type * as React from 'react'
import { useEffect, useRef, useState } from 'react'
import { AppLogo, ICONS, Icon } from '../lib/icons'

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
 * left = app menu, logo, back, forward, refresh, preset, export; middle =
 * global search; right = tasks & history, minimize, maximize, close. Empty
 * space drags the window.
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
	const [menuOpen, setMenuOpen] = useState(false)
	const menuRef = useRef<HTMLDivElement | null>(null)

	useEffect(() => {
		if (!menuOpen) return
		const close = (e: PointerEvent) => {
			if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false)
		}
		const onKey = (e: KeyboardEvent) => {
			if (e.key === 'Escape') setMenuOpen(false)
		}
		window.addEventListener('pointerdown', close)
		window.addEventListener('keydown', onKey)
		return () => {
			window.removeEventListener('pointerdown', close)
			window.removeEventListener('keydown', onKey)
		}
	}, [menuOpen])

	function startDrag(e: React.PointerEvent) {
		if (e.button !== 0) return
		const el = e.target as HTMLElement
		if (el.closest('button,input,select,textarea,label,menu')) return
		void getCurrentWindow().startDragging()
	}

	function run(action: () => void) {
		setMenuOpen(false)
		action()
	}

	return (
		<header className="bar" data-tauri-drag-region onPointerDown={startDrag}>
			<div className="bar-left">
				<div className="menu-wrap" ref={menuRef}>
					<button
						type="button"
						className="menu-btn"
						title="Menu"
						aria-haspopup="menu"
						aria-expanded={menuOpen}
						onClick={() => setMenuOpen((v) => !v)}
					>
						<Icon d={ICONS.menu} />
					</button>
					{menuOpen && (
						<div className="menu" role="menu">
							<div className="menu-title">Library</div>
							<button
								type="button"
								role="menuitem"
								onClick={() => run(onRefresh)}
							>
								Refresh index
							</button>
							<button
								type="button"
								role="menuitem"
								onClick={() => run(onExport)}
							>
								Export .assetx.jsonl
							</button>
							<div className="menu-sep" />
							<div className="menu-title">Workspace</div>
							<button
								type="button"
								role="menuitem"
								onClick={() => run(() => onPreset('browse'))}
							>
								Browse
							</button>
							<button
								type="button"
								role="menuitem"
								onClick={() => run(() => onPreset('cull'))}
							>
								Cull
							</button>
							<button
								type="button"
								role="menuitem"
								onClick={() => run(() => onPreset('ver'))}
							>
								Version
							</button>
						</div>
					)}
				</div>
				<AppLogo />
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
