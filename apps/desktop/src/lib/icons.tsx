// Stroke icons: path data taken from the layout prototype.

export const ICONS = {
	back: 'M10 3 5 8l5 5',
	fwd: 'M6 3l5 5-5 5',
	ref: 'M13 8a5 5 0 1 1-1.5-3.5M12 2v3H9',
	clock: 'M8 2.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11M8 5v3l2 1.5',
	min: 'M3 8h10',
	max: 'M4 4h8v8H4z',
	x: 'M4 4l8 8M12 4l-8 8',
	splitV: 'M2.5 3h11v10h-11zM8 3v10',
	splitH: 'M2.5 3h11v10h-11zM2.5 8h11',
	focus: 'M2.5 3h11v10h-11zM6.5 6h3v4h-3z',
	sq: 'M3 3h4v4H3zM9 3h4v4H9zM3 9h4v4H3zM9 9h4v4H9z',
	wf: 'M3 3h4v6H3zM9 3h4v3H9zM3 11h4v2H3zM9 8h4v5H9z',
	search: 'M7 2.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9M10.5 10.5 14 14',
	menu: 'M3 4.5h10M3 8h10M3 11.5h10',
}

/** Application mark: the same artwork as the generated app icon. */
export function AppLogo() {
	return (
		<svg className="logo" viewBox="0 0 32 32" aria-label="assetX">
			<rect x="1" y="1" width="30" height="30" rx="7" fill="#f08a3c" />
			<rect x="7" y="6" width="9" height="20" rx="2" fill="#fff" />
			<rect x="17" y="6" width="8" height="9.5" rx="2" fill="#fff" />
			<rect x="17" y="16.5" width="8" height="9.5" rx="2" fill="#fff" />
		</svg>
	)
}

export function Icon({ d }: { d: string }) {
	return (
		<svg className="ico" viewBox="0 0 16 16" aria-hidden="true">
			<path d={d} />
		</svg>
	)
}
