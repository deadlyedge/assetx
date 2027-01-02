// "Tasks & history" dialog: a small terminal that prints the activity log.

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
			<div className="terminal" role="dialog" aria-label="Tasks and history">
				<div className="terminal-bar">
					<span>assetX — tasks &amp; history</span>
					<button
						type="button"
						className="terminal-close"
						aria-label="Close"
						onClick={onClose}
					>
						×
					</button>
				</div>
				<div className="terminal-body">
					{logs.length === 0 ? (
						<div className="terminal-line">no activity yet</div>
					) : (
						logs.map((l, i) => (
							<div key={`${l.at}:${i}`} className="terminal-line">
								<span className="terminal-time">{l.at}</span> {l.text}
							</div>
						))
					)}
					<div className="terminal-prompt">
						assetx&gt; <span className="terminal-cursor">▌</span>
					</div>
					<div ref={endRef} />
				</div>
			</div>
		</div>
	)
}
