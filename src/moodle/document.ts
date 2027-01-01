/** Private Markdown document storage contract (TEACH-008).
 * Transport, authentication and Moodle routes are deliberately supplied by the adapter.
 */
export interface MoodleReference {
  id: string;
  revision: string;
  name: string;
}

export interface MoodleSnapshot extends MoodleReference {
  content: string;
}

export interface MoodleDocumentAdapter {
  create(name: string, content: string): Promise<MoodleReference>;
  read(id: string): Promise<MoodleSnapshot>;
  /** Atomically reject an update if revision is no longer current. */
  update(id: string, revision: string, content: string): Promise<MoodleReference>;
}

export class MoodleDocument {
  readonly id: string;
  readonly name: string;
  private currentRevision: string;
  private currentContent: string;
  private savedContent: string;
  private saving = false;

  private constructor(private readonly adapter: MoodleDocumentAdapter, snapshot: MoodleSnapshot) {
    this.id = snapshot.id;
    this.name = snapshot.name;
    this.currentRevision = snapshot.revision;
    this.currentContent = snapshot.content;
    this.savedContent = snapshot.content;
  }

  static async create(adapter: MoodleDocumentAdapter, name: string, content: string): Promise<MoodleDocument> {
    const ref = await adapter.create(name, content);
    return new MoodleDocument(adapter, { ...ref, content });
  }

  static async open(adapter: MoodleDocumentAdapter, id: string): Promise<MoodleDocument> {
    const snapshot = await adapter.read(id);
    if (snapshot.id !== id || !snapshot.revision) throw new Error('Invalid document read response');
    return new MoodleDocument(adapter, snapshot);
  }

  get revision(): string { return this.currentRevision; }
  get content(): string { return this.currentContent; }
  get dirty(): boolean { return this.currentContent !== this.savedContent; }

  edit(content: string): void { this.currentContent = content; }

  async save(): Promise<void> {
    if (this.saving) throw new Error('A save is already in progress');
    this.saving = true;
    const sentContent = this.currentContent;
    try {
      const saved = await this.adapter.update(this.id, this.currentRevision, sentContent);
      if (saved.id !== this.id || saved.name !== this.name || !saved.revision || saved.revision === this.currentRevision) {
        throw new Error('Invalid document update response');
      }
      this.currentRevision = saved.revision;
      this.savedContent = sentContent;
    } finally {
      this.saving = false;
    }
  }
}
