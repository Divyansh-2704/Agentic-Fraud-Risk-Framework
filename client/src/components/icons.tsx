/** Small stroke icons (24px grid) for the sidebar. Inline SVG, so no icon package is needed. */
const P: Record<string, string[]> = {
  home: ['M3 10.5 12 3l9 7.5', 'M5 9.5V21h5v-6h4v6h5V9.5'],
  flask: ['M9 3h6', 'M10 3v6L4.5 19a1.5 1.5 0 0 0 1.3 2h12.4a1.5 1.5 0 0 0 1.3-2L14 9V3', 'M7 15h10'],
  bell: ['M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15Z', 'M10 21h4'],
  shield: ['M12 3 4.5 6v5.5c0 4.5 3.2 8.2 7.5 9.5 4.3-1.3 7.5-5 7.5-9.5V6Z', 'm9 12 2 2 4-4'],
  folder: ['M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2.5h8.5A1.5 1.5 0 0 1 21 9v9.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5Z'],
  megaphone: ['M3 10v4h3l7 4V6L6 10Z', 'M16 9a4 4 0 0 1 0 6', 'M6 14l1.5 5h2.5L9 14.5'],
  check: ['M21 12a9 9 0 1 1-9-9 9 9 0 0 1 9 9Z', 'm8 12 3 3 5-6'],
  chart: ['M4 20V4', 'M4 20h16', 'M8 16v-5', 'M12 16V8', 'M16 16v-3', 'M20 16V6'],
  calendar: ['M4 6.5A1.5 1.5 0 0 1 5.5 5h13A1.5 1.5 0 0 1 20 6.5v12a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5Z', 'M4 10h16', 'M8 3v4', 'M16 3v4'],
  cpu: ['M7 7h10v10H7Z', 'M10 10h4v4h-4Z', 'M10 3v4', 'M14 3v4', 'M10 17v4', 'M14 17v4', 'M3 10h4', 'M3 14h4', 'M17 10h4', 'M17 14h4'],
  mail: ['M3.5 6h17v12h-17Z', 'm4 7 8 6 8-6'],
  gear: ['M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z', 'M19.4 13a7.6 7.6 0 0 0 0-2l2-1.6-2-3.4-2.4 1a7.4 7.4 0 0 0-1.7-1L15 3.5h-4L10.7 6a7.4 7.4 0 0 0-1.7 1l-2.4-1-2 3.4 2 1.6a7.6 7.6 0 0 0 0 2l-2 1.6 2 3.4 2.4-1a7.4 7.4 0 0 0 1.7 1l.3 2.5h4l.3-2.5a7.4 7.4 0 0 0 1.7-1l2.4 1 2-3.4Z'],
  activity: ['M9 4h6v3H9Z', 'M7 5.5H5.5v15h13v-15H17', 'M8.5 12h7', 'M8.5 16h5'],
  map: ['M4 5h5v4H4Z', 'M15 5h5v4h-5Z', 'M9.5 15h5v4h-5Z', 'M6.5 9v3h11V9', 'M12 12v3'],
  users: ['M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z', 'M2.5 20a6.5 6.5 0 0 1 13 0', 'M16 4.3a3.5 3.5 0 0 1 0 6.4', 'M18 14.2a6.5 6.5 0 0 1 3.5 5.8'],
  chevron: ['m9 6 6 6-6 6'],
  collapse: ['M4 5h16v14H4Z', 'M9.5 5v14', 'm16 9-3 3 3 3'],
  expand: ['M4 5h16v14H4Z', 'M9.5 5v14', 'm13 9 3 3-3 3'],
}

export type IconName = keyof typeof P

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return (
    <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {P[name].map((d) => <path key={d} d={d} />)}
    </svg>
  )
}
