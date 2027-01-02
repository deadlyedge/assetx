// Typed facade over the Tauri IPC commands exposed by `src-tauri`. Every
// `invoke` in the UI goes through here so the command names live in one place.

import { invoke } from '@tauri-apps/api/core'
import type { GridItem, SetInfo, Workspace } from './types'

export type ScanReport = {
	files_seen: number
	added: number
	moved: number
	edited: number
	thumbs_generated: number
}

export type ExportReport = { folders: number; assets: number }

export type LogLine = { at: string; text: string }

export const api = {
	loadWorkspace: () => invoke<Workspace>('load_workspace'),
	saveWorkspace: (workspace: Workspace) =>
		invoke<void>('save_workspace', { workspace }),
	presetWorkspace: (name: string) =>
		invoke<Workspace>('preset_workspace', { name }),
	scanLibrary: (root: string) => invoke<ScanReport>('scan_library', { root }),
	searchAssets: (query: unknown, set: string | null) =>
		invoke<GridItem[]>('search_assets', { query, set }),
	listSets: () => invoke<SetInfo[]>('list_sets'),
	editSummary: (uuid: string, summary: string) =>
		invoke<void>('edit_summary', { uuid, summary }),
	renameSet: (uuid: string, name: string) =>
		invoke<string>('rename_set', { uuid, name }),
	removeSet: (uuid: string) => invoke<void>('remove_set', { uuid }),
	rateAssets: (ids: string[], rating: number) =>
		invoke<void>('rate_assets', { ids, rating }),
	flagAssets: (ids: string[], flag: string) =>
		invoke<void>('flag_assets', { ids, flag }),
	exportLibrary: () => invoke<ExportReport>('export_library'),
	/** Appends one line to today's activity log file; resolves to the HH:MM:SS stamp. */
	appendLog: (text: string) => invoke<string>('append_log', { text }),
	/** The most recent activity log lines (oldest first) across the daily files. */
	readLogs: (limit: number) => invoke<LogLine[]>('read_logs', { limit }),
}
