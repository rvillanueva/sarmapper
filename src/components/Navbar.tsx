import { useCallback } from "react";
import { Dialog } from "@base-ui/react/dialog";
import { Tooltip } from "@base-ui/react/tooltip";
import Link from "next/link";
import {
  MapPin,
  BarChart3,
  Database,
  Download,
  Info,
  X,
  Plus,
  MessageSquare,
  Map as MapIcon,
} from "lucide-react";
import { useAppStore } from "../store/appStore";
import type { ModalType } from "../store/uiStore";
import { useProjectStore } from "../store/projectStore";
import BehaviorProfiles from "../services/statistics/StatisticalBehaviorProfiles";
import { downloadGPX, downloadKML } from "../actions/downloadActions";
import searchMap from "../store/searchMap";
import MarkerManager from "./MarkerManager";
import Subscribe from "./Subscribe";
import ProfileSelector from "./ProfileSelector";
import BehaviorStats from "./BehaviorStats";
import {
  backdropClass,
  closeButtonClass,
  modalDescriptionClass,
  modalPanelBase,
  modalTitleClass,
  primaryButtonClass,
  secondaryButtonClass,
} from "./ui";

export type { ModalType };

export type MobileView = "chat" | "map";

interface NavbarProps {
  mobileView: MobileView;
  setMobileView: (view: MobileView) => void;
  setBehaviorByKeys: (keys: string[]) => void;
  activeModal: ModalType;
  setActiveModal: (modal: ModalType) => void;
}

const navItems = [
  { id: "markers" as const, label: "Markers", icon: MapPin },
  { id: "behavior" as const, label: "Behavior", icon: BarChart3 },
  { id: "export" as const, label: "Export", icon: Download },
  { id: "about" as const, label: "About", icon: Info },
];

const modalPanelClass = `${modalPanelBase} max-w-md`;

function ModalHeader({
  title,
  description,
}: {
  title: string;
  description?: string;
}) {
  return (
    <div className="flex items-start justify-between gap-4 mb-5">
      <div>
        <Dialog.Title className={modalTitleClass}>{title}</Dialog.Title>
        {description && (
          <Dialog.Description className={modalDescriptionClass}>
            {description}
          </Dialog.Description>
        )}
      </div>
      <Dialog.Close aria-label="Close" className={closeButtonClass}>
        <X size={18} strokeWidth={1.75} />
      </Dialog.Close>
    </div>
  );
}

const dtClass = "text-[13px] text-warm-gray";
const linkClass =
  "text-ink underline decoration-rule-strong underline-offset-[3px] hover:decoration-orange-brand transition-colors";

export default function Navbar({
  mobileView,
  setMobileView,
  setBehaviorByKeys,
  activeModal,
  setActiveModal,
}: NavbarProps) {
  const mapCenter = useAppStore((s) => s.mapCenter);
  const ipp = useAppStore((s) => s.markers.byId.ipp);
  const direction = useAppStore((s) => s.markers.byId.direction);
  const behavior = useAppStore((s) => s.behavior);
  const title = useProjectStore((s) => s.title);

  const setMarkerLngLat = useCallback((markerId: string, lngLat: any) => {
    switch (markerId) {
      case "ipp":
        return searchMap.setIPPMarker(lngLat);
      case "direction":
        return searchMap.setDestinationMarker(lngLat);
      default:
        throw new Error(`Marker id ${markerId} is not recognized.`);
    }
  }, []);

  const removeMarker = useCallback((markerId: string) => {
    switch (markerId) {
      case "ipp":
        return searchMap.clearIPPMarker();
      case "direction":
        return searchMap.clearDestinationMarker();
      default:
        throw new Error(`Marker id ${markerId} is not recognized.`);
    }
  }, []);

  const profiles = new BehaviorProfiles().getProfiles();

  const openModal = (id: ModalType) => setActiveModal(id);
  const closeModal = () => setActiveModal(null);

  function handleOpenChange(open: boolean) {
    if (!open) closeModal();
  }

  return (
    <>
      <nav className="flex items-center justify-between gap-3 h-12 bg-white border-b border-rule pl-3 pr-2 sm:pl-4 sm:pr-3 z-50">
        <div className="flex items-center gap-2 min-w-0">
          <h1 className="m-0 shrink-0">
            <a
              href="/searches"
              aria-label="SARMapper"
              title="All searches"
              className="flex items-center gap-2 cursor-pointer no-underline"
            >
              <img
                src="/sarmapper-logo-compact.svg"
                alt=""
                aria-hidden="true"
                className="h-6 w-auto"
              />
              <img
                src="/sarmapper-wordmark.svg"
                alt=""
                aria-hidden="true"
                className="hidden sm:block h-[16px] w-auto"
              />
            </a>
          </h1>
          <span className="hidden sm:inline text-aluminum" aria-hidden>/</span>
          <span className="hidden sm:inline truncate text-[14px] text-charcoal" title={title}>
            {title}
          </span>
        </div>
        <Tooltip.Provider delay={300}>
          <div className="flex items-center gap-0.5 shrink-0">
            <div
              role="group"
              aria-label="View"
              className="md:hidden flex items-center mr-1 rounded-md bg-silver-light p-0.5"
            >
              {(
                [
                  { id: "chat", label: "Chat", icon: MessageSquare },
                  { id: "map", label: "Map", icon: MapIcon },
                ] as const
              ).map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  onClick={() => setMobileView(id)}
                  aria-pressed={mobileView === id}
                  className={`flex items-center gap-1 h-7 px-2 rounded text-[12px] font-medium cursor-pointer transition-colors ${
                    mobileView === id ? "bg-white text-ink shadow-sm" : "text-slate-warm"
                  }`}
                >
                  <Icon size={13} strokeWidth={1.75} />
                  {label}
                </button>
              ))}
            </div>
            {navItems.map(({ id, label, icon: Icon }) => {
              const active = activeModal === id;
              return (
                <Tooltip.Root key={id}>
                  <Tooltip.Trigger
                    onClick={() => openModal(id)}
                    className={`flex items-center justify-center h-8 w-8 rounded-md transition-colors duration-150 cursor-pointer ${
                      active
                        ? "bg-silver-light text-ink"
                        : "text-slate-warm hover:text-ink hover:bg-snow"
                    }`}
                    aria-label={label}
                  >
                    <Icon size={18} strokeWidth={1.75} />
                  </Tooltip.Trigger>
                  <Tooltip.Portal>
                    <Tooltip.Positioner side="bottom" sideOffset={6} className="z-60">
                      <Tooltip.Popup className="rounded-md bg-ink px-2 py-1 text-[12px] font-medium text-white shadow-md transition-opacity duration-100 data-[starting-style]:opacity-0 data-[ending-style]:opacity-0">
                        {label}
                      </Tooltip.Popup>
                    </Tooltip.Positioner>
                  </Tooltip.Portal>
                </Tooltip.Root>
              );
            })}
            <Tooltip.Root>
              <Tooltip.Trigger
                render={<Link href="/incidents" />}
                className="flex items-center justify-center h-8 w-8 rounded-md transition-colors duration-150 cursor-pointer text-slate-warm hover:text-ink hover:bg-snow"
                aria-label="Incidents"
              >
                <Database size={18} strokeWidth={1.75} />
              </Tooltip.Trigger>
              <Tooltip.Portal>
                <Tooltip.Positioner side="bottom" sideOffset={6} className="z-60">
                  <Tooltip.Popup className="rounded-md bg-ink px-2 py-1 text-[12px] font-medium text-white shadow-md transition-opacity duration-100 data-[starting-style]:opacity-0 data-[ending-style]:opacity-0">
                    Incidents
                  </Tooltip.Popup>
                </Tooltip.Positioner>
              </Tooltip.Portal>
            </Tooltip.Root>
            <div className="mx-1 h-5 w-px bg-rule" aria-hidden />
            <a
              href="/"
              className="flex items-center gap-1.5 h-8 px-2.5 rounded-md text-[13px] font-medium text-charcoal hover:text-ink hover:bg-snow no-underline transition-colors duration-150"
            >
              <Plus size={15} strokeWidth={1.75} />
              <span className="hidden sm:inline">New search</span>
              <span className="sr-only sm:hidden">New search</span>
            </a>
          </div>
        </Tooltip.Provider>
      </nav>

      {/* Markers Modal */}
      <Dialog.Root open={activeModal === "markers"} onOpenChange={handleOpenChange}>
        <Dialog.Portal>
          <Dialog.Backdrop className={backdropClass} />
          <Dialog.Popup className={modalPanelClass}>
            <ModalHeader title="Markers" description="Drag markers on the map, or enter coordinates as lat, lng." />
            <div className="space-y-3">
              <MarkerManager
                name="Initial Planning Point"
                lngLat={ipp ? ipp.lngLat : null}
                setLngLat={(lngLat) => setMarkerLngLat("ipp", lngLat)}
                remove={() => removeMarker("ipp")}
                flyTo={(lngLat) => searchMap.flyTo(lngLat)}
                mapLngLat={mapCenter}
              />
              <MarkerManager
                name="Direction of Travel"
                lngLat={direction ? direction.lngLat : null}
                setLngLat={(lngLat) => setMarkerLngLat("direction", lngLat)}
                remove={() => removeMarker("direction")}
                flyTo={searchMap.flyTo}
                mapLngLat={mapCenter}
              />
            </div>
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>

      {/* Statistical Behavior Modal */}
      <Dialog.Root open={activeModal === "behavior"} onOpenChange={handleOpenChange}>
        <Dialog.Portal>
          <Dialog.Backdrop className={backdropClass} />
          <Dialog.Popup className={modalPanelClass}>
            <ModalHeader title="Statistical Behavior" description="How far lost subjects were found from the planning point in historical incidents." />
            <div>
              {behavior ? (
                <ProfileSelector
                  profiles={profiles}
                  behavior={behavior}
                  setBehaviorByKeys={setBehaviorByKeys}
                />
              ) : null}
              {behavior ? <BehaviorStats behavior={behavior} /> : null}
              <p className="mt-4 mb-0 text-[12px] text-warm-gray leading-relaxed">
                Source:{" "}
                <a
                  href="https://www.dbs-sar.com/SAR_Research/ISRID.htm"
                  className={linkClass}
                >
                  International Search &amp; Rescue Incident Database
                </a>{" "}
                (2011)
              </p>
            </div>
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>

      {/* Export Modal */}
      <Dialog.Root open={activeModal === "export"} onOpenChange={handleOpenChange}>
        <Dialog.Portal>
          <Dialog.Backdrop className={backdropClass} />
          <Dialog.Popup className={`${modalPanelBase} max-w-sm`}>
            <ModalHeader title="Export" description="Download range rings and markers for GPS units and mapping tools." />
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={downloadGPX}
                className={`${primaryButtonClass} py-2.5`}
              >
                <Download size={15} strokeWidth={1.75} />
                GPX
              </button>
              <button
                onClick={downloadKML}
                className={`${secondaryButtonClass} py-2.5`}
              >
                <Download size={15} strokeWidth={1.75} />
                KML
              </button>
            </div>
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>

      {/* About Modal */}
      <Dialog.Root open={activeModal === "about"} onOpenChange={handleOpenChange}>
        <Dialog.Portal>
          <Dialog.Backdrop className={backdropClass} />
          <Dialog.Popup className={modalPanelClass}>
            <ModalHeader title="About" />
            <div>
              <p className="text-[14px] text-charcoal leading-relaxed m-0">
                A mapping tool that visualizes the statistical behavior of
                lost persons to support Search and Rescue planning.
              </p>

              <dl className="mt-5 grid grid-cols-[4.5rem_1fr] gap-x-4 gap-y-2 text-[13px] text-charcoal leading-relaxed">
                <dt className={dtClass}>
                  Design
                </dt>
                <dd className="m-0">
                  Ryan Villanueva at{" "}
                  <a
                    href="https://plucky.ai"
                    className={linkClass}
                  >
                    Plucky
                  </a>
                </dd>

                <dt className={dtClass}>
                  Data
                </dt>
                <dd className="m-0">
                  <a
                    href="http://www.dbs-sar.com/"
                    className={linkClass}
                  >
                    Lost Person Behavior
                  </a>{" "}
                  by Robert Koester
                </dd>

                <dt className={dtClass}>
                  Source
                </dt>
                <dd className="m-0">
                  <a
                    href="https://github.com/rvillanueva/sarmapper"
                    className={linkClass}
                  >
                    GitHub
                  </a>
                </dd>

                <dt className={dtClass}>
                  Contact
                </dt>
                <dd className="m-0">
                  <a
                    href="mailto:ryan@sarmapper.org"
                    className={`${linkClass} break-all`}
                  >
                    ryan@sarmapper.org
                  </a>
                </dd>
              </dl>

              <div className="mt-5 pt-5 border-t border-rule">
                <Subscribe />
              </div>

              <p className="mt-5 pt-5 border-t border-rule text-[12px] text-warm-gray leading-relaxed m-0">
                SARMapper does not guarantee the
                information provided is fully accurate. It is a supplemental
                tool for Search and Rescue efforts and cannot replace other
                techniques. To report a missing person, contact local law
                enforcement immediately.
              </p>
            </div>
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}
