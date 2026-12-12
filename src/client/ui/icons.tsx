/** One icon set (lucide-react), one stroke (1.75), 16 px (14 in dense rows). */
import type { LucideIcon } from 'lucide-react'
import {
  Archive, ArchiveX, ArrowLeft, Check, ChevronDown, ChevronLeft, ChevronRight, CircleCheck, CircleX, Clapperboard, ClipboardPaste, Clock3,
  Download, EllipsisVertical, ExternalLink, Eye, FileText, FolderGit2, Funnel, Gauge, Globe, Hourglass, Images, Inbox, Languages, Layers, Lightbulb,
  Link, ListChecks, LoaderCircle, MessageSquareText, Newspaper, NotebookPen, Palette, Paperclip, Pencil, Pin, PinOff, Plus, RefreshCw, RotateCcw,
  Search, Settings, Square, SquareCheck, Tag, ThumbsUp, Trash, Undo2, Waypoints, Wrench, X,
} from 'lucide-react'
import type { SourceKind } from '../../shared/types.ts'

export type IconType = LucideIcon
export {
  Archive, ArchiveX, ArrowLeft, Check, ChevronDown, ChevronLeft, ChevronRight, CircleCheck, CircleX, ClipboardPaste, Clock3, Download, EllipsisVertical,
  ExternalLink, Eye, FileText, FolderGit2, Funnel, Gauge, Hourglass, Inbox, Languages, Layers, Lightbulb, Link, ListChecks, LoaderCircle, NotebookPen,
  Palette, Paperclip, Pencil, Pin, PinOff, Plus, RefreshCw, RotateCcw, Search, Settings, Square, SquareCheck, Tag, ThumbsUp, Trash, Undo2, Waypoints, Wrench, X,
}

/** Generic glyphs for source types (no platform logos: craft rule "no invented logos"). */
export const KIND_ICON: Record<SourceKind, IconType> = {
  youtube: Clapperboard, x: MessageSquareText, instagram: Images, article: Newspaper, web: Globe, file: FileText,
}

export function Ico({ icon: I, size = 16, className }: { icon: IconType; size?: 14 | 16; className?: string }) {
  return <I size={size} strokeWidth={1.75} aria-hidden className={className} />
}
