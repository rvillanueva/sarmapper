"use client";

import { useEffect, useState } from "react";
import { Database, MapPin, MessageSquare, Plus, Trash2 } from "lucide-react";
import NewSearchForm from "./NewSearchForm";
import {
  createProject,
  deleteProject,
  listProjects,
  projectPath,
  type ProjectSummary,
} from "../store/projects";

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

/** The searches page: past searches, and a prompt to start a new one. */
export default function Home() {
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [starting, setStarting] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setProjects(listProjects());
    setReady(true);
  }, []);

  const start = (prompt: string) => {
    if (starting) return;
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
          <img
            src="/sarmapper-wordmark.svg"
            alt="SARMapper"
            className="h-[16px] w-auto"
          />
        </div>
        <div className="px-2">
          <a
            href="/"
            className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-[13px] font-medium text-ink no-underline hover:bg-silver-light transition-colors"
          >
            <Plus size={15} strokeWidth={1.75} className="text-orange-brand" />
            New search
          </a>
          <a
            href="/incidents"
            className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-[13px] font-medium text-ink no-underline hover:bg-silver-light transition-colors"
          >
            <Database size={15} strokeWidth={1.75} className="text-slate-warm" />
            Incidents
          </a>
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

          <NewSearchForm onStart={start} busy={starting} />

          <div className="mt-6 text-center">
            <a
              href="/?manual"
              className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[13px] text-slate-warm no-underline hover:text-ink hover:bg-silver-light transition-colors"
            >
              <MapPin size={14} strokeWidth={1.75} />
              Or set up the map yourself
            </a>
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
