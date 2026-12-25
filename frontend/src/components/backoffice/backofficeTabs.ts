import { Activity, FileCheck2, Layers, MapPin, Users, Wallet } from 'lucide-react'

export type BackofficeTab =
  | 'users'
  | 'content'
  | 'provenance'
  | 'settlements'
  | 'logs'
  | 'wallet'

export const BACKOFFICE_TABS: {
  id: BackofficeTab
  label: string
  icon: typeof Users
}[] = [
  { id: 'users', label: 'Collector / User Management', icon: Users },
  { id: 'content', label: 'Platform Content', icon: Layers },
  { id: 'provenance', label: 'Provenance & Position', icon: MapPin },
  { id: 'settlements', label: 'Quotation & Settlement', icon: FileCheck2 },
  { id: 'logs', label: 'Activity & Ask Logs', icon: Activity },
  { id: 'wallet', label: 'Wallet', icon: Wallet },
]
