import type Anthropic from "@anthropic-ai/sdk";
import { v4 as uuid } from "uuid";
import type { ChatItem } from "./chatStore";
import type { UrlLngLat } from "../utils/urlState";
import type { SavedMapObjects } from "../services/mapObjects";

/**
 * A project is one search: its conversation with the assistant and the map
 * state the assistant (or the user) set up. Projects live in this browser's
 * localStorage; nothing is sent to a server.
 */
export interface ProjectMapState extends SavedMapObjects {
  behaviorHierarchy?: string[];
  center?: UrlLngLat;
}

/** Facts about the search beside the map. */
export interface ProjectSearchStats {
  /** Local time at the last known point the subject was last seen, "YYYY-MM-DDTHH:mm". */
  missingSince?: string;
  /** The LKP's IANA time zone, once known, so times read right before weather loads. */
  timeZone?: string;
}

export interface Project {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  /** First message, sent to the assistant when the project first opens. */
  pendingPrompt?: string;
  history: Anthropic.Beta.BetaMessageParam[];
  items: ChatItem[];
  map: ProjectMapState;
  stats?: ProjectSearchStats;
}

export type ProjectSummary = Pick<Project, "id" | "title" | "createdAt" | "updatedAt">;

export const UNTITLED = "Untitled search";

const INDEX_KEY = "sarmapper:projects";
const projectKey = (id: string) => `sarmapper:project:${id}`;

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function readJson<T>(key: string): T | null {
  const raw = storage()?.getItem(key);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown) {
  try {
    storage()?.setItem(key, JSON.stringify(value));
  } catch (error) {
    // Quota exceeded or storage disabled: keep working in memory.
    console.warn("Could not save project", error);
  }
}

/** Projects in this browser, most recently updated first. */
export function listProjects(): ProjectSummary[] {
  const list = readJson<ProjectSummary[]>(INDEX_KEY) ?? [];
  return [...list].sort((a, b) => b.updatedAt - a.updatedAt);
}

export function getProject(id: string): Project | null {
  return readJson<Project>(projectKey(id));
}

export function saveProject(project: Project) {
  writeJson(projectKey(project.id), project);
  const summary: ProjectSummary = {
    id: project.id,
    title: project.title,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
  };
  const others = listProjects().filter((p) => p.id !== project.id);
  writeJson(INDEX_KEY, [summary, ...others]);
}

export function deleteProject(id: string) {
  storage()?.removeItem(projectKey(id));
  writeJson(
    INDEX_KEY,
    listProjects().filter((p) => p.id !== id),
  );
}

/** A short title from the first message: its first sentence, trimmed. */
export function titleFromPrompt(prompt: string): string {
  const firstLine = prompt.trim().split(/\n/)[0] ?? "";
  const sentence = firstLine.split(/(?<=[.!?])\s/)[0] ?? firstLine;
  const words = sentence.replace(/[.!?]+$/, "");
  return words.length > 60 ? `${words.slice(0, 57).trimEnd()}…` : words || UNTITLED;
}

type NewProjectOptions = { prompt?: string; map?: ProjectMapState };

/** A project that isn't saved yet: the search opened at "/" before anything is in it. */
export function newProject(options: NewProjectOptions = {}): Project {
  const now = Date.now();
  const project: Project = {
    id: uuid(),
    title: options.prompt ? titleFromPrompt(options.prompt) : UNTITLED,
    createdAt: now,
    updatedAt: now,
    pendingPrompt: options.prompt?.trim() || undefined,
    history: [],
    items: [],
    map: options.map ?? {},
  };
  return project;
}

/** Whether a project has anything worth keeping: a conversation or something on the map. */
export function hasContent(project: Project): boolean {
  return (
    project.items.length > 0 ||
    Boolean(project.pendingPrompt) ||
    Boolean(project.map.objects?.length) ||
    Boolean(project.map.ipp) ||
    Boolean(project.stats?.missingSince)
  );
}

export function createProject(options: NewProjectOptions = {}): Project {
  const project = newProject(options);
  saveProject(project);
  return project;
}

export const projectPath = (id: string) => `/p/${id}`;
