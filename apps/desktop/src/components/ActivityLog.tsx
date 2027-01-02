// "Tasks & history" dialog: a plain list of the activity log.

import { useEffect, useRef } from 'react'
import type { LogLine } from '../hooks/useLogs'

type ActivityLogProps = {
	logs: LogLine[]
	onClose: () => void
}

export function ActivityLog({ logs, onClose }: ActivityLogProps) {
	const endRef = useRef<HTMLDivElement | null>(null)

	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.key === 'Escape') onClose()
		}
		window.addEventListener('keydown', onKey)
		return () => window.removeEventListener('keydown', onKey)
	}, [onClose])

	useEffect(() => {
		endRef.current?.scrollIntoView({ block: 'end' })
	}, [logs])

	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: clicking the backdrop closes the dialog.
		<div
			className="overlay"
			role="presentation"
			onPointerDown={(e) => {
				if (e.target === e.currentTarget) onClose()
			}}
		>
			<div
				className="dialog log-dialog"
				role="dialog"
				aria-label="Tasks & history"
			>
				<div className="log-head">
					<h3>Tasks &amp; history</h3>
					<button type="button" className="lk" onClick={onClose}>
						Close
					</button>
				</div>
				<div className="log-list">
					{logs.length === 0 ? (
						<p className="mute">No activity yet.</p>
					) : (
						logs.map((l, i) => (
							<div key={`${l.at}:${i}`} className="log-row">
								<span className="log-time">{l.at}</span>
								<span className="log-text">{l.text}</span>
							</div>
						))
					)}
					<div ref={endRef} />
				</div>
			</div>
		</div>
	)
}
