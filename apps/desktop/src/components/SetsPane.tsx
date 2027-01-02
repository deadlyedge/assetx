// Asset sets pane: the folder list plus add / rename / remove. Adding a folder
// opens a dialog from the "+" bar under the list; the hover pencil in front of
// the asset count opens the dialog that renames (renames the folder on disk) or
// removes the set from the library.

import type * as React from 'react'
import { useState } from 'react'
import { ICONS, Icon } from '../lib/icons'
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
	const [adding, setAdding] = useState(false)
	const [path, setPath] = useState('')
	const renaming = editing?.kind === 'rename' ? editing : null

	function submitAdd() {
		const value = path.trim()
		if (!value) return
		onAddFolder(value)
		setPath('')
		setAdding(false)
	}

	function closeEditor() {
		onDelUuidChange(null)
		onEditingChange(null)
	}

	return (
		<>
			<div className="sets">
				<button
					type="button"
					className={`set ${!activeSet ? 'on' : ''}`}
					onClick={() => onPick(null, false)}
				>
					<span className="set-name">
						<span className="set-title">All assets</span>
					</span>
				</button>
				{sets.map((s) => {
					const on = usedSets.includes(s.uuid)
					return (
						<div key={s.uuid} className={`set ${on ? 'on' : ''}`}>
							<div className="set-name">
								<button
									type="button"
									className="set-pick"
									onClick={(e) => onPick(s.uuid, e.ctrlKey || e.metaKey)}
								>
									<span className="set-title">{s.name}</span>
								</button>
								<span className="set-meta">
									<button
										type="button"
										className="set-edit"
										title="Edit asset set"
										aria-label={`Edit ${s.name}`}
										onClick={() =>
											onEditingChange({
												kind: 'rename',
												uuid: s.uuid,
												value: s.name,
											})
										}
									>
										<Icon d={ICONS.edit} />
									</button>
									<span className="count">{s.count}</span>
								</span>
							</div>
							{on && (
								<div className="set-summary">
									{s.summary || 'No summary yet.'}
								</div>
							)}
						</div>
					)
				})}
			</div>
			<button
				type="button"
				className="set-add-bar"
				title="Add folder to the library"
				onClick={() => setAdding(true)}
			>
				<svg className="ico" viewBox="0 0 16 16" aria-hidden="true">
					<path d="M8 3v10M3 8h10" />
				</svg>
				Add folder
			</button>
			{adding && (
				// biome-ignore lint/a11y/noStaticElementInteractions: clicking the backdrop closes the dialog.
				<div
					className="overlay"
					role="presentation"
					onPointerDown={(e) => {
						if (e.target === e.currentTarget) setAdding(false)
					}}
				>
					<div className="dialog" role="dialog" aria-label="Add folder">
						<h3>Add folder</h3>
						<p className="mute">
							Scanning a folder registers it as an asset set. Nothing is moved
							on disk.
						</p>
						<input
							// biome-ignore lint/a11y/noAutofocus: the dialog exists to type this path.
							autoFocus
							value={path}
							onChange={(e) => setPath(e.target.value)}
							onKeyDown={(e) => {
								if (e.key === 'Enter') submitAdd()
								if (e.key === 'Escape') setAdding(false)
							}}
							placeholder="Folder path"
						/>
						<div className="dialog-actions">
							<button type="button" onClick={() => setAdding(false)}>
								Cancel
							</button>
							<button type="button" onClick={submitAdd}>
								Add
							</button>
						</div>
					</div>
				</div>
			)}
			{renaming && (
				// biome-ignore lint/a11y/noStaticElementInteractions: clicking the backdrop closes the dialog.
				<div
					className="overlay"
					role="presentation"
					onPointerDown={(e) => {
						if (e.target === e.currentTarget) closeEditor()
					}}
				>
					<div className="dialog" role="dialog" aria-label="Edit asset set">
						<h3>Edit asset set</h3>
						<p className="mute">
							Save renames the folder on disk. Delete removes the set from the
							library; the files stay on disk.
						</p>
						<input
							// biome-ignore lint/a11y/noAutofocus: the dialog exists to edit this name.
							autoFocus
							ref={renameRef}
							value={renaming.value}
							onChange={(e) =>
								onEditingChange({ ...renaming, value: e.target.value })
							}
							onKeyDown={(e) => {
								if (e.key === 'Enter') onSubmitEdit()
								if (e.key === 'Escape') closeEditor()
							}}
						/>
						<div className="dialog-actions">
							<button
								type="button"
								className="danger"
								onClick={() => {
									if (delUuid === renaming.uuid) {
										onDelete(renaming.uuid)
										closeEditor()
									} else onDelUuidChange(renaming.uuid)
								}}
							>
								{delUuid === renaming.uuid ? 'Confirm delete' : 'Delete'}
							</button>
							<span className="spacer" />
							<button type="button" onClick={closeEditor}>
								Cancel
							</button>
							<button type="button" onClick={onSubmitEdit}>
								Save
							</button>
						</div>
					</div>
				</div>
			)}
		</>
	)
}
