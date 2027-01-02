// Pure workspace mutations used by splitting, closing, joining and docking.

import { MIN } from './geometry'
import type { Area, Workspace } from './types'

export function closeInDraft(draft: Workspace, id: string) {
	if (draft.areas.length <= 1) return
	const gone = draft.areas.find((a) => a.id === id)
	if (!gone) return
	const neighbor =
		draft.areas.find(
			(b) =>
				b.id !== id &&
				b.y === gone.y &&
				b.h === gone.h &&
				(b.x + b.w === gone.x || gone.x + gone.w === b.x),
		) ??
		draft.areas.find(
			(b) =>
				b.id !== id &&
				b.x === gone.x &&
				b.w === gone.w &&
				(b.y + b.h === gone.y || gone.y + gone.h === b.y),
		)
	if (neighbor) {
		if (neighbor.x + neighbor.w === gone.x) {
			neighbor.w += gone.w
		} else if (gone.x + gone.w === neighbor.x) {
			neighbor.x = gone.x
			neighbor.w += gone.w
		} else if (neighbor.y + neighbor.h === gone.y) {
			neighbor.h += gone.h
		} else {
			neighbor.y = gone.y
			neighbor.h += gone.h
		}
	}
	draft.areas = draft.areas.filter((a) => a.id !== id)
}

export function splitInDraft(
	draft: Workspace,
	id: string,
	axis: 'v' | 'h',
): Area | null {
	const src = draft.areas.find((a) => a.id === id)
	if (!src) return null
	const s = axis === 'v' ? 'w' : 'h'
	if (src[s] < 2 * MIN) return null
	const first = Math.round(src[s] / 2)
	const copy: Area = {
		...src,
		state: { ...src.state, auto: false },
		id: `a${openCount()}`,
	}
	if (axis === 'v') {
		copy.x = src.x + first
		copy.w = src.w - first
		src.w = first
	} else {
		copy.y = src.y + first
		copy.h = src.h - first
		src.h = first
	}
	draft.areas.push(copy)
	return copy
}

export function openCount() {
	return `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`
}

export function joinable(a: Area, b: Area) {
	return (
		(a.y === b.y && a.h === b.h && (a.x + a.w === b.x || b.x + b.w === a.x)) ||
		(a.x === b.x && a.w === b.w && (a.y + a.h === b.y || b.y + b.h === a.y))
	)
}
