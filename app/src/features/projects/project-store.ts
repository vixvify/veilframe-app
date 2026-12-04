import { z } from "zod";
import {
  analysisModeSchema, blurRegionSchema, modelWarningsSchema, regionKindSchema,
} from "@/features/redaction/redaction.schemas";
import type { AnalysisMode } from "@/features/redaction/redaction.schemas";

const databaseName = "veilframe-projects";
const metadataStore = "projects";
const videosStore = "videos";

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
  updatedAt: z.number(),
});

const projectSchema = projectSummarySchema.extend({ editor: editorStateSchema });

export type ProjectEditorState = z.infer<typeof editorStateSchema>;
export type ProjectSummary = z.infer<typeof projectSummarySchema>;
export type OpenProject = { summary: ProjectSummary; editor: ProjectEditorState; file: File };

let connection: Promise<IDBDatabase> | undefined;

function openDatabase() {
  if (!connection) {
    connection = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(databaseName, 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore(metadataStore, { keyPath: "id" });
        request.result.createObjectStore(videosStore);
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

export async function createProject(file: File, mode: AnalysisMode): Promise<OpenProject> {
  const summary = { id: crypto.randomUUID(), name: file.name, type: file.type, updatedAt: Date.now() };
  const editor: ProjectEditorState = { mode, regions: [], hiddenOutlines: [], checkedKinds: [], modelWarnings: {} };
  const db = await openDatabase();
  const transaction = db.transaction([metadataStore, videosStore], "readwrite");
  transaction.objectStore(metadataStore).add({ ...summary, editor });
  transaction.objectStore(videosStore).add(file, summary.id);
  await committed(transaction);
  return { summary, editor, file };
}

export async function openProject(id: string): Promise<OpenProject> {
  const db = await openDatabase();
  const transaction = db.transaction([metadataStore, videosStore]);
  const [record, source] = await Promise.all([
    resultOf(transaction.objectStore(metadataStore).get(id)),
    resultOf(transaction.objectStore(videosStore).get(id)),
  ]);
  const parsed = projectSchema.safeParse(record);
  if (!parsed.success || !(source instanceof Blob) || !source.size) {
    throw new Error("This project or its source video could not be opened.");
  }
  const { editor, ...summary } = parsed.data;
  const file = source instanceof File ? source : new File([source], summary.name, { type: summary.type });
  return { summary, editor, file };
}

export async function saveProject(summary: ProjectSummary, editor: ProjectEditorState) {
  const record = { ...summary, updatedAt: Date.now(), editor };
  const db = await openDatabase();
  const transaction = db.transaction(metadataStore, "readwrite");
  transaction.objectStore(metadataStore).put(record);
  await committed(transaction);
}
