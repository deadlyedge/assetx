// Asset sets pane: add a folder, pick a set, rename it, remove it from the
// library. Editing a summary lives in the grid pane's summary card.

import type * as React from 'react'
import { useState } from 'react'
import type { Editing, SetInfo } from '../lib/types'

type SetsPaneProps = {
	sets: SetInfo[]
	/** Set shown by the focused grid, highlighted as "All assets" when null. */
	activeSet: string | null
	/** Every set currently open in some grid pane. */
	usedSets: string[]
	editing: Editing | null
	delUuid: string | null
	renameRef: React.RefObject<HTMLInputElement | null>
	onEditingChange: (editing: Editing | null) => void
	onSubmitEdit: () => void
	onPick: (uuid: string | null, multi: boolean) => void
	onAddFolder: (path: string) => void
	onDelete: (uuid: string) => void
	onDelUuidChange: (uuid: string | null) => void
}

export function SetsPane({
	sets,
	activeSet,
	usedSets,
	editing,
	delUuid,
	renameRef,
	onEditingChange,
	onSubmitEdit,
	onPick,
	onAddFolder,
	onDelete,
	onDelUuidChange,
}: SetsPaneProps) {
	const [path, setPath] = useState('')

	function add() {
		const value = path.trim()
		if (!value) return
		onAddFolder(value)
		setPath('')
	}

	return (
		<div className="sets">
			<div className="set-add">
				<input
					value={path}
					onChange={(e) => setPath(e.target.value)}
					onKeyDown={(e) => {
						if (e.key === 'Enter') add()
					}}
					placeholder="Add folder path"
				/>
				<button type="button" onClick={add}>
					Add
				</button>
			</div>
			<button
				type="button"
				className={`set ${!activeSet ? 'on' : ''}`}
				onClick={() => onPick(null, false)}
			>
				<span className="set-name">All assets</span>
			</button>
			{sets.map((s) => {
				const renamed =
					editing?.kind === 'rename' && editing.uuid === s.uuid ? editing : null
				const on = usedSets.includes(s.uuid)
				return (
					<div key={s.uuid} className={`set ${on ? 'on' : ''}`}>
						{renamed ? (
							<input
								ref={renameRef}
								value={renamed.value}
								onChange={(e) =>
									onEditingChange({ ...renamed, value: e.target.value })
								}
								onBlur={onSubmitEdit}
								onKeyDown={(e) => {
									if (e.key === 'Enter') onSubmitEdit()
									if (e.key === 'Escape') onEditingChange(null)
								}}
							/>
						) : (
							<button
								type="button"
								className="set-pick"
								onClick={(e) => onPick(s.uuid, e.ctrlKey || e.metaKey)}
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
						{on && !renamed && (
							<div className="set-actions">
								<button
									type="button"
									onClick={() => {
										onEditingChange({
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
								<button
									type="button"
									onClick={() => {
										if (delUuid === s.uuid) onDelete(s.uuid)
										else onDelUuidChange(s.uuid)
									}}
								>
									{delUuid === s.uuid ? 'Confirm delete' : 'Delete'}
								</button>
							</div>
						)}
					</div>
				)
			})}
		</div>
	)
}
