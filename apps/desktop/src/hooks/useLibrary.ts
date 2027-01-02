// Library state: the asset sets, the selected asset and the edit actions that
// bump the grids. Components never invoke commands directly.

import { useCallback, useEffect, useState } from 'react'
import { api } from '../lib/api'
import type { GridItem, SetInfo } from '../lib/types'

export function useLibrary({ onError }: { onError: (e: unknown) => void }) {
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
		if (!activeAsset) return
		try {
			await api.rateAssets([activeAsset], value)
			setActiveItem((prev) => (prev ? { ...prev, rating: value } : prev))
			bumpGrids()
		} catch (e) {
			onError(e)
		}
	}

	async function flag(value: string) {
		if (!activeAsset) return
		try {
			await api.flagAssets([activeAsset], value)
			setActiveItem((prev) => (prev ? { ...prev, flag: value } : prev))
			bumpGrids()
		} catch (e) {
			onError(e)
		}
	}

	async function editSummary(uuid: string, value: string) {
		try {
			await api.editSummary(uuid, value)
			await refreshSets()
			bumpGrids()
		} catch (e) {
			onError(e)
		}
	}

	async function renameSet(uuid: string, value: string) {
		try {
			await api.renameSet(uuid, value)
			await refreshSets()
			bumpGrids()
		} catch (e) {
			onError(e)
		}
	}

	async function removeSet(uuid: string) {
		try {
			await api.removeSet(uuid)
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
