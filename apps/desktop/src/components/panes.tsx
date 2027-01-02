import type * as React from 'react'
import { ICONS, Icon } from '../lib/icons'
import { baseName } from '../lib/paths'
import type { Area, GridItem, SetInfo } from '../lib/types'
import { VIEWS } from '../lib/views'

type PaneShellProps = {
	area: Area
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

export function PaneShell({
	area,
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
				<span className="hd-space" />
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
			<div className="area-scroll">{children}</div>
		</div>
	)
}

export function FilterPane({
	minRating,
	setMinRating,
}: {
	minRating: number
	setMinRating: (n: number) => void
}) {
	return (
		<>
			<div className="mute">Minimum rating</div>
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
		</>
	)
}

export function PreviewPane({ item }: { item: GridItem | null }) {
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

export function MetaPane({
	item,
	sets,
}: {
	item: GridItem | null
	sets: SetInfo[]
}) {
	if (!item) return <p className="mute">No asset selected.</p>
	const set = sets.find((s) =>
		item.path.replace(/\\/g, '/').startsWith(`${s.path.replace(/\\/g, '/')}/`),
	)
	const rows: [string, string][] = [
		['FileName', baseName(item.path)],
		['Kind', item.kind ?? 'file'],
		['Size', `${item.width ?? '?'} × ${item.height ?? '?'}`],
		['Rating', `${'★'.repeat(item.rating)}${'☆'.repeat(5 - item.rating)}`],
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
