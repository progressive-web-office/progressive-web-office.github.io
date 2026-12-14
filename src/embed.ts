/**
 * EMBED-001: the components of PWO for a host application (the Ardoisix
 * desktop and mobile applications, for example), imported from `embed.js`, a
 * module whose name does not change from one build to the next. Its
 * manifest, `embed-manifest.json`, lists the stylesheets to link and the
 * runtime files (EMBED-002). The exports follow EMBED_API (EMBED-003), and
 * are documented in docs/development.md, "Embedding in a host application".
 */
import './app/styles.css';
import './fs/ui/explorer.css';
import { installDatePicker } from './app/date-picker';

// NOTE-012: the month calendar of the date fields, in the host's pages too.
if (typeof document !== 'undefined') installDatePicker();

export { EMBED_API } from './embed-manifest';
export { BUILD } from './app/build-info';
export { collectCommands, openPalette } from './app/palette';
export { CanvasView, type CanvasFileReference, type CanvasFileHost, type CanvasFilePreview } from './canvas/view';
export { DocumentEditor, type AttachmentOccurrence } from './document/editor';
export { blocksToDom } from './document/html';
export { flattenInkTiming } from './draw/flatten-ink';
export { inkPressurePath, prepareInkReplay, type InkReplay, type ReplayStroke } from './draw/ink-replay';
export { canEditInkTimeline } from './draw/ink-timeline';
export { drawingContent, drawingFormat, drawingStatus, drawingSvg, editDrawing, editDrawingResult, type DrawingEditResult, isDrawing } from './draw/embed-api';
export { readMarkdown } from './document/markdown-reader';
export { writeMarkdown } from './document/markdown-writer';
export { allParagraphs, paragraphText, wordCount } from './document/model';
export { documentText, FolderIndex } from './folder/search';
export { NoteVault } from './folder/vault';
export { MemoryProvider } from './fs/providers/memory';
export { Explorer } from './fs/ui/explorer';
export { TasksView, type TasksHost } from './host/tasks-view';
export { AppUpdateView, updateApp } from './host/update-view';
export { SyncSettingsView, syncNow } from './host/sync-view';
export { getLocale, setLocale, t } from './i18n';
export { CalendarView } from './pim/calendar-view';
// The editor's own ProseMirror: a host's plugins, decorations and selections must come from it.
export { NodeSelection, Plugin, PluginKey, TextSelection } from 'prosemirror-state';
export { Decoration, DecorationSet } from 'prosemirror-view';
