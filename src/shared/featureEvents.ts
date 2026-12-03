import z from 'zod/v4'

const ChatEventSchema = z
  .object({
    feature: z.literal('chat'),
    action: z.literal('send'),
  })
  .strict()

const QuoteEventSchema = z
  .object({
    feature: z.literal('quote'),
    action: z.enum(['explain', 'summarize', 'translate', 'ask_sent']),
  })
  .strict()

const ViewerEventSchema = z
  .object({
    feature: z.literal('viewer'),
    action: z.literal('open'),
    fileType: z.enum(['pdf', 'md', 'txt']),
    source: z.enum(['my_files', 'quote', 'chat_files', 'agent_link']),
  })
  .strict()

const MyFilesUploadEventSchema = z
  .object({
    feature: z.literal('my_files'),
    action: z.literal('upload'),
    fileCount: z.number().int().positive(),
    /** A bare lowercase extension (`pdf`, `zip`, ...) or `mixed`; never a file name or path. */
    fileType: z.string().regex(/^[a-z0-9]{1,16}$/),
  })
  .strict()

const MyFilesAttachFolderEventSchema = z
  .object({
    feature: z.literal('my_files'),
    action: z.enum(['attach_folder', 'attach_file']),
  })
  .strict()

const ConversationOpenedEventSchema = z
  .object({
    feature: z.literal('conversation_history'),
    action: z.literal('opened'),
    /** The storage tier the conversation was in when it was clicked, before opening promoted it. */
    tier: z.enum(['hot', 'cold']),
    /** The conversation belongs to another course than the chat it was opened from. */
    crossCourse: z.boolean(),
  })
  .strict()

const ConversationBulkDeletedEventSchema = z
  .object({
    feature: z.literal('conversation_history'),
    action: z.literal('bulk_deleted'),
    olderThanDays: z.union([z.literal(30), z.literal(90), z.literal(365), z.literal('all')]),
  })
  .strict()

const ConversationHistoryPlainEventSchema = z
  .object({
    feature: z.literal('conversation_history'),
    action: z.enum(['renamed', 'deleted', 'exported_zip', 'storage_full']),
  })
  .strict()

/**
 * A feature usage ping. Each event becomes exactly one log line `logger.info('FeatureEvent', event)` (Loki in
 * production), which the Grafana feature usage heatmap counts by `feature` and `action`. This JSDoc is the only
 * documentation of the events and the contract with that panel. Events never carry a user, a course or file paths/names.
 *
 * - `chat` / `send`: every sent chat message (the baseline). Recorded on the server in `runAgent`, after request
 *   validation, from the last user message; resumed runs are not recorded.
 * - `quote` / `explain` | `summarize` | `translate` | `ask_sent`: a sent message with quotes, recorded in `runAgent`
 *   alongside its `chat` / `send`. The first three come from the message's `quickAction`; `ask_sent` is a message with
 *   quotes and no `quickAction`.
 * - `viewer` / `open`: every user-initiated open of the file viewer, from any entry point (including switching files in
 *   the per-chat file list), recorded on the client in `FileViewerContext.open`. `fileType` is how the file is shown:
 *   `pdf`, `md`, or `txt` for any other text file (code, CSV, ...), `source` the entry point. Restoring the viewer from storage or expanding it from the minimized rail is not an open.
 * - `my_files` / `upload`: one event per My files upload action (file picker or drop), not per file, recorded on the
 *   client around the `importFiles` call in `MyFilesDialog`. `fileCount` is the number of files, `fileType` their
 *   extension or `mixed`.
 * - `my_files` / `attach_folder`, `attach_file`: the user attaching a folder, or a single file of `Files`, in
 *   `AttachFolders`, recorded on the client. The automatic attach when a file is opened and detaching are not counted.
 * - `conversation_history` / `opened`: a past conversation opened by clicking it in the conversation list
 *   (`ConversationList`), recorded on the client. Page loads, new conversations, URL navigation, Back and clicking the
 *   already open conversation are not opens. `tier` is the tier the conversation was in before opening it (`cold` =
 *   OPFS), `crossCourse` whether it belongs to another course than the open chat.
 * - `conversation_history` / `renamed`: a successful rename from the conversation list.
 * - `conversation_history` / `deleted`: a successful single delete, from the conversation list or the read-only view.
 * - `conversation_history` / `bulk_deleted`: a successful delete in the conversations settings. `olderThanDays` is the
 *   chosen age (30, 90 or 365) for "Delete old conversations", `all` for "Delete all conversations".
 * - `conversation_history` / `exported_zip`: a successful "Download all conversations" zip in the settings.
 * - `conversation_history` / `storage_full`: the storage full warning (`ConversationStorageWarning`) shown, at most once
 *   per page load.
 *
 * Sent by the client to `POST /api/analytics/events` (one event per request).
 */
export const FeatureEventSchema = z.discriminatedUnion('feature', [
  ChatEventSchema,
  QuoteEventSchema,
  ViewerEventSchema,
  z.discriminatedUnion('action', [MyFilesUploadEventSchema, MyFilesAttachFolderEventSchema]),
  z.discriminatedUnion('action', [ConversationOpenedEventSchema, ConversationBulkDeletedEventSchema, ConversationHistoryPlainEventSchema]),
])

export type FeatureEvent = z.infer<typeof FeatureEventSchema>
