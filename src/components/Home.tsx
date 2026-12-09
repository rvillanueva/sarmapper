"use client";

import { useEffect, useRef, useState } from "react";
import { MessageSquare, Plus, Trash2 } from "lucide-react";
import Composer from "./Composer";
import { INCIDENT_EXAMPLES } from "../chat/examples";
import {
  createProject,
  deleteProject,
  listProjects,
  projectPath,
  type ProjectSummary,
} from "../store/projects";
import { readUrlState } from "../utils/urlState";

function timeAgo(ms: number) {
  const s = Math.round((Date.now() - ms) / 1000);
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  if (d < 30) return `${d}d ago`;
  return new Date(ms).toLocaleDateString();
}

function RecentList({
  projects,
  onDelete,
}: {
  projects: ProjectSummary[];
  onDelete: (id: string) => void;
}) {
  return (
    <ul className="m-0 p-0 list-none space-y-0.5">
      {projects.map((p) => (
        <li key={p.id} className="group relative">
          <a
            href={projectPath(p.id)}
            className="flex items-center gap-2 rounded-md pl-2.5 pr-8 py-1.5 text-[13px] text-charcoal no-underline hover:bg-silver-light transition-colors"
            title={p.title}
          >
            <span className="min-w-0 flex-1 truncate">{p.title}</span>
            <span className="shrink-0 text-[11px] text-warm-gray group-hover:invisible">
              {timeAgo(p.updatedAt)}
            </span>
          </a>
          <button
            onClick={() => onDelete(p.id)}
            aria-label={`Delete ${p.title}`}
            className="absolute right-1 top-1/2 -translate-y-1/2 p-1 rounded text-warm-gray opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:text-orange-brand hover:bg-white cursor-pointer transition-opacity"
          >
            <Trash2 size={13} strokeWidth={1.75} />
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Landing page: describe the incident to start a new search project. */
export default function Home() {
  const [draft, setDraft] = useState("");
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [starting, setStarting] = useState(false);
  const [ready, setReady] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    // Old share links carried the map in the URL (?ipp=…&dir=…&b=…): turn
    // one into a project so it still opens.
    const legacy = readUrlState();
    if (legacy.ipp) {
      const project = createProject({
        map: {
          ipp: legacy.ipp,
          direction: legacy.direction,
          behaviorHierarchy: legacy.behaviorHierarchy,
        },
      });
      window.location.replace(projectPath(project.id));
      return;
    }
    setProjects(listProjects());
    setReady(true);
  }, []);

  const start = (text = draft) => {
    const prompt = text.trim();
    if (!prompt || starting) return;
    setStarting(true);
    const project = createProject({ prompt });
    // A full load gives the project a fresh map and stores.
    window.location.assign(projectPath(project.id));
  };

  const remove = (id: string) => {
    deleteProject(id);
    setProjects(listProjects());
  };

  return (
    <div className="flex h-dvh w-full bg-snow" data-ready={ready || undefined}>
      <aside className="hidden md:flex w-64 shrink-0 flex-col border-r border-rule bg-snow">
        <div className="flex items-center gap-2 h-12 px-4">
          <img
            src="/sarmapper-logo-compact.svg"
            alt=""
            aria-hidden="true"
            className="h-6 w-auto"
          />
          <span className="text-[15px] font-semibold text-ink tracking-[-0.01em]">
            SAR Mapper
          </span>
        </div>
        <div className="px-2">
          <button
            onClick={() => {
              setDraft("");
              inputRef.current?.focus();
            }}
            className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-[13px] font-medium text-ink hover:bg-silver-light cursor-pointer transition-colors"
          >
            <Plus size={15} strokeWidth={1.75} className="text-orange-brand" />
            New search
          </button>
        </div>
        <div className="mt-4 px-2 flex-1 min-h-0 overflow-y-auto">
          <div className="px-2.5 mb-1 text-[11px] font-medium uppercase tracking-wide text-warm-gray">
            Recent
          </div>
          {projects.length === 0 ? (
            <p className="px-2.5 m-0 text-[12px] text-warm-gray leading-relaxed">
              Searches you start are saved in this browser.
            </p>
          ) : (
            <RecentList projects={projects} onDelete={remove} />
          )}
        </div>
      </aside>

      <main className="flex-1 min-w-0 overflow-y-auto bg-white">
        <div className="mx-auto flex min-h-full w-full max-w-[720px] flex-col justify-center px-4 sm:px-6 py-10">
          <div className="mb-6 text-center">
            <img
              src="/sarmapper-logo-compact.svg"
              alt=""
              aria-hidden="true"
              className="mx-auto mb-4 h-10 w-auto"
            />
            <h1 className="m-0 text-[28px] sm:text-[32px] font-semibold text-ink tracking-[-0.02em] leading-tight">
              Who&apos;s missing?
            </h1>
            <p className="mt-2 mb-0 text-[15px] text-slate-warm leading-relaxed">
              Describe the subject, where they were last seen and which way they were
              heading. The assistant will plot the search area.
            </p>
          </div>

          <Composer
            id="situation-input"
            ref={inputRef}
            label="Situation description"
            value={draft}
            onChange={setDraft}
            onSubmit={() => start()}
            busy={starting}
            minRows={3}
            autoFocus
            placeholder="e.g. 72-year-old man with dementia walked away from Tuolumne Meadows Campground around 4pm, last seen heading east along the river."
            footer="Enter to start · Shift+Enter for a new line"
          />

          <div className="mt-4 flex flex-wrap justify-center gap-1.5">
            {INCIDENT_EXAMPLES.map((ex) => (
              <button
                key={ex.label}
                type="button"
                onClick={() => {
                  setDraft(ex.text);
                  inputRef.current?.focus();
                }}
                title={ex.text}
                className="rounded-full border border-rule-strong bg-white px-3 py-1 text-[12px] text-charcoal hover:bg-snow hover:border-aluminum cursor-pointer transition-colors"
              >
                {ex.label}
              </button>
            ))}
          </div>

          {projects.length > 0 && (
            <div className="md:hidden mt-10">
              <div className="flex items-center gap-1.5 px-2.5 mb-1 text-[11px] font-medium uppercase tracking-wide text-warm-gray">
                <MessageSquare size={12} /> Recent
              </div>
              <RecentList projects={projects} onDelete={remove} />
            </div>
          )}

          <p className="mt-10 mb-0 text-center text-[11px] text-warm-gray leading-relaxed">
            A supplemental planning tool based on lost person behavior statistics. To
            report a missing person, contact local law enforcement.
          </p>
        </div>
      </main>
    </div>
  );
}
