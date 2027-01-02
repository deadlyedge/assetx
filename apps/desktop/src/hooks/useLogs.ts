// Activity log for the "tasks & history" dialog. Lines are appended to the
// daily file under `<app dir>/logs/YYYY-MM-DD.log` (see core `logs`), so history
// survives restarts; the dialog shows the recent lines loaded back from disk.

import { useCallback, useEffect, useState } from 'react'
import { api, type LogLine } from '../lib/api'

export type { LogLine }

const MAX_LINES = 500

export function useLogs() {
	const [logs, setLogs] = useState<LogLine[]>([])

	useEffect(() => {
		api
			.readLogs(MAX_LINES)
			.then((rows) => setLogs((prev) => [...rows, ...prev].slice(-MAX_LINES)))
			.catch(() => {})
	}, [])

	const log = useCallback((text: string) => {
		const at = new Date().toTimeString().slice(0, 8)
		setLogs((prev) => [...prev, { at, text }].slice(-MAX_LINES))
		void api.appendLog(text).catch(() => {})
	}, [])

	return { logs, log }
}
