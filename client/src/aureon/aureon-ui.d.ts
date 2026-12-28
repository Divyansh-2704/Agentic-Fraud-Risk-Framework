/* Types for aureon-ui.jsx (the Aureon UI React kit). Vite loads the .jsx file; TypeScript reads this file. */
import type { ReactNode } from 'react'

export type IconName =
  | 'dashboard' | 'tasks' | 'list' | 'people' | 'table' | 'file-plus' | 'flask' | 'upload' | 'archive' | 'code' | 'sliders'
  | 'shield-check' | 'chart' | 'trend' | 'chip' | 'eye' | 'eye-off' | 'file' | 'folder' | 'activity' | 'check' | 'alert' | 'clock'
  | 'shield' | 'flag' | 'history' | 'close' | 'clipboard-check' | 'rocket' | 'inbox' | 'cycle' | 'server' | 'arrow-right'
  | 'lock' | 'plus' | 'menu' | 'calendar' | 'chevron-down' | 'chevron-left' | 'chevron-right' | 'bell' | 'sign-out'
  | 'search' | 'filter' | 'columns' | 'download' | 'tray' | 'sparkle' | 'target' | 'laptop' | 'monitor' | 'phone' | 'user'
  | 'mail' | 'building' | 'wallet' | 'edit' | 'trash' | 'link' | 'help' | 'tool'

export type TileTone = 'blue' | 'violet' | 'green' | 'amber' | 'red' | 'gray'
export type MixTone = 'high' | 'med' | 'low' | 'none' | 1 | '1' | '1l' | 2 | '2'

export const iconNames: IconName[]
export function Icon(p: { name: IconName; small?: boolean; className?: string }): JSX.Element
export function Logo(p: { dark?: boolean }): JSX.Element

export function Tiles(p: { items: { label: string; value: ReactNode; icon: IconName; tone?: TileTone; hot?: boolean; onClick?: () => void }[] }): JSX.Element
export function StageFlow(p: { stages: { label: string; icon: IconName; count: ReactNode; note: ReactNode; mine?: boolean; onClick?: () => void }[] }): JSX.Element
export function WorkList(p: { rows: { mark: ReactNode; title: ReactNode; id?: string; detail: ReactNode; side?: ReactNode; action?: ReactNode }[] }): JSX.Element
export function Tracker(p: { stages: { label: string; icon: IconName; note?: ReactNode }[]; current: number; stopped?: boolean }): JSX.Element
export function FactStrip(p: { items: { label: string; value: ReactNode; note?: ReactNode; tone?: 'ok' | 'warn' | 'bad' }[] }): JSX.Element
export function KpiTiles(p: { items: { label: string; value: ReactNode; note?: ReactNode; icon: IconName; tone?: TileTone; onClick?: () => void }[] }): JSX.Element
export function SectionHeading(p: { children: ReactNode }): JSX.Element
export function ChartCard(p: { title: ReactNode; note?: ReactNode; tools?: ReactNode; children: ReactNode }): JSX.Element
export function Donut(p: { segments: { label: string; value: number; tone: MixTone; note?: ReactNode; onClick?: () => void }[]; note?: ReactNode; total?: ReactNode }): JSX.Element
export function Columns(p: { series: { label: string; tone: MixTone }[]; data: { label: string; sub?: string; state?: 'past' | 'now'; values: number[] }[]; onSelect?: (item: any, series: any) => void }): JSX.Element
export function BarList(p: { rows: { label: string; value: number; part?: number; onClick?: () => void }[] }): JSX.Element
export function RankedList(p: { rows: { id?: string; title: ReactNode; reason: ReactNode; more?: ReactNode; tone: 'bad' | 'warn'; side: ReactNode; sideNote?: ReactNode; onClick?: () => void }[] }): JSX.Element
