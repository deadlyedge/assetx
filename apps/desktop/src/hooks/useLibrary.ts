// Library state: the asset sets, the selected asset and the edit actions that
// bump the grids. Components never invoke commands directly.

import { useCallback, useEffect, useState } from 'react'
import { api } from '../lib/api'
import { baseName } from '../lib/paths'
import type { GridItem, SetInfo } from '../lib/types'

type Options = {
	onError: (e: unknown) => void
	/** Appends one line to the tasks & history log. */
	log: (text: string) => void
}

export function useLibrary({ onError, log }: Options) {
	const [sets, setSets] = useState<SetInfo[]>([])
	const [activeItem, setActiveItem] = useState<GridItem | null>(null)
	const [bump, setBump] = useState(0)
	const activeAsset = activeItem?.id ?? null

	const refreshSets = useCallback(async () => {
		try {
			setSets(await api.listSets())
		} catch (e) {
			onError(e)
		}
	}, [onError])

	useEffect(() => {
		void refreshSets()
	}, [refreshSets])

	const bumpGrids = useCallback(() => setBump((v) => v + 1), [])

	async function rate(value: number) {
		if (!activeAsset || !activeItem) return
		try {
			await api.rateAssets([activeAsset], value)
			setActiveItem((prev) => (prev ? { ...prev, rating: value } : prev))
			log(`rate ${baseName(activeItem.path)} → ${value}★`)
			bumpGrids()
		} catch (e) {
			onError(e)
		}
	}

	async function flag(value: string) {
		if (!activeAsset || !activeItem) return
		try {
			await api.flagAssets([activeAsset], value)
			setActiveItem((prev) => (prev ? { ...prev, flag: value } : prev))
			log(`flag ${baseName(activeItem.path)} → ${value}`)
			bumpGrids()
		} catch (e) {
			onError(e)
		}
	}

	async function editSummary(uuid: string, value: string) {
		try {
			await api.editSummary(uuid, value)
			log(`summary updated (${value.length} chars)`)
			await refreshSets()
			bumpGrids()
		} catch (e) {
			onError(e)
		}
	}

	async function renameSet(uuid: string, value: string) {
		try {
			const path = await api.renameSet(uuid, value)
			log(`rename asset set → ${value} (${path})`)
			await refreshSets()
			bumpGrids()
		} catch (e) {
			onError(e)
		}
	}

	async function removeSet(uuid: string) {
		const name = sets.find((s) => s.uuid === uuid)?.name ?? uuid
		try {
			await api.removeSet(uuid)
			log(`remove asset set from library: ${name}`)
			await refreshSets()
			bumpGrids()
		} catch (e) {
			onError(e)
		}
	}

	return {
		sets,
		refreshSets,
		activeItem,
		setActiveItem,
		activeAsset,
		bump,
		bumpGrids,
		rate,
		flag,
		editSummary,
		renameSet,
		removeSet,
	}
}
