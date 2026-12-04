import { z } from "zod";
import {
  analysisModeSchema, blurRegionSchema, modelWarningsSchema, regionKindSchema,
} from "@/features/redaction/redaction.schemas";
import type { AnalysisMode } from "@/features/redaction/redaction.schemas";

const databaseName = "veilframe-projects";
const metadataStore = "projects";
const videosStore = "videos";
const editorStore = "editors";
const coversStore = "covers";

const editorStateSchema = z.object({
  mode: analysisModeSchema,
  regions: z.array(blurRegionSchema),
  hiddenOutlines: z.array(z.string()),
  checkedKinds: z.array(regionKindSchema),
  modelWarnings: modelWarningsSchema,
});

const projectSummarySchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  type: z.string(),
  updatedAt: z.number().int().min(0).max(8_640_000_000_000_000),
});

export type ProjectEditorState = z.infer<typeof editorStateSchema>;
export type ProjectSummary = z.infer<typeof projectSummarySchema>;
export type OpenProject = { summary: ProjectSummary; editor: ProjectEditorState; file: File };

let connection: Promise<IDBDatabase> | undefined;

function openDatabase() {
  if (!connection) {
    connection = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(databaseName, 2);
      request.onupgradeneeded = (event) => {
        if (event.oldVersion < 1) {
          request.result.createObjectStore(metadataStore, { keyPath: "id" });
          request.result.createObjectStore(videosStore);
          request.result.createObjectStore(editorStore);
        }
        request.result.createObjectStore(coversStore);
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          connection = undefined;
        };
        resolve(db);
      };
      request.onerror = () => reject(request.error);
    }).catch((error) => {
      connection = undefined;
      throw error;
    });
  }
  return connection;
}

function resultOf<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function committed(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
  });
}

export async function listProjects(): Promise<ProjectSummary[]> {
  const db = await openDatabase();
  const records: unknown[] = await resultOf(db.transaction(metadataStore).objectStore(metadataStore).getAll());
  return records.flatMap((record) => {
    const parsed = projectSummarySchema.safeParse(record);
    return parsed.success ? [parsed.data] : [];
  }).sort((first, second) => second.updatedAt - first.updatedAt);
}

async function readBlob(store: string, id: string): Promise<Blob | null> {
  const db = await openDatabase();
  const value: unknown = await resultOf(db.transaction(store).objectStore(store).get(id));
  return value instanceof Blob && value.size ? value : null;
}

export function readProjectCover(id: string) {
  return readBlob(coversStore, id);
}

export function readProjectVideo(id: string) {
  return readBlob(videosStore, id);
}

export async function saveProjectCover(id: string, cover: Blob) {
  const db = await openDatabase();
  const transaction = db.transaction(coversStore, "readwrite");
  transaction.objectStore(coversStore).put(cover, id);
  await committed(transaction);
}

export async function createProject(file: File, mode: AnalysisMode): Promise<OpenProject> {
  const summary = { id: crypto.randomUUID(), name: file.name, type: file.type, updatedAt: Date.now() };
  const editor: ProjectEditorState = { mode, regions: [], hiddenOutlines: [], checkedKinds: [], modelWarnings: {} };
  const db = await openDatabase();
  const transaction = db.transaction([metadataStore, videosStore, editorStore], "readwrite");
  transaction.objectStore(metadataStore).add(summary);
  transaction.objectStore(editorStore).add(editor, summary.id);
  transaction.objectStore(videosStore).add(file, summary.id);
  await committed(transaction);
  return { summary, editor, file };
}

export async function openProject(id: string): Promise<OpenProject> {
  const db = await openDatabase();
  const transaction = db.transaction([metadataStore, videosStore, editorStore]);
  const [record, source, state] = await Promise.all([
    resultOf(transaction.objectStore(metadataStore).get(id)),
    resultOf(transaction.objectStore(videosStore).get(id)),
    resultOf(transaction.objectStore(editorStore).get(id)),
  ]);
  const metadata = projectSummarySchema.safeParse(record);
  const edits = editorStateSchema.safeParse(state);
  if (!metadata.success || !edits.success || !(source instanceof Blob) || !source.size) {
    throw new Error("This project or its source video could not be opened.");
  }
  const summary = metadata.data;
  const editor = edits.data;
  const file = source instanceof File ? source : new File([source], summary.name, { type: summary.type });
  return { summary, editor, file };
}

export async function saveProject(summary: ProjectSummary, editor: ProjectEditorState) {
  const db = await openDatabase();
  const transaction = db.transaction([metadataStore, editorStore], "readwrite");
  transaction.objectStore(metadataStore).put({ ...summary, updatedAt: Date.now() });
  transaction.objectStore(editorStore).put(editor, summary.id);
  await committed(transaction);
}
