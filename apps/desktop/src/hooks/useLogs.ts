// Activity log for the "tasks & history" terminal: every user-visible operation
// appends one timestamped line.

import { useCallback, useState } from 'react'

export type LogLine = { at: string; text: string }

const MAX_LINES = 500

export function useLogs() {
	const [logs, setLogs] = useState<LogLine[]>([])

	const log = useCallback((text: string) => {
		const at = new Date().toTimeString().slice(0, 8)
		setLogs((prev) => [...prev, { at, text }].slice(-MAX_LINES))
	}, [])

	return { logs, log }
}
